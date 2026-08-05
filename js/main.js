// ============================================================================
// CLEAN THE ZOO! — main.js
// Sim + UI for the full design brief: central disaster field, ten walk-in
// habitats, 120 species sections, 1,500 collectibles, four upgrade lines,
// transformation payoff, saving. The sim stays 2D (x, y); render3d.js draws
// it as a walkable 3D zoo. HTML-first build; Roblox port later.
// ============================================================================

import { WORLD, FIELD, SPAWN_POINT, HABITATS, SPECIES, EMOJI_FALLBACK,
         UPGRADES, POINTS, PLAYER, REACH, WRANGLER_PAD, SAVE_KEY } from './data.js';
import { sfx, setMuted, isMuted, unlock, ambience } from './audio.js';
import * as r3d from './render3d.js';
import { BADGES, missionsFor, loadMeta, saveMeta, onPlaced, onWrong, onZooClean,
         checkBadges, META_KEY } from './meta.js';
import { FieldPhysics } from './physics.js';

// --- error capture for verification ----------------------------------------
window.__ctzErrors = [];
window.addEventListener('error', e => __ctzErrors.push(String(e.message)));
const _cerr = console.error.bind(console);
console.error = (...a) => { __ctzErrors.push(a.map(String).join(' ')); _cerr(...a); };

// --- canvas -----------------------------------------------------------------
const cv = document.getElementById('cv');
const mm = document.getElementById('mm');
const mx2 = mm.getContext('2d');
let VW = 0, VH = 0;
let ready3d = false;

function resize() {
  VW = window.innerWidth; VH = window.innerHeight;
  r3d.resize();
}
window.addEventListener('resize', resize);
resize();

// --- seeded rng (save-stable spawn layout) ----------------------------------
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- emoji support check (fallback for 2023+ / ZWJ glyphs) ------------------
const emojiCache = {};
function emojiOk(e) {
  if (e in emojiCache) return emojiCache[e];
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const x = c.getContext('2d');
  x.font = '24px "Segoe UI Emoji", sans-serif'; x.textBaseline = 'top';
  x.fillText(e, 2, 2);
  const d = x.getImageData(0, 0, 32, 32).data;
  const cols = new Set();
  for (let i = 0; i < d.length; i += 16)
    if (d[i + 3] > 40) cols.add((d[i] >> 5) + '.' + (d[i + 1] >> 5) + '.' + (d[i + 2] >> 5));
  return (emojiCache[e] = cols.size >= 3);
}
function em(e) { return (EMOJI_FALLBACK[e] && !emojiOk(e)) ? EMOJI_FALLBACK[e] : e; }

// --- species / habitat models ----------------------------------------------
// SP[i] = {key,name,qty,emoji,tint,hab, idx}
const SP = SPECIES.map(([key, name, qty, emoji, tint, hab], idx) =>
  ({ key, name, qty, emoji: em(emoji), tint, hab, idx }));
const SP_BY_KEY = Object.fromEntries(SP.map(s => [s.key, s]));
const HAB_KEYS = Object.keys(HABITATS);
for (const k of HAB_KEYS) {
  const h = HABITATS[k];
  h.key = k; h.emoji = em(h.emoji);
  h.species = SP.filter(s => s.hab === k);
  h.total = h.species.reduce((a, s) => a + s.qty, 0);
}

// layout sanity: habitat rects must never overlap (a Farm/Forest overlap once
// put the Goose pen on top of the Gray Wolf pen — penAt resolved wrong)
for (let i = 0; i < HAB_KEYS.length; i++) for (let j = i + 1; j < HAB_KEYS.length; j++) {
  const a = HABITATS[HAB_KEYS[i]].rect, b = HABITATS[HAB_KEYS[j]].rect;
  if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h)
    console.error(`HABITAT OVERLAP: ${HAB_KEYS[i]} and ${HAB_KEYS[j]}`);
}

// --- pen layout (grid inside each habitat) ----------------------------------
const PENS = [];                 // pen: {sp, hab, x, y, w, h}
const penOf = new Array(SP.length);
for (const k of HAB_KEYS) {
  const h = HABITATS[k], r = h.rect, n = h.species.length;
  const ax = r.x + 16, ay = r.y + 50, aw = r.w - 32, ah = r.h - 66, gap = 8;
  let cols = Math.round(Math.sqrt(n * aw / ah));
  cols = Math.max(2, Math.min(6, cols));
  const rows = Math.ceil(n / cols);
  const pw = (aw - (cols - 1) * gap) / cols, ph = (ah - (rows - 1) * gap) / rows;
  h.species.forEach((s, i) => {
    const c = i % cols, ro = (i / cols) | 0;
    const pen = { sp: s, hab: h, x: ax + c * (pw + gap), y: ay + ro * (ph + gap), w: pw, h: ph };
    PENS.push(pen); penOf[s.idx] = pen;
  });
}

// --- walls & props (collision) ----------------------------------------------
const WALL_T = 12, GATE_W = 130;
const walls = [];                // rects {x,y,w,h}
function habWalls(h) {
  const { x, y, w, h: hh } = h.rect, g = h.gate, t = WALL_T;
  const side = (sx, sy, sw, sh, gated) => {
    if (!gated) { walls.push({ x: sx, y: sy, w: sw, h: sh, hab: h.key }); return; }
    if (sw > sh) { // horizontal wall, gate in middle
      const gx = sx + sw / 2 - GATE_W / 2;
      walls.push({ x: sx, y: sy, w: gx - sx, h: sh, hab: h.key });
      walls.push({ x: gx + GATE_W, y: sy, w: sx + sw - gx - GATE_W, h: sh, hab: h.key });
      h.gatePos = { x: sx + sw / 2, y: sy + sh / 2 };
    } else {
      const gy = sy + sh / 2 - GATE_W / 2;
      walls.push({ x: sx, y: sy, w: sw, h: gy - sy, hab: h.key });
      walls.push({ x: sx, y: gy + GATE_W, w: sw, h: sy + sh - gy - GATE_W, hab: h.key });
      h.gatePos = { x: sx + sw / 2, y: sy + sh / 2 };
    }
  };
  side(x - t, y - t, w + 2 * t, t, g === 'N');            // top
  side(x - t, y + hh, w + 2 * t, t, g === 'S');           // bottom
  side(x - t, y, t, hh, g === 'W');                       // left
  side(x + w, y, t, hh, g === 'E');                       // right
}
for (const k of HAB_KEYS) habWalls(HABITATS[k]);

// --- game state --------------------------------------------------------------
const G = {
  seed: (Math.random() * 1e9) | 0,
  player: { x: SPAWN_POINT.x, y: SPAWN_POINT.y, vx: 0, vy: 0, face: 1 },
  trail: [],                     // recent positions for the carry line
  spawns: [],                    // {id, sp, x, y, st:0 field |1 carried |2 placed, wx?}
  carried: [],                   // spawn ids, max = carry cap
  sel: 0,                        // selected carry slot
  placedBySp: new Array(SP.length).fill(0),
  placedByHab: Object.fromEntries(HAB_KEYS.map(k => [k, 0])),
  placedTotal: 0,
  displays: SP.map(() => []),    // life-size animals per species (cap 5)
  points: 0, lifetimePoints: 0,
  upg: { carry: 0, whistle: 0, speed: 0, wrangler: 0 },
  elapsed: 0, best: null,
  complete: false,
  tut: 0, tutTargetSp: null,     // 0..3 steps, 4 = done
  settings: { mute: false, particles: true, zoom: 1, quality: null },
  props: [], deco: [],
  wranglerCd: 0,
  phys: null,           // FieldPhysics — built after genWorld
  gridT: 0,
};

// lifetime meta (badges + daily missions) — its own storage key
let META = loadMeta();
const metaCtx = () => ({ G, SP, HAB_KEYS, HABITATS });
// ⚠️ every hook MUTATES META (lifetime, streak, speciesEver…), not just the
// ones that fire an event — so meta must be persisted on every call, not only
// when something was earned. Throttled so 1,500 placements don't thrash storage.
let metaDirty = false, metaSaveT = 0;
function metaEvents(evs) {
  for (const e of evs) {
    if (e.type === 'badge') {
      msg(`${e.badge.icon} Badge earned — ${e.badge.name}!`, 'gold');
      sfx.species();
    } else if (e.type === 'mission') {
      award(e.mission.reward);
      msg(`${e.mission.icon} Daily mission complete: ${e.mission.text} (+${e.mission.reward}⭐)`, 'gold');
      sfx.fanfare();
    }
  }
  if (evs.length) { flushMeta(); ui.awardsDot(); return; }
  metaDirty = true;
  const now = performance.now();
  if (now - metaSaveT > 2000) flushMeta();
}
function flushMeta() { saveMeta(META); metaDirty = false; metaSaveT = performance.now(); }

const carryCap = () => UPGRADES.carry.tiers[G.upg.carry];
const whistleR = () => UPGRADES.whistle.tiers[G.upg.whistle];
const moveSpeed = () => PLAYER.speed * UPGRADES.speed.tiers[G.upg.speed];

// --- world generation (deterministic from seed) ------------------------------
function inField(x, y, pad = 0) {
  const dx = x - FIELD.x, dy = y - FIELD.y;
  return dx * dx + dy * dy < (FIELD.r - pad) * (FIELD.r - pad);
}
function genWorld() {
  const rng = mulberry32(G.seed);
  // props first (fixed rng order = deterministic spawn ids)
  G.props = [];
  // the tipped-open toy chest — source of the disaster; a real prop, so it
  // collides and spawns avoid it (fixed position, consumes no rng)
  G.props.push({ kind: 'chest', x: FIELD.x, y: FIELD.y - 30, r: 52, rot: 0.35 });
  const kinds = ['crate', 'rock', 'bench', 'planter', 'sign'];
  for (let i = 0; i < 30; i++) {
    const a = rng() * Math.PI * 2, d = Math.sqrt(rng()) * (FIELD.r - 110);
    G.props.push({ kind: kinds[(rng() * kinds.length) | 0],
      x: FIELD.x + Math.cos(a) * d, y: FIELD.y + Math.sin(a) * d,
      r: 16 + rng() * 12, rot: rng() * Math.PI * 2 });
  }
  // clusters, then spawns
  const clusters = [];
  for (let i = 0; i < 64; i++) {
    const a = rng() * Math.PI * 2, d = Math.sqrt(rng()) * (FIELD.r - 90);
    clusters.push({ x: FIELD.x + Math.cos(a) * d, y: FIELD.y + Math.sin(a) * d });
  }
  G.spawns = [];
  let id = 0;
  for (const s of SP) {
    for (let i = 0; i < s.qty; i++) {
      let x = FIELD.x, y = FIELD.y;
      for (let t = 0; t < 10; t++) {
        const c = clusters[(rng() * clusters.length) | 0];
        const a = rng() * Math.PI * 2, d = rng() * 85 + 8;
        x = c.x + Math.cos(a) * d; y = c.y + Math.sin(a) * d;
        if (!inField(x, y, 28)) continue;
        if (G.props.some(p => (p.x - x) ** 2 + (p.y - y) ** 2 < (p.r + 20) ** 2)) continue;
        break;
      }
      if (!inField(x, y, 28)) { x = FIELD.x + (rng() - 0.5) * 200; y = FIELD.y + (rng() - 0.5) * 200; }
      G.spawns.push({ id, sp: s.idx, x, y, st: 0 });
      id++;
    }
  }
  // tutorial guarantee: first Chicken spawn sits right beside the entrance
  const chick = G.spawns.find(s => SP[s.sp].key === 'chicken');
  if (chick) { chick.x = SPAWN_POINT.x + 70; chick.y = SPAWN_POINT.y - 50; }
  G.phys = new FieldPhysics(G.spawns, G.props, FIELD);
  G.phys.rebuildGrid();
  // landing knocks, throttled so a cascade can't machine-gun the speakers
  let lastThud = 0;
  G.phys.onLand = (x, y, speed) => {
    const now = performance.now();
    if (now - lastThud < 70) return;
    if ((x - G.player.x) ** 2 + (y - G.player.y) ** 2 > 620 * 620) return;
    lastThud = now;
    sfx.thud();
  };
  // decorative greenery outside the field (view-only, rng after spawns is fine)
  G.deco = [];
  for (let i = 0; i < 46; i++) {
    const x = rng() * WORLD.w, y = rng() * WORLD.h;
    if (inField(x, y, -60)) continue;
    if (HAB_KEYS.some(k => { const r = HABITATS[k].rect;
      return x > r.x - 40 && x < r.x + r.w + 40 && y > r.y - 40 && y < r.y + r.h + 40; })) continue;
    G.deco.push({ x, y, e: ['\u{1F333}', '\u{1F332}', '\u{1F33C}', '\u{1F33F}'][(rng() * 4) | 0], s: 26 + rng() * 22 });
  }
}

// --- save / load -------------------------------------------------------------
let resetting = false;   // guards the beforeunload autosave from resurrecting a wiped save
function saveGame() {
  if (resetting) return;
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({
      v: 1, seed: G.seed,
      placed: G.spawns.filter(s => s.st === 2).map(s => s.id),
      carried: G.carried,
      points: G.points, life: G.lifetimePoints,
      upg: G.upg, elapsed: Math.round(G.elapsed), best: G.best,
      tut: G.tut, set: G.settings, complete: G.complete,
    }));
  } catch (_) { /* storage full/blocked — play on */ }
}
function loadGame() {
  let d = null;
  try { d = JSON.parse(localStorage.getItem(SAVE_KEY)); } catch (_) {}
  if (!d || d.v !== 1) return false;
  G.seed = d.seed;
  genWorld();
  for (const id of d.placed || []) placeById(id, true);
  G.carried = (d.carried || []).filter(id => G.spawns[id] && G.spawns[id].st === 0)
    .slice(0, UPGRADES.carry.tiers[(d.upg && d.upg.carry) || 0]);
  for (const id of G.carried) G.spawns[id].st = 1;
  G.points = d.points || 0; G.lifetimePoints = d.life || G.points;
  Object.assign(G.upg, d.upg || {});
  G.elapsed = d.elapsed || 0; G.best = d.best || null;
  G.tut = d.tut || 0; Object.assign(G.settings, d.set || {});
  G.complete = !!d.complete;
  setMuted(G.settings.mute);
  return true;
}

// --- points & completion -----------------------------------------------------
function award(n, x, y) {
  G.points += n; G.lifetimePoints += n;
  if (x !== undefined) addFloat(`+${n} ⭐`, x, y, '#ffd75e');
  ui.points();
}
function placeById(id, silent) {
  // core placement mutation — shared by gameplay and save-restore
  const s = G.spawns[id]; if (!s || s.st === 2) return false;
  const sp = SP[s.sp], pen = penOf[s.sp], hab = pen.hab;
  s.st = 2;
  const ci = G.carried.indexOf(id);
  if (ci >= 0) { G.carried.splice(ci, 1); if (G.sel >= G.carried.length) G.sel = Math.max(0, G.carried.length - 1); }
  G.placedBySp[s.sp]++; G.placedByHab[hab.key]++; G.placedTotal++;
  if (ready3d) {
    r3d.updateSign(s.sp, G.placedBySp[s.sp], sp.qty);
    if (G.placedBySp[s.sp] === sp.qty) r3d.setPenFlags(G.placedBySp);   // pennant up
  }
  // life-size display (representative cap of 5; counter shows true count)
  if (G.displays[s.sp].length < 5) {
    // south-biased so standees don't visually spill over the pen behind them
    const d = { x: pen.x + 20 + Math.random() * (pen.w - 40),
                y: pen.y + pen.h * 0.42 + Math.random() * (pen.h * 0.58 - 42),
                tx: 0, ty: 0, t: 1 + Math.random() * 3, mode: 'idle', born: silent ? 1 : 0 };
    d.tx = d.x; d.ty = d.y;
    G.displays[s.sp].push(d);
  }
  if (!silent) {
    const px = pen.x + pen.w / 2, py = pen.y + pen.h / 2;
    award(POINTS.place, px, py - 14);
    sfx.correct(); setTimeout(() => sfx.transform(), 120);
    burst(px, py, sp.tint, 16);
    if (ready3d) {
      r3d.beam(px, py);                     // the transformation light pillar
      // splash instead of dust when the animal lands in a water enclosure
      if (hab.key === 'aquarium' || hab.key === 'pond') {
        r3d.ripple(px, py, 6, 1.6, 40);
        r3d.burst(px, py, '#cfeaff', 12);
      }
    }
    if (G.placedBySp[s.sp] === sp.qty) {
      award(POINTS.species);
      msg(`✅ Species complete! All ${sp.qty} ${sp.name}s are home! +${POINTS.species}⭐`, 'good');
      sfx.species();
    }
    if (G.placedByHab[hab.key] === hab.total) {
      award(POINTS.habitat);
      msg(`🎉 The ${hab.name} is fully restored! +${POINTS.habitat}⭐`, 'gold');
      sfx.fanfare();
      burst(px, py, '#ffd75e', 40);
    }
    const speciesCompleted = G.placedBySp[s.sp] === sp.qty;
    const habitatCompleted = G.placedByHab[hab.key] === hab.total;
    if (G.placedTotal === G.spawns.length && !G.complete) {
      G.complete = true;
      award(POINTS.zoo);
      if (G.best === null || G.elapsed < G.best) G.best = Math.round(G.elapsed);
      sfx.finale();
      metaEvents(onZooClean(META, metaCtx(), G.elapsed));
      saveGame();
      setTimeout(showEnd, 1200);
    }
    // retention layer: lifetime stats, badges, daily missions
    metaEvents(onPlaced(META, metaCtx(), {
      habKey: hab.key, speciesCompleted, habitatCompleted, speciesKey: sp.key }));
    ui.zoo(); ui.carry();
  }
  return true;
}

// --- gameplay actions --------------------------------------------------------
function nearestFieldSpawn(x, y, maxD) {
  let best = null, bd = maxD * maxD;
  for (const s of G.spawns) {
    if (s.st !== 0) continue;
    const d = (s.x - x) ** 2 + (s.y - y) ** 2;
    if (d < bd) { bd = d; best = s; }
  }
  return best;
}
function pickup(spawn) {
  if (!spawn || spawn.st !== 0) return false;
  if (G.carried.length >= carryCap()) {
    msg(`Your hands are full! (${carryCap()} max — upgrade your Animal Carrier)`, 'bad');
    sfx.denied();
    return false;
  }
  spawn.st = 1;
  spawn.py = 0; spawn.spin = 0;      // leaving the ground clears its physics state
  G.carried.push(spawn.id);
  G.sel = G.carried.length - 1;
  sfx.pop();
  if (G.tut === 0) { G.tut = 1; G.tutTargetSp = SP[spawn.sp]; ui.tut(); }
  ui.carry();
  return true;
}
function dropSelected() {
  if (!G.carried.length) return;
  const id = G.carried.splice(G.sel, 1)[0];
  const s = G.spawns[id];
  s.st = 0;
  s.x = G.player.x; s.y = G.player.y + 18;
  // toss it forward and let it arc, bounce and roll to a stop
  const a = (G.player.moveAngle ?? 0);
  if (G.phys) G.phys.toss(id, Math.sin(a), Math.cos(a), 90 + Math.random() * 40);
  if (G.sel >= G.carried.length) G.sel = Math.max(0, G.carried.length - 1);
  sfx.drop(); ui.carry();
}
function penAt(x, y, pad = 0) {
  for (const p of PENS)
    if (x > p.x - pad && x < p.x + p.w + pad && y > p.y - pad && y < p.y + p.h + pad) return p;
  return null;
}
function habAt(x, y) {
  for (const k of HAB_KEYS) {
    const r = HABITATS[k].rect;
    if (x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h) return HABITATS[k];
  }
  return null;
}
function tryPlaceSelected(auto) {
  if (!G.carried.length) return false;
  const p = G.player;
  const pad = (G.upg.wrangler >= 2 && auto) ? WRANGLER_PAD : 0;
  // which pen are we in / near?
  const pen = penAt(p.x, p.y, 0) || (pad ? penAt(p.x, p.y, pad) : null);
  if (!pen) {
    if (!auto) {
      const hab = habAt(p.x, p.y);
      if (hab) msg(`Step into a species section to place an animal.`, '');
    }
    return false;
  }
  // manual QoL: if the selected animal doesn't match but a carried one does,
  // switch selection (navigation was still done by the player)
  let idx = G.sel;
  if (SP[G.carried[idx] !== undefined ? G.spawns[G.carried[idx]].sp : -1] !== pen.sp) {
    const alt = G.carried.findIndex(id => G.spawns[id].sp === pen.sp.idx);
    if (alt >= 0 && (!auto || G.upg.wrangler >= 3)) idx = alt;
  }
  const id = G.carried[idx];
  if (id === undefined) return false;
  const s = G.spawns[id], sp = SP[s.sp];
  if (s.sp === pen.sp.idx) {
    G.sel = idx;
    placeById(id, false);
    if (G.tut === 2 || G.tut === 1) { G.tut = 3; ui.tut(); }
    return true;
  }
  if (!auto) {
    // wrong section — soft rejection, never delete (brief §7)
    onWrong(META); saveMeta(META);
    const correctPen = penOf[s.sp];
    if (correctPen.hab === pen.hab)
      msg(`Almost! That's the ${pen.sp.name} section — look for the ${sp.name} pen nearby.`, 'bad');
    else
      msg(`The ${sp.name} lives in the ${correctPen.hab.name} ${correctPen.hab.emoji} — take it there!`, 'bad');
    sfx.wrong();
    flashPen(pen, '#ff5a4a');
  }
  return false;
}
function cycleCarry(dir) {
  if (G.carried.length < 2) return;
  G.sel = (G.sel + dir + G.carried.length) % G.carried.length;
  sfx.select(); ui.carry();
}
function actionKey() {
  // E / tap: pickup first, else place
  const near = nearestFieldSpawn(G.player.x, G.player.y, REACH);
  if (near) { pickup(near); return; }
  tryPlaceSelected(false);
}

// --- upgrades ----------------------------------------------------------------
function buyUpgrade(key) {
  const u = UPGRADES[key], t = G.upg[key];
  if (t >= u.max) return false;
  const cost = u.costs[t];
  if (G.points < cost) { sfx.denied(); return false; }
  G.points -= cost;
  G.upg[key] = t + 1;
  sfx.buy();
  if (key === 'whistle') sfx.whistleUp();
  msg(`${u.icon} ${u.name} → ${u.desc(G.upg[key])}`, 'good');
  ui.points(); ui.upgrades(); ui.carry();
  saveGame();
  return true;
}

// --- particles / floats / pen flashes (rendered by render3d) -----------------
function burst(x, y, color, n) {
  if (!G.settings.particles || !ready3d) return;
  r3d.burst(x, y, color, n);
}
function addFloat(text, x, y, color) {
  if (ready3d) r3d.addFloat(text, x, y, color);
}
function flashPen(pen, color) { if (ready3d) r3d.flashPen(pen, color); }

// --- messages ----------------------------------------------------------------
const msgsEl = document.getElementById('msgs');
function msg(text, cls) {
  const d = document.createElement('div');
  d.className = 'msg' + (cls ? ' ' + cls : '');
  d.textContent = text;
  msgsEl.appendChild(d);
  while (msgsEl.children.length > 3) msgsEl.firstChild.remove();
  setTimeout(() => { d.style.opacity = '0'; d.style.transition = 'opacity .4s'; }, 3200);
  setTimeout(() => d.remove(), 3700);
}

// --- input -------------------------------------------------------------------
const keys = {};
let mouse = { x: 0, y: 0, wx: 0, wy: 0 };
window.addEventListener('keydown', e => {
  if (e.repeat) return;
  unlock();
  const k = e.key.toLowerCase();
  keys[k] = true;
  if (k === 'e' || k === ' ') { actionKey(); e.preventDefault(); }
  if (k === 'q') dropSelected();
  if (k === 'u') togglePanel('ov-upg');
  if (k === 'g') togglePanel('ov-guide');
  if (k === 'b') togglePanel('ov-awards');
  if (k === 'escape') { hide('ov-upg'); hide('ov-guide'); hide('ov-awards'); }
  if (k === '=' || k === '+') zoomBy(-0.15);
  if (k === '-' || k === '_') zoomBy(0.15);
  if (k >= '1' && k <= '5') { const i = +k - 1; if (i < G.carried.length) { G.sel = i; sfx.select(); ui.carry(); } }
  if (k === 'tab') { cycleCarry(1); e.preventDefault(); }
});
window.addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });
function zoomBy(d) {
  if (!ready3d) return;
  G.settings.zoom = r3d.setZoom(r3d.getZoom() + d);
  saveGame();
}
window.addEventListener('wheel', e => {
  if (document.getElementById('ov-upg').style.display === 'flex' ||
      document.getElementById('ov-guide').style.display === 'flex' ||
      document.getElementById('ov-awards').style.display === 'flex') return;
  // shift+wheel (or ctrl) zooms the camera; plain wheel cycles the carry slots
  if (e.shiftKey || e.ctrlKey) { zoomBy(e.deltaY > 0 ? 0.12 : -0.12); e.preventDefault(); return; }
  cycleCarry(e.deltaY > 0 ? 1 : -1);
}, { passive: false });
cv.addEventListener('mousemove', e => {
  mouse.x = e.clientX; mouse.y = e.clientY;
  const gp = ready3d && r3d.groundPoint(e.clientX, e.clientY);
  if (gp) { mouse.wx = gp.x; mouse.wy = gp.y; }
});
cv.addEventListener('mousedown', e => {
  unlock();
  const gp = ready3d && r3d.groundPoint(e.clientX, e.clientY);
  if (gp) {
    const s = nearestFieldSpawn(gp.x, gp.y, 34);
    if (s && (s.x - G.player.x) ** 2 + (s.y - G.player.y) ** 2 < REACH * REACH) { pickup(s); return; }
  }
  actionKey();
});

// touch
const touchState = { joy: false, jx: 0, jy: 0 };
function setupTouch() {
  const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
  if (!isTouch) return;
  document.getElementById('touch').style.display = 'block';
  const joy = document.getElementById('joy'), nub = document.getElementById('joy-nub');
  let jid = null;
  joy.addEventListener('pointerdown', e => { jid = e.pointerId; joy.setPointerCapture(jid); unlock(); });
  joy.addEventListener('pointermove', e => {
    if (e.pointerId !== jid) return;
    const r = joy.getBoundingClientRect();
    let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    const d = Math.hypot(dx, dy) || 1, m = Math.min(d, 46);
    dx = dx / d * m; dy = dy / d * m;
    touchState.joy = true; touchState.jx = dx / 46; touchState.jy = dy / 46;
    nub.style.left = (38 + dx) + 'px'; nub.style.top = (38 + dy) + 'px';
  });
  const end = e => {
    if (e.pointerId !== jid) return;
    jid = null; touchState.joy = false; touchState.jx = touchState.jy = 0;
    nub.style.left = '38px'; nub.style.top = '38px';
  };
  joy.addEventListener('pointerup', end); joy.addEventListener('pointercancel', end);
  // two-finger pinch = camera zoom
  const pts = new Map();
  let pinch0 = 0, zoom0 = 1;
  cv.addEventListener('pointerdown', e => { if (e.pointerType === 'touch') pts.set(e.pointerId, e); });
  cv.addEventListener('pointermove', e => {
    if (e.pointerType !== 'touch' || !pts.has(e.pointerId)) return;
    pts.set(e.pointerId, e);
    if (pts.size !== 2) return;
    const [a, b] = [...pts.values()];
    const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    if (!pinch0) { pinch0 = d; zoom0 = r3d.getZoom(); return; }
    G.settings.zoom = r3d.setZoom(zoom0 * (pinch0 / Math.max(1, d)));
  });
  const endPt = e => { pts.delete(e.pointerId); if (pts.size < 2) { if (pinch0) saveGame(); pinch0 = 0; } };
  cv.addEventListener('pointerup', endPt);
  cv.addEventListener('pointercancel', endPt);
  document.getElementById('tb-act').addEventListener('pointerdown', () => { unlock(); actionKey(); });
  document.getElementById('tb-drop').addEventListener('pointerdown', () => dropSelected());
  document.getElementById('tb-cycle').addEventListener('pointerdown', () => cycleCarry(1));
}

// --- collision ---------------------------------------------------------------
function collide(p) {
  const r = PLAYER.r;
  p.x = Math.max(40, Math.min(WORLD.w - 40, p.x));
  p.y = Math.max(40, Math.min(WORLD.h - 40, p.y));
  for (const w of walls) {
    const nx = Math.max(w.x, Math.min(w.x + w.w, p.x));
    const ny = Math.max(w.y, Math.min(w.y + w.h, p.y));
    const dx = p.x - nx, dy = p.y - ny, d2 = dx * dx + dy * dy;
    if (d2 < r * r && d2 > 0.0001) {
      const d = Math.sqrt(d2);
      p.x = nx + dx / d * r; p.y = ny + dy / d * r;
    } else if (d2 <= 0.0001) { p.y = w.y - r; }
  }
  for (const pr of G.props) {
    const dx = p.x - pr.x, dy = p.y - pr.y, rr = r + pr.r, d2 = dx * dx + dy * dy;
    if (d2 < rr * rr && d2 > 0.0001) {
      const d = Math.sqrt(d2);
      p.x = pr.x + dx / d * rr; p.y = pr.y + dy / d * rr;
    }
  }
}

// --- sim update --------------------------------------------------------------
let lastHab = null;
function update(dt) {
  const p = G.player;
  // movement
  let ix = 0, iy = 0;
  if (keys['w'] || keys['arrowup']) iy -= 1;
  if (keys['s'] || keys['arrowdown']) iy += 1;
  if (keys['a'] || keys['arrowleft']) ix -= 1;
  if (keys['d'] || keys['arrowright']) ix += 1;
  if (touchState.joy) { ix = touchState.jx; iy = touchState.jy; }
  const mag = Math.hypot(ix, iy);
  p.moving = mag > 0.01;
  if (p.moving) {
    const sp = moveSpeed();
    p.x += ix / mag * Math.min(1, mag) * sp * dt;
    p.y += iy / mag * Math.min(1, mag) * sp * dt;
    if (ix) p.face = ix > 0 ? 1 : -1;
    p.moveAngle = Math.atan2(ix, iy);
    collide(p);
  }
  // physics: the keeper ploughs a furrow through the toy pile
  if (G.phys) {
    const awake = G.phys.update(dt, p.x, p.y, PLAYER.r);
    G.gridT -= dt;
    if (G.gridT <= 0) { G.phys.rebuildGrid(); G.gridT = 0.5; }
    // dry shuffle while actually pushing toys around
    G.rustleT = (G.rustleT || 0) - dt;
    if (awake > 3 && p.moving && G.rustleT <= 0) { sfx.rustle(); G.rustleT = 0.16; }
  }

  // footfalls kick up dust on sand, clippings on grass — the surface tells you
  // where you are without looking down
  if (p.moving && ready3d && G.settings.particles) {
    G.stepT = (G.stepT || 0) - dt;
    if (G.stepT <= 0) {
      G.stepT = 0.30;
      const onSand = inField(p.x, p.y, -20);
      const inHab = habAt(p.x, p.y);
      burst(p.x, p.y - 6, onSand ? '#cbb68d' : inHab ? '#b9a98a' : '#6f9a52', onSand ? 4 : 3);
    }
  }

  // trail for carried minis (world positions of held animals live here too)
  G.trail.unshift({ x: p.x, y: p.y });
  if (G.trail.length > 60) G.trail.pop();
  G.carriedPos = G.carried.map((id, i) => {
    const t = G.trail[Math.min(G.trail.length - 1, (i + 1) * 7)] || p;
    const s = G.spawns[id];
    s.x = t.x; s.y = t.y;
    return { x: t.x, y: t.y };
  });

  // timer runs until the zoo is clean
  if (!G.complete) G.elapsed += dt;

  // whistle magnet
  const wr = whistleR();
  if (wr > 0 && G.carried.length < carryCap()) {
    for (const s of G.spawns) {
      if (s.st !== 0) continue;
      const dx = p.x - s.x, dy = p.y - s.y, d2 = dx * dx + dy * dy;
      if (d2 < wr * wr && d2 > 1) {
        const d = Math.sqrt(d2), pull = 95 * dt;
        s.x += dx / d * pull; s.y += dy / d * pull;
        if (d < PLAYER.r + 15 && G.carried.length < carryCap()) pickup(s);
      }
    }
  }

  // wrangler auto-place
  G.wranglerCd -= dt;
  if (G.upg.wrangler > 0 && G.carried.length && G.wranglerCd <= 0) {
    if (tryPlaceSelected(true)) G.wranglerCd = 0.4;
  }

  // habitat presence HUD + ambient bed
  const hab = habAt(p.x, p.y);
  if (hab !== lastHab) {
    lastHab = hab; ui.habitat(hab);
    const AMB = { aquarium: 'water', pond: 'water', reptile: 'house', butterfly: 'house' };
    ambience(hab ? (AMB[hab.key] || 'outdoor') : 'outdoor');
  } else if (hab) ui.habitatProgress(hab);

  // tutorial step 1→2 transition (arrived at habitat)
  if (G.tut === 1 && G.tutTargetSp && hab && hab.key === G.tutTargetSp.hab) { G.tut = 2; ui.tut(); }

  // life-size display wander (only for habitats near the player)
  for (const k of HAB_KEYS) {
    const r = HABITATS[k].rect;
    const cxh = r.x + r.w / 2, cyh = r.y + r.h / 2;
    if ((cxh - p.x) ** 2 + (cyh - p.y) ** 2 > 1200 * 1200) continue;
    for (const s of HABITATS[k].species) {
      for (const d of G.displays[s.idx]) {
        d.born = Math.min(1, d.born + dt * 2.2);
        d.t -= dt;
        if (d.t <= 0) {
          const roll = Math.random();
          if (d.mode === 'idle' && roll < 0.42) {
            const pen = penOf[s.idx];
            d.tx = pen.x + 18 + Math.random() * (pen.w - 36);
            d.ty = pen.y + pen.h * 0.42 + Math.random() * (pen.h * 0.58 - 42);
            d.mode = 'walk';
          } else if (roll < 0.60) { d.mode = 'graze'; d.t = 2 + Math.random() * 3.5; }
          else if (roll < 0.74) { d.mode = 'look'; d.t = 1.4 + Math.random() * 2; }
          else if (roll < 0.86) { d.mode = 'sleep'; d.t = 3 + Math.random() * 4; continue; }
          else {
            d.mode = 'idle';
            // an occasional call, but only if you're close enough to hear it
            if (Math.random() < 0.30 &&
                (d.x - p.x) ** 2 + (d.y - p.y) ** 2 < 520 * 520) {
              sfx.call(s.idx);
              if (ready3d) r3d.burst(d.x, d.y, '#ffffff', 3);
            }
          }
          if (d.mode !== 'sleep') d.t = 1.5 + Math.random() * 3;
        }
        if (d.mode === 'walk') {
          const dx = d.tx - d.x, dy = d.ty - d.y, dd = Math.hypot(dx, dy);
          if (dd < 3) d.mode = 'idle';
          else { const v = 26 * dt; d.x += dx / dd * v; d.y += dy / dd * v; }
        }
      }
    }
  }

}

// --- per-frame view sync (render3d draws the world) --------------------------
let simT = 0;
function tutorialTarget() {
  if (G.tut >= 3) return null;
  if (G.tut === 0) {
    const chick = G.spawns.find(s => s.st === 0 && SP[s.sp].key === 'chicken');
    const target = chick || G.spawns.find(s => s.st === 0);
    return target ? { x: target.x, y: target.y } : null;
  }
  if (!G.tutTargetSp) return null;
  const hab = HABITATS[G.tutTargetSp.hab];
  if (G.tut === 1) return hab.gatePos ? { x: hab.gatePos.x, y: hab.gatePos.y } : null;
  const pen = penOf[G.tutTargetSp.idx];
  return { x: pen.x + pen.w / 2, y: pen.y + pen.h / 2 };
}
function carryWaypoint() {
  // where does the SELECTED carried animal belong? (tutorial owns the guidance
  // until step 3, so we stay out of its way)
  if (G.tut < 3 || !G.carried.length) return null;
  const id = G.carried[G.sel];
  if (id === undefined) return null;
  const pen = penOf[G.spawns[id].sp];
  return { x: pen.x + pen.w / 2, y: pen.y + pen.h / 2, w: pen.w, h: pen.h };
}
function view(dt) {
  const wr = whistleR();
  const nearP = nearestFieldSpawn(G.player.x, G.player.y, REACH);
  const hover = nearestFieldSpawn(mouse.wx, mouse.wy, 30);
  ui.tip(hover);
  r3d.frame({
    G, simT, dt, nearSpawn: nearP, tutTarget: tutorialTarget(),
    waypoint: carryWaypoint(),
    whistleRadius: wr, showWhistle: wr > 0 && G.carried.length < carryCap(),
    carriedPos: G.carriedPos || [], moving: G.player.moving, moveAngle: G.player.moveAngle,
  });
}

// --- minimap -----------------------------------------------------------------
let mmBG = null;
function renderMMBG() {
  mmBG = document.createElement('canvas');
  mmBG.width = 316; mmBG.height = 316;
  const c = mmBG.getContext('2d'), k = 316 / WORLD.w;
  c.fillStyle = '#22301f'; c.fillRect(0, 0, 316, 316);
  c.fillStyle = '#c9b784';
  c.beginPath(); c.arc(FIELD.x * k, FIELD.y * k, FIELD.r * k, 0, Math.PI * 2); c.fill();
  for (const hk of HAB_KEYS) {
    const h = HABITATS[hk], r = h.rect;
    c.fillStyle = h.pen;
    c.fillRect(r.x * k, r.y * k, r.w * k, r.h * k);
  }
}
function drawMinimap() {
  if (!mmBG) renderMMBG();
  const c = mx2, k = 316 / WORLD.w;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.drawImage(mmBG, 0, 0);
  // completion ticks
  c.font = '18px "Segoe UI Emoji", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  for (const hk of HAB_KEYS) {
    const h = HABITATS[hk], r = h.rect;
    if (G.placedByHab[hk] >= h.total) c.fillText('✅', (r.x + r.w / 2) * k, (r.y + r.h / 2) * k);
  }
  // tutorial pulse
  if (G.tut >= 1 && G.tut < 3 && G.tutTargetSp) {
    const r = HABITATS[G.tutTargetSp.hab].rect;
    c.globalAlpha = 0.5 + 0.4 * Math.sin(simT * 5);
    c.strokeStyle = '#ffd75e'; c.lineWidth = 3;
    c.strokeRect(r.x * k - 2, r.y * k - 2, r.w * k + 4, r.h * k + 4);
    c.globalAlpha = 1;
  }
  // remaining animals as faint dots — the endgame straggler-finder. Sampled
  // (every 4th) so 1,500 dots never cost anything; density still reads true.
  if (!G.complete) {
    c.fillStyle = 'rgba(255,255,255,.55)';
    for (let i = 0; i < G.spawns.length; i += 4) {
      const s = G.spawns[i];
      if (s.st !== 0) continue;
      c.fillRect(s.x * k - 1, s.y * k - 1, 2, 2);
    }
    // when only a handful are left, mark every one clearly
    const left = G.spawns.length - G.placedTotal;
    if (left > 0 && left <= 40) {
      c.fillStyle = '#ffd75e';
      for (const s of G.spawns) {
        if (s.st !== 0) continue;
        c.beginPath(); c.arc(s.x * k, s.y * k, 3, 0, Math.PI * 2); c.fill();
      }
    }
  }
  // carry waypoint: dashed line from you to the target pen + a pulsing marker
  const wp = carryWaypoint();
  if (wp) {
    c.save();
    c.strokeStyle = 'rgba(111,232,255,.85)'; c.lineWidth = 2; c.setLineDash([5, 4]);
    c.beginPath(); c.moveTo(G.player.x * k, G.player.y * k); c.lineTo(wp.x * k, wp.y * k); c.stroke();
    c.setLineDash([]);
    c.strokeStyle = '#6fe8ff'; c.lineWidth = 2.5;
    c.beginPath(); c.arc(wp.x * k, wp.y * k, 5 + Math.sin(simT * 4) * 1.8, 0, Math.PI * 2); c.stroke();
    c.restore();
  }
  // player
  c.fillStyle = '#ffffff';
  c.beginPath(); c.arc(G.player.x * k, G.player.y * k, 5, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#4a7d52';
  c.beginPath(); c.arc(G.player.x * k, G.player.y * k, 3.4, 0, Math.PI * 2); c.fill();
}

// --- UI ----------------------------------------------------------------------
function show(id) { document.getElementById(id).style.display = 'flex'; }
function hide(id) { document.getElementById(id).style.display = 'none'; }
function togglePanel(id) {
  const el = document.getElementById(id);
  const open = el.style.display === 'flex';
  hide('ov-upg'); hide('ov-guide'); hide('ov-awards');
  if (!open) {
    show(id);
    if (id === 'ov-upg') { ui.upgrades(); if (G.tut === 3) { G.tut = 4; ui.tut(); msg('The rest of the zoo needs you! 🦁', 'good'); saveGame(); } }
    if (id === 'ov-guide') ui.guide();
    if (id === 'ov-awards') ui.awards();
  }
  sfx.click();
}

const ui = {
  zoo() {
    const total = G.spawns.length || 1500;
    const pct = Math.floor(G.placedTotal / total * 100);
    document.getElementById('zoo-pct').textContent = pct + '%';
    document.querySelector('#zoo-bar > div').style.width = (G.placedTotal / total * 100) + '%';
    const left = total - G.placedTotal;
    document.getElementById('zoo-sub').innerHTML =
      (left > 0 ? `${left.toLocaleString()} animal${left === 1 ? '' : 's'} still loose` : 'The zoo is clean!') +
      ` &nbsp;•&nbsp; <span id="timer">${fmtTime(G.elapsed)}</span>`;
  },
  points() {
    document.getElementById('points').textContent = `⭐ ${G.points.toLocaleString()}`;
    const dot = document.getElementById('upg-dot');
    const affordable = Object.keys(UPGRADES).some(k =>
      G.upg[k] < UPGRADES[k].max && G.points >= UPGRADES[k].costs[G.upg[k]]);
    dot.style.display = affordable ? 'inline' : 'none';
  },
  habitat(hab) {
    const el = document.getElementById('top-left');
    if (!hab) { el.style.display = 'none'; return; }
    el.style.display = 'block';
    document.getElementById('tl-name').textContent = `${hab.emoji} ${hab.name}`;
    this.habitatProgress(hab);
  },
  habitatProgress(hab) {
    document.getElementById('tl-prog').textContent =
      `${G.placedByHab[hab.key]} / ${hab.total} returned` +
      (G.placedByHab[hab.key] >= hab.total ? ' — RESTORED! 🎉' : '');
  },
  carry() {
    const el = document.getElementById('carry');
    el.innerHTML = '';
    const cap = carryCap();
    for (let i = 0; i < cap; i++) {
      const d = document.createElement('div');
      d.className = 'slot' + (i === G.sel && i < G.carried.length ? ' sel' : '');
      if (i < G.carried.length) {
        const sp = SP[G.spawns[G.carried[i]].sp];
        const ic = r3d.getIcon(sp.key);
        d.innerHTML = `<div class="ring" style="border-color:${sp.tint}"></div>` +
          (ic ? `<img src="${ic}" alt="${sp.name}">` : sp.emoji);
        d.style.pointerEvents = 'auto';
        d.addEventListener('pointerdown', () => { G.sel = i; sfx.select(); ui.carry(); });
      }
      el.appendChild(d);
    }
    if (cap < 5) {
      const d = document.createElement('div');
      d.className = 'slot locked'; d.textContent = '🔒';
      el.appendChild(d);
    }
    const hint = document.getElementById('carry-hint');
    if (G.carried.length) {
      const sp = SP[G.spawns[G.carried[G.sel]].sp];
      const hab = HABITATS[sp.hab];
      hint.style.display = 'block';
      hint.innerHTML = `<b>${sp.name}</b> — lives in the ${hab.emoji} ${hab.name}`;
    } else hint.style.display = 'none';
  },
  tip(spawn) {
    const el = document.getElementById('tip');
    if (!spawn) { el.style.display = 'none'; return; }
    const sp = SP[spawn.sp], hab = HABITATS[sp.hab];
    el.style.display = 'block';
    el.innerHTML = `<b>${sp.name}</b> · ${hab.emoji} ${hab.name}`;
    el.style.left = Math.min(VW - 190, mouse.x + 14) + 'px';
    el.style.top = (mouse.y - 34) + 'px';
  },
  tut() {
    const el = document.getElementById('tut');
    if (G.tut >= 4) { el.style.display = 'none'; return; }
    const t = G.tutTargetSp;
    const lines = [
      `A zoo disaster! <b>Walk to the glowing animal</b> and press <b>E</b> (or tap ✋) to pick it up.`,
      t ? `That's a <b>${t.name}</b>! Carry it to the <b>${HABITATS[t.hab].emoji} ${HABITATS[t.hab].name}</b> — follow the arrow.` : '',
      t ? `Now find the <b>${t.name} section</b> inside and step in — press <b>E</b> to set it free!` : '',
      `Amazing! It grew to full size! 🎉 You earned <b>Zoo Points</b> — open <b>⬆️ Upgrades</b> to spend them.`,
    ];
    el.style.display = 'block';
    el.innerHTML = lines[G.tut] || '';
  },
  upgrades() {
    const list = document.getElementById('upg-list');
    list.innerHTML = '';
    for (const key of Object.keys(UPGRADES)) {
      const u = UPGRADES[key], t = G.upg[key];
      const row = document.createElement('div');
      row.className = 'upg-row';
      const pips = '●'.repeat(t) + '○'.repeat(u.max - t);
      const next = t < u.max ? u.costs[t] : null;
      row.innerHTML = `
        <div class="ic">${u.icon}</div>
        <div class="mid">
          <div class="nm">${u.name}</div>
          <div class="ds">${u.desc(t)}${t < u.max ? `<br><span style="opacity:.7">Next: ${u.desc(t + 1)}</span>` : ''}</div>
          <div class="pips">${pips}</div>
        </div>
        <button data-k="${key}" ${next === null || G.points < next ? 'disabled' : ''}>
          ${next === null ? 'MAX' : `<span class="c">⭐ ${next.toLocaleString()}</span>`}
        </button>`;
      row.querySelector('button').addEventListener('click', () => buyUpgrade(key));
      list.appendChild(row);
    }
  },
  qualityLabel() {
    const b = document.getElementById('btn-quality');
    if (b) b.textContent = `🎚️ Graphics: ${r3d.QUALITY[G.settings.quality]?.label || 'High'}`;
  },
  awardsDot() {
    const ms = missionsFor(META.day);
    const any = ms.some((m, i) => !META.claimed[i] && META.prog[i] >= m.goal);
    const dot = document.getElementById('awd-dot');
    if (dot) dot.style.display = any ? 'inline' : 'none';
  },
  awards() {
    const ms = missionsFor(META.day);
    const list = document.getElementById('missions');
    list.innerHTML = '<div style="font-weight:700;color:var(--gold);font-size:14px">📋 Today\'s Missions</div>';
    ms.forEach((m, i) => {
      const p = Math.min(META.prog[i], m.goal), done = META.claimed[i] || p >= m.goal;
      const row = document.createElement('div');
      row.className = 'mrow' + (done ? ' done' : '');
      row.innerHTML = `
        <div class="ic">${m.icon}</div>
        <div class="mid">
          <div class="mt">${m.text}${done ? ' ✓' : ''}</div>
          <div class="mbar"><div style="width:${p / m.goal * 100}%"></div></div>
        </div>
        <div class="rw">${done ? 'CLAIMED' : `⭐ ${m.reward}`}</div>`;
      list.appendChild(row);
    });
    const grid = document.getElementById('badge-grid');
    grid.innerHTML = '';
    for (const b of BADGES) {
      const got = !!META.badges[b.id];
      const d = document.createElement('div');
      d.className = 'badge' + (got ? ' got' : '');
      d.innerHTML = `<div class="bi">${b.icon}</div><div class="bn">${b.name}</div>` +
        `<div class="bd">${b.desc}</div>`;
      grid.appendChild(d);
    }
    const got = BADGES.filter(b => META.badges[b.id]).length;
    document.getElementById('meta-stats').innerHTML = `
      <div>Badges earned</div><div><b>${got} / ${BADGES.length}</b></div>
      <div>Animals returned (lifetime)</div><div><b>${META.lifetime.toLocaleString()}</b></div>
      <div>Species completed</div><div><b>${Object.keys(META.speciesEver || {}).length} / 120</b></div>
      <div>Best streak</div><div><b>${META.bestStreak}</b></div>
      <div>Zoos cleaned</div><div><b>${META.zooCleans}</b></div>
      <div>Best time</div><div><b>${META.bestTime !== null ? fmtTime(META.bestTime) : '—'}</b></div>`;
    this.awardsDot();
  },
  guide() {
    const grid = document.getElementById('guide-grid');
    grid.innerHTML = '';
    for (const k of HAB_KEYS) {
      const h = HABITATS[k];
      const hd = document.createElement('div');
      hd.className = 'g-hab';
      hd.textContent = `${h.emoji} ${h.name} — ${G.placedByHab[k]}/${h.total}`;
      grid.appendChild(hd);
      for (const s of h.species) {
        const d = document.createElement('div');
        const done = G.placedBySp[s.idx] >= s.qty;
        const ic = r3d.getIcon(s.key);
        d.innerHTML = `${ic ? `<img class="gicon" src="${ic}" alt="">` : s.emoji} ${s.name}` +
          ` <span style="opacity:.7;float:right">${G.placedBySp[s.idx]}/${s.qty}${done ? ' ✅' : ''}</span>`;
        grid.appendChild(d);
      }
    }
  },
};

function fmtTime(sec) {
  sec = Math.floor(sec);
  const h = (sec / 3600) | 0, m = ((sec % 3600) / 60) | 0, s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

function showEnd() {
  const st = document.getElementById('end-stats');
  st.innerHTML = `
    <div>Completion time</div><div><b>${fmtTime(G.elapsed)}</b></div>
    <div>Personal best</div><div><b>${G.best !== null ? fmtTime(G.best) : '—'}</b></div>
    <div>Animals returned</div><div><b>${G.placedTotal.toLocaleString()}</b></div>
    <div>Species restored</div><div><b>${SP.length}</b></div>
    <div>Habitats restored</div><div><b>${HAB_KEYS.length}</b></div>
    <div>Lifetime Zoo Points</div><div><b>⭐ ${G.lifetimePoints.toLocaleString()}</b></div>`;
  show('ov-end');
}

function newZoo() {
  // fresh scatter; points, upgrades and best times persist (brief §9)
  G.seed = (Math.random() * 1e9) | 0;
  G.carried = []; G.sel = 0;
  G.placedBySp.fill(0);
  for (const k of HAB_KEYS) G.placedByHab[k] = 0;
  G.placedTotal = 0; G.complete = false; G.elapsed = 0;
  G.displays = SP.map(() => []);
  G.player.x = SPAWN_POINT.x; G.player.y = SPAWN_POINT.y;
  genWorld();
  if (ready3d) { r3d.rebuildDynamic(G.props, G.deco); r3d.refreshAllSigns(G.placedBySp); }
  hide('ov-end');
  // the disaster happens in front of you: toys burst out of the toy chest
  if (G.phys) {
    const chest = G.props.find(p => p.kind === 'chest');
    if (chest) { G.phys.spill(chest.x, chest.y); sfx.drop(); }
  }
  msg('A fresh disaster! 1,500 animals scattered again — good luck, Zookeeper! 🧹', 'gold');
  ui.zoo(); ui.carry(); ui.points();
  saveGame();
}

// --- buttons -----------------------------------------------------------------
document.getElementById('btn-upg').addEventListener('click', () => togglePanel('ov-upg'));
document.getElementById('btn-guide').addEventListener('click', () => togglePanel('ov-guide'));
document.getElementById('btn-awards').addEventListener('click', () => togglePanel('ov-awards'));
document.getElementById('btn-awards-close').addEventListener('click', () => hide('ov-awards'));
document.getElementById('btn-upg-close').addEventListener('click', () => hide('ov-upg'));
document.getElementById('btn-guide-close').addEventListener('click', () => hide('ov-guide'));
document.getElementById('btn-newzoo').addEventListener('click', newZoo);
document.getElementById('btn-mute').addEventListener('click', e => {
  G.settings.mute = !G.settings.mute; setMuted(G.settings.mute);
  e.target.textContent = G.settings.mute ? '🔇 Sound: Off' : '🔊 Sound: On';
  saveGame();
});
document.getElementById('btn-parts').addEventListener('click', e => {
  G.settings.particles = !G.settings.particles;
  e.target.textContent = G.settings.particles ? '✨ Particles: On' : '✨ Particles: Off';
  saveGame();
});
document.getElementById('btn-quality').addEventListener('click', () => {
  const order = ['low', 'med', 'high'];
  const next = order[(order.indexOf(G.settings.quality) + 1) % 3];
  G.settings.quality = next;
  saveGame();
  // grass density and shadow-map size are baked when the world is built, so the
  // only honest way to apply a change is a reload
  if (confirm(`Graphics set to ${r3d.QUALITY[next].label}. Reload now to apply?`)) location.reload();
  else ui.qualityLabel();
});
document.getElementById('btn-reset').addEventListener('click', () => {
  if (confirm('Wipe your save (points, upgrades, progress, badges) and start over?')) {
    resetting = true;                    // or beforeunload's autosave writes it right back
    localStorage.removeItem(SAVE_KEY);
    localStorage.removeItem(META_KEY);
    location.reload();
  }
});

// --- main loop (setInterval so the sim survives hidden tabs) -----------------
let lastT = performance.now();
setInterval(() => {
  const now = performance.now();
  let dt = (now - lastT) / 1000;
  lastT = now;
  dt = Math.min(dt, 0.1);
  simT += dt;
  update(dt);
  if (!document.hidden && ready3d) { view(dt); drawMinimap(); }
}, 1000 / 60);

// live timer readout (the rest of ui.zoo only refreshes on placements)
setInterval(() => {
  const t = document.getElementById('timer');
  if (t) t.textContent = fmtTime(G.elapsed);
}, 1000);

// autosave
setInterval(() => { saveGame(); if (metaDirty) flushMeta(); }, 8000);
window.addEventListener('beforeunload', () => { saveGame(); if (metaDirty) flushMeta(); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { saveGame(); if (metaDirty) flushMeta(); }
});

// --- debug / test API --------------------------------------------------------
window.__ctz = {
  G, SP, HABITATS, PENS, penOf,
  state() {
    return {
      placed: G.placedTotal, total: G.spawns.length, points: G.points,
      carried: G.carried.length, upg: { ...G.upg }, complete: G.complete,
      habs: Object.fromEntries(HAB_KEYS.map(k => [k, G.placedByHab[k]])),
      elapsed: Math.round(G.elapsed), errors: __ctzErrors.length,
    };
  },
  tp(x, y) { G.player.x = x; G.player.y = y; },
  pickNearest() { return pickup(nearestFieldSpawn(G.player.x, G.player.y, REACH)); },
  place() { return tryPlaceSelected(false); },
  sweep(n = 50) {
    // full loop through the REAL code paths: teleport → pickup → teleport → place
    let done = 0;
    // drain whatever is already in hand first — otherwise a full carry (cap 1)
    // makes the very first pickup fail and the sweep silently stops at 0
    while (G.carried.length) {
      const pen0 = penOf[G.spawns[G.carried[0]].sp];
      this.tp(pen0.x + pen0.w / 2, pen0.y + pen0.h / 2);
      if (!tryPlaceSelected(false)) break;
    }
    for (const s of G.spawns) {
      if (done >= n) break;
      if (s.st !== 0) continue;
      this.tp(s.x, s.y);
      if (!pickup(s)) break;
      const pen = penOf[s.sp];
      this.tp(pen.x + pen.w / 2, pen.y + pen.h / 2);
      if (!tryPlaceSelected(false)) break;
      done++;
    }
    ui.zoo(); ui.points();
    return { swept: done, ...this.state() };
  },
  give(n) { award(n); },
  buy: buyUpgrade,
  save() { saveGame(); flushMeta(); },
  load: loadGame,
  hardReset() { resetting = true; localStorage.removeItem(SAVE_KEY); localStorage.removeItem(META_KEY); location.reload(); },
  meta: () => META,
  zoom(z) { if (z !== undefined) { G.settings.zoom = r3d.setZoom(z); saveGame(); } return r3d.getZoom(); },
  rstats() { const s = r3d.stats(); return { ...s, loose: G.spawns.length - G.placedTotal }; },
  enter() { const b = document.getElementById('btn-enter'); if (b) b.click(); },
  msg,
  shot(w = 1600, h = 900) {
    // hidden pane: the loop skips view() while hidden, so drive one frame here.
    // dt=10 makes the camera lerp snap instead of easing over many frames.
    view(10);
    return r3d.shot(w, h);
  },
};

// --- boot --------------------------------------------------------------------
function boot() {
  const loaded = loadGame();
  if (!loaded) genWorld();
  // graphics quality: remembered choice, else auto-detected from the device
  if (!G.settings.quality) G.settings.quality = r3d.autoQuality();
  r3d.setQuality(G.settings.quality);
  r3d.init(cv);
  r3d.buildWorld({ WORLD, FIELD, SPAWN_POINT, HABITATS, HAB_KEYS, PENS, walls,
                   props: G.props, deco: G.deco });
  r3d.speciesAssets(SP);
  r3d.refreshAllSigns(G.placedBySp);
  r3d.setZoom(G.settings.zoom || 1);
  ready3d = true;
  resize();
  setupTouch();
  document.getElementById('btn-mute').textContent = G.settings.mute ? '🔇 Sound: Off' : '🔊 Sound: On';
  document.getElementById('btn-parts').textContent = G.settings.particles ? '✨ Particles: On' : '✨ Particles: Off';
  ui.zoo(); ui.points(); ui.carry(); ui.tut(); ui.awardsDot(); ui.qualityLabel();
  metaEvents(checkBadges(META, metaCtx()));   // catch badges earned by restored progress
  show('ov-title');
  document.getElementById('btn-enter').addEventListener('click', () => {
    hide('ov-title');
    unlock();
    ambience('outdoor');
    sfx.click();
    if (!loaded) msg('🦁 Welcome, Zookeeper! The zoo needs you!', 'gold');
    else if (!G.complete && G.placedTotal > 0)
      msg(`Welcome back! ${(G.spawns.length - G.placedTotal).toLocaleString()} animals still need you.`, 'good');
  });
}
boot();

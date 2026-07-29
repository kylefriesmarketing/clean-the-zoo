// ============================================================================
// CLEAN THE ZOO! — main.js
// Top-down 2D canvas build of the full design brief: central disaster field,
// ten walk-in habitats, 120 species sections, 1,500 collectibles, four upgrade
// lines, transformation payoff, saving. HTML-first build; Roblox port later.
// ============================================================================

import { WORLD, FIELD, SPAWN_POINT, HABITATS, SPECIES, EMOJI_FALLBACK,
         UPGRADES, POINTS, PLAYER, REACH, WRANGLER_PAD, SAVE_KEY } from './data.js';
import { sfx, setMuted, isMuted, unlock } from './audio.js';

// --- error capture for verification ----------------------------------------
window.__ctzErrors = [];
window.addEventListener('error', e => __ctzErrors.push(String(e.message)));
const _cerr = console.error.bind(console);
console.error = (...a) => { __ctzErrors.push(a.map(String).join(' ')); _cerr(...a); };

// --- canvas -----------------------------------------------------------------
const cv = document.getElementById('cv');
const cx = cv.getContext('2d');
const mm = document.getElementById('mm');
const mx2 = mm.getContext('2d');
const DPR = Math.min(1.5, window.devicePixelRatio || 1);
let VW = 0, VH = 0, SCALE = 1;

function resize() {
  VW = window.innerWidth; VH = window.innerHeight;
  cv.width = VW * DPR; cv.height = VH * DPR;
  cv.style.width = VW + 'px'; cv.style.height = VH + 'px';
  SCALE = Math.min(1, Math.max(0.72, VW / 1200));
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
    if (!gated) { walls.push({ x: sx, y: sy, w: sw, h: sh }); return; }
    if (sw > sh) { // horizontal wall, gate in middle
      const gx = sx + sw / 2 - GATE_W / 2;
      walls.push({ x: sx, y: sy, w: gx - sx, h: sh });
      walls.push({ x: gx + GATE_W, y: sy, w: sx + sw - gx - GATE_W, h: sh });
      h.gatePos = { x: sx + sw / 2, y: sy + sh / 2 };
    } else {
      const gy = sy + sh / 2 - GATE_W / 2;
      walls.push({ x: sx, y: sy, w: sw, h: gy - sy });
      walls.push({ x: sx, y: gy + GATE_W, w: sw, h: sy + sh - gy - GATE_W });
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
  settings: { mute: false, particles: true },
  props: [], deco: [],
  wranglerCd: 0,
};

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
  // life-size display (representative cap of 5; counter shows true count)
  if (G.displays[s.sp].length < 5) {
    const d = { x: pen.x + 20 + Math.random() * (pen.w - 40),
                y: pen.y + 30 + Math.random() * (pen.h - 44),
                tx: 0, ty: 0, t: 1 + Math.random() * 3, mode: 'idle', born: silent ? 1 : 0 };
    d.tx = d.x; d.ty = d.y;
    G.displays[s.sp].push(d);
  }
  if (!silent) {
    const px = pen.x + pen.w / 2, py = pen.y + pen.h / 2;
    award(POINTS.place, px, py - 14);
    sfx.correct(); setTimeout(() => sfx.transform(), 120);
    burst(px, py, sp.tint, 16);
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
    if (G.placedTotal === G.spawns.length && !G.complete) {
      G.complete = true;
      award(POINTS.zoo);
      if (G.best === null || G.elapsed < G.best) G.best = Math.round(G.elapsed);
      sfx.finale();
      saveGame();
      setTimeout(showEnd, 1200);
    }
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
  s.st = 0; s.x = G.player.x + (Math.random() - 0.5) * 30; s.y = G.player.y + 24;
  if (!inField(s.x, s.y, 10)) { /* dropped outside field is fine — it stays where dropped */ }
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

// --- particles / floats / pen flashes ---------------------------------------
const parts = [], floats = [], penFlashes = [];
function burst(x, y, color, n) {
  if (!G.settings.particles) return;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = 40 + Math.random() * 160;
    parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60,
      life: 0.7 + Math.random() * 0.5, t: 0, color, r: 2 + Math.random() * 3 });
  }
}
function addFloat(text, x, y, color) {
  floats.push({ text, x, y, t: 0, color });
}
function flashPen(pen, color) { penFlashes.push({ pen, color, t: 0 }); }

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
  if (k === 'escape') { hide('ov-upg'); hide('ov-guide'); }
  if (k >= '1' && k <= '5') { const i = +k - 1; if (i < G.carried.length) { G.sel = i; sfx.select(); ui.carry(); } }
  if (k === 'tab') { cycleCarry(1); e.preventDefault(); }
});
window.addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });
window.addEventListener('wheel', e => {
  if (document.getElementById('ov-upg').style.display === 'flex' ||
      document.getElementById('ov-guide').style.display === 'flex') return;
  cycleCarry(e.deltaY > 0 ? 1 : -1);
});
cv.addEventListener('mousemove', e => {
  mouse.x = e.clientX; mouse.y = e.clientY;
  mouse.wx = e.clientX / SCALE + cam.x; mouse.wy = e.clientY / SCALE + cam.y;
});
cv.addEventListener('mousedown', e => {
  unlock();
  const wx = e.clientX / SCALE + cam.x, wy = e.clientY / SCALE + cam.y;
  const s = nearestFieldSpawn(wx, wy, 30);
  if (s && (s.x - G.player.x) ** 2 + (s.y - G.player.y) ** 2 < REACH * REACH) { pickup(s); return; }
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

// --- camera ------------------------------------------------------------------
const cam = { x: 0, y: 0 };
function updateCam() {
  const vw = VW / SCALE, vh = VH / SCALE;
  cam.x = Math.max(0, Math.min(WORLD.w - vw, G.player.x - vw / 2));
  cam.y = Math.max(0, Math.min(WORLD.h - vh, G.player.y - vh / 2));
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
  if (mag > 0.01) {
    const sp = moveSpeed();
    p.x += ix / mag * Math.min(1, mag) * sp * dt;
    p.y += iy / mag * Math.min(1, mag) * sp * dt;
    if (ix) p.face = ix > 0 ? 1 : -1;
    collide(p);
  }
  // trail for carried minis
  G.trail.unshift({ x: p.x, y: p.y });
  if (G.trail.length > 60) G.trail.pop();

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

  // habitat presence HUD
  const hab = habAt(p.x, p.y);
  if (hab !== lastHab) { lastHab = hab; ui.habitat(hab); }
  else if (hab) ui.habitatProgress(hab);

  // tutorial step 1→2 transition (arrived at habitat)
  if (G.tut === 1 && G.tutTargetSp && hab && hab.key === G.tutTargetSp.hab) { G.tut = 2; ui.tut(); }

  // life-size display wander (only for habitats near the viewport)
  const vx0 = cam.x - 200, vy0 = cam.y - 200, vx1 = cam.x + VW / SCALE + 200, vy1 = cam.y + VH / SCALE + 200;
  for (const k of HAB_KEYS) {
    const r = HABITATS[k].rect;
    if (r.x + r.w < vx0 || r.x > vx1 || r.y + r.h < vy0 || r.y > vy1) continue;
    for (const s of HABITATS[k].species) {
      for (const d of G.displays[s.idx]) {
        d.born = Math.min(1, d.born + dt * 2.2);
        d.t -= dt;
        if (d.t <= 0) {
          if (d.mode === 'idle' && Math.random() < 0.55) {
            const pen = penOf[s.idx];
            d.tx = pen.x + 18 + Math.random() * (pen.w - 36);
            d.ty = pen.y + 30 + Math.random() * (pen.h - 44);
            d.mode = 'walk';
          } else if (Math.random() < 0.18) { d.mode = 'sleep'; d.t = 3 + Math.random() * 4; continue; }
          else d.mode = 'idle';
          d.t = 1.5 + Math.random() * 3;
        }
        if (d.mode === 'walk') {
          const dx = d.tx - d.x, dy = d.ty - d.y, dd = Math.hypot(dx, dy);
          if (dd < 3) d.mode = 'idle';
          else { const v = 26 * dt; d.x += dx / dd * v; d.y += dy / dd * v; }
        }
      }
    }
  }

  // particles & floats
  for (let i = parts.length - 1; i >= 0; i--) {
    const q = parts[i]; q.t += dt;
    if (q.t > q.life) { parts.splice(i, 1); continue; }
    q.vy += 220 * dt; q.x += q.vx * dt; q.y += q.vy * dt;
  }
  for (let i = floats.length - 1; i >= 0; i--) {
    const f = floats[i]; f.t += dt;
    if (f.t > 1.4) floats.splice(i, 1);
  }
  for (let i = penFlashes.length - 1; i >= 0; i--) {
    penFlashes[i].t += dt;
    if (penFlashes[i].t > 0.7) penFlashes.splice(i, 1);
  }
  updateCam();
}

// --- background (prerendered once per world) ---------------------------------
let bg = null;
function roundRect(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}
function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.max(0, Math.min(255, ((n >> 16) & 255) * f)),
        g = Math.max(0, Math.min(255, ((n >> 8) & 255) * f)),
        b = Math.max(0, Math.min(255, (n & 255) * f));
  return `rgb(${r | 0},${g | 0},${b | 0})`;
}
function fitFont(c, text, maxW, px, bold) {
  let s = px;
  c.font = `${bold ? '700 ' : ''}${s}px "Segoe UI", sans-serif`;
  while (s > 7 && c.measureText(text).width > maxW) {
    s--; c.font = `${bold ? '700 ' : ''}${s}px "Segoe UI", sans-serif`;
  }
  if (c.measureText(text).width <= maxW) return text;
  // still too wide at minimum size → ellipsize
  while (text.length > 3 && c.measureText(text + '…').width > maxW) text = text.slice(0, -1);
  return text + '…';
}
function renderBG() {
  bg = document.createElement('canvas');
  bg.width = WORLD.w; bg.height = WORLD.h;
  const c = bg.getContext('2d');
  const rng = mulberry32(G.seed ^ 0x9e3779b9);
  // lawn
  c.fillStyle = '#2f4a2c'; c.fillRect(0, 0, WORLD.w, WORLD.h);
  c.fillStyle = '#335030';
  for (let i = 0; i < 900; i++) {
    c.fillRect(rng() * WORLD.w, rng() * WORLD.h, 3 + rng() * 5, 2 + rng() * 3);
  }
  // paths: entrance + gate connectors to the field
  c.strokeStyle = '#8a7a58'; c.lineCap = 'round';
  for (const k of HAB_KEYS) {
    const h = HABITATS[k]; if (!h.gatePos) continue;
    const a = Math.atan2(FIELD.y - h.gatePos.y, FIELD.x - h.gatePos.x);
    c.lineWidth = 56;
    c.beginPath(); c.moveTo(h.gatePos.x, h.gatePos.y);
    c.lineTo(FIELD.x + Math.cos(a + Math.PI) * (FIELD.r - 30), FIELD.y + Math.sin(a + Math.PI) * (FIELD.r - 30));
    c.stroke();
  }
  c.lineWidth = 64;
  c.beginPath(); c.moveTo(SPAWN_POINT.x, WORLD.h - 40); c.lineTo(SPAWN_POINT.x, SPAWN_POINT.y - 100); c.stroke();
  // central disaster field
  c.fillStyle = '#c9b784';
  c.beginPath(); c.arc(FIELD.x, FIELD.y, FIELD.r, 0, Math.PI * 2); c.fill();
  c.strokeStyle = '#a5905c'; c.lineWidth = 10; c.stroke();
  c.fillStyle = 'rgba(160,140,90,.5)';
  for (let i = 0; i < 500; i++) {
    const a = rng() * Math.PI * 2, d = Math.sqrt(rng()) * (FIELD.r - 14);
    c.beginPath(); c.arc(FIELD.x + Math.cos(a) * d, FIELD.y + Math.sin(a) * d, 1.5 + rng() * 3.5, 0, Math.PI * 2); c.fill();
  }
  // entrance arch
  c.font = '48px "Segoe UI Emoji", sans-serif'; c.textAlign = 'center';
  c.fillText('\u{1F3A0}', SPAWN_POINT.x, WORLD.h - 60);
  // deco
  for (const d of G.deco) {
    c.font = `${d.s}px "Segoe UI Emoji", sans-serif`;
    c.fillText(d.e, d.x, d.y);
  }
  // habitats
  for (const k of HAB_KEYS) {
    const h = HABITATS[k], r = h.rect;
    c.save();
    roundRect(c, r.x, r.y, r.w, r.h, 18);
    c.fillStyle = h.floor; c.fill();
    c.strokeStyle = shade(h.floor, 0.6); c.lineWidth = 6; c.stroke();
    // banner
    c.fillStyle = 'rgba(0,0,0,.28)';
    roundRect(c, r.x + 10, r.y + 8, r.w - 20, 34, 10); c.fill();
    c.fillStyle = h.label; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = '700 22px "Segoe UI", sans-serif';
    c.fillText(`${h.emoji}  ${h.name.toUpperCase()}`, r.x + r.w / 2, r.y + 26);
    c.restore();
  }
  // pens
  c.textBaseline = 'middle';
  for (const pen of PENS) {
    const h = pen.hab;
    roundRect(c, pen.x, pen.y, pen.w, pen.h, 10);
    c.fillStyle = h.pen; c.fill();
    c.strokeStyle = h.penEdge; c.lineWidth = 2; c.stroke();
    // tint chip + label
    c.fillStyle = 'rgba(0,0,0,.30)';
    roundRect(c, pen.x + 3, pen.y + 3, pen.w - 6, 20, 7); c.fill();
    c.fillStyle = pen.sp.tint;
    c.beginPath(); c.arc(pen.x + 13, pen.y + 13, 5, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#fff'; c.textAlign = 'left';
    const nm = fitFont(c, pen.sp.name, pen.w - 68, 12, true);  // reserve room for the live counter
    c.fillText(nm, pen.x + 22, pen.y + 14);
    // faint species emoji watermark
    c.globalAlpha = 0.16;
    c.font = `${Math.min(pen.w, pen.h) * 0.5}px "Segoe UI Emoji", sans-serif`;
    c.textAlign = 'center';
    c.fillText(pen.sp.emoji, pen.x + pen.w / 2, pen.y + pen.h / 2 + 8);
    c.globalAlpha = 1;
  }
  // walls (fences)
  for (const w of walls) {
    c.fillStyle = '#6b4a2e'; c.fillRect(w.x, w.y, w.w, w.h);
    c.fillStyle = '#89623c';
    if (w.w > w.h) for (let x = w.x + 8; x < w.x + w.w - 4; x += 26) c.fillRect(x, w.y + 2, 6, w.h - 4);
    else for (let y = w.y + 8; y < w.y + w.h - 4; y += 26) c.fillRect(w.x + 2, y, w.w - 4, 6);
  }
  // props
  for (const pr of G.props) {
    c.save(); c.translate(pr.x, pr.y); c.rotate(pr.rot);
    if (pr.kind === 'crate') {
      c.fillStyle = '#8a6a3e'; c.fillRect(-pr.r, -pr.r, pr.r * 2, pr.r * 2);
      c.strokeStyle = '#6b4f2c'; c.lineWidth = 3; c.strokeRect(-pr.r, -pr.r, pr.r * 2, pr.r * 2);
      c.beginPath(); c.moveTo(-pr.r, -pr.r); c.lineTo(pr.r, pr.r); c.moveTo(pr.r, -pr.r); c.lineTo(-pr.r, pr.r); c.stroke();
    } else if (pr.kind === 'rock') {
      c.fillStyle = '#8f8d84';
      c.beginPath(); c.ellipse(0, 0, pr.r, pr.r * 0.8, 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#a5a39a';
      c.beginPath(); c.ellipse(-pr.r * 0.25, -pr.r * 0.3, pr.r * 0.5, pr.r * 0.35, 0, 0, Math.PI * 2); c.fill();
    } else if (pr.kind === 'bench') {
      c.fillStyle = '#7a5a34'; c.fillRect(-pr.r * 1.2, -pr.r * 0.45, pr.r * 2.4, pr.r * 0.9);
      c.fillStyle = '#93704a';
      c.fillRect(-pr.r * 1.2, -pr.r * 0.45, pr.r * 2.4, pr.r * 0.25);
    } else if (pr.kind === 'planter') {
      c.fillStyle = '#7a4a30';
      c.beginPath(); c.arc(0, 0, pr.r, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#3f6b35';
      c.beginPath(); c.arc(0, 0, pr.r * 0.72, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#e668a0';
      for (let i = 0; i < 5; i++) {
        const a = i / 5 * Math.PI * 2;
        c.beginPath(); c.arc(Math.cos(a) * pr.r * 0.4, Math.sin(a) * pr.r * 0.4, 3.4, 0, Math.PI * 2); c.fill();
      }
    } else { // sign
      c.fillStyle = '#6b4a2e'; c.fillRect(-3, -pr.r, 6, pr.r * 2);
      c.fillStyle = '#c9a35e'; c.fillRect(-pr.r, -pr.r, pr.r * 2, pr.r * 0.9);
    }
    c.restore();
  }
}

// --- rendering ---------------------------------------------------------------
let simT = 0;
function draw() {
  const c = cx;
  c.setTransform(DPR * SCALE, 0, 0, DPR * SCALE, -cam.x * DPR * SCALE, -cam.y * DPR * SCALE);
  const vx0 = cam.x, vy0 = cam.y, vx1 = cam.x + VW / SCALE, vy1 = cam.y + VH / SCALE;
  c.clearRect(vx0, vy0, vx1 - vx0, vy1 - vy0);
  if (bg) c.drawImage(bg, vx0, vy0, vx1 - vx0, vy1 - vy0, vx0, vy0, vx1 - vx0, vy1 - vy0);

  // pen flashes + live counters + completion badges
  c.textBaseline = 'middle';
  for (const pen of PENS) {
    if (pen.x + pen.w < vx0 || pen.x > vx1 || pen.y + pen.h < vy0 || pen.y > vy1) continue;
    const done = G.placedBySp[pen.sp.idx] >= pen.sp.qty;
    c.textAlign = 'right';
    c.font = '700 12px "Segoe UI", sans-serif';
    c.fillStyle = done ? '#9fe8a0' : '#ffffff';
    c.fillText(`${G.placedBySp[pen.sp.idx]}/${pen.sp.qty}`, pen.x + pen.w - 7, pen.y + 13);
    if (done) {
      c.font = '14px "Segoe UI Emoji", sans-serif'; c.textAlign = 'left';
      c.fillText('✅', pen.x + pen.w - 24, pen.y + pen.h - 12);
    }
  }
  for (const f of penFlashes) {
    c.globalAlpha = 0.5 * (1 - f.t / 0.7);
    roundRect(c, f.pen.x, f.pen.y, f.pen.w, f.pen.h, 10);
    c.fillStyle = f.color; c.fill();
    c.globalAlpha = 1;
  }

  // tutorial pen pulse
  if (G.tut === 2 && G.tutTargetSp) {
    const pen = penOf[G.tutTargetSp.idx];
    const pulse = 0.4 + 0.3 * Math.sin(simT * 5);
    c.globalAlpha = pulse;
    roundRect(c, pen.x - 4, pen.y - 4, pen.w + 8, pen.h + 8, 12);
    c.strokeStyle = '#ffd75e'; c.lineWidth = 5; c.stroke();
    c.globalAlpha = 1;
  }

  // whistle radius
  const wr = whistleR();
  if (wr > 0 && G.carried.length < carryCap()) {
    c.globalAlpha = 0.12 + 0.05 * Math.sin(simT * 3);
    c.beginPath(); c.arc(G.player.x, G.player.y, wr, 0, Math.PI * 2);
    c.fillStyle = '#ffd75e'; c.fill();
    c.globalAlpha = 1;
  }

  // field collectibles (viewport only)
  c.textAlign = 'center';
  let hover = null, hoverD = 42 * 42;
  const nearP = nearestFieldSpawn(G.player.x, G.player.y, REACH);
  for (const s of G.spawns) {
    if (s.st !== 0) continue;
    if (s.x < vx0 - 40 || s.x > vx1 + 40 || s.y < vy0 - 40 || s.y > vy1 + 40) continue;
    const sp = SP[s.sp];
    const bob = Math.sin(simT * 3 + s.id * 1.7) * 2.5;
    // shadow + tinted plush disc + emoji
    c.globalAlpha = 0.25;
    c.beginPath(); c.ellipse(s.x, s.y + 9, 10, 4.5, 0, 0, Math.PI * 2);
    c.fillStyle = '#000'; c.fill();
    c.globalAlpha = 1;
    c.beginPath(); c.arc(s.x, s.y - 2 + bob, 13, 0, Math.PI * 2);
    c.fillStyle = sp.tint; c.globalAlpha = 0.9; c.fill(); c.globalAlpha = 1;
    c.strokeStyle = 'rgba(255,255,255,.75)'; c.lineWidth = 1.6; c.stroke();
    c.font = '17px "Segoe UI Emoji", sans-serif';
    c.fillText(sp.emoji, s.x, s.y - 1 + bob);
    // proximity highlight
    if (s === nearP) {
      c.globalAlpha = 0.65 + 0.3 * Math.sin(simT * 6);
      c.beginPath(); c.arc(s.x, s.y - 2 + bob, 17, 0, Math.PI * 2);
      c.strokeStyle = '#ffd75e'; c.lineWidth = 2.4; c.stroke();
      c.globalAlpha = 1;
    }
    const md = (s.x - mouse.wx) ** 2 + (s.y - mouse.wy) ** 2;
    if (md < hoverD) { hoverD = md; hover = s; }
  }
  ui.tip(hover);

  // life-size display animals
  for (const k of HAB_KEYS) {
    const r = HABITATS[k].rect;
    if (r.x + r.w < vx0 || r.x > vx1 || r.y + r.h < vy0 || r.y > vy1) continue;
    for (const s of HABITATS[k].species) {
      const size = (s.hab === 'butterfly' || s.key === 'leafant') ? 26 : 38;
      for (const d of G.displays[s.idx]) {
        const grow = 0.3 + 0.7 * d.born;
        const wob = d.mode === 'walk' ? Math.abs(Math.sin(simT * 8 + d.x)) * 3 : 0;
        c.globalAlpha = 0.25;
        c.beginPath(); c.ellipse(d.x, d.y + size * 0.38, size * 0.4, size * 0.16, 0, 0, Math.PI * 2);
        c.fillStyle = '#000'; c.fill();
        c.globalAlpha = 1;
        c.font = `${size * grow}px "Segoe UI Emoji", sans-serif`;
        c.fillText(s.emoji, d.x, d.y - wob);
        if (d.mode === 'sleep') {
          c.font = '12px "Segoe UI", sans-serif';
          c.fillStyle = '#dfe8ff';
          c.fillText('z z', d.x + size * 0.5, d.y - size * 0.55 - Math.sin(simT * 2) * 2);
        }
        if (d.born < 1) { // transformation sparkle ring
          c.globalAlpha = 1 - d.born;
          c.beginPath(); c.arc(d.x, d.y - 6, size * (0.4 + d.born * 0.8), 0, Math.PI * 2);
          c.strokeStyle = '#ffe9a0'; c.lineWidth = 3; c.stroke();
          c.globalAlpha = 1;
        }
      }
    }
  }

  // carried minis trailing the player
  for (let i = 0; i < G.carried.length; i++) {
    const t = G.trail[Math.min(G.trail.length - 1, (i + 1) * 7)] || G.player;
    const s = G.spawns[G.carried[i]], sp = SP[s.sp];
    const bob = Math.sin(simT * 5 + i * 2) * 2;
    s.x = t.x; s.y = t.y;    // keep world pos in sync for drops/saves
    c.beginPath(); c.arc(t.x, t.y - 6 + bob, 11, 0, Math.PI * 2);
    c.fillStyle = sp.tint; c.globalAlpha = 0.92; c.fill(); c.globalAlpha = 1;
    c.strokeStyle = i === G.sel ? '#ffd75e' : 'rgba(255,255,255,.7)';
    c.lineWidth = i === G.sel ? 2.6 : 1.4; c.stroke();
    c.font = '14px "Segoe UI Emoji", sans-serif';
    c.fillText(sp.emoji, t.x, t.y - 5 + bob);
  }

  // player (drawn zookeeper — no emoji dependence)
  const P = G.player;
  c.globalAlpha = 0.3;
  c.beginPath(); c.ellipse(P.x, P.y + 12, 13, 5.5, 0, 0, Math.PI * 2); c.fillStyle = '#000'; c.fill();
  c.globalAlpha = 1;
  c.beginPath(); c.arc(P.x, P.y, PLAYER.r, 0, Math.PI * 2);
  c.fillStyle = '#4a7d52'; c.fill();
  c.strokeStyle = '#2c4a32'; c.lineWidth = 2.5; c.stroke();
  c.beginPath(); c.arc(P.x, P.y - 4, 8.5, 0, Math.PI * 2); c.fillStyle = '#f0c8a0'; c.fill();
  c.fillStyle = '#3a5c40';
  c.beginPath(); c.arc(P.x, P.y - 7, 8.6, Math.PI, 0); c.fill();
  c.fillRect(P.x - 11, P.y - 8.5, 22, 3);
  c.fillStyle = '#222';
  c.beginPath(); c.arc(P.x + P.face * 3, P.y - 3.5, 1.4, 0, Math.PI * 2); c.fill();
  c.beginPath(); c.arc(P.x + P.face * 7, P.y - 3.5, 1.4, 0, Math.PI * 2); c.fill();

  // tutorial arrow
  if (G.tut >= 0 && G.tut < 3) {
    let tx = null, ty = null;
    if (G.tut === 0) {
      const chick = G.spawns.find(s => s.st === 0 && SP[s.sp].key === 'chicken');
      const target = chick || G.spawns.find(s => s.st === 0);
      if (target) { tx = target.x; ty = target.y; }
    } else if (G.tutTargetSp) {
      const hab = HABITATS[G.tutTargetSp.hab];
      if (G.tut === 1) { tx = hab.gatePos.x; ty = hab.gatePos.y; }
      else { const pen = penOf[G.tutTargetSp.idx]; tx = pen.x + pen.w / 2; ty = pen.y + pen.h / 2; }
    }
    if (tx !== null) {
      const dx = tx - P.x, dy = ty - P.y, d = Math.hypot(dx, dy);
      if (d > 90) {
        const a = Math.atan2(dy, dx), ax = P.x + Math.cos(a) * 55, ay = P.y + Math.sin(a) * 55;
        c.save(); c.translate(ax, ay); c.rotate(a);
        c.globalAlpha = 0.7 + 0.3 * Math.sin(simT * 5);
        c.fillStyle = '#ffd75e';
        c.beginPath(); c.moveTo(14, 0); c.lineTo(-8, -9); c.lineTo(-4, 0); c.lineTo(-8, 9); c.closePath(); c.fill();
        c.restore(); c.globalAlpha = 1;
      }
      c.globalAlpha = 0.5 + 0.3 * Math.sin(simT * 4);
      c.beginPath(); c.arc(tx, ty, 26 + Math.sin(simT * 4) * 5, 0, Math.PI * 2);
      c.strokeStyle = '#ffd75e'; c.lineWidth = 3.4; c.stroke();
      c.globalAlpha = 1;
    }
  }

  // particles
  for (const q of parts) {
    c.globalAlpha = 1 - q.t / q.life;
    c.fillStyle = q.color;
    c.fillRect(q.x - q.r / 2, q.y - q.r / 2, q.r, q.r);
  }
  c.globalAlpha = 1;
  // floats
  for (const f of floats) {
    c.globalAlpha = Math.min(1, 2.5 * (1.4 - f.t));
    c.font = '700 16px "Segoe UI", sans-serif';
    c.fillStyle = f.color; c.textAlign = 'center';
    c.strokeStyle = 'rgba(0,0,0,.6)'; c.lineWidth = 3;
    c.strokeText(f.text, f.x, f.y - f.t * 34);
    c.fillText(f.text, f.x, f.y - f.t * 34);
  }
  c.globalAlpha = 1;

  drawMinimap();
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
  hide('ov-upg'); hide('ov-guide');
  if (!open) {
    show(id);
    if (id === 'ov-upg') { ui.upgrades(); if (G.tut === 3) { G.tut = 4; ui.tut(); msg('The rest of the zoo needs you! 🦁', 'good'); saveGame(); } }
    if (id === 'ov-guide') ui.guide();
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
        d.innerHTML = `<div class="ring" style="border-color:${sp.tint}"></div>${sp.emoji}`;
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
        d.innerHTML = `${s.emoji} ${s.name} <span style="opacity:.7;float:right">${G.placedBySp[s.idx]}/${s.qty}${done ? ' ✅' : ''}</span>`;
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
  genWorld(); renderBG();
  hide('ov-end');
  msg('A fresh disaster! 1,500 animals scattered again — good luck, Zookeeper! 🧹', 'gold');
  ui.zoo(); ui.carry(); ui.points();
  saveGame();
}

// --- buttons -----------------------------------------------------------------
document.getElementById('btn-upg').addEventListener('click', () => togglePanel('ov-upg'));
document.getElementById('btn-guide').addEventListener('click', () => togglePanel('ov-guide'));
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
document.getElementById('btn-reset').addEventListener('click', () => {
  if (confirm('Wipe your save (points, upgrades, progress) and start over?')) {
    resetting = true;                    // or beforeunload's autosave writes it right back
    localStorage.removeItem(SAVE_KEY);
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
  if (!document.hidden) draw();
}, 1000 / 60);

// live timer readout (the rest of ui.zoo only refreshes on placements)
setInterval(() => {
  const t = document.getElementById('timer');
  if (t) t.textContent = fmtTime(G.elapsed);
}, 1000);

// autosave
setInterval(saveGame, 8000);
window.addEventListener('beforeunload', saveGame);
document.addEventListener('visibilitychange', () => { if (document.hidden) saveGame(); });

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
  tp(x, y) { G.player.x = x; G.player.y = y; updateCam(); },
  pickNearest() { return pickup(nearestFieldSpawn(G.player.x, G.player.y, REACH)); },
  place() { return tryPlaceSelected(false); },
  sweep(n = 50) {
    // full loop through the REAL code paths: teleport → pickup → teleport → place
    let done = 0;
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
  save: saveGame, load: loadGame,
  hardReset() { resetting = true; localStorage.removeItem(SAVE_KEY); location.reload(); },
  msg,
  shot(w = 1600, h = 900) {
    // hidden Browser pane reports 0×0 — size the canvas explicitly, draw and
    // read pixels in the SAME synchronous task (the toybox screenshot recipe)
    VW = w; VH = h; SCALE = 1;
    cv.width = w * DPR; cv.height = h * DPR;
    updateCam(); draw();
    const url = cv.toDataURL('image/png');
    resize();
    return url;
  },
};

// --- boot --------------------------------------------------------------------
function boot() {
  const loaded = loadGame();
  if (!loaded) genWorld();
  renderBG();
  setupTouch();
  document.getElementById('btn-mute').textContent = G.settings.mute ? '🔇 Sound: Off' : '🔊 Sound: On';
  document.getElementById('btn-parts').textContent = G.settings.particles ? '✨ Particles: On' : '✨ Particles: Off';
  ui.zoo(); ui.points(); ui.carry(); ui.tut();
  updateCam();
  if (!loaded) msg('🦁 Welcome, Zookeeper! The zoo needs you!', 'gold');
  else if (!G.complete && G.placedTotal > 0)
    msg(`Welcome back! ${(G.spawns.length - G.placedTotal).toLocaleString()} animals still need you.`, 'good');
}
boot();

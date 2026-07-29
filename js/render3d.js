// ============================================================================
// CLEAN THE ZOO! — render3d.js
// Three.js (r160, vendored) rendering of the zoo. The SIM stays 2D in main.js:
// sim (x, y) maps to 3D (x, elevation, y). The camera yaw is FIXED (north up,
// camera south of the player), so all standee quads share one orientation and
// never need billboarding math.
// ============================================================================

import * as THREE from '../lib/three.module.js';

let renderer = null, scene = null, camera = null;
let VW = 960, VH = 540;
const DPR = Math.min(1.5, window.devicePixelRatio || 1);

// world config captured at build time
let CFG = null;          // { WORLD, FIELD, SPAWN_POINT, HABITATS, HAB_KEYS, PENS, walls, props, deco }
let SPl = null;          // resolved species list
let spStart = [];        // first spawn id per species (ids are contiguous per species)

// scene graph handles
let worldGroup = null, dynGroup = null;     // static world / per-seed props+deco
let playerGroup = null;
let miniMeshes = [], bigMeshes = [], shadowMesh = null, playerShadow = null;
let carriedMeshes = [], carriedRing = null;
let whistleRing = null, pickupRing = null;
let tutCone = null, tutRing = null, tutOrbit = null;
let penSlabs = [];       // per pen: { mesh, base:Color }
let signCtxs = [];       // per pen: { canvas, ctx, tex }
const flashes = [];      // { idx, t }

// particles
const PMAX = 700;
let pGeo = null, pPts = null;
const pPos = new Float32Array(PMAX * 3), pCol = new Float32Array(PMAX * 3);
const pVel = new Float32Array(PMAX * 3), pLife = new Float32Array(PMAX), pT = new Float32Array(PMAX);
let pCount = 0;

// scratch
const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(),
      _s = new THREE.Vector3(1, 1, 1), _v = new THREE.Vector3();
const _qIdent = new THREE.Quaternion(), _c = new THREE.Color(), _e = new THREE.Euler(),
      _q2 = new THREE.Quaternion();
let clouds = [], waterMat = null, beams = [];
let motions = [];            // per-species motion class: fly | swim | hop | walk
function easeOutBack(t) {
  const c1 = 1.70158, c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}
const STANDEE_TILT = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.13, 0, 0));
const SLEEP_TILT = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.13, 0, 0.24));
const _ray = new THREE.Raycaster();
const _groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

// ---------------------------------------------------------------------------
export function init(canvas) {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(DPR);
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x9fd4ec);
  scene.fog = new THREE.Fog(0x9fd4ec, 1000, 2800);
  camera = new THREE.PerspectiveCamera(46, 16 / 9, 10, 4200);

  const hemi = new THREE.HemisphereLight(0xcfe6ff, 0x6a7a52, 1.0);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff2d8, 1.35);
  sun.position.set(-600, 900, -400);
  scene.add(sun);

  // particle system
  pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
  pPts = new THREE.Points(pGeo, new THREE.PointsMaterial({
    size: 7, vertexColors: true, transparent: true, opacity: 0.95,
    depthWrite: false, sizeAttenuation: true }));
  pPts.frustumCulled = false;
  scene.add(pPts);

  resize();
}

export function resize() {
  if (!renderer) return;
  VW = Math.max(640, window.innerWidth || 0);
  VH = Math.max(360, window.innerHeight || 0);
  renderer.setSize(VW, VH, false);
  camera.aspect = VW / VH;
  camera.updateProjectionMatrix();
}

// --- tiny canvas helpers ----------------------------------------------------
function rr(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}
function fitText(c, text, maxW, px, bold) {
  let s = px;
  const set = () => { c.font = `${bold ? '700 ' : ''}${s}px "Segoe UI", sans-serif`; };
  set();
  while (s > 9 && c.measureText(text).width > maxW) { s--; set(); }
  if (c.measureText(text).width <= maxW) return text;
  while (text.length > 3 && c.measureText(text + '…').width > maxW) text = text.slice(0, -1);
  return text + '…';
}
function canvasTex(cv) {
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// ---------------------------------------------------------------------------
// GROUND — the 2D painter's terrain as one big texture on a plane
function paintGround() {
  const { WORLD, FIELD, SPAWN_POINT, HABITATS, HAB_KEYS } = CFG;
  const S = 2048, k = S / WORLD.w;
  const cv = document.createElement('canvas'); cv.width = cv.height = S;
  const c = cv.getContext('2d');
  let seed = 1234567;
  const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  c.fillStyle = '#3a5a36'; c.fillRect(0, 0, S, S);
  c.fillStyle = '#40643b';
  for (let i = 0; i < 1400; i++) c.fillRect(rng() * S, rng() * S, 2 + rng() * 4, 2 + rng() * 3);
  // paths
  c.strokeStyle = '#8a7a58'; c.lineCap = 'round';
  for (const hk of HAB_KEYS) {
    const h = HABITATS[hk]; if (!h.gatePos) continue;
    c.lineWidth = 56 * k * 2;
    c.beginPath(); c.moveTo(h.gatePos.x * k, h.gatePos.y * k);
    c.lineTo(FIELD.x * k, FIELD.y * k); c.stroke();
  }
  c.lineWidth = 64 * k * 2;
  c.beginPath(); c.moveTo(SPAWN_POINT.x * k, S - 20); c.lineTo(SPAWN_POINT.x * k, SPAWN_POINT.y * k); c.stroke();
  // central field
  c.fillStyle = '#cdb98a';
  c.beginPath(); c.arc(FIELD.x * k, FIELD.y * k, FIELD.r * k, 0, Math.PI * 2); c.fill();
  c.strokeStyle = '#a5905c'; c.lineWidth = 8; c.stroke();
  c.fillStyle = 'rgba(160,140,90,.5)';
  for (let i = 0; i < 700; i++) {
    const a = rng() * Math.PI * 2, d = Math.sqrt(rng()) * (FIELD.r * k - 8);
    c.beginPath(); c.arc(FIELD.x * k + Math.cos(a) * d, FIELD.y * k + Math.sin(a) * d, 1 + rng() * 2.5, 0, Math.PI * 2); c.fill();
  }
  // habitat floors
  for (const hk of HAB_KEYS) {
    const h = HABITATS[hk], r = h.rect;
    c.fillStyle = h.floor;
    rr(c, r.x * k, r.y * k, r.w * k, r.h * k, 12); c.fill();
    c.strokeStyle = 'rgba(0,0,0,.25)'; c.lineWidth = 4; c.stroke();
  }
  return canvasTex(cv);
}

// ---------------------------------------------------------------------------
export function buildWorld(cfg) {
  CFG = cfg;
  if (worldGroup) { scene.remove(worldGroup); }
  worldGroup = new THREE.Group();
  const { WORLD, HABITATS, HAB_KEYS, PENS, walls } = cfg;

  // ground
  const gt = paintGround();
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(WORLD.w, WORLD.h),
    new THREE.MeshLambertMaterial({ map: gt }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(WORLD.w / 2, 0, WORLD.h / 2);
  worldGroup.add(ground);

  // fences — instanced: one draw for wood, one for the indoor glass houses
  const woodMat = new THREE.MeshLambertMaterial({ color: 0x7a5634 });
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const INDOOR = { aquarium: 0x59c8e8, reptile: 0xd8b060, butterfly: 0xd88ae8 };
  const woodWalls = walls.filter(w => !INDOOR[w.hab]);
  const glassWalls = walls.filter(w => INDOOR[w.hab]);
  const placeWall = (im, w, i, hgt) => {
    _p.set(w.x + w.w / 2, hgt / 2, w.y + w.h / 2);
    _s.set(Math.max(w.w, 6), hgt, Math.max(w.h, 6));
    _m.compose(_p, _qIdent, _s);
    im.setMatrixAt(i, _m);
  };
  const woodIM = new THREE.InstancedMesh(unitBox, woodMat, woodWalls.length);
  woodWalls.forEach((w, i) => placeWall(woodIM, w, i, 24));
  const glassIM = new THREE.InstancedMesh(unitBox,
    new THREE.MeshLambertMaterial({ transparent: true, opacity: 0.42, depthWrite: false }),
    glassWalls.length);
  glassWalls.forEach((w, i) => {
    placeWall(glassIM, w, i, 44);
    glassIM.setColorAt(i, _c.set(INDOOR[w.hab]));
  });
  worldGroup.add(woodIM, glassIM);

  // pens — instanced frames/slabs/posts (unique-texture sign boards stay individual)
  signCtxs = [];
  const frameIM = new THREE.InstancedMesh(unitBox, new THREE.MeshLambertMaterial(), PENS.length);
  const slabIM = new THREE.InstancedMesh(unitBox, new THREE.MeshLambertMaterial(), PENS.length);
  const postIM = new THREE.InstancedMesh(new THREE.CylinderGeometry(1.4, 1.4, 15), woodMat, PENS.length);
  penSlabs = { im: slabIM, bases: [] };
  for (let i = 0; i < PENS.length; i++) {
    const pen = PENS[i], h = pen.hab;
    _p.set(pen.x + pen.w / 2, 0.8, pen.y + pen.h / 2);
    _s.set(pen.w + 6, 1.6, pen.h + 6);
    _m.compose(_p, _qIdent, _s);
    frameIM.setMatrixAt(i, _m);
    frameIM.setColorAt(i, _c.set(h.penEdge));
    _p.set(pen.x + pen.w / 2, 1.2, pen.y + pen.h / 2);
    _s.set(pen.w - 4, 2.4, pen.h - 4);
    _m.compose(_p, _qIdent, _s);
    slabIM.setMatrixAt(i, _m);
    slabIM.setColorAt(i, _c.set(h.pen));
    penSlabs.bases.push(new THREE.Color(h.pen));
    _p.set(pen.x + pen.w / 2, 7.5, pen.y + pen.h + 2);
    _s.set(1, 1, 1);
    _m.compose(_p, _qIdent, _s);
    postIM.setMatrixAt(i, _m);

    const cv2 = document.createElement('canvas'); cv2.width = 256; cv2.height = 64;
    const sc = cv2.getContext('2d');
    const tex = canvasTex(cv2);
    signCtxs.push({ canvas: cv2, ctx: sc, tex, pen });
    const board = new THREE.Mesh(new THREE.PlaneGeometry(52, 13),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
    board.position.set(pen.x + pen.w / 2, 18, pen.y + pen.h + 2.5);
    worldGroup.add(board);
  }
  worldGroup.add(frameIM, slabIM, postIM);

  // themed pen dressing (all instanced / shared, view-only flourish)
  buildPenDressing(unitBox);

  // drifting cloud shadows over the whole zoo
  clouds = [];
  const cloudGeo = new THREE.CircleGeometry(1, 26);
  const cloudMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.055, depthWrite: false });
  for (let i = 0; i < 6; i++) {
    const m = new THREE.Mesh(cloudGeo, cloudMat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(Math.random() * 3000, 0.45, 300 + Math.random() * 2400);
    m.scale.setScalar(180 + Math.random() * 220);
    m.userData.v = 8 + Math.random() * 8;
    worldGroup.add(m); clouds.push(m);
  }

  // habitat banners
  for (const hk of HAB_KEYS) {
    const h = HABITATS[hk], r = h.rect;
    const cv2 = document.createElement('canvas'); cv2.width = 512; cv2.height = 96;
    const c = cv2.getContext('2d');
    c.fillStyle = 'rgba(16,22,16,.82)';
    rr(c, 4, 8, 504, 80, 22); c.fill();
    c.strokeStyle = h.penEdge; c.lineWidth = 5; c.stroke();
    c.fillStyle = h.label; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = '700 44px "Segoe UI", "Segoe UI Emoji", sans-serif';
    c.fillText(`${h.emoji}  ${h.name.toUpperCase()}`, 256, 50);
    const banner = new THREE.Mesh(new THREE.PlaneGeometry(230, 43),
      new THREE.MeshBasicMaterial({ map: canvasTex(cv2), transparent: true }));
    // hangs over the habitat's far (north) wall so it never occludes pen signs
    banner.position.set(r.x + r.w / 2, 108, r.y + 24);
    banner.quaternion.copy(STANDEE_TILT);
    worldGroup.add(banner);
  }

  // entrance arch
  const arch = new THREE.Group();
  const postG = new THREE.CylinderGeometry(4, 4, 60);
  const pl = new THREE.Mesh(postG, woodMat); pl.position.set(-55, 30, 0);
  const pr2 = new THREE.Mesh(postG, woodMat); pr2.position.set(55, 30, 0);
  const beam = new THREE.Mesh(unitBox, new THREE.MeshLambertMaterial({ color: 0xc9a35e }));
  beam.scale.set(130, 12, 8); beam.position.set(0, 62, 0);
  arch.add(pl, pr2, beam);
  arch.position.set(cfg.SPAWN_POINT.x, 0, WORLD.h - 80);
  worldGroup.add(arch);

  scene.add(worldGroup);
  buildPlayer();
  buildFxMeshes();
  rebuildDynamic();     // props + deco from the current seed
}

// themed dressing inside the pens — water, flowers, dry/green tufts, hay bales
function buildPenDressing(unitBox) {
  const { PENS } = CFG;
  const put = (im, i, x, y, z, sx, sy, sz) => {
    _p.set(x, y, z); _s.set(sx, sy, sz); _m.compose(_p, _qIdent, _s); im.setMatrixAt(i, _m);
  };
  // animated water for the aquarium tanks + pond
  const waterPens = PENS.filter(p => p.hab.key === 'aquarium' || p.hab.key === 'pond');
  waterMat = new THREE.MeshLambertMaterial({ color: 0x3fb8e8, transparent: true, opacity: 0.55, depthWrite: false });
  const waterIM = new THREE.InstancedMesh(unitBox, waterMat, waterPens.length);
  waterPens.forEach((p, i) => put(waterIM, i, p.x + p.w / 2, 3.4, p.y + p.h / 2, p.w - 12, 2, p.h - 12));
  worldGroup.add(waterIM);
  // flowers in every butterfly section
  const fPens = PENS.filter(p => p.hab.key === 'butterfly');
  const fCols = [0xe668a0, 0xf0d02a, 0xffffff, 0xc48aff];
  const flowerIM = new THREE.InstancedMesh(new THREE.SphereGeometry(3.6, 8, 8),
    new THREE.MeshLambertMaterial(), fPens.length * 3);
  fPens.forEach((p, i) => {
    for (let k = 0; k < 3; k++) {
      const j = i * 3 + k;
      put(flowerIM, j, p.x + 16 + Math.random() * (p.w - 32), 4 + k, p.y + p.h * 0.4 + Math.random() * (p.h * 0.5 - 20), 1, 1, 1);
      flowerIM.setColorAt(j, _c.set(fCols[(i + k) % 4]));
    }
  });
  worldGroup.add(flowerIM);
  // grass tufts: dry gold on the dusty plains, green in the woods
  const tuft = (habs, color) => {
    const pens = PENS.filter(p => habs.includes(p.hab.key));
    const im = new THREE.InstancedMesh(new THREE.ConeGeometry(3.2, 10, 6),
      new THREE.MeshLambertMaterial({ color }), pens.length * 3);
    pens.forEach((p, i) => {
      for (let k = 0; k < 3; k++)
        put(im, i * 3 + k, p.x + 14 + Math.random() * (p.w - 28), 5, p.y + p.h * 0.38 + Math.random() * (p.h * 0.55 - 18), 1, 1, 1);
    });
    worldGroup.add(im);
  };
  tuft(['savanna', 'outback'], 0xc9a84c);
  tuft(['forest', 'jungle'], 0x3f7d38);
  // a hay bale in every farm pen
  const hPens = CFG.PENS.filter(p => p.hab.key === 'farm');
  const hayIM = new THREE.InstancedMesh(unitBox, new THREE.MeshLambertMaterial({ color: 0xd9b45e }), hPens.length);
  hPens.forEach((p, i) => put(hayIM, i, p.x + p.w - 22, 5, p.y + p.h - 26, 18, 10, 12));
  worldGroup.add(hayIM);
}

// per-seed scatter: props & deco (called again by newZoo with the fresh arrays)
export function rebuildDynamic(props, deco) {
  if (props) CFG.props = props;
  if (deco) CFG.deco = deco;
  if (dynGroup) { scene.remove(dynGroup); dynGroup.traverse(o => { if (o.geometry) o.geometry.dispose(); }); }
  dynGroup = new THREE.Group();
  const woodMat = new THREE.MeshLambertMaterial({ color: 0x8a6a3e });
  const darkWood = new THREE.MeshLambertMaterial({ color: 0x6b4f2c });
  const rockMat = new THREE.MeshLambertMaterial({ color: 0x8f8d84 });
  const leafMat = new THREE.MeshLambertMaterial({ color: 0x3f7d38 });
  const leafMat2 = new THREE.MeshLambertMaterial({ color: 0x2f6a45 });
  const trunkMat = new THREE.MeshLambertMaterial({ color: 0x6b4a2e });
  for (const pr of CFG.props) {
    let m;
    if (pr.kind === 'crate') {
      m = new THREE.Mesh(new THREE.BoxGeometry(pr.r * 1.8, pr.r * 1.6, pr.r * 1.8), woodMat);
      m.position.set(pr.x, pr.r * 0.8, pr.y); m.rotation.y = pr.rot;
    } else if (pr.kind === 'rock') {
      m = new THREE.Mesh(new THREE.DodecahedronGeometry(pr.r), rockMat);
      m.scale.y = 0.62; m.position.set(pr.x, pr.r * 0.45, pr.y); m.rotation.y = pr.rot;
    } else if (pr.kind === 'bench') {
      m = new THREE.Group();
      const seat = new THREE.Mesh(new THREE.BoxGeometry(pr.r * 2.4, 3, pr.r * 0.9), woodMat);
      seat.position.y = 10;
      const l1 = new THREE.Mesh(new THREE.BoxGeometry(3, 10, pr.r * 0.8), darkWood); l1.position.set(-pr.r, 5, 0);
      const l2 = l1.clone(); l2.position.x = pr.r;
      m.add(seat, l1, l2);
      m.position.set(pr.x, 0, pr.y); m.rotation.y = pr.rot;
    } else if (pr.kind === 'planter') {
      m = new THREE.Group();
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(pr.r, pr.r * 0.85, 10), darkWood);
      pot.position.y = 5;
      const soil = new THREE.Mesh(new THREE.CylinderGeometry(pr.r * 0.85, pr.r * 0.85, 2), leafMat);
      soil.position.y = 10;
      m.add(pot, soil);
      for (let i = 0; i < 5; i++) {
        const a = i / 5 * Math.PI * 2;
        const f = new THREE.Mesh(new THREE.SphereGeometry(2.6),
          new THREE.MeshLambertMaterial({ color: [0xe668a0, 0xf0d02a, 0xe66868, 0xc48aff, 0xffffff][i] }));
        f.position.set(Math.cos(a) * pr.r * 0.5, 13, Math.sin(a) * pr.r * 0.5);
        m.add(f);
      }
      m.position.set(pr.x, 0, pr.y);
    } else { // sign
      m = new THREE.Group();
      const post = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 22), darkWood); post.position.y = 11;
      const brd = new THREE.Mesh(new THREE.BoxGeometry(pr.r * 2, pr.r * 0.9, 2), woodMat); brd.position.y = 20;
      m.add(post, brd);
      m.position.set(pr.x, 0, pr.y); m.rotation.y = pr.rot;
    }
    dynGroup.add(m);
  }
  for (const d of CFG.deco) {
    const s = d.s / 34;
    let g = new THREE.Group();
    if (d.e === '\u{1F333}') {          // round tree
      const t = new THREE.Mesh(new THREE.CylinderGeometry(3.5 * s, 4.5 * s, 26 * s), trunkMat); t.position.y = 13 * s;
      const c1 = new THREE.Mesh(new THREE.SphereGeometry(17 * s), leafMat); c1.position.y = 34 * s;
      g.add(t, c1);
    } else if (d.e === '\u{1F332}') {   // conifer
      const t = new THREE.Mesh(new THREE.CylinderGeometry(3 * s, 4 * s, 18 * s), trunkMat); t.position.y = 9 * s;
      const c1 = new THREE.Mesh(new THREE.ConeGeometry(15 * s, 26 * s, 8), leafMat2); c1.position.y = 28 * s;
      const c2 = new THREE.Mesh(new THREE.ConeGeometry(11 * s, 20 * s, 8), leafMat2); c2.position.y = 42 * s;
      g.add(t, c1, c2);
    } else if (d.e === '\u{1F33C}') {   // flowers
      for (let i = 0; i < 3; i++) {
        const f = new THREE.Mesh(new THREE.SphereGeometry(2.6 * s),
          new THREE.MeshLambertMaterial({ color: [0xf0d02a, 0xffffff, 0xe668a0][i] }));
        f.position.set((i - 1) * 7 * s, 3 * s, (i % 2) * 5 * s);
        g.add(f);
      }
    } else {                             // shrub
      const b = new THREE.Mesh(new THREE.SphereGeometry(9 * s), leafMat);
      b.scale.y = 0.6; b.position.y = 5 * s;
      g.add(b);
    }
    g.position.set(d.x, 0, d.y);
    dynGroup.add(g);
  }
  scene.add(dynGroup);
}

// ---------------------------------------------------------------------------
// SPECIES ASSETS — standee textures + instanced meshes
function makeMiniTex(sp) {
  const cv2 = document.createElement('canvas'); cv2.width = cv2.height = 128;
  const c = cv2.getContext('2d');
  c.beginPath(); c.arc(64, 64, 56, 0, Math.PI * 2);
  c.fillStyle = sp.tint; c.fill();
  c.lineWidth = 7; c.strokeStyle = 'rgba(255,255,255,.85)'; c.stroke();
  c.font = '64px "Segoe UI Emoji", sans-serif';
  c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(sp.emoji, 64, 68);
  return canvasTex(cv2);
}
function makeBigTex(sp) {
  const cv2 = document.createElement('canvas'); cv2.width = cv2.height = 256;
  const c = cv2.getContext('2d');
  // soft species-tint aura: keeps look-alike species (butterflies, snakes)
  // tellable apart at life size — the exact-section rule stays readable
  const g = c.createRadialGradient(128, 138, 20, 128, 138, 116);
  g.addColorStop(0, sp.tint + 'aa');
  g.addColorStop(1, sp.tint + '00');
  c.fillStyle = g;
  c.beginPath(); c.arc(128, 138, 116, 0, Math.PI * 2); c.fill();
  c.font = '204px "Segoe UI Emoji", sans-serif';
  c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(sp.emoji, 128, 140);
  return canvasTex(cv2);
}

const HOPPERS = new Set(['treefrog', 'dartfrog', 'bullfrog', 'farmrabbit', 'forestrabbit',
  'arctichare', 'quokka', 'chicken', 'duck', 'goose', 'toucan', 'macaw', 'kookaburra',
  'sugarglider', 'squirrel', 'kangaroo', 'emperor', 'rockhopper']);
export function speciesAssets(SP) {
  SPl = SP;
  spStart = []; let acc = 0;
  for (const sp of SP) { spStart.push(acc); acc += sp.qty; }
  motions = SP.map(sp =>
    sp.hab === 'butterfly' ? 'fly'
    : (sp.hab === 'aquarium' || sp.key === 'koi' || sp.key === 'mallard' || sp.key === 'swan') ? 'swim'
    : HOPPERS.has(sp.key) ? 'hop' : 'walk');
  const quad = new THREE.PlaneGeometry(1, 1);
  miniMeshes = []; bigMeshes = [];
  for (const sp of SP) {
    const mm2 = new THREE.InstancedMesh(quad,
      new THREE.MeshBasicMaterial({ map: makeMiniTex(sp), transparent: true, alphaTest: 0.08 }), sp.qty);
    mm2.frustumCulled = false; mm2.count = 0;
    scene.add(mm2); miniMeshes.push(mm2);
    const bm = new THREE.InstancedMesh(quad,
      new THREE.MeshBasicMaterial({ map: makeBigTex(sp), transparent: true, alphaTest: 0.08 }), 5);
    bm.frustumCulled = false; bm.count = 0;
    scene.add(bm); bigMeshes.push(bm);
  }
  // one shared blob-shadow pool for all life-size animals
  shadowMesh = new THREE.InstancedMesh(
    new THREE.CircleGeometry(1, 24),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.2, depthWrite: false }),
    620);
  shadowMesh.frustumCulled = false; shadowMesh.count = 0;
  scene.add(shadowMesh);
  // carried minis (max 5) + selection ring
  carriedMeshes = [];
  for (let i = 0; i < 5; i++) {
    const m = new THREE.Mesh(quad, new THREE.MeshBasicMaterial({ transparent: true, alphaTest: 0.08 }));
    m.visible = false; m.quaternion.copy(STANDEE_TILT); m.scale.set(26, 26, 1);
    scene.add(m); carriedMeshes.push(m);
  }
  carriedRing = new THREE.Mesh(new THREE.RingGeometry(14, 17, 32),
    new THREE.MeshBasicMaterial({ color: 0xffd75e, transparent: true, opacity: 0.9, side: THREE.DoubleSide }));
  carriedRing.rotation.x = -Math.PI / 2; carriedRing.visible = false;
  scene.add(carriedRing);
}

// ---------------------------------------------------------------------------
function buildPlayer() {
  if (playerGroup) scene.remove(playerGroup);
  playerGroup = new THREE.Group();
  const green = new THREE.MeshLambertMaterial({ color: 0x4a7d52 });
  const dark = new THREE.MeshLambertMaterial({ color: 0x3a5c40 });
  const skin = new THREE.MeshLambertMaterial({ color: 0xf0c8a0 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(10, 12, 6, 14), green); body.position.y = 16;
  const head = new THREE.Mesh(new THREE.SphereGeometry(9, 18, 14), skin); head.position.y = 40;
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(11.5, 11.5, 1.8, 18), dark); brim.position.y = 45.5;
  const dome = new THREE.Mesh(new THREE.SphereGeometry(8.6, 18, 10), dark);
  dome.scale.y = 0.62; dome.position.y = 46;
  const eyeG = new THREE.SphereGeometry(1.7, 8, 8);
  const eyeM = new THREE.MeshBasicMaterial({ color: 0x222222 });
  const e1 = new THREE.Mesh(eyeG, eyeM); e1.position.set(-3.2, 41, 8.2);
  const e2 = new THREE.Mesh(eyeG, eyeM); e2.position.set(3.2, 41, 8.2);
  const footG = new THREE.BoxGeometry(6, 3.5, 9);
  const f1 = new THREE.Mesh(footG, dark); f1.position.set(-5.5, 1.8, 1);
  const f2 = new THREE.Mesh(footG, dark); f2.position.set(5.5, 1.8, 1);
  playerGroup.add(body, head, brim, dome, e1, e2, f1, f2);
  scene.add(playerGroup);
  playerShadow = new THREE.Mesh(new THREE.CircleGeometry(14, 24),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.25, depthWrite: false }));
  playerShadow.rotation.x = -Math.PI / 2; playerShadow.position.y = 0.6;
  scene.add(playerShadow);
}

function buildFxMeshes() {
  whistleRing = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 56),
    new THREE.MeshBasicMaterial({ color: 0xffd75e, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false }));
  whistleRing.rotation.x = -Math.PI / 2; whistleRing.position.y = 0.9; whistleRing.visible = false;
  scene.add(whistleRing);
  pickupRing = new THREE.Mesh(new THREE.RingGeometry(15, 18.5, 32),
    new THREE.MeshBasicMaterial({ color: 0xffd75e, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
  pickupRing.rotation.x = -Math.PI / 2; pickupRing.position.y = 1.1; pickupRing.visible = false;
  scene.add(pickupRing);
  tutCone = new THREE.Mesh(new THREE.ConeGeometry(8, 18, 12),
    new THREE.MeshBasicMaterial({ color: 0xffd75e }));
  tutCone.rotation.x = Math.PI; tutCone.visible = false;
  scene.add(tutCone);
  tutRing = new THREE.Mesh(new THREE.RingGeometry(24, 29, 40),
    new THREE.MeshBasicMaterial({ color: 0xffd75e, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
  tutRing.rotation.x = -Math.PI / 2; tutRing.position.y = 1.2; tutRing.visible = false;
  scene.add(tutRing);
  tutOrbit = new THREE.Mesh(new THREE.ConeGeometry(6, 16, 10),
    new THREE.MeshBasicMaterial({ color: 0xffd75e, transparent: true, opacity: 0.9 }));
  tutOrbit.visible = false;
  scene.add(tutOrbit);
  // transformation light-beam pool
  beams = [];
  const beamGeo = new THREE.CylinderGeometry(9, 15, 130, 12, 1, true);
  for (let i = 0; i < 8; i++) {
    const b = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({
      color: 0xffe9a0, transparent: true, opacity: 0.85,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    b.visible = false;
    scene.add(b); beams.push(b);
  }
}
export function beam(x, y) {
  const b = beams.find(b => !b.visible) || beams[0];
  if (!b) return;
  b.position.set(x, 62, y);
  b.scale.set(1, 1, 1);
  b.userData.t = 0;
  b.visible = true;
}

// ---------------------------------------------------------------------------
// SIGNS
export function updateSign(spIdx, count, qty) {
  const s = signCtxs[penIdxOf(spIdx)];
  if (!s) return;
  const c = s.ctx, pen = s.pen;
  c.clearRect(0, 0, 256, 64);
  c.fillStyle = 'rgba(18,24,18,.88)'; rr(c, 2, 2, 252, 60, 14); c.fill();
  const done = count >= qty;
  c.strokeStyle = done ? '#7fe08a' : pen.hab.penEdge; c.lineWidth = 4;
  rr(c, 2, 2, 252, 60, 14); c.stroke();
  c.fillStyle = pen.sp.tint;
  c.beginPath(); c.arc(22, 32, 9, 0, Math.PI * 2); c.fill();
  c.textBaseline = 'middle'; c.fillStyle = '#fff'; c.textAlign = 'left';
  const nm = fitText(c, pen.sp.name, done ? 108 : 132, 24, true);  // ✓ variant is wider
  c.fillText(nm, 38, 32);
  c.textAlign = 'right';
  c.font = '700 26px "Segoe UI", sans-serif';
  c.fillStyle = done ? '#7fe08a' : '#ffd75e';
  c.fillText(done ? `${count}/${qty} ✓` : `${count}/${qty}`, 248, 32);
  s.tex.needsUpdate = true;
}
let _penIdxCache = null;
function penIdxOf(spIdx) {
  if (!_penIdxCache) {
    _penIdxCache = {};
    CFG.PENS.forEach((p, i) => { _penIdxCache[p.sp.idx] = i; });
  }
  return _penIdxCache[spIdx];
}
export function refreshAllSigns(placedBySp) {
  for (const pen of CFG.PENS) updateSign(pen.sp.idx, placedBySp[pen.sp.idx], pen.sp.qty);
}

// ---------------------------------------------------------------------------
// FX
export function burst(x, y, colorHex, n) {
  const col = new THREE.Color(colorHex);
  for (let i = 0; i < n && pCount < PMAX; i++) {
    const j = pCount++;
    pPos[j * 3] = x; pPos[j * 3 + 1] = 18; pPos[j * 3 + 2] = y;
    const a = Math.random() * Math.PI * 2, v = 40 + Math.random() * 150;
    pVel[j * 3] = Math.cos(a) * v; pVel[j * 3 + 1] = 90 + Math.random() * 130; pVel[j * 3 + 2] = Math.sin(a) * v;
    pCol[j * 3] = col.r; pCol[j * 3 + 1] = col.g; pCol[j * 3 + 2] = col.b;
    pLife[j] = 0.7 + Math.random() * 0.5; pT[j] = 0;
  }
}
export function flashPen(pen, _color) {
  const idx = CFG.PENS.indexOf(pen);
  if (idx >= 0) flashes.push({ idx, t: 0 });
}
const floatsEl = () => document.getElementById('floats');
export function addFloat(text, x, y, color) {
  const el = floatsEl(); if (!el) return;
  _v.set(x, 30, y).project(camera);
  if (_v.z > 1) return;
  const d = document.createElement('div');
  d.className = 'float3d';
  d.textContent = text;
  d.style.color = color;
  d.style.left = ((_v.x + 1) / 2 * VW) + 'px';
  d.style.top = ((1 - _v.y) / 2 * VH) + 'px';
  el.appendChild(d);
  setTimeout(() => d.remove(), 1500);
}

// ---------------------------------------------------------------------------
// PICKING
export function groundPoint(clientX, clientY) {
  if (!camera) return null;
  _ray.setFromCamera({ x: clientX / VW * 2 - 1, y: -(clientY / VH * 2 - 1) }, camera);
  const hit = new THREE.Vector3();
  return _ray.ray.intersectPlane(_groundPlane, hit) ? { x: hit.x, y: hit.z } : null;
}

// ---------------------------------------------------------------------------
// PER-FRAME
const camCur = new THREE.Vector3(1500, 330, 2600);
export function frame(io) {
  const { G, simT, dt, nearSpawn, tutTarget, whistleRadius, showWhistle, carriedPos } = io;
  const P = G.player;

  // camera follow (fixed yaw — south of player, looking north)
  _v.set(P.x, 285, P.y + 315);
  camCur.lerp(_v, Math.min(1, dt * 6));
  camera.position.copy(camCur);
  camera.lookAt(camCur.x, 0, camCur.z - 345);

  // player rig
  const moving = !!(P.vx || P.vy || io.moving);
  playerGroup.position.set(P.x, io.moving ? Math.abs(Math.sin(simT * 10)) * 2.6 : 0, P.y);
  if (io.moveAngle !== null && io.moveAngle !== undefined) playerGroup.rotation.y = io.moveAngle;
  playerShadow.position.set(P.x, 0.6, P.y);

  // field collectibles — instanced standees, bob baked per id
  for (let i = 0; i < SPl.length; i++) {
    const mesh = miniMeshes[i], start = spStart[i], qty = SPl[i].qty;
    let n = 0;
    for (let k = 0; k < qty; k++) {
      const s = G.spawns[start + k];
      if (!s || s.st !== 0) continue;
      const bob = Math.sin(simT * 3 + s.id * 1.7) * 2.5;
      _p.set(s.x, 16 + bob, s.y);
      _s.set(31, 31, 1);
      _m.compose(_p, STANDEE_TILT, _s);
      mesh.setMatrixAt(n++, _m);
    }
    if (mesh.count !== n || n) mesh.instanceMatrix.needsUpdate = true;
    mesh.count = n;
  }

  // life-size displays + shared blob shadows — each species moves like itself
  let shN = 0;
  for (let i = 0; i < SPl.length; i++) {
    const mesh = bigMeshes[i], list = G.displays[i];
    let n = 0;
    const size = (SPl[i].hab === 'butterfly' || SPl[i].key === 'leafant') ? 46 : 72;
    const motion = motions[i];
    for (const d of list) {
      const grow = (0.3 + 0.7 * easeOutBack(d.born)) * size;   // overshoot pop on transform
      const ph = d.x;
      let lift = 0, rotZ = 0;
      if (motion === 'fly') { lift = 15 + Math.sin(simT * 1.7 + ph) * 7; rotZ = Math.sin(simT * 9 + ph) * 0.14; }
      else if (motion === 'swim') { lift = 5 + Math.sin(simT * 1.3 + ph) * 4; rotZ = Math.sin(simT * 2 + ph) * 0.08; }
      else if (motion === 'hop' && d.mode === 'walk') lift = Math.abs(Math.sin(simT * 9 + ph)) * 8;
      else if (d.mode === 'walk') lift = Math.abs(Math.sin(simT * 8 + ph)) * 4;
      _p.set(d.x, grow * 0.44 + lift, d.y);
      _s.set(grow, grow, 1);
      _q.copy(d.mode === 'sleep' ? SLEEP_TILT : STANDEE_TILT);
      const spinY = d.born < 1 ? (1 - d.born) * 2.2 : 0;       // newborn twirl
      if (rotZ || spinY) {
        _e.set(0, spinY, rotZ);
        _q.multiply(_q2.setFromEuler(_e));
      }
      _m.compose(_p, _q, _s);
      mesh.setMatrixAt(n++, _m);
      if (shN < 618) {
        _p.set(d.x, 0.5, d.y + 4);
        const sh = motion === 'fly' ? 0.2 : 0.34;              // fliers cast smaller shadows
        _s.set(size * sh, size * sh * 0.58, 1);
        _m.compose(_p, _shadowQuat, _s);
        shadowMesh.setMatrixAt(shN++, _m);
      }
    }
    if (mesh.count !== n || n) mesh.instanceMatrix.needsUpdate = true;
    mesh.count = n;
  }
  shadowMesh.count = shN;
  shadowMesh.instanceMatrix.needsUpdate = true;

  // carried minis trail behind the player
  for (let i = 0; i < 5; i++) {
    const m = carriedMeshes[i];
    if (i < G.carried.length && carriedPos[i]) {
      const sp = SPl[G.spawns[G.carried[i]].sp];
      if (m.userData.sp !== sp.idx) {
        m.material.map = miniMeshes[sp.idx].material.map;
        m.material.needsUpdate = true;
        m.userData.sp = sp.idx;
      }
      const bob = Math.sin(simT * 5 + i * 2) * 2;
      m.position.set(carriedPos[i].x, 26 + bob, carriedPos[i].y);
      m.visible = true;
      if (i === G.sel) {
        carriedRing.position.set(carriedPos[i].x, 1.1, carriedPos[i].y);
        carriedRing.visible = true;
      }
    } else m.visible = false;
  }
  if (!G.carried.length) carriedRing.visible = false;

  // whistle + pickup highlight
  whistleRing.visible = !!showWhistle;
  if (showWhistle) {
    whistleRing.position.set(P.x, 0.9, P.y);
    whistleRing.scale.setScalar(whistleRadius);
    whistleRing.material.opacity = 0.22 + 0.08 * Math.sin(simT * 3);
  }
  pickupRing.visible = !!nearSpawn;
  if (nearSpawn) {
    pickupRing.position.set(nearSpawn.x, 1.1, nearSpawn.y);
    pickupRing.material.opacity = 0.55 + 0.35 * Math.sin(simT * 6);
  }

  // tutorial guides
  const t = tutTarget;
  tutCone.visible = tutRing.visible = tutOrbit.visible = !!t;
  if (t) {
    tutCone.position.set(t.x, 44 + Math.sin(simT * 4) * 6, t.y);
    tutRing.position.set(t.x, 1.2, t.y);
    tutRing.scale.setScalar(1 + Math.sin(simT * 4) * 0.15);
    const dx = t.x - P.x, dy = t.y - P.y, d = Math.hypot(dx, dy);
    if (d > 110) {
      const a = Math.atan2(dx, dy);
      tutOrbit.position.set(P.x + Math.sin(a) * 55, 10, P.y + Math.cos(a) * 55);
      tutOrbit.rotation.set(Math.PI / 2, a, 0, 'YXZ');
      tutOrbit.visible = true;
    } else tutOrbit.visible = false;
  }

  // pen flashes (per-instance color on the shared slab mesh)
  if (flashes.length) {
    for (let i = flashes.length - 1; i >= 0; i--) {
      const f = flashes[i]; f.t += dt;
      if (f.t > 0.7) {
        penSlabs.im.setColorAt(f.idx, penSlabs.bases[f.idx]);
        flashes.splice(i, 1); continue;
      }
      _c.copy(penSlabs.bases[f.idx]).lerp(_red, 0.75 * (1 - f.t / 0.7));
      penSlabs.im.setColorAt(f.idx, _c);
    }
    penSlabs.im.instanceColor.needsUpdate = true;
  }

  // ambient world motion: water shimmer, drifting cloud shadows, light beams
  if (waterMat) waterMat.opacity = 0.5 + Math.sin(simT * 1.5) * 0.08;
  for (const cl of clouds) {
    cl.position.x += cl.userData.v * dt;
    if (cl.position.x > 3200) cl.position.x = -200;
  }
  for (const b of beams) {
    if (!b.visible) continue;
    b.userData.t += dt;
    const t = b.userData.t;
    if (t > 0.85) { b.visible = false; continue; }
    b.scale.set(1 + t * 0.7, 1, 1 + t * 0.7);
    b.rotation.y += dt * 2.2;
    b.material.opacity = 0.85 * (1 - t / 0.85);
  }

  // particles
  let alive = 0;
  for (let j = 0; j < pCount; j++) {
    pT[j] += dt;
    if (pT[j] > pLife[j]) continue;
    pVel[j * 3 + 1] -= 300 * dt;
    pPos[j * 3] += pVel[j * 3] * dt;
    pPos[j * 3 + 1] += pVel[j * 3 + 1] * dt;
    pPos[j * 3 + 2] += pVel[j * 3 + 2] * dt;
    if (j !== alive) {
      pPos.copyWithin(alive * 3, j * 3, j * 3 + 3);
      pVel.copyWithin(alive * 3, j * 3, j * 3 + 3);
      pCol.copyWithin(alive * 3, j * 3, j * 3 + 3);
      pLife[alive] = pLife[j]; pT[alive] = pT[j];
    }
    alive++;
  }
  pCount = alive;
  pGeo.setDrawRange(0, pCount);
  pGeo.attributes.position.needsUpdate = true;
  pGeo.attributes.color.needsUpdate = true;

  renderer.render(scene, camera);
}
const _red = new THREE.Color(0xff4a3a);
const _shadowQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));

// ---------------------------------------------------------------------------
export function shot(w = 1600, h = 900) {
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  renderer.render(scene, camera);
  const url = renderer.domElement.toDataURL('image/png');
  resize();
  return url;
}

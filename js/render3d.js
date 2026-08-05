// ============================================================================
// CLEAN THE ZOO! — render3d.js
// Three.js (r160, vendored) rendering of the zoo. The SIM stays 2D in main.js:
// sim (x, y) maps to 3D (x, elevation, y). The camera yaw is FIXED (north up,
// camera south of the player), so all standee quads share one orientation and
// never need billboarding math.
// ============================================================================

import * as THREE from '../lib/three.module.js';
import { animalGeometry, animalHeight, miniScale } from './animals3d.js';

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
let wpRing = null, wpBeam = null, wpArrow = null;
let flagPoleIM = null, flagClothIM = null;
let sunLight = null;
let playerLimbs = [], walkPhase = 0;
let motes = null, moteSeed = [];
let birds = null, birdState = [], flutter = null, flutState = [], dfly = null, dflyState = [];
let rippleIM = null, ripples = [];

// --- graphics quality -------------------------------------------------------
// Set BEFORE init(); grass count and shadow map size are baked at build time,
// so changing quality in-game reloads the page.
export const QUALITY = {
  // `draw` is how far ahead of the camera the 1,500 field minis are drawn —
  // they dominate the triangle count, so this is the real low-end lever
  low:  { grass: 0,     shadow: 0,    dpr: 1.0,  draw: 620,  label: 'Low' },
  med:  { grass: 15000, shadow: 1024, dpr: 1.25, draw: 1050, label: 'Medium' },
  high: { grass: 35000, shadow: 2048, dpr: 1.5,  draw: 1500, label: 'High' },
};
let QK = 'high';
export function setQuality(k) { if (QUALITY[k]) QK = k; return QK; }
export function getQuality() { return QK; }
export function autoQuality() {
  // coarse pointer + small viewport ⇒ phone/tablet; be conservative by default
  const touch = matchMedia('(pointer: coarse)').matches;
  const small = Math.min(screen.width, screen.height) < 900;
  const cores = navigator.hardwareConcurrency || 4;
  if (touch && small) return 'low';
  if (touch || cores <= 4) return 'med';
  return 'high';
}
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
let waterMats = [];                       // per-habitat water, for UV scrolling
const grassTimeUniform = { value: 0 };    // shared with the grass vertex shader
let motions = [];            // per-species motion class: fly | swim | hop | walk
let heights = [], miniS = []; // per-species life height / collectible scale factor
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
  const Q = QUALITY[QK];
  renderer = new THREE.WebGLRenderer({ canvas, antialias: QK !== 'low' });
  renderer.setPixelRatio(Math.min(DPR, Q.dpr));
  // physically-based pipeline: linear lighting → ACES filmic → sRGB
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.78;   // ⚠️ sun + IBL + ACES blows out sand above ~0.9
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = Q.shadow > 0;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xb9d9ea, 1400, 3600);
  camera = new THREE.PerspectiveCamera(46, 16 / 9, 10, 4200);

  // --- sky dome + image-based lighting -------------------------------------
  // A real gradient sky, PMREM-filtered into an environment map, is what makes
  // MeshStandardMaterial read as lit-by-a-world instead of lit-by-two-lamps.
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      top: { value: new THREE.Color(0x2f6fc4) },
      mid: { value: new THREE.Color(0x9ec9e8) },
      bot: { value: new THREE.Color(0xdcd6c2) },
      sun: { value: new THREE.Vector3(-0.55, 0.62, -0.55).normalize() },
    },
    vertexShader: `varying vec3 vD;
      void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `uniform vec3 top, mid, bot; uniform vec3 sun; varying vec3 vD;
      void main(){
        float h = vD.y;
        vec3 c = h > 0.0 ? mix(mid, top, pow(clamp(h,0.0,1.0), 0.62))
                         : mix(mid, bot, clamp(-h*2.4,0.0,1.0));
        float s = pow(clamp(dot(normalize(vD), normalize(sun)), 0.0, 1.0), 44.0);
        c += vec3(1.0, 0.86, 0.62) * s * 1.5;                 // sun glow
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(3600, 32, 20), skyMat);
  skyDome.frustumCulled = false;
  scene.add(skyDome);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(100, 24, 16), skyMat.clone()));
  scene.environment = pmrem.fromScene(envScene, 0.02).texture;
  pmrem.dispose();

  // key light with real shadows; the shadow camera follows the player so a
  // tight ortho box gives crisp contact shadows across a 3,000-unit world
  const sun = new THREE.DirectionalLight(0xfff0d4, 1.75);
  sun.position.set(-620, 900, -520);
  sun.castShadow = Q.shadow > 0;
  sun.shadow.mapSize.set(Q.shadow || 512, Q.shadow || 512);
  sun.shadow.camera.near = 100;
  sun.shadow.camera.far = 2600;
  const S0 = 620;
  sun.shadow.camera.left = -S0; sun.shadow.camera.right = S0;
  sun.shadow.camera.top = S0; sun.shadow.camera.bottom = -S0;
  sun.shadow.bias = -0.0012;
  sun.shadow.normalBias = 1.4;
  scene.add(sun); scene.add(sun.target);
  sunLight = sun;
  // gentle sky bounce so shadowed sides aren't dead
  scene.add(new THREE.HemisphereLight(0xbcd8f0, 0x5d6a48, 0.30));

  // particle system
  pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
  pPts = new THREE.Points(pGeo, new THREE.PointsMaterial({
    size: 8, vertexColors: true, transparent: true, opacity: 0.95,
    map: dotTexture(), alphaTest: 0.02,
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
  t.anisotropy = 8;
  return t;
}

// --- procedural surface textures -------------------------------------------
// Tiling colour + matching normal map, generated once. This is what stops
// large flat areas reading as plastic under PBR lighting.
function noiseCanvas(size, fn) {
  const cv = document.createElement('canvas'); cv.width = cv.height = size;
  const c = cv.getContext('2d');
  fn(c, size);
  return cv;
}
// Sobel the luminance of a canvas into a tangent-space normal map.
function normalFromCanvas(cv, strength = 2.2) {
  const s = cv.width;
  const src = cv.getContext('2d').getImageData(0, 0, s, s).data;
  const out = document.createElement('canvas'); out.width = out.height = s;
  const oc = out.getContext('2d');
  const img = oc.createImageData(s, s);
  const L = (x, y) => {
    const i = (((y + s) % s) * s + ((x + s) % s)) * 4;
    return (src[i] * 0.299 + src[i + 1] * 0.587 + src[i + 2] * 0.114) / 255;
  };
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const dx = (L(x - 1, y) - L(x + 1, y)) * strength;
    const dy = (L(x, y - 1) - L(x, y + 1)) * strength;
    const len = Math.hypot(dx, dy, 1);
    const i = (y * s + x) * 4;
    img.data[i] = ((dx / len) * 0.5 + 0.5) * 255;
    img.data[i + 1] = ((dy / len) * 0.5 + 0.5) * 255;
    img.data[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
    img.data[i + 3] = 255;
  }
  oc.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(out);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
// soft round sprite for every Points system — untextured PointsMaterial draws
// hard SQUARES, which read as confetti rather than dust or sparks
let DOT = null;
function dotTexture() {
  if (DOT) return DOT;
  const s = 64;
  const cv = document.createElement('canvas'); cv.width = cv.height = s;
  const c = cv.getContext('2d');
  const g = c.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g; c.fillRect(0, 0, s, s);
  DOT = new THREE.CanvasTexture(cv);
  return DOT;
}

// neutral value-noise used as a world-space detail multiply (tiles seamlessly
// because every blob is drawn wrapped across all four edges)
let GRAIN = null;
function grainTexture() {
  if (GRAIN) return GRAIN;
  const s = 256;
  const cv = document.createElement('canvas'); cv.width = cv.height = s;
  const c = cv.getContext('2d');
  c.fillStyle = '#808080'; c.fillRect(0, 0, s, s);
  for (let i = 0; i < 2600; i++) {
    const x = Math.random() * s, y = Math.random() * s;
    const r = 1 + Math.random() * 5;
    const v = Math.random() < 0.5 ? 0 : 255;
    c.fillStyle = `rgba(${v},${v},${v},${0.05 + Math.random() * 0.16})`;
    for (const [ox, oy] of [[0, 0], [s, 0], [-s, 0], [0, s], [0, -s]]) {
      c.beginPath(); c.arc(x + ox, y + oy, r, 0, 6.283); c.fill();
    }
  }
  GRAIN = new THREE.CanvasTexture(cv);
  GRAIN.wrapS = GRAIN.wrapT = THREE.RepeatWrapping;
  return GRAIN;
}

const SURF = {};
function surface(kind) {
  if (SURF[kind]) return SURF[kind];
  const S2 = 256;
  const cv = noiseCanvas(S2, (c, s) => {
    const base = { grass: '#4e7c38', sand: '#c9b184', dirt: '#7d6146', ice: '#dbe9f2',
      straw: '#c4a35c', water: '#2f7fa8', stone: '#8d8a83', jungle: '#3d6b33',
      snow: '#e8f0f6', bark: '#6b4f33' }[kind] || '#6a6a6a';
    c.fillStyle = base; c.fillRect(0, 0, s, s);
    const speck = { grass: 900, sand: 1400, dirt: 900, ice: 260, straw: 1100,
      water: 300, stone: 700, jungle: 900, snow: 260, bark: 700 }[kind] || 600;
    for (let i = 0; i < speck; i++) {
      const x = Math.random() * s, y = Math.random() * s;
      const l = (Math.random() - 0.5) * (kind === 'ice' || kind === 'snow' ? 0.10 : 0.34);
      c.fillStyle = `rgba(${l > 0 ? 255 : 0},${l > 0 ? 255 : 0},${l > 0 ? 235 : 0},${Math.abs(l)})`;
      if (kind === 'grass' || kind === 'jungle') {           // blades
        c.fillRect(x, y, 1.4, 3 + Math.random() * 5);
      } else if (kind === 'straw') {
        c.save(); c.translate(x, y); c.rotate(Math.random() * 3.14);
        c.fillRect(0, 0, 9 + Math.random() * 8, 1.6); c.restore();
      } else if (kind === 'bark') {
        c.fillRect(x, y, 2, 10 + Math.random() * 20);
      } else {
        c.beginPath(); c.arc(x, y, 0.7 + Math.random() * 2.1, 0, 6.283); c.fill();
      }
    }
    if (kind === 'water') {                                   // ripple bands
      for (let i = 0; i < 26; i++) {
        c.strokeStyle = `rgba(255,255,255,${0.03 + Math.random() * 0.05})`;
        c.lineWidth = 1 + Math.random() * 2;
        c.beginPath();
        const y0 = Math.random() * s;
        for (let x = 0; x <= s; x += 8) c.lineTo(x, y0 + Math.sin(x * 0.06 + i) * 4);
        c.stroke();
      }
    }
  });
  const map = canvasTex(cv);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  const nrm = normalFromCanvas(cv, kind === 'ice' || kind === 'water' ? 1.1 : 2.6);
  SURF[kind] = { map, normalMap: nrm };
  return SURF[kind];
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
  // ⚠️ albedo, not final pixels: authored dark because PBR + sun + IBL adds a
  // lot of light on top. Bright paint here reads as blown-out white in game.
  c.fillStyle = '#44673c'; c.fillRect(0, 0, S, S);
  for (let i = 0; i < 5200; i++) {                 // clumpy turf, not flat paint
    const g = rng();
    c.fillStyle = g < 0.4 ? '#3a5a33' : g < 0.75 ? '#4d7343' : '#587f49';
    c.fillRect(rng() * S, rng() * S, 2 + rng() * 5, 2 + rng() * 4);
  }
  // paths
  c.strokeStyle = '#6b5c40'; c.lineCap = 'round';
  for (const hk of HAB_KEYS) {
    const h = HABITATS[hk]; if (!h.gatePos) continue;
    c.lineWidth = 56 * k * 2;
    c.beginPath(); c.moveTo(h.gatePos.x * k, h.gatePos.y * k);
    c.lineTo(FIELD.x * k, FIELD.y * k); c.stroke();
  }
  c.lineWidth = 64 * k * 2;
  c.beginPath(); c.moveTo(SPAWN_POINT.x * k, S - 20); c.lineTo(SPAWN_POINT.x * k, SPAWN_POINT.y * k); c.stroke();
  // central field
  c.fillStyle = '#a08f66';
  c.beginPath(); c.arc(FIELD.x * k, FIELD.y * k, FIELD.r * k, 0, Math.PI * 2); c.fill();
  c.strokeStyle = '#7d6b45'; c.lineWidth = 8; c.stroke();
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

  // ground: the painted layout map (which is only ~0.7 px per world unit, far
  // too coarse for grain) multiplied by a HIGH-FREQUENCY world-space detail
  // texture injected into the shader. That's what gives sand its grit and grass
  // its blades without destroying the painted layout.
  const gt = paintGround();
  const detail = surface('grass').normalMap.clone();
  detail.needsUpdate = true;
  detail.wrapS = detail.wrapT = THREE.RepeatWrapping;
  detail.repeat.set(90, 90);
  const grainTex = grainTexture();
  const groundMat = new THREE.MeshStandardMaterial({
    map: gt, normalMap: detail, normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.96, metalness: 0, envMapIntensity: 0.5 });
  groundMat.onBeforeCompile = (sh) => {
    sh.uniforms.detailMap = { value: grainTex };
    sh.uniforms.detailScale = { value: 0.055 };     // ~18 world units per tile
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vWorldXZ;')
      .replace('#include <begin_vertex>',
        '#include <begin_vertex>\nvWorldXZ = (modelMatrix * vec4(position, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>',
        '#include <common>\nuniform sampler2D detailMap;\nuniform float detailScale;\nvarying vec2 vWorldXZ;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec3 dtl = texture2D(detailMap, vWorldXZ * detailScale).rgb;
        vec3 dtl2 = texture2D(detailMap, vWorldXZ * detailScale * 4.7).rgb;
        diffuseColor.rgb *= (0.60 + 0.80 * dtl.r) * (0.80 + 0.40 * dtl2.r);`);
  };
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(WORLD.w, WORLD.h), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(WORLD.w / 2, 0, WORLD.h / 2);
  ground.receiveShadow = true;
  worldGroup.add(ground);

  // fences — instanced: one draw for wood, one for the indoor glass houses
  const barkSurf = surface('bark');
  const barkMap = barkSurf.map.clone(); barkMap.needsUpdate = true;
  barkMap.wrapS = barkMap.wrapT = THREE.RepeatWrapping; barkMap.repeat.set(2, 1);
  const woodMat = new THREE.MeshStandardMaterial({
    color: 0xa08050, map: barkMap, normalMap: barkSurf.normalMap,
    normalScale: new THREE.Vector2(0.8, 0.8), roughness: 0.9, metalness: 0 });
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
  woodIM.castShadow = true; woodIM.receiveShadow = true;
  woodWalls.forEach((w, i) => placeWall(woodIM, w, i, 24));
  const glassIM = new THREE.InstancedMesh(unitBox,
    new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.30, depthWrite: false,
      roughness: 0.06, metalness: 0.0 }),
    glassWalls.length);
  glassWalls.forEach((w, i) => {
    placeWall(glassIM, w, i, 44);
    glassIM.setColorAt(i, _c.set(INDOOR[w.hab]));
  });
  worldGroup.add(woodIM, glassIM);

  // post-and-rail dressing on the wooden fences
  let postN = 0;
  for (const w of woodWalls) postN += Math.max(2, Math.floor(Math.max(w.w, w.h) / 46));
  const fencePostIM = new THREE.InstancedMesh(unitBox,
    new THREE.MeshStandardMaterial({ color: 0x5c4226 }), postN);
  let pfi = 0;
  for (const w of woodWalls) {
    const horiz = w.w >= w.h;
    const n = Math.max(2, Math.floor(Math.max(w.w, w.h) / 46));
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1 || 1);
      _p.set(horiz ? w.x + 4 + t * (w.w - 8) : w.x + w.w / 2, 15,
             horiz ? w.y + w.h / 2 : w.y + 4 + t * (w.h - 8));
      _s.set(7, 30, 7);
      _m.compose(_p, _qIdent, _s);
      fencePostIM.setMatrixAt(pfi++, _m);
    }
  }
  fencePostIM.count = pfi;
  const railIM = new THREE.InstancedMesh(unitBox,
    new THREE.MeshStandardMaterial({ color: 0x8a6038 }), woodWalls.length);
  woodWalls.forEach((w, i) => {
    _p.set(w.x + w.w / 2, 25.5, w.y + w.h / 2);
    _s.set(Math.max(w.w, 5) + 4, 4, Math.max(w.h, 5) + 4);
    _m.compose(_p, _qIdent, _s);
    railIM.setMatrixAt(i, _m);
  });
  worldGroup.add(fencePostIM, railIM);

  // wildflowers scattered on the lawn (outside field & habitats)
  const flCols = [0xffffff, 0xf0d02a, 0xe88aa8, 0xc4a8ff];
  const lawnIM = new THREE.InstancedMesh(new THREE.SphereGeometry(2.6, 8, 6),
    new THREE.MeshStandardMaterial(), 240);
  let lfi = 0;
  for (let t = 0; t < 1000 && lfi < 240; t++) {
    const x = Math.random() * cfg.WORLD.w, z = Math.random() * cfg.WORLD.h;
    const dx = x - cfg.FIELD.x, dz = z - cfg.FIELD.y;
    if (dx * dx + dz * dz < (cfg.FIELD.r + 60) ** 2) continue;
    if (HAB_KEYS.some(k => { const r = HABITATS[k].rect;
      return x > r.x - 30 && x < r.x + r.w + 30 && z > r.y - 30 && z < r.y + r.h + 30; })) continue;
    _p.set(x, 1.6, z); _s.set(1, 0.55, 1);
    _m.compose(_p, _qIdent, _s);
    lawnIM.setMatrixAt(lfi, _m);
    lawnIM.setColorAt(lfi, _c.set(flCols[lfi % 4]));
    lfi++;
  }
  lawnIM.count = lfi;
  worldGroup.add(lawnIM);

  // pens — instanced frames/posts, plus ONE textured slab mesh per habitat so
  // each enclosure has a real surface (grass, sand, ice, straw, water…)
  const PEN_SURFACE = {
    aquarium: 'water', pond: 'water', reptile: 'sand', outback: 'dirt',
    jungle: 'jungle', savanna: 'sand', arctic: 'ice', farm: 'straw',
    butterfly: 'grass', forest: 'grass',
  };
  signCtxs = [];
  const frameIM = new THREE.InstancedMesh(unitBox, new THREE.MeshStandardMaterial({ roughness: 0.85 }), PENS.length);
  const postIM = new THREE.InstancedMesh(new THREE.CylinderGeometry(1.4, 1.4, 15), woodMat, PENS.length);
  const slabByHab = {}, slabIdx = {};
  for (const hk of HAB_KEYS) {
    const surf = surface(PEN_SURFACE[hk] || 'dirt');
    const map = surf.map.clone(); map.needsUpdate = true;
    map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(3, 3);
    const nrm = surf.normalMap.clone(); nrm.needsUpdate = true;
    nrm.wrapS = nrm.wrapT = THREE.RepeatWrapping; nrm.repeat.set(3, 3);
    const watery = PEN_SURFACE[hk] === 'water', icy = PEN_SURFACE[hk] === 'ice';
    const mat = new THREE.MeshStandardMaterial({
      map, normalMap: nrm,
      normalScale: new THREE.Vector2(watery ? 0.5 : 1.05, watery ? 0.5 : 1.05),
      roughness: watery ? 0.12 : icy ? 0.24 : 0.95,
      metalness: watery ? 0.35 : 0.0,
      color: new THREE.Color(HABITATS[hk].pen).lerp(new THREE.Color(0xffffff), 0.28),
    });
    if (watery) waterMats.push({ mat, map, nrm });   // scrolled each frame
    const n = HABITATS[hk].species.length;
    const im = new THREE.InstancedMesh(unitBox, mat, n);
    im.receiveShadow = true;
    slabByHab[hk] = im; slabIdx[hk] = 0;
    worldGroup.add(im);
  }
  penSlabs = { byHab: slabByHab, order: [], bases: [] };
  for (let i = 0; i < PENS.length; i++) {
    const pen = PENS[i], h = pen.hab;
    const slabIM = slabByHab[h.key];
    const si = slabIdx[h.key]++;
    penSlabs.order.push({ im: slabIM, i: si });
    _p.set(pen.x + pen.w / 2, 0.8, pen.y + pen.h / 2);
    _s.set(pen.w + 6, 1.6, pen.h + 6);
    _m.compose(_p, _qIdent, _s);
    frameIM.setMatrixAt(i, _m);
    frameIM.setColorAt(i, _c.set(h.penEdge));
    _p.set(pen.x + pen.w / 2, 1.2, pen.y + pen.h / 2);
    _s.set(pen.w - 4, 2.4, pen.h - 4);
    _m.compose(_p, _qIdent, _s);
    slabIM.setMatrixAt(si, _m);                     // per-habitat index, not global
    slabIM.setColorAt(si, _c.set(0xffffff));        // texture carries the colour now
    penSlabs.bases.push(new THREE.Color(0xffffff));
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
  worldGroup.add(frameIM, postIM);   // slabs were added per-habitat above
  frameIM.castShadow = true; frameIM.receiveShadow = true;
  postIM.castShadow = true;

  // a pennant flies over every FINISHED pen (count set by setPenFlags)
  const flagGrp = new THREE.Group();
  flagPoleIM = new THREE.InstancedMesh(new THREE.CylinderGeometry(1.2, 1.2, 34, 6),
    new THREE.MeshStandardMaterial({ color: 0xd8d2c4 }), PENS.length);
  flagClothIM = new THREE.InstancedMesh(unitBox,
    new THREE.MeshStandardMaterial({ color: 0x7fe08a }), PENS.length);
  flagPoleIM.count = 0; flagClothIM.count = 0;
  flagGrp.add(flagPoleIM, flagClothIM);
  worldGroup.add(flagGrp);

  // themed pen dressing (all instanced / shared, view-only flourish)
  buildPenDressing(unitBox);

  // --- real 3D grass on the lawn -------------------------------------------
  // ~9,000 instanced blades placed once on valid lawn ground, bending in the
  // wind entirely in the vertex shader (zero CPU cost per frame).
  if (QUALITY[QK].grass > 0) {                        // Low quality: painted lawn only
    const BH = 9;                                     // blade height
    const blade = new THREE.ConeGeometry(1.15, BH, 3, 1, true);
    blade.translate(0, BH / 2, 0);                    // pivot at the root
    // ⚠️ white base: InstancedMesh instanceColor MULTIPLIES the material colour,
    // so tinting both made the blades darker than the lawn they grow out of
    const gmat = new THREE.MeshStandardMaterial({
      color: 0xffffff, roughness: 0.95, metalness: 0,
      side: THREE.DoubleSide, envMapIntensity: 0.4 });
    gmat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = grassTimeUniform;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
          uniform float uTime;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          // bend proportionally to height, phase-offset by world position so the
          // whole lawn ripples instead of swaying as one block
          vec3 wp = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
          float bend = smoothstep(0.0, 9.0, position.y);
          float w = sin(uTime * 1.7 + wp.x * 0.018 + wp.z * 0.013)
                  + 0.4 * sin(uTime * 3.1 + wp.x * 0.05);
          transformed.x += w * bend * 2.0;
          transformed.z += w * bend * 1.0;`);
    };
    // paths must stay bare — grass sprouting down the middle of the walkway
    // looks wrong, so each candidate is tested against every gate path segment
    const paths = [];
    for (const hk of HAB_KEYS) {
      const h = HABITATS[hk]; if (!h.gatePos) continue;
      paths.push([h.gatePos.x, h.gatePos.y, cfg.FIELD.x, cfg.FIELD.y]);
    }
    paths.push([cfg.SPAWN_POINT.x, cfg.WORLD.h, cfg.SPAWN_POINT.x, cfg.SPAWN_POINT.y]);
    const nearPath = (x, z) => {
      for (const [ax, az, bx, bz] of paths) {
        const vx = bx - ax, vz = bz - az;
        const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz)));
        const px = ax + vx * t - x, pz = az + vz * t - z;
        if (px * px + pz * pz < 40 * 40) return true;
      }
      return false;
    };
    // grown in TUFTS — uniform scatter reads as scattered spikes, clumps read
    // as turf. ~5,000 tufts × 7 blades, only 3 triangles each.
    const N = QUALITY[QK].grass, PER = 7;
    const gim = new THREE.InstancedMesh(blade, gmat, Math.max(1, N));
    gim.castShadow = false; gim.receiveShadow = true;
    let gi = 0;
    for (let t = 0; t < N * 3 && gi < N; t++) {
      const cxp = Math.random() * cfg.WORLD.w, czp = Math.random() * cfg.WORLD.h;
      const dx = cxp - cfg.FIELD.x, dz = czp - cfg.FIELD.y;
      if (dx * dx + dz * dz < (cfg.FIELD.r + 34) ** 2) continue;      // not on the mat
      if (HAB_KEYS.some(k => { const r = HABITATS[k].rect;
        return cxp > r.x - 26 && cxp < r.x + r.w + 26 && czp > r.y - 26 && czp < r.y + r.h + 26; })) continue;
      if (nearPath(cxp, czp)) continue;
      const hue = 0.24 + Math.random() * 0.05;
      for (let b = 0; b < PER && gi < N; b++) {
        const a = Math.random() * 6.283, rad = Math.random() * 9;
        _p.set(cxp + Math.cos(a) * rad, 0, czp + Math.sin(a) * rad);
        _e.set((Math.random() - 0.5) * 0.26, Math.random() * 6.283, (Math.random() - 0.5) * 0.26);
        _q.setFromEuler(_e);
        const sc = 0.75 + Math.random() * 0.7;
        _s.set(sc, sc * (0.7 + Math.random() * 0.9), sc);
        _m.compose(_p, _q, _s);
        gim.setMatrixAt(gi, _m);
        gim.setColorAt(gi, _c.setHSL(hue + (Math.random() - 0.5) * 0.02,
                                     0.44 + Math.random() * 0.16,
                                     0.34 + Math.random() * 0.13));
        gi++;
      }
    }
    gim.count = gi;
    worldGroup.add(gim);
  }

  // themed pair of landmarks flanking each habitat gate — so every entrance
  // is recognisable from across the lawn
  const GATE_PROP = {
    aquarium: 'coral', reptile: 'boulder', outback: 'boulder', jungle: 'palm',
    savanna: 'acacia', arctic: 'berg', farm: 'haystack', butterfly: 'bloom',
    pond: 'reeds', forest: 'pine',
  };
  const gp = new THREE.Group();
  for (const hk of HAB_KEYS) {
    const h = HABITATS[hk]; if (!h.gatePos) continue;
    const kind = GATE_PROP[hk] || 'boulder';
    const horiz = h.gate === 'N' || h.gate === 'S';
    for (const side of [-1, 1]) {
      const gx = h.gatePos.x + (horiz ? side * 105 : 0);
      const gz = h.gatePos.y + (horiz ? 0 : side * 105);
      const out = h.gate === 'N' ? -46 : h.gate === 'S' ? 46 : 0;
      const outX = h.gate === 'W' ? -46 : h.gate === 'E' ? 46 : 0;
      const g = new THREE.Group();
      const put = (geo, col, y, sc = 1, rx = 0) => {
        const m2 = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: col }));
        m2.position.y = y; m2.scale.setScalar(sc); m2.rotation.x = rx; g.add(m2); return m2;
      };
      if (kind === 'coral') {
        put(new THREE.ConeGeometry(11, 42, 7), 0xf07aa8, 21);
        put(new THREE.SphereGeometry(9, 8, 6), 0xffb03d, 40);
        put(new THREE.ConeGeometry(7, 26, 6), 0x6fd8e8, 13).position.x = 14;
      } else if (kind === 'palm') {
        put(new THREE.CylinderGeometry(4, 6, 62, 7), 0x8a6a3e, 31);
        for (let i = 0; i < 5; i++) {
          const f = put(new THREE.SphereGeometry(15, 7, 5), 0x3f9a44, 62, 1);
          f.scale.set(1.5, 0.16, 0.6);
          f.rotation.y = i * 1.26; f.position.x = Math.cos(i * 1.26) * 13;
          f.position.z = Math.sin(i * 1.26) * 13;
        }
      } else if (kind === 'acacia') {
        put(new THREE.CylinderGeometry(4, 7, 48, 7), 0x8a7050, 24);
        const cap = put(new THREE.SphereGeometry(26, 10, 6), 0x6a9a4a, 52);
        cap.scale.set(1, 0.35, 1);
      } else if (kind === 'berg') {
        put(new THREE.ConeGeometry(20, 44, 5), 0xdff0fa, 22);
        put(new THREE.ConeGeometry(11, 26, 5), 0xf4fbff, 13).position.set(16, 0, 8);
      } else if (kind === 'haystack') {
        const s2 = put(new THREE.CylinderGeometry(17, 20, 30, 9), 0xd9b45e, 15);
        put(new THREE.ConeGeometry(21, 16, 9), 0xc9a44e, 38);
      } else if (kind === 'bloom') {
        put(new THREE.CylinderGeometry(2.5, 2.5, 40, 6), 0x4a8a3a, 20);
        put(new THREE.SphereGeometry(13, 9, 7), 0xf0d02a, 44);
        for (let i = 0; i < 6; i++) {
          const pet = put(new THREE.SphereGeometry(8, 7, 5), 0xe88ad0, 44);
          pet.scale.set(1, 0.35, 1);
          pet.position.set(Math.cos(i) * 15, 44, Math.sin(i) * 15);
        }
      } else if (kind === 'reeds') {
        for (let i = 0; i < 5; i++) {
          const r2 = put(new THREE.CylinderGeometry(1.8, 2.4, 34 + i * 5, 5), 0x6a9a4a, 17 + i * 2.5);
          r2.position.x = (i - 2) * 7;
          const tip = put(new THREE.CapsuleGeometry(3.4, 8, 3, 6), 0x7a5230, 36 + i * 5);
          tip.position.x = (i - 2) * 7;
        }
      } else if (kind === 'pine') {
        put(new THREE.CylinderGeometry(4, 5, 26, 6), 0x6b4a2e, 13);
        put(new THREE.ConeGeometry(19, 34, 8), 0x2f6a45, 38);
        put(new THREE.ConeGeometry(14, 26, 8), 0x2f6a45, 56);
      } else {
        const b = put(new THREE.DodecahedronGeometry(20), 0x8f8d84, 13);
        b.scale.y = 0.7;
      }
      g.position.set(gx + outX, 0, gz + out);
      gp.add(g);
    }
  }
  worldGroup.add(gp);

  // --- ambient wildlife -----------------------------------------------------
  // Nothing to do with the sim: birds riding thermals overhead, butterflies
  // wandering the lawn, dragonflies skimming the water. Pure life.
  buildFlyers(cfg);

  // drifting pollen / dust motes hanging in the sunlight (follows the camera)
  {
    const n = 190;
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(n * 3);
    moteSeed = [];
    for (let i = 0; i < n; i++) {
      // kept above head height — motes down at ground level read as litter
      moteSeed.push({ x: (Math.random() - 0.5) * 820, y: 55 + Math.random() * 150,
                      z: (Math.random() - 0.5) * 820, p: Math.random() * 6.283,
                      s: 0.35 + Math.random() * 0.8 });
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    motes = new THREE.Points(g, new THREE.PointsMaterial({
      size: 3.0, color: 0xfff0cc, transparent: true, opacity: 0.30,
      map: dotTexture(), depthWrite: false,
      blending: THREE.AdditiveBlending, sizeAttenuation: true }));
    motes.frustumCulled = false;
    scene.add(motes);
  }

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
    // ⚠️ hangs over the wall OPPOSITE the gate. Putting it on the north edge
    // parked it right in your face on south-side habitats (pond/forest/butterfly),
    // blocking the very entrance you walk toward.
    const bx = h.gate === 'W' ? r.x + r.w - 24 : h.gate === 'E' ? r.x + 24 : r.x + r.w / 2;
    const bz = h.gate === 'N' ? r.y + r.h - 20 : h.gate === 'S' ? r.y + 20 : r.y + r.h / 2;
    banner.position.set(bx, 104, bz);
    banner.quaternion.copy(STANDEE_TILT);
    worldGroup.add(banner);
  }

  // entrance arch
  const arch = new THREE.Group();
  const postG = new THREE.CylinderGeometry(4, 4, 60);
  const pl = new THREE.Mesh(postG, woodMat); pl.position.set(-55, 30, 0);
  const pr2 = new THREE.Mesh(postG, woodMat); pr2.position.set(55, 30, 0);
  const beam = new THREE.Mesh(unitBox, new THREE.MeshStandardMaterial({ color: 0xc9a35e }));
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
  waterMat = new THREE.MeshStandardMaterial({ color: 0x3fb8e8, transparent: true, opacity: 0.55, depthWrite: false });
  const waterIM = new THREE.InstancedMesh(unitBox, waterMat, waterPens.length);
  waterPens.forEach((p, i) => put(waterIM, i, p.x + p.w / 2, 3.4, p.y + p.h / 2, p.w - 12, 2, p.h - 12));
  worldGroup.add(waterIM);
  // flowers in every butterfly section
  const fPens = PENS.filter(p => p.hab.key === 'butterfly');
  const fCols = [0xe668a0, 0xf0d02a, 0xffffff, 0xc48aff];
  const flowerIM = new THREE.InstancedMesh(new THREE.SphereGeometry(3.6, 8, 8),
    new THREE.MeshStandardMaterial(), fPens.length * 3);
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
      new THREE.MeshStandardMaterial({ color }), pens.length * 3);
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
  const hayIM = new THREE.InstancedMesh(unitBox, new THREE.MeshStandardMaterial({ color: 0xd9b45e }), hPens.length);
  hPens.forEach((p, i) => put(hayIM, i, p.x + p.w - 22, 5, p.y + p.h - 26, 18, 10, 12));
  worldGroup.add(hayIM);
  // lily pads floating on the pond
  const pondPens = PENS.filter(p => p.hab.key === 'pond');
  const lilyIM = new THREE.InstancedMesh(new THREE.CylinderGeometry(7, 7, 0.8, 12),
    new THREE.MeshStandardMaterial({ color: 0x4a8a3a }), pondPens.length * 3);
  pondPens.forEach((p, i) => {
    for (let k = 0; k < 3; k++)
      put(lilyIM, i * 3 + k, p.x + 18 + Math.random() * (p.w - 36), 4.8,
          p.y + 14 + Math.random() * (p.h - 28), 1, 1, 1);
  });
  worldGroup.add(lilyIM);
}

// --- ambient wildlife -------------------------------------------------------
function buildFlyers(cfg) {
  // a bird: two swept wings + a body, flapped by scaling the wings in Y
  const birdG = new THREE.BufferGeometry();
  {
    const shape = new THREE.BufferGeometry();
    const body = new THREE.CapsuleGeometry(1.5, 5, 3, 6).toNonIndexed();
    body.rotateX(Math.PI / 2);
    const wl = new THREE.ConeGeometry(2.2, 13, 3).toNonIndexed();
    wl.rotateZ(Math.PI / 2); wl.translate(-7, 0, 0);
    const wr = wl.clone(); wr.translate(14, 0, 0);
    const merge = [body, wl, wr];
    let tot = 0; for (const g of merge) tot += g.attributes.position.count;
    const pos = new Float32Array(tot * 3), nor = new Float32Array(tot * 3);
    let o = 0;
    for (const g of merge) {
      pos.set(g.attributes.position.array, o * 3);
      nor.set(g.attributes.normal.array, o * 3);
      o += g.attributes.position.count; g.dispose();
    }
    shape.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    shape.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    birdG.copy(shape);
  }
  const birdMat = new THREE.MeshStandardMaterial({ color: 0x3a3f4a, roughness: 0.9, envMapIntensity: 0.6 });
  birds = new THREE.InstancedMesh(birdG, birdMat, 7);
  birds.frustumCulled = false;
  birdState = [];
  for (let i = 0; i < 7; i++) {
    birdState.push({
      cx: 600 + Math.random() * 1800, cz: 500 + Math.random() * 1900,
      r: 260 + Math.random() * 420, y: 165 + Math.random() * 120,
      a: Math.random() * 6.283, sp: 0.13 + Math.random() * 0.12,
      flap: Math.random() * 6.283,
    });
  }
  scene.add(birds);

  // butterflies drifting over the lawn
  const wing = new THREE.PlaneGeometry(7, 5);
  const bfMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, side: THREE.DoubleSide, roughness: 0.8, envMapIntensity: 0.7 });
  flutter = new THREE.InstancedMesh(wing, bfMat, 46);
  flutter.frustumCulled = false;
  flutState = [];
  const bfCols = [0xff8a1f, 0x2f7dff, 0xf0d02a, 0xe88aa8, 0xdfe8f0, 0x9a5ae0];
  for (let i = 0; i < 46; i++) {
    const s = { x: Math.random() * cfg.WORLD.w, z: Math.random() * cfg.WORLD.h,
      y: 22 + Math.random() * 40, a: Math.random() * 6.283,
      sp: 26 + Math.random() * 26, p: Math.random() * 6.283, turn: 0 };
    flutState.push(s);
    flutter.setColorAt(i, _c.set(bfCols[i % bfCols.length]));
  }
  scene.add(flutter);

  // dragonflies skimming the water pens
  const wpens = CFG.PENS.filter(p => p.hab.key === 'pond' || p.hab.key === 'aquarium');
  dfly = new THREE.InstancedMesh(new THREE.PlaneGeometry(4.5, 1.6),
    new THREE.MeshStandardMaterial({ color: 0x7fe8d8, side: THREE.DoubleSide,
      transparent: true, opacity: 0.85, roughness: 0.5 }), 26);
  dfly.frustumCulled = false;
  dflyState = [];
  for (let i = 0; i < 26; i++) {
    const pen = wpens[i % Math.max(1, wpens.length)];
    dflyState.push({ cx: pen ? pen.x + pen.w / 2 : 1500, cz: pen ? pen.y + pen.h / 2 : 1500,
      r: 14 + Math.random() * 26, a: Math.random() * 6.283,
      sp: 1.4 + Math.random() * 1.6, y: 14 + Math.random() * 12, p: Math.random() * 6.283 });
  }
  scene.add(dfly);

  // expanding ripple rings (swimmers + splashes)
  rippleIM = new THREE.InstancedMesh(new THREE.RingGeometry(0.8, 1, 20),
    new THREE.MeshBasicMaterial({ color: 0xdff4ff, transparent: true, opacity: 0.5,
      side: THREE.DoubleSide, depthWrite: false }), 60);
  rippleIM.frustumCulled = false; rippleIM.count = 0;
  scene.add(rippleIM);
}

export function ripple(x, z, y = 6, life = 1.5, max = 34) {
  if (ripples.length > 55) return;
  ripples.push({ x, z, y, t: 0, life, max });
}

// per-seed scatter: props & deco (called again by newZoo with the fresh arrays)
export function rebuildDynamic(props, deco) {
  if (props) CFG.props = props;
  if (deco) CFG.deco = deco;
  if (dynGroup) { scene.remove(dynGroup); dynGroup.traverse(o => { if (o.geometry) o.geometry.dispose(); }); }
  dynGroup = new THREE.Group();
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x8a6a3e });
  const darkWood = new THREE.MeshStandardMaterial({ color: 0x6b4f2c });
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x8f8d84 });
  // foliage sways on the same wind clock as the grass (vertex shader, no CPU)
  const swayLeaves = (mat) => {
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = grassTimeUniform;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec3 owp = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
          float lift = smoothstep(6.0, 46.0, transformed.y + owp.y);
          float sw = sin(uTime * 1.15 + owp.x * 0.012 + owp.z * 0.009)
                   + 0.35 * sin(uTime * 2.3 + owp.z * 0.03);
          transformed.x += sw * lift * 2.6;
          transformed.z += sw * lift * 1.3;`);
    };
    return mat;
  };
  const leafMat = swayLeaves(new THREE.MeshStandardMaterial({ color: 0x3f7d38, roughness: 0.92 }));
  const leafMat2 = swayLeaves(new THREE.MeshStandardMaterial({ color: 0x2f6a45, roughness: 0.92 }));
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4a2e });
  for (const pr of CFG.props) {
    let m;
    if (pr.kind === 'chest') {
      // the tipped-open toy chest at the heart of the disaster
      m = new THREE.Group();
      const wood2 = new THREE.MeshStandardMaterial({ color: 0x9a6a3a });
      const wood3 = new THREE.MeshStandardMaterial({ color: 0x7a5228 });
      const base = new THREE.Mesh(new THREE.BoxGeometry(92, 36, 60), wood2); base.position.y = 18;
      const trim = new THREE.Mesh(new THREE.BoxGeometry(97, 6, 65), wood3); trim.position.y = 34;
      const inner = new THREE.Mesh(new THREE.BoxGeometry(82, 5, 50),
        new THREE.MeshStandardMaterial({ color: 0x3a2c1e })); inner.position.y = 35;
      const lid = new THREE.Mesh(new THREE.BoxGeometry(92, 8, 60), wood3);
      lid.position.set(0, 42, -46); lid.rotation.x = -2.25;    // flung open backward
      m.add(base, trim, inner, lid);
      const blockCols = [0xe05a4a, 0x4a90e0, 0xf0c04a, 0x5ac06a];
      for (let i = 0; i < 4; i++) {                            // spilled toy blocks
        const b = new THREE.Mesh(new THREE.BoxGeometry(12, 12, 12),
          new THREE.MeshStandardMaterial({ color: blockCols[i] }));
        b.position.set(-32 + i * 21, 6, 42 + (i % 2) * 15);
        b.rotation.y = i * 0.7;
        m.add(b);
      }
      m.position.set(pr.x, 0, pr.y); m.rotation.y = pr.rot;
    } else if (pr.kind === 'crate') {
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
          new THREE.MeshStandardMaterial({ color: [0xe668a0, 0xf0d02a, 0xe66868, 0xc48aff, 0xffffff][i] }));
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
    if (d.e === '\u{1F333}') {          // broadleaf: tapered trunk, boughs, layered canopy
      const t = new THREE.Mesh(new THREE.CylinderGeometry(2.6 * s, 5.2 * s, 30 * s, 7), trunkMat);
      t.position.y = 15 * s;
      g.add(t);
      for (let b = 0; b < 3; b++) {     // boughs lifting into the crown
        const a2 = b * 2.1 + 0.4;
        const bo = new THREE.Mesh(new THREE.CylinderGeometry(1.2 * s, 2.2 * s, 15 * s, 5), trunkMat);
        bo.position.set(Math.cos(a2) * 5 * s, 30 * s, Math.sin(a2) * 5 * s);
        bo.rotation.set(Math.sin(a2) * 0.5, 0, -Math.cos(a2) * 0.5);
        g.add(bo);
      }
      // several overlapping clumps read as foliage; one sphere reads as a ball
      const crown = [[0, 38, 0, 15], [-9, 34, 4, 11], [9, 35, -3, 11.5],
                     [2, 44, 6, 10], [-4, 43, -6, 9.5]];
      for (const [ox, oy, oz, r] of crown) {
        const m2 = new THREE.Mesh(new THREE.SphereGeometry(r * s, 8, 6), leafMat);
        m2.position.set(ox * s, oy * s, oz * s);
        m2.scale.y = 0.82;
        g.add(m2);
      }
    } else if (d.e === '\u{1F332}') {   // conifer: stacked tiers, thinning upward
      const t = new THREE.Mesh(new THREE.CylinderGeometry(2.2 * s, 4 * s, 20 * s, 6), trunkMat);
      t.position.y = 10 * s;
      g.add(t);
      for (let i = 0; i < 4; i++) {
        const r = (16 - i * 3.2) * s, h = (18 - i * 2.4) * s;
        const c1 = new THREE.Mesh(new THREE.ConeGeometry(r, h, 8), leafMat2);
        c1.position.y = (20 + i * 9) * s;
        c1.rotation.y = i * 0.6;
        g.add(c1);
      }
    } else if (d.e === '\u{1F33C}') {   // flowers
      for (let i = 0; i < 3; i++) {
        const f = new THREE.Mesh(new THREE.SphereGeometry(2.6 * s),
          new THREE.MeshStandardMaterial({ color: [0xf0d02a, 0xffffff, 0xe668a0][i] }));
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
  dynGroup.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  scene.add(dynGroup);
}

// ---------------------------------------------------------------------------
// SPECIES ASSETS — procedural 3D figurines (animals3d.js), instanced per species
const HOPPERS = new Set(['treefrog', 'dartfrog', 'bullfrog', 'farmrabbit', 'forestrabbit',
  'arctichare', 'quokka', 'chicken', 'duck', 'goose', 'toucan', 'macaw', 'kookaburra',
  'sugarglider', 'squirrel', 'kangaroo', 'emperor', 'rockhopper']);
let ANIMAL_MAT = null;   // one vertex-colored material for every animal
export function speciesAssets(SP) {
  SPl = SP;
  spStart = []; let acc = 0;
  for (const sp of SP) { spStart.push(acc); acc += sp.qty; }
  motions = SP.map(sp =>
    sp.hab === 'butterfly' ? 'fly'
    : (sp.hab === 'aquarium' || sp.key === 'koi' || sp.key === 'mallard' || sp.key === 'swan') ? 'swim'
    : HOPPERS.has(sp.key) ? 'hop' : 'walk');
  // animal hide/skin: matte, very slightly waxy — no metal
  ANIMAL_MAT = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.78, metalness: 0.0, envMapIntensity: 0.55 });
  heights = SP.map(sp => animalHeight(sp.key));
  miniS = SP.map(sp => miniScale(sp.key));
  miniMeshes = []; bigMeshes = [];
  for (const sp of SP) {
    const geo = animalGeometry(sp.key);            // detailed: life-size + carried
    const lo = animalGeometry(sp.key, true);       // low-poly: the 1,500 field minis
    const mm2 = new THREE.InstancedMesh(lo, ANIMAL_MAT, sp.qty);
    mm2.frustumCulled = false; mm2.count = 0;
    mm2.castShadow = true;
    scene.add(mm2); miniMeshes.push(mm2);
    const bm = new THREE.InstancedMesh(geo, ANIMAL_MAT, 5);
    bm.frustumCulled = false; bm.count = 0;
    bm.castShadow = true; bm.receiveShadow = true;
    scene.add(bm); bigMeshes.push(bm);
  }
  buildIcons(SP);
  // faint contact-darkening under each animal — real shadow maps handle the
  // cast shadow now, this just grounds the feet
  shadowMesh = new THREE.InstancedMesh(
    new THREE.CircleGeometry(1, 20),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.10, depthWrite: false }),
    620);
  shadowMesh.frustumCulled = false; shadowMesh.count = 0;
  scene.add(shadowMesh);
  // carried minis (max 5) + selection ring — geometry swapped per species
  carriedMeshes = [];
  for (let i = 0; i < 5; i++) {
    const m = new THREE.Mesh(animalGeometry(SP[0].key), ANIMAL_MAT);
    m.visible = false;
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
  const green = new THREE.MeshStandardMaterial({ color: 0x4a7d52 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x3a5c40 });
  const skin = new THREE.MeshStandardMaterial({ color: 0xf0c8a0 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(10, 12, 6, 14), green); body.position.y = 16;
  const head = new THREE.Mesh(new THREE.SphereGeometry(9, 18, 14), skin); head.position.y = 40;
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(11.5, 11.5, 1.8, 18), dark); brim.position.y = 45.5;
  const dome = new THREE.Mesh(new THREE.SphereGeometry(8.6, 18, 10), dark);
  dome.scale.y = 0.62; dome.position.y = 46;
  const eyeG = new THREE.SphereGeometry(1.7, 8, 8);
  const eyeM = new THREE.MeshBasicMaterial({ color: 0x222222 });
  const e1 = new THREE.Mesh(eyeG, eyeM); e1.position.set(-3.2, 41, 8.2);
  const e2 = new THREE.Mesh(eyeG, eyeM); e2.position.set(3.2, 41, 8.2);
  playerGroup.add(body, head, brim, dome, e1, e2);
  // limbs live in pivot groups hinged at hip/shoulder so they can swing
  playerLimbs = [];
  for (const s of [-1, 1]) {
    const legPivot = new THREE.Group();
    legPivot.position.set(s * 5.5, 11, 0);
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(3.4, 6, 4, 8), green);
    thigh.position.y = -4;
    const foot = new THREE.Mesh(new THREE.BoxGeometry(6, 3.5, 9), dark);
    foot.position.set(0, -9.5, 1.5);
    legPivot.add(thigh, foot);
    playerGroup.add(legPivot);

    const armPivot = new THREE.Group();
    armPivot.position.set(s * 12, 26, 0);
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(3.2, 10, 4, 8), green);
    arm.position.y = -6;
    const hand = new THREE.Mesh(new THREE.SphereGeometry(3.6, 10, 8), skin);
    hand.position.set(0, -12.5, 1);
    armPivot.add(arm, hand);
    armPivot.rotation.z = s * 0.16;
    playerGroup.add(armPivot);
    playerLimbs.push({ leg: legPivot, arm: armPivot, side: s });
  }
  playerGroup.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  for (const s of [-1, 1]) {   // arms + hands
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(3.2, 11, 4, 8), green);
    arm.position.set(s * 12.5, 21, 1); arm.rotation.z = s * 0.35;
    const hand = new THREE.Mesh(new THREE.SphereGeometry(3.4, 10, 8), skin);
    hand.position.set(s * 15.2, 13, 2);
    playerGroup.add(arm, hand);
  }
  scene.add(playerGroup);
  playerShadow = new THREE.Mesh(new THREE.CircleGeometry(13, 24),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.12, depthWrite: false }));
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
  // carry waypoint: where the SELECTED animal in your hands belongs
  wpRing = new THREE.Mesh(new THREE.RingGeometry(0.74, 1, 44),
    new THREE.MeshBasicMaterial({ color: 0x6fe8ff, transparent: true, opacity: 0.55,
      side: THREE.DoubleSide, depthWrite: false }));
  wpRing.rotation.x = -Math.PI / 2; wpRing.position.y = 3.2; wpRing.visible = false;
  scene.add(wpRing);
  wpBeam = new THREE.Mesh(new THREE.CylinderGeometry(10, 16, 240, 14, 1, true),
    new THREE.MeshBasicMaterial({ color: 0x6fe8ff, transparent: true, opacity: 0.16,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  wpBeam.visible = false;
  scene.add(wpBeam);
  wpArrow = new THREE.Mesh(new THREE.ConeGeometry(11, 30, 12),
    new THREE.MeshBasicMaterial({ color: 0x6fe8ff, transparent: true, opacity: 0.95 }));
  wpArrow.visible = false;
  scene.add(wpArrow);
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
// SPECIES ICONS — offscreen 3/4-view renders of the actual figurines, used on
// pen signs and by the DOM UI (carry slots, guide). Built once at boot.
const ICONS = {}, iconImgs = {};
export function getIcon(key) { return ICONS[key]; }
function buildIcons(SP) {
  const r2 = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  r2.setSize(96, 96, false);
  const sc = new THREE.Scene();
  sc.add(new THREE.HemisphereLight(0xffffff, 0x9a9a8a, 1.15));
  const dl = new THREE.DirectionalLight(0xfff2d8, 1.4);
  dl.position.set(-1.5, 2.5, 2.5);
  sc.add(dl);
  const cam2 = new THREE.PerspectiveCamera(32, 1, 1, 1200);
  for (const sp of SP) {
    const geo = animalGeometry(sp.key);
    const m = new THREE.Mesh(geo, ANIMAL_MAT);
    m.rotation.y = -0.65;                         // 3/4 view
    sc.add(m);
    geo.computeBoundingSphere();
    const bs = geo.boundingSphere, d = bs.radius * 2.5;
    cam2.position.set(d * 0.35, bs.center.y + d * 0.42, d * 0.85);
    cam2.lookAt(0, bs.center.y, 0);
    r2.render(sc, cam2);
    ICONS[sp.key] = r2.domElement.toDataURL();    // same-task read = safe
    sc.remove(m);
    const img = new Image();                      // decoded copy for sign canvases
    img.onload = () => {
      const pi = penIdxOf(sp.idx);
      if (signCounts[pi]) updateSign(sp.idx, signCounts[pi].count, signCounts[pi].qty);
    };
    img.src = ICONS[sp.key];
    iconImgs[sp.key] = img;
  }
  r2.dispose();
}

// ---------------------------------------------------------------------------
// SIGNS
const signCounts = [];
export function updateSign(spIdx, count, qty) {
  const pi = penIdxOf(spIdx);
  const s = signCtxs[pi];
  if (!s) return;
  signCounts[pi] = { count, qty };
  const c = s.ctx, pen = s.pen;
  c.clearRect(0, 0, 256, 64);
  c.fillStyle = 'rgba(18,24,18,.88)'; rr(c, 2, 2, 252, 60, 14); c.fill();
  const done = count >= qty;
  c.strokeStyle = done ? '#7fe08a' : pen.hab.penEdge; c.lineWidth = 4;
  rr(c, 2, 2, 252, 60, 14); c.stroke();
  // portrait of the actual figurine (tint dot until the icon decodes)
  const img = iconImgs[pen.sp.key];
  if (img && img.complete && img.naturalWidth) c.drawImage(img, 4, 6, 52, 52);
  else {
    c.fillStyle = pen.sp.tint;
    c.beginPath(); c.arc(28, 32, 11, 0, Math.PI * 2); c.fill();
  }
  c.textBaseline = 'middle'; c.fillStyle = '#fff'; c.textAlign = 'left';
  const nm = fitText(c, pen.sp.name, done ? 96 : 118, 24, true);  // ✓ variant is wider
  c.fillText(nm, 58, 32);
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
  setPenFlags(placedBySp);
}
// pennants over completed pens — rebuilt only when a species finishes (rare)
export function setPenFlags(placedBySp) {
  if (!flagPoleIM) return;
  let n = 0;
  for (const pen of CFG.PENS) {
    if (placedBySp[pen.sp.idx] < pen.sp.qty) continue;
    const fx = pen.x + 12, fz = pen.y + 12;
    _p.set(fx, 17, fz); _s.set(1, 1, 1);
    _m.compose(_p, _qIdent, _s);
    flagPoleIM.setMatrixAt(n, _m);
    _p.set(fx + 8, 28, fz); _s.set(15, 9, 1.5);
    _m.compose(_p, _qIdent, _s);
    flagClothIM.setMatrixAt(n, _m);
    n++;
  }
  flagPoleIM.count = n; flagClothIM.count = n;
  flagPoleIM.instanceMatrix.needsUpdate = true;
  flagClothIM.instanceMatrix.needsUpdate = true;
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
let camZoom = 1;                        // 0.6 = close, 1.7 = wide
export function setZoom(z) { camZoom = Math.max(0.6, Math.min(1.7, z)); return camZoom; }
export function getZoom() { return camZoom; }
export function frame(io) {
  const { G, simT, dt, nearSpawn, tutTarget, whistleRadius, showWhistle, carriedPos } = io;
  const P = G.player;

  // camera follow (fixed yaw — south of player, looking north)
  _v.set(P.x, 285 * camZoom, P.y + 315 * camZoom);
  camCur.lerp(_v, Math.min(1, dt * 6));
  camera.position.copy(camCur);
  camera.lookAt(camCur.x, 0, camCur.z - 345 * camZoom);

  // keep the shadow box on the player (a world-sized ortho would be mush)
  if (sunLight) {
    const fx = P.x, fz = P.y - 180;
    sunLight.position.set(fx - 620, 900, fz - 520);
    sunLight.target.position.set(fx, 0, fz);
    sunLight.target.updateMatrixWorld();
  }

  // player rig: a real walk cycle — legs and arms counter-swing, body rises on
  // each step, and the whole thing eases back to a stand when you stop
  walkPhase += dt * (io.moving ? 9.5 : 0);
  const gait = io.moving ? 1 : 0;
  for (const L of playerLimbs) {
    const target = Math.sin(walkPhase + (L.side > 0 ? 0 : Math.PI)) * 0.62 * gait;
    L.leg.rotation.x += (target - L.leg.rotation.x) * Math.min(1, dt * 14);
    L.arm.rotation.x += (-target * 0.75 - L.arm.rotation.x) * Math.min(1, dt * 14);
  }
  playerGroup.position.set(P.x, io.moving ? Math.abs(Math.sin(walkPhase)) * 1.8 : 0, P.y);
  if (io.moveAngle !== null && io.moveAngle !== undefined) playerGroup.rotation.y = io.moveAngle;
  playerShadow.position.set(P.x, 0.6, P.y);

  // field collectibles — tiny 3D figurines, each with its own idle hop + facing.
  // Culled to a box around the view (camera looks north with fixed yaw, so this
  // is exact enough): everything behind the camera or far ahead is skipped, which
  // keeps the 1,500-object field cheap on mobile.
  const drawD = QUALITY[QK].draw;
  const cullBack = P.y + 300, cullFront = P.y - drawD * camZoom,
        cullSide = drawD * 0.77 * camZoom;
  for (let i = 0; i < SPl.length; i++) {
    const mesh = miniMeshes[i], start = spStart[i], qty = SPl[i].qty;
    const mk = miniS[i];
    let n = 0;
    for (let k = 0; k < qty; k++) {
      const s = G.spawns[start + k];
      if (!s || s.st !== 0) continue;
      if (s.y > cullBack || s.y < cullFront || Math.abs(s.x - P.x) > cullSide) continue;
      // physics height/spin when it's been shoved or tossed, idle bob when at rest
      const py = s.py || 0;
      const bob = py > 0.01 ? py : Math.abs(Math.sin(simT * 2.4 + s.id * 1.7)) * 2.0;
      _p.set(s.x, bob, s.y);
      _s.set(mk, mk, mk);
      const tumble = py > 0.5 ? (s.spin || 0) : 0;
      _e.set(tumble * 0.6, (s.id * 2.399) % 6.283 - 3.14 + (s.spin || 0), tumble * 0.35);
      _q.setFromEuler(_e);
      _m.compose(_p, _q, _s);
      mesh.setMatrixAt(n++, _m);
    }
    if (n || mesh.count) mesh.instanceMatrix.needsUpdate = true;
    mesh.count = n;
  }

  // life-size displays + shared blob shadows — real figurines that face where
  // they're going, and each species moves like itself
  let shN = 0;
  for (let i = 0; i < SPl.length; i++) {
    const mesh = bigMeshes[i], list = G.displays[i];
    let n = 0;
    const size = heights[i];
    const motion = motions[i];
    for (const d of list) {
      const grow = 0.3 + 0.7 * easeOutBack(d.born);            // overshoot pop on transform
      const ph = d.x;
      let lift = 0, roll = 0;
      if (motion === 'fly') { lift = 16 + Math.sin(simT * 1.7 + ph) * 7; roll = Math.sin(simT * 9 + ph) * 0.16; }
      else if (motion === 'swim') { lift = 10 + Math.sin(simT * 1.3 + ph) * 5; roll = Math.sin(simT * 2 + ph) * 0.08; }
      else if (motion === 'hop' && d.mode === 'walk') lift = Math.abs(Math.sin(simT * 9 + ph)) * 8;
      else if (d.mode === 'walk') lift = Math.abs(Math.sin(simT * 8 + ph)) * 3;
      // smooth-turn toward the wander target (view-only heading, stored on d)
      let tv = d.vang ?? ((d.x * 2.399) % 6.283 - 3.14);
      if (d.mode === 'walk') {
        const ta = Math.atan2(d.tx - d.x, d.ty - d.y);
        let diff = ta - tv;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        tv += diff * Math.min(1, dt * 6);
      }
      d.vang = tv;
      if (d.mode === 'sleep') roll = 0.42;                      // dozing lean
      let pitch = 0;
      if (d.mode === 'graze') pitch = 0.42 + Math.sin(simT * 2.4 + ph) * 0.10;  // head down
      else if (d.mode === 'look') tv += Math.sin(simT * 1.5 + ph) * 0.55;       // scanning
      const spinY = d.born < 1 ? (1 - d.born) * 2.2 : 0;        // newborn twirl
      _p.set(d.x, lift, d.y);
      _s.set(grow, grow, grow);
      _e.set(0, tv + spinY, 0);
      _q.setFromEuler(_e);
      if (roll || pitch) _q.multiply(_q2.setFromEuler(_e.set(pitch, 0, roll)));
      // swimmers push a ripple ring out behind them
      if (motion === 'swim' && d.mode === 'walk' && Math.random() < dt * 1.6) ripple(d.x, d.y, 5.5, 1.8, 22);
      _m.compose(_p, _q, _s);
      mesh.setMatrixAt(n++, _m);
      if (shN < 618) {
        _p.set(d.x, 0.5, d.y + 2);
        const sh = motion === 'fly' ? 0.22 : 0.42;              // fliers cast smaller shadows
        _s.set(size * sh, size * sh * 0.62, 1);
        _m.compose(_p, _shadowQuat, _s);
        shadowMesh.setMatrixAt(shN++, _m);
      }
    }
    if (mesh.count !== n || n) mesh.instanceMatrix.needsUpdate = true;
    mesh.count = n;
  }
  shadowMesh.count = shN;
  shadowMesh.instanceMatrix.needsUpdate = true;

  // carried minis trot behind the player, facing the way they're going
  for (let i = 0; i < 5; i++) {
    const m = carriedMeshes[i];
    if (i < G.carried.length && carriedPos[i]) {
      const sp = SPl[G.spawns[G.carried[i]].sp];
      if (m.userData.sp !== sp.idx) {
        m.geometry = animalGeometry(sp.key);
        m.scale.setScalar(miniS[sp.idx]);
        m.userData.sp = sp.idx;
      }
      const bob = Math.abs(Math.sin(simT * 6 + i * 2)) * 2.4;
      m.position.set(carriedPos[i].x, bob, carriedPos[i].y);
      m.rotation.y = io.moveAngle ?? 0;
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

  // carry waypoint — the pen the selected animal belongs in
  const wp = io.waypoint;
  wpRing.visible = wpBeam.visible = !!wp;
  if (wp) {
    const inside = Math.abs(P.x - wp.x) < wp.w / 2 + 10 && Math.abs(P.y - wp.y) < wp.h / 2 + 10;
    wpRing.position.set(wp.x, 3.2, wp.y);
    wpRing.scale.set(wp.w * 0.52, wp.h * 0.52, 1);
    wpRing.material.opacity = (inside ? 0.75 : 0.45) + 0.18 * Math.sin(simT * 4);
    wpBeam.position.set(wp.x, 120, wp.y);
    wpBeam.material.opacity = 0.10 + 0.05 * Math.sin(simT * 4);
    // ground chevron beside the player, pointing the way (hidden once you arrive)
    const dx = wp.x - P.x, dy = wp.y - P.y, d = Math.hypot(dx, dy);
    if (d > 120) {
      const a = Math.atan2(dx, dy);
      // floats ahead of the keeper at head height so it reads over the toy spill
      wpArrow.position.set(P.x + Math.sin(a) * 62, 56 + Math.sin(simT * 3) * 4, P.y + Math.cos(a) * 62);
      wpArrow.rotation.set(Math.PI / 2, a, 0, 'YXZ');
      wpArrow.visible = true;
    } else wpArrow.visible = false;
  } else wpArrow.visible = false;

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

  // pen flashes (per-instance colour on that habitat's slab mesh)
  if (flashes.length) {
    const touched = new Set();
    for (let i = flashes.length - 1; i >= 0; i--) {
      const f = flashes[i]; f.t += dt;
      const ref = penSlabs.order[f.idx];
      if (!ref) { flashes.splice(i, 1); continue; }
      touched.add(ref.im);
      if (f.t > 0.7) {
        ref.im.setColorAt(ref.i, penSlabs.bases[f.idx]);
        flashes.splice(i, 1); continue;
      }
      _c.copy(penSlabs.bases[f.idx]).lerp(_red, 0.75 * (1 - f.t / 0.7));
      ref.im.setColorAt(ref.i, _c);
    }
    for (const im of touched) if (im.instanceColor) im.instanceColor.needsUpdate = true;
  }

  // --- ambient life ---------------------------------------------------------
  if (birds) {
    for (let i = 0; i < birdState.length; i++) {
      const b = birdState[i];
      b.a += b.sp * dt;
      b.flap += dt * 7;
      const x = b.cx + Math.cos(b.a) * b.r, z = b.cz + Math.sin(b.a) * b.r;
      _p.set(x, b.y + Math.sin(b.a * 2.3) * 16, z);
      _e.set(0, -b.a + Math.PI / 2, Math.sin(b.flap) * 0.5);   // bank + wing flap
      _q.setFromEuler(_e);
      _s.set(1, 0.55 + Math.abs(Math.sin(b.flap)) * 0.9, 1);
      _m.compose(_p, _q, _s);
      birds.setMatrixAt(i, _m);
    }
    birds.instanceMatrix.needsUpdate = true;
  }
  if (flutter) {
    let fn = 0;
    for (const f of flutState) {
      f.turn += (Math.random() - 0.5) * dt * 6;
      f.a += f.turn * dt;
      f.p += dt * 13;
      f.x += Math.sin(f.a) * f.sp * dt;
      f.z += Math.cos(f.a) * f.sp * dt;
      if (f.x < 0 || f.x > CFG.WORLD.w) { f.a = -f.a; f.x = Math.max(4, Math.min(CFG.WORLD.w - 4, f.x)); }
      if (f.z < 0 || f.z > CFG.WORLD.h) { f.a = Math.PI - f.a; f.z = Math.max(4, Math.min(CFG.WORLD.h - 4, f.z)); }
      // only draw the ones near the camera; the rest keep wandering unseen
      if (Math.abs(f.x - P.x) > 900 || f.z > P.y + 300 || f.z < P.y - 1300) continue;
      _p.set(f.x, f.y + Math.sin(f.p * 0.5) * 7, f.z);
      _e.set(1.15, f.a, Math.sin(f.p) * 1.15);                 // wing beat
      _q.setFromEuler(_e);
      _s.set(1, 1, 1);
      _m.compose(_p, _q, _s);
      flutter.setMatrixAt(fn++, _m);
    }
    flutter.count = fn;
    flutter.instanceMatrix.needsUpdate = true;
  }
  if (dfly) {
    let dn = 0;
    for (const d of dflyState) {
      d.a += d.sp * dt;
      const x = d.cx + Math.cos(d.a) * d.r, z = d.cz + Math.sin(d.a) * d.r;
      if (Math.abs(x - P.x) > 700 || Math.abs(z - P.y) > 900) continue;
      _p.set(x, d.y + Math.sin(simT * 3 + d.p) * 3, z);
      _e.set(0, -d.a, 0);
      _q.setFromEuler(_e);
      _s.set(1, 1, 1);
      _m.compose(_p, _q, _s);
      dfly.setMatrixAt(dn++, _m);
    }
    dfly.count = dn;
    dfly.instanceMatrix.needsUpdate = true;
  }
  if (motes) {
    const arr = motes.geometry.attributes.position.array;
    for (let i = 0; i < moteSeed.length; i++) {
      const m2 = moteSeed[i];
      m2.p += dt * m2.s;
      // wrapped around the camera so the air is always full of dust
      let mx = m2.x + Math.sin(m2.p) * 26 + P.x, mz = m2.z + Math.cos(m2.p * 0.7) * 20 + P.y;
      arr[i * 3] = mx; arr[i * 3 + 1] = m2.y + Math.sin(m2.p * 1.3) * 8; arr[i * 3 + 2] = mz;
    }
    motes.geometry.attributes.position.needsUpdate = true;
  }
  if (rippleIM) {
    let rn = 0;
    for (let i = ripples.length - 1; i >= 0; i--) {
      const r = ripples[i]; r.t += dt;
      if (r.t > r.life) { ripples.splice(i, 1); continue; }
      const f = r.t / r.life;
      _p.set(r.x, r.y, r.z);
      _s.setScalar(4 + f * r.max);
      _m.compose(_p, _shadowQuat, _s);
      rippleIM.setMatrixAt(rn++, _m);
    }
    rippleIM.count = rn;
    if (rn) rippleIM.instanceMatrix.needsUpdate = true;
    rippleIM.material.opacity = 0.42;
  }

  // ambient world motion: wind, flowing water, drifting cloud shadows, beams
  grassTimeUniform.value = simT;
  if (waterMat) waterMat.opacity = 0.5 + Math.sin(simT * 1.5) * 0.08;
  // two normal layers drifting at different rates read as a moving surface
  for (const w of waterMats) {
    w.nrm.offset.set(simT * 0.026, simT * 0.017);
    w.map.offset.set(Math.sin(simT * 0.22) * 0.02, simT * 0.008);
  }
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
// how much the view-box cull is actually saving (drawn vs still-loose minis)
export function stats() {
  let drawn = 0, big = 0;
  for (const m of miniMeshes) drawn += m.count;
  for (const m of bigMeshes) big += m.count;
  return { minisDrawn: drawn, displaysDrawn: big, zoom: camZoom,
           birds: birds ? birds.count : 0,
           butterflies: flutter ? flutter.count : 0,
           dragonflies: dfly ? dfly.count : 0,
           ripples: ripples.length, motes: moteSeed.length,
           calls: renderer.info.render.calls, tris: renderer.info.render.triangles };
}

export function shot(w = 1600, h = 900) {
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  renderer.render(scene, camera);
  const url = renderer.domElement.toDataURL('image/png');
  resize();
  return url;
}

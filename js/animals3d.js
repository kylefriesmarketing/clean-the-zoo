// ============================================================================
// CLEAN THE ZOO! — animals3d.js
// Procedural low-poly toy animals for all 120 species. Each species is built
// from primitives by a body-plan builder + a small parameter spec, then baked
// into ONE vertex-colored BufferGeometry (feet at y=0, facing +Z, height =
// spec.h world units). One geometry serves both scales: life-size displays and
// the tiny field collectibles (no base discs — toys stand on their own feet).
// ============================================================================

import * as THREE from '../lib/three.module.js';

// ---------------------------------------------------------------------------
// part collector: add(geo, colorHex, x, y, z, rx, ry, rz, sx, sy, sz)
function collector() {
  const parts = [];
  const add = (geo, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
    parts.push({ geo, color, m: new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
      new THREE.Vector3(sx, sy, sz)) });
  };
  return { parts, add };
}
// LOD: the field collectibles are ~11 world units tall (a few screen pixels), so
// they get a low-segment build — same silhouette, ~4× fewer triangles. Life-size
// displays, carried animals and the UI icons use the detailed build.
let LO = false;
const S  = (r) => new THREE.SphereGeometry(r, LO ? 5 : 10, LO ? 4 : 8);
const B  = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const CY = (r1, r2, h) => new THREE.CylinderGeometry(r1, r2, h, LO ? 5 : 8);
const CO = (r, h) => new THREE.ConeGeometry(r, h, LO ? 5 : 8);
const CA = (r, l) => new THREE.CapsuleGeometry(r, l, LO ? 2 : 4, LO ? 5 : 8);
const TO = (r, t, arc) => new THREE.TorusGeometry(r, t, LO ? 5 : 8, LO ? 7 : 12, arc);

function bake(parts, h, norm) {
  // merge every part into one non-indexed vertex-colored geometry
  let total = 0;
  const baked = parts.map(p => {
    const g = p.geo.toNonIndexed();
    g.applyMatrix4(p.m);
    total += g.attributes.position.count;
    return { g, color: new THREE.Color(p.color) };
  });
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), col = new Float32Array(total * 3);
  let o = 0;
  for (const b of baked) {
    const n = b.g.attributes.position.count;
    pos.set(b.g.attributes.position.array, o * 3);
    nor.set(b.g.attributes.normal.array, o * 3);
    for (let i = 0; i < n; i++) {
      col[(o + i) * 3] = b.color.r; col[(o + i) * 3 + 1] = b.color.g; col[(o + i) * 3 + 2] = b.color.b;
    }
    o += n;
    b.g.dispose();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  // normalize: feet to y=0; scale so height == spec.h — or, for flat/wide
  // plans (butterflies, rays, coiled snakes), so the LARGEST dimension == h
  geo.computeBoundingBox();
  const bb = geo.boundingBox;
  const dy = bb.max.y - bb.min.y;
  const size = norm === 'm'
    ? Math.max(dy, bb.max.x - bb.min.x, bb.max.z - bb.min.z)
    : dy;
  geo.translate(0, -bb.min.y, 0);
  const k = h / size;
  geo.scale(k, k, k);
  return geo;
}

// ---------------------------------------------------------------------------
// BODY PLANS (authored ~unit scale; bake() renormalizes, so proportions rule)
function quad(a, C, o = {}) {
  // ANATOMY: real quadrupeds carry a head about 0.8× the old chibi size on a
  // barrel that swells at the ribs and tucks at the loin, over two-segment
  // tapered legs with shoulder/haunch masses. Not a capsule on four pegs.
  const lh = o.lh ?? 0.30, br = o.br ?? 0.21, bl = o.bl ?? 0.48;
  const hr = (o.hr ?? 0.26) * 0.82;
  const by = lh + br * 0.92;
  const hy = by + br * 0.34 + (o.neck ?? 0.04) + hr * 0.30;
  const hz = bl * 0.56 + hr * 0.52;
  const wide = o.wide ?? 1;
  a.add(CA(br, bl * 0.86), C[0], 0, by, 0, Math.PI / 2, 0, 0, 1, wide, 1);
  a.add(S(br * 1.05), C[0], 0, by + br * 0.04, bl * 0.30, 0, 0, 0, wide, 1.0, 0.92);   // ribcage
  a.add(S(br * 0.88), C[0], 0, by - br * 0.02, -bl * 0.34, 0, 0, 0, wide * 0.95, 0.92, 1); // loin
  if (o.belly) a.add(S(br * 0.86), C[1], 0, by - br * 0.30, 0, 0, 0, 0, 1.12, 0.82, bl / br * 0.8);
  const lr = br * (o.lr ?? 0.30);
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    const px = sx * br * 0.60 * wide, pz = sz * bl * 0.44;
    a.add(S(br * (sz > 0 ? 0.44 : 0.50)), C[0], px * 0.92, by - br * 0.18, pz, 0, 0, 0, 0.78, 1, 1);
    a.add(CY(lr * 1.14, lr * 0.84, lh * 0.56), C[0], px, lh * 0.72, pz, 0, 0, sx * 0.05);
    a.add(CY(lr * 0.80, lr * 0.64, lh * 0.56), C[0], px + sx * lr * 0.16, lh * 0.27, pz, 0, 0, sx * 0.10);
    a.add(CY(lr * 0.84, lr * 0.92, lh * 0.14), o.footC ?? C[0], px + sx * lr * 0.28, lh * 0.07, pz);
  }
  if (o.neck > 0.12) a.add(CY(hr * 0.55, hr * 0.78, o.neck + br), C[0], 0, (by + hy) / 2, hz * 0.72, 0.5, 0, 0);
  else a.add(CY(hr * 0.62, hr * 0.80, br * 0.7), C[0], 0, by + br * 0.30, hz * 0.62, 0.62, 0, 0);  // withers
  const hc = o.headC ?? C[0];
  // skull: narrower than tall, tapering forward — not a ball
  a.add(S(hr), hc, 0, hy, hz, 0, 0, 0, 0.86, 0.94, 1.06);
  a.add(S(hr * 0.72), hc, 0, hy + hr * 0.16, hz - hr * 0.30, 0, 0, 0, 0.92, 0.86, 0.9); // cranium
  if (o.snout !== 0) {
    const sn = o.snout ?? 0.5;
    // tapered muzzle: bridge + nose pad
    a.add(CY(hr * 0.30, hr * 0.50, hr * (0.55 + sn * 0.75)), o.snoutC ?? C[1],
          0, hy - hr * 0.20, hz + hr * (0.45 + sn * 0.30), 1.42, 0, 0);
    a.add(S(hr * 0.26), o.noseC ?? 0x2a2224,
          0, hy - hr * 0.24, hz + hr * (0.72 + sn * 0.78), 0, 0, 0, 1, 0.82, 0.7);
  }
  // eyes: set on the sides of the skull, with a bright catchlight sphere
  for (const s of [-1, 1]) {
    a.add(S(hr * 0.155), 0x1a1416, s * hr * 0.60, hy + hr * 0.20, hz + hr * 0.52);
    a.add(S(hr * 0.055), 0xf4f4f0, s * hr * 0.66, hy + hr * 0.27, hz + hr * 0.60);
  }
  // ears
  const ear = o.ear ?? 'point', es = o.es ?? 1;
  if (ear === 'point') for (const s of [-1, 1])
    a.add(CO(hr * 0.32 * es, hr * 0.75 * es), o.earC ?? hc, s * hr * 0.55, hy + hr * 0.82, hz - hr * 0.15, -0.25, 0, s * 0.28);
  if (ear === 'round') for (const s of [-1, 1])
    a.add(S(hr * 0.34 * es), o.earC ?? hc, s * hr * 0.62, hy + hr * 0.80, hz - hr * 0.12);
  if (ear === 'long') for (const s of [-1, 1])
    a.add(CA(hr * 0.20 * es, hr * 0.9 * es), o.earC ?? hc, s * hr * 0.40, hy + hr * 1.15, hz - hr * 0.2, -0.2, 0, s * 0.15);
  if (ear === 'flap') for (const s of [-1, 1])
    a.add(S(hr * 0.55 * es), o.earC ?? hc, s * hr * 0.95, hy + hr * 0.35, hz - hr * 0.25, 0, s * -0.4, 0, 0.18, 1, 0.8);
  // tail
  const tail = o.tail ?? 'thin';
  if (tail === 'thin') a.add(CY(br * 0.10, br * 0.05, br * 1.1), C[0], 0, by + br * 0.35, -bl * 0.62, 1.0, 0, 0);
  if (tail === 'bush') a.add(CA(br * 0.30, br * 0.65), o.tailC ?? C[0], 0, by + br * 0.35, -bl * 0.68, 1.2, 0, 0);
  if (tail === 'puff') a.add(S(br * 0.30), o.tailC ?? C[1], 0, by + br * 0.30, -bl * 0.60);
  if (tail === 'up') a.add(S(br * 0.42), o.tailC ?? C[0], 0, by + br * 0.95, -bl * 0.62, 0, 0, 0, 0.55, 1.25, 0.42);
  if (tail === 'flat') a.add(B(br * 0.9, br * 0.14, br * 1.1), o.tailC ?? C[2] ?? C[0], 0, by - br * 0.3, -bl * 0.75, -0.25, 0, 0);
  // horns / antlers
  const horns = o.horns;
  if (horns === 'short') for (const s of [-1, 1])
    a.add(CO(hr * 0.16, hr * 0.5), o.hornC ?? 0xd8cfc0, s * hr * 0.38, hy + hr * 0.95, hz - hr * 0.05, -0.2, 0, s * 0.3);
  if (horns === 'long') for (const s of [-1, 1])
    a.add(CY(hr * 0.10, hr * 0.16, hr * 1.2), o.hornC ?? 0xd8cfc0, s * hr * 0.75, hy + hr * 0.75, hz, 0, 0, s * 1.15);
  if (horns === 'curl') for (const s of [-1, 1])
    a.add(TO(hr * 0.45, hr * 0.13, Math.PI * 1.2), o.hornC ?? 0xcfc4b0, s * hr * 0.72, hy + hr * 0.55, hz - hr * 0.1, 0, s * 0.5, s * -1.3);
  if (horns === 'antler') for (const s of [-1, 1]) {
    a.add(CY(hr * 0.08, hr * 0.11, hr * 0.95), o.hornC ?? 0xb59a72, s * hr * 0.45, hy + hr * 1.15, hz - hr * 0.1, 0, 0, s * 0.55);
    a.add(CY(hr * 0.06, hr * 0.09, hr * 0.6), o.hornC ?? 0xb59a72, s * hr * 0.75, hy + hr * 1.35, hz - hr * 0.1, 0, 0, s * 1.25);
  }
  if (horns === 'nose') a.add(CO(hr * 0.28, hr * 0.75), o.hornC ?? 0xd8cfc0, 0, hy + hr * 0.05, hz + hr * 0.95, 1.15, 0, 0);
  if (o.mane) {                       // ruff of fur behind the jaw, not a hoop
    a.add(TO(hr * 0.94, hr * 0.26), o.maneC ?? C[2], 0, hy, hz - hr * 0.34, 0.16, 0, 0);
    a.add(S(hr * 0.78), o.maneC ?? C[2], 0, hy - hr * 0.10, hz - hr * 0.62, 0, 0, 0, 1.1, 1.05, 0.7);
  }
  if (o.trunk) {
    a.add(CY(hr * 0.22, hr * 0.30, hr * 1.5), C[0], 0, hy - hr * 0.85, hz + hr * 0.65, 0.45, 0, 0);
    a.add(CY(hr * 0.18, hr * 0.22, hr * 0.7), C[0], 0, hy - hr * 1.55, hz + hr * 0.9, -0.3, 0, 0);
  }
  if (o.tusks) for (const s of [-1, 1])
    a.add(CO(hr * 0.10, hr * 0.55), 0xf0ead8, s * hr * 0.34, hy - hr * 0.55, hz + hr * 0.65, 2.6, 0, 0);
  // stripes: flattened patches laid ON the flanks and spine. (Torus hoops were
  // tried and float off the tapered barrel — don't go back to them.)
  if (o.rings) {
    const nb = o.rings * 2 + 1;
    for (let i = 0; i < nb; i++) {
      const t = (i - (nb - 1) / 2) * (bl * 0.26);
      const rz = 1 - Math.min(0.55, Math.abs(t) / (bl * 1.15));   // taper toward the ends
      for (const s of [-1, 1])
        a.add(S(br * 0.42 * rz), o.ringC ?? 0x2a2a2e, s * br * 0.90 * wide, by + br * 0.02, t,
              0, 0, 0, 0.22, 1.5, 0.34);
      a.add(S(br * 0.40 * rz), o.ringC ?? 0x2a2a2e, 0, by + br * 0.92, t, 0, 0, 0, 1.3, 0.22, 0.34);
    }
  }
  if (o.patches) for (const [px, py2, pz, pr] of [[0.5, 0.7, 0.15, 0.5], [-0.55, 0.55, -0.25, 0.42], [0.2, 0.8, -0.45, 0.38]])
    a.add(S(br * pr), o.patchC ?? 0x2e2e32, px * br, by + py2 * br, pz * bl, 0, 0, 0, 1, 0.55, 1);
  if (o.spots) for (const [px, py2, pz] of [[0.6, 0.6, 0.2], [-0.6, 0.5, 0], [0.4, 0.75, -0.3], [-0.45, 0.7, 0.35], [0.1, 0.85, -0.1]])
    a.add(S(br * 0.13), o.spotC ?? 0x4a3a28, px * br, by + py2 * br, pz * bl);
  if (o.crest) for (let i = 0; i < 4; i++)
    a.add(CO(br * 0.10, br * 0.30), o.crestC ?? C[2], 0, by + br * (0.95 - i * 0.02), bl * (0.3 - i * 0.22), -0.3, 0, 0);
  if (o.wool) for (const [wx, wy2, wz] of [[0.55, 0.65, 0.2], [-0.55, 0.6, -0.15], [0.15, 0.9, -0.35],
      [-0.2, 0.9, 0.3], [0.45, 0.7, -0.4], [-0.5, 0.75, 0.42]])
    a.add(S(br * 0.42), C[0], wx * br, by + wy2 * br, wz * bl);
  if (o.stripe) a.add(CA(br * 0.26, bl * 0.85), o.stripeC ?? C[1], 0, by + br * 0.80, -bl * 0.05, Math.PI / 2, 0, 0, 1, 0.4, 1);
  if (o.mask) a.add(B(hr * 1.5, hr * 0.36, hr * 0.34), o.maskC ?? 0x2a2a2e, 0, hy + hr * 0.20, hz + hr * 0.62);
  if (o.fringe) a.add(S(hr * 0.52), o.fringeC ?? C[1], 0, hy + hr * 0.60, hz + hr * 0.30, 0, 0, 0, 1.25, 0.5, 0.85);
  return 1;
}

function bird(a, C, o = {}) {
  const br = o.br ?? 0.26, lh = o.lh ?? 0.18, neck = o.neck ?? 0;
  const by = lh + br * 0.9;
  // teardrop body: deep breast, tapering to the tail
  a.add(S(br), C[0], 0, by, 0, 0.25, 0, 0, 0.82, 1, 1.12);
  a.add(S(br * 0.82), C[0], 0, by + br * 0.06, br * 0.42, 0, 0, 0, 0.86, 0.95, 0.8);   // breast
  if (o.belly) a.add(S(br * 0.78), C[1], 0, by - br * 0.12, br * 0.30, 0, 0, 0, 0.8, 0.88, 0.78);
  for (const s of [-1, 1]) {
    // folded wing with a visible primary-feather edge
    a.add(S(br * 0.56), o.wingC ?? C[2] ?? C[0], s * br * 0.70, by + br * 0.10, -br * 0.06, 0, 0, 0, 0.30, 0.72, 1.02);
    a.add(CO(br * 0.20, br * 0.72), o.wingC ?? C[2] ?? C[0], s * br * 0.60, by - br * 0.05, -br * 0.62, -1.35, 0, s * 0.16);
    // two-segment leg: feathered thigh, scaly shank, splayed foot
    a.add(CY(br * 0.13, br * 0.10, lh * 0.5 + br * 0.1), C[0], s * br * 0.30, lh * 0.76, br * 0.06);
    a.add(CY(br * 0.065, br * 0.055, lh * 0.62), o.legC ?? 0xd9a03a, s * br * 0.30, lh * 0.34, br * 0.08);
    for (let t = -1; t <= 1; t++)
      a.add(CY(br * 0.03, br * 0.02, br * 0.30), o.legC ?? 0xd9a03a,
            s * br * 0.30 + t * br * 0.07, lh * 0.03, br * 0.20, 1.45, t * 0.4, 0);
  }
  const hr = br * (o.hr ?? 0.62) * 0.9;
  const hy = by + br * 0.6 + neck + hr * 0.4, hz = br * 0.55 + (neck ? br * 0.2 : 0);
  if (neck) a.add(CY(hr * 0.42, hr * 0.6, neck + br * 0.7), o.neckC ?? C[0], 0, (by + hy) / 2, hz * 0.7, 0.35, 0, 0);
  a.add(S(hr), o.headC ?? C[0], 0, hy, hz);
  a.add(CO(hr * 0.30, hr * (o.beak ?? 0.7)), o.beakC ?? 0xe8a03a, 0, hy - hr * 0.05, hz + hr * (0.9 + (o.beak ?? 0.7) * 0.4), 1.35, 0, 0);
  if (o.beakTip) a.add(CO(hr * 0.17, hr * 0.32), o.beakTip, 0, hy - hr * 0.09, hz + hr * (0.9 + (o.beak ?? 0.7) * 0.82), 1.35, 0, 0);
  for (const s of [-1, 1]) {
    a.add(S(hr * 0.16), 0x1a1416, s * hr * 0.55, hy + hr * 0.22, hz + hr * 0.50);
    a.add(S(hr * 0.055), 0xf4f4f0, s * hr * 0.60, hy + hr * 0.29, hz + hr * 0.58);
  }
  if (o.fan) for (let i = -2; i <= 2; i++)   // tail fan
    a.add(B(br * 0.22, br * 0.05, br * 0.9), o.fanC ?? C[2] ?? C[0], i * br * 0.2, by + br * 0.35, -br * (0.85 + Math.abs(i) * 0.02), -0.75, i * 0.25, 0);
  else a.add(B(br * 0.4, br * 0.08, br * 0.6), C[0], 0, by + br * 0.15, -br * 0.85, -0.5, 0, 0);
  if (o.comb) {
    a.add(S(hr * 0.26), 0xe03a3a, 0, hy + hr * 0.9, hz - hr * 0.1, 0, 0, 0, 0.5, 1, 1);
    a.add(S(hr * 0.2), 0xe03a3a, 0, hy - hr * 0.6, hz + hr * 0.55, 0, 0, 0, 0.5, 1, 0.8);
  }
  if (o.crest) for (const s of [-1, 1])
    a.add(CO(hr * 0.14, hr * 0.7), o.crestC ?? 0xf0d54a, s * hr * 0.42, hy + hr * 0.85, hz - hr * 0.1, -0.4, 0, s * 0.7);
  return 1;
}

function penguin(a, C, o = {}) {
  const br = o.br ?? 0.3;
  a.add(CA(br, br * 1.3), C[0], 0, br * 1.9, 0);
  a.add(S(br * 0.85), C[1], 0, br * 1.75, br * 0.42, 0, 0, 0, 0.75, 1.05, 0.55);  // belly
  a.add(S(br * 0.62), C[0], 0, br * 3.1, br * 0.08);
  a.add(CO(br * 0.16, br * 0.42), 0xe8a03a, 0, br * 3.0, br * 0.62, 1.4, 0, 0);
  for (const s of [-1, 1]) {
    a.add(S(br * 0.4), C[0], s * br * 0.95, br * 1.9, 0, 0, 0, s * -0.35, 0.22, 1.0, 0.6); // flippers
    a.add(B(br * 0.35, br * 0.1, br * 0.55), 0xe8a03a, s * br * 0.4, br * 0.05, br * 0.15);
    a.add(S(br * 0.09), 0x201a18, s * br * 0.26, br * 3.2, br * 0.55);
  }
  if (o.cheek) for (const s of [-1, 1]) a.add(S(br * 0.2), o.cheek, s * br * 0.45, br * 3.0, br * 0.3);
  if (o.crest) for (const s of [-1, 1])
    a.add(CO(br * 0.09, br * 0.5), 0xf0d54a, s * br * 0.35, br * 3.55, br * 0.15, -0.3, 0, s * 0.85);
  return 1;
}

function owl(a, C, o = {}) {
  const br = 0.3;
  a.add(CA(br, br * 0.9), C[0], 0, br * 1.6, 0);
  a.add(S(br * 0.72), C[1], 0, br * 1.5, br * 0.35, 0, 0, 0, 0.8, 1, 0.5);
  a.add(S(br * 0.68), C[0], 0, br * 2.75, br * 0.05);
  a.add(CY(br * 0.55, br * 0.55, br * 0.1), C[1], 0, br * 2.75, br * 0.42, 1.35, 0, 0); // face disc
  a.add(CO(br * 0.12, br * 0.25), 0xd9a03a, 0, br * 2.65, br * 0.58, 1.5, 0, 0);
  for (const s of [-1, 1]) {
    a.add(S(br * 0.14), 0x201a18, s * br * 0.26, br * 2.85, br * 0.5);
    a.add(S(br * 0.19), 0xf0d54a, s * br * 0.26, br * 2.85, br * 0.46);
    a.add(S(br * 0.12), 0x201a18, s * br * 0.26, br * 2.85, br * 0.52);
    if (o.tufts) a.add(CO(br * 0.12, br * 0.4), C[0], s * br * 0.45, br * 3.3, 0, -0.2, 0, s * 0.5);
    a.add(S(br * 0.35), C[0], s * br * 0.62, br * 1.7, 0, 0, 0, s * -0.3, 0.25, 0.85, 0.55);
  }
  return 1;
}

function fish(a, C, o = {}) {
  const br = o.br ?? 0.30, y = o.y ?? 0.42;
  // fusiform body: widest a third back, tapering to a narrow caudal peduncle
  a.add(S(br), C[0], 0, y, 0, 0, 0, 0, 0.45 * (o.fat ?? 1), 0.9 * (o.tall ?? 1), 1.25 * (o.len ?? 1));
  a.add(S(br * 0.86), C[0], 0, y + br * 0.04, br * 0.42 * (o.len ?? 1), 0, 0, 0,
        0.44 * (o.fat ?? 1), 0.86 * (o.tall ?? 1), 0.72 * (o.len ?? 1));
  a.add(CY(br * 0.30, br * 0.16, br * 0.55 * (o.len ?? 1)), C[0], 0, y, -br * 1.02 * (o.len ?? 1), 1.57, 0, 0,
        0.5 * (o.fat ?? 1), 1, 1);
  // gill plate
  a.add(S(br * 0.62), o.finC ?? C[1] ?? C[0], 0, y, br * 0.62 * (o.len ?? 1), 0, 0, 0,
        0.47 * (o.fat ?? 1), 0.72 * (o.tall ?? 1), 0.10);
  // caudal fin
  a.add(CO(br * 0.5, br * 0.7), o.finC ?? C[2] ?? C[0], 0, y, -br * (1.35 * (o.len ?? 1)), 1.05, 0, 0, 0.18, 1.2, 1);
  // dorsal
  a.add(CO(br * 0.35, br * 0.5), o.finC ?? C[2] ?? C[0], 0, y + br * (0.85 * (o.tall ?? 1)), -br * 0.15, -0.5, 0, 0, 0.16, 1, 1);
  for (const s of [-1, 1]) {
    a.add(CO(br * 0.22, br * 0.4), o.finC ?? C[2] ?? C[0], s * br * 0.42, y - br * 0.1, br * 0.35, 0.4, 0, s * 1.5, 0.2, 1, 1);
    a.add(S(br * 0.11), 0x201a18, s * br * 0.30, y + br * 0.22, br * 0.95);
  }
  if (o.rings) for (let i = 0; i < o.rings; i++)
    a.add(TO(br * 0.72, br * 0.10), o.ringC ?? 0xffffff, 0, y, br * (0.45 - i * 0.62), 0, 0, 0, 0.5, 0.95, 1);
  if (o.spikes) for (let i = 0; i < 8; i++) {
    const an = i / 8 * Math.PI * 2;
    a.add(CO(br * 0.09, br * 0.3), C[1], Math.cos(an) * br * 0.42, y + Math.sin(an) * br * 0.85, 0, Math.PI / 2 + 0, 0, -an);
  }
  return 1;
}

function ray(a, C) {
  a.add(S(0.42), C[0], 0, 0.22, 0, 0, 0, 0, 1.7, 0.28, 1.2);
  a.add(CY(0.03, 0.015, 0.7), C[0], 0, 0.22, -0.75, 1.35, 0, 0);
  a.add(S(0.05), 0x201a18, -0.14, 0.34, 0.32);
  a.add(S(0.05), 0x201a18, 0.14, 0.34, 0.32);
  return 1;
}

function snake(a, C, o = {}) {
  const t = o.t ?? 0.10;
  a.add(TO(0.32, t), C[0], 0, t, 0, Math.PI / 2, 0, 0);
  a.add(TO(0.20, t * 0.95), C[0], 0.04, t * 2.6, 0, Math.PI / 2, 0, 0);
  a.add(CY(t * 0.85, t, 0.28), C[0], 0.06, t * 3.4, 0.14, 0.5, 0, 0);
  if (o.hood) a.add(S(t * 2.2), C[0], 0.06, t * 4.1, 0.22, 0, 0, 0, 1.15, 1, 0.42);
  a.add(S(t * 1.35), C[0], 0.06, t * 4.4, 0.30, 0, 0, 0, 1, 0.85, 1.15);
  a.add(S(t * 0.28), 0x201a18, -t * 0.55 + 0.06, t * 4.6, 0.30 + t * 1.0);
  a.add(S(t * 0.28), 0x201a18, t * 0.55 + 0.06, t * 4.6, 0.30 + t * 1.0);
  if (o.bands) for (const [r, yy] of [[0.32, t], [0.20, t * 2.6]])
    for (let i = 0; i < 4; i++) {
      const an = i / 4 * Math.PI * 2 + 0.4;
      a.add(B(t * 1.6, t * 1.6, t * 0.7), o.bandC ?? C[2], Math.cos(an) * r + (r < 0.3 ? 0.04 : 0), yy, Math.sin(an) * r, 0, -an, 0);
    }
  return 1;
}

function lizard(a, C, o = {}) {
  const br = o.br ?? 0.20, y = o.y ?? 0.16, bl = o.bl ?? 0.5;
  a.add(S(br), C[0], 0, y, 0, 0, 0, 0, 0.9, 0.62, bl / br);
  a.add(CO(br * 0.42, bl * (o.tailL ?? 1.4)), C[0], 0, y - br * 0.05, -bl * (0.72 + (o.tailL ?? 1.4) * 0.42), -1.62, 0, 0, 1, 0.55, 1);
  const hr = br * (o.hr ?? 0.72);
  const hz = bl * 0.85;
  a.add(S(hr), C[0], 0, y + br * 0.12, hz, 0, 0, 0, 1.05, 0.75, o.longSnout ? 1.7 : 1);
  for (const s of [-1, 1]) {
    a.add(S(hr * 0.22), o.eyeC ?? 0x201a18, s * hr * 0.55, y + br * 0.45, hz + hr * 0.25);
    a.add(CY(br * 0.16, br * 0.13, y + br * 0.15), C[0], s * br * 0.85, (y + br * 0.15) / 2, bl * 0.45, 0, 0, s * 0.35);
    a.add(CY(br * 0.16, br * 0.13, y + br * 0.15), C[0], s * br * 0.85, (y + br * 0.15) / 2, -bl * 0.35, 0, 0, s * 0.35);
  }
  if (o.crest) for (let i = 0; i < 5; i++)
    a.add(CO(br * 0.12, br * 0.4), o.crestC ?? C[2], 0, y + br * 0.58, bl * (0.55 - i * 0.32), -0.2, 0, 0);
  if (o.gills) for (const s of [-1, 1]) for (let i = 0; i < 3; i++)
    a.add(CO(br * 0.10, br * 0.5), o.gillC ?? 0xe86a9a, s * hr * (0.7 + i * 0.12), y + br * (0.5 - i * 0.18), hz - hr * (0.2 + i * 0.3), 0.3, 0, s * (1.15 + i * 0.28));
  if (o.spots) for (const [px, pz] of [[0.4, 0.2], [-0.45, -0.05], [0.2, -0.35], [-0.3, 0.4]])
    a.add(S(br * 0.12), o.spotC ?? 0x4a3a28, px * br, y + br * 0.52, pz * bl);
  return 1;
}

function frog(a, C, o = {}) {
  const br = 0.30;
  a.add(S(br), C[0], 0, br * 0.85, 0, 0, 0, 0, 1.05, 0.78, 1.15);
  if (o.belly) a.add(S(br * 0.85), C[1], 0, br * 0.72, br * 0.2, 0, 0, 0, 0.9, 0.6, 0.9);
  for (const s of [-1, 1]) {
    a.add(S(br * 0.30), C[0], s * br * 0.55, br * 1.45, br * 0.42);                  // eye bulges
    a.add(S(br * 0.16), o.eyeC ?? 0x201a18, s * br * 0.55, br * 1.5, br * 0.62);
    a.add(S(br * 0.42), C[0], s * br * 0.82, br * 0.5, -br * 0.35, 0, 0, 0, 0.7, 0.8, 1.1); // thighs
    a.add(CY(br * 0.09, br * 0.08, br * 0.55), C[0], s * br * 0.5, br * 0.3, br * 0.72, 1.1, 0, 0); // arms
  }
  return 1;
}

function butterflyPlan(a, C) {
  a.add(CA(0.055, 0.34), 0x2a2530, 0, 0.34, 0, Math.PI / 2, 0, 0);
  a.add(S(0.075), 0x2a2530, 0, 0.36, 0.24);
  for (const s of [-1, 1]) {
    a.add(S(0.30), C[0], s * 0.30, 0.40, 0.10, 0.25, s * 0.5, s * 0.35, 1, 0.07, 0.8);   // forewings
    a.add(S(0.21), C[2] ?? C[0], s * 0.22, 0.36, -0.20, 0.2, s * 0.35, s * 0.3, 1, 0.06, 0.75); // hindwings
    a.add(CY(0.012, 0.012, 0.2), 0x2a2530, s * 0.05, 0.46, 0.32, 0.9, 0, s * 0.4);        // antennae
    a.add(S(0.06), 0xffffff, s * 0.38, 0.445, 0.16, 0, 0, 0, 1, 0.35, 1);                 // wing dots
    a.add(S(0.04), 0xffffff, s * 0.26, 0.42, -0.14, 0, 0, 0, 1, 0.35, 1);
  }
  return 1;
}

function primate(a, C, o = {}) {
  const br = o.br ?? 0.26, lh = o.lh ?? 0.16;
  const by = lh + br * (o.slim ? 1.0 : 0.9);
  a.add(CA(br * (o.slim ? 0.72 : 1), br * 0.9), C[0], 0, by, 0);
  const hr = br * (o.hr ?? 0.72);
  const hy = by + br * 1.05 + hr * 0.4;
  a.add(S(hr), C[0], 0, hy, br * 0.08);
  a.add(S(hr * 0.62), o.faceC ?? C[1], 0, hy - hr * 0.08, br * 0.08 + hr * 0.55, 0, 0, 0, 0.95, 0.85, 0.5);
  a.add(S(hr * 0.12), 0x201a18, -hr * 0.28, hy + hr * 0.12, br * 0.08 + hr * 0.82);
  a.add(S(hr * 0.12), 0x201a18, hr * 0.28, hy + hr * 0.12, br * 0.08 + hr * 0.82);
  const ear = o.ear ?? 'round', es = o.es ?? 0.8;
  if (ear !== 'none') for (const s of [-1, 1])
    a.add(S(hr * 0.34 * es), o.earC ?? C[0], s * hr * 0.85, hy + hr * 0.25, 0);
  const armL = br * (o.arms ?? 1.35);
  for (const s of [-1, 1]) {
    a.add(CY(br * 0.16, br * 0.14, armL), C[0], s * br * (o.slim ? 0.55 : 0.95), by + br * 0.45 - armL / 2 + armL / 2 - armL / 2, br * 0.15, 0.25, 0, s * 0.30);
    a.add(CY(br * 0.18, br * 0.16, lh + br * 0.4), C[0], s * br * 0.4, (lh + br * 0.4) / 2, 0);
  }
  if (o.tailRings) {
    for (let i = 0; i < 5; i++)
      a.add(S(0.075), i % 2 ? 0xe8e8f0 : 0x2a2a30, br * 0.05, by + br * 0.9 + i * 0.13, -br * (1.1 + i * 0.18));
  } else if (o.tail) a.add(CY(br * 0.09, br * 0.05, br * 1.3), C[0], 0, by, -br * 1.3, 1.25, 0, 0);
  if (o.nose) a.add(S(hr * 0.30), 0x2a2530, 0, hy - hr * 0.12, br * 0.08 + hr * 0.9, 0, 0, 0, 1, 1.15, 0.6);
  return 1;
}

function turtle(a, C, o = {}) {
  const br = 0.34;
  a.add(S(br), C[0], 0, br * 0.72, 0, 0, 0, 0, 1.05, 0.58, 1.15);                 // shell
  a.add(S(br * 0.96), o.shellC2 ?? C[2], 0, br * 0.62, 0, 0, 0, 0, 1.1, 0.42, 1.2);
  a.add(S(br * 0.42), o.skin ?? C[1], 0, br * 0.62, br * 1.28);                   // head
  a.add(S(br * 0.08), 0x201a18, -br * 0.15, br * 0.75, br * 1.6);
  a.add(S(br * 0.08), 0x201a18, br * 0.15, br * 0.75, br * 1.6);
  const skin = o.skin ?? C[1];
  if (o.flippers) for (const [sx, sz, rz] of [[1, 0.75, -0.6], [-1, 0.75, 0.6], [1, -0.7, -2.4], [-1, -0.7, 2.4]])
    a.add(S(br * 0.4), skin, sx * br * 0.95, br * 0.35, sz * br * 0.7, 0, 0, rz, 1.2, 0.25, 0.55);
  else for (const [sx, sz] of [[1, 0.7], [-1, 0.7], [1, -0.7], [-1, -0.7]])
    a.add(CY(br * 0.16, br * 0.2, br * 0.5), skin, sx * br * 0.8, br * 0.25, sz * br * 0.65);
  return 1;
}

function seal(a, C, o = {}) {
  a.add(S(0.34), C[0], 0, 0.34, 0.22, 0, 0, 0, 1, 0.92, 1.2);                     // chest+head mass
  a.add(CO(0.30, 0.85), C[0], 0, 0.30, -0.42, -1.75, 0, 0, 1, 0.85, 1);           // tapering body
  for (const s of [-1, 1]) {
    a.add(S(0.14), C[0], s * 0.14, 0.16, -0.85, 0, s * 0.5, 0, 1.4, 0.2, 0.7);    // tail flippers
    a.add(S(0.13), C[0], s * 0.34, 0.16, 0.25, 0, 0, s * -0.9, 1.3, 0.2, 0.6);    // side flippers
    a.add(S(0.05), 0x201a18, s * 0.13, 0.62, 0.62);
  }
  if (o.bill) a.add(B(0.26, 0.06, 0.3), 0xd9a03a, 0, 0.42, 0.72);
  else a.add(S(0.13), o.snoutC ?? C[1], 0, 0.44, 0.66, 0, 0, 0, 1, 0.8, 0.8);
  if (o.tusks) for (const s of [-1, 1]) a.add(CO(0.035, 0.22), 0xf0ead8, s * 0.07, 0.28, 0.68, Math.PI, 0, 0);
  return 1;
}

function crab(a, C, o = {}) {
  a.add(S(0.28), C[0], 0, 0.26, 0, 0, 0, 0, 1.35, 0.62, 1);
  for (const s of [-1, 1]) {
    a.add(CY(0.05, 0.045, 0.3), C[0], s * 0.42, 0.3, 0.26, 0.4, 0, s * 0.9);      // claw arms
    a.add(S(0.12), C[0], s * 0.55, 0.36, 0.42, 0, 0, 0, 1, 0.8, 1.2);             // claws
    a.add(CO(0.05, 0.14), C[0], s * 0.55, 0.36, 0.58, 1.4, 0, s * 0.4);
    for (let i = 0; i < 3; i++)
      a.add(CY(0.035, 0.03, 0.3), C[0], s * (0.4 + i * 0.03), 0.16, -0.05 - i * 0.13, 0.35, 0, s * (1.0 + i * 0.15));
    a.add(CY(0.025, 0.025, 0.14), C[0], s * 0.12, 0.52, 0.2);                     // eye stalks
    a.add(S(0.055), 0x201a18, s * 0.12, 0.62, 0.22);
  }
  if (o.lobster) {
    for (let i = 0; i < 3; i++)
      a.add(B(0.30 - i * 0.05, 0.09, 0.16), C[0], 0, 0.22 - i * 0.02, -0.32 - i * 0.15);
    a.add(B(0.3, 0.05, 0.18), C[0], 0, 0.18, -0.82);
  }
  if (o.shell) a.add(S(0.30), o.shellC ?? C[2], 0, 0.44, -0.22, 0.5, 0, 0, 1, 1, 1.15);
  return 1;
}

function kanga(a, C) {
  a.add(CA(0.26, 0.4), C[0], 0, 0.62, 0, 0.28, 0, 0);                              // leaning body
  a.add(S(0.30), C[1], 0, 0.55, 0.16, 0, 0, 0, 0.7, 0.85, 0.5);                    // pouch/belly
  a.add(CO(0.14, 0.75), C[0], 0, 0.18, -0.5, -2.2, 0, 0);                          // ground tail
  a.add(S(0.19), C[0], 0, 1.06, 0.16);                                             // head
  a.add(S(0.10), C[1], 0, 1.0, 0.33, 0, 0, 0, 1, 0.8, 0.9);
  for (const s of [-1, 1]) {
    a.add(CA(0.055, 0.17), C[0], s * 0.08, 1.32, 0.08, -0.15, 0, s * 0.12);        // long ears
    a.add(S(0.035), 0x201a18, s * 0.08, 1.12, 0.31);
    a.add(S(0.16), C[0], s * 0.24, 0.32, 0.02, 0, 0, 0, 0.7, 1.1, 1.3);            // thighs
    a.add(B(0.11, 0.06, 0.34), C[0], s * 0.24, 0.03, 0.1);                          // long feet
    a.add(CY(0.045, 0.04, 0.22), C[0], s * 0.16, 0.72, 0.2, 0.5, 0, 0);            // little arms
  }
  return 1;
}

function octopus(a, C) {
  a.add(S(0.30), C[0], 0, 0.55, 0, 0, 0, 0, 1, 1.1, 1);
  a.add(S(0.07), 0xffffff, -0.12, 0.58, 0.26); a.add(S(0.07), 0xffffff, 0.12, 0.58, 0.26);
  a.add(S(0.035), 0x201a18, -0.12, 0.58, 0.31); a.add(S(0.035), 0x201a18, 0.12, 0.58, 0.31);
  for (let i = 0; i < 8; i++) {
    const an = i / 8 * Math.PI * 2;
    a.add(CY(0.05, 0.065, 0.3), C[0], Math.cos(an) * 0.24, 0.22, Math.sin(an) * 0.24, 0.5 * Math.sin(an + 1), 0, 0.5 * Math.cos(an));
    a.add(CY(0.03, 0.05, 0.22), C[0], Math.cos(an) * 0.36, 0.06, Math.sin(an) * 0.36, 1.2 * Math.sin(an + 1), 0, 1.2 * Math.cos(an));
  }
  return 1;
}

function jelly(a, C) {
  a.add(S(0.30), C[0], 0, 0.55, 0, 0, 0, 0, 1, 0.72, 1);
  a.add(TO(0.26, 0.06), C[0], 0, 0.42, 0, Math.PI / 2, 0, 0);
  for (let i = 0; i < 5; i++) {
    const an = i / 5 * Math.PI * 2;
    a.add(CY(0.025, 0.02, 0.36), C[2] ?? C[0], Math.cos(an) * 0.15, 0.18, Math.sin(an) * 0.15, 0.25 * Math.sin(an), 0, 0.25 * Math.cos(an));
  }
  return 1;
}

function seahorse(a, C) {
  a.add(TO(0.10, 0.05, Math.PI * 1.5), C[0], 0, 0.10, 0.02, 0, Math.PI / 2, 0);    // curled tail
  a.add(CY(0.09, 0.13, 0.42), C[0], 0, 0.4, 0, 0.15, 0, 0);
  a.add(S(0.13), C[0], 0, 0.68, 0.03);
  a.add(CY(0.045, 0.05, 0.18), C[0], 0, 0.68, 0.17, 1.35, 0, 0);                   // snout
  a.add(S(0.035), 0x201a18, -0.06, 0.73, 0.1); a.add(S(0.035), 0x201a18, 0.06, 0.73, 0.1);
  for (let i = 0; i < 3; i++) a.add(CO(0.045, 0.12), C[2] ?? C[0], 0, 0.62 - i * 0.14, -0.1, -0.6, 0, 0);
  return 1;
}

function starfish(a, C) {
  for (let i = 0; i < 5; i++) {
    const an = i / 5 * Math.PI * 2;
    a.add(CO(0.13, 0.42), C[0], Math.cos(an) * 0.2, 0.07, Math.sin(an) * 0.2, Math.PI / 2 * 1 + 0.5 * 0, an + Math.PI / 2, Math.PI / 2);
  }
  a.add(S(0.16), C[0], 0, 0.09, 0, 0, 0, 0, 1, 0.55, 1);
  return 1;
}

function hedgehogPlan(a, C) {
  a.add(S(0.26), C[0], 0, 0.26, -0.04, 0, 0, 0, 1.05, 0.85, 1.15);
  a.add(CO(0.16, 0.3), C[1], 0, 0.24, 0.3, 1.35, 0, 0);                            // face
  a.add(S(0.045), 0x201a18, 0, 0.28, 0.46);
  a.add(S(0.035), 0x201a18, -0.08, 0.33, 0.36); a.add(S(0.035), 0x201a18, 0.08, 0.33, 0.36);
  for (let i = 0; i < 9; i++) {
    const an = (i / 9) * Math.PI - Math.PI / 2;
    a.add(CO(0.05, 0.2), 0x4a4038, Math.sin(an) * 0.2, 0.42 + Math.cos(an) * 0.12, -0.08 - Math.abs(Math.sin(an)) * 0.1, -0.5 + Math.abs(an) * 0.3, 0, -an * 0.8);
  }
  return 1;
}

function antPlan(a, C) {
  a.add(S(0.11), C[0], 0, 0.16, 0.18);
  a.add(S(0.09), C[0], 0, 0.16, 0.02);
  a.add(S(0.14), C[0], 0, 0.16, -0.18, 0, 0, 0, 1, 0.9, 1.2);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++)
      a.add(CY(0.015, 0.012, 0.16), C[0], s * 0.1, 0.09, 0.1 - i * 0.1, 0.3, 0, s * 1.0);
    a.add(CY(0.012, 0.01, 0.12), C[0], s * 0.05, 0.28, 0.24, 0.8, 0, s * 0.5);
    a.add(S(0.025), 0x201a18, s * 0.045, 0.2, 0.27);
  }
  a.add(B(0.34, 0.02, 0.42), 0x59b84a, 0, 0.36, -0.05, 0.35, 0.2, 0.1);            // the cut leaf!
  return 1;
}

function meerkatPlan(a, C) {
  a.add(CA(0.14, 0.34), C[0], 0, 0.48, 0);
  a.add(S(0.12), C[1], 0, 0.45, 0.09, 0, 0, 0, 0.85, 1.3, 0.5);
  a.add(S(0.145), C[0], 0, 0.88, 0.02);
  a.add(S(0.05), C[1], 0, 0.84, 0.15, 0, 0, 0, 1, 0.8, 0.8);
  for (const s of [-1, 1]) {
    a.add(S(0.035), 0x201a18, s * 0.05, 0.92, 0.12);
    a.add(S(0.05), 0x3a3230, s * 0.06, 0.93, 0.115);                                // dark eye patches
    a.add(S(0.04), C[0], s * 0.13, 0.94, 0);
    a.add(CY(0.035, 0.03, 0.2), C[0], s * 0.09, 0.62, 0.1, 0.9, 0, 0);              // little arms
    a.add(CY(0.045, 0.04, 0.22), C[0], s * 0.07, 0.11, 0);
  }
  a.add(CY(0.035, 0.02, 0.4), 0x8a6f52, 0, 0.2, -0.16, 0.9, 0, 0);                  // tail prop
  return 1;
}

function squirrelPlan(a, C, o = {}) {
  quad(a, C, { lh: 0.2, br: 0.17, bl: 0.34, hr: 0.22, ear: 'point', es: 0.9, tail: 'none', ...o });
  a.add(S(0.20), C[0], 0, 0.52, -0.34, 0, 0, 0, 0.55, 1.35, 0.5);                   // big up tail
  a.add(S(0.15), C[0], 0, 0.78, -0.28, 0, 0, 0, 0.5, 0.8, 0.45);
  return 1;
}

// ---------------------------------------------------------------------------
// THE 120 SPECS  { plan, h (life height), c: [primary, secondary, accent], o }
const Q = 'quad', BD = 'bird', FZ = 'fish', LZ = 'lizard', PR = 'primate';
export const SPECS = {
  // ---- Aquarium (toy-scale floors: tiny species stay chunky and readable)
  clownfish:  { p: FZ, h: 26, c: [0xff8a3d, 0xffffff, 0x2a2a2e], o: { rings: 2, finC: 0xe8702a } },
  bluetang:   { p: FZ, h: 26, c: [0x3d7bff, 0x2a2a2e, 0xf0d02a], o: { finC: 0xf0d02a } },
  angelfish:  { p: FZ, h: 28, c: [0xffd23d, 0xffffff, 0xe8a03a], o: { tall: 1.5, len: 0.8 } },
  puffer:     { p: FZ, h: 26, c: [0xd9c36a, 0xb0985a, 0xf0ead0], o: { fat: 1.9, len: 0.8, spikes: 1 } },
  seahorse:   { p: 'seahorse', h: 26, c: [0x4dd0c4, 0x3aa89e, 0x8ae8dc] },
  jelly:      { p: 'jelly', h: 28, c: [0xc48aff, 0xa86ae0, 0xe0c4ff] },
  stingray:   { p: 'ray', h: 26, n: 'm', c: [0x8899aa, 0xaabbcc] },
  reefshark:  { p: FZ, h: 36, c: [0x6c86a0, 0xe8eef4, 0x5a7288], o: { len: 1.35, fat: 1.1 } },
  octopus:    { p: 'octopus', h: 30, c: [0xb06ae0, 0x9a55c8] },
  hermit:     { p: 'crab', h: 22, c: [0xe0855a, 0xc9714a, 0xc9a97a], o: { shell: 1, shellC: 0xc9a97a } },
  lobster:    { p: 'crab', h: 26, c: [0xd04a3a, 0xb03a2e], o: { lobster: 1 } },
  seaturtle:  { p: 'turtle', h: 30, c: [0x3aa876, 0x9ecf7a, 0x2e8a5e], o: { flippers: 1, skin: 0x9ecf7a } },
  moray:      { p: 'snake', h: 30, n: 'm', c: [0x57a08c, 0x3f8a75, 0xc9e8d9], o: { t: 0.12 } },
  starfish:   { p: 'starfish', h: 20, n: 'm', c: [0xffb03d, 0xe89a2e] },
  axolotl:    { p: LZ, h: 34, n: 'm', c: [0xffb3cf, 0xf090b8, 0xe86a9a], o: { gills: 1, hr: 0.85, eyeC: 0x2a2530 } },
  // ---- Reptile House
  ballpython: { p: 'snake', h: 26, n: 'm', c: [0xa9825a, 0x8a6a48, 0x5c4a33], o: { bands: 1, bandC: 0x5c4a33 } },
  cornsnake:  { p: 'snake', h: 26, n: 'm', c: [0xe0703a, 0xc95f30, 0xf0ead0], o: { bands: 1, bandC: 0xf0ead0 } },
  kingcobra:  { p: 'snake', h: 32, n: 'm', c: [0x55606e, 0x424c58, 0xd9c36a], o: { hood: 1 } },
  anaconda:   { p: 'snake', h: 32, n: 'm', c: [0x4e7d3a, 0x3e6a2e, 0x2e5222], o: { t: 0.14, bands: 1, bandC: 0x2e5222 } },
  chameleon:  { p: LZ, h: 34, n: 'm', c: [0x40c48a, 0x2ea872, 0xf0d02a], o: { crest: 1, tailL: 1.8 } },
  gecko:      { p: LZ, h: 28, n: 'm', c: [0xf0c04a, 0xe0a83a, 0x8a5f2a], o: { spots: 1, spotC: 0x8a5f2a } },
  iguana:     { p: LZ, h: 40, n: 'm', c: [0x62a83e, 0x4e8a30, 0x3e7d28], o: { crest: 1, crestC: 0x8fcf6a, tailL: 1.9 } },
  beardie:    { p: LZ, h: 34, n: 'm', c: [0xc9a06a, 0xb0885a, 0xe0c48a], o: { crest: 1, crestC: 0xe0c48a } },
  treefrog:   { p: 'frog', h: 20, c: [0x4ec93e, 0xd9f0a0, 0xe03a3a], o: { belly: 1, eyeC: 0xe03a3a } },
  dartfrog:   { p: 'frog', h: 18, c: [0x3a6ae0, 0x2a52b8, 0x201a18], o: {} },
  tortoise:   { p: 'turtle', h: 26, c: [0x8a7a4a, 0xb0a06a, 0x6a5c38] },
  alligator:  { p: LZ, h: 46, n: 'm', c: [0x57703e, 0x466032, 0x8fa06a], o: { longSnout: 1, tailL: 1.7, crest: 1, crestC: 0x466032 } },
  komodo:     { p: LZ, h: 44, n: 'm', c: [0x7a7568, 0x686255, 0x565248], o: { tailL: 1.8 } },
  // ---- Outback
  kangaroo:   { p: 'kanga', h: 52, c: [0xc96f3a, 0xe0a87a] },
  koala:      { p: PR, h: 32, c: [0x9aa0a8, 0xd0d4da, 0x6a6f78], o: { es: 1.7, earC: 0xb8bec8, nose: 1, arms: 1.0 } },
  wombat:     { p: Q, h: 28, c: [0x8a6f52, 0xa8906a], o: { lh: 0.18, br: 0.26, hr: 0.30, ear: 'round', es: 0.7, tail: 'none', snout: 0.3 } },
  emu:        { p: BD, h: 60, c: [0x7a6a55, 0x8a7a62, 0x5c5042], o: { neck: 0.55, lh: 0.5, hr: 0.5, beak: 0.5, legC: 0x8a7a62 } },
  dingo:      { p: Q, h: 38, c: [0xd1a05a, 0xf0d8b0], o: { ear: 'point', tail: 'bush', belly: 1, snout: 0.7 } },
  tazdevil:   { p: Q, h: 26, c: [0x4a4a55, 0xe8e0d8], o: { lh: 0.2, br: 0.24, hr: 0.32, ear: 'point', es: 0.9, earC: 0xd88a8a, belly: 1 } },
  platypus:   { p: 'seal', h: 20, c: [0x7a5c40, 0x9a7a58], o: { bill: 1 } },
  quokka:     { p: Q, h: 24, c: [0xc9a06a, 0xe0c49a], o: { lh: 0.22, br: 0.22, hr: 0.33, ear: 'round', es: 0.8, belly: 1, snout: 0.4 } },
  kookaburra: { p: BD, h: 24, c: [0x5a7d9a, 0xe8e0d0, 0x8aa8c4], o: { hr: 0.8, beak: 1.1, headC: 0xe8e0d0, beakC: 0x6a6a72 } },
  sugarglider:{ p: Q, h: 18, c: [0x8f9aa8, 0xe0e4ea], o: { lh: 0.18, br: 0.18, hr: 0.28, ear: 'point', es: 1.1, tail: 'bush', belly: 1 } },
  // ---- Jungle
  tiger:      { p: Q, h: 46, c: [0xf0903a, 0xf0ead8, 0x2a2a2e], o: { rings: 3, belly: 1, snout: 0.4, tail: 'thin' } },
  jaguar:     { p: Q, h: 42, c: [0xd9a03a, 0xf0e0c0, 0x4a3a28], o: { spots: 1, belly: 1, snout: 0.4 } },
  gorilla:    { p: PR, h: 50, c: [0x555a62, 0x8a8f98], o: { br: 0.34, arms: 1.6, hr: 0.62, faceC: 0x8a8f98 } },
  chimp:      { p: PR, h: 38, c: [0x8a6a4a, 0xc9a97a], o: { arms: 1.5, es: 1.0 } },
  orangutan:  { p: PR, h: 42, c: [0xd06a2a, 0xe89a5a], o: { arms: 1.85, faceC: 0xe8b88a } },
  capuchin:   { p: PR, h: 24, c: [0xb08a5a, 0xf0e0c8], o: { slim: 1, arms: 1.3, tail: 1 } },
  lemur:      { p: PR, h: 26, c: [0x9a9aa8, 0xe8e8f0], o: { slim: 1, arms: 1.1, tailRings: 1, es: 1.1 } },
  sloth:      { p: PR, h: 28, c: [0xa8926a, 0xd0c4a0], o: { arms: 1.9, es: 0, ear: 'none', faceC: 0xd0c4a0 } },
  tapir:      { p: Q, h: 38, c: [0x55505a, 0xe8e4ea], o: { br: 0.25, hr: 0.28, snout: 0.9, snoutC: 0x55505a, ear: 'round', es: 0.8, belly: 1 } },
  toucan:     { p: BD, h: 26, c: [0x2a2f38, 0xf0d54a, 0xffffff], o: { hr: 0.75, beak: 1.9, beakC: 0xf0903a, beakTip: 0x2a2f38, belly: 1 } },
  macaw:      { p: BD, h: 28, c: [0xe03a3a, 0xf0d54a, 0x3d7bff], o: { fan: 1, fanC: 0x3d7bff, wingC: 0x3d7bff, beakC: 0x4a4a52 } },
  okapi:      { p: Q, h: 46, c: [0x6a4a3a, 0xe8e0d8, 0x2a2a2e], o: { neck: 0.2, ear: 'long', es: 0.9, belly: 1 } },
  anteater:   { p: Q, h: 32, c: [0xb0885a, 0x6a5238], o: { br: 0.22, hr: 0.2, snout: 1.9, snoutC: 0xb0885a, ear: 'round', es: 0.6, tail: 'bush', tailC: 0x6a5238 } },
  leafant:    { p: 'ant', h: 14, c: [0x7d3a2a, 0x93493a] },
  // ---- Savanna
  lion:       { p: Q, h: 48, c: [0xe0a03a, 0xf0d0a0, 0x9a5f2a], o: { mane: 1, snout: 0.4, belly: 1, tail: 'thin' } },
  zebra:      { p: Q, h: 48, c: [0xf0f0f4, 0xf0f0f4, 0x2a2a2e], o: { rings: 4, mane: 1, maneC: 0x2a2a2e, neck: 0.14, snout: 0.5, snoutC: 0x2a2a2e } },
  giraffe:    { p: Q, h: 80, c: [0xf0c05a, 0xe0a83a, 0xb0782e], o: { neck: 0.85, lh: 0.5, spots: 1, spotC: 0xb0782e, horns: 'short', hornC: 0xb0782e, snout: 0.4 } },
  elephant:   { p: Q, h: 62, c: [0x98a0aa, 0xb8bec8], o: { lh: 0.34, br: 0.30, hr: 0.34, trunk: 1, tusks: 1, ear: 'flap', es: 1.7, earC: 0x8a929c, snout: 0, tail: 'thin' } },
  rhino:      { p: Q, h: 46, c: [0xa8a8b0, 0xc4c4cc], o: { lh: 0.26, br: 0.29, hr: 0.30, horns: 'nose', ear: 'point', es: 0.8, snout: 0.2 } },
  hippo:      { p: Q, h: 42, c: [0x9a7a9a, 0xc4a0c0], o: { lh: 0.2, br: 0.31, hr: 0.36, wide: 1.1, ear: 'round', es: 0.5, snout: 0.8, snoutC: 0xc4a0c0 } },
  cheetah:    { p: Q, h: 40, c: [0xf0c03a, 0xf0e8d0, 0x4a3a28], o: { br: 0.17, lh: 0.36, spots: 1, belly: 1, tail: 'thin', snout: 0.35 } },
  hyena:      { p: Q, h: 38, c: [0xb09a6a, 0x8a7548, 0x5c4a33], o: { ear: 'round', es: 1.3, spots: 1, spotC: 0x5c4a33, mane: 0, snout: 0.6 } },
  gazelle:    { p: Q, h: 38, c: [0xd9b06a, 0xf0ead8], o: { br: 0.17, lh: 0.38, horns: 'long', hornC: 0x4a3a28, belly: 1, tail: 'thin', snout: 0.4 } },
  ostrich:    { p: BD, h: 66, c: [0x4a4a52, 0xe8e0d8, 0xd8a8a0], o: { neck: 0.65, lh: 0.55, hr: 0.45, neckC: 0xd8a8a0, headC: 0xd8a8a0, legC: 0xd8a8a0, fan: 1, fanC: 0xe8e0d8 } },
  warthog:    { p: Q, h: 32, c: [0x8a7060, 0x6a5548], o: { br: 0.24, hr: 0.30, tusks: 1, ear: 'point', snout: 0.8, snoutC: 0x6a5548, mane: 0, tail: 'thin' } },
  meerkat:    { p: 'meerkat', h: 28, c: [0xd9b58a, 0xf0e0c4] },
  buffalo:    { p: Q, h: 46, c: [0x55483e, 0x6a5c50], o: { br: 0.28, horns: 'curl', hornC: 0x8a8078, ear: 'round', es: 0.9, snout: 0.5 } },
  fennec:     { p: Q, h: 20, c: [0xf0d0a0, 0xffffff], o: { lh: 0.24, br: 0.17, hr: 0.30, ear: 'long', es: 1.6, tail: 'bush', belly: 1, snout: 0.4 } },
  // ---- Arctic
  emperor:    { p: 'penguin', h: 44, c: [0x2f3a4a, 0xf0f2f6], o: { cheek: 0xf0d54a } },
  rockhopper: { p: 'penguin', h: 30, c: [0x3a4452, 0xf0f2f6], o: { crest: 1 } },
  polarbear:  { p: Q, h: 50, c: [0xeef2f8, 0xffffff], o: { lh: 0.28, br: 0.28, hr: 0.30, ear: 'round', es: 0.7, tail: 'none', snout: 0.5, snoutC: 0xeef2f8 } },
  arcticfox:  { p: Q, h: 26, c: [0xe8ecf4, 0xffffff], o: { ear: 'point', tail: 'bush', belly: 1, snout: 0.5 } },
  harpseal:   { p: 'seal', h: 24, c: [0xc8ccd4, 0xe8ecf2] },
  walrus:     { p: 'seal', h: 34, c: [0xa07a5a, 0xb8926a], o: { tusks: 1, snoutC: 0xb8926a } },
  reindeer:   { p: Q, h: 48, c: [0x8a6f52, 0xc4b09a], o: { horns: 'antler', belly: 1, tail: 'puff', snout: 0.5 } },
  snowyowl:   { p: 'owl', h: 32, c: [0xf0f2f8, 0xffffff], o: {} },
  muskox:     { p: Q, h: 44, c: [0x6a5a48, 0x4a3e30], o: { lh: 0.2, br: 0.3, wide: 1.15, horns: 'curl', hornC: 0xc4b8a8, ear: 'none', snout: 0.4 } },
  arctichare: { p: Q, h: 22, c: [0xf4f6fa, 0xffffff], o: { lh: 0.24, br: 0.2, ear: 'long', es: 1.2, tail: 'puff', snout: 0.3 } },
  // ---- Farm
  holstein:   { p: Q, h: 46, c: [0xf0f0ee, 0xf0c8d0, 0x2e2e32], o: { patches: 1, horns: 'short', ear: 'round', es: 1.1, snout: 0.7, snoutC: 0xf0c8d0, tail: 'thin' } },
  highland:   { p: Q, h: 44, c: [0xc9762a, 0xa85e20], o: { br: 0.27, mane: 1, maneC: 0xa85e20, fringe: 1, fringeC: 0xb0682a, horns: 'long', hornC: 0xe0d4c0, ear: 'round', snout: 0.5 } },
  pig:        { p: Q, h: 32, c: [0xf0a0b8, 0xf8c0d0], o: { lh: 0.2, br: 0.27, hr: 0.30, ear: 'point', es: 1.1, snout: 0.7, snoutC: 0xf8c0d0, tail: 'thin' } },
  sheep:      { p: Q, h: 36, c: [0xf0ead8, 0x6a6a72], o: { br: 0.28, wide: 1.05, hr: 0.24, wool: 1, headC: 0x6a6a72, ear: 'round', es: 0.8, earC: 0x6a6a72, snout: 0.4, snoutC: 0x6a6a72, tail: 'puff', legsC: 1 } },
  goat:       { p: Q, h: 38, c: [0xb8a88a, 0xd8ccb0], o: { horns: 'short', hornC: 0x8a7a5a, ear: 'long', es: 0.8, belly: 1, tail: 'thin', snout: 0.4 } },
  horse:      { p: Q, h: 56, c: [0x8a5f3a, 0x6a4528], o: { neck: 0.3, mane: 1, maneC: 0x4a3018, tail: 'bush', tailC: 0x4a3018, snout: 0.7 } },
  donkey:     { p: Q, h: 48, c: [0x8a8590, 0xb8b4be], o: { neck: 0.2, ear: 'long', es: 1.3, tail: 'thin', belly: 1, snout: 0.6, snoutC: 0xb8b4be } },
  llama:      { p: Q, h: 54, c: [0xc9a97a, 0xe0cfa8], o: { neck: 0.55, lh: 0.42, ear: 'point', es: 1.0, tail: 'puff', snout: 0.4 } },
  chicken:    { p: BD, h: 26, c: [0xf0ead8, 0xffffff, 0xe8b83a], o: { comb: 1, beak: 0.55 } },
  duck:       { p: BD, h: 22, c: [0xf0ead0, 0xffffff], o: { beak: 0.6, beakC: 0xf0903a, belly: 1 } },
  turkey:     { p: BD, h: 32, c: [0x8a4a3a, 0x6a3a2e, 0xb06a4a], o: { fan: 1, fanC: 0xb06a4a, comb: 1, hr: 0.5 } },
  farmrabbit: { p: Q, h: 22, c: [0xc9b59a, 0xe8dcc4], o: { lh: 0.22, br: 0.21, ear: 'long', es: 1.3, tail: 'puff', belly: 1, snout: 0.3 } },
  goose:      { p: BD, h: 32, c: [0xeef0e8, 0xffffff], o: { neck: 0.4, beak: 0.55, beakC: 0xf0903a } },
  alpaca:     { p: Q, h: 46, c: [0xf0e8da, 0xffffff], o: { neck: 0.5, lh: 0.4, br: 0.24, ear: 'point', tail: 'puff', snout: 0.35 } },
  barncat:    { p: Q, h: 26, c: [0xd9903a, 0xf0c890], o: { lh: 0.24, br: 0.18, ear: 'point', tail: 'thin', belly: 1, snout: 0.3 } },
  // ---- Butterfly House (wing colors carry the species — the sorting rule)
  monarch:    { p: 'bfly', h: 21, n: 'm', c: [0xff8a1f, 0, 0xe8681a] },
  bluemorpho: { p: 'bfly', h: 21, n: 'm', c: [0x2f7dff, 0, 0x1f5ee0] },
  swallowtail:{ p: 'bfly', h: 21, n: 'm', c: [0xf0d02a, 0, 0x2a2a2e] },
  paintedlady:{ p: 'bfly', h: 21, n: 'm', c: [0xe88aa8, 0, 0xc9688a] },
  glasswing:  { p: 'bfly', h: 21, n: 'm', c: [0xdfe8f0, 0, 0xb8c8d8] },
  zebralong:  { p: 'bfly', h: 21, n: 'm', c: [0x3a3f45, 0, 0xe8e8d8] },
  peacockb:   { p: 'bfly', h: 21, n: 'm', c: [0x7a4ae0, 0, 0x5a35b8] },
  redadmiral: { p: 'bfly', h: 21, n: 'm', c: [0xd93a3a, 0, 0x2a2a2e] },
  viceroy:    { p: 'bfly', h: 21, n: 'm', c: [0xc96a1f, 0, 0xa85518] },
  sulphur:    { p: 'bfly', h: 21, n: 'm', c: [0xffb52a, 0, 0xe89a1f] },
  purpleemp:  { p: 'bfly', h: 21, n: 'm', c: [0x9a5ae0, 0, 0x7a3fc0] },
  moonbfly:   { p: 'bfly', h: 21, n: 'm', c: [0xb8e8c8, 0, 0x8fd0a8] },
  // ---- Forest
  deer:       { p: Q, h: 44, c: [0xa8825a, 0xe8dcc4], o: { horns: 'antler', belly: 1, tail: 'puff', snout: 0.4 } },
  redfox:     { p: Q, h: 28, c: [0xe0662a, 0xf0ead8], o: { ear: 'point', earC: 0x2a2a2e, tail: 'bush', tailC: 0xf0ead8, belly: 1, snout: 0.6 } },
  blackbear:  { p: Q, h: 46, c: [0x3f3a38, 0x5c5450], o: { lh: 0.26, br: 0.27, ear: 'round', tail: 'none', snout: 0.5, snoutC: 0x8a7a6a } },
  graywolf:   { p: Q, h: 40, c: [0x8a8f98, 0xd0d4da], o: { ear: 'point', tail: 'bush', belly: 1, snout: 0.7 } },
  raccoon:    { p: Q, h: 26, c: [0x6f6a72, 0xa8a4ae, 0x2a2a2e], o: { ear: 'point', es: 0.9, tail: 'bush', snout: 0.5, snoutC: 0x2a2a2e, mask: 1 } },
  squirrel:   { p: 'squirrel', h: 22, c: [0xc9773a, 0xf0d8b8] },
  forestrabbit:{ p: Q, h: 22, c: [0xa89078, 0xd0c4ae], o: { lh: 0.22, br: 0.21, ear: 'long', es: 1.3, tail: 'puff', belly: 1, snout: 0.3 } },
  ghowl:      { p: 'owl', h: 34, c: [0x8a6f4a, 0xc4ae8a], o: { tufts: 1 } },
  moose:      { p: Q, h: 62, c: [0x5f4a38, 0x7a6248], o: { lh: 0.38, br: 0.27, horns: 'antler', hornC: 0xc9b088, ear: 'round', snout: 0.9, snoutC: 0x7a6248 } },
  beaver:     { p: Q, h: 26, c: [0x8a5f3a, 0x6a4528], o: { lh: 0.16, br: 0.25, ear: 'round', es: 0.6, tail: 'flat', snout: 0.4 } },
  skunk:      { p: Q, h: 22, c: [0x2f2a30, 0xf0f0f4], o: { lh: 0.18, br: 0.19, ear: 'round', es: 0.7, tail: 'up', tailC: 0xf0f0f4, snout: 0.4, stripe: 1 } },
  hedgehog:   { p: 'hedgehog', h: 18, c: [0xb09060, 0xe0cfa8] },
  // ---- Entrance Pond
  mallard:    { p: BD, h: 24, c: [0x8a7a62, 0xd0c4a8], o: { beak: 0.6, beakC: 0xf0d02a, headC: 0x3a7d4a, belly: 1 } },
  swan:       { p: BD, h: 34, c: [0xf2f4f8, 0xffffff], o: { neck: 0.55, beak: 0.5, beakC: 0xf0903a } },
  pondturtle: { p: 'turtle', h: 20, c: [0x6a8a3a, 0x9ab86a, 0x557030], o: { shellC2: 0x557030 } },
  bullfrog:   { p: 'frog', h: 20, c: [0x4a7d2a, 0xd9e8a0], o: { belly: 1 } },
  koi:        { p: FZ, h: 22, c: [0xf0f0ee, 0xf07a3a, 0xf07a3a], o: { rings: 2, ringC: 0xf07a3a } },
};

// aliases used by builder dispatch
const PLANS = {
  quad, bird, penguin, owl, fish, ray, snake, lizard, frog, primate, turtle, seal,
  crab, kanga, octopus, jelly, seahorse, starfish,
  bfly: butterflyPlan, hedgehog: hedgehogPlan, ant: antPlan,
  meerkat: meerkatPlan, squirrel: squirrelPlan,
};

const cache = {};
export function animalGeometry(key, low) {
  const ck = low ? key + '|lo' : key;
  if (!cache[ck]) {
    const spec = SPECS[key];
    LO = !!low;
    const a = collector();
    (PLANS[spec.p] || quad)(a, spec.c, spec.o || {});
    cache[ck] = bake(a.parts, spec.h, spec.n);
    LO = false;
  }
  return cache[ck];
}
export function animalHeight(key) { return SPECS[key].h; }
// tiny collectible scale: bigger species get slightly bigger minis, all toy-sized
export function miniScale(key) { const h = SPECS[key].h; return (11 + h * 0.10) / h; }

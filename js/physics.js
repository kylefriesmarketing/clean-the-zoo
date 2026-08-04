// ============================================================================
// CLEAN THE ZOO! — physics.js
// A small, purpose-built solver for the 1,500 loose collectibles. Everything is
// ASLEEP by default and costs nothing; objects wake when the keeper wades into
// them, when they're shoved by a neighbour, or when one is tossed. Awake objects
// integrate velocity + gravity, collide with props / the field rim / each other
// (via a coarse spatial hash), then fall back asleep once they settle.
//
// Positions live on the spawn objects themselves (s.x, s.y for the ground plane;
// s.py for height above it), so the renderer and pickup code need no changes.
// ============================================================================

const GRAV = -540;        // world units / s²
const REST = 0.34;        // bounce restitution
const GFRIC = 6.5;        // ground friction (exp damping)
const AIRFRIC = 0.6;
const SLEEP_V = 2.2;      // below this speed (and on the ground) → sleep
const R = 7.0;            // collectible collision radius
const CELL = 48;          // spatial-hash cell size

export class FieldPhysics {
  constructor(spawns, props, field) {
    this.spawns = spawns;
    this.props = props;
    this.field = field;
    const n = spawns.length;
    this.vx = new Float32Array(n);
    this.vz = new Float32Array(n);
    this.vy = new Float32Array(n);
    this.spin = new Float32Array(n);
    this.awake = new Uint8Array(n);
    this.list = [];                    // ids currently awake
    this.grid = new Map();
    this.lastPx = null; this.lastPz = null;
  }

  wake(id) {
    if (this.awake[id]) return;
    const s = this.spawns[id];
    if (!s || s.st !== 0) return;      // only loose animals have physics
    this.awake[id] = 1;
    this.list.push(id);
  }

  // the keeper wading through the pile: a soft radial shove, strongest at the
  // centre, biased along the direction of travel
  wade(px, pz, radius, dirX, dirZ, power) {
    const r2 = radius * radius;
    const cx = Math.floor(px / CELL), cz = Math.floor(pz / CELL);
    const span = Math.ceil(radius / CELL);
    for (let gx = cx - span; gx <= cx + span; gx++)
      for (let gz = cz - span; gz <= cz + span; gz++) {
        const b = this.grid.get(gx * 73856093 ^ gz * 19349663);
        if (!b) continue;
        for (const id of b) {
          const s = this.spawns[id];
          if (!s || s.st !== 0) continue;
          const dx = s.x - px, dz = s.y - pz;
          const d2 = dx * dx + dz * dz;
          if (d2 > r2 || d2 < 0.0001) continue;
          const d = Math.sqrt(d2), f = (1 - d / radius);
          const nx = dx / d, nz = dz / d;
          this.wake(id);
          this.vx[id] += (nx * 0.75 + dirX * 0.55) * power * f;
          this.vz[id] += (nz * 0.75 + dirZ * 0.55) * power * f;
          this.vy[id] += 10 * f * Math.random();          // a little skip
          this.spin[id] += (Math.random() - 0.5) * 9 * f;
          // never shove one straight out of the play area
          s.py = s.py || 0;
        }
      }
  }

  // a dropped animal: arc away from the keeper, then bounce and roll
  toss(id, dirX, dirZ, speed = 120) {
    const s = this.spawns[id];
    if (!s) return;
    s.py = 26;
    this.vx[id] = dirX * speed + (Math.random() - 0.5) * 30;
    this.vz[id] = dirZ * speed + (Math.random() - 0.5) * 30;
    this.vy[id] = 130 + Math.random() * 50;
    this.spin[id] = (Math.random() - 0.5) * 14;
    this.awake[id] = 0;                                    // force re-add
    this.wake(id);
  }

  // the disaster itself: toys erupt out of the tipped-over chest
  spill(cx, cz, radius = 320) {
    let n = 0;
    for (const s of this.spawns) {
      if (s.st !== 0) continue;
      const dx = s.x - cx, dz = s.y - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 > radius * radius) continue;
      const d = Math.sqrt(d2) || 1;
      const f = 1 - d / radius;
      s.py = 8 + Math.random() * 40 * f;
      this.vx[s.id] = (dx / d) * (60 + 150 * f) + (Math.random() - 0.5) * 40;
      this.vz[s.id] = (dz / d) * (60 + 150 * f) + (Math.random() - 0.5) * 40;
      this.vy[s.id] = 120 + Math.random() * 220 * f;
      this.spin[s.id] = (Math.random() - 0.5) * 16;
      this.awake[s.id] = 0;
      this.wake(s.id);
      n++;
    }
    return n;
  }

  rebuildGrid() {
    this.grid.clear();
    for (const s of this.spawns) {
      if (s.st !== 0) continue;
      const k = (Math.floor(s.x / CELL) * 73856093) ^ (Math.floor(s.y / CELL) * 19349663);
      let b = this.grid.get(k);
      if (!b) this.grid.set(k, b = []);
      b.push(s.id);
    }
  }

  update(dt, px, pz, playerR) {
    // the keeper displaces the pile as they move through it
    if (this.lastPx !== null) {
      const mdx = px - this.lastPx, mdz = pz - this.lastPz;
      const moved = Math.hypot(mdx, mdz);
      // > 60 units in one frame is a teleport (debug hook / respawn), not a
      // walk — it must not fling the pile across the field
      if (moved > 0.4 && moved < 60) {
        // ⚠️ tuned by measurement: this used to be (46 + moved*26), which flung
        // toys ~77 units from a brush-past. A nudge should read as a nudge.
        const inv = 1 / moved;
        this.wade(px, pz, playerR + 18, mdx * inv, mdz * inv, 20 + moved * 10);
      }
    }
    this.lastPx = px; this.lastPz = pz;
    if (!this.list.length) return 0;

    const { x: fx, y: fz, r: fr } = this.field;
    const keep = [];
    for (const id of this.list) {
      const s = this.spawns[id];
      if (!s || s.st !== 0) { this.awake[id] = 0; continue; }
      let vx = this.vx[id], vz = this.vz[id], vy = this.vy[id];
      let py = s.py || 0;

      // integrate
      if (py > 0.01 || vy > 0.01) {
        vy += GRAV * dt;
        py += vy * dt;
        vx -= vx * AIRFRIC * dt; vz -= vz * AIRFRIC * dt;
        if (py <= 0) {                       // land
          py = 0;
          if (vy < -90 && this.onLand) this.onLand(s.x, s.y, -vy);
          vy = vy < -40 ? -vy * REST : 0;
          vx *= 0.72; vz *= 0.72;
        }
      } else {
        py = 0; vy = 0;
        const damp = Math.exp(-GFRIC * dt);  // rolling friction
        vx *= damp; vz *= damp;
      }
      s.x += vx * dt; s.y += vz * dt;
      s.py = py;
      s.spin = (s.spin || 0) + this.spin[id] * dt;
      this.spin[id] *= Math.exp(-4 * dt);

      // keep inside the disaster field (soft rim)
      const dx = s.x - fx, dz = s.y - fz;
      const d = Math.hypot(dx, dz);
      if (d > fr - 24) {
        const nx = dx / d, nz = dz / d;
        s.x = fx + nx * (fr - 24); s.y = fz + nz * (fr - 24);
        const dot = vx * nx + vz * nz;
        vx -= 1.5 * dot * nx; vz -= 1.5 * dot * nz;   // reflect
      }
      // props
      for (const p of this.props) {
        const ddx = s.x - p.x, ddz = s.y - p.y, rr = p.r + R;
        const dd2 = ddx * ddx + ddz * ddz;
        if (dd2 < rr * rr && dd2 > 0.0001) {
          const dd = Math.sqrt(dd2), nx = ddx / dd, nz = ddz / dd;
          s.x = p.x + nx * rr; s.y = p.y + nz * rr;
          const dot = vx * nx + vz * nz;
          if (dot < 0) { vx -= 1.4 * dot * nx; vz -= 1.4 * dot * nz; }
        }
      }
      // neighbours (only awake objects pay for this)
      const gx = Math.floor(s.x / CELL), gz = Math.floor(s.y / CELL);
      for (let ax = gx - 1; ax <= gx + 1; ax++)
        for (let az = gz - 1; az <= gz + 1; az++) {
          const b = this.grid.get(ax * 73856093 ^ az * 19349663);
          if (!b) continue;
          for (const oid of b) {
            if (oid === id) continue;
            const o = this.spawns[oid];
            if (!o || o.st !== 0) continue;
            const ddx = o.x - s.x, ddz = o.y - s.y;
            const dd2 = ddx * ddx + ddz * ddz;
            if (dd2 >= (R * 2) * (R * 2) || dd2 < 0.0001) continue;
            const dd = Math.sqrt(dd2), overlap = R * 2 - dd;
            const nx = ddx / dd, nz = ddz / dd;
            s.x -= nx * overlap * 0.5; s.y -= nz * overlap * 0.5;
            o.x += nx * overlap * 0.5; o.y += nz * overlap * 0.5;
            // pass some momentum on — the pile ripples
            const push = Math.min(60, Math.hypot(vx, vz) * 0.32);
            if (push > 3) {
              this.wake(oid);
              this.vx[oid] += nx * push; this.vz[oid] += nz * push;
            }
            vx -= nx * push * 0.4; vz -= nz * push * 0.4;
          }
        }

      this.vx[id] = vx; this.vz[id] = vz; this.vy[id] = vy;
      // sleep test
      if (py <= 0.01 && Math.hypot(vx, vz) < SLEEP_V) {
        this.awake[id] = 0;
        this.vx[id] = this.vz[id] = this.vy[id] = 0;
        s.py = 0;
      } else keep.push(id);
    }
    this.list = keep;
    return this.list.length;
  }
}

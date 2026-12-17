import * as THREE from 'three';

// v0.6 weapon feel. Techniques studied in (and numbers tuned after) three MIT
// projects the user supplied — no code copied verbatim:
//  * counter-strike-in-browser (StarKnightt): spray pattern as a cumulative
//    aim-punch table, camera tracking only part of the punch, exact damped
//    oscillator for the viewmodel kick, canvas muzzle-flash variants.
//  * Claude-of-Duty (mshumer): seeded per-shot jitter, recoil reset after an
//    idle gap, landing dip / strafe roll / trauma camera layers, convexity
//    vertex masks for edge wear and cavity grime.
//  * dustline-field-trials (soetang): heat-based bloom per weapon.

const D2R = Math.PI / 180;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// ---------------------------------------------------------------- recoil ----
// Cumulative aim punch in degrees for shot i (x right+, y up+). Shot 1 flies
// true; the next rounds climb steeply, then the spray snakes left / right.
function buildPattern(dy, dx) {
  const out = []; let x = 0, y = 0;
  for (let i = 0; i < dy.length; i++) { x += dx[i] || 0; y += dy[i]; out.push([x, y]); }
  return out;
}

const RIFLE_PATTERN = buildPattern(
  [0, .26, .34, .46, .52, .52, .44, .34, .25, .2, .08, .07, .05, .04, .04, .03, .03, .03, .02, .02, .02, .02, .02, .01, .01, .01, .01, .01, .01, .01],
  [0, .02, -.03, .03, .01, -.02, .03, -.04, -.07, -.12, -.22, -.24, -.2, -.14, -.06, .12, .26, .32, .3, .24, .16, .04, -.1, -.2, -.24, -.2, -.1, .06, .16, .2],
);

export const RECOIL_PROFILES = {
  rifle:   { pattern: RIFLE_PATTERN, jitter: .1,  reset: .42, hold: .1,  decayExp: 6.5, decayLin: 2.4, viewTrack: .55, kick: { back: .022, up: 2.1, roll: .7, yaw: .45, omega: 44, zeta: .78 }, trauma: .05, tracerEvery: 2 },
  pistol:  { step: [.15, 1.05], jitter: .22, reset: .32, hold: .07, decayExp: 7.5, decayLin: 3.2, viewTrack: .6,  kick: { back: .03,  up: 4.2, roll: 1.4, yaw: .8,  omega: 38, zeta: .72 }, trauma: .09, tracerEvery: 1 },
  shotgun: { step: [.35, 2.6],  jitter: .5,  reset: .6,  hold: .12, decayExp: 5,   decayLin: 3,   viewTrack: .62, kick: { back: .06,  up: 6.5, roll: 2.4, yaw: 1.2, omega: 28, zeta: .7 },  trauma: .22, tracerEvery: 1, tracerPellets: 3 },
  sniper:  { step: [.2, 3.4],   jitter: .25, reset: .9,  hold: .18, decayExp: 4.5, decayLin: 2.5, viewTrack: .65, kick: { back: .07,  up: 5.5, roll: 2.0, yaw: .9,  omega: 26, zeta: .7 },  trauma: .26, tracerEvery: 1 },
};

/** Small deterministic PRNG (mulberry32) so a spray is reproducible in tests. */
export function makeRng(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Pattern offset (degrees) of shot `i` for a profile, before jitter/scale. */
export function patternOffset(profile, i) {
  if (profile.pattern) {
    const p = profile.pattern; const k = Math.min(i, p.length - 1);
    // past the table the spray keeps snaking slightly around the final point
    const extra = i - k;
    return [p[k][0] + Math.sin(extra * .9) * .25 * Math.min(1, extra / 3), p[k][1]];
  }
  const [sx, sy] = profile.step || [0, 1];
  // non-pattern weapons: every shot after the first adds a fixed climb
  return [i ? ((i % 2) ? 1 : -1) * sx : 0, sy * i];
}

/**
 * Aim punch accumulated by a spray. The bullets leave along eye + punch; the
 * camera shows `viewTrack` of the punch (render-only), so the crosshair stays
 * put and the spray visibly climbs above it — controllable by pulling down.
 */
export class RecoilState {
  constructor(seed = 7) {
    this.x = 0; this.y = 0;          // current punch, degrees
    this.index = 0;                  // shot index inside the current spray
    this.since = 9;                  // seconds since the last shot
    this.rng = makeRng(seed);
  }

  reset() { this.x = this.y = 0; this.index = 0; this.since = 9; }

  /** Register one shot; returns the punch (degrees) the bullet should use. */
  shot(profile, { scale = 1, ads = 0 } = {}) {
    if (this.since > profile.reset) this.index = 0;
    const [px, py] = patternOffset(profile, this.index);
    const j = profile.jitter * (this.index ? 1 : 0);
    const s = scale * (1 - .28 * ads);
    // the pattern target is absolute; recovery between taps pulls toward 0
    const tx = (px + (this.rng() * 2 - 1) * j) * s;
    const ty = (py + (this.rng() * 2 - 1) * j * .4) * s;
    this.x = this.index ? tx : this.x;
    this.y = this.index ? Math.max(this.y, ty) : this.y;
    this.index++;
    this.since = 0;
    return { x: this.x, y: this.y };
  }

  update(dt, profile) {
    this.since += dt;
    if (this.since < profile.hold) return;
    const k = Math.exp(-profile.decayExp * dt), lin = profile.decayLin * dt;
    const mag = Math.hypot(this.x, this.y);
    if (mag < 1e-5) { this.x = this.y = 0; return; }
    const next = Math.max(0, mag * k - lin);
    const f = next / mag;
    this.x *= f; this.y *= f;
  }
}

// ---------------------------------------------------------- kick springs ----
/**
 * Multi-axis damped oscillator advanced with the exact solution, so very stiff
 * springs (omega ~45 rad/s) stay correct at 30–60 Hz where Euler flips sign.
 */
export class KickSprings {
  constructor(axes = ['z', 'rx', 'ry', 'rz']) {
    this.axes = axes;
    this.x = {}; this.v = {};
    for (const a of axes) { this.x[a] = 0; this.v[a] = 0; }
  }
  reset() { for (const a of this.axes) { this.x[a] = 0; this.v[a] = 0; } }
  impulse(axis, dv) { this.v[axis] += dv; }
  step(dt, omega, zeta) {
    if (dt <= 0) return;
    const z = Math.min(zeta, .995), wd = omega * Math.sqrt(1 - z * z), zw = z * omega;
    const e = Math.exp(-zw * dt), c = Math.cos(wd * dt), s = Math.sin(wd * dt);
    for (const a of this.axes) {
      const x0 = this.x[a], v0 = this.v[a];
      this.x[a] = e * (x0 * c + (v0 + zw * x0) / wd * s);
      this.v[a] = e * (v0 * c - (zw * v0 + omega * omega * x0) / wd * s);
    }
  }
  /** Kick so the response peaks near `peak` one 1/omega later (v = peak·e·ω). */
  kick(kick, rand = Math.random) {
    const s = Math.E * kick.omega;
    this.v.z += kick.back * s;
    this.v.rx += kick.up * D2R * s;
    this.v.rz += kick.roll * D2R * s * (rand() < .5 ? -1 : 1) * (.6 + .4 * rand());
    this.v.ry += kick.yaw * D2R * s * (rand() * 2 - 1);
  }
}

// ------------------------------------------------------------ 1D noise ------
function hash1(n) { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); }
export function noise1(t) {
  const i = Math.floor(t), f = t - i, u = f * f * (3 - 2 * f);
  return (hash1(i) * (1 - u) + hash1(i + 1) * u) * 2 - 1;
}
export function fbm1(t, seed = 0) {
  return noise1(t + seed) * .6 + noise1(t * 2.07 + seed * 1.7) * .28 + noise1(t * 4.13 + seed * 2.3) * .12;
}

// ----------------------------------------------------------- camera feel ----
/** Landing dip, strafe roll and trauma shake: render-only camera offsets. */
export class CameraFeel {
  constructor() { this.reset(); }
  reset() {
    this.dip = 0; this.dipV = 0; this.roll = 0; this.trauma = 0; this.t = 0;
    this.out = { pitch: 0, yaw: 0, roll: 0, y: 0 };
  }
  land(speed) {
    const mag = clamp((speed - 5) / 10, 0, 1);
    this.dipV -= 2.35 * mag;
    this.addTrauma(.12 * mag);
  }
  addTrauma(a) { this.trauma = clamp(this.trauma + a, 0, 1); }
  update(dt, { strafe = 0, reduceMotion = false } = {}) {
    this.t += dt;
    // spring (3.05 Hz, ζ .52) pulls the dip back to rest
    const w = 2 * Math.PI * 3.05, z = .52;
    const denom = 1 + 2 * z * w * dt + w * w * dt * dt;
    this.dipV = (this.dipV + w * w * dt * (0 - this.dip)) / denom;
    this.dip += this.dipV * dt;
    this.roll += (clamp(strafe, -1, 1) * -1.05 * D2R - this.roll) * (1 - Math.exp(-7 * dt));
    this.trauma = Math.max(0, this.trauma - 1.85 * dt);
    const s = this.trauma * this.trauma, k = reduceMotion ? 0 : 1;
    this.out.pitch = (this.dip * 26 * D2R + fbm1(this.t * 22, 1) * 1.35 * D2R * s) * k;
    this.out.yaw = fbm1(this.t * 22, 9) * 1.35 * D2R * s * k;
    this.out.roll = (this.roll + fbm1(this.t * 22, 17) * 1.35 * D2R * s) * k;
    this.out.y = (this.dip * .8 + fbm1(this.t * 22, 23) * .022 * s) * k;
    if (!k) this.out.pitch = this.out.yaw = this.out.roll = this.out.y = 0;
    return this.out;
  }
}

// ---------------------------------------------------------- muzzle flash ----
/** Canvas flash sprites: hot core, asymmetric petals, sparks (additive). */
export function makeFlashTextures(n = 4, size = 128) {
  if (typeof document === 'undefined') return [];
  const out = [];
  for (let v = 0; v < n; v++) {
    const c = document.createElement('canvas'); c.width = c.height = size;
    const g = c.getContext('2d', { willReadFrequently: true }); if (!g) return out;
    const m = size / 2, r = (a, b) => a + Math.random() * (b - a);
    g.globalCompositeOperation = 'lighter';
    const bias = r(0, 6.283), petals = 3 + (v % 3);
    for (let i = 0; i < petals; i++) {
      const a = bias + i / petals * 6.283 + r(-.45, .45);
      const len = size * r(.24, .42) * (Math.cos(a - bias) > 0 ? 1.12 : .82), wid = size * r(.12, .22);
      g.save(); g.translate(m, m); g.rotate(a);
      const lg = g.createLinearGradient(0, 0, len, 0);
      lg.addColorStop(0, 'rgba(255,214,140,.95)'); lg.addColorStop(.5, 'rgba(255,150,60,.65)'); lg.addColorStop(1, 'rgba(255,90,20,0)');
      g.fillStyle = lg; g.beginPath(); g.ellipse(len / 2, 0, len / 2, wid / 2, 0, 0, 6.283); g.fill(); g.restore();
    }
    const glow = g.createRadialGradient(m, m, size * .04, m, m, size * .36);
    glow.addColorStop(0, 'rgba(255,200,120,.6)'); glow.addColorStop(1, 'rgba(255,140,60,0)');
    g.fillStyle = glow; g.beginPath(); g.arc(m, m, size * .36, 0, 6.283); g.fill();
    for (let i = 0; i < 5; i++) {
      const rr = size * r(.08, .16), ox = r(-1, 1) * size * .05, oy = r(-1, 1) * size * .05;
      const cg = g.createRadialGradient(m + ox, m + oy, 0, m + ox, m + oy, rr);
      cg.addColorStop(0, 'rgba(255,253,242,1)'); cg.addColorStop(.5, 'rgba(255,226,160,.7)'); cg.addColorStop(1, 'rgba(255,170,80,0)');
      g.fillStyle = cg; g.beginPath(); g.arc(m + ox, m + oy, rr, 0, 6.283); g.fill();
    }
    g.strokeStyle = 'rgba(255,232,170,.7)'; g.lineWidth = 1.3;
    for (let i = 0; i < 5; i++) {
      const a = r(0, 6.283), r0 = size * r(.14, .22), r1 = r0 + size * r(.06, .18);
      g.beginPath(); g.moveTo(m + Math.cos(a) * r0, m + Math.sin(a) * r0); g.lineTo(m + Math.cos(a) * r1, m + Math.sin(a) * r1); g.stroke();
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    out.push(t);
  }
  return out;
}

// --------------------------------------------------------------- tracers ----
/** Pooled bullet streaks that travel from the muzzle to the impact point. */
export class TracerPool {
  constructor(scene, capacity = 24) {
    this.capacity = capacity; this.items = [];
    const geo = new THREE.BoxGeometry(1, 1, 1); geo.translate(0, 0, -.5);
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({
      color: 0xffd28a, transparent: true, opacity: .85, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    }), capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false; this.mesh.raycast = () => {};
    this.mesh.renderOrder = 3;
    this.obj = new THREE.Object3D(); this.next = 0;
    for (let i = 0; i < capacity; i++) { this.items.push({ life: 0 }); this.hide(i); }
    scene?.add(this.mesh);
  }
  hide(i) { this.obj.position.set(0, -999, 0); this.obj.scale.set(0, 0, 0); this.obj.updateMatrix(); this.mesh.setMatrixAt(i, this.obj.matrix); this.mesh.instanceMatrix.needsUpdate = true; }
  spawn(from, to, speed = 340) {
    const dist = from.distanceTo(to); if (dist < 6) return;
    const i = this.next; this.next = (this.next + 1) % this.capacity;
    const it = this.items[i];
    it.from = from.clone(); it.dir = to.clone().sub(from).normalize(); it.dist = dist; it.d = 3.5; it.speed = speed; it.life = 1;
  }
  get active() { return this.items.filter(t => t.life > 0).length; }
  update(dt) {
    for (let i = 0; i < this.capacity; i++) {
      const it = this.items[i]; if (it.life <= 0) continue;
      it.d += it.speed * dt;
      if (it.d - 1.9 > it.dist) { it.life = 0; this.hide(i); continue; }
      // drawn from ~2.5 m out: closer than that a streak fills the screen
      const head = Math.min(it.d, it.dist), tail = Math.max(2.5, it.d - 1.9);
      const len = Math.max(.01, head - tail);
      this.obj.position.copy(it.from).addScaledVector(it.dir, head);
      this.obj.lookAt(this.obj.position.x + it.dir.x, this.obj.position.y + it.dir.y, this.obj.position.z + it.dir.z);
      this.obj.scale.set(.009, .009, len);
      this.obj.updateMatrix(); this.mesh.setMatrixAt(i, this.obj.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  clear() { for (let i = 0; i < this.capacity; i++) { this.items[i].life = 0; this.hide(i); } }
  dispose() {
    this.clear();
    this.mesh.parent?.remove(this.mesh);
    this.mesh.geometry?.dispose?.();
    this.mesh.material?.dispose?.();
  }
}

// ------------------------------------------------------------- edge wear ----
/**
 * Per-vertex convexity mask (Claude-of-Duty masks.js idea): vertices are
 * welded by quantised position, each cluster's averaged normal is compared
 * with the mean offset to its neighbours. > 0 = convex edge (paint chips
 * there), < 0 = cavity (grime collects). Stored as attribute `aWear`.
 */
export function bakeEdgeWear(geometry, { quant = 2e-4 } = {}) {
  if (!geometry?.attributes?.position) return null;
  if (geometry.attributes.aWear) return geometry.attributes.aWear;
  const pos = geometry.attributes.position, nor = geometry.attributes.normal;
  const n = pos.count;
  const id = new Int32Array(n), keys = new Map();
  let clusters = 0;
  for (let i = 0; i < n; i++) {
    const k = Math.round(pos.getX(i) / quant) + ',' + Math.round(pos.getY(i) / quant) + ',' + Math.round(pos.getZ(i) / quant);
    let c = keys.get(k); if (c === undefined) { c = clusters++; keys.set(k, c); } id[i] = c;
  }
  const cp = new Float32Array(clusters * 3), cn = new Float32Array(clusters * 3), cc = new Float32Array(clusters);
  for (let i = 0; i < n; i++) {
    const c = id[i] * 3; cp[c] += pos.getX(i); cp[c + 1] += pos.getY(i); cp[c + 2] += pos.getZ(i); cc[id[i]]++;
    if (nor) { cn[c] += nor.getX(i); cn[c + 1] += nor.getY(i); cn[c + 2] += nor.getZ(i); }
  }
  for (let c = 0; c < clusters; c++) { const k = 1 / cc[c]; cp[c * 3] *= k; cp[c * 3 + 1] *= k; cp[c * 3 + 2] *= k; }
  const off = new Float32Array(clusters * 3), cnt = new Float32Array(clusters), len = new Float32Array(clusters);
  const idx = geometry.index ? geometry.index.array : null; const tri = idx ? idx.length : n;
  const edge = (a, b) => {
    const ca = id[a], cb = id[b]; if (ca === cb) return;
    const dx = cp[cb * 3] - cp[ca * 3], dy = cp[cb * 3 + 1] - cp[ca * 3 + 1], dz = cp[cb * 3 + 2] - cp[ca * 3 + 2];
    off[ca * 3] += dx; off[ca * 3 + 1] += dy; off[ca * 3 + 2] += dz; cnt[ca]++; len[ca] += Math.hypot(dx, dy, dz);
    off[cb * 3] -= dx; off[cb * 3 + 1] -= dy; off[cb * 3 + 2] -= dz; cnt[cb]++; len[cb] += Math.hypot(dx, dy, dz);
  };
  for (let t = 0; t + 2 < tri; t += 3) {
    const a = idx ? idx[t] : t, b = idx ? idx[t + 1] : t + 1, c = idx ? idx[t + 2] : t + 2;
    edge(a, b); edge(b, c); edge(c, a);
  }
  const conv = new Float32Array(clusters);
  for (let c = 0; c < clusters; c++) {
    if (!cnt[c]) continue;
    const nx = cn[c * 3], ny = cn[c * 3 + 1], nz = cn[c * 3 + 2], nl = Math.hypot(nx, ny, nz) || 1;
    const avgLen = len[c] / cnt[c] || 1;
    // neighbours lying "below" the normal => convex corner; above => cavity
    const d = -(off[c * 3] * nx + off[c * 3 + 1] * ny + off[c * 3 + 2] * nz) / (nl * cnt[c] * avgLen);
    // normals that disagree inside the cluster (hard edges) count as sharp edges too
    const split = 1 - nl / cc[c];
    conv[c] = clamp(d * 2.2 + split * 1.4, -1, 1);
  }
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = conv[id[i]];
  const attr = new THREE.BufferAttribute(out, 1);
  geometry.setAttribute('aWear', attr);
  return attr;
}

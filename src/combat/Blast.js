// Explosion look-and-feel, as pure numbers.
//
// The old explosion was one orange sphere and one grey sphere scaling up. It read as "a ball grew",
// not as a blast, because nothing in it moved differently from anything else: no sparks, no plume,
// no cooling. Everything here is a *plan* for one explosion (how many embers, where they fly, how
// long they live, what colour they are at each moment) plus the analytic state of one particle at
// time t. No three.js, no allocation per frame, and fully testable in node.
//
// The colour ramp is a rough blackbody curve: white-hot core, yellow, orange, dull red, then soot.

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a, b, t) => a + (b - a) * t;

/** Deterministic PRNG (mulberry32). Same seed, same explosion — important for tests and replays. */
export function seeded(seed = 1) {
  let a = (Number(seed) | 0) || 1;
  return function next() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// [position, r, g, b]
const FIRE_STOPS = [
  [0.00, 1.00, 0.98, 0.90],
  [0.18, 1.00, 0.87, 0.48],
  [0.38, 1.00, 0.58, 0.17],
  [0.62, 0.74, 0.23, 0.06],
  [0.85, 0.32, 0.09, 0.05],
  [1.00, 0.12, 0.07, 0.06],
];

/** Colour of burning gas at `t` (0 = the instant of detonation, 1 = soot). */
export function fireRamp(t) {
  const k = clamp01(t);
  for (let i = 1; i < FIRE_STOPS.length; i++) {
    const [p1, r1, g1, b1] = FIRE_STOPS[i];
    if (k <= p1) {
      const [p0, r0, g0, b0] = FIRE_STOPS[i - 1];
      const f = p1 === p0 ? 0 : (k - p0) / (p1 - p0);
      return [lerp(r0, r1, f), lerp(g0, g1, f), lerp(b0, b1, f)];
    }
  }
  return [0.12, 0.07, 0.06];
}

/** Smoke colour + opacity. Warm grey at first (lit by the fireball), cool grey as it cools. */
export function smokeRamp(t) {
  const k = clamp01(t);
  const warm = Math.max(0, 1 - k * 2.2);
  const color = [
    lerp(0.17, 0.34, warm),
    lerp(0.17, 0.31, warm),
    lerp(0.18, 0.29, warm),
  ];
  // Appears slightly after the flash, holds, then thins out to nothing.
  const alpha = 0.46 * Math.sin(Math.PI * Math.pow(k, 0.72));
  return { color, alpha: Math.max(0, alpha) };
}

/** Point-light intensity of the blast, 0..1. Instant peak, a couple of flickers, then dark. */
export function blastLight(t, duration = 0.34) {
  if (!(t >= 0) || t >= duration) return 0;
  const k = 1 - t / duration;
  const flicker = 0.86 + 0.14 * Math.sin(t * 74 + 1.7);
  return clamp01(k * k * flicker);
}

/** Radius of the dust ring on the floor: fast at first, then it runs out of push. */
export function ringRadius(t, radius, duration = 0.5) {
  if (!(t >= 0)) return 0;
  const k = clamp01(t / duration);
  const ease = 1 - Math.pow(1 - k, 3);
  return radius * 2.4 * ease;
}

/** How much of the particle budget a phone gets. Low-end devices get a thinner blast, not a broken one. */
export const TIER_DENSITY = Object.freeze({ low: 0.45, medium: 0.72, high: 1 });

const BASE_COUNT = { fire: 72, smoke: 30, sparks: 26 };

/**
 * Build the plan for one explosion.
 * @param {{radius?: number, tier?: string, seed?: number}} options
 */
export function blastPlan({ radius = 6, tier = 'medium', seed = 1 } = {}) {
  const rng = seeded(seed);
  const scale = Math.min(1.8, Math.max(0.6, (Number(radius) || 6) / 6));
  const density = TIER_DENSITY[tier] ?? TIER_DENSITY.medium;
  const count = (kind) => Math.max(4, Math.round(BASE_COUNT[kind] * density * (0.7 + 0.4 * scale)));
  const unitSphere = () => {
    // cosine-ish distribution, biased upward: debris goes up and out, not into the floor
    const z = rng() * 2 - 1;
    const a = rng() * Math.PI * 2;
    const r = Math.sqrt(Math.max(0, 1 - z * z));
    return { x: r * Math.cos(a), y: Math.abs(z) * 0.9 + 0.12, z: r * Math.sin(a) };
  };

  const fire = [];
  for (let i = 0, n = count('fire'); i < n; i++) {
    const dir = unitSphere();
    const life = lerp(0.42, 0.92, rng()) * (0.85 + 0.25 * scale);
    fire.push({
      dir,
      speed: lerp(2.6, 8.6, rng()) * scale,
      life,
      size: lerp(0.4, 1.2, rng()) * scale,
      rise: lerp(1.4, 3.6, rng()) * scale,
      swirl: lerp(0.15, 0.75, rng()) * scale,
      phase: rng() * Math.PI * 2,
      delay: rng() * 0.06,
    });
  }

  const smoke = [];
  for (let i = 0, n = count('smoke'); i < n; i++) {
    const dir = unitSphere();
    const life = lerp(1.5, 3.4, rng()) * (0.85 + 0.3 * scale);
    smoke.push({
      dir,
      speed: lerp(1.0, 3.2, rng()) * scale,
      life,
      size: lerp(0.8, 1.6, rng()) * scale,
      rise: lerp(2.2, 5.2, rng()) * scale,
      swirl: lerp(0.4, 1.5, rng()) * scale,
      phase: rng() * Math.PI * 2,
      delay: lerp(0.04, 0.3, rng()),
    });
  }

  const sparks = [];
  for (let i = 0, n = count('sparks'); i < n; i++) {
    const dir = unitSphere();
    sparks.push({
      dir,
      speed: lerp(9, 20, rng()) * Math.min(1.4, scale),
      life: lerp(0.35, 0.95, rng()),
      size: lerp(0.045, 0.11, rng()) * Math.max(0.8, scale),
      gravity: 15,
      phase: rng() * Math.PI * 2,
      delay: rng() * 0.04,
    });
  }

  return {
    radius: Number(radius) || 6,
    scale,
    density,
    fire,
    smoke,
    sparks,
    light: { duration: 0.34, intensity: 70 * scale },
    ring: { radius: (Number(radius) || 6) * 0.55, duration: 0.5 },
    flash: { size: 2.1 * scale, duration: 0.12 },
  };
}

const out = { x: 0, y: 0, z: 0, size: 0, alpha: 0, live: false, color: [1, 1, 1] };

/**
 * Where one particle is at time `t` (seconds since detonation) — analytic, so it costs the same
 * whether it is the first frame or the last and never accumulates drift.
 * Returns null while the particle is still waiting for its `delay` or after it has died.
 */
export function particleState(p, t) {
  const start = p.delay || 0;
  const life = p.life || 0.5;
  const age = t - start;
  if (!(age >= 0) || age > life) return null;
  const k = age / life;
  // Outward travel decelerates (air drag): 1-(1-k)² reaches ~75 % of the distance by half life.
  const travel = (p.speed || 0) * life * (1 - Math.pow(1 - k, 2));
  const rise = (p.rise || 0) * life * k * k;
  const swirl = (p.swirl || 0) * Math.sin(p.phase + age * 6.5) * k;
  const gravity = p.gravity ? -0.5 * p.gravity * age * age : 0;
  out.x = (p.dir?.x || 0) * travel + swirl;
  out.y = (p.dir?.y || 0) * travel + rise + gravity;
  out.z = (p.dir?.z || 0) * travel + swirl * 0.6;
  out.live = true;
  return out;
}

/** Colour, size and opacity of a burning ember / smoke puff / spark at normalised age k. */
export function particleLook(kind, p, k) {
  const kk = clamp01(k);
  if (kind === 'fire') {
    return { color: fireRamp(kk), size: p.size * (0.55 + 1.75 * kk), alpha: Math.pow(1 - kk, 1.25) * 0.95 };
  }
  if (kind === 'smoke') {
    const { color, alpha } = smokeRamp(kk);
    return { color, size: p.size * (0.8 + 2.6 * kk), alpha };
  }
  // spark: bright and tight, cools to orange as it fades
  const hot = 1 - kk;
  return {
    color: [0.65 + 0.35 * hot, 0.34 + 0.52 * hot, 0.12 + 0.3 * hot],
    size: p.size * (0.7 + 0.5 * kk),
    alpha: Math.pow(1 - kk, 0.8),
  };
}

/**
 * Soft billowing sprite used by every particle: radial falloff multiplied by value noise, so a puff
 * has structure instead of being a perfect circle. Returns one byte of alpha per pixel.
 */
export function spriteAlpha(size = 64, seed = 7) {
  const n = Math.max(8, Math.floor(size));
  const data = new Uint8Array(n * n);
  const rng = seeded(seed);
  const grid = 8;
  const lattice = new Float32Array((grid + 1) * (grid + 1));
  for (let i = 0; i < lattice.length; i++) lattice[i] = rng();
  const sample = (x, y) => {
    const fx = (x / (n - 1)) * grid;
    const fy = (y / (n - 1)) * grid;
    const x0 = Math.floor(fx), y0 = Math.floor(fy);
    const tx = fx - x0, ty = fy - y0;
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const at = (gx, gy) => lattice[Math.min(grid, gy) * (grid + 1) + Math.min(grid, gx)];
    const top = lerp(at(x0, y0), at(x0 + 1, y0), sx);
    const bottom = lerp(at(x0, y0 + 1), at(x0 + 1, y0 + 1), sx);
    return lerp(top, bottom, sy);
  };
  const half = (n - 1) / 2;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const dx = (x - half) / half, dy = (y - half) / half;
      const r = Math.sqrt(dx * dx + dy * dy);
      const falloff = Math.max(0, 1 - r);
      const noise = 0.55 + 0.75 * (sample(x, y) * 0.7 + sample(x * 0.5 + 3, y * 0.5 + 5) * 0.3);
      data[y * n + x] = Math.round(255 * clamp01(Math.pow(falloff, 1.35) * noise));
    }
  }
  return data;
}

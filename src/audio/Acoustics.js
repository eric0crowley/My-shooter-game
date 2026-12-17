// AAA-P1-6: Dynamic acoustic reverb zoning (open field / urban alley / indoor room / metro tunnel).
// Pure math + collider enclosure probe so it is 100% testable without WebAudio.

const clamp01 = (v) => (!Number.isFinite(v) ? 0 : v < 0 ? 0 : v > 1 ? 1 : v);

export const ACOUSTIC_PRESETS = Object.freeze({
  open: Object.freeze({
    zoneType: 'open',
    indoor: 0.05,
    reverbGain: 0.06,
    toneHz: 1800,
    slapDelay: 0.12,
    slapGain: 0.04,
  }),
  alley: Object.freeze({
    zoneType: 'alley',
    indoor: 0.52,
    reverbGain: 0.30,
    toneHz: 3200,
    slapDelay: 0.055,
    slapGain: 0.14,
  }),
  indoor: Object.freeze({
    zoneType: 'indoor',
    indoor: 0.86,
    reverbGain: 0.52,
    toneHz: 2400,
    slapDelay: 0.032,
    slapGain: 0.18,
  }),
  tunnel: Object.freeze({
    zoneType: 'tunnel',
    indoor: 0.96,
    reverbGain: 0.66,
    toneHz: 4600,
    slapDelay: 0.042,
    slapGain: 0.25,
  }),
});

/**
 * Inspect nearby world AABB colliders around `position` to detect walls flanking >= 2 sides
 * or an overhead roof slab (`minY > eyeY` and `maxY > eyeY`).
 */
export function probeEnclosure(position, colliders = [], { wallReach = 4.6, eyeOffset = 1.6 } = {}) {
  if (!position || !Array.isArray(colliders) || !colliders.length) {
    return { roofed: false, sideWalls: 0, factor: 0 };
  }
  const px = position.x || 0;
  const py = position.y || 0;
  const pz = position.z || 0;
  let posX = false;
  let negX = false;
  let posZ = false;
  let negZ = false;
  let roofed = false;

  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (!c) continue;
    const minY = Number.isFinite(c.minY) ? c.minY : 0;
    const maxY = Number.isFinite(c.maxY) ? c.maxY : 4;

    if (minY >= py + 0.3 && maxY >= py + 0.4 && px >= c.minX && px <= c.maxX && pz >= c.minZ && pz <= c.maxZ) {
      roofed = true;
    }

    if (maxY < py + 0.4 || minY > py + eyeOffset + 0.5) continue;
    if (pz >= c.minZ - 0.6 && pz <= c.maxZ + 0.6) {
      const dRight = c.minX - px;
      const dLeft = px - c.maxX;
      if (dRight >= 0 && dRight <= wallReach) posX = true;
      if (dLeft >= 0 && dLeft <= wallReach) negX = true;
    }
    if (px >= c.minX - 0.6 && px <= c.maxX + 0.6) {
      const dFront = c.minZ - pz;
      const dBack = pz - c.maxZ;
      if (dFront >= 0 && dFront <= wallReach) posZ = true;
      if (dBack >= 0 && dBack <= wallReach) negZ = true;
    }
  }

  const sideWalls = (posX ? 1 : 0) + (negX ? 1 : 0) + (posZ ? 1 : 0) + (negZ ? 1 : 0);
  const factor = clamp01((roofed ? 0.65 : 0) + sideWalls * 0.16);
  return { roofed, sideWalls, factor };
}

/**
 * Resolve dynamic acoustic preset from map, zone name, and nearby geometry.
 */
export function resolveAcousticZone({ mapId = '', zoneName = '', position = null, colliders = null, forcedIndoor = null } = {}) {
  if (Number.isFinite(forcedIndoor)) {
    const ind = clamp01(forcedIndoor);
    return {
      ...(ind > 0.75 ? ACOUSTIC_PRESETS.indoor : ind > 0.3 ? ACOUSTIC_PRESETS.alley : ACOUSTIC_PRESETS.open),
      indoor: ind,
      reverbGain: 0.05 + ind * 0.52,
    };
  }

  const z = String(zoneName || '');
  const enc = probeEnclosure(position, colliders);

  if (mapId === 'metro' || /تونل|ریل|سکو|زیرگذر|مترو/.test(z)) {
    const base = ACOUSTIC_PRESETS.tunnel;
    const ind = Math.max(0.84, Math.min(1, base.indoor - (enc.roofed ? 0 : 0.06)));
    return { ...base, indoor: ind };
  }

  if (/سرپوشیده|تیمچه|دالان|سردر|انبار|تالار|کاخ|مسجد|کتابخانه|بیمارستان|شهرداری|خانه|کلبه/.test(z) || enc.roofed) {
    return { ...ACOUSTIC_PRESETS.indoor };
  }

  if (/سایه|ایوان|حیاط|کوچه/.test(z) || enc.sideWalls >= 2) {
    const alley = ACOUSTIC_PRESETS.alley;
    const ind = Math.max(alley.indoor, enc.factor);
    return {
      ...alley,
      indoor: ind,
      reverbGain: 0.18 + ind * 0.34,
    };
  }

  return { ...ACOUSTIC_PRESETS.open };
}

const IR_ZONE_SPECS = Object.freeze({
  open: Object.freeze({ duration: 0.95, decay: 5.2, damp: 0.42, earlyGain: 0.25, taps: [0.028, 0.047, 0.081, 0.125] }),
  alley: Object.freeze({ duration: 1.35, decay: 3.6, damp: 0.28, earlyGain: 0.55, taps: [0.018, 0.036, 0.055, 0.079, 0.112] }),
  indoor: Object.freeze({ duration: 1.25, decay: 3.8, damp: 0.34, earlyGain: 0.68, taps: [0.008, 0.015, 0.023, 0.032, 0.048, 0.067] }),
  tunnel: Object.freeze({ duration: 1.85, decay: 2.35, damp: 0.16, earlyGain: 0.78, taps: [0.012, 0.024, 0.042, 0.064, 0.091, 0.128, 0.172] }),
});

/**
 * Clean-room seeded stereo Impulse Response generator (MIT/CC0 pattern from synth-ir.js).
 * Generates discrete early wall reflections + frequency-damped diffuse tail per acoustic zone.
 */
export function buildProceduralImpulseData(sampleRate = 44100, zoneType = 'alley') {
  const sr = Number.isFinite(sampleRate) && sampleRate >= 8000 ? sampleRate : 44100;
  const spec = IR_ZONE_SPECS[zoneType] || IR_ZONE_SPECS.alley;
  const length = Math.max(256, Math.floor(sr * spec.duration));
  const left = new Float32Array(length);
  const right = new Float32Array(length);

  let seed = (zoneType.charCodeAt(0) * 1664525 + 1013904223) >>> 0;
  const rand = () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const attackSamples = Math.max(1, Math.floor(sr * 0.008));
  let lpL = 0;
  let lpR = 0;
  const alpha = clamp01(1 - spec.damp);

  for (let i = 0; i < length; i++) {
    const t = i / length;
    const env = Math.pow(1 - t, spec.decay) * (i < attackSamples ? i / attackSamples : 1);
    const wL = (rand() * 2 - 1) * env;
    const wR = (rand() * 2 - 1) * env;
    lpL += alpha * (wL - lpL);
    lpR += alpha * (wR - lpR);
    left[i] = lpL;
    right[i] = lpR;
  }

  for (let k = 0; k < spec.taps.length; k++) {
    const idx = Math.floor(spec.taps[k] * sr);
    if (idx < 0 || idx >= length) continue;
    const sign = (k & 1) ? -1 : 1;
    const tapAmp = spec.earlyGain * Math.pow(0.76, k);
    left[idx] += sign * tapAmp * (k % 2 === 0 ? 1.0 : 0.72);
    const rIdx = Math.min(length - 1, idx + ((k & 1) ? 7 : 13));
    right[rIdx] += -sign * tapAmp * (k % 2 === 1 ? 1.0 : 0.72);
  }

  let peak = 1e-6;
  for (let i = 0; i < length; i++) {
    const a = Math.abs(left[i]);
    const b = Math.abs(right[i]);
    if (a > peak) peak = a;
    if (b > peak) peak = b;
  }
  const scale = 0.42 / peak;
  for (let i = 0; i < length; i++) {
    left[i] *= scale;
    right[i] *= scale;
  }
  return { channels: [left, right], length, duration: spec.duration, zoneType };
}

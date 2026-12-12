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

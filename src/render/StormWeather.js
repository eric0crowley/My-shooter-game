import * as THREE from 'three';

// Lightweight, WebGL2-safe storm rain + lightning envelope (no extra render pass).
// Single LineSegments draw call on medium/high when storm is active; completely
// disabled (0 draws, 0 vertex updates) on 'low' or non-storm moods.

export const RAIN_TIERS = Object.freeze({
  low: { count: 0, opacity: 0 },
  medium: { count: 160, opacity: 0.42 },
  high: { count: 320, opacity: 0.48 },
});

function hash01(n, salt = 0) {
  const s = Math.sin(n * 127.1 + salt * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function wrapAround(value, center, span) {
  const half = span * 0.5;
  let d = (value - center) % span;
  if (d > half) d -= span;
  if (d < -half) d += span;
  return center + d;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function createStormWeather(scene, {
  tier = 'medium',
  radius = 16,
  height = 12,
  reduceMotion = false,
  reduceFlash = false,
  onThunder = null,
  seed = 109,
} = {}) {
  const capacity = RAIN_TIERS.high.count;
  const safeRadius = Number.isFinite(radius) && radius > 2 ? radius : 16;
  const safeHeight = Number.isFinite(height) && height > 2 ? height : 12;
  const spanXZ = safeRadius * 2;

  const baseXZ = new Float32Array(capacity * 2);
  const baseY = new Float32Array(capacity);
  const speedScale = new Float32Array(capacity);
  const positions = new Float32Array(capacity * 6);

  for (let i = 0; i < capacity; i++) {
    const x = (hash01(i, seed) * 2 - 1) * safeRadius;
    const y = hash01(i, seed + 3) * safeHeight;
    const z = (hash01(i, seed + 7) * 2 - 1) * safeRadius;
    baseXZ[i * 2] = x;
    baseXZ[i * 2 + 1] = z;
    baseY[i] = y;
    speedScale[i] = 0.82 + hash01(i, seed + 13) * 0.36;

    const p = i * 6;
    positions[p] = x;
    positions[p + 1] = y;
    positions[p + 2] = z;
    positions[p + 3] = x - 0.14;
    positions[p + 4] = y - 0.85;
    positions[p + 5] = z - 0.08;
  }

  const geometry = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  geometry.setAttribute('position', posAttr);

  let currentTier = RAIN_TIERS[tier] ? tier : 'medium';
  const tierCfg = RAIN_TIERS[currentTier];
  const material = new THREE.LineBasicMaterial({
    color: 0xcfe0ee,
    transparent: true,
    opacity: tierCfg.opacity || RAIN_TIERS.medium.opacity,
    depthWrite: false,
  });

  const lines = new THREE.LineSegments(geometry, material);
  lines.name = 'storm-rain';
  lines.frustumCulled = false;
  lines.matrixAutoUpdate = false;
  lines.visible = false;
  geometry.setDrawRange(0, 0);
  scene?.add?.(lines);

  let stormActive = false;
  let indoor = 0;
  let motionReduced = reduceMotion === true;
  let flashReduced = reduceFlash === true;
  let clock = 0;
  let flashTimer = 0;
  let flashIntensity = 0;
  let strikeIndex = 0;
  let nextStrikeIn = 4.5;

  const syncVisibility = () => {
    const cfg = RAIN_TIERS[currentTier] || RAIN_TIERS.medium;
    const show = stormActive && cfg.count > 0 && indoor < 0.78;
    lines.visible = show;
    geometry.setDrawRange(0, show ? cfg.count * 2 : 0);
    if (cfg.opacity > 0) material.opacity = cfg.opacity * (1 - indoor * 0.55);
  };

  const setTier = (nextTier) => {
    currentTier = RAIN_TIERS[nextTier] ? nextTier : 'medium';
    syncVisibility();
  };

  const setStorm = (active) => {
    const next = active === true;
    if (next && !stormActive) {
      nextStrikeIn = 2.8 + hash01(strikeIndex + 1, seed + 31) * 4.2;
    } else if (!next) {
      flashTimer = 0;
      flashIntensity = 0;
    }
    stormActive = next;
    syncVisibility();
  };

  const setIndoor = (level) => {
    indoor = clamp(Number(level) || 0, 0, 1);
    syncVisibility();
  };

  const setAccessibility = ({ reduceMotion: rm, reduceFlash: rf } = {}) => {
    if (typeof rm === 'boolean') motionReduced = rm;
    if (typeof rf === 'boolean') flashReduced = rf;
    if (motionReduced || flashReduced) {
      flashIntensity = 0;
      flashTimer = 0;
    }
  };

  const triggerLightning = () => {
    strikeIndex++;
    nextStrikeIn = 7.0 + hash01(strikeIndex, seed + 41) * 10.5;
    if (!motionReduced && !flashReduced) {
      flashTimer = 0.42;
      flashIntensity = 1.0;
    } else {
      flashTimer = 0;
      flashIntensity = 0;
    }
    onThunder?.(0.35 + hash01(strikeIndex, seed + 47) * 0.65);
  };

  const update = (dt, centerPos, opts = null) => {
    if (opts) {
      if (typeof opts.stormActive === 'boolean') setStorm(opts.stormActive);
      if (opts.indoor !== undefined) setIndoor(opts.indoor);
      if (opts.reduceMotion !== undefined || opts.reduceFlash !== undefined) {
        setAccessibility(opts);
      }
    }

    const rawDt = dt || 0;
    const step = rawDt > 0 ? Math.min(0.25, rawDt) : 0;
    if (!stormActive || step <= 0) {
      flashIntensity = 0;
      return flashIntensity;
    }

    clock += Math.min(0.05, step);
    if (clock > 10000) clock %= 10000;

    // Lightning countdown & bounded double-flicker decay envelope
    if (indoor < 0.78) {
      nextStrikeIn -= step;
      if (nextStrikeIn <= 0) {
        triggerLightning();
      }
    }

    if (flashTimer > 0 && !motionReduced && !flashReduced) {
      flashTimer = Math.max(0, flashTimer - step);
      const u = 1 - flashTimer / 0.42;
      // Primary bolt peak (0..0.25) + secondary flicker (0.45..0.7)
      const p1 = Math.max(0, 1 - u * 4.2);
      const p2 = u > 0.35 && u < 0.75 ? Math.sin(((u - 0.35) / 0.4) * Math.PI) * 0.62 : 0;
      flashIntensity = clamp(Math.max(p1, p2) * (1 - indoor * 0.7), 0, 1);
    } else {
      flashIntensity = 0;
    }

    const cfg = RAIN_TIERS[currentTier] || RAIN_TIERS.medium;
    if (!lines.visible || cfg.count <= 0) return flashIntensity;

    const cx = centerPos?.x || 0;
    const cz = centerPos?.z || 0;
    const cy = centerPos?.y || 1.7;
    const fallSpeed = motionReduced ? 10.5 : 19.5;
    const driftX = motionReduced ? -1.4 : -3.4;
    const driftZ = motionReduced ? -0.7 : -1.6;
    const lenY = motionReduced ? 0.55 : 0.92;
    const lenX = motionReduced ? -0.07 : -0.16;
    const lenZ = motionReduced ? -0.04 : -0.08;
    const minY = cy - 2.0;

    for (let i = 0; i < cfg.count; i++) {
      const s = speedScale[i];
      const wx = wrapAround(baseXZ[i * 2] + clock * driftX * s, cx, spanXZ);
      const wz = wrapAround(baseXZ[i * 2 + 1] + clock * driftZ * s, cz, spanXZ);
      const rawY = baseY[i] - clock * fallSpeed * s;
      const wy = minY + ((rawY % safeHeight) + safeHeight) % safeHeight;

      const p = i * 6;
      positions[p] = wx;
      positions[p + 1] = wy;
      positions[p + 2] = wz;
      positions[p + 3] = wx + lenX;
      positions[p + 4] = wy - lenY;
      positions[p + 5] = wz + lenZ;
    }
    posAttr.needsUpdate = true;
    return flashIntensity;
  };

  const dispose = () => {
    lines.parent?.remove(lines);
    geometry.dispose();
    material.dispose();
  };

  return {
    lines,
    setTier,
    setStorm,
    setIndoor,
    setAccessibility,
    triggerLightning,
    update,
    dispose,
    getFlashIntensity: () => flashIntensity,
    isActive: () => stormActive && lines.visible,
    getTier: () => currentTier,
    getState: () => ({
      tier: currentTier,
      stormActive,
      visible: lines.visible,
      drawCount: geometry.drawRange.count,
      flashIntensity,
      motionReduced,
      flashReduced,
      indoor,
    }),
  };
}

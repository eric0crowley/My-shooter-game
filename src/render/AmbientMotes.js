import * as THREE from 'three';

// Lightweight, WebGL-safe floating ambient motes (pollen / dust / sunlit spores).
// Single THREE.Points draw call, zero-allocation wrap-around in update(), and
// graphicsTier scaling (disabled on 'low').

export const MOTE_TIERS = Object.freeze({
  low: { count: 0, size: 0 },
  medium: { count: 90, size: 0.22 },
  high: { count: 180, size: 0.25 },
});

function hash01(n, salt = 0) {
  const s = Math.sin(n * 127.1 + salt * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function createSoftMoteTexture() {
  if (typeof document === 'undefined' || !document.createElement) return null;
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 32;
  const ctx = canvas.getContext?.('2d', { willReadFrequently: true });
  if (!ctx || typeof ctx.createRadialGradient !== 'function') return null;
  const grad = ctx.createRadialGradient(16, 16, 1, 16, 16, 15);
  if (!grad || typeof grad.addColorStop !== 'function') return null;
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.35, 'rgba(255, 255, 255, 0.72)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 32, 32);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function wrapAround(value, center, span) {
  const half = span * 0.5;
  let d = (value - center) % span;
  if (d > half) d -= span;
  if (d < -half) d += span;
  return center + d;
}

/**
 * Create drifting ambient dust/pollen motes surrounding the camera/player.
 */
export function createAmbientMotes(scene, {
  tier = 'medium',
  color = 0xdfee9a,
  radius = 22,
  height = 4.5,
  windSpeed = 1.35,
  opacity = 0.62,
  seed = 71,
} = {}) {
  const capacity = MOTE_TIERS.high.count;
  const safeRadius = Number.isFinite(radius) && radius > 0 ? radius : 20;
  const safeHeight = Number.isFinite(height) && height > 0 ? height : 4;
  const spanXZ = safeRadius * 2;

  const baseOffsets = new Float32Array(capacity * 3);
  const positions = new Float32Array(capacity * 3);
  const phases = new Float32Array(capacity);

  for (let i = 0; i < capacity; i++) {
    const x = (hash01(i, seed) * 2 - 1) * safeRadius;
    const y = 0.2 + hash01(i, seed + 5) * safeHeight;
    const z = (hash01(i, seed + 11) * 2 - 1) * safeRadius;
    baseOffsets[i * 3] = x;
    baseOffsets[i * 3 + 1] = y;
    baseOffsets[i * 3 + 2] = z;
    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;
    phases[i] = hash01(i, seed + 17) * Math.PI * 2;
  }

  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  geo.setAttribute('position', posAttr);

  const texture = createSoftMoteTexture();
  const tierCfg = MOTE_TIERS[tier] || MOTE_TIERS.medium;
  const mat = new THREE.PointsMaterial({
    color,
    size: tierCfg.size || MOTE_TIERS.medium.size,
    map: texture,
    transparent: true,
    opacity,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true,
  });

  const points = new THREE.Points(geo, mat);
  points.name = 'ambient-motes';
  points.frustumCulled = false;

  const setTier = (nextTier) => {
    const cfg = MOTE_TIERS[nextTier] || MOTE_TIERS.medium;
    geo.setDrawRange(0, cfg.count);
    points.visible = cfg.count > 0;
    if (cfg.size > 0) mat.size = cfg.size;
  };
  setTier(tier);
  scene.add(points);

  let clock = 0;
  let windScale = 1;
  let driftX = 0;
  let driftZ = 0;

  const setWindScale = (nextScale) => {
    windScale = Number.isFinite(nextScale) && nextScale >= 0 ? nextScale : 1;
  };

  const update = (dt, focusPos = null) => {
    if (!points.visible) return;
    const step = Math.min(0.05, Math.max(0, dt || 0));
    clock += step;
    const speed = windSpeed * windScale;
    driftX += step * speed * 0.85;
    driftZ += step * speed * 0.52;

    const fx = focusPos && Number.isFinite(focusPos.x) ? focusPos.x : 0;
    const fy = focusPos && Number.isFinite(focusPos.y) ? focusPos.y : 0;
    const fz = focusPos && Number.isFinite(focusPos.z) ? focusPos.z : 0;
    const baseY = Math.max(0, fy - 1.2);

    const activeCount = geo.drawRange.count;
    for (let i = 0; i < activeCount; i++) {
      const idx = i * 3;
      const ph = phases[i];
      const rx = baseOffsets[idx] + driftX + Math.sin(clock * 0.9 + ph) * 0.65;
      const rz = baseOffsets[idx + 2] + driftZ + Math.cos(clock * 0.75 + ph) * 0.65;
      const ry = baseY + ((baseOffsets[idx + 1] + Math.sin(clock * 1.3 + ph) * 0.35 + safeHeight) % safeHeight);
      positions[idx] = wrapAround(rx, fx, spanXZ);
      positions[idx + 1] = ry;
      positions[idx + 2] = wrapAround(rz, fz, spanXZ);
    }
    posAttr.needsUpdate = true;
  };

  const dispose = () => {
    scene.remove(points);
    geo.dispose();
    mat.dispose();
    texture?.dispose();
  };

  return { points, capacity, update, setTier, setWindScale, dispose };
}

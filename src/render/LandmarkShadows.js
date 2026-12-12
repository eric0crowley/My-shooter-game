import * as THREE from 'three';

let cachedShadowTex = undefined;

function getShadowTexture() {
  if (cachedShadowTex !== undefined) return cachedShadowTex;
  if (typeof document === 'undefined') {
    cachedShadowTex = null;
    return null;
  }
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx || typeof ctx.createRadialGradient !== 'function') {
      cachedShadowTex = null;
      return null;
    }
    const grad = ctx.createRadialGradient(32, 32, 6, 32, 32, 31);
    if (!grad || typeof grad.addColorStop !== 'function') {
      cachedShadowTex = null;
      return null;
    }
    grad.addColorStop(0, 'rgba(6, 10, 16, 0.88)');
    grad.addColorStop(0.55, 'rgba(6, 10, 16, 0.56)');
    grad.addColorStop(0.85, 'rgba(6, 10, 16, 0.18)');
    grad.addColorStop(1, 'rgba(6, 10, 16, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    cachedShadowTex = tex;
    return tex;
  } catch {
    cachedShadowTex = null;
    return null;
  }
}

/**
 * AAA-P1-4: Single-draw-call instanced ground/contact shadows for large BR maps
 * (`Qayen`, `Island`) on low/medium tiers where dynamic shadow maps are off.
 * Zero shadow-pass cost, no raycast interference, and toggleable on high tier.
 */
export function buildLandmarkShadows(parent, entries, {
  sun = [30, 40, 20],
  opacity = 0.34,
  color = 0x0b1018,
  name = 'landmark-shadows',
} = {}) {
  const list = Array.isArray(entries) ? entries.filter(Boolean) : [];
  const sy = Math.max(8, Number(sun?.[1]) || 40);
  const dx = -(Number(sun?.[0]) || 0) / sy;
  const dz = -(Number(sun?.[2]) || 0) / sy;
  const dirLen = Math.hypot(dx, dz) || 1;
  const sunYaw = Math.atan2(dx, dz);

  const geo = new THREE.PlaneGeometry(1, 1);
  geo.rotateX(-Math.PI / 2);
  const tex = getShadowTexture();
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    color: tex ? 0xffffff : color,
    transparent: true,
    opacity: tex ? opacity : opacity * 0.72,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    toneMapped: false,
  });

  const count = Math.max(1, list.length);
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.name = name;
  mesh.count = list.length;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.renderOrder = 1;
  mesh.raycast = () => {};
  mesh.userData.noBatch = true;
  mesh.matrixAutoUpdate = false;

  const obj = new THREE.Object3D();
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    const baseY = Number(e.baseY) || 0;
    const h = Math.max(1, Number(e.h) || 4);
    const w = Math.max(0.8, Number(e.w) || 2);
    const d = Math.max(0.8, Number(e.d) || 2);
    const shift = Math.min(h * (e.reach ?? 0.38), e.maxShift ?? 7.5);
    const cx = e.x + dx * shift * 0.52;
    const cz = e.z + dz * shift * 0.52;
    if (e.directional) {
      const span = Math.max(w, d) * 0.95 + dirLen * shift * 0.95;
      const width = Math.min(w, d) * 1.15 + (e.pad ?? 0.9);
      obj.rotation.set(0, sunYaw, 0);
      obj.scale.set(width, 1, span);
    } else {
      obj.rotation.set(0, 0, 0);
      obj.scale.set(w + Math.abs(dx) * shift * 0.75 + (e.pad ?? 1.2), 1, d + Math.abs(dz) * shift * 0.75 + (e.pad ?? 1.2));
    }
    obj.position.set(cx, baseY + (e.lift ?? 0.029), cz);
    obj.updateMatrix();
    mesh.setMatrixAt(i, obj.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  parent.add(mesh);
  return mesh;
}

import * as THREE from 'three';
import { createGltfLoader } from '../core/GltfLoader.js';

// v1.5 Sketchfab props (public/third-party/sketchfab, CC BY 4.0 — see NOTICE.md).
// Every model is loaded once, normalised (bottom-centre pivot, fitted to a
// target size in metres) and drawn as ONE InstancedMesh per source mesh, so
// any number of placements costs the same draw calls. Materials are rebuilt as
// plain MeshStandardMaterial (the Sketchfab exports use specular / physical
// extensions — too heavy for mid phones), blended foliage becomes alpha-tested.

export const SKETCHFAB_DIR = 'third-party/sketchfab/';

/** Cheap standard material from whatever the glTF importer produced. */
export function simplifyMaterial(src) {
  const m = new THREE.MeshStandardMaterial({
    name: src.name,
    color: src.color ? src.color.clone() : new THREE.Color(0xffffff),
    map: src.map || null,
    normalMap: src.normalMap || null,
    roughnessMap: src.roughnessMap || null,
    metalnessMap: src.metalnessMap || null,
    roughness: src.roughness ?? .8,
    metalness: Math.min(src.metalness ?? 0, .4),
    side: src.side ?? THREE.FrontSide,
  });
  if (src.transparent || src.alphaTest > 0) { m.alphaTest = .5; m.transparent = false; }
  if (m.normalMap && src.normalScale) m.normalScale.copy(src.normalScale);
  return m;
}

/** Matrix that puts the model's bottom centre at the origin and fits it: fit = ['x'|'y'|'z'|'max', metres] or a number (uniform scale). */
export function normaliseMatrix(box, fit) {
  const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  let s = 1;
  if (typeof fit === 'number') s = fit;
  else if (Array.isArray(fit)) {
    const [axis, metres] = fit;
    const d = axis === 'max' ? Math.max(size.x, size.z) : size[axis];
    s = d > 0 ? metres / d : 1;
  }
  return new THREE.Matrix4().makeScale(s, s, s).multiply(new THREE.Matrix4().makeTranslation(-c.x, -box.min.y, -c.z));
}

/**
 * Instance a loaded glTF scene at placements [{ x, y, z, rotY, scale? }].
 * Returns the created meshes (one per source mesh).
 */
export function instanceModel(parent, model, placements, { fit = 1, castShadow = true, receiveShadow = true, tint = null, name = 'model' } = {}) {
  if (!placements.length) return [];
  model.updateMatrixWorld(true);
  const norm = normaliseMatrix(new THREE.Box3().setFromObject(model), fit);
  const o = new THREE.Object3D(), m = new THREE.Matrix4(), out = [], cache = new Map();
  model.traverse((mesh) => {
    if (!mesh.isMesh) return;
    const src = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    if (!cache.has(src)) { const sm = simplifyMaterial(src); if (tint) sm.color.multiply(new THREE.Color(tint)); cache.set(src, sm); }
    const inst = new THREE.InstancedMesh(mesh.geometry, cache.get(src), placements.length);
    placements.forEach((p, i) => {
      o.position.set(p.x, p.y || 0, p.z); o.rotation.set(0, p.rotY || 0, 0); o.scale.setScalar(p.scale || 1); o.updateMatrix();
      m.multiplyMatrices(o.matrix, norm).multiply(mesh.matrixWorld); inst.setMatrixAt(i, m);
    });
    if (castShadow) {
      mesh.geometry.computeBoundingBox?.();
      const bb = mesh.geometry.boundingBox;
      const sz = bb ? bb.getSize(new THREE.Vector3()) : null;
      inst.userData._shadowVol = sz ? sz.x * sz.y * sz.z : 0;
    }
    inst.name = name; inst.castShadow = castShadow; inst.receiveShadow = receiveShadow;
    inst.computeBoundingSphere(); inst.matrixAutoUpdate = false; inst.updateMatrix();
    parent.add(inst); out.push(inst);
  });
  if (castShadow && out.length > 2) {
    const sorted = [...out].sort((a, b) => (b.userData._shadowVol || 0) - (a.userData._shadowVol || 0));
    for (let i = 2; i < sorted.length; i++) sorted[i].castShadow = false;
  }
  return out;
}

/**
 * Load several Sketchfab props. specs: { key: { file, fit, placements, castShadow?, tint?, fallback?() } }.
 * Without an assetUrl (tests) or when a file fails, the spec's fallback() builds a box stand-in.
 * Resolves to { key: meshes[] | 'fallback' }.
 */
export function loadModelProps(parent, assetUrl, specs) {
  const loader = assetUrl ? createGltfLoader() : null;
  const entries = Object.entries(specs).filter(([, s]) => s.placements.length);
  return Promise.all(entries.map(([key, s]) => {
    const fallback = () => { s.fallback?.(); return [key, 'fallback']; };
    if (!loader) return Promise.resolve(fallback());
    return loader.loadAsync(assetUrl(SKETCHFAB_DIR + s.file))
      .then(g => [key, instanceModel(parent, g.scene, s.placements, { ...s, name: key })])
      .catch((error) => { console.warn(`Sketchfab prop ${key} fallback.`, error); return fallback(); });
  })).then(Object.fromEntries);
}

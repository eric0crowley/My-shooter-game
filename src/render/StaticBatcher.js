import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// v0.9 mobile: draw calls, not triangles, are what hurt Adreno 6xx-class
// GPUs most. Static world meshes that share a material (walls, trims,
// container ribs, kerbs…) are merged into one mesh per material + shadow
// flags. Gameplay never touches these meshes: bullets and movement use the
// AABB collider list, so merging is purely visual.
//
// Eligible: plain THREE.Mesh (not Instanced/Skinned/Points/Lines), no
// children, visible, a single material, not flagged userData.noBatch, whose
// parent is the scene itself or a Group flagged userData.batchable.

const _rel = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();

function eligible(o, root) {
  if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh) return false;
  if (!o.visible || o.children.length || Array.isArray(o.material) || !o.material) return false;
  if (o.userData.noBatch || o.userData.enemy || o.morphTargetInfluences) return false;
  const p = o.parent;
  if (!p) return false;
  if (p !== root && !p.userData.batchable) return false;
  for (let a = p; a && a !== root; a = a.parent) if (!a.visible || a.userData.enemy) return false;
  return true;
}

function normalise(geo, keep) {
  for (const name of Object.keys(geo.attributes)) if (!keep.has(name)) geo.deleteAttribute(name);
  for (const name of keep) {
    if (geo.attributes[name]) continue;
    const size = keep.sizes?.get(name) || (name === 'uv' || name.startsWith('uv') ? 2 : name === 'aWear' ? 1 : name === 'tangent' ? 4 : 3);
    const arr = new Float32Array(geo.attributes.position.count * size);
    if (name === 'color') arr.fill(1);
    geo.setAttribute(name, new THREE.BufferAttribute(arr, size));
  }
  for (const name of Object.keys(geo.attributes)) {
    const a = geo.attributes[name];
    if (a.isInterleavedBufferAttribute || a.normalized || !(a.array instanceof Float32Array)) {
      const n = a.count, out = new Float32Array(n * a.itemSize);
      // Three r160 exposes component-specific getters on both interleaved and
      // ordinary attributes; they also de-normalize integer attributes.
      const getters = ['getX', 'getY', 'getZ', 'getW'];
      if (a.itemSize > getters.length) throw new Error(`Unsupported attribute size: ${a.itemSize}`);
      for (let i = 0; i < n; i++) for (let c = 0; c < a.itemSize; c++) out[i * a.itemSize + c] = a[getters[c]](i);
      geo.setAttribute(name, new THREE.BufferAttribute(out, a.itemSize));
    }
  }
  if (!geo.index) geo.setIndex([...Array(geo.attributes.position.count).keys()]);
  for (const k of Object.keys(geo.morphAttributes)) delete geo.morphAttributes[k];
  geo.clearGroups();
  return geo;
}

const FLOAT_ATTRS = /^(position|normal|uv\d?|color|tangent|aWear)$/;
function keepSet(list) {
  const keep = new Set(['position', 'normal']); keep.sizes = new Map();
  for (const m of list) for (const [name, a] of Object.entries(m.geometry.attributes)) {
    if (FLOAT_ATTRS.test(name)) { keep.add(name); keep.sizes.set(name, a.itemSize); }
  }
  if (!keep.has('uv')) { keep.add('uv'); keep.sizes.set('uv', 2); }
  return keep;
}

/** Returns { before, after } draw counts for the merged set. */
export function batchStaticMeshes(root, { minGroup = 2, accept = null, created = null } = {}) {
  root.updateMatrixWorld(true);
  const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const buckets = new Map();
  root.traverse((o) => {
    if (accept ? !accept(o) : !eligible(o, root)) return;
    // Bucket by scale too: shaders that use object-space position (weapon
    // skins) keep their pattern density because the merged mesh adopts the
    // first part's transform.
    _rel.multiplyMatrices(rootInv, o.matrixWorld).decompose(_p, _q, _s);
    const sk = [_s.x, _s.y, _s.z].map(v => v.toPrecision(3)).join(',');
    const key = `${o.material.uuid}|${o.castShadow ? 1 : 0}${o.receiveShadow ? 1 : 0}|${o.renderOrder}|${sk}|${o.material.side}`;
    const list = buckets.get(key) || [];
    list.push(o); buckets.set(key, list);
  });
  let before = 0, after = 0;
  for (const list of buckets.values()) {
    if (list.length < minGroup) continue;
    const keep = keepSet(list);
    const base = new THREE.Matrix4().multiplyMatrices(rootInv, list[0].matrixWorld);
    const baseInv = base.clone().invert();
    const geos = list.map((m) => {
      const g = normalise(m.geometry.clone(), keep);
      g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(baseInv, new THREE.Matrix4().multiplyMatrices(rootInv, m.matrixWorld)));
      return g;
    });
    const merged = mergeGeometries(geos, false);
    if (!merged) continue;
    merged.computeBoundingSphere(); merged.computeBoundingBox();
    const src = list[0];
    const mesh = new THREE.Mesh(merged, src.material);
    mesh.name = 'static:' + (src.name || src.material.name || src.material.type);
    mesh.castShadow = src.castShadow; mesh.receiveShadow = src.receiveShadow;
    mesh.renderOrder = src.renderOrder;
    mesh.userData.batched = list.length;
    base.decompose(mesh.position, mesh.quaternion, mesh.scale);
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    for (const k of ['baseMaterial']) if (src.userData[k]) mesh.userData[k] = src.userData[k];
    root.add(mesh);
    if (created) created.push(merged);
    for (const m of list) { m.parent.remove(m); if (!accept) m.geometry.dispose(); }
    before += list.length; after += 1;
  }
  return { before, after };
}

/** One mesh with baked vertex colours from several (geometry, colour, matrix) parts. */
export function mergeColoured(parts, material) {
  const geos = parts.map(([geometry, color, matrix]) => {
    const g = normalise(geometry.clone(), new Set(['position', 'normal', 'uv']));
    if (matrix) g.applyMatrix4(matrix);
    const c = new THREE.Color(color);
    const n = g.attributes.position.count, arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    return g;
  });
  const merged = mergeGeometries(geos, false);
  merged.computeBoundingSphere();
  material.vertexColors = true;
  return new THREE.Mesh(merged, material);
}

/**
 * Viewmodel variant: merge rigid same-material meshes of a gun+arms model,
 * keeping animated sub-trees (mag / bolt / pump) and muzzle markers apart.
 * Geometry of the shared template is never disposed.
 */
export function mergeRigidModel(root, movingNodes = [], created = []) {
  const moving = new Set(movingNodes.filter(Boolean));
  const accept = (o) => {
    if (!o.isMesh || o.isSkinnedMesh || o.isInstancedMesh || o.isSprite || Array.isArray(o.material) || !o.material) return false;
    if (o.children.length || o.morphTargetInfluences || /muzzle|flash/i.test(o.name || '')) return false;
    if (o.material.transparent || o.material.userData?.animated) return false;
    for (let a = o; a && a !== root; a = a.parent) if (moving.has(a) || !a.visible) return false;
    return true;
  };
  return batchStaticMeshes(root, { accept, created });
}

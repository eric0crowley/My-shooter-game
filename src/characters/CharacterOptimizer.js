// v0.9 — mobile character optimisation (runs once per model at load time).
//
// The UAL soldier ships as 14 skinned primitives with 14 materials: ~15 draw
// calls and 24k triangles per bot. On an Adreno 618 eight bots alone blew the
// whole frame budget. Here we:
//   1. merge every primitive that shares the same textures into one draw group
//      (14 → 3 draw calls); the per-part colour moves into a vertex colour,
//   2. build simplified index buffers (meshoptimizer) for LOD1/LOD2 that share
//      the same vertex buffers (almost no extra memory),
//   3. pick the LOD per actor from its camera distance each frame.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MeshoptSimplifier } from 'meshoptimizer/simplifier';

// geometry → [{ distance, geometry }] (WeakMap: survives SkeletonUtils.clone,
// which shares geometries but JSON-copies userData).
export const LOD_TABLE = new WeakMap();
export const LOD_DISTANCES = [0, 11, 26];
export const LOD_RATIOS = [1, .38, .16];

const ATTRS = ['position', 'normal', 'uv', 'skinIndex', 'skinWeight'];
// v1.1: material names of the UAL soldier ("fabric.ranger" …). Each merged vertex
// keeps its part as a 1-based `partId` so operator skins can recolour per part.
export const OPERATOR_PARTS = ['fabric', 'mask', 'nylon', 'hard', 'metal', 'accent', 'rubber', 'lens', 'strap', 'helmet', 'glove', 'glove_palm', 'glove_shell', 'boot'];
export function partIdOf(material) { return OPERATOR_PARTS.indexOf(String(material?.name || '').split('.')[0]) + 1; }

function groupKey(m) { return `${m.map?.source?.uuid || m.map?.uuid || '-'}|${m.normalMap?.source?.uuid || m.normalMap?.uuid || '-'}`; }

/** Merge sibling SkinnedMeshes that share a skeleton. Returns the merged mesh (or null). */
export function mergeSkinnedParts(root) {
  const parts = [];
  root.traverse((o) => { if (o.isSkinnedMesh && !Array.isArray(o.material)) parts.push(o); });
  if (parts.length < 2) return null;
  const skeleton = parts[0].skeleton;
  if (parts.some(p => p.skeleton !== skeleton || p.parent !== parts[0].parent)) return null;
  const groups = new Map();
  for (const p of parts) {
    const g = p.geometry;
    if (!ATTRS.every(a => g.attributes[a]) || !g.index) return null;
    const geo = new THREE.BufferGeometry();
    for (const a of ATTRS) geo.setAttribute(a, g.attributes[a]);
    geo.setIndex(g.index);
    // Bake the material colour (linear) into a vertex colour.
    const c = p.material.color || new THREE.Color(1, 1, 1);
    const n = g.attributes.position.count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('partId', new THREE.BufferAttribute(new Float32Array(n).fill(partIdOf(p.material)), 1));
    // Bake the part transform if it is not identity.
    p.updateMatrix();
    if (!p.matrix.equals(parts[0].matrix)) geo.applyMatrix4(new THREE.Matrix4().copy(parts[0].matrix).invert().multiply(p.matrix));
    const key = groupKey(p.material);
    if (!groups.has(key)) groups.set(key, { geos: [], mats: [] });
    groups.get(key).geos.push(geo); groups.get(key).mats.push(p.material);
  }
  const merged = [], materials = [];
  for (const { geos, mats } of groups.values()) {
    merged.push(mergeGeometries(geos, false));
    const m = mats[0].clone();
    m.color = new THREE.Color(1, 1, 1);
    m.vertexColors = true;
    m.roughness = mats.reduce((s, x) => s + (x.roughness ?? .8), 0) / mats.length;
    m.metalness = Math.min(.2, mats.reduce((s, x) => s + (x.metalness ?? 0), 0) / mats.length);
    m.name = 'merged:' + mats.map(x => x.name).join('+');
    materials.push(m);
  }
  const geometry = mergeGeometries(merged, true);
  if (!geometry) return null;
  geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  const first = parts[0];
  const mesh = new THREE.SkinnedMesh(geometry, materials);
  mesh.name = first.name + '-merged';
  mesh.position.copy(first.position); mesh.quaternion.copy(first.quaternion); mesh.scale.copy(first.scale);
  mesh.bindMode = first.bindMode;
  mesh.castShadow = first.castShadow; mesh.receiveShadow = first.receiveShadow;
  first.parent.add(mesh);
  mesh.bind(skeleton, first.bindMatrix);
  for (const p of parts) p.parent.remove(p);
  return mesh;
}

/** Build LOD index buffers that share the merged geometry's vertex buffers. */
export function buildLods(geometry, ratios = LOD_RATIOS, distances = LOD_DISTANCES) {
  const levels = [{ distance: 0, geometry }];
  const pos = geometry.attributes.position;
  // getX/Y/Z work on interleaved and normalized attributes in Three r160.
  // Keep the zero-copy path only for packed, non-normalized float triples.
  let positions;
  if (pos.array instanceof Float32Array && !pos.isInterleavedBufferAttribute && !pos.normalized && pos.itemSize === 3) positions = pos.array;
  else {
    positions = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      positions[i * 3] = pos.getX(i);
      positions[i * 3 + 1] = pos.getY(i);
      positions[i * 3 + 2] = pos.getZ(i);
    }
  }
  const index = geometry.index.array;
  const groups = geometry.groups.length ? geometry.groups : [{ start: 0, count: index.length, materialIndex: 0 }];
  for (let l = 1; l < ratios.length; l++) {
    const out = [], newGroups = [];
    for (const g of groups) {
      const src = new Uint32Array(index.subarray(g.start, g.start + g.count));
      const target = Math.max(3, Math.floor((src.length * ratios[l]) / 3) * 3);
      // LOD1 keeps topology; the far LOD2 may ignore it (sloppy) — UV seams
      // otherwise stop the simplifier around 26 %.
      const [res] = l >= 2 && MeshoptSimplifier.simplifySloppy
        ? MeshoptSimplifier.simplifySloppy(src, positions, 3, null, target, .2)
        : MeshoptSimplifier.simplify(src, positions, 3, target, .08, []);
      newGroups.push({ start: out.length, count: res.length, materialIndex: g.materialIndex });
      for (const i of res) out.push(i);
    }
    const lod = new THREE.BufferGeometry();
    for (const [name, attr] of Object.entries(geometry.attributes)) lod.setAttribute(name, attr);
    lod.setIndex(out);
    for (const g of newGroups) lod.addGroup(g.start, g.count, g.materialIndex);
    lod.boundingBox = geometry.boundingBox; lod.boundingSphere = geometry.boundingSphere;
    levels.push({ distance: distances[l], geometry: lod });
  }
  LOD_TABLE.set(geometry, levels);
  return levels;
}

export async function optimizeCharacter(root, { lods = true } = {}) {
  const mesh = mergeSkinnedParts(root);
  if (!mesh) return null;
  if (lods) {
    try { await MeshoptSimplifier.ready; buildLods(mesh.geometry); }
    catch (error) { console.warn('LOD build failed; full detail only.', error); }
  }
  return mesh;
}

const _wp = new THREE.Vector3();
/** Pick LOD for every skinned mesh under `root` (cached per root). Returns triangles drawn. */
export function updateCharacterLod(root, cameraPosition, bias = 1) {
  let meshes = root.__lodMeshes;
  // An empty result is not cached for good: bots start as placeholders and
  // get their rigged model later, so re-scan (cheaply, every 30th call).
  // A child-list signature (count + last child) catches model swaps at once.
  // v1.9.5: two numbers instead of a 'count:lastChildId' string per call per actor per frame.
  const childCount = root.children.length;
  const lastId = root.children[childCount - 1]?.id ?? 0;
  const sigChanged = root.__lodSigCount !== childCount || root.__lodSigLast !== lastId;
  if (meshes && sigChanged) meshes = null;
  if (meshes && !meshes.length && ((root.__lodRetry = (root.__lodRetry || 0) + 1) % 30 === 0)) meshes = null;
  root.__lodSigCount = childCount;
  root.__lodSigLast = lastId;
  if (!meshes) {
    meshes = [];
    root.traverse((o) => { if (o.isMesh) { const base = o.__lodBase || o.geometry; if (LOD_TABLE.has(base)) { o.__lodBase = base; meshes.push(o); } } });
    Object.defineProperty(root, '__lodMeshes', { value: meshes, enumerable: false, writable: true });
  }
  let tris = 0;
  if (!meshes.length) return 0;
  root.getWorldPosition(_wp);
  const d = _wp.distanceTo(cameraPosition) * bias;
  for (const m of meshes) {
    const levels = LOD_TABLE.get(m.__lodBase);
    let pick = levels[0];
    for (const lv of levels) if (d >= lv.distance) pick = lv;
    if (m.geometry !== pick.geometry) m.geometry = pick.geometry;
    tris += pick.geometry.index.count / 3;
  }
  return tris;
}

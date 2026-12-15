import * as THREE from 'three';
import { createGltfLoader } from '../core/GltfLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MeshoptSimplifier } from 'meshoptimizer/simplifier';
import { invalidateColliderBvh } from '../core/ColliderBvh.js';

// Poly Haven (CC0) props that dress the arena edges: a parked car, road
// barriers, dumpsters, utility boxes, a roller-shutter door and clutter.
// Footprints (w × d × h, metres, before rotation) were measured in Blender
// after decimation; colliders are registered synchronously so navigation and
// spawn checks see them before the models finish downloading.
export const PROP_DIR = 'third-party/polyhaven/';
export const PROP_SIZES = {
  covered_car: [1.79, 4.37, 1.41],
  concrete_road_barrier: [1.54, .64, .83],
  metal_trash_can: [1.78, .56, .91],
  utility_box_02: [.92, .43, 1.12],
  exterior_aircon_unit: [1.8, .37, .93],
  rollershutter_door: [3.08, .3, 2.4],
  large_iron_gate: [2.95, .1, 2.93],
  cardboard_box_01: [.39, .52, .34],
  plastic_crate_03: [.48, .27, .27],
  metal_jerrycan_green: [.36, .17, .5],
  propane_tank: [.34, .34, .55],
  old_tyre: [.6, .16, .6],
  trashbag: [.53, .46, .57],
};

const N = 0, S = Math.PI, W = Math.PI / 2, E = -Math.PI / 2;
// [id, x, z, rotationY, collide, y, extraRotationX]
export const PROP_LAYOUT = [
  ['covered_car', 25.2, 22.5, S, true],
  ['covered_car', -25.4, -22.8, N, true],
  ['concrete_road_barrier', 26.5, -9.5, W, true],
  ['concrete_road_barrier', 26.5, -7.8, W, true],
  ['concrete_road_barrier', -26.5, 9.5, E, true],
  ['concrete_road_barrier', -26.5, 11.2, E, true],
  ['concrete_road_barrier', -9, -26.6, N, true],
  ['concrete_road_barrier', 9, 26.6, S, true],
  ['metal_trash_can', -17.5, 28.9, S, true],
  ['metal_trash_can', 20.5, -28.9, N, true],
  ['trashbag', -15.9, 28.9, 0.4, false],
  ['trashbag', -15.6, 28.25, 2.1, false],
  ['trashbag', 22.1, -28.8, 1.2, false],
  ['utility_box_02', -29.25, 13.5, W, true],
  ['utility_box_02', 29.25, -15, E, true],
  ['exterior_aircon_unit', 13.5, -29.25, N, true, .32],
  ['exterior_aircon_unit', -29.25, -9, W, true, .32],
  ['rollershutter_door', 3.2, -29.38, N, false],
  ['large_iron_gate', 15, 29.42, S, false],
  ['cardboard_box_01', 27.9, 27.7, .3, true],
  ['cardboard_box_01', 27.3, 28.1, 1.1, false],
  ['cardboard_box_01', 27.75, 27.75, .9, false, .34],
  ['plastic_crate_03', -27.9, 27.9, .2, false],
  ['plastic_crate_03', -27.9, 27.9, .5, false, .27],
  ['propane_tank', -27.2, 28.3, 0, false],
  ['propane_tank', -26.8, 28.4, 0, false],
  ['metal_jerrycan_green', 27.3, 19.6, .4, false],
  ['metal_jerrycan_green', 27.5, 20.05, -.2, false],
  ['old_tyre', 27.7, -27.7, 0, false, .08, Math.PI / 2],
  ['old_tyre', 27.65, -27.75, .6, false, .24, Math.PI / 2],
  ['old_tyre', 27.75, -27.65, 1.2, false, .40, Math.PI / 2],
];

// v1.9.40: every prop declares what it is made of, so bullet penetration reads
// the same surface the player sees.
export const PROP_MATERIAL = {
  covered_car: 'sheetmetal',
  concrete_road_barrier: 'concrete',
  metal_trash_can: 'sheetmetal',
  utility_box_02: 'steel',
  exterior_aircon_unit: 'steel',
  rollershutter_door: 'sheetmetal',
  large_iron_gate: 'sheetmetal',
  cardboard_box_01: 'plywood',
  plastic_crate_03: 'plywood',
  metal_jerrycan_green: 'sheetmetal',
  propane_tank: 'steel',
  old_tyre: 'plywood',
  trashbag: 'sandbag',
};
export const PROP_DEFAULT_MATERIAL = 'concrete';

export function propCollider([id, x, z, rot, collide]) {
  if (!collide) return null;
  const [w, d, h] = PROP_SIZES[id];
  const quarter = Math.abs(Math.sin(rot)) > .7;
  const hw = (quarter ? d : w) / 2, hd = (quarter ? w : d) / 2;
  return {
    minX: x - hw, maxX: x + hw, minZ: z - hd, maxZ: z + hd, minY: 0, maxY: h,
    material: PROP_MATERIAL[id] || PROP_DEFAULT_MATERIAL,
  };
}

// Small, non-colliding clutter is skipped on the low tier (≈8 draw calls).
export function isClutter([id, , , , collide]) {
  const [w, d] = PROP_SIZES[id];
  return !collide && w * d < .4;
}

export function addMapProps(scene, colliders, assetUrl, { visuals = true, clutter = true, after = null } = {}) {
  for (const def of PROP_LAYOUT) {
    const box = propCollider(def);
    if (box) colliders.push(box);
  }
  invalidateColliderBvh(colliders);
  const loader = createGltfLoader();
  const group = new THREE.Group();
  group.name = 'map-props';
  scene.add(group);
  if (!visuals) return { group, ready: Promise.resolve(group) };
  const layout = clutter ? PROP_LAYOUT : PROP_LAYOUT.filter(d => !isClutter(d));
  const ids = [...new Set(layout.map(d => d[0]))];
  const ready = Promise.resolve(after).catch(() => {})
    .then(() => MeshoptSimplifier.ready.catch(() => {}))
    .then(async () => {
      for (const id of ids) {
        const gltf = await loader.loadAsync(assetUrl(PROP_DIR + id + '.glb')).catch(() => null);
        const model = gltf?.scene;
        if (!model) continue;
        const defs = layout.filter(d => d[0] === id);
        for (const mesh of buildPropInstances(id, model, defs)) {
          if (!clutter && mesh.material) {
            for (const slot of ['normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) {
              mesh.material[slot]?.dispose?.();
              mesh.material[slot] = null;
            }
            mesh.material.roughness = 0.85;
            mesh.material.metalness = 0.15;
            mesh.material.needsUpdate = true;
          }
          group.add(mesh);
        }
        model.traverse((o) => { if (o.isMesh) o.geometry?.dispose?.(); });
      }
      return group;
    });
  return { group, ready };
}

// v0.9 mobile: one InstancedMesh per (prop, material) — 71 → ~20 draw calls —
// and small props simplified (a 0.5 m propane tank does not need 5k triangles).
export const PROP_TRIANGLE_BUDGET = { small: 800, large: 1800 };
export function propTriangleBudget(id) {
  const [w, d] = PROP_SIZES[id] || [1, 1];
  return w * d > .4 ? PROP_TRIANGLE_BUDGET.large : PROP_TRIANGLE_BUDGET.small;
}

// Only tall/free-standing props cast dynamic shadows; wall-flush doors, gates, AC units,
// utility boxes, and small bins skip shadow passes to keep high-tier draw calls lean.
const SHADOW_PROPS = new Set(['covered_car', 'concrete_road_barrier']);

export function buildPropInstances(id, model, defs) {
  model.updateMatrixWorld(true);
  const byMat = new Map();
  model.traverse((o) => {
    if (!o.isMesh || Array.isArray(o.material)) return;
    const geo = o.geometry.clone();
    geo.applyMatrix4(o.matrixWorld);
    for (const name of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(name)) geo.deleteAttribute(name);
    if (!geo.attributes.normal) geo.computeVertexNormals();
    if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
    if (!geo.index) geo.setIndex([...Array(geo.attributes.position.count).keys()]);
    const list = byMat.get(o.material) || [];
    list.push(geo); byMat.set(o.material, list);
  });
  const total = [...byMat.values()].flat().reduce((n, g) => n + g.index.count / 3, 0);
  const ratio = Math.min(1, propTriangleBudget(id) / Math.max(1, total));
  const castsShadow = SHADOW_PROPS.has(id);
  const out = [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
  for (const [material, geos] of byMat) {
    let geo = geos.length > 1 ? mergeGeometries(geos, false) : geos[0];
    if (geos.length > 1) for (const g of geos) g.dispose();
    if (!geo) continue;
    if (ratio < .95) geo = simplifyGeometry(geo, ratio);
    material.envMapIntensity = .8;
    const inst = new THREE.InstancedMesh(geo, material, defs.length);
    inst.name = 'prop:' + id;
    defs.forEach(([, x, z, rot, , y = 0, rotX = 0], i) => {
      e.set(rotX, rot, 0, 'YXZ'); q.setFromEuler(e); p.set(x, y, z);
      inst.setMatrixAt(i, m4.compose(p, q, one));
    });
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    inst.castShadow = castsShadow && out.length === 0; inst.receiveShadow = true;
    inst.userData.mapProp = id;
    out.push(inst);
  }
  return out;
}

function simplifyGeometry(geo, ratio) {
  try {
    const pos = geo.attributes.position;
    const positions = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) { positions[i * 3] = pos.getX(i); positions[i * 3 + 1] = pos.getY(i); positions[i * 3 + 2] = pos.getZ(i); }
    const src = new Uint32Array(geo.index.array);
    const target = Math.max(36, Math.floor(src.length * ratio / 3) * 3);
    const [res] = MeshoptSimplifier.simplify(src, positions, 3, target, .06, []);
    if (!res.length) return geo;
    geo.setIndex(Array.from(res));
    return geo;
  } catch { return geo; }
}

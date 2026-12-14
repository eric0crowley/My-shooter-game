import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createGltfLoader } from '../core/GltfLoader.js';

// v0.7 industrial skyline around the training arena (Kenney "City Kit
// (Industrial)" 2.0, CC0). Pure scenery: everything sits outside the 60 m
// perimeter walls, has no colliders and never casts shadows, so gameplay,
// navigation and spawn checks are unchanged. Static meshes use
// matrixAutoUpdate=false (three.js perf tip) and share one 11 KB colormap.

export const SKYLINE_DIR = 'third-party/kenney-city-industrial/';
export const SKYLINE_MODELS = {
  'building-a': [2.08, 1.24], 'building-b': [2.08, 1.26], 'building-c': [1.88, 2.11], 'building-e': [1.68, 1.29],
  'building-f': [1.79, 1.28], 'building-l': [2.08, 1.87], 'building-m': [1.32, 1.7], 'building-n': [.98, 1.42],
  'building-r': [2.48, 1.27], 'building-t': [1.72, 1.39], 'chimney-large': [1.08, 1.08], 'chimney-medium': [.45, .45],
  'water-tower': [.91, .88], windmill: [.6, 1.13], 'detail-tank-large': [1.51, 1.65],
  // measured incl. the GLB node scale (0.27) — v0.8 fix: v0.7 used the raw mesh size
  'shipping-container-a': [.373, .823], 'shipping-container-b': [.373, .823], 'shipping-container-c': [.373, .823],
};
// Scale that turns the Kenney container into a real 20 ft box (6.06 × 2.74 × 2.56 m).
export const CONTAINER_SCALE = 7.367;
export const CONTAINER_HEIGHT = .348 * CONTAINER_SCALE;
const BUILDINGS = ['building-a', 'building-b', 'building-c', 'building-e', 'building-f', 'building-l', 'building-m', 'building-n', 'building-r', 'building-t'];
const FILLERS = ['chimney-large', 'water-tower', 'detail-tank-large', 'chimney-medium'];
const CONTAINERS = ['shipping-container-a', 'shipping-container-b', 'shipping-container-c'];

function rng(seed) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }; }

/**
 * Deterministic layout: [model, x, z, rotY, scale, y].
 * One row of factories per side (just past the walls) plus a sparser, larger
 * far row, windmills on the horizon and container stacks in the gaps.
 */
export function skylineLayout({ half = 30, seed = 7, skip = [], minZ = -Infinity } = {}) {
  const r = rng(seed); const out = [];
  const sides = [[0, 1], [0, -1], [1, 0], [-1, 0]];
  sides.forEach(([sx, sz], side) => {
    if (skip.includes(side)) return;
    for (const [dist, spacing, scaleMin, scaleMax] of [[half + 13, 1, 8.5, 10.5], [half + 34, 1.25, 11, 14]]) {
      let t = -half - 22 + r() * 6;
      while (t < half + 22) {
        const id = r() < .78 ? BUILDINGS[Math.floor(r() * BUILDINGS.length)] : FILLERS[Math.floor(r() * FILLERS.length)];
        const s = scaleMin + r() * (scaleMax - scaleMin);
        const quarter = r() < .5; const [w, d] = SKYLINE_MODELS[id];
        const along = (quarter ? d : w) * s; const across = (quarter ? w : d) * s;
        const cx = t + along / 2; const off = dist + across / 2 + r() * 4;
        const x = sx ? sx * off : cx, z = sz ? sz * off : cx;
        const rot = (quarter ? Math.PI / 2 : 0) + (r() < .5 ? Math.PI : 0);
        if (sz || z - along / 2 >= minZ) out.push([id, round(x), round(z), rot, round(s), 0]);
        t += along * spacing + 1.5 + r() * 5;
      }
    }
    // container stacks right behind the wall, centred-ish on each side
    const base = -10 + r() * 20;
    for (let i = 0; i < 3; i++) for (let level = 0; level < (i === 1 ? 2 : 1); level++) {
      const id = CONTAINERS[Math.floor(r() * 3)]; const a = base + i * 3.2; const off = half + 4.2;
      out.push([id, round(sx ? sx * off : a), round(sz ? sz * off : a), sx ? Math.PI / 2 : 0, CONTAINER_SCALE, round(level * CONTAINER_HEIGHT)]);
    }
    // windmills on the far horizon
    const wa = -40 + r() * 80; const woff = half + 62 + r() * 10;
    out.push(['windmill', round(sx ? sx * woff : wa), round(sz ? sz * woff : wa), side * 1.3, 16, 0]);
  });
  return out;
}
const round = (v) => Math.round(v * 100) / 100;

export function addSkyline(scene, assetUrl, { enabled = true, half = 30, skip = [], seed = 7, minZ = -Infinity } = {}) {
  const group = new THREE.Group(); group.name = 'skyline';
  scene.add(group);
  let bladeUpdater = null;
  if (!enabled) return { group, ready: Promise.resolve(group), update() {} };
  const layout = skylineLayout({ half, skip, seed, minZ });
  const loader = createGltfLoader();
  const ids = [...new Set(layout.map(l => l[0]))];
  const tuneMaterial = (mat) => {
    if (!mat || mat.userData.skylineTuned) return;
    mat.userData.skylineTuned = true;
    mat.envMapIntensity = .55;
    mat.roughness = Math.max(.75, mat.roughness ?? 1);
  };
  const normaliseSkyGeo = (srcGeo, matrix) => {
    const g = srcGeo.clone();
    g.applyMatrix4(matrix);
    for (const attr of Object.keys(g.attributes)) {
      if (attr !== 'position' && attr !== 'normal' && attr !== 'uv') g.deleteAttribute(attr);
    }
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    return g.index ? g.toNonIndexed() : g;
  };
  const ready = Promise.all(ids.map(id => loader.loadAsync(assetUrl(SKYLINE_DIR + id + '.glb')).then(g => [id, g.scene]).catch(() => [id, null])))
    .then((entries) => {
      const models = new Map(entries);
      const dummy = new THREE.Object3D();
      const mat4 = new THREE.Matrix4();
      const staticByMat = new Map();
      const windmillPlacements = [];

      for (const entry of layout) {
        const [id, x, z, rot, s, y] = entry;
        const model = models.get(id); if (!model) continue;
        if (id === 'windmill') {
          windmillPlacements.push(entry);
          continue;
        }
        model.updateMatrixWorld(true);
        dummy.position.set(x, y, z);
        dummy.rotation.set(0, rot, 0);
        dummy.scale.setScalar(s);
        dummy.updateMatrix();
        model.traverse((mesh) => {
          if (!mesh.isMesh) return;
          tuneMaterial(mesh.material);
          const key = mesh.material?.name || 'default';
          let bucket = staticByMat.get(key);
          if (!bucket) { bucket = { material: mesh.material, geos: [] }; staticByMat.set(key, bucket); }
          mat4.multiplyMatrices(dummy.matrix, mesh.matrixWorld);
          bucket.geos.push(normaliseSkyGeo(mesh.geometry, mat4));
        });
      }

      // Merge all static Kenney skyline buildings/containers across shared colormap materials (~28 -> 2 draws).
      for (const [key, bucket] of staticByMat) {
        if (!bucket.geos.length) continue;
        const merged = mergeGeometries(bucket.geos, false);
        for (const g of bucket.geos) g.dispose();
        if (!merged) continue;
        merged.computeBoundingSphere();
        const mesh = new THREE.Mesh(merged, bucket.material);
        mesh.name = 'skyline-' + key;
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        mesh.matrixAutoUpdate = false;
        mesh.updateMatrix();
        group.add(mesh);
      }

      // Instance all horizon windmills as 1 tower InstancedMesh + 1 animated blades InstancedMesh.
      const wmModel = models.get('windmill');
      if (wmModel && windmillPlacements.length) {
        wmModel.updateMatrixWorld(true);
        let towerMesh = null;
        let bladesMesh = null;
        wmModel.traverse((o) => {
          if (!o.isMesh) return;
          tuneMaterial(o.material);
          if (o.name === 'blades') bladesMesh = o;
          else if (!towerMesh) towerMesh = o;
        });
        if (towerMesh) {
          const towerInst = new THREE.InstancedMesh(towerMesh.geometry, towerMesh.material, windmillPlacements.length);
          for (let i = 0; i < windmillPlacements.length; i++) {
            const [, x, z, rot, s, y] = windmillPlacements[i];
            dummy.position.set(x, y, z); dummy.rotation.set(0, rot, 0); dummy.scale.setScalar(s);
            dummy.updateMatrix();
            mat4.multiplyMatrices(dummy.matrix, towerMesh.matrixWorld);
            towerInst.setMatrixAt(i, mat4);
          }
          towerInst.castShadow = false; towerInst.receiveShadow = false;
          towerInst.computeBoundingSphere(); towerInst.matrixAutoUpdate = false; towerInst.updateMatrix();
          group.add(towerInst);
        }
        if (bladesMesh) {
          const bladesInst = new THREE.InstancedMesh(bladesMesh.geometry, bladesMesh.material, windmillPlacements.length);
          const rootMats = windmillPlacements.map(([, x, z, rot, s, y]) => {
            dummy.position.set(x, y, z); dummy.rotation.set(0, rot, 0); dummy.scale.setScalar(s);
            dummy.updateMatrix();
            return dummy.matrix.clone();
          });
          const angles = new Float32Array(windmillPlacements.length);
          const spinObj = new THREE.Object3D();
          const bladeLocal = new THREE.Matrix4();
          const applyBlades = (dt) => {
            for (let i = 0; i < windmillPlacements.length; i++) {
              angles[i] += dt * (.55 + i * .07);
              spinObj.position.copy(bladesMesh.position);
              spinObj.rotation.set(bladesMesh.rotation.x + angles[i], bladesMesh.rotation.y, bladesMesh.rotation.z);
              spinObj.scale.copy(bladesMesh.scale);
              spinObj.updateMatrix();
              bladeLocal.multiplyMatrices(rootMats[i], spinObj.matrix);
              bladesInst.setMatrixAt(i, bladeLocal);
            }
            bladesInst.instanceMatrix.needsUpdate = true;
          };
          applyBlades(0);
          bladesInst.castShadow = false; bladesInst.receiveShadow = false;
          bladesInst.computeBoundingSphere(); bladesInst.matrixAutoUpdate = false; bladesInst.updateMatrix();
          group.add(bladesInst);
          bladeUpdater = applyBlades;
        }
      }
      return group;
    });
  return {
    group, ready,
    update(dt) { bladeUpdater?.(dt); },
  };
}

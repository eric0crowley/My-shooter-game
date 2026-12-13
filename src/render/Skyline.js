import * as THREE from 'three';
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
  const blades = [];
  if (!enabled) return { group, ready: Promise.resolve(group), update() {} };
  const layout = skylineLayout({ half, skip, seed, minZ });
  const loader = createGltfLoader();
  const ids = [...new Set(layout.map(l => l[0]))];
  const ready = Promise.all(ids.map(id => loader.loadAsync(assetUrl(SKYLINE_DIR + id + '.glb')).then(g => [id, g.scene]).catch(() => [id, null])))
    .then((entries) => {
      const models = new Map(entries);
      const staticById = new Map();
      const dummy = new THREE.Object3D();
      const mat4 = new THREE.Matrix4();

      for (const entry of layout) {
        const [id, x, z, rot, s, y] = entry;
        const model = models.get(id); if (!model) continue;
        if (id === 'windmill') {
          const inst = model.clone(true);
          inst.position.set(x, y, z); inst.rotation.y = rot; inst.scale.setScalar(s);
          inst.traverse((o) => {
            if (o.isMesh) {
              o.castShadow = false; o.receiveShadow = false;
              if (o.material && !o.material.userData.skylineTuned) {
                o.material.userData.skylineTuned = true;
                o.material.envMapIntensity = .55; o.material.roughness = Math.max(.75, o.material.roughness ?? 1);
              }
            }
            if (o.name === 'blades') blades.push(o);
          });
          inst.updateMatrixWorld(true);
          inst.traverse((o) => { if (o.name !== 'blades') o.matrixAutoUpdate = false; });
          group.add(inst);
        } else {
          let list = staticById.get(id);
          if (!list) { list = []; staticById.set(id, list); }
          list.push(entry);
        }
      }

      // Instance all static skyline buildings/containers per GLB sub-mesh (~15 draws vs ~55+).
      for (const [id, placements] of staticById) {
        const model = models.get(id); if (!model) continue;
        model.updateMatrixWorld(true);
        model.traverse((mesh) => {
          if (!mesh.isMesh) return;
          if (mesh.material && !mesh.material.userData.skylineTuned) {
            mesh.material.userData.skylineTuned = true;
            mesh.material.envMapIntensity = .55;
            mesh.material.roughness = Math.max(.75, mesh.material.roughness ?? 1);
          }
          const inst = new THREE.InstancedMesh(mesh.geometry, mesh.material, placements.length);
          for (let i = 0; i < placements.length; i++) {
            const [, x, z, rot, s, y] = placements[i];
            dummy.position.set(x, y, z);
            dummy.rotation.set(0, rot, 0);
            dummy.scale.setScalar(s);
            dummy.updateMatrix();
            mat4.multiplyMatrices(dummy.matrix, mesh.matrixWorld);
            inst.setMatrixAt(i, mat4);
          }
          inst.castShadow = false;
          inst.receiveShadow = false;
          inst.computeBoundingSphere();
          inst.matrixAutoUpdate = false;
          inst.updateMatrix();
          group.add(inst);
        });
      }
      return group;
    });
  return {
    group, ready,
    update(dt) { for (let i = 0; i < blades.length; i++) blades[i].rotation.x += dt * (.55 + i * .07); },
  };
}

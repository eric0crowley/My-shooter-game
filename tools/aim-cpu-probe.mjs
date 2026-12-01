// Node CPU probe, NOT a browser/GPU/phone benchmark. Uses actual skeleton
// clones but omits textures, animation mixers, rendering and the rest of main.
import * as THREE from 'three';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { performance } from 'node:perf_hooks';
import { loadWithoutImages } from '../test-support/glb-helper.js';
import { PlayerAim } from '../src/player/PlayerAim.js';
import { ViewModeController } from '../src/player/ThirdPerson.js';
import { firstVisibleEnemyHit } from '../src/player/Weapon.js';
import { rangeColliders, rangeLayout } from '../src/maps/RangeLayout.js';
import { metroColliders, metroLayout } from '../src/maps/MetroLayout.js';
const sources = await Promise.all(['assets/characters/immortal/model.glb', 'third-party/ual-characters/soldier.glb'].map(p => loadWithoutImages(new URL('../public/' + p, import.meta.url))));
const camera = new THREE.PerspectiveCamera(); camera.rotation.order = 'YXZ';
const roots = [];
for (let i = 0; i < 8; i++) {
  const root = new THREE.Group(), visual = cloneSkeleton(sources[i % 2].scene);
  visual.traverse(o => { if (o.isMesh) o.raycast = () => {}; }); root.add(visual);
  for (const [w, h, y] of [[.6, 1.3, .9], [.3, .3, 1.65]]) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, .4), new THREE.MeshBasicMaterial()); mesh.position.y = y; root.add(mesh);
  }
  root.userData.enemy = { alive: true }; roots.push(root);
}
const rows = [];
for (const [map, boxes, spawn] of [['range', rangeColliders(), rangeLayout().playerSpawn], ['metro', metroColliders(), metroLayout().playerSpawn]]) {
  camera.position.set(spawn.x, (spawn.y || 0) + 1.7, spawn.z);
  roots.forEach((root, i) => root.position.set(spawn.x + Math.sin(i) * 8, spawn.y || 0, spawn.z - 6 - i));
  const ray = new THREE.Raycaster(), aim = new PlayerAim({ camera, viewMode: new ViewModeController('tpp'), colliders: boxes,
    raycastTarget: (o, d, r, n) => firstVisibleEnemyHit(ray, roots, o, d, r, n) });
  let index = 0;
  const run = () => { camera.rotation.y = index++ * .007; aim.prepare(1 / 60); return aim.resolve(null, null, 120, 'cpu'); };
  for (let i = 0; i < 50; i++) run();
  const times = [];
  for (let i = 0; i < 250; i++) { const t = performance.now(); for (let j = 0; j < 4; j++) run(); times.push((performance.now() - t) / 4); }
  times.sort((a, b) => a - b);
  let bones = 0; for (const root of roots) root.traverse(o => { if (o.isBone) bones++; });
  rows.push({ map, colliders: boxes.length, actors: roots.length, bones, samples: 250, queriesPerSample: 4,
    meanMs: times.reduce((a, b) => a + b, 0) / times.length, p95BatchAmortizedMs: times[Math.floor(times.length * .95)], maxBatchAmortizedMs: times.at(-1) });
}
console.log(JSON.stringify({ environment: 'sandbox Node; 8 actual skeleton clones + synthetic hit proxies; no textures/animation/render/main frame', node: process.version, rows }, null, 2));

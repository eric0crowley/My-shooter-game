import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { mergeSkinnedParts, buildLods, updateCharacterLod, LOD_TABLE, LOD_DISTANCES } from '../src/characters/CharacterOptimizer.js';
import { MeshoptSimplifier } from 'meshoptimizer/simplifier';

globalThis.self ??= globalThis;
async function loadGlb(file) {
  const buf = fs.readFileSync(new URL('../public/' + file, import.meta.url));
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const warn = console.warn, err = console.error; console.warn = console.error = () => {};
  try { return await new Promise((res, rej) => new GLTFLoader().parse(ab, '', g => res(g.scene), rej)); }
  finally { console.warn = warn; console.error = err; }
}
const tris = (root) => { let n = 0; root.traverse(o => { if (o.isMesh) n += o.geometry.index ? o.geometry.index.count / 3 : o.geometry.attributes.position.count / 3; }); return n; };
const draws = (root) => { let n = 0; root.traverse(o => { if (o.isMesh) n += Array.isArray(o.material) ? Math.max(1, o.geometry.groups.length) : 1; }); return n; };

test('v0.9 characters: UAL soldier 14 parts → ≤3 draw calls, same triangles, colours kept', async () => {
  const scene = await loadGlb('third-party/ual-characters/soldier.glb');
  const before = { tris: tris(scene), draws: draws(scene) };
  const colors = new Set(); scene.traverse(o => { if (o.isSkinnedMesh) colors.add(o.material.color.getHexString()); });
  assert.equal(before.draws, 14);
  const mesh = mergeSkinnedParts(scene);
  assert.ok(mesh?.isSkinnedMesh);
  assert.equal(tris(scene), before.tris);
  assert.ok(draws(scene) <= 3, 'draws ' + draws(scene));
  assert.ok(mesh.material.every(m => m.vertexColors));
  // vertex colours carry every original part colour
  const col = mesh.geometry.attributes.color, seen = new Set();
  for (let i = 0; i < col.count; i += 7) seen.add(new THREE.Color(col.getX(i), col.getY(i), col.getZ(i)).getHexString());
  for (const c of colors) assert.ok(seen.has(c), 'colour ' + c);
  // still skinned to the same bones; cloning for actors still works
  assert.ok(mesh.skeleton.bones.length > 50);
  const actor = cloneSkeleton(scene);
  let m2 = null; actor.traverse(o => { if (o.isSkinnedMesh) m2 = o; });
  assert.ok(m2 && m2.skeleton !== mesh.skeleton && m2.geometry === mesh.geometry);
});

test('v0.9 characters: LODs share vertex buffers, cut triangles, switch by distance', async () => {
  await MeshoptSimplifier.ready;
  const scene = await loadGlb('third-party/ual-characters/soldier.glb');
  const mesh = mergeSkinnedParts(scene);
  const levels = buildLods(mesh.geometry);
  assert.equal(levels.length, 3);
  const t = levels.map(l => l.geometry.index.count / 3);
  assert.ok(t[1] < t[0] * .5 && t[2] < t[0] * .25, t.join(' / '));
  assert.equal(levels[1].geometry.attributes.position, mesh.geometry.attributes.position, 'shared buffers');
  assert.equal(levels[2].geometry.groups.length, mesh.geometry.groups.length);
  const actor = cloneSkeleton(scene);
  const root = new THREE.Group(); root.add(actor);
  const cam = new THREE.Vector3();
  root.position.set(0, 0, -3); root.updateMatrixWorld(true);
  assert.equal(updateCharacterLod(root, cam), t[0]);
  root.position.set(0, 0, -(LOD_DISTANCES[1] + 1)); root.updateMatrixWorld(true);
  assert.equal(updateCharacterLod(root, cam), t[1]);
  root.position.set(0, 0, -(LOD_DISTANCES[2] + 1)); root.updateMatrixWorld(true);
  assert.equal(updateCharacterLod(root, cam), t[2]);
  root.position.set(0, 0, -2); root.updateMatrixWorld(true);
  assert.equal(updateCharacterLod(root, cam), t[0], 'back to full detail up close');
  assert.ok(LOD_TABLE.has(mesh.geometry));
});

test('v0.9 props: instanced per material, small props simplified to budget', async () => {
  const { buildPropInstances, PROP_LAYOUT, propTriangleBudget } = await import('../src/world/MapProps.js');
  await MeshoptSimplifier.ready;
  let draws = 0, tris = 0, before = 0, instances = 0;
  for (const id of new Set(PROP_LAYOUT.map(d => d[0]))) {
    const model = await loadGlb('third-party/polyhaven/' + id + '.glb');
    model.traverse(o => { if (o.isMesh) before += o.geometry.index.count / 3 * PROP_LAYOUT.filter(d => d[0] === id).length; });
    const defs = PROP_LAYOUT.filter(d => d[0] === id);
    const meshes = buildPropInstances(id, model, defs);
    assert.ok(meshes.length >= 1);
    const t = meshes.reduce((n, m) => n + m.geometry.index.count / 3, 0);
    assert.ok(t <= propTriangleBudget(id) * 1.6, `${id}: ${t} tris`);
    for (const m of meshes) { assert.equal(m.count, defs.length); draws++; tris += m.geometry.index.count / 3 * m.count; instances += m.count; }
  }
  process.stderr.write(`props: ${draws} draws, ${tris}/${before} tris\n`);
  assert.ok(draws <= 24, 'prop draw calls ' + draws);
  assert.ok(tris < before * .5, `prop triangles ${tris} vs ${before}`);
});

test('v0.9 static batching: yard world merges same-material meshes, colliders untouched', async () => {
  const THREE = await import('three');
  const { batchStaticMeshes } = await import('../src/render/StaticBatcher.js');
  const { buildBarrelMesh } = await import('../src/combat/Explosives.js');
  const scene = new THREE.Scene();
  const mat = new THREE.MeshStandardMaterial();
  for (let i = 0; i < 5; i++) { const m = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), mat); m.position.set(i * 3, 1, 0); scene.add(m); }
  const keep = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()); scene.add(keep);
  const enemy = new THREE.Group(); enemy.userData.enemy = {}; enemy.add(new THREE.Mesh(new THREE.BoxGeometry(), mat)); scene.add(enemy);
  const r = batchStaticMeshes(scene);
  assert.deepEqual(r, { before: 5, after: 1 });
  const merged = scene.children.find(o => o.userData.batched === 5);
  const box = new THREE.Box3().setFromObject(merged);
  assert.ok(Math.abs(box.max.x - 12.5) < 1e-5 && Math.abs(box.max.y - 2) < 1e-5 && Math.abs(box.min.x + .5) < 1e-5, JSON.stringify(box));
  assert.ok(scene.children.includes(keep) && enemy.children.length === 1);
  const barrel = buildBarrelMesh(new THREE.CylinderGeometry(.3, .3, 1, 16), new THREE.CylinderGeometry(.32, .32, .06, 16), new THREE.PlaneGeometry(.34, .2));
  assert.ok(barrel.isMesh && barrel.material.vertexColors && barrel.geometry.attributes.color);
});

test('v0.9 LOD: a bot whose rigged model arrives late still gets LODs', async () => {
  const THREE = await import('three');
  const { optimizeCharacter, updateCharacterLod } = await import('../src/characters/CharacterOptimizer.js');
  const { clone } = await import('three/examples/jsm/utils/SkeletonUtils.js');
  await MeshoptSimplifier.ready;
  const soldier = await loadGlb('third-party/ual-characters/soldier.glb');
  await optimizeCharacter(soldier);
  const bot = new THREE.Group(); bot.position.set(0, 0, 40);
  const cam = new THREE.Vector3();
  for (let i = 0; i < 5; i++) updateCharacterLod(bot, cam, 1); // placeholder phase
  bot.add(clone(soldier));
  let tris = 0;
  tris = updateCharacterLod(bot, cam, 1);
  assert.ok(tris > 0 && tris < 24008 * .25, 'late LOD tris ' + tris);
});

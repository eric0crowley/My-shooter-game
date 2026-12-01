import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWithoutImages } from '../test-support/glb-helper.js';
import { optimizeCharacter } from '../src/characters/CharacterOptimizer.js';
import { SkinViewArms, armTriangles } from '../src/player/SkinViewArms.js';

test('optimized soldier first-person arms retain the filtered triangles in their material draw groups', async () => {
  const url = new URL('../public/third-party/ual-characters/soldier.glb', import.meta.url);
  const src = (await loadWithoutImages(url)).scene;
  const original = await optimizeCharacter(src, {lods: false});
  assert.ok(original && Array.isArray(original.material) && original.geometry.groups.length);
  const bones = new Set();
  original.skeleton.bones.forEach((b, i) => { if (/^(upperarm|lowerarm|hand_|thumb_|index_|middle_|ring_|pinky_)/i.test(b.name)) bones.add(i); });
  const expected = [];
  for (const group of original.geometry.groups) {
    const geom = original.geometry.clone();
    geom.setIndex(Array.from(original.geometry.index.array.slice(group.start, group.start + group.count)));
    const triangles = armTriangles(geom, bones);
    if (triangles.length) expected.push({ materialIndex: group.materialIndex, triangles });
  }
  const arms = new SkinViewArms(src);
  assert.ok(arms.ok);
  let mesh; arms.model.traverse(o => { if (o.isSkinnedMesh && o.visible) mesh = o; });
  assert.ok(mesh && Array.isArray(mesh.material));
  assert.equal(mesh.geometry.groups.length, expected.length, 'each non-empty filtered material group must be rendered');
  let cursor = 0;
  expected.forEach((e, i) => {
    const g = mesh.geometry.groups[i];
    assert.equal(g.materialIndex, e.materialIndex);
    assert.equal(g.start, cursor); assert.equal(g.count, e.triangles.length);
    assert.deepEqual(Array.from(mesh.geometry.index.array.slice(g.start, g.start + g.count)), e.triangles);
    cursor += g.count;
  });
  assert.equal(cursor, mesh.geometry.index.count);
});

test('filtering preserves multiple material groups and skips groups without arm triangles', async () => {
  const THREE = await import('three');
  const g = new THREE.BufferGeometry();
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([
    1,0,0,0, 1,0,0,0, 1,0,0,0, 2,0,0,0, 2,0,0,0, 2,0,0,0,
    1,0,0,0, 1,0,0,0, 1,0,0,0,
  ],4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(Array(9).fill([1,0,0,0]).flat(),4));
  g.setIndex([0,1,2,3,4,5,6,7,8]);
  g.addGroup(0,3,2);g.addGroup(3,3,1);g.addGroup(6,3,0);
  const groups=[];
  assert.deepEqual(armTriangles(g,new Set([1]),.5,groups),[0,1,2,6,7,8]);
  assert.deepEqual(groups,[{start:0,count:3,materialIndex:2},{start:3,count:3,materialIndex:0}]);
  assert.deepEqual(armTriangles(g,new Set([1])),[0,1,2,6,7,8]);
});

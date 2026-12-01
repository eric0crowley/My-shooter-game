// v1.8.1 — the first-person arm mesh is a triangle subset, so it is an OPEN shell.
// Measured on the Sarbaz body: 26 cut rims, 19 inside the viewmodel frustum. With back-face
// culling that reads as "the player sees the inside of his own hand". These tests pin the two
// building blocks of the fix: boundary-loop detection / capping, and the material policy.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { boundaryLoops, capOpenBoundaries, armShellMaterial, classifyLoops } from '../src/player/MeshCaps.js';

/** Closed tetrahedron: no boundary edges at all. */
function tetra() {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1], 3));
  g.setIndex([0, 1, 2, 0, 3, 1, 0, 2, 3, 1, 3, 2]);
  return g;
}

/** Open tube: two rings of `n` vertices, side quads only (both ends open). */
function openTube(n = 8) {
  const pos = [], idx = [];
  for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; pos.push(Math.cos(a), Math.sin(a), 0); }
  for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; pos.push(Math.cos(a), Math.sin(a), 1); }
  for (let i = 0; i < n; i++) {
    const a = i, b = (i + 1) % n, c = n + i, d = n + (i + 1) % n;
    idx.push(a, b, d, a, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

test('a closed mesh has no boundary loops', () => {
  const { edges, loops } = boundaryLoops(tetra().index.array);
  assert.equal(edges.length, 0);
  assert.equal(loops.length, 0);
});

test('an open tube exposes exactly two boundary loops', () => {
  const { loops } = boundaryLoops(openTube(8).index.array);
  assert.equal(loops.length, 2);
  assert.deepEqual(loops.map(l => l.length).sort((a, b) => a - b), [8, 8]);
});

test('capping closes the tube and keeps the original vertices welded', () => {
  const tube = openTube(8);
  const before = { verts: tube.attributes.position.count, tris: tube.index.count / 3 };
  const r = capOpenBoundaries(tube);
  assert.equal(r.caps, 2, 'both ends are capped');
  assert.equal(r.addedTriangles, 16, '8 fan triangles per end');
  assert.equal(r.openEdgesBefore, 16);
  assert.equal(r.openEdgesAfter, 0, 'the shell is closed — no more window into the arm');
  assert.equal(r.geometry.attributes.position.count, before.verts + 2, 'one fan centre per loop');
  assert.equal(r.geometry.index.count / 3, before.tris + 16);
  // the input geometry is never modified (it shares buffers with the third-person body)
  assert.equal(tube.attributes.position.count, before.verts);
  assert.equal(tube.index.count / 3, before.tris);
});

test('cap triangles face away from the body of the mesh', () => {
  const r = capOpenBoundaries(openTube(8));
  const pos = r.geometry.attributes.position, index = r.geometry.index.array;
  const body = new THREE.Vector3(0, 0, .5); // middle of the tube
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  let checked = 0;
  for (let i = 16 * 3; i < index.length; i += 3) { // the appended fan triangles
    a.fromBufferAttribute(pos, index[i]); b.fromBufferAttribute(pos, index[i + 1]); c.fromBufferAttribute(pos, index[i + 2]);
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
    if (n.lengthSq() < 1e-12) continue;
    const centre = a.clone().add(b).add(c).divideScalar(3);
    assert.ok(n.dot(centre.clone().sub(body)) > 0, 'cap normal points outward');
    checked++;
  }
  assert.ok(checked >= 14);
});

test('array-material groups survive capping and cover the caps', () => {
  const tube = openTube(8);
  const half = tube.index.count / 2;
  tube.addGroup(0, half, 0);
  tube.addGroup(half, tube.index.count - half, 1);
  const r = capOpenBoundaries(tube);
  assert.equal(r.geometry.groups.length, 2);
  const covered = r.geometry.groups.reduce((s, g) => Math.max(s, g.start + g.count), 0);
  assert.equal(covered, r.geometry.index.count, 'every triangle still belongs to a group');
  assert.ok(r.geometry.groups[1].count > tube.index.count - half, 'the caps joined the last group');
});

test('armShellMaterial clones instead of changing the shared body material', () => {
  const body = new THREE.MeshStandardMaterial({ color: 0x6b705c, side: THREE.FrontSide });
  const arm = armShellMaterial(body);
  assert.notEqual(arm, body, 'a clone, not the shared instance');
  assert.equal(arm.side, THREE.DoubleSide);
  assert.equal(arm.shadowSide, THREE.FrontSide);
  assert.equal(arm.color.getHex(), body.color.getHex());
  assert.equal(body.side, THREE.FrontSide, 'the third-person body keeps its own look');
});

test('boundaryLoops accepts a geometry, an index attribute and a plain array alike', () => {
  const tube = openTube(8); // same open 8-sided tube used above
  const asArray = boundaryLoops(tube.index.array);
  const asAttribute = boundaryLoops(tube.index);
  const asGeometry = boundaryLoops(tube);
  assert.equal(asArray.edges.length, 16);
  assert.equal(asAttribute.edges.length, asArray.edges.length, 'an index attribute must give the same boundary');
  assert.equal(asAttribute.loops.length, 2);
  assert.equal(asGeometry.edges.length, asArray.edges.length, 'a geometry must give the same boundary');
  // tools/arm-cap-probe.mjs used to keep its own copy of this analysis; it now imports this one
  assert.equal(boundaryLoops({ index: null }).edges.length, 0);
});

test('capping works on interleaved attributes (three r160 has no getComponent there)', () => {
  const tube = openTube(8);
  const n = tube.attributes.position.count;
  const pos = tube.attributes.position.array;
  // pack position + normal into one interleaved buffer, the way a GLB skin comes out of the loader
  const data = new THREE.InterleavedBuffer(new Float32Array(n * 6), 6);
  for (let i = 0; i < n; i++) {
    data.array[i * 6] = pos[i * 3]; data.array[i * 6 + 1] = pos[i * 3 + 1]; data.array[i * 6 + 2] = pos[i * 3 + 2];
    data.array[i * 6 + 3] = 0; data.array[i * 6 + 4] = 0; data.array[i * 6 + 5] = 1;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.InterleavedBufferAttribute(data, 3, 0));
  g.setAttribute('normal', new THREE.InterleavedBufferAttribute(data, 3, 3));
  g.setIndex(tube.index.array);
  const attr = g.attributes.position;
  assert.ok(attr.isInterleavedBufferAttribute);
  // the bug: plainAttribute() called attr.getComponent() unconditionally, threw, and the capped arm
  // path died inside the SkinViewArms constructor -> main.js fell back to the stock arms
  // three stores a raw typed array in setIndex() as-is, so the index is not a BufferAttribute here:
  // capOpenBoundaries must accept both shapes (it used to cap nothing, silently)
  const r = capOpenBoundaries(g);
  assert.equal(r.caps, 2, 'both tube ends are capped');
  assert.equal(r.openEdgesAfter, 0);
  assert.ok(r.geometry.attributes.position.isBufferAttribute);
  assert.ok(Math.abs(r.geometry.attributes.position.getX(0) - pos[0]) < 1e-6, 'positions survive the copy');
  assert.ok(Math.abs(r.geometry.attributes.normal.getY(0) - 0) < 1e-6, 'normals survive the copy');
});

test('capping repeats on a leftover sliver instead of stopping half-closed', () => {
  // an open tube plus one rim vertex reused by a stray triangle: the first pass leaves a sliver
  const tube = openTube(8);
  const idx = [...tube.index.array, 0, 8, 1];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', tube.attributes.position);
  g.setIndex(idx);
  const one = capOpenBoundaries(g, { passes: 1 });
  const many = capOpenBoundaries(g, { passes: 3 });
  assert.ok(many.openEdgesAfter <= one.openEdgesAfter, 'more passes never make it worse');
  assert.ok(many.caps >= one.caps, 'the extra pass keeps what it capped');
});

test('cap fans take the sleeve normals, not a flat cut plane', () => {
  // A sleeve rim: same open tube, but every rim vertex carries the cloth's own (tilted) normal.
  const tube = openTube(8);
  const n = tube.attributes.position.count;
  const tilted = new THREE.Vector3(0.6, 0, 1).normalize();
  tube.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(n * 3), 3));
  const nor = tube.attributes.normal;
  for (let i = 0; i < n; i++) nor.setXYZ(i, tilted.x, tilted.y, tilted.z);
  const r = capOpenBoundaries(tube, { passes: 1 });
  assert.equal(r.caps, 2);
  const out = r.geometry.attributes.normal;
  const added = [r.geometry.attributes.position.count - 2, r.geometry.attributes.position.count - 1];
  const v = new THREE.Vector3();
  for (const i of added) {
    v.fromBufferAttribute(out, i);
    assert.ok(Math.abs(v.length() - 1) < 1e-6, 'cap normals are unit length');
    // the old code wrote the loop's flat normal (0,0,±1); the patch must now follow the cloth
    assert.ok(v.dot(tilted) > 0.999, `cap normal ${v.toArray().map(x => x.toFixed(2))} does not match the sleeve normal`);
  }
  // and the geometry is still sealed
  assert.equal(r.openEdgesAfter, 0);
});

test('a rim walk never returns a path whose ends are not connected (tester case)', () => {
  // index-boundary edges here form TWO real cycles (1-2-0-3 and 2-3-4) meeting at branch vertices
  // 2 and 3. The old vertex-walker returned one bogus "loop" [1,2,0,3,4] whose last edge 4-1 does not
  // exist in the mesh.
  const index = [0, 1, 2, 0, 1, 3, 2, 3, 4];
  const { edges, loops, paths, branches } = boundaryLoops(index);
  assert.equal(edges.length, 7);
  assert.deepEqual(loops.map(l => l.length).sort(), [3, 4]);
  assert.equal(paths.length, 0, 'no half-open path may be reported as a loop');
  assert.deepEqual(branches.sort(), [2, 3]);
  const edgeSet = new Set(edges.map(([a, b]) => (a < b ? `${a},${b}` : `${b},${a}`)));
  for (const loop of loops) {
    assert.ok(loop.length >= 3);
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i], b = loop[(i + 1) % loop.length];
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      assert.ok(edgeSet.has(key), `loop edge ${a}-${b} is not an open edge of the mesh`);
    }
  }
});

test('seams (duplicated vertices at the same spot) are not holes and are not capped', () => {
  // A double-walled sleeve: two identical open tubes, one wound the other way, whose rim vertices are
  // SEPARATE vertices at the same positions. The surface is closed in space (like the arm's cloth),
  // but the index boundary shows two rings per end. Those are seams, not holes.
  const n = 6, pos = [], idx = [];
  const ring = (z) => { const out = []; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; out.push(Math.cos(a), Math.sin(a), z); } return out; };
  pos.push(...ring(0), ...ring(1));            // outer tube: vertices 0..2n-1
  pos.push(...ring(0), ...ring(1));            // inner tube: vertices 2n..4n-1 (same positions)
  for (let i = 0; i < n; i++) {
    const a = i, b = (i + 1) % n, c = n + i, d = n + (i + 1) % n;
    idx.push(a, b, d, a, d, c);                              // outer wall
    idx.push(2 * n + a, 2 * n + d, 2 * n + b, 2 * n + a, 2 * n + c, 2 * n + d); // inner wall, reversed
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  const { loops } = boundaryLoops(g);
  const { cuts, seams } = classifyLoops(g.attributes.position, loops, { index: g.index.array });
  assert.equal(seams.length, 4, 'each end has a rim on each wall = 4 seam rings');
  assert.equal(cuts.length, 0, 'nothing here is a real hole');
  const r = capOpenBoundaries(g);
  assert.equal(r.caps, 0, 'a seam is closed in space: no fan may be added');
  assert.equal(r.addedTriangles, 0);
  assert.equal(r.geometry, g, 'the geometry is returned untouched');
});

test('coincident twins that no triangle uses do not turn a hole into a seam (tester point 3)', () => {
  // A single quad ring around an open box. Every rim vertex has a twin at the same position, but the
  // twins are orphaned vertices left behind by isolation - nothing indexes them. The surface is still
  // open there, so the rim MUST be capped.
  const ring = [];
  const n = 8;
  for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; ring.push(Math.cos(a), Math.sin(a), 0); }
  const pos = [...ring];
  for (let i = 0; i < n; i++) pos.push(ring[i * 3], ring[i * 3 + 1], ring[i * 3 + 2]); // orphan twins: ids n..2n-1
  pos.push(0, 0, -0.2); // apex
  const apex = 2 * n;
  const idx = [];
  for (let i = 0; i < n; i++) idx.push(i, (i + 1) % n, apex); // a cone, open at the bottom rim
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  const loops = boundaryLoops(g.index).loops;
  assert.equal(loops.length, 1);
  const { cuts, seams } = classifyLoops(g.attributes.position, loops, { index: g.index.array });
  assert.equal(seams.length, 0, 'orphan twins must not be mistaken for a seam');
  assert.equal(cuts.length, 1);
  const r = capOpenBoundaries(g);
  assert.equal(r.caps, 1, 'the open rim is capped');
  assert.ok(r.addedTriangles > 0);
});

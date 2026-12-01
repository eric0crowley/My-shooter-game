// v1.8.1 — close the open cut of a triangle-subset mesh (the first-person arm sleeve).
//
// SkinViewArms keeps only the triangles skinned to the arm chain, which leaves the mesh open at
// the shoulder (and wherever the skin has separate shells). With back-face culling an open shell
// is a window into the model: the player sees the inside of his own arm/hand. This module finds
// the boundary loops of an indexed geometry and caps each one with a triangle fan, so the arm is
// a closed surface again.
import * as THREE from 'three';

/** Open (boundary) edges and the vertex loops they form. Pure: works on any index array. */
export function boundaryLoops(source) {
  // Accept a BufferGeometry, its index attribute, or a plain index array — reading an attribute or
  // a geometry as if it were a flat array used to report "closed" silently.
  let index = source;
  if (index?.isBufferGeometry) index = index.index;
  if (index?.isBufferAttribute || index?.isInterleavedBufferAttribute) index = index.array;
  else if (!Array.isArray(index) && index?.array) index = index.array;
  if (!index) return { edges: [], loops: [], paths: [], branches: [] };

  const uses = new Map(); // "a,b" (sorted) -> triangle count
  for (let i = 0; i + 2 < index.length; i += 3) {
    const t0 = index[i], t1 = index[i + 1], t2 = index[i + 2];
    for (let k = 0; k < 3; k++) {
      const a = k === 0 ? t0 : k === 1 ? t1 : t2;
      const b = k === 0 ? t1 : k === 1 ? t2 : t0;
      if (a === b) continue;
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      uses.set(key, (uses.get(key) || 0) + 1);
    }
  }
  const edges = [];
  for (const [key, n] of uses) if (n === 1) edges.push(key.split(',').map(Number));

  // Walk the open edges as EDGES, not as vertices: a vertex first-walk (the old code) hopped across
  // branch points and could return a "loop" whose last and first vertices were not connected.
  // Tester's counter-example: [0,1,2, 0,1,3, 2,3,4] used to come back as one bogus path [1,2,0,3,4].
  const incident = new Map(); // vertex -> [edge ids]
  edges.forEach((e, id) => {
    for (const v of e) {
      if (!incident.has(v)) incident.set(v, []);
      incident.get(v).push(id);
    }
  });
  const used = new Uint8Array(edges.length);
  const branches = [...incident.entries()].filter(([, ids]) => ids.length > 2).map(([v]) => v);
  const loops = [], paths = [];

  for (let id = 0; id < edges.length; id++) {
    if (used[id]) continue;
    used[id] = 1;
    const startVertex = edges[id][0];
    let [prevV, curV] = edges[id];
    const path = [startVertex];
    let closed = false;
    for (let guard = 0; guard < edges.length + 2; guard++) {
      path.push(curV);
      // next: an unused open edge at curV that is not the one we came from
      const nextId = (incident.get(curV) || []).find(x => !used[x]);
      if (nextId == null) break;
      used[nextId] = 1;
      const [a, b] = edges[nextId];
      const nextV = a === curV ? b : a;
      prevV = curV; curV = nextV;
      if (curV === startVertex) { closed = true; break; }
      void prevV;
    }
    if (closed && path.length >= 3) loops.push(path);
    else if (path.length >= 2) paths.push(path);
  }
  return { edges, loops, paths, branches };
}

/**
 * Split rims into real cuts and seams.
 *
 * A seam (UV / normal / material split, or the second wall of a cloth shell) leaves index-boundary
 * edges even though the surface is closed in space: every rim vertex has a coincident twin vertex on
 * the other side of the split. Capping a seam adds zero-area fans that shade as garbage, so callers
 * skip them.
 *
 * Coincident vertices alone are NOT enough, though (tester's point): isolating the arm drops most of
 * the body's triangles, and the position buffer keeps thousands of vertices nothing references any
 * more (8621 of 10168 on the soldier rig). A rim whose only twins are unused vertices is still a hole
 * you can look through. So a vertex only counts as paired when its twin is referenced by a surviving
 * triangle of the same index — and the pairing is asked for the whole rim (>= 0.98 of its vertices),
 * otherwise the rim is a cut. Capping a real seam costs a few invisible triangles; missing a hole
 * costs the bug, so the threshold is deliberately strict.
 */
export function classifyLoops(position, loops, { eps = 1e-5, index = null } = {}) {
  const pos = new THREE.Vector3();
  const keyOf = (x, y, z) => `${Math.round(x / eps)},${Math.round(y / eps)},${Math.round(z / eps)}`;
  const cells = new Map(); // position key -> referenced vertex ids at that point
  const at = (i) => { pos.fromBufferAttribute(position, i); return keyOf(pos.x, pos.y, pos.z); };
  const referenced = index ? new Uint8Array(position.count) : null;
  if (index) for (let i = 0; i < index.length; i++) referenced[index[i]] = 1;
  for (let i = 0; i < position.count; i++) {
    if (referenced && !referenced[i]) continue; // dropped by isolation: cannot close anything
    const k = at(i);
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(i);
  }
  const paired = (v) => {
    const twins = cells.get(at(v));
    if (!twins || twins.length < 2) return false;
    return twins.length > 1 && twins.some((t) => t !== v);
  };
  const cuts = [], seams = [];
  for (const loop of loops) {
    const n = loop.reduce((acc, v) => acc + (paired(v) ? 1 : 0), 0);
    (loop.length >= 3 && n >= Math.ceil(loop.length * 0.98) ? seams : cuts).push(loop);
  }
  return { cuts, seams };
}

const _v = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _n = new THREE.Vector3();

/** Newell normal + centroid of a closed loop of vertices (geometry space). */
function loopFrame(position, loop) {
  const c = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < loop.length; i++) {
    _a.fromBufferAttribute(position, loop[i]);
    c.add(_a);
    _b.fromBufferAttribute(position, loop[(i + 1) % loop.length]);
    n.x += (_a.y - _b.y) * (_a.z + _b.z);
    n.y += (_a.z - _b.z) * (_a.x + _b.x);
    n.z += (_a.x - _b.x) * (_a.y + _b.y);
  }
  c.divideScalar(loop.length);
  if (n.lengthSq() < 1e-20) return { centroid: c, normal: null };
  return { centroid: c, normal: n.normalize() };
}

/** Centroid of every vertex in the geometry (used to tell which way "outward" is). */
function meshCentroid(position) {
  const c = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) c.add(_v.fromBufferAttribute(position, i));
  return c.divideScalar(Math.max(1, position.count));
}

/**
 * Cap every boundary loop of `geometry` with a triangle fan.
 * Rim vertices are duplicated so the tube's own normals stay untouched; the fan gets one added
 * centre vertex and flat normals. Winding is chosen so the cap faces away from the mesh body.
 * Returns a NEW geometry (the input is not modified) plus a report.
 */
/** One component of an attribute, with a fallback for three builds without getComponent(). */
function componentAt(attr, i, k) {
  if (typeof attr.getComponent === 'function') return attr.getComponent(i, k);
  const data = attr.data; // InterleavedBuffer: read through its stride instead of the API
  if (data?.array) return data.array[attr.offset + i * data.stride + k];
  return typeof attr.array?.[i * attr.itemSize + k] === 'number' ? attr.array[i * attr.itemSize + k] : 0;
}

/** Interleaved attributes store the whole buffer in .array; extract just this attribute's values. */
function plainAttribute(attr) {
  if (!attr || !attr.isInterleavedBufferAttribute) return attr;
  const { count, itemSize } = attr;
  const array = new attr.array.constructor(count * itemSize);
  // v1.8.4: three r160's InterleavedBufferAttribute has no getComponent(), and the old code called it
  // unconditionally - the capped-arm path threw, main.js caught it, and ?armcaps silently showed the
  // STOCK arms instead of capped operator arms (a tester saw exactly that and called it "simpler").
  for (let i = 0; i < count; i++) for (let k = 0; k < itemSize; k++) array[i * itemSize + k] = componentAt(attr, i, k);
  return new THREE.BufferAttribute(array, itemSize, attr.normalized);
}

function capOnce(geometry, { maxLoops = 256 } = {}) {
  // geometry.index is normally a BufferAttribute, but three also accepts a raw typed array in
  // setIndex() and then stores it as-is — read both shapes instead of silently capping nothing.
  const raw = geometry.index;
  const index = raw?.array ?? (ArrayBuffer.isView(raw) || Array.isArray(raw) ? raw : null);
  const source = geometry.attributes || {};
  const attrs = {};
  for (const [name, attr] of Object.entries(source)) attrs[name] = plainAttribute(attr);
  const position = attrs.position;
  if (!index || !position) return { geometry, caps: 0, addedTriangles: 0, openEdgesBefore: 0, openEdgesAfter: 0 };
  const { edges, loops } = boundaryLoops(index);
  const body = meshCentroid(position);
  // Seams are closed in space (duplicated vertices on both sides of a UV/normal split); capping them
  // would add zero-area fans that shade as garbage. Only real cuts get a patch.
  const split = classifyLoops(position, loops, { index });
  const usable = split.cuts.slice(0, maxLoops);
  if (!usable.length) return { geometry, caps: 0, addedTriangles: 0, openEdgesBefore: edges.length, openEdgesAfter: edges.length };

  // per-loop frames
  const frames = usable.map((loop) => {
    const { centroid, normal } = loopFrame(position, loop);
    if (!normal) return { loop, centroid, normal: null };
    // outward = away from the body centroid
    const outward = normal.clone();
    if (outward.dot(_c.copy(centroid).sub(body)) < 0) outward.negate();
    return { loop, centroid, normal: outward };
  }).filter(f => f.normal);

  const added = frames.length; // one fan centre per loop; the rim vertices are reused (stay welded)
  const triangles = frames.reduce((s, f) => s + f.loop.length, 0);
  if (!added) return { geometry, caps: 0, addedTriangles: 0, openEdgesBefore: edges.length, openEdgesAfter: edges.length };

  // new attribute arrays: the original vertices plus one fan centre per loop
  const total = position.count + added;
  const attributes = {};
  for (const [name, attr] of Object.entries(attrs)) {
    const size = attr.itemSize;
    const ArrayType = attr.array.constructor;
    const out = new ArrayType(total * size);
    out.set(attr.array, 0);
    attributes[name] = new THREE.BufferAttribute(out, size, attr.normalized);
  }
  const newIndex = new Array(index.length + triangles * 3);
  for (let i = 0; i < index.length; i++) newIndex[i] = index[i];

  let cursor = position.count, out = index.length;
  for (const { loop, centroid, normal } of frames) {
    // centre vertex: position/normal from the loop, skinning/uv copied from a rim vertex
    copyVertex(attributes, attrs, loop[0], cursor);
    if (attributes.position) attributes.position.setXYZ(cursor, centroid.x, centroid.y, centroid.z);
    if (attributes.normal) {
      // v1.8.6: the fan centre used to take the loop's FLAT normal, so the patch was lit differently
      // from the sleeve around it and read as a dark, straight-edged cut plane (the owner's
      // screenshot). Averaging the rim vertices' own normals makes the patch shade like the sleeve,
      // while the rim vertices keep their normals, so the fan interpolates smoothly out of the cloth.
      const avg = new THREE.Vector3();
      for (const i of loop) avg.add(_n.fromBufferAttribute(attrs.normal, i));
      // No hemisphere fix-up: the shader flips normals on back faces for DoubleSide materials, so the
      // patch should keep the cloth's own normal even when the fan faces the other way.
      if (avg.lengthSq() < 1e-6) avg.copy(normal); else avg.normalize();
      attributes.normal.setXYZ(cursor, avg.x, avg.y, avg.z);
    }
    const centre = cursor++;
    // winding: (a, b, centre) must face `normal`
    _a.fromBufferAttribute(position, loop[0]);
    _b.fromBufferAttribute(position, loop[1 % loop.length]);
    _c.copy(centroid);
    const probe = new THREE.Vector3().subVectors(_b, _a).cross(new THREE.Vector3().subVectors(_c, _a));
    const flip = probe.dot(normal) < 0;
    for (let i = 0; i < loop.length; i++) {
      const p = loop[i], q = loop[(i + 1) % loop.length];
      if (p === q) continue;
      if (flip) { newIndex[out++] = q; newIndex[out++] = p; newIndex[out++] = centre; }
      else { newIndex[out++] = p; newIndex[out++] = q; newIndex[out++] = centre; }
    }
  }
  newIndex.length = out;

  const g = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(attributes)) g.setAttribute(name, attr);
  g.setIndex(newIndex);
  g.name = geometry.name;
  // keep the array-material groups; the caps join the last one
  const groups = geometry.groups.length ? geometry.groups.map(x => ({ ...x })) : [];
  if (groups.length) groups[groups.length - 1].count = newIndex.length - groups[groups.length - 1].start;
  else if (Array.isArray(geometry.material)) groups.push({ start: 0, count: newIndex.length, materialIndex: 0 });
  for (const group of groups) g.addGroup(group.start, group.count, group.materialIndex);
  g.computeBoundingBox(); g.computeBoundingSphere();
  const after = boundaryLoops(newIndex).edges.length;
  return {
    geometry: g, caps: frames.length, addedTriangles: triangles,
    openEdgesBefore: edges.length, openEdgesAfter: after,
    cuts: split.cuts.length, seams: split.seams.length,
  };
}

/**
 * Cap every rim of `geometry`, repeating on the leftovers: a non-simple rim (a vertex used twice) can
 * leave a sliver behind after the first pass — on the real Sarbaz arm 26 rims went to 25 with one
 * 3-vertex sliver left, so a bounded second pass closes it.
 */
export function capOpenBoundaries(geometry, { maxLoops = 256, passes = 3 } = {}) {
  let g = geometry, caps = 0, triangles = 0, before = 0, after = 0;
  for (let pass = 0; pass < passes; pass++) {
    const r = capOnce(g, { maxLoops });
    if (pass === 0) before = r.openEdgesBefore;
    after = r.openEdgesAfter;
    if (!r.caps) break;                 // nothing left to cap
    g = r.geometry; caps += r.caps; triangles += r.addedTriangles;
    if (after === 0) break;
  }
  return { geometry: g, caps, addedTriangles: triangles, openEdgesBefore: before, openEdgesAfter: after };
}

/** View-model arm materials are shared with the third-person body: clone before changing the look. */
export function armShellMaterial(material) {
  if (!material) return material;
  const c = material.clone();
  c.side = THREE.DoubleSide;   // an open shell must never be a window into the arm
  c.shadowSide = THREE.FrontSide;
  return c;
}

function copyVertex(attributes, source, src, dst) {
  for (const [name, attr] of Object.entries(attributes)) {
    const size = attr.itemSize;
    for (let k = 0; k < size; k++) attr.array[dst * size + k] = source[name].array[src * size + k];
  }
}

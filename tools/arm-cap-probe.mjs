// Diagnostic probe (dev only): is the isolated first-person arm mesh an OPEN tube whose cut
// cross-section is inside the player's view?
//
// SkinViewArms keeps only the triangles skinned to the arm chain, so the mesh is cut at the
// shoulder. If that cut rim is inside the frustum, back-face culling turns the arm into a hollow
// tube — the player literally sees the inside of his own arm/hand. This probe measures:
//   * how many boundary (open) edges and loops the arm mesh has,
//   * where each loop sits in camera space,
//   * whether the loop projects inside the viewmodel frustum (VIEWMODEL_FOV, phone aspect),
//   * how many rim vertices are inside the screen.
//
// Usage: node tools/arm-cap-probe.mjs [body.glb]
import fs from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { SkinViewArms } from '../src/player/SkinViewArms.js';
import { rifleTargets, makeWeapon } from './arm-near-probe.mjs';

globalThis.self = globalThis; globalThis.window = globalThis;
const warn = console.warn; console.warn = () => {}; console.error = () => {};

export function load(file) {
  const buf = fs.readFileSync(file);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  return new Promise((res, rej) => new GLTFLoader().parse(ab, '', g => res(g.scene), rej));
}

/** Open edge analysis of an indexed BufferGeometry. */
export function boundaryLoops(geometry) {
  const idx = geometry.index?.array;
  if (!idx) return { edges: [], loops: [] };
  const count = new Map(); // "a,b" (sorted) -> times
  for (let i = 0; i + 2 < idx.length; i += 3) {
    const t = [idx[i], idx[i + 1], idx[i + 2]];
    for (let k = 0; k < 3; k++) {
      const a = t[k], b = t[(k + 1) % 3];
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      count.set(key, (count.get(key) || 0) + 1);
    }
  }
  const open = [];
  for (const [key, n] of count) if (n === 1) open.push(key.split(',').map(Number));
  // walk the open edges into loops
  const adj = new Map();
  for (const [a, b] of open) {
    if (!adj.has(a)) adj.set(a, []);
    if (!adj.has(b)) adj.set(b, []);
    adj.get(a).push(b); adj.get(b).push(a);
  }
  const seen = new Set(), loops = [];
  for (const [a] of open) {
    if (seen.has(a)) continue;
    const loop = [a]; seen.add(a);
    let prev = -1, cur = a;
    for (let guard = 0; guard < open.length + 4; guard++) {
      const next = (adj.get(cur) || []).find(v => v !== prev && !seen.has(v));
      if (next == null) break;
      loop.push(next); seen.add(next); prev = cur; cur = next;
    }
    if (loop.length >= 3) loops.push(loop);
  }
  return { edges: open, loops };
}

/** Where does each open loop sit on screen? (camera space = the arms' parent space) */
export function loopOnScreen(loop, mesh, camSpace, camera) {
  const pos = mesh.geometry.attributes.position, v = new THREE.Vector3();
  let inView = 0, minZ = Infinity;
  const ndc = [];
  for (const i of loop) {
    v.fromBufferAttribute(pos, i);
    if (mesh.isSkinnedMesh) mesh.applyBoneTransform(i, v);
    mesh.localToWorld(v);
    camSpace.worldToLocal(v);
    minZ = Math.min(minZ, v.z);
    const p = v.clone().project(camera);
    ndc.push(+p.x.toFixed(2), +p.y.toFixed(2));
    if (Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1 && p.z > -1 && p.z < 1) inView++;
  }
  return { size: loop.length, inView, minZ: +minZ.toFixed(3), ndc };
}

const VIEWMODEL_FOV = 62;
const ASPECT = 20 / 9; // tall phone in landscape: the worst case for horizontal view

if (import.meta.url === `file://${process.argv[1]}`) {
  const body = process.argv[2] || 'public/assets/characters/soldier/model.glb';
  const model = await load(body);
  const cam = new THREE.Object3D();
  const weapon = makeWeapon();
  cam.add(weapon);
  const arms = new SkinViewArms(model, { isolateWeights: true });
  if (!arms.ok) { warn('no usable arms in', body); process.exit(2); }
  cam.add(arms.group);
  cam.updateMatrixWorld(true);

  const targets = rifleTargets({ forward: 0.1 });
  for (let i = 0; i < 40; i++) arms.update(weapon, targets, 1 / 60);
  cam.updateMatrixWorld(true);

  const vcam = new THREE.PerspectiveCamera(VIEWMODEL_FOV, ASPECT, 0.01, 10);
  vcam.updateMatrixWorld(true);
  vcam.updateProjectionMatrix();

  const meshes = [];
  arms.model.traverse(o => { if (o.isSkinnedMesh && o.visible && o.geometry?.index) meshes.push(o); });
  const out = meshes.map((m) => {
    const { edges, loops } = boundaryLoops(m.geometry);
    return {
      mesh: m.name || '(unnamed)',
      triangles: m.geometry.index.count / 3,
      openEdges: edges.length,
      loops: loops.map(l => loopOnScreen(l, m, cam, vcam)).map(({ ndc, ...rest }) => rest),
    };
  });
  const totalLoops = out.reduce((s, m) => s + m.loops.length, 0);
  const visibleLoops = out.reduce((s, m) => s + m.loops.filter(l => l.inView > 0).length, 0);
  process.stdout.write(JSON.stringify({ body, aspect: ASPECT, fov: VIEWMODEL_FOV, stance: arms.stance, meshes: out, totalLoops, visibleLoops }, null, 1) + '\n');
  process.exit(visibleLoops ? 1 : 0);
}

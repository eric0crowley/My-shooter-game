// v0.9: the cut end of the first-person arms must never be on screen —
// any weapon, any pose we animate, any phone/desktop aspect ratio 4:3 … 21:9.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { extendViewArms, eyeInModelSpace, findArmRoots, worldVerticalFov, viewToWorldCameraSpace, VIEWMODEL_FOV } from '../src/player/ViewArms.js';

globalThis.self ??= globalThis;
async function loadGlb(file) {
  const buf = fs.readFileSync(new URL('../public/' + file, import.meta.url));
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const warn = console.warn, err = console.error; console.warn = console.error = () => {};
  try { return await new Promise((res, rej) => new GLTFLoader().parse(ab, '', g => res(g.scene), rej)); }
  finally { console.warn = warn; console.error = err; }
}

// Open (cut) edges of a mesh: edges used by exactly one triangle, after welding
// duplicated seam vertices by position. Grouped into connected loops; only
// loops wider than 4 cm count (a sleeve cut is ~8 cm across; glove meshes have
// many tiny open seams that are invisible).
function boundaryPoints(mesh, minSize = .04) {
  const g = mesh.geometry, pos = g.attributes.position;
  const key = i => `${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)},${pos.getZ(i).toFixed(4)}`;
  const idx = g.index ? Array.from(g.index.array) : [...Array(pos.count).keys()];
  const edges = new Map();
  for (let t = 0; t < idx.length; t += 3) for (let e = 0; e < 3; e++) {
    const a = key(idx[t + e]), b = key(idx[t + (e + 1) % 3]);
    const k = a < b ? a + '|' + b : b + '|' + a;
    edges.set(k, (edges.get(k) || 0) + 1);
  }
  const parent = new Map();
  const find = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  for (const [k, n] of edges) if (n === 1) {
    const [a, b] = k.split('|');
    if (!parent.has(a)) parent.set(a, a); if (!parent.has(b)) parent.set(b, b);
    parent.set(find(a), find(b));
  }
  const groups = new Map();
  for (const v of parent.keys()) { const r = find(v); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(new THREE.Vector3(...v.split(',').map(Number))); }
  const out = [];
  for (const pts of groups.values()) {
    const size = new THREE.Box3().setFromPoints(pts).getSize(new THREE.Vector3());
    if (Math.max(size.x, size.y, size.z) * mesh.matrixWorld.getMaxScaleOnAxis() >= minSize) out.push(...pts);
  }
  return out;
}

// Poses from Weapon.update(): idle, ADS, sprint, draw start, inspect peak.
const POSES = (aim) => [
  { name: 'idle', p: [0, 0, 0], r: [0, 0, 0] },
  { name: 'ads', p: [aim[0], aim[1], 0], r: [0, 0, 0], ads: true },
  { name: 'sprint', p: [.05, -.07, 0], r: [-.38, .55, .18] },
  { name: 'draw', p: [0, -.28, .05], r: [-.75, 0, .3] },
  { name: 'inspect', p: [-.1, .04, .06], r: [.08, .55, .35] },
  { name: 'recoil', p: [0, 0, .06], r: [.12, .02, 0] },
  { name: 'inspect-b', p: [-.05, .05, .02], r: [.45, -.2, -.5] },
  { name: 'reload-tilt', p: [-.02, -.13, .025], r: [.21, 0, -.5] },
  { name: 'bolt', p: [-.015, -.03, 0], r: [.06, 0, -.3] },
  { name: 'sprint+bob', p: [.07, -.1, 0], r: [-.42, .6, .2] },
];
const ASPECTS = [4 / 3, 16 / 10, 16 / 9, 2, 20 / 9, 21 / 9];

const RIGS = [
  { name: 'carbine (rifle)', file: 'openstrike/weapons/carbine.glb', pos: [.27, -.27, -.55], scale: 1, fov: 62, aim: [-.272, .165] },
  { name: 'shotgun', file: 'openstrike/weapons/shotgun.glb', pos: [.27, -.27, -.55], scale: 1, fov: 64, aim: [-.272, .165] },
  { name: 'D-50 pistol', file: 'third-party/dustline/view_deagle.glb', pos: [.24, -.23, -.55], scale: .68, fov: 72, aim: [-.24, .14] },
];

for (const rig of RIGS) {
  test(`v0.9 arms: no cut sleeve on screen — ${rig.name}`, async () => {
    const model = await loadGlb(rig.file);
    model.scale.setScalar(rig.scale); model.position.set(...rig.pos);
    // Only the eye-side half of each arm matters: the wrist cuff of a sleeve is
    // tucked inside the glove (and glove meshes have harmless open seams).
    // The split distance is measured on the original, un-stretched arm.
    const view = new THREE.Group(); view.add(model); view.updateMatrixWorld(true);
    const cuts = new Map();
    for (const arm of findArmRoots(model)) {
      let dmin = Infinity, dmax = 0;
      const tmp = new THREE.Vector3();
      arm.traverse(o => { if (!o.isMesh) return; const pos = o.geometry.attributes.position;
        for (let i = 0; i < pos.count; i++) { const d = tmp.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).length(); dmin = Math.min(dmin, d); dmax = Math.max(dmax, d); } });
      cuts.set(arm, (dmin + dmax) / 2);
    }
    const before = findArmRoots(model).length;
    assert.ok(before >= 2, 'both arms/hands found');
    const report = extendViewArms(model, eyeInModelSpace(model), process.env.NO_ARM_FIX ? { extend: 0 } : undefined);
    assert.equal(report.length, before);
    for (const r of report) assert.ok(r.moved > 0, r.name + ' stretched');
    model.updateMatrixWorld(true);
    view.updateMatrixWorld(true);
    // The rim of each original eye-side sleeve end must be off screen.
    const pts = [];
    for (const r of report) for (const { mesh, indices } of r.ends) {
      const pos = mesh.geometry.attributes.position;
      for (const i of indices) pts.push({ o: mesh, p: new THREE.Vector3().fromBufferAttribute(pos, i) });
    }
    assert.ok(pts.length > 0, 'arm meshes have open edges to check');
    const cam = new THREE.PerspectiveCamera(rig.fov, 1, .01, 10);
    const failures = [];
    for (const pose of POSES(rig.aim)) {
      view.position.set(...pose.p); view.rotation.set(...pose.r); view.updateMatrixWorld(true);
      for (const aspect of ASPECTS) {
        cam.aspect = aspect; cam.fov = pose.ads ? rig.fov - 8 : rig.fov; cam.updateProjectionMatrix();
        for (const { o, p } of pts) {
          const v = p.clone().applyMatrix4(o.matrixWorld);
          if (v.z > -.01) continue; // behind the near plane
          v.project(cam);
          if (Math.abs(v.x) < 1 && Math.abs(v.y) < 1) { failures.push(`${pose.name} @${aspect.toFixed(2)}`); if (process.env.DEBUG_ARMS) process.stderr.write("DBG " + o.name + " " + p.clone().applyMatrix4(o.matrixWorld).toArray().map(x => x.toFixed(3)).join(",") + "\n"); break; }
        }
      }
    }
    assert.deepEqual([...new Set(failures)], [], 'cut sleeve edge visible in: ' + failures.join(', '));
  });
}

test('v0.9 arms: extension stretches only the eye-side end of a tube', () => {
  // A 30 cm open cylinder along +Z with the "hand" at z = -.3, eye at z = +.5.
  const geo = new THREE.CylinderGeometry(.04, .04, .3, 12, 6, true); geo.rotateX(Math.PI / 2); geo.translate(0, 0, -.15);
  const root = new THREE.Group(); const arm = new THREE.Group(); arm.name = 'arm_l';
  arm.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial())); root.add(arm);
  const [r] = extendViewArms(root, new THREE.Vector3(0, 0, .5), { extend: .5 });
  const box = new THREE.Box3().setFromObject(root);
  assert.ok(r.moved > 0);
  assert.ok(box.max.z > .45, 'eye-side end pushed back ' + box.max.z);
  assert.ok(Math.abs(box.min.z + .3) < 1e-6, 'hand end untouched');
  assert.notEqual(arm.children[0].geometry, geo, 'shared geometry is cloned, not mutated');
});

test('v0.9 camera: world FOV keeps the 16:9 horizontal view on wide phones', () => {
  assert.ok(Math.abs(worldVerticalFov(16 / 9) - 75) < 1e-6);
  const a52 = worldVerticalFov(2400 / 1080);            // Galaxy A52 landscape
  assert.ok(a52 > 60 && a52 < 64, 'A52 vertical FOV ' + a52);
  assert.ok(worldVerticalFov(4 / 3) <= 85 && worldVerticalFov(4) >= 55);
  assert.ok(VIEWMODEL_FOV >= 55 && VIEWMODEL_FOV <= 65);
  // a viewmodel point keeps its pixel when re-expressed for the world camera
  const p = new THREE.Vector3(.1, -.08, -.6);
  const vc = new THREE.PerspectiveCamera(62, 2, .01, 10), wc = new THREE.PerspectiveCamera(75, 2, .1, 200);
  const a = p.clone().project(vc), b = viewToWorldCameraSpace(p.clone(), 62, 75).project(wc);
  assert.ok(Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6);
});

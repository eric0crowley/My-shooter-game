// Re-skin a Mixamo-rigged character (e.g. from Sketchfab, CC0/CC-BY) onto the game's UAL soldier skeleton.
//
//   GLTF_TOOLS=~/.cache/gltf-tools/node_modules node tools/sketchfab-retarget.mjs in.glb out.glb [yawDeg]
//
// 1. normalise the character (face the same way, same head height, feet on the ground);
// 2. pose its Mixamo skeleton so every limb points the way the UAL rest pose points (CPU skinning);
// 3. stretch each limb along its axis to the UAL bone length (so joints coincide);
// 4. write plain meshes whose JOINTS_0 index the UAL skin's joint order and whose positions are in the
//    soldier's bind space. At runtime the meshes are bound to any actor's existing UAL skeleton, so every
//    animation, the gun socket (hand_r) and the hit boxes work unchanged.
import * as THREE from 'three';
import path from 'node:path';
import os from 'node:os';

const tools = process.env.GLTF_TOOLS || path.join(os.homedir(), '.cache/gltf-tools/node_modules');
const { NodeIO } = await import(path.join(tools, '@gltf-transform/core/dist/index.js'));
const [inFile, outFile, yawArg] = process.argv.slice(2);
const UAL = new URL('../public/third-party/ual-characters/soldier.glb', import.meta.url).pathname;
const io = new NodeIO();

function worldMatrices(doc) {
  const out = new Map();
  const visit = (node, parent) => {
    const m = new THREE.Matrix4().fromArray(node.getMatrix());
    const w = parent ? parent.clone().multiply(m) : m;
    out.set(node, w);
    for (const c of node.listChildren()) visit(c, w);
  };
  for (const scene of doc.getRoot().listScenes()) for (const n of scene.listChildren()) visit(n, null);
  return out;
}
const pos = m => new THREE.Vector3().setFromMatrixPosition(m);
const clean = n => n.replace(/^mixamorig:?/, '').replace(/_\d+$/, '').replace(/_end$/, '');

// ---- UAL reference -------------------------------------------------------------------------
const ual = await io.read(UAL);
const uW = worldMatrices(ual);
const uSkin = ual.getRoot().listSkins()[0];
const uJoints = uSkin.listJoints();
const uIndex = new Map(uJoints.map((j, i) => [j.getName(), i]));
const uPos = new Map(uJoints.map(j => [j.getName(), pos(uW.get(j))]));
// bind space of the soldier mesh: W_j * IB_j (identical for every joint at rest)
const uIB = uSkin.getInverseBindMatrices().getArray();
const S = uW.get(uJoints[5]).clone().multiply(new THREE.Matrix4().fromArray(uIB, 5 * 16));
const Sinv = S.clone().invert();
{ // sanity: rest == bind
  const S2 = uW.get(uJoints[40]).clone().multiply(new THREE.Matrix4().fromArray(uIB, 40 * 16));
  const d = S.elements.reduce((a, v, i) => Math.max(a, Math.abs(v - S2.elements[i])), 0);
  if (d > 1e-3) console.warn('UAL rest differs from bind by', d);
}

// Mixamo → UAL
const MAP = { Hips: 'pelvis', Spine: 'spine_01', Spine1: 'spine_02', Spine2: 'spine_03', Neck: 'neck_01', Head: 'Head', HeadTop_End: 'Head' };
for (const [s, u] of [['Left', 'l'], ['Right', 'r']]) {
  Object.assign(MAP, {
    [`${s}Shoulder`]: `clavicle_${u}`, [`${s}Arm`]: `upperarm_${u}`, [`${s}ForeArm`]: `lowerarm_${u}`, [`${s}Hand`]: `hand_${u}`,
    [`${s}UpLeg`]: `thigh_${u}`, [`${s}Leg`]: `calf_${u}`, [`${s}Foot`]: `foot_${u}`, [`${s}ToeBase`]: `ball_${u}`, [`${s}Toe_End`]: `ball_${u}`,
  });
  for (const [f, uf] of [['Thumb', 'thumb'], ['Index', 'index'], ['Middle', 'middle'], ['Ring', 'ring'], ['Pinky', 'pinky']]) {
    for (let k = 1; k <= 4; k++) MAP[`${s}Hand${f}${k}`] = `${uf}_0${Math.min(k, 3)}_${u}`;
  }
}
// limb axes to align: mixamo bone → its child (and the matching UAL pair)
const AXES = [['Spine', 'Spine1'], ['Spine1', 'Spine2'], ['Spine2', 'Neck'], ['Neck', 'Head']];
for (const s of ['Left', 'Right']) {
  AXES.push([`${s}Shoulder`, `${s}Arm`], [`${s}Arm`, `${s}ForeArm`], [`${s}ForeArm`, `${s}Hand`], [`${s}Hand`, `${s}HandMiddle1`],
    [`${s}UpLeg`, `${s}Leg`], [`${s}Leg`, `${s}Foot`], [`${s}Foot`, `${s}ToeBase`]);
  for (const f of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']) AXES.push([`${s}Hand${f}1`, `${s}Hand${f}2`], [`${s}Hand${f}2`, `${s}Hand${f}3`]);
}
const AXIS = new Map(AXES);

// ---- character -----------------------------------------------------------------------------
const doc = await io.read(inFile);
const W = worldMatrices(doc);
const skin = doc.getRoot().listSkins()[0];
const joints = skin.listJoints();
const IB = skin.getInverseBindMatrices().getArray();
const jName = joints.map(j => clean(j.getName() || ''));
const byName = new Map(jName.map((n, i) => [n, i]));
const skinM = joints.map((j, i) => W.get(j).clone().multiply(new THREE.Matrix4().fromArray(IB, i * 16)));
const bindW = joints.map(j => pos(W.get(j)));

// bind-pose vertices in world space
const prims = [];
for (const node of doc.getRoot().listNodes()) {
  const mesh = node.getMesh(); if (!mesh || !node.getSkin()) continue;
  for (const p of mesh.listPrimitives()) {
    const P = p.getAttribute('POSITION').getArray(), N = p.getAttribute('NORMAL')?.getArray();
    const J = p.getAttribute('JOINTS_0').getArray(), Wt = p.getAttribute('WEIGHTS_0').getArray();
    const n = P.length / 3, v = new Float32Array(n * 3), nn = new Float32Array(n * 3);
    const t = new THREE.Vector3(), acc = new THREE.Vector3(), tn = new THREE.Vector3(), accn = new THREE.Vector3(), m3 = new THREE.Matrix3();
    for (let i = 0; i < n; i++) {
      acc.set(0, 0, 0); accn.set(0, 0, 0);
      for (let k = 0; k < 4; k++) {
        const w = Wt[i * 4 + k]; if (!w) continue;
        const M = skinM[J[i * 4 + k]];
        acc.addScaledVector(t.fromArray(P, i * 3).applyMatrix4(M), w);
        if (N) accn.addScaledVector(tn.fromArray(N, i * 3).applyMatrix3(m3.getNormalMatrix(M)), w);
      }
      acc.toArray(v, i * 3); accn.normalize().toArray(nn, i * 3);
    }
    prims.push({ node, p, v, nn, J, Wt, n });
  }
}

// normalise: facing, height, ground
const uFwd = new THREE.Vector3().subVectors(uPos.get('ball_l'), uPos.get('foot_l')).add(new THREE.Vector3().subVectors(uPos.get('ball_r'), uPos.get('foot_r'))).setY(0).normalize();
const cFwd = new THREE.Vector3().subVectors(bindW[byName.get('LeftToeBase')], bindW[byName.get('LeftFoot')]).add(new THREE.Vector3().subVectors(bindW[byName.get('RightToeBase')], bindW[byName.get('RightFoot')])).setY(0).normalize();
let yaw = Math.atan2(uFwd.x, uFwd.z) - Math.atan2(cFwd.x, cFwd.z);
if (yawArg) yaw = THREE.MathUtils.degToRad(+yawArg);
let minY = Infinity; for (const q of prims) for (let i = 1; i < q.v.length; i += 3) minY = Math.min(minY, q.v[i]);
const uHead = uPos.get('Head').y, cHead = bindW[byName.get('Head')].y - minY;
const scale = uHead / cHead;
const hips = bindW[byName.get('Hips')], uPel = uPos.get('pelvis');
const G = new THREE.Matrix4().makeTranslation(uPel.x, 0, uPel.z)
  .multiply(new THREE.Matrix4().makeRotationY(yaw))
  .multiply(new THREE.Matrix4().makeScale(scale, scale, scale))
  .multiply(new THREE.Matrix4().makeTranslation(-hips.x, -minY, -hips.z));
const Grot = new THREE.Matrix3().getNormalMatrix(G);
for (const q of prims) for (let i = 0; i < q.n; i++) {
  const t = new THREE.Vector3().fromArray(q.v, i * 3).applyMatrix4(G); t.toArray(q.v, i * 3);
  const tn = new THREE.Vector3().fromArray(q.nn, i * 3).applyMatrix3(Grot).normalize(); tn.toArray(q.nn, i * 3);
}
const b = bindW.map(p => p.clone().applyMatrix4(G));
console.log('yaw', THREE.MathUtils.radToDeg(yaw).toFixed(1), 'scale', scale.toFixed(4));

// pose: per joint rotation Δ (world), aligned to UAL limb directions; then stretch to UAL lengths
const parentIdx = joints.map(j => { const par = j.getParentNode?.() ?? null; return par ? joints.indexOf(par) : -1; });
// gltf-transform has no getParentNode on older versions: derive from children
if (parentIdx.every(x => x === -1)) joints.forEach((j, i) => j.listChildren().forEach(c => { const k = joints.indexOf(c); if (k >= 0) parentIdx[k] = i; }));
const order = []; const seen = new Set();
const pushJ = i => { if (seen.has(i)) return; if (parentIdx[i] >= 0) pushJ(parentIdx[i]); seen.add(i); order.push(i); };
joints.forEach((_, i) => pushJ(i));
const D = joints.map(() => new THREE.Quaternion()), P = joints.map(() => new THREE.Vector3());
const Y = []; // per joint: { o: origin (b_k), D, p: UAL target origin, axis, s }
for (const i of order) {
  const par = parentIdx[i];
  if (par < 0) { P[i].copy(b[i]); D[i].identity(); }
  else { P[i].copy(b[i]).sub(b[par]).applyQuaternion(D[par]).add(P[par]); D[i].copy(D[par]); }
  const child = AXIS.get(jName[i]);
  const u = MAP[jName[i]];
  if (child && byName.has(child) && u && MAP[child] && uPos.has(MAP[child])) {
    const c = byName.get(child);
    const cur = new THREE.Vector3().subVectors(b[c], b[i]).applyQuaternion(D[i]).normalize();
    const tgt = new THREE.Vector3().subVectors(uPos.get(MAP[child]), uPos.get(u)).normalize();
    D[i].premultiply(new THREE.Quaternion().setFromUnitVectors(cur, tgt));
  }
}
// per-joint affine: v → p_u + A (D (v - b_k)), A stretches along the (aligned) limb to the UAL length
const xf = joints.map((_, i) => {
  const name = jName[i];
  const u = MAP[name];
  const own = u && MAP[name] === u && !/(_End|4)$/.test(name);
  let k = i; while (!(MAP[jName[k]] && !/(_End|4)$/.test(jName[k])) && parentIdx[k] >= 0) k = parentIdx[k];
  const ref = own ? i : k; const refU = MAP[jName[ref]] || 'pelvis';
  const child = AXIS.get(jName[ref]);
  let axis = null, s = 1;
  if (child && byName.has(child) && uPos.has(MAP[child])) {
    const c = byName.get(child);
    const lenC = new THREE.Vector3().subVectors(b[c], b[ref]).length();
    const lenU = new THREE.Vector3().subVectors(uPos.get(MAP[child]), uPos.get(refU)).length();
    s = THREE.MathUtils.clamp(lenU / Math.max(1e-6, lenC), .6, 1.6);
    axis = new THREE.Vector3().subVectors(uPos.get(MAP[child]), uPos.get(refU)).normalize();
  }
  return { b: b[ref], D: D[ref], p: uPos.get(refU), axis, s, u: uIndex.get(refU) ?? uIndex.get('pelvis') };
});
const apply = (x, v, out) => {
  out.copy(v).sub(x.b).applyQuaternion(x.D);
  if (x.axis && x.s !== 1) out.addScaledVector(x.axis, (x.s - 1) * out.dot(x.axis));
  return out.add(x.p);
};

// write back
const t = new THREE.Vector3(), o = new THREE.Vector3(), acc = new THREE.Vector3(), nacc = new THREE.Vector3(), tn = new THREE.Vector3();
const scene = doc.getRoot().listScenes()[0];
const keep = [];
let tris = 0;
for (const q of prims) {
  const pos2 = new Float32Array(q.n * 3), nor2 = new Float32Array(q.n * 3), j2 = new Uint8Array(q.n * 4), w2 = new Float32Array(q.n * 4);
  for (let i = 0; i < q.n; i++) {
    t.fromArray(q.v, i * 3); acc.set(0, 0, 0); nacc.set(0, 0, 0);
    const merged = new Map();
    for (let k = 0; k < 4; k++) {
      const w = q.Wt[i * 4 + k]; if (!w) continue;
      const x = xf[q.J[i * 4 + k]];
      acc.addScaledVector(apply(x, t, o), w);
      nacc.addScaledVector(tn.fromArray(q.nn, i * 3).applyQuaternion(x.D), w);
      merged.set(x.u, (merged.get(x.u) || 0) + w);
    }
    acc.applyMatrix4(Sinv).toArray(pos2, i * 3);
    nacc.transformDirection(Sinv).toArray(nor2, i * 3);
    const top = [...merged].sort((a, c) => c[1] - a[1]).slice(0, 4);
    const sum = top.reduce((a, c) => a + c[1], 0) || 1;
    top.forEach(([u, w], k) => { j2[i * 4 + k] = u; w2[i * 4 + k] = w / sum; });
  }
  q.p.getAttribute('POSITION').setArray(pos2);
  if (q.p.getAttribute('NORMAL')) q.p.getAttribute('NORMAL').setArray(nor2);
  else q.p.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(nor2).setBuffer(doc.getRoot().listBuffers()[0]));
  q.p.getAttribute('JOINTS_0').setArray(j2);
  q.p.getAttribute('WEIGHTS_0').setArray(w2);
  tris += (q.p.getIndices()?.getCount() ?? q.n) / 3;
}
// flatten: mesh nodes at identity under the scene root; drop the old skeleton, skin and animations
for (const q of prims) { if (!keep.includes(q.node)) keep.push(q.node); }
for (const n of keep) { n.setSkin(null); n.setMatrix(new THREE.Matrix4().identity().toArray()); }
for (const s of doc.getRoot().listScenes()) for (const c of s.listChildren()) s.removeChild(c);
keep.forEach((n, i) => { n.setName('sf-part-' + i); for (const par of n.listParents()) if (par.propertyType === 'Node') par.removeChild(n); scene.addChild(n); });
for (const n of doc.getRoot().listNodes()) if (!keep.includes(n)) n.dispose();
for (const sk of doc.getRoot().listSkins()) sk.dispose();
for (const a of doc.getRoot().listAnimations()) a.dispose();
await io.write(outFile, doc);
console.log('wrote', outFile, 'parts', keep.length, 'tris', tris);

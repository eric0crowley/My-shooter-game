// Retarget a Mixamo-rig clip from another character onto an own-rig operator (e.g. the Immortal) and
// store it in one of its clip packs.
//   GLTF_TOOLS=$HOME/.cache/gt/node_modules node tools/retarget-clip.mjs \
//     source.glb "Rifle_stand" public/assets/characters/immortal/model.glb \
//     public/assets/characters/immortal/clips-core.glb rifleIdle [fps=30] [upper|full]
//
// Method (rest-pose independent, so an A-pose target takes a T-pose source):
//   for each bone, R_src(t) = Q_src_world(t) · Q_src_world(rest)⁻¹ is the source's rotation away from its
//   rest pose; C = the rotation taking the target's rest bone direction onto the source's rest bone
//   direction. The target's world rotation is R_src(t) · C · Q_tgt_world(rest), so the target bone points
//   exactly where the source bone points and keeps the source's twist. World rotations → local, root first.
// Bone names are matched after stripping "mixamorig", ":" and Sketchfab's "_NN" suffixes.
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as THREE from 'three';
import { loadWithoutImages } from '../test-support/glb-helper.js';

const [srcF, clipName, tgtF, packF, newId, FPS = '30', MODE = 'upper'] = process.argv.slice(2);
if (!newId) throw new Error('usage: retarget-clip.mjs source.glb clip target.glb pack.glb newId [fps] [upper|full]');
const req = createRequire(path.join(process.env.GLTF_TOOLS, 'x.js'));
const imp = (m) => import(pathToFileURL(req.resolve(m)).href);
const { NodeIO } = await imp('@gltf-transform/core');
const { ALL_EXTENSIONS } = await imp('@gltf-transform/extensions');

const norm = (n) => n.replace(/^mixamorig:?/i, '').replace(/_\d+$/, '');
const UPPER = /^(Spine|Spine1|Spine2|Neck|Head|(Left|Right)(Shoulder|Arm|ForeArm|Hand))$/;
const FULL = /^(Hips|Spine|Spine1|Spine2|Neck|Head|(Left|Right)(Shoulder|Arm|ForeArm|Hand|UpLeg|Leg|Foot|ToeBase))$/;
const want = MODE === 'full' ? FULL : UPPER;
const CHILD = { Hips: 'Spine', Spine: 'Spine1', Spine1: 'Spine2', Spine2: 'Neck', Neck: 'Head', Head: null };
for (const s of ['Left', 'Right']) Object.assign(CHILD, { [s + 'Shoulder']: s + 'Arm', [s + 'Arm']: s + 'ForeArm', [s + 'ForeArm']: s + 'Hand', [s + 'Hand']: s + 'HandMiddle1', [s + 'UpLeg']: s + 'Leg', [s + 'Leg']: s + 'Foot', [s + 'Foot']: s + 'ToeBase', [s + 'ToeBase']: null });

const fileUrl = (f) => pathToFileURL(path.resolve(f));
const src = await loadWithoutImages(fileUrl(srcF)), tgt = await loadWithoutImages(fileUrl(tgtF));
const clip = src.animations.find(a => a.name === clipName);
if (!clip) throw new Error(`clip ${clipName} not in ${srcF}: ${src.animations.map(a => a.name).join(', ')}`);
const bonesOf = (root) => { const m = {}; root.traverse(o => { if (o.isBone || /Hips/.test(o.name)) { const k = norm(o.name); if (!m[k]) m[k] = o; } }); return m; };
const S = bonesOf(src.scene), T = bonesOf(tgt.scene);
const names = Object.keys(CHILD).filter(n => want.test(n) && S[n] && T[n]);
// hierarchy order (parents first) on the target
const depth = (o) => { let d = 0; while (o.parent) { d++; o = o.parent; } return d; };
names.sort((a, b) => depth(T[a]) - depth(T[b]));

const wq = (o) => o.getWorldQuaternion(new THREE.Quaternion());
const wp = (o) => new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
const dirOf = (M, n) => {
  const c = CHILD[n] && M[CHILD[n]];
  if (c) return wp(c).sub(wp(M[n])).normalize();
  const kids = M[n].children.filter(k => k.isBone); // fallback: first bone child
  return kids.length ? wp(kids[0]).sub(wp(M[n])).normalize() : null;
};
// facing of each rig at rest: forward = up × (left hip − right hip)
const facing = (M) => { const lr = wp(M.LeftUpLeg).sub(wp(M.RightUpLeg)); lr.y = 0; lr.normalize(); return new THREE.Vector3().crossVectors(lr, new THREE.Vector3(0, 1, 0)).negate(); };
src.scene.updateMatrixWorld(true); tgt.scene.updateMatrixWorld(true);
const fS = facing(S), fT = facing(T);
const G = new THREE.Quaternion().setFromUnitVectors(fS, fT); // source world → target world (yaw)
const Gi = G.clone().invert();
const rest = {};
for (const n of names) {
  const dS = dirOf(S, n), dT = dirOf(T, n);
  const C = dS && dT ? new THREE.Quaternion().setFromUnitVectors(dT, dS.clone().applyQuaternion(G)) : new THREE.Quaternion();
  rest[n] = { qS: wq(S[n]), qT: wq(T[n]), C, local0: T[n].quaternion.clone() };
}
const mixer = new THREE.AnimationMixer(src.scene); mixer.clipAction(clip).play();
const fps = +FPS, N = Math.max(2, Math.round(clip.duration * fps) + 1);
const times = new Float32Array(N), out = Object.fromEntries(names.map(n => [n, new Float32Array(N * 4)]));
for (let i = 0; i < N; i++) {
  const t = Math.min(clip.duration, i / fps); times[i] = t;
  mixer.setTime(t); src.scene.updateMatrixWorld(true);
  for (const n of names) T[n].quaternion.copy(rest[n].local0); // start from rest each frame
  tgt.scene.updateMatrixWorld(true);
  for (const n of names) {
    const r = rest[n];
    const Rs = wq(S[n]).multiply(r.qS.clone().invert());          // source delta (source world)
    const R = G.clone().multiply(Rs).multiply(Gi);                 // in target world
    const want = R.multiply(r.C).multiply(r.qT);                   // target world rotation
    const parentQ = wq(T[n].parent);
    T[n].quaternion.copy(parentQ.invert().multiply(want)).normalize();
    T[n].updateMatrixWorld(true);
    T[n].quaternion.toArray(out[n], i * 4);
  }
}
// sign continuity (no flips between keys)
for (const n of names) { const a = out[n]; for (let i = 1; i < N; i++) { const d = a[i*4]*a[i*4-4] + a[i*4+1]*a[i*4-3] + a[i*4+2]*a[i*4-2] + a[i*4+3]*a[i*4-1]; if (d < 0) for (let k = 0; k < 4; k++) a[i*4+k] *= -1; } }

// write into the pack
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(packF);
const root = doc.getRoot(), buf = root.listBuffers()[0];
for (const a of root.listAnimations()) if (a.getName() === newId) { for (const s of a.listSamplers()) { s.getInput()?.dispose(); s.getOutput()?.dispose(); s.dispose(); } for (const c of a.listChannels()) c.dispose(); a.dispose(); }
const nodes = new Map(root.listNodes().map(nd => [nd.getName(), nd]));
const anim = doc.createAnimation(newId);
const input = doc.createAccessor().setType('SCALAR').setArray(times).setBuffer(buf);
let n0 = 0;
for (const n of names) {
  const nd = nodes.get(n) || [...nodes.values()].find(x => norm(x.getName()) === n);
  if (!nd) continue;
  const output = doc.createAccessor().setType('VEC4').setArray(out[n]).setBuffer(buf);
  const smp = doc.createAnimationSampler().setInput(input).setOutput(output).setInterpolation('LINEAR');
  anim.addSampler(smp).addChannel(doc.createAnimationChannel().setTargetNode(nd).setTargetPath('rotation').setSampler(smp));
  n0++;
}
await io.write(packF, doc);
console.log(`${newId}: ${n0} bones, ${N} keys @${fps} fps, ${clip.duration.toFixed(2)} s → ${packF}`);

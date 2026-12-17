// The rifle hold comes from mocap rifle clips retargeted onto the operator (tools/retarget-clip.mjs →
// pack ids rifleIdle / rifleRun): third person plays their upper body over the operator's own legs,
// first person copies the trigger-arm shape. The stealth walk of the source pack (human_000008) is NOT
// used: it folds the torso ~20° forward ("leaning through a window").
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { loadWithoutImages } from '../test-support/glb-helper.js';
import { RIFLE_HOLD, ClipPoseLayer, HOLD_BONES } from '../src/characters/RifleRig.js';
import { OwnRigPuppet } from '../src/characters/OwnRig.js';
import { HOLD_WEIGHT } from '../src/player/ThirdPerson.js';
import { SkinViewArms, handTargetsFrom } from '../src/player/SkinViewArms.js';
import { eyeInModelSpace, extendViewArms } from '../src/player/ViewArms.js';

const pub = (p) => new URL(`../public/${p}`, import.meta.url);
const load = async () => {
  const body = (await loadWithoutImages(pub('assets/characters/immortal/model.glb'))).scene;
  const pack = (await loadWithoutImages(pub('assets/characters/immortal/clips-core.glb'))).animations;
  return { body, clip: pack.find(c => c.name === 'rifleIdle'), run: pack.find(c => c.name === 'rifleRun'), idle: pack.find(c => c.name === 'idle'), pack };
};

test('the core pack ships the rifle idle/run clips with upper-body tracks', async () => {
  const { clip, run } = await load();
  assert.ok(clip && run, 'rifleIdle + rifleRun in clips-core.glb');
  assert.ok(!clip.tracks.some(t => /UpLeg|Hips/.test(t.name)), 'upper body only: the legs stay the operator\'s');
  const upper = clip.tracks.filter(t => HOLD_BONES.test(t.name.split('.')[0]));
  assert.ok(upper.length >= 10, `upper-body tracks: ${upper.length}`);
});

test('RIFLE_HOLD matches the arm shape measured from the clip', async () => {
  const { body, clip, idle } = await load();
  const mixer = new THREE.AnimationMixer(body); mixer.clipAction(idle).play();
  const layer = new ClipPoseLayer(clip, body);
  const P = (n) => new THREE.Vector3().setFromMatrixPosition(body.getObjectByName(n).matrixWorld);
  const N = 12, el = { r: 0, l: 0 }, pole = { r: new THREE.Vector3(), l: new THREE.Vector3() };
  for (let i = 0; i < N; i++) {
    mixer.setTime(0); layer.time = 0; layer.apply(clip.duration * i / N, 1); body.updateMatrixWorld(true);
    const hq = body.getObjectByName('Hips').getWorldQuaternion(new THREE.Quaternion());
    const f = new THREE.Vector3(0, 0, 1).applyQuaternion(hq); f.y = 0; f.normalize();
    const yaw = Math.atan2(f.x, f.z);
    for (const [s, S] of [['r', 'Right'], ['l', 'Left']]) {
      const A = P(S + 'Arm'), E = P(S + 'ForeArm'), H = P(S + 'Hand');
      el[s] += THREE.MathUtils.radToDeg(A.clone().sub(E).angleTo(H.clone().sub(E))) / N;
      const dir = H.clone().sub(A).normalize(), off = E.clone().sub(A); off.addScaledVector(dir, -off.dot(dir)).normalize();
      off.applyAxisAngle(new THREE.Vector3(0, 1, 0), -yaw); pole[s].add(new THREE.Vector3(-off.x, off.y, off.z));
    }
  }
  for (const s of ['r', 'l']) {
    assert.ok(Math.abs(el[s] - RIFLE_HOLD.elbow[s]) < 5, `${s} elbow ${el[s].toFixed(1)} vs ${RIFLE_HOLD.elbow[s]}`);
    const dot = pole[s].normalize().dot(new THREE.Vector3(...RIFLE_HOLD.pole[s]).normalize());
    assert.ok(dot > .95, `${s} pole direction (dot ${dot.toFixed(3)})`);
  }
});

test('the rifle hold stands upright: torso lean and head reach stay small', async () => {
  const { body, clip, idle } = await load();
  const mixer = new THREE.AnimationMixer(body); mixer.clipAction(idle).play();
  const layer = new ClipPoseLayer(clip, body);
  const P = (n) => new THREE.Vector3().setFromMatrixPosition(body.getObjectByName(n).matrixWorld);
  for (const f of [0, .25, .5, .75]) {
    mixer.setTime(0); layer.time = 0; layer.apply(clip.duration * f, 1); body.updateMatrixWorld(true);
    const lr = P('LeftUpLeg').sub(P('RightUpLeg')); lr.y = 0; lr.normalize();
    const fwd = new THREE.Vector3().crossVectors(lr, new THREE.Vector3(0, 1, 0)); // (left × up) = forward: the model faces +Z, its left is +X
    const sp = P('Neck').sub(P('Hips'));
    const lean = THREE.MathUtils.radToDeg(Math.atan2(sp.dot(fwd), sp.y));
    assert.ok(lean < 10, `torso lean ${lean.toFixed(1)}° forward at t=${f}`);
    const sm = P('LeftArm').add(P('RightArm')).multiplyScalar(.5);
    assert.ok(P('Head').sub(sm).dot(fwd) < .07, 'head over the shoulders, not pushed forward');
  }
});

test('ClipPoseLayer overrides only the upper body, by weight', async () => {
  const { body, clip } = await load();
  const layer = new ClipPoseLayer(clip, body);
  assert.ok(layer.size >= 10);
  const spine = body.getObjectByName('LeftArm'), leg = body.getObjectByName('LeftUpLeg');
  const s0 = spine.quaternion.clone(), l0 = leg.quaternion.clone();
  layer.apply(0, 0); assert.ok(spine.quaternion.angleTo(s0) < 1e-6, 'weight 0 leaves the pose');
  layer.apply(.3, 1);
  const tr = clip.tracks.find(t => t.name === 'LeftArm.quaternion'), v = tr.createInterpolant().evaluate(layer.time);
  assert.ok(spine.quaternion.angleTo(new THREE.Quaternion(v[0], v[1], v[2], v[3]).normalize()) < 1e-4, 'weight 1 = clip pose');
  assert.ok(leg.quaternion.angleTo(l0) < 1e-6, 'legs untouched');
  assert.ok(layer.tracks.some(t => t.bone.name === 'Spine2'), 'the spine follows the clip (upright stance)');
});

test('own-rig puppet blends the rifle hold in, and drops it for emotes; no hold while sprinting', async () => {
  const { body, pack } = await load();
  const asset = { scene: body, clips: new Map(pack.map(c => [c.name, c])), item: {} };
  const p = new OwnRigPuppet(asset);
  assert.ok(p.holds.idle && p.holds.run, 'idle + run hold layers');
  p.play('walk'); p.holdTarget = 1;
  for (let i = 0; i < 30; i++) p.update(1 / 30);
  assert.ok(p.holdWeight > .9, `blended in (${p.holdWeight.toFixed(2)})`);
  p.emote('jump'); for (let i = 0; i < 15; i++) p.update(1 / 30);
  assert.ok(p.holdWeight < .2, `emote releases the hold (${p.holdWeight.toFixed(2)})`);
  assert.equal(HOLD_WEIGHT.sprint, 0);
  assert.equal(HOLD_WEIGHT.ready, 1);
  p.dispose();
});

test('first-person rifle arms take the clip shape: trigger elbow ≈ clip, support shoulder forward', async () => {
  const { body } = await load();
  const cam = new THREE.PerspectiveCamera(); new THREE.Scene().add(cam); cam.updateMatrixWorld(true);
  const arms = new SkinViewArms(body, {}); cam.add(arms.group);
  const m = (await loadWithoutImages(pub('openstrike/weapons/carbine.glb'))).scene; m.position.set(.27, -.27, -.55);
  extendViewArms(m, eyeInModelSpace(m)); const t = handTargetsFrom(m, eyeInModelSpace(m));
  cam.add(m); m.updateMatrixWorld(true);
  for (let i = 0; i < 40; i++) arms.update(m, t);
  const A = arms.rig.arms.r, P = (o) => new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
  const r = THREE.MathUtils.radToDeg(P(A.arm).sub(P(A.fore)).angleTo(P(A.hand).sub(P(A.fore))));
  assert.ok(Math.abs(r - RIFLE_HOLD.elbow.r) < 8, `trigger elbow ${r.toFixed(0)}°`);
  assert.ok(arms.stance.phi < 0, 'bladed toward the support side');
  const e = arms.reachError(m, t); assert.ok(e.r < .01 && e.l < .01);
});

test('all 8 weapon grip calibrations have orthogonal hand axes and zero reach error on SkinViewArms', async () => {
  const { applyExtraCalibration } = await import('../src/player/ExtraWeaponCalibrations.js');
  const { VIEW_PROFILES, bindViewProfile, resolveViewCalibration } = await import('../src/player/ViewCalibration.js');
  const { body } = await load();
  const weapons = [
    ['carbine', 'openstrike/weapons/carbine.glb', 'carbine', 'os-carbine-v1'],
    ['deagle', 'third-party/dustline/view_deagle.glb', 'view_deagle', 'dustline-deagle-v1'],
    ['ak47', 'third-party/cc0-guns/ak47.glb', 'ak47', null],
    ['m4a1', 'third-party/cc0-guns/m4a1.glb', 'm4a1', null],
    ['makarov', 'third-party/cc0-guns/makarov.glb', 'makarov', null],
    ['pump', 'third-party/cc0-guns/shotgun.glb', 'shotgun', null],
    ['classic', 'third-party/cc0-guns/shotgun.glb', 'classic', null],
    ['r700', 'third-party/cc0-guns/sniper.glb', 'sniper', null],
  ];
  for (const [id, rel, modelId, profileId] of weapons) {
    const cam = new THREE.PerspectiveCamera();
    new THREE.Scene().add(cam);
    cam.updateMatrixWorld(true);
    const arms = new SkinViewArms(body, {});
    cam.add(arms.group);
    const model = (await loadWithoutImages(pub(rel))).scene;
    if (profileId) {
      bindViewProfile(model, profileId);
      const p = VIEW_PROFILES[profileId];
      model.position.set(...p.hip.position);
      model.scale.setScalar(p.hip.scale);
    } else {
      model.position.set(0.24, -0.27, -0.52);
    }
    extendViewArms(model, eyeInModelSpace(model));
    const resolved = profileId ? resolveViewCalibration(model)?.targets : null;
    const rawTargets = resolved || handTargetsFrom(model, eyeInModelSpace(model)) || {
      r: { wrist: new THREE.Vector3(), finger: new THREE.Vector3(0, 0, -1), palm: new THREE.Vector3(-1, 0, 0) },
      l: { wrist: new THREE.Vector3(), finger: new THREE.Vector3(0, 0, -1), palm: new THREE.Vector3(1, 0, 0) },
    };
    const targets = applyExtraCalibration(rawTargets, { modelId, weaponId: id, armReach: arms.reach0 });
    assert.ok(targets?.r?.wrist && targets?.l?.wrist, `${id} calibrated`);
    assert.ok(Math.abs(targets.r.finger.dot(targets.r.palm)) < 0.05, `${id} right hand axes orthogonal`);
    assert.ok(Math.abs(targets.l.finger.dot(targets.l.palm)) < 0.05, `${id} left hand axes orthogonal`);
    cam.add(model);
    model.updateMatrixWorld(true);
    for (let i = 0; i < 40; i++) arms.update(model, targets);
    const err = arms.reachError(model, targets);
    assert.ok(err.r < 0.005 && err.l < 0.005, `${id} reachErr r=${err.r.toFixed(4)} l=${err.l.toFixed(4)}`);
    arms.dispose();
  }
});


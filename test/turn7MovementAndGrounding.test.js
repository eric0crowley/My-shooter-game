import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { StepSmoothing } from '../src/player/StepSmoothing.js';
import { FootIK, findFootIkBones } from '../src/characters/FootIK.js';

test('StepSmoothing absorbs grounded step-up/down and decays smoothly back to zero', () => {
  const sm = new StepSmoothing({ rate: 18 });
  assert.equal(sm.update(0.016, { floorY: 0, onGround: true }), 0);

  const up = sm.update(0.016, { floorY: 0.4, onGround: true });
  assert.ok(up < -0.25 && up > -0.4, `step-up starts negative and decays, got ${up}`);

  let prev = Math.abs(up);
  for (let i = 0; i < 20; i++) {
    const v = sm.update(0.016, { floorY: 0.4, onGround: true });
    assert.ok(Math.abs(v) <= prev + 1e-6, 'offset monotonically decays');
    prev = Math.abs(v);
  }
  assert.ok(prev < 0.01, `offset settles near zero, got ${prev}`);

  const down = sm.update(0.016, { floorY: 0.05, onGround: true });
  assert.ok(down > 0.2, `step-down absorbs positive offset, got ${down}`);
});

test('StepSmoothing ignores teleports, discontinuities, dead states, and reduceMotion', () => {
  const sm = new StepSmoothing();
  sm.update(0.016, { floorY: 0, onGround: true });

  assert.equal(sm.update(0.016, { floorY: 0.5, onGround: true, teleported: true }), 0);
  assert.equal(sm.update(0.016, { floorY: 2.0, onGround: true }), 0, 'large floor jump ignored');

  const stepped = sm.update(0.016, { floorY: 2.35, onGround: true });
  assert.ok(stepped < -0.2);

  assert.equal(sm.update(0.016, { floorY: 2.35, onGround: true, reduceMotion: true }), 0);
  assert.equal(sm.update(0.016, { floorY: 2.35, onGround: true, alive: false }), 0);
});

test('FootIK detects UAL and Mixamo skeletons and skips flat ground', () => {
  const ual = new THREE.Group();
  const pelvis = new THREE.Bone(); pelvis.name = 'pelvis';
  const footL = new THREE.Bone(); footL.name = 'foot_l';
  const footR = new THREE.Bone(); footR.name = 'foot_r';
  ual.add(pelvis); pelvis.add(footL, footR);
  const foundUal = findFootIkBones(ual);
  assert.equal(foundUal.pelvis, pelvis);
  assert.equal(foundUal.footL, footL);
  assert.equal(foundUal.footR, footR);

  const mixamo = new THREE.Group();
  const hips = new THREE.Bone(); hips.name = 'Hips';
  const lFoot = new THREE.Bone(); lFoot.name = 'LeftFoot';
  const rFoot = new THREE.Bone(); rFoot.name = 'RightFoot';
  mixamo.add(hips); hips.add(lFoot, rFoot);
  const foundMixamo = findFootIkBones(mixamo);
  assert.equal(foundMixamo.pelvis, hips);
  assert.equal(foundMixamo.footL, lFoot);
  assert.equal(foundMixamo.footR, rFoot);

  const ik = new FootIK();
  assert.equal(ik.update(0.016, { x: 0, z: 0, terrainHeightAt: () => 2.5, enabled: true }), false);
  assert.equal(ik.update(0.016, { x: 0, z: 0, terrainHeightAt: null, enabled: true }), false);
});

test('FootIK aligns ankles to sloped terrain and unapply restores exact rest pose across scaled Mixamo armatures', () => {
  const root = new THREE.Group();
  const armature = new THREE.Group();
  armature.scale.setScalar(0.01);
  armature.rotation.x = Math.PI * 0.5;
  root.add(armature);

  const hips = new THREE.Bone(); hips.name = 'Hips'; hips.position.set(0, 0, 95);
  const lLeg = new THREE.Bone(); lLeg.name = 'LeftLeg'; lLeg.rotation.set(0.15, 0.2, -0.1);
  const rLeg = new THREE.Bone(); rLeg.name = 'RightLeg'; rLeg.rotation.set(-0.1, -0.15, 0.08);
  const lFoot = new THREE.Bone(); lFoot.name = 'LeftFoot'; lFoot.rotation.set(0.3, -0.2, 0.1);
  const rFoot = new THREE.Bone(); rFoot.name = 'RightFoot'; rFoot.rotation.set(0.25, 0.2, -0.1);
  armature.add(hips);
  hips.add(lLeg, rLeg);
  lLeg.add(lFoot);
  rLeg.add(rFoot);
  root.updateMatrixWorld(true);

  const restHipsPos = hips.position.clone();
  const restLFootQ = lFoot.quaternion.clone();
  const restRFootQ = rFoot.quaternion.clone();

  const ik = new FootIK();
  const bones = findFootIkBones(root);
  const slopeFn = (x, z) => 0.28 * x - 0.12 * z;

  for (let i = 0; i < 8; i++) {
    ik.unapply();
    assert.ok(hips.position.distanceTo(restHipsPos) < 1e-6, 'hips position restored cleanly');
    assert.ok(lFoot.quaternion.angleTo(restLFootQ) < 1e-6, 'left foot quaternion restored cleanly');
    assert.ok(rFoot.quaternion.angleTo(restRFootQ) < 1e-6, 'right foot quaternion restored cleanly');

    const active = ik.update(0.05, { x: 4, z: 2, terrainHeightAt: slopeFn, enabled: true });
    assert.equal(active, true);
    assert.equal(ik.applyToBones(bones, root), true);
  }

  assert.ok(lFoot.quaternion.angleTo(restLFootQ) > 0.05, 'left foot tilted to match slope');
  assert.ok(rFoot.quaternion.angleTo(restRFootQ) > 0.05, 'right foot tilted to match slope');
  assert.ok(hips.position.distanceTo(restHipsPos) > 0.5, 'scaled armature pelvis shifted accurately');

  ik.reset();
  assert.ok(hips.position.distanceTo(restHipsPos) < 1e-6);
  assert.ok(lFoot.quaternion.angleTo(restLFootQ) < 1e-6);
  assert.ok(rFoot.quaternion.angleTo(restRFootQ) < 1e-6);
});

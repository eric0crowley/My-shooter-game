import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';

import { tintArms, wristAnchor, KillCounter } from '../src/player/OperatorView.js';
import {
  REVIEW_CLIPS,
  REVIEW_VIEWS,
  gunVisibleFor,
  countActorTriangles,
} from '../src/dev/OperatorReview.js';

function makeArmRig() {
  const root = new THREE.Group();
  const supportArm = new THREE.Group();
  supportArm.name = 'arm_l';
  // Forearm along -Z in root space (hand at z=-0.6, elbow at z=-0.1)
  const armGeo = new THREE.BoxGeometry(0.08, 0.08, 0.5);
  armGeo.translate(0, 0, -0.35);
  const armMesh = new THREE.Mesh(armGeo, new THREE.MeshStandardMaterial({ name: 'arm_sleeve', color: 0xffffff }));
  armMesh.name = 'arm_mesh';
  supportArm.add(armMesh);

  const gunMesh = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.4), new THREE.MeshStandardMaterial({ name: 'gun_body' }));
  gunMesh.name = 'rifle_body';
  root.add(supportArm, gunMesh);
  return { root, supportArm, armMesh, gunMesh };
}

test('OperatorView tintArms tints arm meshes only and caches materials per tint', () => {
  const { root, armMesh, gunMesh } = makeArmRig();
  const originalGunMat = gunMesh.material;
  const originalArmMat = armMesh.material;

  assert.equal(tintArms(root, null), 0);
  const tintedCount = tintArms(root, new THREE.Color(0x4080ff));
  assert.equal(tintedCount, 1);
  assert.notEqual(armMesh.material, originalArmMat);
  assert.equal(armMesh.material.color.getHex(), 0x4080ff);
  assert.equal(gunMesh.material, originalGunMat);

  const { root: root2, armMesh: armMesh2 } = makeArmRig();
  armMesh2.material = originalArmMat;
  tintArms(root2, new THREE.Color(0x4080ff));
  assert.equal(armMesh2.material, armMesh.material);
});

test('OperatorView wristAnchor and KillCounter compute wrist transform, clamp digits, and attach cleanly', () => {
  const { root, supportArm } = makeArmRig();
  const anchor = wristAnchor(root);
  assert.ok(anchor);
  assert.equal(anchor.arm, supportArm);
  assert.ok(anchor.position.z < -0.3 && anchor.position.z > -0.65);

  const mat = KillCounter.anchorIn(root);
  assert.ok(mat && mat.isMatrix4);

  const counter = new KillCounter(0xffa640);
  counter.set(-5);
  assert.equal(counter.value, -1); // no canvas in Node: value remains unchanged without crashing
  assert.equal(counter.attach(root, null), false);
  assert.equal(counter.attach(root, mat), true);
  assert.equal(root.children.includes(counter.group), true);
  assert.equal(counter.group.name, 'kill-counter');
  assert.equal(counter.group.children[0].raycast(), undefined);
});

test('OperatorReview exposes valid clips, camera views, gun visibility, and review.html selectors', () => {
  assert.ok(REVIEW_CLIPS.some(c => c.key === 'idle' && c.loop));
  assert.ok(REVIEW_CLIPS.some(c => c.key === 'pose' && c.clip === 'Idle_FoldArms_Loop'));
  assert.equal(gunVisibleFor('pose'), false);
  assert.equal(gunVisibleFor('idle'), true);
  assert.equal(gunVisibleFor('shoot'), true);

  for (const key of ['front', 'face', 'side', 'back', 'lobby', 'tpp', 'enemy', 'far']) {
    const v = REVIEW_VIEWS[key];
    assert.ok(v && Array.isArray(v.pos) && v.pos.length === 3 && Number.isFinite(v.fov));
  }

  const root = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  const hidden = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  hidden.visible = false;
  const excluded = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  excluded.userData.operatorBodyPart = false;
  root.add(body, hidden, excluded);
  assert.equal(countActorTriangles(root), 12);

  const html = fs.readFileSync('review.html', 'utf8');
  for (const id of ['view', 'title', 'rarity', 'status', 'clipname', 'perf', 'clips', 'views', 'autoreturn', 'path', 'follow', 'speed', 'speedv', 'compare', 'spin']) {
    assert.ok(html.includes(`id="${id}"`), `review.html contains #${id}`);
  }
  assert.ok(html.includes('data-env="lobby"') && html.includes('data-env="field"'));
});

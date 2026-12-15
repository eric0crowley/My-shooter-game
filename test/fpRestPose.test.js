import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';

import { loadWithoutImages } from '../test-support/glb-helper.js';
import { SkinViewArms } from '../src/player/SkinViewArms.js';
import { bindViewProfile, resolveViewCalibration, VIEW_PROFILES } from '../src/player/ViewCalibration.js';
import { applyExtraCalibration } from '../src/player/ExtraWeaponCalibrations.js';
import { WeaponMotionLayer, FP_REST_POSE_BY_WEAPON, resolveHipRestPose } from '../src/player/WeaponMotionLayer.js';
import { createFppArmsController, DEFAULT_FPP_ARM_ISOLATION, applyFppSleeveMaterial, applyFppSleeveToArms } from '../src/player/FppArmsController.js';

const ASPECTS = [
  { label: '864x400', width: 864, height: 400 },
  { label: '1200x540', width: 1200, height: 540 },
];

const OPERATORS = [
  { id: 'soldier', path: 'public/assets/characters/soldier/model.glb' },
  { id: 'immortal', path: 'public/assets/characters/immortal/model.glb' },
];

const CARBINE_PATH = 'public/openstrike/weapons/carbine.glb';

test('FP-POSE: hip rest pose bounds (cant 8-10deg, bore aligned to reticle, compact lower-right grip) across 864x400 and 1200x540', async (t) => {
  if (!fs.existsSync(CARBINE_PATH) || OPERATORS.some(o => !fs.existsSync(o.path))) {
    t.skip('Character or carbine GLB assets unavailable in checkout');
    return;
  }

  assert.equal(DEFAULT_FPP_ARM_ISOLATION, 'forearm');
  for (const [weaponId, cfg] of Object.entries(FP_REST_POSE_BY_WEAPON)) {
    assert.ok(cfg.cantDeg >= 8.0 && cfg.cantDeg <= 10.0, `${weaponId} cant ${cfg.cantDeg} must stay in [8, 10] deg`);
    assert.ok(Math.abs(cfg.yawDeg) <= 5.0, `${weaponId} yaw ${cfg.yawDeg} stays compact`);
  }

  const carbineSrc = (await loadWithoutImages(CARBINE_PATH)).scene;
  const profile = VIEW_PROFILES['os-carbine-v1'];
  const rest = resolveHipRestPose('rifle');

  for (const op of OPERATORS) {
    const bodySrc = (await loadWithoutImages(op.path)).scene;
    for (const vp of ASPECTS) {
      const cam = new THREE.PerspectiveCamera(62, vp.width / vp.height, 0.01, 10);
      const view = new THREE.Group();
      const inst = carbineSrc.clone(true);
      inst.position.set(...profile.hip.position);
      inst.scale.setScalar(profile.hip.scale);
      bindViewProfile(inst, 'os-carbine-v1');
      const cal = resolveViewCalibration(inst);
      assert.equal(cal.source, 'profile');

      const motion = new WeaponMotionLayer();
      view.add(inst);
      cam.add(view);
      motion.applyToView(view, { aimBlend: 0, reduceMotion: false, weaponId: 'rifle' });

      // Verify cant & yaw relative to camera forward (-Z)
      const cantDeg = THREE.MathUtils.radToDeg(view.rotation.z);
      assert.ok(cantDeg >= 8.0 && cantDeg <= 10.0, `${op.id}/${vp.label} cantDeg=${cantDeg}`);

      const arms = new SkinViewArms(bodySrc, { isolation: DEFAULT_FPP_ARM_ISOLATION, capCut: true });
      assert.ok(arms.ok, `${op.id} forearm SkinViewArms builds`);
      cam.add(arms.group);

      const calibrated = applyExtraCalibration(cal.targets, { modelId: 'carbine', weaponId: 'rifle', armReach: arms.reach0 * arms.scale });
      // Verify support wrist pulled back to mid-handguard (~z = -0.20) without mutating raw calibration
      assert.ok(Math.abs(cal.targets.l.wrist.z - (-0.265)) < 1e-6, 'raw ViewCalibration targets stay unmutated');
      assert.ok(calibrated.l.wrist.z >= -0.22 && calibrated.l.wrist.z <= -0.185, `l.wrist.z=${calibrated.l.wrist.z} near -0.20`);
      const gripRef = new THREE.Vector3(-0.034, -0.070, -0.205);
      assert.ok(calibrated.l.wrist.distanceTo(gripRef) <= 0.08, 'left wrist close to mid-handguard grip reference');

      for (let i = 0; i < 60; i++) arms.update(inst, calibrated, 1 / 60);
      cam.updateMatrixWorld(true);

      const err = arms.reachError(inst, calibrated);
      assert.ok(Math.max(err.r, err.l) < 0.01, `${op.id}/${vp.label} IK reachError=${JSON.stringify(err)}`);

      const project = (v) => {
        const p = v.clone().project(cam);
        return { x: p.x * 0.5 + 0.5, y: 0.5 - p.y * 0.5 };
      };
      const worldPos = (o) => new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);

      // (1) Weapon yaw vs view axis & lower-right framing
      const muzzleW = new THREE.Vector3(...profile.muzzle).applyMatrix4(inst.matrixWorld);
      const breechW = new THREE.Vector3(0, profile.muzzle[1], 0.05).applyMatrix4(inst.matrixWorld);
      const barrelDir = muzzleW.clone().sub(breechW).normalize();
      const barrelYawDeg = THREE.MathUtils.radToDeg(Math.atan2(barrelDir.x, -barrelDir.z));
      assert.ok(Math.abs(barrelYawDeg) <= 5.0, `${op.id}/${vp.label} barrelYawDeg=${barrelYawDeg}`);

      const muzzleS = project(muzzleW);
      assert.ok(muzzleS.x >= 0.58 && muzzleS.y >= 0.58, `${op.id}/${vp.label} muzzle tucked lower-right (${muzzleS.x.toFixed(3)}, ${muzzleS.y.toFixed(3)})`);

      // (3) Barrel bore axis aligns toward reticle (0.50, 0.50) at engagement distance (8m)
      const aimAt8m = project(muzzleW.clone().addScaledVector(barrelDir, 8.0));
      const reticleDist = Math.hypot(aimAt8m.x - 0.5, aimAt8m.y - 0.5);
      assert.ok(reticleDist <= 0.04, `${op.id}/${vp.label} bore-to-reticle@8m dist=${reticleDist.toFixed(4)} (${aimAt8m.x.toFixed(3)}, ${aimAt8m.y.toFixed(3)})`);

      // (2) Left elbow tucked out of frame (>= 1.0 bottom edge) while both hands remain compact in lower-right
      const lElbowS = project(worldPos(arms.rig.arms.l.fore));
      const lWristS = project(worldPos(arms.rig.arms.l.hand));
      const rWristS = project(worldPos(arms.rig.arms.r.hand));
      assert.ok(lElbowS.y >= 1.0, `${op.id}/${vp.label} left elbow below bottom edge y=${lElbowS.y.toFixed(3)}`);
      assert.ok(lWristS.x >= 0.62 && lWristS.y >= 0.75 && lWristS.y < 0.96, `${op.id}/${vp.label} lWrist framed (${lWristS.x.toFixed(3)}, ${lWristS.y.toFixed(3)})`);
      assert.ok(rWristS.x >= 0.70 && rWristS.y < 0.93, `${op.id}/${vp.label} rWrist cleanly inside frame (${rWristS.x.toFixed(3)}, ${rWristS.y.toFixed(3)})`);

      // Verify ADS (aimBlend = 1) cleanly decays rest offset to zero
      motion.revertView(view);
      assert.equal(view.position.lengthSq(), 0);
      assert.equal(view.rotation.z, 0);
      motion.applyToView(view, { aimBlend: 1, reduceMotion: false, weaponId: 'rifle' });
      assert.ok(Math.abs(view.position.x) < 1e-6 && Math.abs(view.rotation.z) < 1e-6, 'ADS has zero hip rest offset');
      motion.revertView(view);

      // Verify reduceMotion still keeps ergonomic static framing (not motion)
      motion.applyToView(view, { aimBlend: 0, reduceMotion: true, weaponId: 'rifle' });
      assert.ok(Math.abs(view.rotation.z - rest.rz) < 1e-6);
      motion.revertView(view);

      arms.dispose();
    }
  }
});

test('FP-POSE: FppArmsController uses forearm isolation by default and applies sleeve/glove overlay on soldier FPP material only', () => {
  const camera = new THREE.Object3D();
  const captured = [];
  class ProbeArms {
    constructor(source, opts) {
      captured.push(opts);
      this.ok = true;
      this.reach0 = 0.45;
      this.scale = 1.15;
      this.group = new THREE.Group();
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), new THREE.MeshStandardMaterial({ color: 0xffffff }));
      this.model = new THREE.Group();
      this.model.add(mesh);
      this.group.add(this.model);
    }
    update() {}
    dispose() {}
  }

  const weapon = {
    current: { id: 'rifle', reloading: false },
    loadout: { rifle: { model: 'carbine' } },
    viewInstance: new THREE.Object3D(),
    setSkinArms() {},
  };
  const ctl = createFppArmsController({
    camera,
    weapon,
    debugFlags: new Map(),
    SkinViewArmsClass: ProbeArms,
    waitForOwnRig: () => false,
  });

  const actor = {
    operatorSkin: { id: 'soldier', item: { id: 'soldier', operatorId: 'soldier' } },
    visualModel: new THREE.Group(),
    model: new THREE.Group(),
    puppet: null,
    puppetKey: 'soldier',
  };

  ctl.update(1 / 60, {
    running: true,
    thirdPerson: false,
    playerBodyCtl: { actor },
    viewPresentationState: () => ({ showFppSkinArms: true }),
  });

  assert.equal(captured.length, 1);
  assert.equal(captured[0].isolation, 'forearm');
  const mat = ctl.arms.model.children[0].material;
  assert.equal(mat.userData.fppSleeveApplied, true);
  assert.match(mat.customProgramCacheKey(), /rof-fpp-sleeve-v2/);

  // Direct shader hook check and idempotence (both diffuse map and baked emissiveMap paths)
  const bareMat = new THREE.MeshStandardMaterial({ color: 0x888888 });
  assert.equal(applyFppSleeveMaterial(bareMat), bareMat);
  const shader = {
    vertexShader: '#include <common>',
    fragmentShader: '#include <map_fragment>\n#include <emissivemap_fragment>',
  };
  bareMat.onBeforeCompile(shader, {});
  assert.match(shader.fragmentShader, /rofSkinMask/);
  assert.match(shader.fragmentShader, /rofEmSkin/);
  assert.equal(applyFppSleeveToArms(ctl.arms, 'immortal'), 0);
  ctl.dispose();
});

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import {
  EXTRA_WEAPON_PROFILES,
  applyExtraCalibration,
  clampReachTarget,
  evaluateViewFrustumSafety,
} from '../src/player/ExtraWeaponCalibrations.js';
import { resolveReloadPhase, createReloadHandPoseController } from '../src/player/ReloadHands.js';
import { createFppArmsController } from '../src/player/FppArmsController.js';
import { resolveVisibilityContract, createFppBodySampleController } from '../src/player/OwnerVisibility.js';
import { buildLocalPlayerState, makePlayerState } from '../src/lan/Glue.js';
import { NetworkPlayers } from '../src/net/NetworkPlayers.js';
import { WEAPON_MODELS } from '../src/progression/Loadout.js';

test('C1/C2: every non-profiled loadout model has supplemental calibration and reach clamp prevents overextension', () => {
  const expected = new Set(['ak47', 'm4a1', 'makarov', 'pump', 'classic', 'r700']);
  for (const id of expected) {
    assert.ok(EXTRA_WEAPON_PROFILES[id], `missing supplemental profile for ${id}`);
  }
  for (const slot of Object.values(WEAPON_MODELS)) {
    for (const model of slot) {
      assert.ok(EXTRA_WEAPON_PROFILES[model.id], `loadout model ${model.id} is covered`);
    }
  }

  const rawTargets = {
    r: { wrist: new THREE.Vector3(0.05, -0.05, 0.05) },
    l: { wrist: new THREE.Vector3(-0.05, -0.05, -0.95) }, // overextended > 1m
  };
  const out = applyExtraCalibration(rawTargets, { modelId: 'ak47', weaponId: 'rifle', armReach: 0.50 });
  assert.ok(rawTargets.l.wrist.z < -0.9, 'source handTargets are never mutated');
  const dist = out.l.wrist.distanceTo(out.r.wrist);
  assert.ok(dist <= 0.50 * 0.96 + 1e-6, `support wrist clamped inside arm reach (${dist})`);
  assert.equal(out.elbows.r, 86);
  assert.ok(out.reloadSockets?.mag);

  const clamped = clampReachTarget(new THREE.Vector3(0, 0, -2), new THREE.Vector3(0, 0, 0), 0.48);
  assert.ok(Math.abs(clamped.length() - 0.48) < 1e-6);
});

test('C5: mobile portrait/landscape aspect ratios and ADS FOV pairings keep near-plane and projection safety', () => {
  for (const aspect of [0.46, 0.56, 1.33, 1.78, 2.33]) {
    for (const worldFov of [24, 55, 75, 92]) {
      const check = evaluateViewFrustumSafety({ aspect, worldFov, viewFov: 62, near: 0.01, shoulderDepth: -0.5 });
      assert.equal(check.ok, true, `unsafe frustum at aspect=${aspect}, fov=${worldFov}`);
      assert.ok(Number.isFinite(check.projRatio) && check.projRatio > 0);
    }
  }
  assert.equal(evaluateViewFrustumSafety({ shoulderDepth: -0.05 }).ok, false);
});

test('D1: reload phases drive support hand toward mag/bolt nodes and reset immediately on cancel/switch/pause', () => {
  assert.equal(resolveReloadPhase({ reloading: false }).phase, 'idle');
  assert.equal(resolveReloadPhase({ reloading: true, reloadRemaining: 1.35, reloadTotal: 1.4 }).phase, 'start');
  assert.equal(resolveReloadPhase({ reloading: true, reloadRemaining: 1.12, reloadTotal: 1.4 }).phase, 'release');
  assert.equal(resolveReloadPhase({ reloading: true, reloadRemaining: 0.85, reloadTotal: 1.4 }).phase, 'mag-out');
  assert.equal(resolveReloadPhase({ reloading: true, reloadRemaining: 0.50, reloadTotal: 1.4 }).phase, 'mag-in');
  assert.equal(resolveReloadPhase({ reloading: true, reloadRemaining: 0.25, reloadTotal: 1.4 }).phase, 'bolt');
  assert.equal(resolveReloadPhase({ reloading: true, reloadRemaining: 0.05, reloadTotal: 1.4 }).phase, 'regrip');
  assert.equal(resolveReloadPhase({ reloading: true, reloadRemaining: 0.20, reloadTotal: 2.0, weaponId: 'shotgun' }).socket, 'pump');

  const viewInstance = new THREE.Group();
  const magNode = new THREE.Object3D();
  magNode.position.set(0.02, -0.22, -0.14);
  const boltNode = new THREE.Object3D();
  boltNode.position.set(0.04, 0.06, -0.05);
  viewInstance.add(magNode, boltNode);

  const baseTargets = {
    r: { wrist: new THREE.Vector3(0.02, -0.06, 0.02) },
    l: { wrist: new THREE.Vector3(-0.04, -0.06, -0.26) },
  };
  const weapon = {
    current: { id: 'rifle', reloading: true, reloadRemaining: 0.85, reload: 1.4 },
    viewInstance,
    parts: { magNode, boltNode },
  };
  const ctl = createReloadHandPoseController();

  // mag-out pulls support wrist toward magNode
  const magOutPose = ctl.resolve(weapon, baseTargets);
  assert.notEqual(magOutPose, baseTargets);
  const magOutY = magOutPose.l.wrist.y;
  assert.ok(magOutY < baseTargets.l.wrist.y - 0.08);
  assert.equal(ctl.lastPhase, 'mag-out');

  // reduceMotion scales down the travel excursion cleanly
  const calmPose = ctl.resolve(weapon, baseTargets, { reduceMotion: true });
  assert.ok(Math.abs(calmPose.l.wrist.y - baseTargets.l.wrist.y) < Math.abs(magOutY - baseTargets.l.wrist.y));

  // bolt pulls toward boltNode
  weapon.current.reloadRemaining = 0.25;
  const boltPose = ctl.resolve(weapon, baseTargets);
  assert.equal(ctl.lastPhase, 'bolt');
  assert.ok(boltPose.l.wrist.z > baseTargets.l.wrist.z);

  // cancel / pause / death / weapon switch immediately returns base grip
  assert.equal(ctl.resolve(weapon, baseTargets, { paused: true }), baseTargets);
  assert.equal(ctl.resolve(weapon, baseTargets, { playerDead: true }), baseTargets);
  weapon.current.reloading = false;
  assert.equal(ctl.resolve(weapon, baseTargets), baseTargets);
  assert.equal(ctl.lastPhase, 'idle');
});

test('C3/C4/F1: FppArmsController guards async rig loads, fallback failures, and 100 consecutive swaps without leaks', () => {
  const camera = new THREE.Object3D();
  let skinArmsState = false;
  const weapon = {
    current: { id: 'rifle', reloading: false },
    loadout: { rifle: { model: 'carbine' } },
    viewInstance: new THREE.Object3D(),
    setSkinArms(on) { skinArmsState = on; },
  };
  weapon.viewInstance.userData.handTargets = {
    r: { wrist: new THREE.Vector3(0, 0, 0) },
    l: { wrist: new THREE.Vector3(0, 0, -0.25) },
  };

  let created = 0;
  let disposed = 0;
  class FakeSkinViewArms {
    constructor() {
      created++;
      this.ok = true;
      this.reach0 = 0.54;
      this.scale = 1;
      this.group = new THREE.Group();
    }
    update() {}
    dispose() { disposed++; this.group.parent?.remove(this.group); }
  }

  let skinId = 'op-a';
  let loadingOwn = true;
  const ctl = createFppArmsController({
    camera,
    weapon,
    debugFlags: new Map(),
    SkinViewArmsClass: FakeSkinViewArms,
    waitForOwnRig: () => loadingOwn,
  });

  const ctx = () => ({
    running: true,
    thirdPerson: false,
    playerDead: false,
    reduceMotion: false,
    playerBodyCtl: {
      actor: {
        operatorSkin: { id: skinId, item: { operatorId: 'soldier' } },
        model: { userData: { operatorBody: skinId } },
        visualModel: new THREE.Group(),
        puppet: null,
        puppetKey: '-',
      },
    },
    ensurePlayerBody() {},
    viewPresentationState: () => ({ showFppSkinArms: ctl.hasArms() }),
  });

  // While own-rig is loading, stock arms remain active (no double hands)
  ctl.update(0.016, ctx());
  assert.equal(ctl.hasArms(), false);
  assert.equal(skinArmsState, false);

  // Ready -> 100 rapid skin swaps dispose every previous instance cleanly
  loadingOwn = false;
  for (let i = 0; i < 100; i++) {
    skinId = `op-${i}`;
    ctl.update(0.016, ctx());
  }
  assert.equal(created, 100);
  assert.equal(disposed, 99);
  assert.equal(camera.children.length, 1);
  assert.equal(skinArmsState, true);

  ctl.dispose();
  assert.equal(disposed, 100);
  assert.equal(camera.children.length, 0);
  assert.equal(skinArmsState, false);
});

test('D2/E4: LAN player snapshot shares reloadPhase/progress/operatorSkin from raw gameplay pose only', () => {
  const player = {
    camera: { position: new THREE.Vector3(4, 1.7, -8), rotation: { x: 0.12, y: 1.1 } },
    health: 85,
    alive: true,
    crouchBlend: 0,
    onGround: true,
    sliding: false,
    eyeNow: () => 1.7,
  };
  const weapon = {
    current: { id: 'rifle', reloading: true, reloadRemaining: 0.7, reload: 1.4 },
    aimBlend: 0,
    triggerDown: false,
    reloading: true,
  };
  const raw = buildLocalPlayerState({
    localLanId: 'peer-1',
    localPlayerName: 'آرش',
    localShotCount: 12,
    player,
    weapon,
    input: { sprint: false },
    operatorSkin: 'op-immortal',
  });
  assert.equal(raw.reloadPhase, 'mag-out');
  assert.equal(raw.reloadProgress, 0.5);
  assert.equal(raw.reloadTotal, 1.4);
  assert.equal(raw.operatorSkin, 'op-immortal');
  assert.equal(raw.x, 4);

  const sanitized = makePlayerState('peer-1', 'آرش', { ...raw, reloadPhase: 'hacked', reloadProgress: 99 }, {
    worldBounds: 60, maxHealth: 100, clamp: THREE.MathUtils.clamp,
  });
  assert.equal(sanitized.reloadPhase, 'idle');
  assert.equal(sanitized.reloadProgress, 1);
  assert.equal(sanitized.operatorSkin, 'op-immortal');

  const scene = new THREE.Scene();
  const net = new NetworkPlayers(scene);
  const bodyCalls = [];
  const fakeBody = {
    group: new THREE.Group(),
    actor: {
      setOperatorSkin: (id) => bodyCalls.push(['skin', id]),
      mixer: { stopAllAction() {} },
    },
    update: (_dt, opts) => bodyCalls.push(['update', opts.reloading, opts.reloadTime]),
    shot() {},
  };
  net.bodyFactory = () => fakeBody;
  net.update([raw], 'host', 0.016);
  assert.deepEqual(bodyCalls[0], ['skin', 'op-immortal']);
  assert.deepEqual(bodyCalls[1], ['update', true, 1.4]);
});

test('E1/E2: owner visibility policy and feature-flagged FPP lower-body sample hide/restore cleanly', () => {
  const ownerFpp = resolveVisibilityContract({ role: 'owner', thirdPerson: false, running: true, playerAlive: true, fppBodyEnabled: false });
  assert.equal(ownerFpp.head, false);
  assert.equal(ownerFpp.tppArms, false);
  assert.equal(ownerFpp.tppLegs, false);
  assert.equal(ownerFpp.shadowCast, true);

  const ownerFppBody = resolveVisibilityContract({ role: 'owner', thirdPerson: false, running: true, playerAlive: true, fppBodyEnabled: true });
  assert.equal(ownerFppBody.head, false);
  assert.equal(ownerFppBody.tppLegs, true);

  const remote = resolveVisibilityContract({ role: 'remote' });
  assert.equal(remote.head, true);
  assert.equal(remote.hairHat, true);

  // E2 bone hide + clean restore
  const root = new THREE.Group();
  const head = new THREE.Bone(); head.name = 'Head';
  const arm = new THREE.Bone(); arm.name = 'LeftArm';
  const leg = new THREE.Bone(); leg.name = 'LeftUpLeg';
  root.add(head, arm, leg);
  const gun = new THREE.Group();
  const bodyCtl = { actor: { model: root, gun } };

  const sample = createFppBodySampleController();
  assert.equal(sample.apply(bodyCtl, { enabled: true, running: true, thirdPerson: false, playerAlive: true }), true);
  assert.ok(head.scale.x < 0.01);
  assert.ok(arm.scale.x < 0.01);
  assert.equal(leg.scale.x, 1);
  assert.equal(gun.visible, false);

  // Switching to TPP restores bones and gun visibility
  assert.equal(sample.apply(bodyCtl, { enabled: true, running: true, thirdPerson: true, playerAlive: true }), false);
  assert.equal(head.scale.x, 1);
  assert.equal(arm.scale.x, 1);
  assert.equal(gun.visible, true);
});

test('support wrist is continuous across reload boundaries for calibrated sockets',()=>{
  for(const id of ['rifle','shotgun','sniper','pistol']) {
    const ctl=createReloadHandPoseController();
    const targets={l:{wrist:new THREE.Vector3()},r:{wrist:new THREE.Vector3()},
      reloadSockets:{mag:[0,-.08,-.22],pump:[0,-.03,-.28],bolt:[.04,.05,-.12]}};
    const current={id,reloading:true,reload:1,reloadBeat:{shells:6}};
    const at=p=>{current.reloadRemaining=1-p;return ctl.resolve({current},targets).l.wrist.clone();};
    for(const t of [.14,.28,.52,.74,.8,.88,.94,1]) {
      const jump=at(t-.00001).distanceTo(at(t+.00001));
      assert.ok(jump<.001,`${id} ${t}: ${jump}m`);
    }
  }
});

test('UAL grip calibration survives idle but cannot overwrite the animated support wrist',async()=>{
  const {handTargetsForRig}=await import('../src/player/ViewCalibration.js');
  const raw={r:{wrist:new THREE.Vector3()},l:{wrist:new THREE.Vector3(0,0,-.2)},rigWrists:{ual:{l:new THREE.Vector3(0,-.04,-.24)}}};
  const current={id:'shotgun',reload:2,reloadRemaining:1,reloading:false};
  const weapon={current,loadout:{shotgun:{model:'pump'}},viewInstance:new THREE.Group(),setSkinArms(){}};
  weapon.viewInstance.userData.handTargets=raw;
  const wrists=[];
  class Arms {
    constructor(){this.ok=true;this.group=new THREE.Group();this.rig={rigName:'ual'};}
    update(_,targets){wrists.push(handTargetsForRig(targets,'ual').l.wrist.clone());}
  }
  const ctl=createFppArmsController({camera:new THREE.Group(),weapon,SkinViewArmsClass:Arms,waitForOwnRig:()=>false});
  const tick=()=>ctl.update(.016,{running:true,playerBodyCtl:{actor:{operatorSkin:{id:'test'}}},viewPresentationState:()=>({showFppSkinArms:true})});
  tick();current.reloading=true;tick();current.reloading=false;tick();
  assert.ok(wrists[0].equals(raw.rigWrists.ual.l));
  assert.ok(wrists[1].distanceTo(wrists[0])>.04);
  assert.ok(wrists[2].equals(wrists[0]));
});

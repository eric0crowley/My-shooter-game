import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { loadWithoutImages } from '../test-support/glb-helper.js';
import { loadGameData } from '../test-support/catalog-helper.js';
import { RiggedActor, RiggedLibrary } from '../src/characters/RiggedCharacters.js';
import { OWN_ONCE, OwnRigPuppet } from '../src/characters/OwnRig.js';
import { PlayerBody } from '../src/player/ThirdPerson.js';
import { Enemy } from '../src/ai/EnemyManager.js';

const pub = (p) => new URL(`../public/${p}`, import.meta.url);
const load = (p) => loadWithoutImages(pub(p));

for (const op of ['soldier', 'immortal']) {
  test(`${op} clips-core: runBack faces forward (+Z) and jump has no vertical double-bounce or roll`, async () => {
    const model = await load(`assets/characters/${op}/model.glb`);
    const pack = await load(`assets/characters/${op}/clips-core.glb`);
    const hips = model.scene.getObjectByName('Hips');
    const head = model.scene.getObjectByName('Head');
    const wp = (o) => { const v = new THREE.Vector3(); o.getWorldPosition(v); return v; };
    const fwdZ = (o) => {
      const q = new THREE.Quaternion();
      o.getWorldQuaternion(q);
      return new THREE.Vector3(0, 0, 1).applyQuaternion(q).z;
    };

    const runBack = pack.animations.find((a) => a.name === 'runBack');
    assert.ok(runBack, 'runBack exists');
    let mixer = new THREE.AnimationMixer(model.scene);
    let act = mixer.clipAction(runBack);
    act.play();
    for (let i = 0; i <= 8; i++) {
      mixer.setTime((runBack.duration * i) / 8);
      model.scene.updateMatrixWorld(true);
      assert.ok(fwdZ(hips) > 0.85, `${op} runBack hips forward Z at step ${i}: ${fwdZ(hips)}`);
      assert.ok(fwdZ(head) > 0.85, `${op} runBack head forward Z at step ${i}: ${fwdZ(head)}`);
    }
    act.stop();
    mixer.stopAllAction();

    const jump = pack.animations.find((a) => a.name === 'jump');
    assert.ok(jump, 'jump exists');
    mixer = new THREE.AnimationMixer(model.scene);
    act = mixer.clipAction(jump);
    act.play();
    const ys = [];
    for (let i = 0; i <= 8; i++) {
      mixer.setTime((jump.duration * i) / 8);
      model.scene.updateMatrixWorld(true);
      ys.push(wp(hips).y);
      assert.ok(fwdZ(hips) > 0.85, `${op} jump hips forward Z at step ${i}: ${fwdZ(hips)}`);
    }
    act.stop();
    mixer.stopAllAction();
    assert.ok(Math.max(...ys) - Math.min(...ys) < 0.08, `${op} jump hipsY range stays flat (${Math.min(...ys).toFixed(2)}..${Math.max(...ys).toFixed(2)})`);
  });
}

test('OwnRig jump loops while airborne so long drops never freeze', () => {
  assert.equal(OWN_ONCE.has('jump'), false);
});

test('PlayerBody walking/running backwards selects runBack facing forward', async () => {
  loadGameData();
  const own = await load('assets/characters/soldier/model.glb');
  const clips = await load('assets/characters/soldier/clips-core.glb');
  const ual = await load('third-party/ual-characters/soldier.glb');
  const anims = await load('third-party/ual-characters/animations.glb');
  const orig = GLTFLoader.prototype.loadAsync;
  GLTFLoader.prototype.loadAsync = async (p) => (p.includes('clips-core') ? clips : own);
  try {
    const body = new PlayerBody(new RiggedLibrary(ual.scene, ual.scene, anims.animations));
    body.actor.setOperatorSkin('soldier');
    await body.actor.puppetReady;
    const state = {
      position: new THREE.Vector3(),
      feetY: 0,
      yaw: 0,
      pitch: 0,
      velocity: new THREE.Vector3(0, 0, 5.2), // moving +Z while camera yaw=0 faces -Z => walking backwards
      sprint: false,
      crouch: false,
      onGround: true,
      aiming: false,
      reloading: false,
    };
    for (let i = 0; i < 6; i++) body.update(0.05, state);
    assert.equal(body.actor.puppet.currentKey, 'runBack');
    assert.ok(body.actor.puppet.current.timeScale > 0);
    body.actor.dispose();
  } finally {
    GLTFLoader.prototype.loadAsync = orig;
  }
});

test('RiggedActor and Enemy bots animate backpedal, airborne jump, and wall-stop idle cleanly', async () => {
  loadGameData();
  const own = await load('assets/characters/soldier/model.glb');
  const clips = await load('assets/characters/soldier/clips-core.glb');
  const ual = await load('third-party/ual-characters/soldier.glb');
  const anims = await load('third-party/ual-characters/animations.glb');
  const orig = GLTFLoader.prototype.loadAsync;
  GLTFLoader.prototype.loadAsync = async (p) => (p.includes('clips-core') ? clips : own);
  try {
    const lib = new RiggedLibrary(ual.scene, ual.scene, anims.animations);
    const ualBot = new RiggedActor(lib, 'bot', 'soldier');
    ualBot.update(0.05, true, 3.2, { back: true, onGround: true });
    assert.equal(ualBot.currentKey, 'jog');
    assert.ok(ualBot.actions.get('jog').timeScale < 0, 'UAL bot reverses jog when backpedaling');

    ualBot.update(0.05, true, 3.2, { back: false, onGround: false });
    assert.equal(ualBot.currentKey, 'jump');
    assert.equal(ualBot.actions.get('jump').timeScale, 1);

    ualBot.update(0.05, true, 0.05, { back: false, onGround: true });
    assert.equal(ualBot.currentKey, 'idle', 'wall-pinned bot does not moonwalk at 0 m/s');

    const ownBot = new RiggedActor(lib, 'bot', 'soldier');
    ownBot.setOperatorSkin('soldier');
    await ownBot.puppetReady;
    ownBot.update(0.05, true, 3.5, { back: true, onGround: true });
    assert.equal(ownBot.currentKey, 'runBack');
    assert.equal(ownBot.puppet.currentKey, 'runBack');

    const mgr = { useDetailedBots: false, botDifficulty: 'normal', colliders: [] };
    const e = new Enemy(new THREE.Scene(), new THREE.Vector3(0, 0, 0), mgr, 'bot');
    let lastCall = null;
    e.animatedZombie = { update: (...args) => { lastCall = args; }, dispose() {} };
    e.group.rotation.y = 0; // facing +Z
    e.animDistance = 5;
    e.botMoving = true;
    e.actualMoveSpeed = 3.2;
    e.actualMoveVec = { x: 0, z: -0.16 }; // moving -Z opposite facing +Z => backpedal
    e.floorY = 0;
    e.group.position.y = 0;
    e.animate(0.05);
    assert.deepEqual(lastCall[3], { back: true, onGround: true });

    e.group.position.y = 1.1; // falling off ledge
    e.animate(0.05);
    assert.equal(lastCall[3].onGround, false);
    ualBot.dispose();
    ownBot.dispose();
  } finally {
    GLTFLoader.prototype.loadAsync = orig;
  }
});

test('OwnRigPuppet normalizes shared-pack foot grounding and clamps crouchWalk/death XZ drift across skeletons', async () => {
  const { ZOMBIE_OWN_SPECS } = await import('../src/characters/RiggedCharacters.js');
  const immClips = new Map((await loadWithoutImages('public/assets/characters/immortal/clips-core.glb')).animations.map((c) => [c.name, c]));
  const solClips = new Map((await loadWithoutImages('public/assets/characters/soldier/clips-core.glb')).animations.map((c) => [c.name, c]));

  const cases = [
    ['screamer', 'public/' + ZOMBIE_OWN_SPECS.screamer.model, immClips, ZOMBIE_OWN_SPECS.screamer],
    ['spitter', 'public/' + ZOMBIE_OWN_SPECS.spitter.model, immClips, ZOMBIE_OWN_SPECS.spitter],
    ['tank', 'public/' + ZOMBIE_OWN_SPECS.tank.model, immClips, ZOMBIE_OWN_SPECS.tank],
    ['trooper', 'public/assets/characters/trooper/model.glb', solClips, { id: 'trooper' }],
    ['sniper', 'public/assets/characters/sniper/model.glb', solClips, { id: 'sniper' }],
    ['kaveh', 'public/assets/characters/kaveh/model.glb', solClips, { id: 'kaveh' }],
  ];

  for (const [id, modelPath, clips, item] of cases) {
    const gltf = await loadWithoutImages(modelPath);
    const root = gltf.scene;
    root.updateMatrixWorld(true);
    const bindFootY = Math.min(
      root.getObjectByName('LeftFoot').getWorldPosition(new THREE.Vector3()).y,
      root.getObjectByName('RightFoot').getWorldPosition(new THREE.Vector3()).y,
    );
    const puppet = new OwnRigPuppet({ scene: root, clips, item });
    puppet.play('idle', true, 0);
    puppet.update(0.1);
    puppet.model.updateMatrixWorld(true);
    const idleFootY = Math.min(
      puppet.model.getObjectByName('LeftFoot').getWorldPosition(new THREE.Vector3()).y,
      puppet.model.getObjectByName('RightFoot').getWorldPosition(new THREE.Vector3()).y,
    );
    assert.ok(Math.abs(idleFootY - bindFootY) <= 0.015, `${id} idleFootY=${idleFootY.toFixed(3)} matches bindFootY=${bindFootY.toFixed(3)}`);

    if (id === 'screamer') {
      puppet.play('sprint', true, 0);
      puppet.update(0.15);
      puppet.model.updateMatrixWorld(true);
      const headY = puppet.model.getObjectByName('Head').getWorldPosition(new THREE.Vector3()).y;
      assert.ok(headY >= 1.20, `screamer sprint headY=${headY.toFixed(2)} stays upright`);
    }
    if (id === 'kaveh') {
      puppet.play('crouchWalk', true, 0);
      puppet.update(0.25);
      const dx = Math.abs(puppet.hipsBone.position.x - puppet.clipRefHipsPos.x);
      const dz = Math.abs(puppet.hipsBone.position.z - puppet.clipRefHipsPos.z);
      assert.ok(dx <= 0.075 && dz <= 0.095, `crouchWalk XZ drift clamped (${dx.toFixed(3)}, ${dz.toFixed(3)})`);
      puppet.play('death', true, 0);
      puppet.update(1.5);
      const dHoriz = Math.hypot(
        puppet.hipsBone.position.x - puppet.clipRefHipsPos.x,
        puppet.hipsBone.position.z - puppet.clipRefHipsPos.z,
      );
      assert.ok(dHoriz <= 0.43, `death root travel clamped (${dHoriz.toFixed(3)}m)`);
    }
    puppet.dispose();
  }
});


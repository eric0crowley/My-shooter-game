import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { loadWithoutImages } from '../test-support/glb-helper.js';
import { loadGameData } from '../test-support/catalog-helper.js';
import { Enemy } from '../src/ai/EnemyManager.js';
import { SndDirector } from '../src/ai/SndBots.js';
import { RiggedActor, RiggedLibrary, ZOMBIE_ROLES } from '../src/characters/RiggedCharacters.js';
import { PlayerBody } from '../src/player/ThirdPerson.js';
import { resetPickups, updatePickups } from '../src/world/Pickups.js';

const pub = (p) => new URL(`../public/${p}`, import.meta.url);
const load = (p) => loadWithoutImages(pub(p));

// ── 4.5 Hardening: S&D round transitions keep pickups disabled ──────────────────────────────────

test('4.5 hardening: sndPlacePlayer and round-transition pickups stay disabled in S&D', () => {
  const mainSrc = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const fnMatch = mainSrc.match(/function sndPlacePlayer\(\) \{[\s\S]*?\n\}/);
  assert.ok(fnMatch, 'sndPlacePlayer exists in src/main.js');
  assert.match(fnMatch[0], /resetPickups\(world\.pickups,\s*\{\s*enabled:\s*false\s*\}\)/);

  const mkPickup = (type, x, z) => {
    const mesh = new THREE.Mesh();
    mesh.position.set(x, 0.5, z);
    return { type, mesh, baseY: 0.5, phase: 0, active: true, respawnRemaining: 0, bobTime: 0 };
  };
  const pickups = [mkPickup('ammo', 2, 2), mkPickup('health', 4, 4)];
  // Simulate transitioning into a new S&D round: pickups must disable immediately on resetPickups
  resetPickups(pickups, { enabled: false });
  for (const p of pickups) {
    assert.equal(p.active, false);
    assert.equal(p.mesh.visible, false);
  }
  let collected = 0;
  const fakePlayer = { alive: true, camera: { position: new THREE.Vector3(2, 1.7, 2) }, health: 50, maxHealth: 100 };
  const fakeWeapon = { addAmmo() { collected++; return true; } };
  updatePickups(pickups, fakePlayer, fakeWeapon, 0.016, () => {}, null, () => { collected++; }, { enabled: false });
  assert.equal(collected, 0, 'disabled S&D pickups must not be collectible after round reset');
});

// ── 4.6: Zombie, player TPP sprint/strafe, and bot ground-speed sync ─────────────────────────────

test('4.6 zombie: stalker and caller Sprint_Loop rates match ground speed without 2x moonwalk', async () => {
  const ual = await load('third-party/ual-characters/zombie.glb');
  const anims = await load('third-party/ual-characters/animations.glb');
  const lib = new RiggedLibrary(ual.scene, ual.scene, anims.animations);

  const stalker = new RiggedActor(lib, 'zombie', 'stalker');
  stalker.update(0.05, true, 3.95);
  const stalkerAct = stalker.actions.get('move');
  assert.ok(stalkerAct);
  assert.ok(
    Math.abs(stalkerAct.timeScale - 3.95 / ZOMBIE_ROLES.stalker.moveRefSpeed) < 0.02,
    `stalker rate ${stalkerAct.timeScale} should align with Sprint_Loop ref ${ZOMBIE_ROLES.stalker.moveRefSpeed}`
  );
  assert.ok(stalkerAct.timeScale < 1.0, 'stalker at 3.95 m/s must not play Sprint_Loop faster than 1x');

  const caller = new RiggedActor(lib, 'zombie', 'caller');
  caller.update(0.05, true, 3.37);
  const callerAct = caller.actions.get('move');
  assert.ok(Math.abs(callerAct.timeScale - 3.37 / ZOMBIE_ROLES.caller.moveRefSpeed) < 0.02);

  // Standing zombie stops shambling instead of running in place
  stalker.update(0.05, true, 0);
  assert.equal(stalker.currentKey, 'idle');

  // Procedural fallback zombie arms/bob stay idle when speed is 0 and advance by zombiePhase when moving
  const mgr = { useDetailedBots: false, botDifficulty: 'normal', colliders: [] };
  const z = new Enemy(new THREE.Scene(), new THREE.Vector3(0, 0, 0), mgr, 'zombie');
  z.animDistance = 5;
  z.botMoving = false;
  z.actualMoveSpeed = 0;
  z.animate(0.1);
  assert.equal(z.zombieGaitPhase, 0);
  assert.equal(z.leftArm.rotation.z, -0.75);

  z.botMoving = true;
  z.actualMoveSpeed = 3.6;
  z.animate(0.1);
  assert.ok(z.zombieGaitPhase > 0);
  assert.notEqual(z.leftArm.rotation.z, -0.75);

  stalker.dispose();
  caller.dispose();
});

test('4.6/4.7 own-rig: player TPP sprint/strafe and soldier bot strafe/crouch/slide/retreat sync cleanly', async () => {
  loadGameData();
  const own = await load('assets/characters/soldier/model.glb');
  const clips = await load('assets/characters/soldier/clips-core.glb');
  const ual = await load('third-party/ual-characters/soldier.glb');
  const anims = await load('third-party/ual-characters/animations.glb');
  const orig = GLTFLoader.prototype.loadAsync;
  GLTFLoader.prototype.loadAsync = async (p) => (p.includes('clips-core') ? clips : own);

  try {
    const lib = new RiggedLibrary(ual.scene, ual.scene, anims.animations);

    // PlayerBody TPP sprint at 9.3 m/s and pure lateral strafe
    const body = new PlayerBody(lib);
    body.actor.setOperatorSkin('soldier');
    await body.actor.puppetReady;
    new THREE.Scene().add(body.group);

    body.update(0.05, {
      position: new THREE.Vector3(),
      feetY: 0,
      yaw: 0,
      pitch: 0,
      velocity: new THREE.Vector3(0, 0, -9.3),
      sprint: true,
      crouch: false,
      onGround: true,
      aiming: false,
      reloading: false,
    });
    assert.equal(body.actor.puppet.currentKey, 'sprint');
    assert.ok(Math.abs(body.actor.puppet.current.timeScale - 9.3 / 6.026) < 0.05);

    body.update(0.05, {
      position: new THREE.Vector3(),
      feetY: 0,
      yaw: 0,
      pitch: 0,
      velocity: new THREE.Vector3(-3.2, 0, 0),
      sprint: false,
      crouch: false,
      onGround: true,
      aiming: false,
      reloading: false,
    });
    assert.equal(body.actor.puppet.currentKey, 'strafe');
    assert.ok(Math.abs(Math.abs(body.actor.puppet.current.timeScale) - 3.2 / 3.234) < 0.05);

    // Enemy soldier bot: retreat (4.16 m/s) upgrades to sprint; strafe uses strafe clip; slide uses slide clip; crouch uses crouchIdle
    const mgr = { useDetailedBots: false, botDifficulty: 'normal', colliders: [] };
    const bot = new Enemy(new THREE.Scene(), new THREE.Vector3(0, 0, 0), mgr, 'bot');
    const actor = new RiggedActor(lib, 'bot', 'soldier');
    actor.setOperatorSkin('soldier');
    await actor.puppetReady;
    bot.animatedZombie = actor;
    bot.group.add(actor.group);
    bot.animDistance = 5;
    bot.floorY = 0;

    // Cover retreat at 4.16 m/s -> sprint instead of clamped 2.2x jog
    bot.group.rotation.y = 0;
    bot.botMoving = true;
    bot.actualMoveSpeed = 4.16;
    bot.actualMoveVec = { x: 0, z: 0.2 };
    bot.animate(0.05);
    assert.equal(actor.puppet.currentKey, 'sprint');
    assert.ok(actor.puppet.current.timeScale < 1.0, `sprint rate ${actor.puppet.current.timeScale}`);

    // Lateral strafe right and left select strafe clip with matching direction sign
    bot.actualMoveSpeed = 2.1;
    bot.actualMoveVec = { x: 0.1, z: 0 };
    bot.animate(0.05);
    assert.equal(actor.puppet.currentKey, 'strafe');
    assert.ok(actor.puppet.current.timeScale > 0);

    bot.actualMoveVec = { x: -0.1, z: 0 };
    bot.animate(0.05);
    assert.equal(actor.puppet.currentKey, 'strafe');
    assert.ok(actor.puppet.current.timeScale < 0);

    // Crouch-hold idle
    bot.botMoving = false;
    bot.actualMoveSpeed = 0;
    bot.actualMoveVec = null;
    bot.botCrouch = true;
    bot.animate(0.05);
    assert.equal(actor.puppet.currentKey, 'crouchIdle');

    // Tactical slide uses real slide clip without rigid plank root tilt
    bot.botCrouch = false;
    bot.botMoving = true;
    bot.actualMoveSpeed = 5.0;
    bot.actualMoveVec = { x: 0, z: 0.2 };
    bot.slide = { active: true, t: 0.1, dur: 0.65, cd: 0 };
    bot.animate(0.05);
    assert.equal(actor.puppet.currentKey, 'slide');
    assert.equal(bot.slideRoot().rotation.x, 0);

    body.actor.dispose();
    actor.dispose();
  } finally {
    GLTFLoader.prototype.loadAsync = orig;
  }
});

// ── 4.7: Natural enemy bot movement (smooth pathing + S&D tactical pacing/crouch) ────────────────

test('4.7 enemy navigation lookahead skips redundant grid zig-zag waypoints when clear', () => {
  const mgr = {
    useDetailedBots: false,
    botDifficulty: 'normal',
    colliders: [],
    navigation: {
      findPath: () => [
        { x: 0, z: 2 },
        { x: 2, z: 4 },
        { x: 4, z: 6 },
      ],
    },
  };
  const bot = new Enemy(new THREE.Scene(), new THREE.Vector3(0, 0, 0), mgr, 'bot');
  const seenTargets = [];
  bot.moveToward = (wp) => { seenTargets.push({ x: wp.x, z: wp.z }); };
  bot.navigateToward({ x: 4, z: 6 }, 0.05, [], 30, 7.2, false, 0);
  assert.equal(seenTargets.length, 1);
  assert.deepEqual(seenTargets[0], { x: 4, z: 6 });
});

test('4.7 SndDirector paces long sprints, close approach slows, and cautious/sniper hold crouches', () => {
  const mgr = { enemies: [], botDifficulty: 'normal', elapsed: 1.5, useDetailedBots: false };
  const state = {
    phase: 'live',
    sideOf: () => 'def',
    teamOf: (t) => t,
    bomb: { state: 'carried', pos: { x: 0, z: 0 }, carrier: 'player' },
    cancelPlant() {},
    cancelDefuse() {},
  };
  const layout = {
    sites: { A: { name: 'A', x: 0, z: -20 }, B: { name: 'B', x: 15, z: -20 } },
    attackerSpawns: [{ x: 0, z: 20 }],
    defenderSpawns: [{ x: 0, z: -20 }],
  };
  const dir = new SndDirector(mgr, state, layout);
  const recordedSpeeds = [];
  const makeBot = (slot, z) => {
    const b = new Enemy(new THREE.Scene(), new THREE.Vector3(0, 0, z), mgr, 'bot');
    b.team = 'enemy';
    b.slot = slot;
    b.sndSite = 'A';
    b.navigateToward = function () { recordedSpeeds.push(this.speed); };
    return b;
  };

  // Far from site A (-20): sprint (> base 3.2)
  const runner = makeBot(0, 5);
  dir.stepBot(runner, 0.05, null, [], 30);
  assert.ok(recordedSpeeds[0] > runner.speed * 1.2, `expected sprint speed, got ${recordedSpeeds[0]}`);

  // Close to site A (-18 -> 2 m away): slow walk (< base 3.2)
  const arriver = makeBot(0, -18);
  dir.stepBot(arriver, 0.05, null, [], 30);
  assert.ok(recordedSpeeds[1] < arriver.speed * 0.7, `expected approach walk speed, got ${recordedSpeeds[1]}`);

  // Holding on site: aggressive slot (1) stays standing, cautious/sniper slots (0, 2) crouch
  const aggroHolder = makeBot(1, -20);
  dir.stepBot(aggroHolder, 0.05, null, [], 30);
  assert.equal(aggroHolder.botCrouch, false);

  const sniperHolder = makeBot(2, -20);
  dir.stepBot(sniperHolder, 0.05, null, [], 30);
  assert.equal(sniperHolder.botCrouch, true);
});

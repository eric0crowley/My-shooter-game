import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';

import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { loadWithoutImages } from '../test-support/glb-helper.js';
import { RiggedLibrary, RiggedActor, ZOMBIE_OWN_SPECS } from '../src/characters/RiggedCharacters.js';
import { loadOwnRig, OwnRigPuppet } from '../src/characters/OwnRig.js';
import { Enemy, EnemyManager } from '../src/ai/EnemyManager.js';
import { chooseZombieSwarmSpawn } from '../src/ai/ZombieWaveController.js';
import { DIRECTOR_STATES } from '../src/ai/ZombieDirector.js';
import { updateMapCompatibility } from '../src/ui/MapMenu.js';
import { MENU_MAPS } from '../src/maps/index.js';

function makePlayer(x = 0, z = 0) {
  return {
    camera: { position: new THREE.Vector3(x, 1.7, z), rotation: new THREE.Euler(0, 0, 0) },
    health: 100,
    maxHealth: 100,
    alive: true,
    isCrouching: false,
    isSliding: false,
    applyDamage(dmg) { this.health = Math.max(0, this.health - dmg); },
  };
}

test('1.1 touch #view-toggle CSS guarantees 44px visible target above right-side pills without clipping', () => {
  const styleCss = fs.readFileSync('src/ui/style.css', 'utf8');
  const hudCss = fs.readFileSync('src/ui/styles/hud.css', 'utf8');
  const modalsCss = fs.readFileSync('src/ui/styles/modals.css', 'utf8');

  assert.match(styleCss, /body\.touch-device \.view-toggle\s*\{[^}]*right:\s*max\(14px,\s*env\(safe-area-inset-right\)\);\s*top:\s*max\(10px,\s*env\(safe-area-inset-top\)\)[^}]*width:\s*44px;\s*height:\s*44px;[^}]*z-index:\s*14;/s);
  assert.match(modalsCss, /body\.touch-device \.emote-btn\s*\{\s*top:\s*calc\(max\(10px,\s*env\(safe-area-inset-top\)\)\s*\+\s*52px\);\s*\}/);
  assert.match(modalsCss, /body\.touch-device #streak-btn\s*\{[^}]*52px/s);
  assert.match(hudCss, /body:not\(\.touch-device\) \.view-toggle\s*\{/);
  assert.match(styleCss, /\.map-card\[hidden\]\s*\{\s*display:\s*none\s*!important;\s*\}/);
});

test('1.2 zombie OwnRigPuppet applies hunched outstretched silhouette, claw slash attack, sprint switch, and clean reset', async () => {
  const pub = (p) => new URL(`../public/${p}`, import.meta.url);
  const clips = await loadWithoutImages(pub('assets/characters/immortal/clips-core.glb'));
  const walkerGltf = await loadWithoutImages(pub('assets/characters/walker/model.glb'));

  const origLoad = GLTFLoader.prototype.loadAsync;
  const origMeshopt = GLTFLoader.prototype.setMeshoptDecoder;
  GLTFLoader.prototype.setMeshoptDecoder = function (dec) { this._meshopt = dec || MeshoptDecoder; return this; };
  GLTFLoader.prototype.loadAsync = async (p) => (p.includes('clips-core.glb') ? clips : walkerGltf);

  try {
    const walkerItem = ZOMBIE_OWN_SPECS.walker;
    const asset = await loadOwnRig(walkerItem, (p) => p);
    assert.ok(asset, 'walker Rodin GLB + clips-core load cleanly');

    const puppet = new OwnRigPuppet(asset, { bodyClips: walkerItem.bodyClips, speeds: walkerItem.clipSpeeds });
    assert.ok(puppet.zombieProfile, 'walker puppet resolves ZOMBIE_POSE_PROFILES');
    assert.ok(puppet.zombieBones.Spine && puppet.zombieBones.LeftArm && puppet.zombieBones.RightArm);

    // Run update at jogging speed so arms/spine pose overlays run cleanly on top of clip
    puppet.play('move', true, 0.1, 2.2);
    puppet.update(0.05);
    const spineWalkX = puppet.zombieBones.Spine.quaternion.x;
    assert.ok(Math.abs(spineWalkX) > 0.01, 'zombie spine hunch modifies rest orientation');

    // Attack triggers forward claw-slash overlay rather than backward flinch
    puppet.play('attack', false, 0.08);
    assert.ok(puppet.zombieAttackTimer > 0, 'zombie attack activates forward claw-slash timer');
    const preSlashArm = puppet.zombieBones.RightArm.quaternion.clone();
    puppet.update(0.08);
    assert.ok(puppet.zombieBones.RightArm.quaternion.angleTo(preSlashArm) > 0.02, 'claw slash articulates right arm');

    // RiggedActor fast zombie sprint transition >= 3.4 m/s and clean pool reset
    const ual = await loadWithoutImages(pub('third-party/ual-characters/zombie.glb'));
    const anims = await loadWithoutImages(pub('third-party/ual-characters/animations.glb'));
    const lib = new RiggedLibrary(ual.scene, ual.scene, anims.animations);
    const actor = new RiggedActor(lib, 'zombie', 'walker');
    actor.puppet = puppet;
    actor.update(0.05, true, 3.8);
    assert.equal(puppet.currentKey, 'sprint', 'fast chasing zombie upgrades walk clip to sprint');

    actor.reset();
    assert.equal(puppet.zombieAttackTimer, 0);
    assert.equal(puppet.zombiePoseWeight, 1);
  } finally {
    GLTFLoader.prototype.loadAsync = origLoad;
    GLTFLoader.prototype.setMeshoptDecoder = origMeshopt;
  }
});

test('1.3 zombies aggro globally on large maps, boost distant chase speed, swarm in 14-52m ring, and avoid empty RELAX stalls', () => {
  const mgr = new EnemyManager(new THREE.Scene(), [new THREE.Vector3(120, 0, 0)], [], 200);
  mgr.mode = 'zombie';
  mgr.wave = 1;
  mgr.waveQueue = 4;
  mgr.zombieDirector.startWave(1, { count: 4, maxAlive: 4 });

  const player = makePlayer(0, 0);
  const farZombie = mgr.registerEnemy(new Enemy(new THREE.Scene(), new THREE.Vector3(120, 0, 0), mgr, 'zombie', { speed: 2.8 }));
  assert.ok(farZombie.detectRange >= 600, `large map scales zombie detectRange globally (${farZombie.detectRange})`);

  farZombie.update(0.25, player, [], 200);
  assert.ok(farZombie.group.position.x < 120, 'zombie at 120m actively closes distance toward player');
  assert.equal(farZombie.speedScale, 1.42, 'distant zombie boosts closing speed above 26m');

  farZombie.group.position.set(10, 0, 0);
  farZombie.update(0.05, player, [], 200);
  assert.equal(farZombie.speedScale, 1, 'close-quarters zombie returns to 1.0x speed inside 16m');

  // Swarm spawn picker prefers 14-52m combat ring over 150m corners
  const ringSpawns = [
    new THREE.Vector3(160, 0, 0),
    new THREE.Vector3(5, 0, 0),
    new THREE.Vector3(28, 0, 10),
    new THREE.Vector3(-34, 0, -8),
  ];
  for (let i = 0; i < 12; i++) {
    const picked = chooseZombieSwarmSpawn(ringSpawns, new THREE.Vector3(0, 1.7, 0));
    const d = Math.hypot(picked.x, picked.z);
    assert.ok(d >= 14 && d <= 52, `swarm spawn picked inside 14-52m ring (got ${d.toFixed(1)}m)`);
  }

  // Empty arena during RELAX caps remaining relax timer <= 1.2s
  mgr.enemies = [];
  mgr.zombieDirector.state = DIRECTOR_STATES.RELAX;
  mgr.zombieDirector.stateTimer = 10;
  mgr.update(0.05, player);
  assert.ok(mgr.zombieDirector.stateTimer <= 1.2, 'empty arena caps RELAX pause so swarm keeps flowing');
});

test('2.1 map menu hides non-BR maps in BR, hides BR maps in non-BR, updates counts, and lists Alcatraz', () => {
  const makeCard = (id) => {
    const classes = new Set();
    const attrs = new Map();
    const stateEl = { textContent: '' };
    const countEl = { textContent: '' };
    return {
      dataset: { map: id },
      hidden: false,
      disabled: false,
      style: { display: '' },
      _state: stateEl,
      _count: countEl,
      getAttribute: (k) => attrs.get(k) ?? null,
      setAttribute: (k, v) => attrs.set(k, String(v)),
      querySelector: (sel) => (sel === '.map-state' ? stateEl : sel === '.map-count' ? countEl : null),
      classList: { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)), has: (c) => classes.has(c) },
    };
  };
  const cards = MENU_MAPS.map((m) => makeCard(m.id));
  const container = { querySelectorAll: () => cards };

  updateMapCompatibility(container, MENU_MAPS, 'br', 'fa');
  const visibleBr = cards.filter((c) => !c.hidden).map((c) => c.dataset.map);
  assert.deepEqual(visibleBr.sort(), ['alcatraz', 'island', 'qayen']);
  assert.equal(cards.find((c) => c.dataset.map === 'alcatraz')._count.textContent.includes('۳'), true);
  assert.equal(cards.find((c) => c.dataset.map === 'range')._state.textContent.includes('آلکاتراز'), true);

  updateMapCompatibility(container, MENU_MAPS, 'zombie', 'en');
  const visibleZombie = cards.filter((c) => !c.hidden).map((c) => c.dataset.map);
  assert.equal(visibleZombie.includes('alcatraz'), false);
  assert.equal(visibleZombie.includes('qayen'), false);
  assert.equal(visibleZombie.includes('island'), false);
  assert.equal(visibleZombie.includes('range'), true);
});

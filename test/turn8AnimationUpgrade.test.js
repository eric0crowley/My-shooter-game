import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { loadWithoutImages } from '../test-support/glb-helper.js';
import { OwnRigPuppet, OWN_BODY_CLIPS, OWN_ONCE } from '../src/characters/OwnRig.js';
import { RiggedLibrary, RiggedActor, SOLDIER_CLIPS } from '../src/characters/RiggedCharacters.js';
import { AnimatedZombie } from '../src/characters/AnimatedZombie.js';
import { PlayerBody } from '../src/player/ThirdPerson.js';

test('OwnRigPuppet enables multi-death variation for soldiers and maps hitBig / runJump', async () => {
  const clipsGltf = await loadWithoutImages('public/assets/characters/soldier/clips-core.glb');
  const modelGltf = await loadWithoutImages('public/assets/characters/soldier/model.glb');
  const clips = new Map(clipsGltf.animations.map((c) => [c.name, c]));
  const asset = { item: { id: 'soldier', bodyClips: {}, clipSpeeds: {} }, scene: modelGltf.scene, clips };
  const puppet = new OwnRigPuppet(asset);

  assert.equal(OWN_BODY_CLIPS.hitBig, 'hitBig');
  assert.equal(OWN_BODY_CLIPS.runJump, 'runJump');
  assert.ok(OWN_ONCE.has('hitBig') && OWN_ONCE.has('throw') && OWN_ONCE.has('melee') && OWN_ONCE.has('land'));

  const seenDeaths = new Set();
  for (let i = 0; i < 40; i++) {
    puppet.current = null;
    puppet.currentKey = null;
    assert.equal(puppet.play('death', false, 0), true);
    seenDeaths.add(puppet.current.getClip().name);
  }
  assert.ok(seenDeaths.size >= 2, `Expected multiple death clips for soldier OwnRig, saw: ${[...seenDeaths]}`);
  assert.equal(puppet.play('hitBig', false, 0), true);
  assert.equal(puppet.current.getClip().name, 'hitBig');
  puppet.dispose();
});

test('RiggedActor wires OverhandThrow, Melee_Hook, Jump_Land, heavy Hit_Knockback, and airborne runJump', async () => {
  const ual = await loadWithoutImages('public/third-party/ual-characters/soldier.glb');
  const anims = await loadWithoutImages('public/third-party/ual-characters/animations.glb');
  const lib = new RiggedLibrary(ual.scene, ual.scene, anims.animations);
  const actor = new RiggedActor(lib, 'bot', 'soldier');

  assert.equal(SOLDIER_CLIPS.throw, 'OverhandThrow');
  assert.equal(SOLDIER_CLIPS.melee, 'Melee_Hook');
  assert.equal(SOLDIER_CLIPS.land, 'Jump_Land');

  assert.equal(actor.throwGrenade(), true);
  assert.equal(actor.current.getClip().name, 'OverhandThrow');
  actor.oneShotRemaining = 0;

  assert.equal(actor.melee(), true);
  assert.equal(actor.current.getClip().name, 'Melee_Hook');
  actor.oneShotRemaining = 0;

  // Real airborne (>0.3s) triggers Jump_Land on touchdown
  for (let i = 0; i < 8; i++) actor.update(0.05, true, 3.0, { onGround: false });
  actor.update(0.05, false, 0.2, { onGround: true });
  assert.equal(actor.currentKey, 'land');
  assert.equal(actor.current.getClip().name, 'Jump_Land');
  actor.oneShotRemaining = 0;

  // Heavy death triggers Hit_Knockback while preserving currentKey === 'death'
  assert.equal(actor.play('death', false, 0, { heavy: true }), true);
  assert.equal(actor.currentKey, 'death');
  assert.equal(actor.current.getClip().name, 'Hit_Knockback');
  actor.dispose();
});

test('AnimatedZombie activates Run_Arms, Crawl when wounded, HitReact, Run_Attack, and locked Death', async () => {
  const gltf = await loadWithoutImages('public/third-party/quaternius/zombie_a.glb');
  const z = new AnimatedZombie(gltf);

  z.update(0.1, true, 4.0);
  assert.equal(z.current.getClip().name, 'Run_Arms');

  z.update(0.1, true, 1.4, { wounded: true });
  assert.equal(z.current.getClip().name, 'Crawl');

  assert.equal(z.hitReact(), true);
  assert.equal(z.current.getClip().name, 'HitReact');
  z.oneShotRemaining = 0;

  assert.equal(z.attack(true), true);
  assert.equal(z.current.getClip().name, 'Run_Attack');
  z.oneShotRemaining = 0;

  assert.equal(z.play('death', false), true);
  assert.equal(z.dead, true);
  z.update(2.0, true, 4.0);
  assert.equal(z.current.getClip().name, 'Death');

  z.reset();
  assert.equal(z.dead, false);
  z.dispose();
});

test('PlayerBody exposes throwGrenade, melee, land, and anim-atlas.html is registered in Vite config', async () => {
  const ual = await loadWithoutImages('public/third-party/ual-characters/soldier.glb');
  const anims = await loadWithoutImages('public/third-party/ual-characters/animations.glb');
  const lib = new RiggedLibrary(ual.scene, ual.scene, anims.animations);
  const body = new PlayerBody(lib, null);

  assert.equal(body.throwGrenade(), true);
  assert.equal(body.actor.current.getClip().name, 'OverhandThrow');
  body.actor.oneShotRemaining = 0;
  assert.equal(body.melee(), true);
  assert.equal(body.actor.current.getClip().name, 'Melee_Hook');
  body.actor.oneShotRemaining = 0;
  assert.equal(body.land(), true);
  assert.equal(body.actor.current.getClip().name, 'Jump_Land');
  body.actor.dispose();

  assert.ok(fs.existsSync('tools/anim-atlas.html'));
  const vite = fs.readFileSync('vite.config.js', 'utf8');
  assert.ok(vite.includes("animAtlas: 'tools/anim-atlas.html'"));
});

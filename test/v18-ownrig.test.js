// v1.8 own-rig operators (Immortal): clip choice, catalogue ↔ clip packs, puppet emote lock.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { loadWithoutImages } from '../test-support/glb-helper.js';
import { CATALOG_JSON } from '../test-support/catalog-helper.js';
import { normalizeCatalog } from '../src/characters/CharacterCatalog.js';
import { OwnRigPuppet, OWN_BODY_CLIPS } from '../src/characters/OwnRig.js';
import { chooseBodyClip, rifleModeFor } from '../src/player/ThirdPerson.js';

const pub = (p) => new URL(`../public/${p}`, import.meta.url);
const immortal = () => normalizeCatalog(CATALOG_JSON()).byId.get('immortal');

test('v1.8 TPP: slide / walk / jog / sprint states and their rifle poses', () => {
  assert.equal(chooseBodyClip({ speed: 9, sprint: true, sliding: true }), 'slide');
  assert.equal(chooseBodyClip({ speed: 9, sliding: true, onGround: false }), 'slide', 'a slide off a ledge stays a slide');
  assert.equal(chooseBodyClip({ speed: 1.2 }), 'walk');
  assert.equal(chooseBodyClip({ speed: 2.8 }), 'jog');
  assert.equal(chooseBodyClip({ speed: 4 }), 'move');
  assert.equal(chooseBodyClip({ speed: 2.8, sprint: true }), 'jog');
  assert.equal(chooseBodyClip({ speed: 6.2 }), 'sprint');
  assert.equal(rifleModeFor('slide'), 'slide');
  assert.equal(rifleModeFor('sprint', { firing: true }), 'aim');
  assert.equal(rifleModeFor('jog', { firing: true }), 'aim');
  assert.equal(rifleModeFor('idle'), 'ready');
});

test('v1.8 Immortal: every catalogue clip exists in its pack, no emote is silently dropped', async () => {
  const raw = CATALOG_JSON().operators.find(o => o.id === 'immortal');
  const { errors } = normalizeCatalog(CATALOG_JSON());
  assert.deepEqual(errors.filter(e => /emote/.test(e)), []);
  const it = immortal();
  assert.equal(it.rig, 'own');
  assert.equal(it.emotes.length, raw.emotes.length);
  assert.ok(it.emotes.filter(e => e.kind === 'dance').length >= 10, 'dances');
  const names = async (f) => new Set((await loadWithoutImages(pub(it.clips[f]))).animations.map(a => a.name));
  const core = await names('core'), lobby = await names('lobby');
  for (const e of it.emotes) assert.ok(lobby.has(e.clip), `emote clip ${e.clip}`);
  for (const id of it.lobbyIdles) assert.ok(lobby.has(id) || core.has(id), `lobby idle ${id}`);
  const map = { ...OWN_BODY_CLIPS, ...(it.bodyClips || {}) };
  for (const key of ['idle', 'walk', 'jog', 'move', 'sprint', 'slide', 'jump']) assert.ok(core.has(map[key] || key), `core clip for ${key}: ${map[key] || key}`);
});

test('v1.8 OwnRigPuppet: a clip pack added later becomes playable; an emote locks and auto-releases', () => {
  const clip = (name, d = 1) => new THREE.AnimationClip(name, d, [new THREE.NumberKeyframeTrack('.visible', [0, d], [1, 1])]);
  const asset = { item: { id: 't', bodyClips: {}, clipSpeeds: {} }, scene: new THREE.Group(), clips: new Map([['idle', clip('idle')]]) };
  const p = new OwnRigPuppet(asset);
  p.play('idle'); p.restKey = 'idle';
  // regression: has() before the lobby pack arrived used to cache "missing" forever
  assert.equal(p.has('danceFlare'), false);
  p.addClips([clip('danceFlare', .8)]);
  assert.equal(p.has('danceFlare'), true);
  assert.ok(Math.abs(p.emote('danceFlare', { fade: .1 }) - .8) < 1e-6);
  assert.equal(p.locked, true);
  p.update(1);
  assert.equal(p.locked, false, 'auto-release when the clip ends');
  assert.equal(p.currentKey, 'idle');
});

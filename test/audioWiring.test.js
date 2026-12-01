import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// v1.8.13 directional audio: the pure maths is covered by audioSpatial.test.js. These tests guard the
// *wiring* — the part that is easy to get quietly wrong, because a sound that never receives the
// collider list still plays, it just stops reacting to walls, and nothing looks broken.
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');
const sfxSrc = read('src/audio/SoundEffects.js');
const mainSrc = read('src/main.js');
const enemySrc = read('src/ai/EnemyManager.js');

test('every positional sound in the engine goes through the one spatial model', () => {
  assert.match(sfxSrc, /import \{[^}]*spatialize[^}]*\} from '\.\/Spatial\.js';/);
  assert.match(sfxSrc, /const mix = spatialize\(position, listener, camera\?\.rotation\?\.y \|\| 0/);
  // A wall is a lowpass, not a fade to silence.
  assert.match(sfxSrc, /type = 'lowpass'; filter\.frequency\.value = 1100/);
  assert.match(sfxSrc, /panner\.pan\.value = Math\.max\(-\.85, Math\.min\(\.85, pan\)\)/);
});

test('the occlusion-aware sounds accept the collider list', () => {
  for (const sig of [
    /enemyShot\(position, listener, camera, \{ colliders = null, indoor = 0 \} = \{\}\)/,
    /whiz\(position, listener, camera, \{ colliders = null \} = \{\}\)/,
    /impact\(position, listener, camera, flesh = false, material = null, \{ colliders = null \} = \{\}\)/,
    /explosion\(position, listener, \{ colliders = null \} = \{\}\)/,
  ]) assert.match(sfxSrc, sig);
  assert.match(sfxSrc, /botStep\(position, listener, camera, \{ colliders = null, sprint = false, zombie = false \} = \{\}\)/);
});

test('main.js actually hands the world colliders to those four sounds', () => {
  assert.match(mainSrc, /soundEffects\.enemyShot\(from, camera\.position, camera, \{ colliders: world\.colliders, indoor: currentIndoor \}\)/);
  assert.match(mainSrc, /soundEffects\.whiz\(from, camera\.position, camera, \{ colliders: world\.colliders \}\)/);
  assert.match(mainSrc, /soundEffects\.impact\(point, camera\.position, camera, false, fx\.sound, \{ colliders: world\.colliders \}\)/);
  const explosions = mainSrc.match(/soundEffects\.explosion\([^)]*\{ colliders: world\.colliders \}\)/g) || [];
  assert.equal(explosions.length, 2, 'grenade/barrel blast and the S&D bomb blast');
});

test('bots emit footsteps through the manager hook, with the wall test enabled', () => {
  assert.match(mainSrc, /enemyMgr\.onBotStep = \(enemy, sprint\) => soundEffects\.botStep\(enemy\.group\.position, camera\.position, camera, \{/);
  assert.match(mainSrc, /colliders: world\.colliders, sprint, zombie: enemy\.kind === 'zombie',/);
  assert.match(enemySrc, /import \{ advanceStep \} from '\.\.\/audio\/BotSteps\.js';/);
  assert.match(enemySrc, /if \(step\.step\) this\.manager\?\.onBotStep\?\.\(this, step\.sprint\);/);
});

test('footsteps are distance-driven and there is a fallback when the sample is missing', () => {
  // Guard against a future "play a step every 0.4 s" timer creeping back in.
  assert.doesNotMatch(enemySrc, /stepTimer/);
  assert.match(sfxSrc, /this\.noise\(0\.05, volume \* \.25, 380\)/);
});

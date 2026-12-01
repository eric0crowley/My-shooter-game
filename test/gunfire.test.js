import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { gunfireMix, gunfireLayers, echoesFor, smoothstep } from '../src/audio/Gunfire.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

test('smoothstep is a smooth 0→1 ramp, not a step', () => {
  assert.equal(smoothstep(10, 20, 5), 0);
  assert.equal(smoothstep(10, 20, 25), 1);
  assert.ok(Math.abs(smoothstep(10, 20, 15) - 0.5) < 1e-9);
  const a = smoothstep(10, 20, 12), b = smoothstep(10, 20, 14);
  assert.ok(b > a);
});

test('a shot in your face is a crack and a shot across the map is a report', () => {
  assert.equal(gunfireLayers(3).near, 1);
  assert.equal(gunfireLayers(3).far, 0);
  assert.equal(gunfireLayers(60).near, 0);
  assert.equal(gunfireLayers(60).far, 1);
  const mid = gunfireLayers(22);
  assert.ok(mid.near > 0.1 && mid.near < 0.95, 'mid distance keeps some crack');
  assert.ok(mid.far > 0.05 && mid.far < 0.95, 'and some report');
});

test('the two layers cross-fade instead of switching at one distance', () => {
  // the old code had a single hard switch at 20 m; the weights must move gradually
  const near19 = gunfireLayers(19).near, near21 = gunfireLayers(21).near;
  assert.ok(near19 > near21);
  assert.ok(near19 - near21 < 0.2, 'no cliff at the old 20 m line');
});

test('outdoors a far shot comes back as a long quiet tail', () => {
  const echoes = echoesFor(35, 0);
  assert.ok(echoes.length >= 1);
  assert.ok(echoes[0].delay > 0.1, 'the answer arrives later than the shot');
  assert.ok(echoes[0].gain > 0 && echoes[0].gain < 0.4);
  assert.ok(echoes.every((e) => e.kind === 'tail' || e.kind === 'slap'));
});

test('in the metro the same shot slaps back harder and sooner', () => {
  const outside = echoesFor(30, 0);
  const inside = echoesFor(30, 1);
  assert.ok(inside.length >= outside.length - 1);
  assert.ok(inside.some((e) => e.kind === 'slap'), 'a tiled corridor gives a slapback');
  const outsideGain = outside.reduce((sum, e) => sum + e.gain, 0);
  const insideGain = inside.reduce((sum, e) => sum + e.gain, 0);
  assert.ok(insideGain > outsideGain, 'enclosed space is louder than open ground');
  // the enclosed slap arrives right after the first bounce, not seconds later
  const slap = inside.find((e) => e.kind === 'slap');
  assert.ok(slap.delay < 0.45);
});

test('even a close shot indoors has a wall answer; outdoors it has none', () => {
  assert.deepEqual(echoesFor(4, 0), []);
  const inside = echoesFor(4, 1);
  assert.equal(inside.length, 1);
  assert.ok(inside[0].delay < 0.1, 'a wall right next to you answers almost immediately');
});

test('echo delays grow with distance and are capped so they never feel late', () => {
  const far = [10, 20, 40, 120].map((d) => echoesFor(d, 0)[0]?.delay ?? 0);
  for (let i = 1; i < far.length; i++) assert.ok(far[i] >= far[i - 1], 'further is later');
  for (const d of [1, 20, 60, 500]) {
    for (const echo of echoesFor(d, 1)) assert.ok(echo.delay <= 0.65, `delay ${echo.delay}`);
  }
});

test('never more than three echoes, always sane gains and rates', () => {
  for (const d of [0, 5, 12, 25, 40, 200]) {
    for (const ind of [0, 0.5, 1]) {
      const echoes = echoesFor(d, ind);
      assert.ok(echoes.length <= 3);
      for (const e of echoes) {
        assert.ok(e.gain > 0 && e.gain <= 0.5, `gain ${e.gain}`);
        assert.ok(e.delay >= 0);
        assert.ok(e.rate >= 0.8 && e.rate <= 1.1, `rate ${e.rate}`);
      }
    }
  }
});

test('gunfireMix bundles the weights and the echoes, and clamps the room factor', () => {
  const mix = gunfireMix(18, 1.7);
  assert.equal(mix.indoor, 1);
  assert.ok(mix.near > 0 && mix.far > 0);
  assert.ok(Array.isArray(mix.echoes));
  assert.equal(gunfireMix(18, -3).indoor, 0);
  assert.equal(gunfireMix(NaN, NaN).indoor, 0);
});

test('the engine plays both layers and the echoes, and main.js knows how enclosed you are', () => {
  const sfx = read('src/audio/SoundEffects.js');
  assert.match(sfx, /import \{ gunfireMix \} from '\.\/Gunfire\.js';/);
  assert.match(sfx, /enemyShot\(position, listener, camera, \{ colliders = null, indoor = 0 \} = \{\}\)/);
  assert.match(sfx, /const mix = gunfireMix\(d, indoor\);/);
  assert.match(sfx, /if \(mix\.near > 0\.02\)/);
  assert.match(sfx, /if \(mix\.far > 0\.02\)/);
  assert.match(sfx, /for \(const echo of mix\.echoes\)/);

  const main = read('src/main.js');
  assert.match(main, /soundEffects\.enemyShot\(from, camera\.position, camera, \{ colliders: world\.colliders, indoor: currentIndoor \}\)/);
  assert.match(main, /currentIndoor = v; soundEffects\.setIndoor\(v\);/);
});

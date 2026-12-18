import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MAPS, MENU_MAPS, TRAINING_MAP, DEFAULT_MAP, mapForMode, resolveMapId, savedMenuMap, saveMapId, isMenuMapId, SESSION_MAP_KEY, MAP_STORAGE_KEY } from '../src/maps/index.js';
import { modesFor, voteOptions } from '../src/ui/MapVote.js';

const mem = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m }; };

test('v1.5 menu 3: the training yard belongs to the Bot-training icon only', () => {
  assert.equal(TRAINING_MAP, 'yard');
  assert.ok(MAPS.find(m => m.id === 'yard').trainingOnly);
  assert.ok(!MENU_MAPS.some(m => m.id === 'yard'), 'not on the map card');
  assert.equal(MENU_MAPS.length, MAPS.length - 1);
  assert.ok(isMenuMapId(DEFAULT_MAP));
  assert.equal(saveMapId('yard', mem()), false, 'never the saved menu choice');
  assert.deepEqual(modesFor(MAPS.find(m => m.id === 'yard')), [], 'not in the vote');
  for (const m of MENU_MAPS) assert.ok(!modesFor(m).includes('training'), m.id);
  for (let k = 0; k < 30; k++) for (const o of voteOptions(MENU_MAPS, 'harbor', 'training')) assert.notEqual(o.map, 'yard');
});

test('selected map is respected in training and other modes', () => {
  assert.equal(mapForMode('training', 'bazaar'), 'bazaar');
  for (const mode of ['zombie', 'gungame', 'tdm', 'dom', 'snd', 'hp']) assert.equal(mapForMode(mode, 'metro'), 'metro');
  assert.equal(mapForMode('tdm', 'yard'), DEFAULT_MAP, 'a yard menu map is never used for other modes');
  const store = mem({ [MAP_STORAGE_KEY]: 'persepolis' }), session = mem({ [SESSION_MAP_KEY]: 'yard' });
  assert.equal(resolveMapId('', store, session), 'yard', 'session yard after tapping training');
  assert.equal(savedMenuMap(store), 'persepolis', 'the chosen map stays on the card');
  assert.equal(resolveMapId('', store, mem()), 'persepolis');
  assert.equal(resolveMapId('?map=metro', store, session), 'metro', 'URL still wins');
  assert.equal(resolveMapId('', mem({ [MAP_STORAGE_KEY]: 'yard' })), DEFAULT_MAP, 'old saves of the yard fall back');
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const worldBoot = readFileSync(new URL('../src/match/WorldBootSetup.js', import.meta.url), 'utf8');
  const inputSrc = readFileSync(new URL('../src/match/InputAndMobileBinder.js', import.meta.url), 'utf8');
  assert.match(main, /const want = mapForMode\(mode, menuMapId\);/);
  assert.match(worldBoot, /maps: MENU_MAPS, current: menuMapId/);
  assert.match(inputSrc, /voteOptions\(MENU_MAPS, currentMapId, state\.activeMode\)/);
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /<small>فصل صفر<\/small><strong>نسخهٔ بتا<\/strong>/, 'no invented season name');
  assert.doesNotMatch(html, /عملیات صحرا/);
  assert.match(html, /<small class="coins-label">سکه<\/small>/);
});

test('Yard opening blocks direct bot sight but allows a deliberate west peek', async () => {
  const { Scene } = await import('three');
  const { buildMap } = await import('../src/maps/index.js');
  const { withCanvasMock } = await import('../tools/perf-baseline.mjs');
  const { botLineOfSight } = await import('../src/ai/BotCombat.js');
  const world = withCanvasMock(() => buildMap('yard', new Scene(), {tier:'low'}));
  const visible = point => world.enemySpawns.slice(0,6).filter(p => botLineOfSight(p,point,world.colliders));
  assert.equal(visible(world.playerSpawn).length,0);
  const peek = world.playerSpawn.clone();
  peek.x -= 3;
  assert.equal(visible(peek).length,1);
});

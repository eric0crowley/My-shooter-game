import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TeamMatchState, HP, HP_NAMES, isTeamMode, TEAM_LABEL, pickHillSpots, teamSpawns, distanceField } from '../src/modes/TeamModes.js';
import { NavigationGrid } from '../src/ai/Navigation.js';
import { MAPS, buildMap } from '../src/maps/index.js';
import { modesFor, VOTE_MODES, VOTE_MODES_EN } from '../src/ui/MapVote.js';
import { usesStreaks } from '../src/combat/Killstreaks.js';
import * as THREE from 'three';

const spots = [{ x: 0, z: 0 }, { x: -10, z: 2 }, { x: 10, z: -2 }, { x: 0, z: -6 }];
const live = () => { const s = new TeamMatchState('hp'); s.hillSpots = spots; s.reset('hp'); s.update(HP_PREP()); return s; };
const HP_PREP = () => 3.01;
function withCanvasMock(fn) {
  const originalLoad = THREE.TextureLoader.prototype.load, originalDocument = globalThis.document;
  THREE.TextureLoader.prototype.load = () => new THREE.Texture();
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
  try { return fn(); } finally { THREE.TextureLoader.prototype.load = originalLoad; globalThis.document = originalDocument; }
}

test('hardpoint: a team mode with its own limits; one live zone exposed as the only flag', () => {
  assert.ok(isTeamMode('hp')); assert.equal(TEAM_LABEL.hp, 'هاردپوینت');
  const s = live();
  assert.equal(s.phase, 'live'); assert.equal(s.cfg, HP);
  assert.equal(s.flags.length, 1); assert.equal(s.flags[0].name, HP_NAMES[0]); assert.equal(s.hill, s.flags[0]);
  assert.equal(s.hills.length, 4); assert.equal(s.nextHill.name, HP_NAMES[1]);
  assert.equal(s.flagAt(1, 1)?.name, '۱'); assert.equal(s.flagAt(-10, 2), null, 'only the live zone counts');
});

test('hardpoint: uncontested presence scores 1/s; contested or empty scores nothing; kills do not score', () => {
  const s = live();
  let ev = s.update(1, { '۱': { ally: 2, enemy: 0 } });
  assert.equal(s.score.ally, 1); assert.equal(s.hill.owner, 'ally');
  assert.ok(ev.some(e => e.type === 'hill-held' && e.team === 'ally'));
  ev = s.update(.5, { '۱': { ally: 1, enemy: 0 } }); assert.equal(ev.length, 0, 'no repeated held event');
  s.update(2, { '۱': { ally: 1, enemy: 1 } });
  assert.equal(s.score.ally, 1, 'a part second held, then contested, does not score'); assert.equal(s.hill.contested, true); assert.equal(s.hill.owner, null);
  s.update(3, {}); assert.equal(s.score.ally + s.score.enemy, 1);
  s.update(4, { '۱': { enemy: 3 } }); assert.equal(s.score.enemy, 4);
  assert.equal(s.addKill('ally'), true); assert.equal(s.score.ally, 1); assert.equal(s.kills.ally, 1);
});

test('hardpoint: warns before the zone moves, then rotates through every spot in order and loops', () => {
  const s = live();
  let ev = s.update(HP.rotate - HP.warn - .5, {}); assert.equal(ev.length, 0);
  ev = s.update(1, {}); assert.deepEqual(ev.find(e => e.type === 'hill-warn'), { type: 'hill-warn', next: '۲', in: HP.warn });
  ev = s.update(HP.warn, {}); assert.deepEqual(ev.find(e => e.type === 'hill-moved'), { type: 'hill-moved', flag: '۲' });
  assert.equal(s.hill.x, -10); assert.equal(s.hillClock, HP.rotate);
  for (let i = 0; i < 3; i++) s.update(HP.rotate + .01, {});
  assert.equal(s.hill.name, '۱', 'looped back to the first zone');
});

test('hardpoint: the first team to the limit wins; the clock ends it on the leader', () => {
  const s = live();
  let over = null;
  for (let i = 0; i < 400 && !over; i++) over = s.update(1, { [s.hill.name]: { ally: 1 } }).find(e => e.type === 'over');
  assert.deepEqual(over, { type: 'over', winner: 'ally' }); assert.equal(s.score.ally, HP.scoreLimit);
  const t = live(); t.update(5, { '۱': { enemy: 1 } }); let o2 = null;
  for (let i = 0; i < 20 && !o2; i++) o2 = t.update(HP.timeLimit / 10, {}).find(e => e.type === 'over');
  assert.equal(o2.winner, 'enemy');
});

test('hardpoint zones: four roomy, spread-out spots away from spawns on every map', async () => {
  for (const m of MAPS) {
    const scene = new THREE.Scene();
    const world = withCanvasMock(() => buildMap(m.id, scene));
    const nav = new NavigationGrid(world.colliders, world.bounds);
    const sp = teamSpawns(world, nav);
    const hills = pickHillSpots(nav, world.bounds, sp);
    assert.equal(hills.length, 4, `${m.id}: ${hills.length} zones`);
    // fairness: walking distance from both spawns — the first zone within 25 %, all zones on average within 15 %
    const da = distanceField(nav, sp.ally[0]), de = distanceField(nav, sp.enemy[0]);
    const at = h => { const c = nav.cell(h); return [da[c.z * nav.width + c.x], de[c.z * nav.width + c.x]]; };
    const [a0, e0] = at(hills[0]); assert.ok(Math.abs(a0 - e0) / ((a0 + e0) / 2) < .25, `${m.id} first zone fair (${a0} vs ${e0})`);
    const sum = hills.map(at).reduce((t, [a, e]) => [t[0] + a, t[1] + e], [0, 0]);
    assert.ok(Math.abs(sum[0] - sum[1]) / ((sum[0] + sum[1]) / 2) < .15, `${m.id} rotation fair overall (${sum})`);
    for (const h of hills) {
      const c = nav.cell(h); assert.ok(nav.isOpen(c.x, c.z), `${m.id} zone open`);
      for (const o of hills) if (o !== h) assert.ok(Math.hypot(o.x - h.x, o.z - h.z) >= 6, `${m.id} zones spread`);
      for (const s of [...sp.ally, ...sp.enemy]) assert.ok(Math.hypot(s.x - h.x, s.z - h.z) >= 9, `${m.id} zone far from spawns`);
      // every zone is reachable from the ally spawn
      assert.ok(nav.findPath(sp.ally[0], h).length > 0 || Math.hypot(sp.ally[0].x - h.x, sp.ally[0].z - h.z) < 3, `${m.id} path to zone`);
    }
  }
});

test('hardpoint wiring: menu card, vote, streaks, HUD, main loop, bots', () => {
  for (const m of MAPS.filter(x => !x.trainingOnly)) assert.ok(modesFor(m).includes('hp'), m.id);
  assert.equal(VOTE_MODES.hp, 'هاردپوینت'); assert.equal(VOTE_MODES_EN.hp, 'Hardpoint'); assert.ok(usesStreaks('hp'));
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /id="start-hp-btn"/);
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const lifecycle = readFileSync(new URL('../src/match/Lifecycle.js', import.meta.url), 'utf8');
  assert.match(main, /hills: pickHillSpots\(nav, half, spawns\)/);
  assert.match(lifecycle, /teamState\.hillSpots = layout\.hills/);
  assert.match(main, /ev\.type === 'hill-moved'\) \{\n\s+teamFlagsFx\?\.build\(teamState\.flags\)/);
  const bots = readFileSync(new URL('../src/ai/TeamBots.js', import.meta.url), 'utf8');
  assert.match(bots, /this\.mode === 'dom' \|\| this\.mode === 'hp'/);
  const hud = readFileSync(new URL('../src/ui/HUD.js', import.meta.url), 'utf8');
  assert.match(hud, /class="hill-clock"/);
});

test('distanceField: walking distance around walls, unreachable = Infinity', () => {
  const wall = [{ minX: -1, maxX: 1, minZ: -20, maxZ: 6, maxY: 3 }];
  const nav = new NavigationGrid(wall, 10);
  const d = distanceField(nav, { x: -5, z: 0 });
  const c = nav.cell({ x: 5, z: 0 }); const v = d[c.z * nav.width + c.x];
  assert.ok(v > 14, `around the wall (${v} m > the 10 m straight line)`);
  const s = nav.cell({ x: -5, z: 0 }); assert.equal(d[s.z * nav.width + s.x], 0);
});

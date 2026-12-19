import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { TeamMatchState, TEAM, TDM, DOM, pickFlagSpots, teamSpawns, pickTeamSpawn, isTeamMode, teamMatchBonus } from '../src/modes/TeamModes.js';
import { EnemyManager } from '../src/ai/EnemyManager.js';
import { NavigationGrid } from '../src/ai/Navigation.js';
import { harborColliders, harborLayout, HARBOR_HALF } from '../src/maps/HarborLayout.js';
import { rangeColliders, rangeLayout, RANGE_HALF } from '../src/maps/RangeLayout.js';
import { shahrakColliders, shahrakLayout, SHAHRAK_HALF } from '../src/maps/ShahrakLayout.js';
import { bazaarColliders, bazaarLayout, BAZAAR_HALF } from '../src/maps/BazaarLayout.js';
import { modesFor, VOTE_MODES } from '../src/ui/MapVote.js';
import { MAPS } from '../src/maps/index.js';

const live = (s) => { s.update(TEAM.prepTime + .01); assert.equal(s.phase, 'live'); };
const FLAGS = [{ name: 'A', x: 0, z: 12, r: DOM.radius }, { name: 'B', x: 0, z: 0, r: DOM.radius }, { name: 'C', x: 0, z: -12, r: DOM.radius }];

test('TDM: kills score only when live, the limit ends the match once, time-out picks the leader', () => {
  const s = new TeamMatchState('tdm');
  assert.equal(s.addKill('ally'), false, 'no score in the freeze');
  live(s);
  for (let i = 0; i < TDM.scoreLimit - 1; i++) s.addKill('ally');
  s.addKill('enemy');
  assert.equal(s.phase, 'live');
  s.addKill('ally');
  assert.equal(s.over, 'ally'); assert.equal(s.score.ally, TDM.scoreLimit);
  assert.deepEqual(s.update(.1), [{ type: 'over', winner: 'ally' }]);
  assert.deepEqual(s.update(.1), [], 'announced once');
  const t = new TeamMatchState('tdm'); live(t); t.addKill('enemy');
  const ev = t.update(TDM.timeLimit + 1);
  assert.deepEqual(ev, [{ type: 'over', winner: 'enemy' }]);
  const d = new TeamMatchState('tdm'); live(d);
  assert.equal(d.update(TDM.timeLimit + 1)[0].winner, 'draw');
  assert.ok(isTeamMode('dom') && isTeamMode('tdm') && !isTeamMode('snd'));
  assert.ok(teamMatchBonus('win') > teamMatchBonus('draw') && teamMatchBonus('draw') > teamMatchBonus('lose'));
});

test('Domination: capture takes time, more cappers are faster, contested freezes, enemy flags neutralise first, owned flags tick score', () => {
  const s = new TeamMatchState('dom', FLAGS); live(s);
  assert.equal(s.flags.length, 3);
  let ev = s.update(DOM.captureTime * .5, { A: { ally: 1 } });
  assert.equal(s.flags[0].owner, null); assert.ok(Math.abs(s.flags[0].progress - .5) < 1e-6);
  ev = s.update(DOM.captureTime * .51, { A: { ally: 1 } });
  assert.deepEqual(ev.filter(e => e.type === 'captured'), [{ type: 'captured', flag: 'A', team: 'ally' }]);
  // three enemies on B are twice as fast as one
  s.update(DOM.captureTime * .5 + .01, { B: { enemy: 3 } });
  assert.equal(s.flags[1].owner, 'enemy');
  // contested: nothing moves
  const before = s.flags[2].progress;
  s.update(1, { C: { ally: 2, enemy: 1 } });
  assert.equal(s.flags[2].progress, before); assert.ok(s.flags[2].contested);
  // retaking an enemy flag: neutral first, then captured
  ev = s.update(DOM.captureTime * 1.01, { B: { ally: 1 } });
  assert.ok(ev.some(e => e.type === 'neutral' && e.flag === 'B'));
  assert.equal(s.flags[1].owner, null);
  ev = s.update(DOM.captureTime * 1.01, { B: { ally: 1 } });
  assert.ok(ev.some(e => e.type === 'captured' && e.flag === 'B' && e.team === 'ally'));
  // ticking: two flags → 2 points per tick
  const a0 = s.score.ally; s.update(DOM.tickEvery * 5 + .001, {});
  assert.equal(s.score.ally - a0, 10);
  // kills do not score in Domination
  const k = s.score.enemy; s.addKill('enemy'); assert.equal(s.score.enemy, k); assert.equal(s.kills.enemy, 1);
  // holding all three wins
  s.flags.forEach(f => { f.owner = 'ally'; f.progress = 1; });
  for (let i = 0; i < 200 && !s.over; i++) s.update(DOM.tickEvery, {});
  assert.equal(s.over, 'ally'); assert.equal(s.score.ally, DOM.scoreLimit);
});

const MAPDEFS = {
  harbor: [harborColliders(), HARBOR_HALF, harborLayout()],
  range: [rangeColliders(), RANGE_HALF, rangeLayout()],
  shahrak: [shahrakColliders(), SHAHRAK_HALF, shahrakLayout()],
  bazaar: [bazaarColliders(), BAZAAR_HALF, bazaarLayout()],
};

test('team maps: flags sit in roomy open ground (A ally half, C enemy half), spawns are open and reachable, every map offers TDM + Domination', () => {
  for (const [id, [cols, half, lay]] of Object.entries(MAPDEFS)) {
    const nav = new NavigationGrid(cols, half);
    const flags = pickFlagSpots(nav, half);
    assert.deepEqual(flags.map(f => f.name), ['A', 'B', 'C']);
    assert.ok(flags[0].z > half * .2 && flags[2].z < -half * .2, `${id} halves`);
    for (const f of flags) {
      const c = nav.cell(f); assert.ok(nav.isOpen(c.x, c.z), `${id} ${f.name} open`);
      for (const b of cols) assert.ok(!(f.x > b.minX && f.x < b.maxX && f.z > b.minZ && f.z < b.maxZ), `${id} ${f.name} not inside a collider`);
    }
    assert.ok(Math.hypot(flags[0].x - flags[2].x, flags[0].z - flags[2].z) > half * .6, `${id} flags spread`);
    const sp = teamSpawns({ ...lay, playerSpawn: lay.playerSpawn }, nav);
    assert.ok(sp.ally.length >= 4 && sp.enemy.length >= 4 && sp.ally.every((p, i) => sp.ally.every((q, j) => i === j || Math.hypot(p.x - q.x, p.z - q.z) > 2.5)), `${id} spawns ${sp.ally.length}/${sp.enemy.length}`);
    for (const p of [...sp.ally, ...sp.enemy]) { const c = nav.cell(p); assert.ok(nav.isOpen(c.x, c.z), `${id} spawn open ${p.x},${p.z}`); }
    assert.ok(sp.ally.every(p => p.z > 5) && sp.enemy.every(p => p.z < -5), `${id} spawn halves`);
    for (const f of flags) assert.ok(nav.findPath(sp.ally[0], f).length > 0 && nav.findPath(sp.enemy[0], f).length > 0, `${id} ${f.name} reachable`);
  }
  // every map on the menu card / in the vote (the training yard is Bot-training only since v1.5 menu 3)
  for (const m of MAPS.filter(x => !x.trainingOnly)) assert.ok(modesFor(m).includes('tdm') && modesFor(m).includes('dom'), m.id);
  assert.ok(VOTE_MODES.tdm && VOTE_MODES.dom);
  assert.equal(pickTeamSpawn([{ x: 0, z: 20 }, { x: 10, z: 25 }], [{ x: 0, z: 18 }], () => 0).x, 10, 'away from the threat');
});

function sim(mode, id, seconds) {
  const realRandom = Math.random; let seed = 1404;
  Math.random = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  try { return simRun(mode, id, seconds); } finally { Math.random = realRandom; }
}
function simRun(mode, id, seconds) {
  const [cols, half, lay] = MAPDEFS[id];
  const nav = new NavigationGrid(cols, half);
  const scene = new THREE.Scene();
  const mgr = new EnemyManager(scene, (lay.enemySpawns || lay.defenderSpawns).map(p => new THREE.Vector3(p.x, 0, p.z)), cols, half);
  mgr.loadRigged = () => {};
  const flags = pickFlagSpots(nav, half), sp = teamSpawns(lay, nav);
  const state = new TeamMatchState(mode, flags);
  mgr.start(mode, { state, layout: { ...sp, flags } });
  const player = { alive: false, camera: { position: new THREE.Vector3(sp.ally[0].x, 1.7, sp.ally[0].z) }, damage() {} };
  const events = [];
  for (let i = 0; i < seconds * 30 && !state.over; i++) {
    const dt = 1 / 30;
    mgr.update(dt, player);
    events.push(...state.update(dt, mode === 'dom' ? mgr.team.presence(player) : {}));
  }
  return { mgr, state, events };
}

test('TDM bots on the Harbor: 3 allies + 4 enemies, only enemies hittable, both teams kill and respawn on their side', () => {
  const { mgr, state } = sim('tdm', 'harbor', 150);
  assert.equal(mgr.mode, 'tdm');
  const bots = mgr.enemies.filter(e => e.kind === 'bot');
  assert.equal(bots.length, TEAM.size * 2 - 1); assert.equal(bots.filter(b => b.team === 'ally').length, TEAM.size - 1);
  assert.equal(mgr.getMeshes().length <= TEAM.size, true, 'allies are never hittable');
  assert.ok(state.kills.ally > 0 && state.kills.enemy > 0, `kills ${JSON.stringify(state.kills)}`);
  assert.equal(state.score.ally, state.kills.ally);
  console.log('# tdm sim', JSON.stringify({ score: state.score, over: state.over, clock: Math.round(state.clock) }));
});

test('Domination bots on the Bazaar: flags get captured by both teams and the score ticks', () => {
  const { state, events } = sim('dom', 'bazaar', 120);
  const caps = events.filter(e => e.type === 'captured');
  assert.ok(caps.some(e => e.team === 'ally'), 'allies captured a flag');
  assert.ok(caps.some(e => e.team === 'enemy'), 'enemies captured a flag');
  assert.ok(state.score.ally + state.score.enemy > 10, `score ${JSON.stringify(state.score)}`);
  console.log('# dom sim', JSON.stringify({ score: state.score, caps: caps.map(e => e.team[0] + e.flag).join(' '), flags: state.flags.map(f => f.owner) }));
});

test('objective runners on both sides commit until reaching the actual hill floor', async () => {
  const { TeamDirector } = await import('../src/ai/TeamBots.js');
  const director = Object.create(TeamDirector.prototype);
  director.mode = 'hp';
  director.state = { flags: [{ name: 'H', x: 0, y: 4, z: 0, r: 4 }] };
  for (const [team, slot] of [['ally', 0], ['enemy', TEAM.size - 1]]) {
    const position = { x: 0, y: 0, z: 0 };
    const runner = { team, slot, group: { position } };
    assert.equal(director.goalFor(runner).action, 'capture');
    assert.equal(runner.goal.y, 4);
    assert.equal(director.goalFor({ ...runner, goal: null, slot: slot + 1 }).action, null);
    position.y = 4;
    assert.equal(director.goalFor(runner).action, null);
    position.y = 0;
    assert.equal(director.goalFor(runner).action, "capture", "resume after falling off the hill");
  }
});

test('Domination dispatches the same local roles after securing a flag on either team',async()=>{
  const { TeamDirector } = await import('../src/ai/TeamBots.js');
  for(const [team,base] of [['ally',0],['enemy',TEAM.size-1]]) {
    const d=Object.create(TeamDirector.prototype);
    d.mode='dom';
    d.state=new TeamMatchState('dom',[{x:0,z:0},{x:15,z:0}]);
    const runner={team,slot:base,group:{position:{x:0,y:0,z:0}}};
    const guard={...runner,slot:base+1};
    assert.equal(d.goalFor(runner).flag,'A');
    assert.equal(d.goalFor(guard).flag,'A');
    d.state.flags[0].owner=team;
    assert.equal(d.goalFor(runner).flag,'B');
    assert.equal(d.goalFor(guard).flag,'A');
  }
});

test('team respawns avoid occupied safe pads, but never force a spawn into a hostile group',()=>{
  const pads=[0,4,8].map(x=>({x,z:0}));
  const occupied=[{x:.4,z:0},pads[1]];
  assert.equal(pickTeamSpawn(pads,[],()=>0,occupied),pads[2]);
  assert.equal(pickTeamSpawn(pads,[pads[2]],()=>0,occupied),pads[0]);
  assert.equal(pickTeamSpawn(pads,[{x:15,z:0}],()=>0,[pads[0]]),pads[1]);
});

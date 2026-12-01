import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SearchDestroyState, SND, sndAssignments } from '../src/modes/SearchDestroy.js';
import { EnemyManager } from '../src/ai/EnemyManager.js';
import { bazaarLayout, bazaarColliders, BAZAAR_HALF, SITES } from '../src/maps/BazaarLayout.js';

const sites = SITES;
const live = (s) => { s.update(SND.prepTime + .01, { att: 4, def: 4 }); assert.equal(s.phase, 'live'); };

test('S&D state: freeze, plant only on a site by the carrier, fuse explodes, sides swap at the half', () => {
  const s = new SearchDestroyState(sites);
  assert.equal(s.round, 1); assert.equal(s.phase, 'prep'); assert.equal(s.playerSide, 'att');
  s.giveBomb('player');
  assert.equal(s.plantTick('player', .1, { x: SITES.A.x + 3, z: SITES.A.z }), null, 'no planting during the freeze');
  live(s);
  assert.equal(s.plantTick('player', .5, { x: 0, z: 20 }), null, 'off site');
  assert.equal(s.plantTick(3, .5, { x: -23, z: -16 }), null, 'not the carrier');
  let r; for (let t = .5; t < SND.plantTime - .2; t += .5) r = s.plantTick('player', .5, { x: -23, z: -16 });
  assert.ok(!r.done && r.progress > .5);
  s.cancelPlant('player'); assert.equal(s.plant.t, 0, 'interrupting resets the plant');
  do r = s.plantTick('player', .5, { x: -23, z: -16 }); while (!r.done);
  assert.ok(r.done); assert.equal(s.phase, 'planted'); assert.equal(s.bomb.site, 'A');
  // all attackers dead after the plant: the round goes on (defenders must defuse)
  assert.deepEqual(s.update(5, { att: 0, def: 2 }), []);
  const ev = s.update(SND.fuse, { att: 0, def: 2 });
  assert.ok(ev.includes('end')); assert.equal(s.reason, 'bomb'); assert.equal(s.us, 1);
  s.update(SND.roundEnd + .1, { att: 4, def: 4 }); assert.equal(s.round, 2); assert.equal(s.phase, 'prep');
  // win rounds 2 and 3 by elimination, then the sides swap
  for (let k = 0; k < 2; k++) { live(s); s.update(.1, { att: 3, def: 0 }); assert.equal(s.roundWinner, 'ally'); const e = s.update(SND.roundEnd + .1, { att: 4, def: 4 }); if (k === 1) assert.ok(e.includes('half')); }
  assert.equal(s.us, 3); assert.equal(s.round, 4); assert.equal(s.playerSide, 'def');
});

test('S&D state: defuse wins for the defenders, time runs out for the attackers, first to four ends the match', () => {
  const s = new SearchDestroyState(sites);
  s.round = SND.half; s.startRound(); // round 4: player defends
  assert.equal(s.playerSide, 'def');
  s.giveBomb(5); live(s);
  while (s.phase === 'live') s.plantTick(5, .5, { x: 17, z: -12 });
  assert.equal(s.phase, 'planted'); assert.equal(s.bomb.site, 'B');
  assert.equal(s.defuseTick('player', .5, { x: 10, z: -12 }), null, 'too far to defuse');
  let r; do r = s.defuseTick('player', .5, { x: 17.6, z: -12 }); while (!r.done);
  assert.ok(r.done); assert.equal(s.reason, 'defuse'); assert.equal(s.us, 1);
  s.update(SND.roundEnd + .1, { att: 4, def: 4 }); live(s);
  s.update(SND.roundTime + 1, { att: 2, def: 2 });
  assert.equal(s.reason, 'time'); assert.equal(s.roundWinner, 'ally', 'defenders win on time');
  // the carrier dies → the bomb drops and another attacker picks it up
  const t = new SearchDestroyState(sites); t.giveBomb(4); live(t);
  assert.deepEqual(t.actorDied(4, { x: 3, z: 4 }), { dropped: true });
  assert.equal(t.tryPickup(6, { x: 9, z: 9 }), false); assert.equal(t.tryPickup(6, { x: 3.5, z: 4 }), true);
  assert.equal(t.bomb.carrier, 6);
  // match over at four
  const m = new SearchDestroyState(sites);
  for (let k = 0; k < SND.toWin; k++) { live(m); m.update(.1, m.playerSide === 'att' ? { att: 0, def: 3 } : { att: 3, def: 0 }); m.update(SND.roundEnd + .1, { att: 4, def: 4 }); }
  assert.equal(m.them, SND.toWin); assert.equal(m.history.length, SND.toWin);
  assert.equal(m.over, 'enemy'); assert.equal(m.phase, 'over');
  assert.deepEqual(sndAssignments(4, 'att', 'B', () => .9), ['B', 'B', 'B', 'B']);
  assert.deepEqual(sndAssignments(4, 'def', 'B', () => .9), ['A', 'B', 'A', 'B']);
});

test('S&D bots on the Bazaar: teams spawn on their sides, allies cannot be shot, rounds resolve without the player', () => {
  // deterministic: the bot sim is random (aim rolls, plans); a fixed seed keeps the run reproducible
  const realRandom = Math.random; let seed = 20261127;
  Math.random = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  try {
  const layout = bazaarLayout(), colliders = bazaarColliders(layout);
  const scene = new THREE.Scene();
  const mgr = new EnemyManager(scene, layout.defenderSpawns.map(p => new THREE.Vector3(p.x, 0, p.z)), colliders, BAZAAR_HALF);
  mgr.loadRigged = () => {};
  const state = new SearchDestroyState(SITES);
  const events = [];
  mgr.onSndEvent = (e) => events.push(e);
  mgr.start('snd', { state, layout: { sites: SITES, attackerSpawns: layout.attackerSpawns, defenderSpawns: layout.defenderSpawns } });
  assert.equal(mgr.mode, 'snd');
  const bots = mgr.enemies.filter(e => e.kind === 'bot');
  assert.equal(bots.length, SND.teamSize * 2 - 1);
  assert.equal(bots.filter(b => b.team === 'ally').length, SND.teamSize - 1);
  assert.equal(mgr.getMeshes().length, SND.teamSize, 'only enemies are hittable');
  for (const b of bots) assert.ok(state.sideOf(b.team) === 'att' ? b.group.position.z > 20 : b.group.position.z < -20, 'spawned on its side');
  // a dead player (spectating) — the bots must still finish rounds on their own
  const player = { alive: false, camera: { position: new THREE.Vector3(0, 1.7, 28) }, damage() {} };
  state.actorDied('player', { x: 0, z: 28 }); // the player's bomb drops in the yard
  mgr.snd.syncBombMesh();
  const reasons = [];
  let rounds = 0;
  for (let i = 0; i < 60 * 260 && rounds < 3; i++) {
    const dt = 1 / 30;
    mgr.update(dt, player);
    const ev = state.update(dt, mgr.snd.alive(player));
    if (ev.includes('end')) reasons.push(state.reason);
    if (ev.includes('round')) {
      rounds++; mgr.snd.beginRound();
      if (state.playerSide === 'att') { state.actorDied('player', { x: 0, z: 28 }); mgr.snd.syncBombMesh(); }
    }
  }
  assert.ok(reasons.length >= 3, `rounds resolved: ${reasons.join(',')}`);
  assert.ok(events.includes('pickup'), 'an allied bot picked up the dropped bomb');
  console.log('# snd sim', JSON.stringify({ reasons, events: [...new Set(events)], us: state.us, them: state.them }));
  } finally { Math.random = realRandom; }
});

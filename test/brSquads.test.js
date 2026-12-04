import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { BR, BR_SQUAD, BrMatchState } from '../src/modes/battleRoyale/BrMatch.js';
import { BrRuntime } from '../src/modes/battleRoyale/BrRuntime.js';
import { BrDirector } from '../src/ai/BrBots.js';
import { EnemyManager } from '../src/ai/EnemyManager.js';
import { Player } from '../src/player/Player.js';
import { StormRing } from '../src/modes/battleRoyale/StormRing.js';
import { HUD } from '../src/ui/HUD.js';
import { buildTacticalMapState, drawTacticalMap } from '../src/ui/BrTacticalMap.js';

function makeSquadActors() {
  return [
    { id: 'player', name: 'تو', team: 'alpha' },
    { id: 'ally0', name: 'کاوه', team: 'alpha' },
    { id: 'ally1', name: 'آرش', team: 'alpha' },
    { id: 'ally2', name: 'سروش', team: 'alpha' },
    { id: 'bot3', name: 'شبح', team: 'bravo' },
    { id: 'bot4', name: 'عقاب', team: 'bravo' },
    { id: 'bot5', name: 'شاهین', team: 'bravo' },
    { id: 'bot6', name: 'گرگ', team: 'bravo' },
  ];
}

test('1.5 BrMatchState squads handle downed bleedout, revive progress, squad wipe, and squad win', () => {
  const st = new BrMatchState();
  st.reset(makeSquadActors(), { squad: true });
  assert.equal(st.squad, true);
  assert.equal(st.aliveCount, 8);
  assert.deepEqual(st.livingTeams(), ['alpha', 'bravo']);
  st.update(BR.prep + 0.1);
  assert.equal(st.phase, 'live');

  // Knocking down player while allies stand puts player into downed state, not eliminated.
  const d1 = st.down('player', 'bot3');
  assert.equal(d1.type, 'downed');
  assert.equal(st.actors.get('player').downed, true);
  assert.equal(st.actors.get('player').alive, true);
  assert.equal(st.over, false);

  // Ticking revive pauses bleedout and finishes after BR_SQUAD.reviveTime.
  const bleedStart = st.actors.get('player').bleedLeft;
  const r1 = st.reviveTick('player', 'ally0', 1.5, true);
  assert.equal(r1.state, 'reviving');
  assert.ok(r1.progress > 0.45 && r1.progress < 0.55);
  st.update(1.0); // bleedout must pause while revivedBy === 'ally0'
  assert.equal(st.actors.get('player').bleedLeft, bleedStart);

  const r2 = st.reviveTick('player', 'ally0', 1.6, true);
  assert.equal(r2.state, 'revived');
  assert.equal(st.actors.get('player').downed, false);
  assert.equal(st.actors.get('ally0').revives, 1);

  // Knock down ally0 and let bleedout expire without rescue.
  st.down('ally0', 'bot4');
  const bleedEvents = st.update(BR_SQUAD.bleedout + 0.5);
  assert.ok(bleedEvents.some(e => e.type === 'bleedout' && e.victim.id === 'ally0'));
  assert.equal(st.actors.get('ally0').alive, false);

  // Down 3 bravo members, then knock the last standing bravo member -> instant squad wipe!
  assert.equal(st.down('bot3', 'player').type, 'downed');
  assert.equal(st.down('bot4', 'player').type, 'downed');
  assert.equal(st.down('bot5', 'ally1').type, 'downed');
  const wipe = st.down('bot6', 'player');
  assert.equal(wipe.over, true);
  assert.equal(st.wonBy('player'), true);
  assert.equal(st.stats('player').place, 1);
  assert.equal(st.stats('player').enemyAlive, 0);
});

test('1.5 BrDirector creates 3 allies + 4 enemies, follows player, and revives downed bots', () => {
  const scene = new THREE.Scene();
  const spawns = [
    new THREE.Vector3(-20, 0, -20),
    new THREE.Vector3(20, 0, 20),
    new THREE.Vector3(-20, 0, 20),
    new THREE.Vector3(20, 0, -20),
  ];
  const mgr = new EnemyManager(scene, spawns, [], 45);
  const state = new BrMatchState();
  const storm = new StormRing();
  storm.reset(45, () => 0.5);

  mgr.start('br', {
    state,
    layout: {
      squad: true,
      spawns: spawns.map(s => ({ x: s.x, z: s.z })),
      allySpawns: [new THREE.Vector3(-18, 0, -18), new THREE.Vector3(-16, 0, -18), new THREE.Vector3(-18, 0, -16)],
      enemySpawns: [new THREE.Vector3(18, 0, 18), new THREE.Vector3(16, 0, 18), new THREE.Vector3(18, 0, 16), new THREE.Vector3(16, 0, 16)],
      flags: [{ x: 0, z: 0 }],
      centre: { x: 0, z: 0 },
      storm,
      loot: [],
    },
  });
  state.reset([
    { id: 'player', name: 'تو', team: 'alpha' },
    ...mgr.enemies.map(e => ({ id: e.brId, name: e.sndName, team: e.team === 'ally' ? 'alpha' : 'bravo' })),
  ], { squad: true });
  state.update(BR.prep + 0.1);

  const allies = mgr.enemies.filter(e => e.team === 'ally');
  const foes = mgr.enemies.filter(e => e.team === 'enemy');
  assert.equal(allies.length, 3);
  assert.equal(foes.length, 4);

  // Player raycast meshes must never include allied squadmates.
  const targetMeshes = mgr.getMeshes();
  for (const ally of allies) {
    assert.equal(ally.group.userData.team, 'ally');
    let hasAllyMesh = false;
    ally.group.traverse(o => { if (targetMeshes.includes(o)) hasAllyMesh = true; });
    assert.equal(hasAllyMesh, false, 'player shots must not hit allied squadmates');
  }

  // Allied Follow AI pulls far-away squadmate toward player formation.
  const cam = new THREE.PerspectiveCamera();
  const player = new Player(cam, [], new THREE.Vector3(10, 1.7, 10));
  allies[0].group.position.set(-18, 0, -18);
  const followGoal = mgr.br.goalFor(allies[0], player);
  assert.equal(followGoal.action, 'follow');
  assert.ok(Math.hypot(followGoal.x - 10, followGoal.z - 10) < 8);

  // Lethal hit on ally0 downs them while standing allies exist; ally1 runs in and revives.
  allies[0].takeDamage(200, { by: foes[0] });
  assert.equal(allies[0].alive, true);
  assert.equal(allies[0].brDowned, true);
  assert.equal(state.actors.get(allies[0].brId).downed, true);

  // Put ally1 next to downed ally0 and step simulation for reviveTime.
  allies[1].group.position.copy(allies[0].group.position).add(new THREE.Vector3(1.0, 0, 0));
  allies[2].group.position.set(-30, 0, -30);
  const revGoal = mgr.br.goalFor(allies[1], player);
  assert.equal(revGoal.action, 'revive');
  assert.equal(revGoal.reviveId, allies[0].brId);

  for (let i = 0; i < 35; i++) mgr.br.stepBot(allies[1], 0.1, player, [], 45);
  assert.equal(allies[0].brDowned, false);
  assert.equal(allies[0].health, BR_SQUAD.reviveHp);
  assert.equal(state.actors.get(allies[0].brId).downed, false);

  // Revived bot can be downed again while teammates stand, then eliminated on finishing hit.
  allies[0].takeDamage(200, { by: foes[0] });
  assert.equal(allies[0].brDowned, true);
  assert.equal(allies[0].alive, true);
  allies[0].takeDamage(200, { by: foes[0] });
  assert.equal(allies[0].brDowned, false);
  assert.equal(allies[0].alive, false);
  assert.equal(state.actors.get(allies[0].brId).alive, false);
});

test('1.5 BrRuntime handles player downed/revive, hold-E ally revive, HUD squad pips, and tactical map allies', () => {
  const cam = new THREE.PerspectiveCamera();
  const player = new Player(cam, [], new THREE.Vector3(0, 1.7, 0));
  const br = new BrRuntime();
  br.squad = true;
  br.storm.reset(45, () => 0.5);
  br.state.reset(makeSquadActors(), { squad: true });
  br.state.update(BR.prep + 0.1);

  const mockWeapon = {
    unarmed: false,
    setTrigger() {},
    setUnarmed(v) { this.unarmed = v; },
  };
  const banners = [];
  let ended = null;
  const allyBot = {
    alive: true,
    team: 'ally',
    brId: 'ally0',
    sndName: 'کاوه',
    brDowned: false,
    health: 100,
    speed: 3.4,
    brBaseSpeed: 3.4,
    group: { position: new THREE.Vector3(1.2, 0, 0) },
  };
  const deps = {
    camera: cam,
    player,
    weapon: mockWeapon,
    enemyMgr: { kills: 0, enemies: [allyBot], lastAttacker: { brId: 'bot3', sndName: 'شبح' }, br: { syncDownedVisual() {} } },
    combatFeed: { showBanner(t, s) { banners.push({ t, s }); }, botKill() {} },
    soundEffects: { pickup() {}, tone() {}, matchStart() {}, death() {} },
    endGame(r) { ended = r; },
    updateHud() {},
    scoreKeeper: { died() {} },
    clearInput() {},
    matchStats: { playerDied() {} },
    statsActor: (a) => a,
  };

  // 1. Player lethal hit knocks player down instead of ending the game.
  br.onPlayerDeath(deps);
  assert.equal(ended, null);
  assert.equal(br.playerDowned, true);
  assert.equal(player.alive, true);
  assert.equal(player.downed, true);
  assert.equal(mockWeapon.unarmed, true);
  assert.equal(banners[0].t, 'زمین خوردی!');

  // Regen must not heal a downed player.
  player.health = 20;
  player.sinceDamage = 10;
  player.regen(1.0, { delay: 3, rate: 25 });
  assert.equal(player.health, 20);

  // Allied bot revives player back up via BrMatchState.reviveTick.
  br.allowedSlots.add('rifle');
  const revRes = br.state.reviveTick('player', 'ally0', BR_SQUAD.reviveTime + 0.1, true);
  assert.equal(revRes.state, 'revived');
  br.handlePlayerRevived(player, mockWeapon, deps.combatFeed, deps.soundEffects, allyBot);
  assert.equal(br.playerDowned, false);
  assert.equal(player.downed, false);
  assert.equal(player.health, BR_SQUAD.reviveHp);
  assert.equal(mockWeapon.unarmed, false);

  // 2. Player holds E (#snd-action) to revive a downed squadmate.
  br.state.down('ally0', 'bot4');
  allyBot.brDowned = true;
  allyBot.health = BR_SQUAD.downedHp;
  const classes = new Set();
  const styles = new Map();
  const actionEl = {
    classList: { add: (...xs) => xs.forEach(x => classes.add(x)), remove: (...xs) => xs.forEach(x => classes.delete(x)) },
    style: { setProperty: (k, v) => styles.set(k, v) },
  };
  const labelEl = { textContent: '' };

  for (let i = 0; i < 16; i++) {
    br.update(0.2, { ...deps, reviveHold: true, reviveActionEl: actionEl, reviveActionLabel: labelEl });
  }
  assert.equal(allyBot.brDowned, false);
  assert.equal(allyBot.health, BR_SQUAD.reviveHp);
  assert.equal(br.state.actors.get('player').revives, 1);
  assert.equal(classes.has('on'), false); // prompt clears after revive finishes

  // 3. HUD shows 4v4 squad status and bleedout prompt when downed.
  const mkEl = () => ({ textContent: '', innerHTML: '', style: {}, classList: { toggle() {}, remove() {}, add() {} }, children: [{ innerHTML: '' }, { innerHTML: '' }] });
  const hud = Object.create(HUD.prototype);
  Object.assign(hud, {
    mode: mkEl(), sndPanel: mkEl(), sndUs: mkEl(), sndThem: mkEl(), sndRound: mkEl(), sndHint: mkEl(),
    sndAlive: mkEl(), domFlags: mkEl(), teamKey: '', sndKey: '',
  });
  const stats = br.hudStats();
  hud.updateBr(stats);
  assert.equal(hud.sndAlive.style.display, 'flex');
  assert.match(hud.sndRound.textContent, /جوخه ۴ نفره/);
  assert.equal(hud.sndUs.textContent, '۴');
  assert.equal(hud.sndThem.textContent, '۴');

  // 4. Tactical Big-Map draws standing & downed allies cleanly.
  const mapState = buildTacticalMapState({
    world: { id: 'island', bounds: 140, colliders: [], brPois: [] },
    position: { x: 0, z: 0 },
    storm: br.storm.snapshot(),
    allies: [{ x: 10, z: 10, downed: false }, { x: -12, z: 5, downed: true }],
    mode: 'br',
  });
  assert.equal(mapState.allies.length, 2);
  const calls = [];
  const ctx = {
    clearRect() {}, fillRect() {}, strokeRect() {}, rect() {}, beginPath() {}, closePath() {}, arc(...a) { calls.push(a); },
    fill() {}, stroke() {}, moveTo() {}, lineTo() {}, save() {}, restore() {}, translate() {}, rotate() {},
    setLineDash() {}, fillText() {}, set fillStyle(v) {}, set strokeStyle(v) {}, set lineWidth(v) {}, set font(v) {}, set textAlign(v) {}, set textBaseline(v) {},
  };
  assert.doesNotThrow(() => drawTacticalMap(ctx, 440, mapState));
  assert.ok(calls.some(a => a[2] === 5.2), 'downed ally rendered with larger amber highlight');
});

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

  // A wipe is one credited elimination, not four stale hits or zero kills.
  const before = mgr.kills;
  for (const foe of foes) foe.takeDamage(999, {part:'body'});
  assert.equal(state.winner, 'alpha');
  assert.equal(state.actors.get('player').kills, 1);
  assert.equal(mgr.kills, before + 1);
  assert.ok(foes.every(foe=>!foe.alive));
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

test('1.5 regression (TESTER_SEQ 12): out-of-range, downed reviver, multi-rescuer isolation, and vertical height gate', () => {
  const cam = new THREE.PerspectiveCamera();
  const player = new Player(cam, [], new THREE.Vector3(0, 1.7, 0));
  const br = new BrRuntime();
  br.squad = true;
  br.storm.reset(45, () => 0.5);
  br.state.reset(makeSquadActors(), { squad: true });
  br.state.update(BR.prep + 0.1);

  const mockWeapon = { unarmed: false, setTrigger() {}, setUnarmed(v) { this.unarmed = v; } };
  const ally0 = {
    alive: true, team: 'ally', brId: 'ally0', sndName: 'کاوه',
    brDowned: true, health: BR_SQUAD.downedHp, speed: 1.35, brBaseSpeed: 3.4,
    group: { position: new THREE.Vector3(1.0, 0, 0) },
  };
  const ally1 = {
    alive: true, team: 'ally', brId: 'ally1', sndName: 'آرش',
    brDowned: true, health: BR_SQUAD.downedHp, speed: 1.35, brBaseSpeed: 3.4,
    group: { position: new THREE.Vector3(20, 0, 20) },
  };
  const classes = new Set();
  const actionEl = {
    classList: { add: (...xs) => xs.forEach(x => classes.add(x)), remove: (...xs) => xs.forEach(x => classes.delete(x)) },
    style: { setProperty() {} },
  };
  const deps = {
    camera: cam, player, weapon: mockWeapon,
    enemyMgr: { kills: 0, enemies: [ally0, ally1], lastAttacker: { brId: 'bot3', sndName: 'شبح' }, br: { syncDownedVisual() {} } },
    combatFeed: { showBanner() {}, botKill() {} },
    soundEffects: { pickup() {}, tone() {}, matchStart() {}, death() {} },
    endGame() {}, updateHud() {}, scoreKeeper: { died() {} }, clearInput() {},
    matchStats: { playerDied() {} }, statsActor: (a) => a,
    reviveActionEl: actionEl, reviveActionLabel: { textContent: '' },
  };

  // Down both ally0 and ally1; ally2 starts reviving ally1 while player starts reviving ally0.
  br.state.down('ally0', 'bot3');
  br.state.down('ally1', 'bot4');
  br.state.reviveTick('ally1', 'ally2', 1.2, true);
  assert.equal(br.state.actors.get('ally1').revivedBy, 'ally2');

  // 1. Player revives ally0 for 1.0s, then walks 10m away with reviveHold=false -> must cancel ally0 only & resume bleedout.
  br.update(1.0, { ...deps, reviveHold: true });
  assert.equal(br.state.actors.get('ally0').revivedBy, 'player');
  assert.ok(br.state.actors.get('ally0').reviveProgress > 0.3);

  cam.position.set(10, 1.7, 0);
  br.update(0.1, { ...deps, reviveHold: false });
  assert.equal(br.state.actors.get('ally0').revivedBy, null);
  assert.equal(br.state.actors.get('ally0').reviveProgress, 0);
  assert.equal(classes.has('on'), false);
  assert.equal(br.state.actors.get('ally1').revivedBy, 'ally2', 'other rescuer ownership must stay intact');

  // Bleedout resumes and eliminates ally0 after 18s (while ally1 stays paused under ally2).
  for (let i = 0; i < 20; i++) br.update(1.0, { ...deps, reviveHold: false });
  assert.equal(br.state.actors.get('ally0').alive, false);
  assert.equal(br.state.actors.get('ally1').alive, true);

  // 2. Knocking down the reviver immediately cancels their active revive and resumes target bleedout.
  const bot5 = br.state.actors.get('bot5');
  assert.equal(bot5.alive, true);
  ally0.alive = false;
  br.state.reviveTick('ally1', 'ally2', 0.1, false); // release ally2 so player can own ally1
  cam.position.set(20.5, 1.7, 20);
  br.update(1.0, { ...deps, reviveHold: true });
  assert.equal(br.state.actors.get('ally1').revivedBy, 'player');
  br.onPlayerDeath(deps); // player gets downed
  assert.equal(br.playerDowned, true);
  assert.equal(br.state.actors.get('ally1').revivedBy, null);
  assert.equal(br.state.actors.get('ally1').reviveProgress, 0);

  // 3. Vertical height gate: 1m horizontal + 10m vertical must NOT allow player-to-bot or bot-to-player revive.
  br.state.reviveTick('player', 'ally2', BR_SQUAD.reviveTime + 0.1, true);
  br.handlePlayerRevived(player, mockWeapon, deps.combatFeed, deps.soundEffects, { sndName: 'سروش' });
  const highBot = {
    alive: true, team: 'ally', brId: 'ally2', sndName: 'سروش',
    brDowned: true, health: BR_SQUAD.downedHp, speed: 1.35, brBaseSpeed: 3.4,
    group: { position: new THREE.Vector3(21, 10, 20) },
  };
  br.state.down('ally2', 'bot4');
  const heightDeps = { ...deps, enemyMgr: { ...deps.enemyMgr, enemies: [highBot] } };
  cam.position.set(20, 1.7, 20); // 1m horizontally, 10m vertically below highBot
  br.update(1.0, { ...heightDeps, reviveHold: true });
  assert.equal(br.state.actors.get('ally2').revivedBy, null, '10m vertical gap must block player revive');
  assert.equal(classes.has('on'), false);

  // Bot-to-player vertical check in BrDirector.
  const scene = new THREE.Scene();
  const mgr = new EnemyManager(scene, [new THREE.Vector3(0, 0, 0), new THREE.Vector3(20, 0, 20)], [], 45);
  const dirState = new BrMatchState();
  mgr.start('br', {
    state: dirState,
    layout: {
      squad: true,
      spawns: [{ x: 0, z: 0 }, { x: 20, z: 20 }],
      allySpawns: [new THREE.Vector3(0, 0, 0)],
      enemySpawns: [new THREE.Vector3(20, 0, 20)],
      storm: br.storm,
      loot: [],
    },
  });
  dirState.reset([
    { id: 'player', name: 'تو', team: 'alpha' },
    ...mgr.enemies.map(e => ({ id: e.brId, name: e.sndName, team: e.team === 'ally' ? 'alpha' : 'bravo' })),
  ], { squad: true });
  dirState.update(BR.prep + 0.1);
  dirState.down('player', 'bot3');
  const dCam = new THREE.PerspectiveCamera();
  const dPlayer = new Player(dCam, [], new THREE.Vector3(0, 1.7, 0));
  dPlayer.downed = true;
  dPlayer.crouchBlend = 1;
  dCam.position.set(0, 10 + dPlayer.eyeNow(), 0); // player 10m up, ally bot at y=0
  const rescueBot = mgr.enemies.find(e => e.team === 'ally');
  for (const e of mgr.enemies) {
    if (e.team === 'ally' && e !== rescueBot) e.group.position.set(-30, 0, -30);
  }
  rescueBot.group.position.set(0.5, 0, 0);
  mgr.br.stepBot(rescueBot, 1.0, dPlayer, [], 45);
  assert.equal(dirState.actors.get('player').revivedBy, null, '10m vertical gap must block bot-to-player revive');

  // Same-floor crouched/downed player (y=0) IS revivable by same-floor bot.
  rescueBot.group.position.set(0.5, 0, 0);
  dCam.position.set(0, dPlayer.eyeNow(), 0);
  mgr.br.stepBot(rescueBot, 1.0, dPlayer, [], 45);
  assert.equal(dirState.actors.get('player').revivedBy, rescueBot.brId);
});

test('1.5 regression (TESTER_SEQ 13): same-floor rescuer priority, stair fallback, rescuer switch, and bleedout', () => {
  const scene = new THREE.Scene();
  const mgr = new EnemyManager(scene, [new THREE.Vector3(0, 0, 0), new THREE.Vector3(30, 0, 30)], [], 45);
  const state = new BrMatchState();
  mgr.start('br', {
    state,
    layout: {
      squad: true,
      spawns: [{ x: 0, z: 0 }, { x: 30, z: 30 }],
      allySpawns: [new THREE.Vector3(0, 0, 0)],
      enemySpawns: [new THREE.Vector3(30, 0, 30)],
      loot: [],
    },
  });
  state.reset([
    { id: 'player', name: 'تو', team: 'alpha' },
    ...mgr.enemies.map(e => ({ id: e.brId, name: e.sndName, team: e.team === 'ally' ? 'alpha' : 'bravo' })),
  ], { squad: true });
  state.update(BR.prep + 0.1);

  const allies = mgr.enemies.filter(e => e.team === 'ally');
  const foes = mgr.enemies.filter(e => e.team === 'bravo');
  const [target, botA, botB] = allies;
  const farCam = new THREE.PerspectiveCamera();
  const farPlayer = new Player(farCam, [], new THREE.Vector3(50, 1.7, 50));

  // Target at (0,0,0), Bot A on upper floor (0.5,10,0), Bot B on same floor (1,0,0).
  target.group.position.set(0, 0, 0);
  botA.group.position.set(0.5, 10, 0);
  botB.group.position.set(1, 0, 0);
  target.takeDamage(200, { by: foes[0] });
  assert.equal(target.brDowned, true);

  // 1. Same-floor Bot B must be selected over horizontally-closer upper-floor Bot A.
  assert.equal(mgr.br.reviveGoalFor(botA, farPlayer), null, 'upper-floor bot must defer to same-floor rescuer');
  const goalB = mgr.br.reviveGoalFor(botB, farPlayer);
  assert.ok(goalB && goalB.reviveId === target.brId, 'same-floor Bot B must be chosen');

  // Stepping Bot B revives target in ~3.1s while Bot A stays idle on upper floor.
  for (let i = 0; i < 32; i++) {
    mgr.br.stepBot(botA, 0.1, farPlayer, [], 45);
    mgr.br.stepBot(botB, 0.1, farPlayer, [], 45);
  }
  assert.equal(target.brDowned, false);
  assert.equal(target.health, BR_SQUAD.reviveHp);

  // 2. With navigation stairs/isolation: unreachable upper-floor Bot A vs 15m ground-floor Bot B -> Bot B wins.
  target.takeDamage(200, { by: foes[0] });
  assert.equal(target.brDowned, true);
  botA.group.position.set(0.5, 10, 0);
  botB.group.position.set(15, 0, 0);
  let stairOpen = false;
  mgr.navigation = {
    findPath(from) {
      if (from.y > 5) {
        return stairOpen ? [{ x: 6, z: 0 }, { x: 0, z: 0 }] : [];
      }
      return [{ x: 0, z: 0 }];
    },
  };
  assert.equal(mgr.br.reviveGoalFor(botA, farPlayer), null);
  assert.equal(mgr.br.reviveGoalFor(botB, farPlayer)?.reviveId, target.brId);

  // Even when stairs open (path ~12m + vertical cost), same-floor closer Bot B still beats upper-floor Bot A.
  stairOpen = true;
  botB.group.position.set(2, 0, 0);
  assert.equal(mgr.br.reviveGoalFor(botA, farPlayer), null);
  assert.equal(mgr.br.reviveGoalFor(botB, farPlayer)?.reviveId, target.brId);

  // 3. Dynamic rescuer switch + bleedout: when same-floor Bot B gets downed, upper-floor Bot A takes over!
  botB.takeDamage(200, { by: foes[0] });
  assert.equal(botB.brDowned, true);
  const switchGoal = mgr.br.reviveGoalFor(botA, farPlayer);
  assert.ok(switchGoal && switchGoal.action === 'revive', 'upper-floor Bot A becomes rescuer when no same-floor teammate stands');

  // While Bot A is still at y=10 (dy > 1.8), target continues bleeding out rather than freezing bleedLeft.
  const bleedBefore = state.actors.get(target.brId).bleedLeft;
  mgr.br.stepBot(botA, 0.5, farPlayer, [], 45);
  state.update(0.5);
  assert.equal(state.actors.get(target.brId).revivedBy, null);
  assert.ok(state.actors.get(target.brId).bleedLeft < bleedBefore, 'bleedout must continue while rescuer descends');

  // Once Bot A descends stairs onto same floor (0.5, 0, 0), it pauses bleedout and revives target.
  mgr.navigation = null;
  botA.group.position.set(0.5, 0, 0);
  botA.floorY = 0;
  for (let i = 0; i < 32; i++) mgr.br.stepBot(botA, 0.1, farPlayer, [], 45);
  assert.equal(target.brDowned, false);
});

test('1.5 regression (TESTER_SEQ 14): same-floor wall separation, through-wall revive block, and detour pathing', () => {
  const sealedWall = { minX: -0.15, maxX: 0.15, minY: 0, maxY: 3, minZ: -45, maxZ: 45 };
  const scene = new THREE.Scene();
  const mgr = new EnemyManager(scene, [new THREE.Vector3(-10, 0, 0), new THREE.Vector3(30, 0, 30)], [sealedWall], 45);
  const state = new BrMatchState();
  mgr.start('br', {
    state,
    layout: {
      squad: true,
      spawns: [{ x: -10, z: 0 }, { x: 30, z: 30 }],
      allySpawns: [new THREE.Vector3(-4, 0, 0)],
      enemySpawns: [new THREE.Vector3(30, 0, 30)],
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
  const [target, botA, botB] = allies;
  const farCam = new THREE.PerspectiveCamera();
  const farPlayer = new Player(farCam, [], new THREE.Vector3(50, 1.7, 50));

  // 1. Sealed 3m wall between Bot A (1,0,0) and downed target (-1,0,0), while Bot B (-4,0,0) has open path.
  target.group.position.set(-1, 0, 0);
  botA.group.position.set(1, 0, 0);
  botB.group.position.set(-4, 0, 0);
  target.takeDamage(200, { by: foes[0] });
  assert.equal(target.brDowned, true);

  assert.equal(mgr.br.reviveGoalFor(botA, farPlayer), null, 'unreachable bot behind wall must not beat open bot');
  assert.equal(mgr.br.reviveGoalFor(botB, farPlayer)?.reviveId, target.brId, 'open-path Bot B must be selected');

  // Stepping Bot A directly across the sealed wall must NEVER start or finish a through-wall revive.
  for (let i = 0; i < 35; i++) mgr.br.stepBot(botA, 0.1, farPlayer, [sealedWall], 45);
  assert.equal(state.actors.get(target.brId).revivedBy, null);
  assert.equal(target.brDowned, true);

  // Stepping Bot B walks to target and completes the revive.
  for (let i = 0; i < 60; i++) mgr.br.stepBot(botB, 0.1, farPlayer, [sealedWall], 45);
  assert.equal(target.brDowned, false);
  assert.equal(target.health, BR_SQUAD.reviveHp);

  // 2. If only Bot A remains standing behind the sealed wall, Bot A still cannot revive through the wall and bleedout proceeds.
  target.takeDamage(200, { by: foes[0] });
  botB.group.position.set(-40, 0, -40);
  botB.takeDamage(200, { by: foes[0] });
  assert.equal(mgr.br.reviveGoalFor(botA, farPlayer), null);
  const bleedBefore = state.actors.get(target.brId).bleedLeft;
  for (let i = 0; i < 10; i++) {
    mgr.br.stepBot(botA, 0.2, farPlayer, [sealedWall], 45);
    state.update(0.2);
  }
  assert.equal(state.actors.get(target.brId).revivedBy, null);
  assert.ok(state.actors.get(target.brId).bleedLeft < bleedBefore);

  // 3. Partial wall with doorway (z: -4..4): Bot A (1,0,0) must NOT channel through the wall; it must route around it.
  const partialWall = { minX: -0.15, maxX: 0.15, minY: 0, maxY: 3, minZ: -4, maxZ: 4 };
  const pScene = new THREE.Scene();
  const pMgr = new EnemyManager(pScene, [new THREE.Vector3(-10, 0, 0), new THREE.Vector3(30, 0, 30)], [partialWall], 45);
  const pState = new BrMatchState();
  pMgr.start('br', {
    state: pState,
    layout: {
      squad: true,
      spawns: [{ x: -10, z: 0 }, { x: 30, z: 30 }],
      allySpawns: [new THREE.Vector3(-4, 0, 0)],
      enemySpawns: [new THREE.Vector3(30, 0, 30)],
      loot: [],
    },
  });
  pState.reset([
    { id: 'player', name: 'تو', team: 'alpha' },
    ...pMgr.enemies.map(e => ({ id: e.brId, name: e.sndName, team: e.team === 'ally' ? 'alpha' : 'bravo' })),
  ], { squad: true });
  pState.update(BR.prep + 0.1);
  const pAllies = pMgr.enemies.filter(e => e.team === 'ally');
  const pFoes = pMgr.enemies.filter(e => e.team === 'enemy');
  const [pTarget, pBotA, pBotB] = pAllies;
  pTarget.group.position.set(-1, 0, 0);
  pBotA.group.position.set(1, 0, 0);
  pBotB.group.position.set(-40, 0, -40);
  pBotB.takeDamage(200, { by: pFoes[0] });
  pTarget.takeDamage(200, { by: pFoes[0] });
  assert.equal(pMgr.br.reviveGoalFor(pBotA, farPlayer)?.reviveId, pTarget.brId);
  pMgr.br.stepBot(pBotA, 0.2, farPlayer, [partialWall], 45);
  assert.equal(pState.actors.get(pTarget.brId).revivedBy, null, 'must not channel through partial wall');
  assert.ok(Math.abs(pBotA.group.position.z) > 0.05, 'bot must detour along z toward doorway');

  // 4. Player-to-bot through-wall revive block in BrRuntime.update.
  const cam = new THREE.PerspectiveCamera();
  const player = new Player(cam, [sealedWall], new THREE.Vector3(1, 1.7, 0));
  const br = new BrRuntime();
  br.squad = true;
  br.storm.reset(45, () => 0.5);
  br.state.reset(makeSquadActors(), { squad: true });
  br.state.update(BR.prep + 0.1);
  const downedAlly = {
    alive: true, team: 'ally', brId: 'ally0', sndName: 'کاوه',
    brDowned: true, health: BR_SQUAD.downedHp, speed: 1.35, brBaseSpeed: 3.4,
    group: { position: new THREE.Vector3(-1, 0, 0) },
  };
  br.state.down('ally0', 'bot3');
  const classes = new Set();
  const actionEl = {
    classList: { add: (...xs) => xs.forEach(x => classes.add(x)), remove: (...xs) => xs.forEach(x => classes.delete(x)) },
    style: { setProperty() {} },
  };
  const rDeps = {
    camera: cam,
    player,
    weapon: { unarmed: false, setTrigger() {}, setUnarmed() {} },
    enemyMgr: { kills: 0, colliders: [sealedWall], enemies: [downedAlly], br: { syncDownedVisual() {} } },
    combatFeed: { showBanner() {}, botKill() {} },
    soundEffects: { pickup() {}, tone() {}, matchStart() {}, death() {} },
    endGame() {}, updateHud() {},
    reviveHold: true,
    reviveActionEl: actionEl,
    reviveActionLabel: { textContent: '' },
  };
  br.update(1.0, rDeps);
  assert.equal(br.state.actors.get('ally0').revivedBy, null, 'player must not revive through wall');
  assert.equal(classes.has('on'), false, 'revive prompt must stay hidden behind wall');

  // Moving player around to open side enables normal revive.
  cam.position.set(-2.0, 1.7, 0);
  for (let i = 0; i < 16; i++) br.update(0.2, rDeps);
  assert.equal(downedAlly.brDowned, false);
  assert.equal(br.state.actors.get('ally0').revives, 0);
  assert.equal(br.state.actors.get('player').revives, 1);
});

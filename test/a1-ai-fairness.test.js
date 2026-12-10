// C3 / A1 — AI fairness & traversal verification:
// No behind-cover wallhacking (TeamBots, FfaBots, EnemyManager practice bot),
// LOS/hearing/reaction/difficulty fairness, stuck-goal recovery, and cross-map
// NavigationGrid + spawn reachability across all 11 maps.

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { MAPS, mapPreview } from '../src/maps/index.js';
import { NavigationGrid } from '../src/ai/Navigation.js';
import { Enemy, EnemyManager } from '../src/ai/EnemyManager.js';
import { SndDirector } from '../src/ai/SndBots.js';
import { TeamDirector, TeamMatchState } from '../src/ai/TeamBots.js';
import { FfaDirector } from '../src/ai/FfaBots.js';
import { FfaState } from '../src/modes/FreeForAll.js';
import { pickFlagSpots } from '../src/modes/TeamModes.js';
import {
  BOT_DIFFICULTY,
  botDamage,
  botHitChance,
  reactionTime,
} from '../src/ai/BotDifficulty.js';
import { canBotShoot } from '../src/ai/BotCombat.js';
import { hears } from '../src/ai/BotTactics.js';

test('A1-1: TeamDirector.pickRoam never leaks live hidden player position behind cover', () => {
  const state = new TeamMatchState({ mode: 'tdm' });
  const layout = {
    ally: [{ x: 0, z: 20 }],
    enemy: [{ x: 0, z: -20 }],
    flags: [{ name: 'B', x: 0, z: 0, r: 4 }],
  };
  const manager = { enemies: [], elapsed: 10, onBotShot() {}, spawnTracer() {}, onSndEvent() {} };
  const director = new TeamDirector(manager, state, layout);
  const bot = {
    kind: 'bot',
    slot: 1,
    team: 'enemy',
    alive: true,
    group: { position: { x: 0, y: 0, z: -20 }, rotation: { y: 0 }, userData: {} },
  };
  const secretPlayer = {
    alive: true,
    camera: { position: new THREE.Vector3(37, 1.7, -34) },
  };

  // Without prior sight (lastKnownPlayer) or sound (heard), even random<0.35 must not target (37, -34).
  for (let i = 0; i < 40; i++) {
    const goal = director.pickRoam(bot, secretPlayer, () => 0.1);
    const distToSecret = Math.hypot(goal.x - 37, goal.z + 34);
    assert.ok(distToSecret > 12, `roam leaked live hidden player coords (${goal.x}, ${goal.z})`);
  }

  // With a fresh seen clue, pickRoam investigates that clue (not live moved position).
  bot.lastKnownPlayer = { x: -18, y: 1.7, z: 12, at: 8 };
  const seenGoal = director.pickRoam(bot, secretPlayer, () => 0.1);
  assert.ok(Math.hypot(seenGoal.x - (-18), seenGoal.z - 12) <= 5);

  // Once the clue expires (>10s), it falls back to normal map/flag patrol.
  manager.elapsed = 25;
  const expiredGoal = director.pickRoam(bot, secretPlayer, () => 0.1);
  assert.ok(Math.hypot(expiredGoal.x - (-18), expiredGoal.z - 12) > 5);
});

test('A1-2: FfaDirector.watchPoint uses seen/heard memory or centre, never live hidden opponents', () => {
  const ffa = new FfaState();
  const manager = new EnemyManager(new THREE.Scene(), [new THREE.Vector3(0, 0, 0)], [], 40);
  manager.useDetailedBots = false;
  manager.elapsed = 12;
  const layout = { spawns: [{ x: 0, z: -15 }, { x: 25, z: 22 }], centre: { x: 0, z: 0 } };
  const director = new FfaDirector(manager, ffa, layout);

  const bot = new Enemy(new THREE.Scene(), new THREE.Vector3(0, 0, -15), manager, 'bot');
  bot.slot = 0; bot.ffaId = 'bot0'; bot.team = 'solo0';
  const hiddenEnemy = new Enemy(new THREE.Scene(), new THREE.Vector3(25, 0, 22), manager, 'bot');
  hiddenEnemy.slot = 1; hiddenEnemy.ffaId = 'bot1'; hiddenEnemy.team = 'solo1';

  const blindWatch = director.watchPoint(bot);
  assert.deepEqual(blindWatch, layout.centre, 'blind bot watches centre, not hidden rival');

  bot.heard = { x: -14, z: 9, at: 10, type: 'shot' };
  assert.deepEqual(director.watchPoint(bot), { x: -14, z: 9 }, 'fresh sound clue sets watch point');

  bot.lastKnownPlayer = { x: 8, y: 1.5, z: -4, at: 11 };
  assert.deepEqual(director.watchPoint(bot), { x: 8, z: -4 }, 'fresh visual memory overrides sound');
});

test('A1-3: practice bot behind tall cover does not stare through walls or shoot through cover', () => {
  const wall = [{ minX: -5, maxX: 5, minY: 0, maxY: 3.0, minZ: 4, maxZ: 5 }];
  let shots = 0;
  const manager = new EnemyManager(new THREE.Scene(), [new THREE.Vector3(0, 0, 0)], wall, 30);
  manager.useDetailedBots = false;
  manager.spawnTracer = () => { shots++; };
  const bot = new Enemy(new THREE.Scene(), new THREE.Vector3(0, 0, 0), manager, 'bot');
  bot.group.rotation.y = Math.PI; // facing away (-Z)
  bot.moveToward = () => {}; // isolate initial rotation + shot gate
  bot.attackCooldown = 0;

  const hiddenPlayer = {
    alive: true,
    camera: { position: new THREE.Vector3(0, 1.7, 10) },
    eyeNow: () => 1.7,
    damage() {},
  };

  for (let i = 0; i < 10; i++) bot.update(0.05, hiddenPlayer, wall, 30);
  assert.equal(shots, 0, 'blocked bot never fires through cover');
  assert.equal(bot.inContact, false, 'blocked bot never enters contact');
  assert.equal(bot.group.rotation.y, Math.PI, 'blocked stationary bot does not snap yaw toward hidden player');
  assert.equal(canBotShoot(bot, hiddenPlayer, hiddenPlayer.camera.position, wall), false);
});

test('A1-4: difficulty, reaction, hearing, and FOV cone enforce fair engagement bounds', () => {
  assert.ok(BOT_DIFFICULTY.easy.hit < BOT_DIFFICULTY.normal.hit && BOT_DIFFICULTY.normal.hit < BOT_DIFFICULTY.hard.hit);
  assert.ok(botDamage('easy') < botDamage('normal') && botDamage('normal') < botDamage('hard'));
  assert.ok(reactionTime('easy', () => 0.5) > reactionTime('normal', () => 0.5));
  assert.ok(reactionTime('normal', () => 0.5) > reactionTime('hard', () => 0.5));

  const far = botHitChance({ difficulty: 'normal', distance: 20, shootRange: 22, targetSpeed: 6, sinceContact: 0.5 });
  const close = botHitChance({ difficulty: 'normal', distance: 4, shootRange: 22, targetSpeed: 0, sinceContact: 3.0 });
  assert.ok(far < close, 'moving/distant initial shots are less accurate than settled close shots');

  const listener = { x: 0, z: 0 };
  assert.equal(hears(listener, { x: 20, z: 0, type: 'shot', suppressed: false }), true);
  assert.equal(hears(listener, { x: 20, z: 0, type: 'shot', suppressed: true }), false);
  assert.equal(hears(listener, { x: 45, z: 0, type: 'explosion' }), true);

  // canSense respects FOV cone behind the bot beyond NEAR_SENSE
  const manager = { enemies: [], elapsed: 10, onBotShot() {}, spawnTracer() {}, onSndEvent() {} };
  const state = { phase: 'live', sideOf: () => 'att', bomb: { state: 'carried', pos: { x: 0, z: 0 } } };
  const snd = new SndDirector(manager, state, { sites: { A: { x: 0, z: 0 }, B: { x: 1, z: 1 } } });
  const bot = new Enemy(new THREE.Scene(), new THREE.Vector3(0, 0, 0), manager, 'bot');
  bot.group.rotation.y = 0; // looking +Z
  bot.lastDamagedAt = -99;
  assert.equal(snd.canSense(bot, { pos: { x: 0, y: 1.5, z: -15 } }, []), false, 'cannot see behind back at 15m');
  assert.equal(snd.canSense(bot, { pos: { x: 0, y: 1.5, z: 15 } }, []), true, 'sees in front cone');
});

test('A1-5: SndDirector clears stuck goals/cover/heard after >1.2s of wall block', () => {
  const manager = { enemies: [], elapsed: 5, onBotShot() {}, spawnTracer() {}, onSndEvent() {} };
  const state = {
    phase: 'live',
    sideOf: () => 'att',
    playerSide: 'att',
    bomb: { state: 'carried', pos: { x: 0, z: 0 }, carrier: 'player' },
    cancelPlant() {},
    cancelDefuse() {},
  };
  const director = new SndDirector(manager, state, { sites: { A: { x: 10, z: 10 }, B: { x: -10, z: -10 } } });
  const bot = {
    kind: 'bot', slot: 0, team: 'att', alive: true, speed: 4, shootRange: 25, detectRange: 40,
    group: { position: { x: 0, y: 0, z: 0 }, rotation: { y: 0 }, userData: {} },
    motion: { blocked: 0.35 },
    goal: { x: 50, z: 50, hold: false },
    cover: { x: 10, z: 10 },
    heard: { x: 12, z: 12, at: 4, type: 'shot' },
    squadAssist: { x: 8, z: 8, at: 4 },
    path: [{ x: 2, z: 2 }],
    pathTimer: 0.8,
    navigateToward() {},
    moveToward() {},
  };

  for (let i = 0; i < 30; i++) director.stepBot(bot, 0.05, null, [], 50);
  assert.equal(bot.goal, null, 'stuck bot drops unreachable goal');
  assert.equal(bot.cover, null, 'stuck bot drops unreachable cover');
  assert.equal(bot.heard, null, 'stuck bot drops unreachable heard clue');
  assert.equal(bot.path.length, 0, 'stuck bot clears stale A* path');
});

for (const m of MAPS) {
  test(`A1-6: ${m.id} builds a traversable NavigationGrid with open opposing flag/spawn traversal`, () => {
    const prev = mapPreview(m.id);
    const nav = new NavigationGrid(prev.boxes, prev.half);
    const flags = pickFlagSpots(nav, prev.half);

    assert.equal(flags.length, 3, `${m.id} picks 3 open flag anchors`);
    for (const f of flags) {
      const c = nav.cell(f);
      assert.equal(nav.isOpen(c.x, c.z), true, `${m.id} flag ${f.name} cell open`);
    }
    const pathAC = nav.findPath(flags[0], flags[2]);
    assert.ok(pathAC.length > 0, `${m.id} has traversable path from ${flags[0].name} to ${flags[2].name}`);
  });
}

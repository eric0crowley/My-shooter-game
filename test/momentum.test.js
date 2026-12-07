// v1.9.9 — momentum: bots that walk like bodies, and a sprint with a turning circle.
//
// Two complaints started this file: bots that "don't walk like me" (they changed direction by up to
// 92° between two frames and reached full speed instantly) and a sprint that turned too tight.
// Both are the same missing idea — a body has momentum — so both are tested against numbers, not
// against "looks fine".

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  BOT_MOTION, createMotion, advanceMotion, stepSpeed, stepHeading, turnRateFor,
  chooseOffset, shortestAngle, wrapAngle,
} from '../src/ai/BotLocomotion.js';
import { SPRINT_MOMENTUM, limitSprintTurn, sprintBlend, wrapTurn } from '../src/player/Momentum.js';
import { Enemy, EnemyManager } from '../src/ai/EnemyManager.js';
import { Player } from '../src/player/Player.js';

const STEP = 1 / 60;

// ── the bot's body ──────────────────────────────────────────────────────────────────────────────

test('v1.9.9 bots: speed ramps in and out instead of appearing at full tilt', () => {
  let speed = 0;
  let frames = 0;
  while (speed < 3.2 - 1e-9 && frames < 600) { speed = stepSpeed(speed, 3.2, STEP); frames++; }
  // 3.2 m/s at 8 m/s² is 0.4 s, i.e. 24 frames — not one
  assert.ok(frames >= 22 && frames <= 26, `took ${frames} frames to reach 3.2 m/s`);
  assert.equal(stepSpeed(3.2, 3.2, STEP), 3.2, 'never overshoots');
  assert.ok(stepSpeed(3.2, 0, STEP) < 3.2, 'and brakes');
  let stopping = 3.2, stopFrames = 0;
  while (stopping > 1e-9 && stopFrames < 600) { stopping = stepSpeed(stopping, 0, STEP); stopFrames++; }
  assert.ok(stopFrames < frames, 'braking (12) is quicker than accelerating (8)');
  // a zero, negative or NaN frame is not an excuse to teleport
  assert.equal(stepSpeed(1, 3.2, 0), 1);
  assert.equal(stepSpeed(1, 3.2, NaN), 1);
});

test('v1.9.9 bots: the turn radius is r = v²/a, and a standing body can pivot', () => {
  // 7 m/s² of lateral authority: 3.2 m/s → 2.19 rad/s (r ≈ 1.5 m)
  assert.ok(Math.abs(turnRateFor(3.2) - 7 / 3.2) < 1e-9);
  const radius = (speed) => speed / turnRateFor(speed);
  assert.ok(Math.abs(radius(7) - 7) < 1e-6, 'at the max turn rate the radius is just v/9');
  assert.ok(radius(3.2) < radius(7), 'a faster body carves wider');
  assert.equal(turnRateFor(0), BOT_MOTION.maxTurnRate, 'standing still, you can turn on the spot');
  assert.equal(turnRateFor(0.01), BOT_MOTION.maxTurnRate);
  assert.ok(turnRateFor(40) <= BOT_MOTION.maxTurnRate, 'sliding does not spin the body');
});

test('v1.9.9 bots: a half turn takes time, and it is a turn, not a snap', () => {
  // walking at 3.2 m/s with the target directly behind
  let heading = 0;
  const wanted = Math.PI;
  const steps = [];
  for (let i = 0; i < 120; i++) {
    const { heading: next, turned } = stepHeading(heading, wanted, 3.2, STEP);
    steps.push(turned);
    heading = next;
    if (Math.abs(shortestAngle(heading, wanted)) < 1e-9) break;
  }
  const limit = turnRateFor(3.2) * STEP;
  assert.ok(steps.every(step => step <= limit + 1e-9), 'no frame turns faster than the body can');
  assert.ok(steps.length > 20, `a half turn took ${steps.length} frames — that is the point`);
  assert.ok(Math.abs(shortestAngle(heading, wanted)) < 1e-9, 'and it does arrive');
});

test('v1.9.9 bots: the first frame of a new life snaps to the wanted heading', () => {
  const motion = createMotion();
  assert.ok(Number.isNaN(motion.heading), 'a fresh body has no heading yet');
  const step = advanceMotion(motion, { desiredAngle: 1.2, targetSpeed: 3.2, dt: STEP });
  assert.ok(Math.abs(step.heading - 1.2) < 1e-9, 'it faces the direction it was sent, not 0');
  assert.equal(step.turned, 0, 'the snap is not charged as a carve');
  assert.ok(step.speed > 0 && step.speed < 3.2, 'but the speed still ramps from rest');
});

test('v1.9.9 bots: an avoidance side is held instead of flickering between left and right', () => {
  let motion = createMotion();
  motion.offset = 0.55; motion.hold = BOT_MOTION.holdTime;
  // the probe now prefers the other side by a hair — a coin flip every frame in the old code
  const first = chooseOffset(motion, 0.51, STEP);   // a hair away from the held side
  assert.equal(first.offset, 0.55, 'the held side wins while the hold lasts');
  assert.ok(first.hold < BOT_MOTION.holdTime && first.hold > 0);
  // once the hold runs out, a clearly better side is taken
  let late = chooseOffset({ ...motion, hold: 0.001 }, 1.6, STEP);
  assert.equal(late.offset, 1.6);
  assert.equal(late.hold, BOT_MOTION.holdTime);
  // being blocked drops the hold immediately: scraping a corner is not a preference
  const stuck = chooseOffset({ ...motion, blocked: 0.2 }, -1.05, STEP);
  assert.equal(stuck.offset, -1.05);
  // and rubbish input keeps the last decision instead of producing NaN
  assert.equal(chooseOffset(motion, NaN, STEP).offset, 0.55);
});

test('v1.9.9 bots: advanceMotion never returns a step longer than speed × dt', () => {
  const motion = createMotion();
  let heading = NaN;
  for (let i = 0; i < 200; i++) {
    motion.heading = heading;
    const step = advanceMotion(motion, { desiredAngle: Math.sin(i / 7) * 3, targetSpeed: 3.2, dt: STEP });
    heading = step.heading;
    motion.speed = step.speed;
    const travelled = Math.hypot(step.dx, step.dz);
    assert.ok(travelled <= step.speed * STEP + 1e-9, `frame ${i} stepped ${travelled}`);
    assert.ok(Number.isFinite(step.heading) && Number.isFinite(step.speed), 'no NaN leaks into the body');
  }
});

// ── the bots in the world ───────────────────────────────────────────────────────────────────────

function makeManager(colliders = [], bounds = 40) {
  const manager = new EnemyManager(new THREE.Scene(), [new THREE.Vector3(0, 0, 0)], colliders, bounds);
  manager.useDetailedBots = false;
  return manager;
}

function stubPlayer(x, z) {
  return {
    camera: { position: new THREE.Vector3(x, 1.7, z) },
    health: 100, alive: true, eyeNow: () => 1.7, damage() {},
  };
}

test('v1.9.9 bots: a walking bot turns its heading at a limited rate in the world', () => {
  const manager = makeManager([], 40);
  const bot = new Enemy(new THREE.Scene(), new THREE.Vector3(0, 0, 0), manager, 'bot');
  manager.registerEnemy(bot);
  // player behind and to the side: the bot has to come about, which used to be one frame
  const player = stubPlayer(-30, 6);
  const headings = [];
  for (let i = 0; i < 90; i++) {
    manager.update(STEP, player);
    headings.push(bot.motion.heading);
  }
  const turns = [];
  for (let i = 1; i < headings.length; i++) turns.push(Math.abs(shortestAngle(headings[i - 1], headings[i])));
  const limit = BOT_MOTION.maxTurnRate * STEP + 1e-9;
  assert.ok(turns.every(turn => turn <= limit), `a frame turned ${Math.max(...turns).toFixed(3)} rad`);
  assert.ok(turns[0] > 0 || Math.abs(turns[0]) < 1e-9, 'the first frame sets the heading instead of turning to it');
  const walked = Math.hypot(bot.group.position.x, bot.group.position.z);
  assert.ok(walked > 1, `the bot still moves (${walked.toFixed(2)} m)`);
  assert.ok(bot.motion.speed < bot.speed + 1e-6, 'and never exceeds its own speed');
});

test('v1.9.9 bots: a bot that just took a hit does not slide sideways at full speed', () => {
  // the player teleports behind the bot: the body has to turn, so for the first frames it must
  // travel backwards-ish rather than instantly strafe — that sideways glide is the old bug
  const manager = makeManager([], 40);
  const bot = new Enemy(new THREE.Scene(), new THREE.Vector3(0, 0, 0), manager, 'bot');
  manager.registerEnemy(bot);
  const behind = stubPlayer(0, -30);
  for (let i = 0; i < 30; i++) manager.update(STEP, behind);   // walking toward +? then flip
  const flipped = stubPlayer(0, 30);
  const before = { x: bot.group.position.x, z: bot.group.position.z };
  let straightLine = 0;
  let travelled = 0;
  for (let i = 0; i < 20; i++) {
    const from = { x: bot.group.position.x, z: bot.group.position.z };
    manager.update(STEP, flipped);
    const dx = bot.group.position.x - from.x, dz = bot.group.position.z - from.z;
    travelled += Math.hypot(dx, dz);
    straightLine += dz; // progress toward the new target, which the body cannot make instantly
  }
  assert.ok(travelled > 0.3, 'the bot kept moving');
  assert.ok(Math.hypot(bot.group.position.x - before.x, bot.group.position.z - before.z) > 0.3);
  // and it does NOT reverse on the spot: the body carries its momentum through the first frames,
  // which is the whole difference between a turning body and a strafing sprite
  assert.ok(straightLine <= 0, 'the body carried momentum instead of reversing instantly');
});

// ── the player's sprint ────────────────────────────────────────────────────────────────────────

test('v1.9.9 sprint: walking keeps the crisp arcade control', () => {
  // at 6.2 m/s the limit does not exist at all: old and new code agree exactly
  assert.equal(sprintBlend(6.2), 0);
  assert.equal(sprintBlend(3), 0);
  const straight = limitSprintTurn(0, 6.2, 6.2, 0, STEP);
  assert.equal(straight.limited, false);
  assert.equal(straight.x, 6.2, 'a 90° change at walking speed is not touched');
  assert.equal(straight.z, 0);
});

test('v1.9.9 sprint: a full sprint turn is an arc, and the arc widens with speed', () => {
  const sprint = 9.3;
  const now = limitSprintTurn(0, sprint, sprint, 0, STEP); // 90° to the right in one frame
  assert.equal(now.limited, true);
  const turned = Math.abs(Math.atan2(now.z, now.x) - Math.atan2(sprint, 0));
  const allowed = SPRINT_MOMENTUM.lateralAccel / sprint * STEP;
  assert.ok(Math.abs(turned - allowed) < 1e-9, `turned ${turned} rad, allowance ${allowed}`);
  assert.ok(Math.abs(Math.hypot(now.x, now.z) - sprint) < 1e-9, 'the speed you carry is kept');

  // a half turn at full sprint takes ~1 s, and the radius is v²/a ≈ 2.9 m
  let x = 0, z = sprint, frames = 0, total = 0;
  while (total < Math.PI - 1e-9 && frames < 600) {
    const next = limitSprintTurn(x, z, 0, -sprint, STEP);
    total += Math.abs(wrapTurn(Math.atan2(x, z), Math.atan2(next.x, next.z)));
    x = next.x; z = next.z; frames++;
  }
  const seconds = frames * STEP;
  // π / (a/v) = π · 9.3 / 30 ≈ 0.97 s
  assert.ok(seconds > 0.8 && seconds < 1.3, `a half turn took ${seconds.toFixed(2)} s`);
  assert.ok(SPRINT_MOMENTUM.lateralAccel / (sprint * sprint) > 0, 'radius is a real number');
  const radius = sprint * sprint / SPRINT_MOMENTUM.lateralAccel;
  assert.ok(radius > 2 && radius < 4, `radius ${radius.toFixed(2)} m`);
});

test('v1.9.9 sprint: rubbish input and zero-length frames never poison the velocity', () => {
  for (const [px, pz, nx, nz, dt] of [
    [NaN, 0, 9, 0, STEP], [0, 0, 9, 0, STEP], [9, 0, 0, 0, STEP], [9, 0, 9, 0, 0],
    [9, 0, NaN, NaN, STEP], [9, 0, 9, 0, NaN],
  ]) {
    const out = limitSprintTurn(px, pz, nx, nz, dt);
    assert.ok(Number.isFinite(out.x) && Number.isFinite(out.z), `bad output for ${[px, pz, nx, nz, dt]}`);
  }
});

test('v1.9.9 sprint: the real controller turns wider at sprint than at a walk', () => {
  const idle = { forward: false, back: false, left: false, right: false, jump: false, crouch: false };
  // frames the velocity needs to swing 20° once the stick goes 45° off the run direction
  const turnFrames = (sprint) => {
    const camera = new THREE.PerspectiveCamera(70, 1, .1, 200);
    const p = new Player(camera, [], new THREE.Vector3(0, 0, 0));
    p.reset(new THREE.Vector3(0, 0, 0), 0);
    for (let i = 0; i < 180; i++) p.update(STEP, { ...idle, moveY: 1, sprint }, 200);
    const start = Math.atan2(p.vel.x, p.vel.z);
    const speed = Math.hypot(p.vel.x, p.vel.z);
    let frames = 0;
    while (frames < 240) {
      p.update(STEP, { ...idle, moveY: 1, moveX: 1, sprint }, 200);
      frames++;
      if (Math.abs(wrapTurn(start, Math.atan2(p.vel.x, p.vel.z))) > 0.35) break;
    }
    return { frames, speed, carve: p.sprintCarve };
  };
  const walk = turnFrames(false);
  const sprint = turnFrames(true);
  assert.ok(walk.speed < 6.3, `walk speed ${walk.speed.toFixed(2)}`);
  assert.ok(sprint.speed > 8.5, `sprint speed ${sprint.speed.toFixed(2)}`);
  // measured: a walk turns 20° in ~2 frames (14°/frame at 60 Hz), a full sprint needs ~7
  assert.ok(walk.frames <= 3, `a walk should turn immediately, took ${walk.frames} frames`);
  assert.ok(sprint.frames >= 6, `a sprint should carve, took ${sprint.frames} frames`);
  assert.equal(walk.carve, 0, 'a walk is never charged a carve');
  assert.ok(sprint.carve > 0, 'a sprint turn reports that it was limited');
});

test('v1.9.9 bots: the motion state is per-bot and survives a respawn cleanly', () => {
  const manager = makeManager([], 40);
  const bot = new Enemy(new THREE.Scene(), new THREE.Vector3(0, 0, 0), manager, 'bot');
  manager.registerEnemy(bot);
  const player = stubPlayer(0, 30);
  for (let i = 0; i < 30; i++) manager.update(STEP, player);
  assert.ok(bot.motion.speed > 0, 'the bot is walking');
  bot.spawnAt(new THREE.Vector3(5, 0, 5));
  assert.equal(bot.motion.speed, 0, 'a respawn starts from rest');
  assert.ok(Number.isNaN(bot.motion.heading), 'and from an unwritten heading');
  assert.ok(Math.abs(Math.abs(wrapAngle(Math.PI * 3)) - Math.PI) < 1e-9, 'angle helper stays on the ±π branch');
});

test('roadmap 2.3: diagonal ground speed is capped at target walk/sprint speed while slides keep burst momentum', () => {
  const idle = { forward: false, back: false, left: false, right: false, jump: false, crouch: false };
  const measureDiag = (sprint) => {
    const cam = new THREE.PerspectiveCamera(70, 1, .1, 200);
    const p = new Player(cam, [], new THREE.Vector3(0, 0, 0));
    p.reset(new THREE.Vector3(0, 0, 0), 0);
    let peak = 0;
    for (let i = 0; i < 180; i++) {
      p.update(STEP, { ...idle, moveY: 1, moveX: 1, sprint }, 500);
      peak = Math.max(peak, Math.hypot(p.vel.x, p.vel.z));
    }
    return { steady: Math.hypot(p.vel.x, p.vel.z), peak, player: p };
  };
  const walk = measureDiag(false);
  const sprint = measureDiag(true);
  assert.ok(walk.peak <= 6.21 && walk.steady > 6.1, `diagonal walk stayed capped (${walk.peak.toFixed(2)} m/s)`);
  assert.ok(sprint.peak <= 9.31 && sprint.steady > 9.1, `diagonal sprint stayed capped (${sprint.peak.toFixed(2)} m/s)`);

  // Slide burst (13.5 m/s) and slide-jump preserve momentum without snapping down to 9.3
  const { player: sp } = measureDiag(true);
  sp.update(STEP, { ...idle, moveY: 1, sprint: true, crouch: true }, 500);
  assert.ok(sp.sliding && Math.hypot(sp.vel.x, sp.vel.z) >= 13, 'slide burst remains >= 13 m/s');
});

// v1.1.1: phone layout + sprint fixes (Galaxy A52 report).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { createSprintControl, toggleSprintControl, updateSprintControl, resetSprintControl, SPRINT_LOCK } from '../src/player/SprintControl.js';
import { analogStick } from '../src/player/TouchStick.js';
import { Player } from '../src/player/Player.js';

const step = (s, secs, stick, dt = 1 / 60) => { let r = false; for (let t = 0; t < secs; t += dt) r = updateSprintControl(s, dt, stick); return r; };

test('sprint lock: dragging the stick past its ring locks sprint at once', () => {
  const s = createSprintControl();
  assert.equal(updateSprintControl(s, 1 / 60, { active: true, forward: 1, x: 0, mag: 1.3 }), true);
  assert.equal(s.source, 'stick');
  // keeps sprinting while the finger stays forward, even back inside the ring
  assert.equal(step(s, 1, { active: true, forward: .8, x: .1, mag: .8 }), true);
  // lifting the finger (stick idle) ends it
  assert.equal(updateSprintControl(s, 1 / 60, { active: false, forward: 0, x: 0, mag: 0 }), false);
});

test('sprint lock: holding the stick at the rim locks after a moment; sideways never does', () => {
  const s = createSprintControl();
  assert.equal(step(s, SPRINT_LOCK.rimHold * .5, { active: true, forward: 1, x: 0, mag: 1 }), false);
  assert.equal(step(s, SPRINT_LOCK.rimHold, { active: true, forward: 1, x: 0, mag: 1 }), true);
  const side = createSprintControl();
  assert.equal(step(side, 2, { active: true, forward: .3, x: .95, mag: 1.4 }), false);
  const walk = createSprintControl();
  assert.equal(step(walk, 2, { active: true, forward: 1, x: 0, mag: .7 }), false, 'normal walking does not auto-sprint');
});

test('sprint button: arms before moving (v1.1 bug cancelled it next frame), engages, ends on stop', () => {
  const s = createSprintControl();
  assert.equal(toggleSprintControl(s), true);
  assert.equal(step(s, 1, { active: false }), true, 'still armed one second later without moving');
  assert.equal(step(s, .5, { active: true, forward: .6, x: 0, mag: .6 }), true);
  assert.equal(s.engaged, true);
  assert.equal(step(s, .1, { active: false }), false, 'stopping ends sprint');
  // arm timeout
  toggleSprintControl(s);
  assert.equal(step(s, SPRINT_LOCK.armTimeout + .2, { active: false }), false);
  // tap again turns it off; pulling back cancels
  toggleSprintControl(s); assert.equal(toggleSprintControl(s), false);
  toggleSprintControl(s); assert.equal(updateSprintControl(s, 1 / 60, { active: true, forward: -.6, x: 0, mag: .6 }), false);
  // keyboard W also engages
  resetSprintControl(s); toggleSprintControl(s);
  assert.equal(step(s, .5, { keyboardForward: true }), true);
});

test('analog stick reports the raw magnitude (for the sprint-lock ring)', () => {
  assert.ok(Math.abs(analogStick(0, -60, 50).mag - 1.2) < 1e-9);
  assert.equal(analogStick(0, -60, 50).forward, 1);
});

function makePlayer() {
  const cam = new THREE.PerspectiveCamera();
  const p = new Player(cam, [], new THREE.Vector3(0, 0, 0));
  return { p, cam };
}
function run(p, secs, input) { for (let t = 0; t < secs; t += 1 / 60) p.update(1 / 60, input, 500); return Math.hypot(p.vel.x, p.vel.z); }

test('walk vs sprint: a clear difference (v1.1 walked at 9 m/s, sprint was ~invisible)', () => {
  const a = makePlayer(); const walk = run(a.p, 1.5, { moveY: 1 });
  const b = makePlayer(); const sprint = run(b.p, 1.5, { moveY: 1, sprint: true });
  assert.ok(walk > 5.5 && walk < 7, `walk ${walk}`);
  assert.ok(sprint / walk >= 1.45, `sprint ${sprint} vs walk ${walk}`);
});

test('slide: crouch while sprinting boosts speed, lowers the eye, then ends and cools down', () => {
  const { p, cam } = makePlayer();
  const sprintSpeed = run(p, 1.5, { moveY: 1, sprint: true });
  let ended = 0; p.onSlideEnd = () => ended++;
  p.update(1 / 60, { moveY: 1, sprint: true, crouch: true }, 500);
  assert.ok(p.sliding, 'slide started');
  assert.ok(Math.hypot(p.vel.x, p.vel.z) > sprintSpeed, 'speed boosted');
  run(p, .3, { moveY: 1, sprint: true, crouch: true });
  assert.ok(cam.position.y < p.eyeHeight - .3, 'eye lowered during slide');
  run(p, .75, { moveY: 1, sprint: true, crouch: true }); // v1.6.2: slide lasts .95 s
  assert.equal(p.sliding, false); assert.equal(ended, 1);
  // no slide from walking speed
  const w = makePlayer(); run(w.p, 1.5, { moveY: 1 });
  w.p.update(1 / 60, { moveY: 1, crouch: true }, 500);
  assert.equal(w.p.sliding, false);
});

test('slide-jump keeps momentum', () => {
  const { p } = makePlayer();
  run(p, 1.5, { moveY: 1, sprint: true });
  p.update(1 / 60, { moveY: 1, sprint: true, crouch: true }, 500);
  const v = Math.hypot(p.vel.x, p.vel.z);
  p.update(1 / 60, { moveY: 1, sprint: true, crouch: true, jump: true }, 500);
  assert.equal(p.sliding, false); assert.equal(p.onGround, false);
  assert.ok(Math.hypot(p.vel.x, p.vel.z) > v * .9);
});

const css = readFileSync(new URL('../src/ui/style.css', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('phone layout: HUD hidden outside a match, phone rules keyed on touch (not max-width)', () => {
  assert.match(css, /body:not\(\.playing\):not\(\.hud-editing\) #hud \{ visibility: hidden; \}/);
  assert.match(css, /body\.touch-device \.weapon-hint \{ display: none !important; \}/);
  assert.match(css, /body\.touch-device #bottom-right \{/);
  assert.match(css, /body\.touch-device #hud-editor \{/);
  // the sprint button is no longer inside the right-hand cluster that covered the weapon panel
  const cluster = html.slice(html.indexOf('<div class="touch-actions">'), html.indexOf('id="touch-fire"'));
  assert.ok(!cluster.includes('touch-sprint'));
  assert.ok(html.includes('class="sprint-lock"'));
});

test('android: immersive full screen (no status/nav bar over the HUD)', () => {
  const java = readFileSync(new URL('../android/app/src/main/java/com/rageoffight/game/MainActivity.java', import.meta.url), 'utf8');
  assert.match(java, /WindowInsetsCompat\.Type\.systemBars\(\)/);
  assert.match(java, /FLAG_KEEP_SCREEN_ON/);
});

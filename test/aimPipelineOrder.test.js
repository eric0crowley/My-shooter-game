import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import { updateAimBlockedState } from '../src/hud/FrameHud.js';
const main=readFileSync(new URL('../src/main.js',import.meta.url),'utf8');
const frameHud=readFileSync(new URL('../src/hud/FrameHud.js',import.meta.url),'utf8');
const frameLoop=readFileSync(new URL('../src/match/FrameLoop.js',import.meta.url),'utf8');
const weapon=readFileSync(new URL('../src/player/Weapon.js',import.meta.url),'utf8');
test('real main wiring refreshes immediate shots through PlayerAim instead of reading cached tppOffset',()=>{const a=main.slice(main.indexOf('weapon.aimResolver ='),main.indexOf('const enemyMgr ='));assert.match(a,/playerAim\.resolve\(origin, dir, range/);assert.doesNotMatch(a,/origin\)\.add\(tppOffset\)/);assert.match(main,/weapon\.beforeAimStep =/);});
test('positive weapon updates prepare camera before automatic dispatch; invalid dt cannot advance camera',()=>{const a=weapon.slice(weapon.indexOf('  update(dt, motion'));assert.ok(a.indexOf('if (!Number.isFinite(dt)')<a.indexOf('this.beforeAimStep?.(dt)'));assert.ok(a.indexOf('this.beforeAimStep?.(dt)')<a.indexOf('this.fire();'));});
test('HUD consumes the same solution including target hits every frame, without the old three-frame cover-only lag',()=>{
  assert.match(frameLoop,/aimBlocked = updateAimBlockedState\(/);
  assert.match(frameHud,/playerAim\.resolve\(null, null, weapon\.current\?\.range \|\| 120, 'hud'\)/);
  assert.doesNotMatch(main,/\+\+aimBlockFrame % 3/);
  assert.doesNotMatch(frameHud,/\+\+aimBlockFrame % 3/);
  assert.match(frameHud,/return solution \? solution\.blocked : false;/);
  const toggles = [];
  const doc = { body: { classList: { toggle: (cls, val) => toggles.push([cls, val]) } } };
  const next = updateAimBlockedState({
    playerAim: { resolve: () => ({ blocked: true }) },
    weapon: { current: { range: 80 } },
    running: true, gameOver: false, aimBlocked: false, doc,
  });
  assert.equal(next, true);
  assert.deepEqual(toggles, [['aim-blocked', true]]);
});
test('render refresh is zero-time during gameplay, and simulation frame IDs begin before substeps',()=>{const frame=main.slice(main.indexOf('function animateFrame('));assert.ok(frame.indexOf('playerAim.beginFrame()')<frame.indexOf('stepSimulation(elapsed'));assert.match(frameLoop,/playerAim\.prepare\(running && !gameOver \? 0 : elapsed\)/);});

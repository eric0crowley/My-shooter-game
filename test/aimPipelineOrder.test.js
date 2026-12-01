import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const main=readFileSync(new URL('../src/main.js',import.meta.url),'utf8');
const weapon=readFileSync(new URL('../src/player/Weapon.js',import.meta.url),'utf8');
test('real main wiring refreshes immediate shots through PlayerAim instead of reading cached tppOffset',()=>{const a=main.slice(main.indexOf('weapon.aimResolver ='),main.indexOf('const enemyMgr ='));assert.match(a,/playerAim\.resolve\(origin, dir, range/);assert.doesNotMatch(a,/origin\)\.add\(tppOffset\)/);assert.match(main,/weapon\.beforeAimStep =/);});
test('positive weapon updates prepare camera before automatic dispatch; invalid dt cannot advance camera',()=>{const a=weapon.slice(weapon.indexOf('  update(dt, motion'));assert.ok(a.indexOf('if (!Number.isFinite(dt)')<a.indexOf('this.beforeAimStep?.(dt)'));assert.ok(a.indexOf('this.beforeAimStep?.(dt)')<a.indexOf('this.fire();'));});
test('HUD consumes the same solution including target hits every frame, without the old three-frame cover-only lag',()=>{assert.match(main,/playerAim\.resolve\(null, null, weapon\.current\?\.range \|\| 120, 'hud'\)/);assert.doesNotMatch(main,/\+\+aimBlockFrame % 3/);assert.match(main,/aimBlocked = solution \? solution\.blocked : false/);});
test('render refresh is zero-time during gameplay, and simulation frame IDs begin before substeps',()=>{const frame=main.slice(main.indexOf('function animateFrame('));assert.ok(frame.indexOf('playerAim.beginFrame()')<frame.indexOf('stepSimulation(elapsed'));assert.match(frame,/playerAim\.prepare\(running && !gameOver \? 0 : elapsed\)/);});

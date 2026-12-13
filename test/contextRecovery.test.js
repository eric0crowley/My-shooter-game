import test from 'node:test';
import assert from 'node:assert/strict';
import { ContextRecovery } from '../src/core/ContextRecovery.js';
function setup() {
  const events = new EventTarget(), log = [];
  const r = new ContextRecovery(events, { lost: () => log.push('lost'), restored: () => log.push('restored'), failed: () => log.push('failed') });
  return { events, log, r };
}
test('C25 context loss prevents default and freezes render until restored', () => {
  const { events, log, r } = setup(); const e = new Event('webglcontextlost', { cancelable: true });
  events.dispatchEvent(e); assert.equal(e.defaultPrevented, true); assert.equal(r.canRender, false); assert.deepEqual(log, ['lost']);
  events.dispatchEvent(new Event('webglcontextrestored')); assert.equal(r.canRender, true); assert.deepEqual(log, ['lost', 'restored']);
});
test('C25 duplicate loss/restore events are idempotent and unsolicited restore is ignored', () => {
  const { events, log } = setup();
  events.dispatchEvent(new Event('webglcontextrestored'));
  for (let i = 0; i < 2; i++) events.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
  for (let i = 0; i < 2; i++) events.dispatchEvent(new Event('webglcontextrestored'));
  assert.deepEqual(log, ['lost', 'restored']);
});
test('C25 failed renderer rebuild stays blocked; retry restore may recover', () => {
  const events = new EventTarget(); let fail = true, errors = 0;
  const r = new ContextRecovery(events, { restored: () => { if (fail) throw new Error('GPU'); }, failed: () => errors++ });
  events.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
  events.dispatchEvent(new Event('webglcontextrestored')); assert.equal(r.canRender, false); assert.equal(errors, 1);
  fail = false; events.dispatchEvent(new Event('webglcontextrestored')); assert.equal(r.canRender, true);
});
test('C25 dispose unregisters listeners', () => {
  const { events, log, r } = setup(); r.dispose(); events.dispatchEvent(new Event('webglcontextlost')); assert.deepEqual(log, []);
});
import { readFileSync } from 'node:fs';
const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const lifecycle = readFileSync(new URL('../src/match/Lifecycle.js', import.meta.url), 'utf8');
test('C25 game loop checks recovery before simulation/render and drops lost wall time', () => {
  const loop = main.slice(main.indexOf('function animate('));
  assert.ok(loop.indexOf('!contextRecovery.canRender') < loop.indexOf('stepSimulation('));
  assert.match(loop, /!contextRecovery.canRender[\s\S]*?clock.getDelta\(\);[\s\S]*?return;/);
});
test('C25 resume and start cannot enter a lost context', () => {
  assert.match(lifecycle, /function enterGame\(\) \{\s*if \(!getContextRecovery\(\)\?\.canRender \|\| state\.retryMatchReward\) return;/);
  assert.match(lifecycle, /function startGame\([^\n]+\{\s*if \(!getContextRecovery\(\)\?\.canRender \|\| state\.retryMatchReward\) return;/);
  assert.match(main, /getContextRecovery: \(\) => contextRecovery/);
});

function timedRecovery(options = {}) {
  const events = new EventTarget(), jobs = new Map(); let id = 0;
  const errors = [], r = new ContextRecovery(events, {
    timeoutMs: 15000, schedule: fn => { jobs.set(++id, fn); return id; },
    cancel: key => jobs.delete(key), failed: e => errors.push(e), ...options,
  });
  const lose = () => events.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
  return { events, jobs, errors, r, lose };
}
test('C25 recovery deadline reports failure once but still permits a late GPU restore', () => {
  const f = timedRecovery(); f.lose(); f.lose(); assert.equal(f.jobs.size, 1);
  const callback = [...f.jobs.values()][0]; callback(); callback();
  assert.equal(f.errors.length, 1); assert.match(f.errors[0].message, /timed out/i);
  assert.equal(f.r.canRender, false);
  f.events.dispatchEvent(new Event('webglcontextrestored')); assert.equal(f.r.canRender, true);
});
test('C25 successful restore cancels deadline and stale callback cannot fail a later loss', () => {
  const f = timedRecovery(); f.lose(); const stale = [...f.jobs.values()][0];
  f.events.dispatchEvent(new Event('webglcontextrestored')); assert.equal(f.jobs.size, 0);
  f.lose(); stale(); assert.equal(f.errors.length, 0); assert.equal(f.jobs.size, 1);
});
test('C25 dispose cancels deadline and ignores already queued timeout', () => {
  const f = timedRecovery(); f.lose(); const cb = [...f.jobs.values()][0]; f.r.dispose(); cb();
  assert.equal(f.jobs.size, 0); assert.equal(f.errors.length, 0);
});
test('C25 render fault pauses once, stays blocked on unsolicited GPU restore, never rewards', () => {
  let pauses = 0; const f = timedRecovery({ lost: () => pauses++ });
  f.r.fail(new Error('draw failed')); f.r.fail(new Error('repeat'));
  assert.equal(pauses, 1); assert.equal(f.errors.length, 1); assert.equal(f.r.canRender, false);
  f.events.dispatchEvent(new Event('webglcontextrestored')); assert.equal(f.r.canRender, false);
});
test('C25 animation exception routes to a blocking fault instead of repeating the broken frame', () => {
  const ctxSrc = readFileSync(new URL('../src/match/ContextAndShadows.js', import.meta.url), 'utf8');
  assert.match(main, /try \{ animateFrame\(now\); \} catch \(error\) \{ contextRecovery.fail\(error\); \}/);
  const loss = ctxSrc.slice(ctxSrc.indexOf('const contextRecovery ='), ctxSrc.indexOf('if (renderer.getContext()'));
  assert.match(loss, /setRunning\(false\);\s*clearInput\(\);\s*weapon\.setTrigger\(false\)/);
  assert.match(loss, /ambience\.setPaused\(true\)/);
  assert.doesNotMatch(loss, /endGame\(|settleMatch\(|enterGame\(\)/);
});

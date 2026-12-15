import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { SampleLoadQueue } from '../src/audio/SampleLoadQueue.js';
import { SoundEffects, CC0_SFX, LICENSED_SFX, LICENSED_SPRITES, TEMPLATE_SFX } from '../src/audio/SoundEffects.js';

const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
test('sample jobs share one FIFO concurrency budget until decode finishes', async () => {
  const q = new SampleLoadQueue(2), gates = Array.from({ length: 5 }, deferred), started = [];
  const jobs = gates.map((gate,i) => q.run(async () => { started.push(i); await gate.promise; return i; }));
  await tick(); assert.deepEqual(started, [0,1]);
  gates[0].resolve(); await tick(); assert.deepEqual(started,[0,1,2]);
  gates[1].resolve(); await tick(); assert.deepEqual(started,[0,1,2,3]);
  for (const g of gates) g.resolve();
  assert.deepEqual(await Promise.all(jobs), [0,1,2,3,4]);
});
test('throwing or rejected sample job releases its slot and does not poison later jobs', async () => {
  const q = new SampleLoadQueue(1), error = Error('bad codec');
  const a = assert.rejects(q.run(() => { throw error; }), error);
  const b = assert.rejects(q.run(() => Promise.reject(error)), error);
  const c = q.run(() => 42);
  await Promise.all([a,b]); assert.equal(await c,42);
});
test('invalid queue limits fail immediately rather than deadlocking loaders', () => {
  for (const n of [0,-1,1.5,NaN,Infinity,'4',null]) assert.throws(() => new SampleLoadQueue(n), RangeError);
});
test('all four real audio pack loaders share at most four fetch/decode jobs', async t => {
  let active=0, peak=0, calls=0, decoded=0;
  const s = new SoundEffects();
  t.mock.method(globalThis,'fetch',async url => {
    active++; calls++; peak=Math.max(peak,active);
    await tick();
    return {ok:true,arrayBuffer:async()=>url};
  });
  s.context={ decodeAudioData:async () => { await tick(); active--; decoded++; return {duration:.5}; } };
  await Promise.all([s.loadRecoveredSamples(),s.loadCC0Samples(),s.loadLicensedSamples(),s.loadTemplateSamples()]);
  const expected = 3+CC0_SFX.length+LICENSED_SFX.length+Object.keys(LICENSED_SPRITES).length+TEMPLATE_SFX.length;
  assert.equal(calls,expected); assert.equal(decoded,expected); assert.equal(s.samples.size,expected);
  assert.equal(active,0); assert.ok(peak<=4, `observed ${peak} simultaneous jobs`); assert.ok(peak>1);
  assert.ok(s.samples.has('sfx:ak47_fire')); assert.ok(s.samples.has('sfx:hz:shot_scar')); assert.ok(s.samples.has('sfx:hz:sprite_surfaces')); assert.ok(s.samples.has('sfx:tp:m4_reload'));
});
test('HTTP and codec failure retain fallbacks while the remaining real pack completes', async t => {
  const s = new SoundEffects(); let calls=0;
  t.mock.method(console,'warn',()=>{});
  t.mock.method(globalThis,'fetch',async () => { const i=calls++; return {ok:i!==0,status:404,arrayBuffer:async()=>i}; });
  s.context={decodeAudioData:async i => {if(i===1)throw Error('codec');return {duration:1};}};
  await s.loadCC0Samples();
  assert.equal(calls,CC0_SFX.length); assert.equal(s.samples.size,CC0_SFX.length-2);
  assert.equal(s.sfx(CC0_SFX[0]),false); assert.ok(s.samples.has(`sfx:${CC0_SFX.at(-1)}`));
});
test('disabled licensed packs enqueue no work', async t => {
  const s = new SoundEffects(); s.licensed=false;
  t.mock.method(globalThis,'fetch',()=>{throw Error('must not fetch')});
  await Promise.all([s.loadLicensedSamples(),s.loadTemplateSamples()]); assert.equal(s.samples.size,0);
});

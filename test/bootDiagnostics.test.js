import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BootDiagnostics, loadingStatusText } from '../src/core/BootDiagnostics.js';

test('boot diagnostics records ordered bounded checkpoints using relative time', () => {
  let now=100; const d=new BootDiagnostics({now:()=>now,maxEntries:3});
  d.mark('runtime'); now=120; d.mark('world'); now=150;d.mark('menu');now=160;d.mark('match-reset');
  const s=d.snapshot(['world']);
  assert.deepEqual(s.events.map(e=>e.stage),['world','menu','match-reset']);
  assert.equal(s.events[2].atMs,60);assert.equal(s.lastStage,'match-reset');
  assert.deepEqual(s.pending,['world']);assert.equal(s.ready,false);
});
test('diagnostics cannot complete or mutate the real readiness gate', () => {
  const pending=new Set(['world']);const d=new BootDiagnostics();d.mark('running');
  const a=d.snapshot(pending);a.pending.length=0;a.events[0].stage='tampered';
  assert.deepEqual([...pending],['world']);assert.equal(d.snapshot(pending).lastStage,'running');
  assert.equal(d.snapshot(pending).ready,false);
});
test('failure is bounded and optional fallback is distinguished from essential failure', () => {
  const d=new BootDiagnostics();d.failure('world',new Error('x'.repeat(1000)),{fallbackReady:true});d.failure('runtime','fatal');
  const s=d.snapshot(['runtime']);assert.equal(s.errors[0].fallbackReady,true);assert.equal(s.errors[1].fallbackReady,false);
  assert.ok(s.errors[0].message.length<=300);assert.equal(s.ready,false);
});
test('faulty diagnostic clocks and observers cannot break game startup', () => {
  const d=new BootDiagnostics({now:()=>{throw Error('clock')},onEvent:()=>{throw Error('observer')}});
  assert.doesNotThrow(()=>d.mark('boot'));assert.doesNotThrow(()=>d.failure('world',{toString(){throw Error('bad')}}));
  assert.equal(d.snapshot().events[0].atMs,0);
});
test('history limits are clamped and progress state is never persisted', () => {
  const d=new BootDiagnostics({maxEntries:0});for(let i=0;i<150;i++)d.mark('tick');
  assert.ok(d.snapshot().events.length>=1);assert.ok(d.snapshot().events.length<=128);
  const source=readFileSync(new URL('../src/core/BootDiagnostics.js',import.meta.url),'utf8');
  assert.doesNotMatch(source,/localStorage|sessionStorage|\bfetch\(|sendBeacon/);
});
test('slow loader text names pending gates and last checkpoint without claiming success', () => {
  const d=new BootDiagnostics();d.mark('match-reset');const s=d.snapshot(['world','menu']);
  const en=loadingStatusText(s,'en'),fa=loadingStatusText(s,'fa');
  assert.match(en,/world.*menu/);assert.match(en,/match-reset/);assert.match(fa,/جهان/);assert.doesNotMatch(en,/100%|ready to play/i);
});
test('prepared resource gates do not imply match startup has completed', () => {
  const d=new BootDiagnostics();d.mark('match-audio');
  assert.match(loadingStatusText(d.snapshot([]),'en'),/match startup/);
});
test('main watchdog uses diagnostics but never dismisses by elapsed time',()=>{
  const main=readFileSync(new URL('../src/main.js',import.meta.url),'utf8');
  const lifecycle=readFileSync(new URL('../src/match/Lifecycle.js',import.meta.url),'utf8');
  assert.match(main,/loadingStatusText\(bootDiagnostics.snapshot\(loadingReadiness.pending\)/);
  assert.match(main,/__rofBootDiagnostics/);assert.match(lifecycle,/bootDiagnostics.mark\('match-reset'\)/);
  assert.doesNotMatch(main,/setTimeout\(hideLoadingScreen/);
});

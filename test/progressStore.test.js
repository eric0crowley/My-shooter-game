import test from 'node:test';
import assert from 'node:assert/strict';
import { ProgressStore, PROGRESS_KEY, createMatchId } from '../src/progression/ProgressStore.js';
const KEY = 'rof-wallet-v1';
function raw() { const data = new Map(); return { data, writes: 0, fail: false, getItem(k) { return data.get(k) ?? null; }, setItem(k,v) { if (this.fail) throw new Error('quota'); this.writes++; data.set(k,String(v)); }, removeItem(k) { data.delete(k); } }; }
test('C20 migrate legacy keys without deleting originals; unmanaged settings stay compatible', () => {
  const s = raw(); s.setItem(KEY, '{"coins":600}'); const p = new ProgressStore(s);
  assert.equal(p.getItem(KEY), '{"coins":600}'); p.setItem('rof-profile-v1','{}');
  assert.equal(JSON.parse(s.getItem(PROGRESS_KEY)).schemaVersion, 2);
  assert.equal(s.getItem(KEY), '{"coins":600}');
  p.setItem('settings','old-api'); assert.equal(s.getItem('settings'), 'old-api');
});
test('C20 transaction commits all keys and receipt in one underlying write', () => {
  const s = raw(), p = new ProgressStore(s); const before = s.writes;
  const r = p.once('match-1', t => { t.setItem(KEY,'wallet'); t.setItem('rof-profile-v1','profile'); return { coins: 90 }; });
  assert.equal(r.ok, true); assert.equal(s.writes-before, 1);
  const reloaded = new ProgressStore(s); assert.equal(reloaded.getItem(KEY),'wallet'); assert.equal(reloaded.getItem('rof-profile-v1'),'profile');
  assert.equal(reloaded.once('match-1', () => { throw new Error('duplicate'); }).duplicate, true);
});
test('C20 failed commit changes no key or receipt and retry awards once', () => {
  const s = raw(), p = new ProgressStore(s); p.setItem(KEY,'before'); s.fail = true;
  const apply = t => { t.setItem(KEY,'after'); return 10; };
  assert.equal(p.once('retry', apply).ok, false); assert.equal(p.getItem(KEY),'before');
  s.fail = false; assert.equal(p.once('retry', apply).ok,true); assert.equal(p.once('retry', apply).duplicate,true);
});
test('C20 thrown calculation and non-JSON result abort before write', () => {
  const s = raw(), p = new ProgressStore(s);
  assert.equal(p.once('throw', t => { t.setItem(KEY,'bad'); throw new Error('math'); }).ok,false);
  assert.equal(s.writes,0); assert.equal(p.once('circular', () => { const o={};o.o=o;return o; }).ok,false); assert.equal(s.writes,0);
});
test('C20 null storage is an explicit failure, never saved successfully', () => {
  const p = new ProgressStore(null); assert.equal(p.once('offline', () => 1).ok,false);
});
test('C20 corrupt or newer schema is protected from overwrite', () => {
  for (const value of ['{oops', '{"schemaVersion":99}', '{"schemaVersion":1,"data":null}']) {
    const s = raw();s.setItem(PROGRESS_KEY,value); const p = new ProgressStore(s);
    assert.equal(p.once('x', () => 1).ok,false); assert.equal(s.getItem(PROGRESS_KEY),value);
    assert.throws(() => p.setItem(KEY,'bad'));
  }
});
test('C20 deletion tombstone does not resurrect old legacy wallet after reload', () => {
  const s = raw(); s.setItem(KEY,'legacy'); const p = new ProgressStore(s); p.removeItem(KEY);
  assert.equal(new ProgressStore(s).getItem(KEY),null);
});
test('C20 receipt survives unrelated wallet writes and separate match IDs both earn', () => {
  const s = raw(), p = new ProgressStore(s); p.once('a', () => 1);p.setItem(KEY,'new');
  assert.equal(p.once('a', () => 2).value,1); assert.equal(p.once('b', () => 2).value,2);
});
test('C20 invalid IDs and unmanaged transaction writes cannot commit', () => {
  const s = raw(), p = new ProgressStore(s);
  assert.equal(p.once('', () => 1).ok,false); assert.equal(p.once('__proto__', () => 1).ok,false);
  assert.equal(p.once('x', t => t.setItem('settings','bad')).ok,false);assert.equal(s.writes,0);
});
test('C20 match IDs use secure UUIDs and fail explicitly without secure randomness', () => {
  assert.equal(createMatchId({ randomUUID: () => 'unique' }), 'match:unique');
  assert.throws(() => createMatchId({}), /random/i);
});

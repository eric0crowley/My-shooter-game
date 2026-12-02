// v1.9.8 — the recovery code, tested like the save it carries.
//
// The whole point of this file is that a player's progress survives one paste, and that a
// damaged or hand-edited code is refused *before* anything is written.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  collectProgress, encodeProgress, decodeProgress, validateExport, summarise,
  applyProgress, importProgress, explainError, checksum, EXPORT_PREFIX,
  exportJson, exportFileName, decodeJsonPayload,
} from '../src/progression/ProgressExport.js';
import { PROGRESS_KEYS, ProgressStore } from '../src/progression/ProgressStore.js';

const WALLET = JSON.stringify({ coins: 940, crates: 3, keys: 1 });
const PROFILE = JSON.stringify({ name: 'رزمنده', stats: { xp: 5300, matches: 27, wins: 9 } });

function memoryStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

const seeded = () => memoryStorage({
  'rof-wallet-v1': WALLET,
  'rof-profile-v1': PROFILE,
  'rof-daily-v1': '{"last":"2026-11-30"}',
  'rof-winstreak': '4',
  'rage-of-fight-best-v1': '18',
  'rof-settings': '{"lang":"fa"}',        // NOT part of progress: must never travel
  'rof-dev': 'teleport',
});

test('an export carries only the progression keys, never settings or dev flags', () => {
  const storage = seeded();
  const state = collectProgress(storage, { now: () => 1_000 });
  assert.equal(state.v, 1);
  assert.equal(state.at, 1_000);
  assert.deepEqual(Object.keys(state.keys).sort(), [...PROGRESS_KEYS].sort());
  assert.equal(JSON.stringify(state).includes('teleport'), false, 'a dev flag never leaves the device');
  assert.equal(JSON.stringify(state).includes('"lang"'), false, 'settings stay on the device');
  assert.equal(validateExport(state), null);
});

test('code round-trips exactly, and keeps Persian text intact', () => {
  const code = encodeProgress(collectProgress(seeded()));
  assert.ok(code.startsWith(EXPORT_PREFIX));
  const decoded = decodeProgress(code);
  assert.equal(decoded.ok, true);
  assert.equal(decoded.state.keys['rof-profile-v1'], PROFILE);
  assert.equal(JSON.parse(decoded.state.keys['rof-profile-v1']).name, 'رزمنده');
});

test('a code with one changed character is refused, not half-imported', () => {
  const code = encodeProgress(collectProgress(seeded()));
  const body = code.slice(EXPORT_PREFIX.length);
  const flipped = EXPORT_PREFIX + (body[3] === 'A' ? 'B' : 'A') + body.slice(4);
  const result = decodeProgress(flipped);
  assert.equal(result.ok, false);
  assert.ok(['checksum', 'bad-body', 'bad-json'].includes(result.error), result.error);

  // …and a truncated code fails too (the classic copy/paste mistake).
  assert.equal(decodeProgress(code.slice(0, code.length - 12)).ok, false);
  assert.equal(decodeProgress(code.slice(0, 20)).ok, false);
});

test('garbage input never throws, it returns a reason', () => {
  for (const input of [null, undefined, 42, {}, '', '   ', 'ROFP1-', 'ROFP1-abc.', 'ROFP1-...', 'XYZ-' + 'a'.repeat(40)]) {
    const result = decodeProgress(input);
    assert.equal(result.ok, false, String(input));
    assert.equal(typeof result.error, 'string');
    assert.ok(explainError(result.error).length > 0);
  }
  assert.equal(decodeProgress('ROFP1-' + 'A'.repeat(50_000)).error, 'too-long');
});

test('a payload claiming a newer version is refused', () => {
  const state = collectProgress(seeded());
  state.v = 2;
  assert.match(validateExport(state), /unsupported version/);
  assert.throws(() => encodeProgress(state), /unsupported/);
});

test('import writes every key at once, and the summary matches the payload', () => {
  const code = encodeProgress(collectProgress(seeded()));
  const target = memoryStorage({ 'rof-wallet-v1': '{"coins":5}' });
  const result = importProgress(target, code, { now: () => 2_000 });
  assert.equal(result.ok, true, String(result.error));
  const store = new ProgressStore(target);
  assert.equal(store.getItem('rof-wallet-v1'), WALLET);
  assert.equal(store.getItem('rage-of-fight-best-v1'), '18');
  assert.equal(target.map.get('rof-wallet-v1'), '{"coins":5}', 'the legacy key is left as it was');
  assert.deepEqual(result.summary, { coins: 940, crates: 3, xp: 5300, matches: 27, wins: 9, at: result.summary.at });
  // one revision bump, not five: the save is a single commit
  assert.equal(store.read().revision, 1);
});

test('a failed commit leaves the old save untouched', () => {
  const target = memoryStorage({ 'rof-wallet-v1': '{"coins":5}' });
  const original = target.map.get('rof-wallet-v1');
  const broken = {
    getItem: target.getItem, removeItem: target.removeItem,
    setItem: () => { throw new Error('disk full'); },
  };
  const state = collectProgress(seeded());
  const result = applyProgress(broken, state);
  assert.equal(result.ok, false);
  assert.equal(target.map.get('rof-wallet-v1'), original, 'nothing was written');
});

test('a restore replaces the managed keys, including ones missing from the payload', () => {
  // Explicit: this is a full restore, not a merge. A key absent from the payload is cleared.
  // The confirmation text promises exactly that.
  const state = collectProgress(seeded());
  state.keys['rage-of-fight-best-v1'] = null;
  const target = memoryStorage({ 'rof-wallet-v1': '{"coins":1}' });
  assert.equal(applyProgress(target, state).ok, true);
  const store = new ProgressStore(target);
  assert.equal(store.getItem('rage-of-fight-best-v1'), null);
  assert.equal(store.getItem('rof-wallet-v1'), WALLET);
});

test('the checksum is stable and short', () => {
  assert.equal(checksum('abc'), checksum('abc'));
  assert.notEqual(checksum('abc'), checksum('abd'));
  assert.match(checksum(JSON.stringify({ a: 1 })), /^[0-9a-z]{1,7}$/);
});

test('summarise survives a half-corrupt save', () => {
  const state = { v: 1, at: 0, keys: { 'rof-wallet-v1': '{not json', 'rof-profile-v1': null } };
  assert.deepEqual(summarise(state), { coins: 0, crates: 0, xp: 0, matches: 0, wins: 0, at: 0 });
});

test('the JSON file is the same payload and imports the same way', () => {
  const state = collectProgress(seeded());
  const file = exportJson(state, { pretty: true });
  assert.ok(file.includes('\n'), 'pretty for a human');
  assert.equal(JSON.parse(file).keys['rof-wallet-v1'], WALLET);

  const target = memoryStorage();
  const result = importProgress(target, file);          // one box accepts code or file text
  assert.equal(result.ok, true, String(result.error));
  assert.equal(new ProgressStore(target).getItem('rof-wallet-v1'), WALLET);

  assert.equal(decodeJsonPayload('{oops').error, 'bad-json');
  assert.match(decodeJsonPayload('{"v":9,"at":1,"keys":{}}').error, /unsupported version/);
});

test('an export file name is stable, sortable and free of odd characters', () => {
  const name = exportFileName(new Date(2026, 11, 1, 9, 7).getTime());
  assert.equal(name, 'rage-of-fight-20261201-0907.json');
  assert.match(name, /^[A-Za-z0-9.-]+$/);
});

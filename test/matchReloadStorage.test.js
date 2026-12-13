import test from 'node:test';
import assert from 'node:assert/strict';
import { matchReloadUrl, consumeOneShotStart } from '../src/core/MatchReload.js';
import { resolveMapId } from '../src/maps/index.js';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

function storage() {
  const values = new Map([['rof-session-map', 'yard']]);
  return { values, getItem: k => values.get(k) ?? null, setItem: (k,v) => values.set(k,v), removeItem: k => values.delete(k) };
}
const blocked = { setItem() { throw Error('blocked'); }, getItem() { throw Error('blocked'); }, removeItem() { throw Error('blocked'); } };

test('handoff preserves voted map and mode for working, missing and blocked session storage', () => {
  for (const store of [storage(), null, blocked]) {
    const u = new URL(matchReloadUrl('https://game.test/?map=yard&autostart=training&debug=1#hud', 'bazaar', 'snd', store));
    assert.equal(u.searchParams.get('map'), 'bazaar'); assert.equal(u.searchParams.get('debug'), '1');
    assert.equal(u.searchParams.has('autostart'), false); assert.equal(u.hash, '#hud');
    assert.equal(resolveMapId(u.search, null, store), 'bazaar');
    if (store && store !== blocked) { assert.equal(store.getItem('rof-autostart'), 'snd'); assert.equal(store.getItem('rof-session-map'), null); assert.equal(u.searchParams.has('rof-start-once'), false); }
    else assert.equal(u.searchParams.get('rof-start-once'), 'snd');
  }
});

test('one-shot start is validated and consumed without dropping other flags', () => {
  let replaced = '';
  assert.equal(consumeOneShotStart('https://game.test/?map=bazaar&rof-start-once=snd&debug=1#x', u => replaced = u, x => x === 'snd'), 'snd');
  let u = new URL(replaced); assert.equal(u.searchParams.get('map'), 'bazaar'); assert.equal(u.searchParams.get('debug'), '1'); assert.equal(u.hash, '#x'); assert.equal(u.searchParams.has('rof-start-once'), false);
  assert.equal(consumeOneShotStart('https://game.test/?rof-start-once=invalid', u => replaced = u, x => x === 'snd'), null);
  assert.equal(new URL(replaced).searchParams.has('rof-start-once'), false);
  assert.equal(consumeOneShotStart('https://game.test/?map=range', () => assert.fail('no rewrite'), () => true), null);
});

test('actual post-match vote chooses its winner even when persistent storage is blocked', () => {
  const inputSrc = readFileSync(new URL('../src/match/InputAndMobileBinder.js', import.meta.url), 'utf8');
  const start = inputSrc.indexOf('  function playVoteWinner() {'); const end = inputSrc.indexOf("  document.getElementById('restart-btn')", start);
  assert.ok(start >= 0 && end > start);
  let target = null, started = null, stopped = false;
  const ctx = { retryMatchReward: false, resolveVote: () => ({ winner: 0 }), vote: { options: [{ map:'bazaar', mode:'snd' }] },
    stopVote: () => { stopped = true; }, currentMapId: 'range', saveMapId: () => false, mapStorage: null,
    matchReloadUrl, sessionStore: blocked, location: { href:'https://game.test/?map=range', replace: u => target = u },
    getMatchLifecycle: () => ({ startGame: mode => { started = mode; } }), activeMode:'training' };
  const body = inputSrc.slice(start, end).replace(/\bstate\.retryMatchReward\b/g, 'retryMatchReward').trim();
  const actual = vm.runInNewContext(`(${body})`, ctx);
  assert.equal(actual(), true); assert.equal(stopped, true); assert.equal(started, null);
  const u = new URL(target); assert.equal(u.searchParams.get('map'), 'bazaar'); assert.equal(u.searchParams.get('rof-start-once'), 'snd');
});

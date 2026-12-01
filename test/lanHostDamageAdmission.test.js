import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// Execute the real host handler, with a fake transport and peer registry.
const source = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const a = source.indexOf('async function handleHostMessage(');
const b = source.indexOf('// Host and guests must load the same map', a);
assert.ok(a >= 0 && b > a);
function harness({ joined = false, started = true } = {}) {
  const damage = [];
  const peer = { id: 'p', joined, name: 'guest' };
  const ctx = { lanPeers: new Map([['p', peer]]), lanMatchStarted: started,
    remoteDamage: false, enemyMgr: { enemies: [{ netId: 3, alive: true, takeDamage(n) { damage.push(n); } }] } };
  const handle = vm.runInNewContext(`(${source.slice(a, b).trim()})`, ctx);
  return { ctx, handle, damage };
}

test('host rejects damage from unknown, unjoined, or removed peers', async () => {
  const h = harness();
  await h.handle('unknown', { type: 'damage', enemyId: 3, amount: 20 });
  await h.handle('p', { type: 'damage', enemyId: 3, amount: 20 });
  h.ctx.lanPeers.delete('p');
  await h.handle('p', { type: 'damage', enemyId: 3, amount: 20 });
  assert.deepEqual(h.damage, []);
});

test('joined peer damage is accepted only during a match and with valid bounds', async () => {
  const h = harness({ joined: true });
  for (const amount of [NaN, Infinity, 0, -1, 76, 'bad']) await h.handle('p', { type: 'damage', enemyId: 3, amount });
  await h.handle('p', { type: 'damage', enemyId: 99, amount: 20 });
  assert.deepEqual(h.damage, []);
  await h.handle('p', { type: 'damage', enemyId: 3, amount: 20 });
  assert.deepEqual(h.damage, [20]);
  assert.equal(h.ctx.remoteDamage, false, 'temporary attribution must be restored');
  h.ctx.lanMatchStarted = false;
  await h.handle('p', { type: 'damage', enemyId: 3, amount: 20 });
  assert.deepEqual(h.damage, [20]);
});

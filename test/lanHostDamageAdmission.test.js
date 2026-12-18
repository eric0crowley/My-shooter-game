import test from 'node:test';
import assert from 'node:assert/strict';
import { processHostLanMessage } from '../src/lan/Glue.js';

function harness({ joined = false, started = true } = {}) {
  const damage = [];
  const peer = { id: 'p', joined, name: 'guest' };
  const ctx = {
    lanPeers: new Map([['p', peer]]),
    lanMatchStarted: started,
    remoteDamage: false,
    remotePlayerStates: new Map([['p',{alive:true,health:100}]]),
    enemyMgr: { enemies: [{ netId: 3, alive: true, takeDamage(n) { damage.push(n); } }] },
  };
  return {
    ctx,
    handle: (peerId, msg) => processHostLanMessage(peerId, msg, ctx),
    damage,
  };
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

test('host requires a living snapshot and numeric fields before admitting damage',async()=>{
  const h=harness({joined:true});
  const hit={type:'damage',enemyId:3,amount:20};
  await h.handle('p',{...hit,amount:'20'});
  await h.handle('p',{...hit,enemyId:'3'});
  for(const state of [null,{alive:false,health:10},{alive:true,health:0}]){
    h.ctx.remotePlayerStates.set('p',state);
    await h.handle('p',hit);
  }
  assert.deepEqual(h.damage,[]);
});

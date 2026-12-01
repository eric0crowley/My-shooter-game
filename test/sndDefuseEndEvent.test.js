import test from 'node:test';
import assert from 'node:assert/strict';
import { SearchDestroyState } from '../src/modes/SearchDestroy.js';
const sites = { A:{x:0,z:0,r:5,name:'A'} };
const alive = { att: 2, def: 2 };
function planted() {
  const s = new SearchDestroyState(sites, { prepTime:.1, plantTime:.1, defuseTime:.1, roundEnd:1 });
  s.giveBomb('player'); s.update(.2, alive); s.plantTick('player',.2,{x:0,y:0,z:0});
  return s;
}
for (const actor of ['player', 2]) test(`defuse by ${actor} emits exactly one round-end event on next update`, () => {
  const s = planted(); assert.equal(s.defuseTick(actor,.2,{x:0,y:0,z:0}).done,true);
  assert.equal(s.phase,'end'); assert.equal(s.reason,'defuse'); assert.equal(s.history.length,1);
  assert.deepEqual(s.update(.01,alive),['end']);
  assert.deepEqual(s.update(.01,alive),[]); assert.equal(s.history.length,1);
  assert.deepEqual(s.update(2,alive),['round']);
});
test('elimination and fuse end still emit one end event, not two', () => {
  for (const type of ['elim','bomb']) {
    const s=planted();
    const events=type==='elim' ? s.update(.01,{att:2,def:0}) : s.update(99,alive);
    assert.equal(events.filter(e=>e==='end').length,1);
    assert.equal(s.update(.01,alive).includes('end'),false);
  }
});

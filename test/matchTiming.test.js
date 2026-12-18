import test from 'node:test';
import assert from 'node:assert/strict';
import {SearchDestroyState,SND} from '../src/modes/SearchDestroy.js';
import {FFA,FfaState} from '../src/modes/FreeForAll.js';
import {BR,BR_SQUAD,BrMatchState} from '../src/modes/battleRoyale/BrMatch.js';

for(const hz of [20,24,30,60,120]) {
  const dt=1/hz;
  function advance(seconds,step) {
    let last;
    for(let i=0;i<seconds*hz;i++) last=step(dt);
    return last;
  }
  test(`S&D holds and fuse reach their advertised times at ${hz} Hz`,()=>{
    const site={name:'A',x:0,z:0,r:3};
    const game=new SearchDestroyState({A:site});
    const tick=dt=>game.update(dt,{att:1,def:1});
    for(const defuse of [true,false]) {
      game.reset();
      game.giveBomb('a');
      assert.deepEqual(advance(SND.prepTime,tick),['live']);
      assert.ok(advance(SND.plantTime,dt=>game.plantTick('a',dt,site)).done);
      assert.deepEqual(advance(SND.fuse-10,tick),['tick10']);
      if(defuse){
        assert.ok(advance(SND.defuseTime,dt=>{tick(dt);return game.defuseTick('d',dt,site);}).done);
        assert.equal(game.reason,'defuse');
      }else{
        assert.deepEqual(advance(10,tick),['end']);
        assert.equal(game.reason,'bomb');
      }
      advance(SND.roundEnd,tick);
      assert.equal(game.round,2);
    }
  });
  test(`FFA final whistle at ${hz} Hz`,()=>{
    const s=new FfaState(['player','bot']);
    const tick=dt=>s.update(dt);
    assert.equal(advance(FFA.prep,tick)[0]?.type,'live');
    s.addKill('bot','player');
    assert.equal(advance(FFA.timeLimit,tick)[0]?.winner,'bot');
    assert.deepEqual(tick(dt),[]);
  });
  test(`BR revive and bleedout complete on time at ${hz} Hz`,()=>{
    const s=new BrMatchState();
    s.reset([{id:'player',team:'a'},{id:'friend',team:'a'},{id:'enemy',team:'b'}],{squad:true});
    const tick=dt=>s.update(dt);
    assert.equal(advance(BR.prep,tick)[0]?.type,'live');
    s.down('friend');
    assert.equal(advance(BR_SQUAD.reviveTime,dt=>s.reviveTick('friend','player',dt)).state,'revived');
    s.down('friend');
    assert.equal(advance(BR_SQUAD.bleedout,tick)[0]?.type,'bleedout');
  });
}

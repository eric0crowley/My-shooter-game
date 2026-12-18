import test from 'node:test';
import assert from 'node:assert/strict';
import {TeamMatchState,TEAM,DOM,HP} from '../src/modes/TeamModes.js';
for (const hz of [20,24,30,60,120]) {
  for (const mode of ['dom','hp']) test(`${mode} objective scoring and finish at ${hz} Hz`,()=>{
    const s=new TeamMatchState(mode,[{name:'A',x:0,z:0}]);
    s.setHillSpots([{x:0,z:0},{x:10,z:10}]);
    for(let i=0;i<hz*TEAM.prepTime;i++)s.update(1/hz);
    assert.equal(s.phase,'live');
    const seconds=mode==='dom'?DOM.captureTime+(DOM.scoreLimit-1)*DOM.tickEvery:HP.scoreLimit;
    let endings=0;
    for(let i=1;i<=seconds*hz;i++) {
      const events=s.update(1/hz,{[s.flags[0].name]:{ally:1}});
      if(i===60*hz){
        assert.equal(s.score.ally,mode==='dom'?28:60);
        if(mode==='hp')assert.equal(s.hillIndex,1);
      }
      endings+=events.filter(e=>e.type==='over').length;
    }
    assert.equal(s.over,'ally');
    assert.equal(endings,1);
    assert.deepEqual(s.update(.05),[]);
  });
}

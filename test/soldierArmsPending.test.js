import test from 'node:test';import assert from 'node:assert/strict';import * as arms from '../src/player/SkinViewArms.js';
test('first-person arms do not extract the procedural stand-in or previous puppet while an own rig loads',()=>{
 assert.equal(typeof arms.waitForOwnRigArms,'function');
 const skin={id:'soldier',placeholder:false,item:{id:'soldier',rig:'own',clips:{core:'clips.glb'}}};
 assert.equal(arms.waitForOwnRigArms(skin,null),true);
 assert.equal(arms.waitForOwnRigArms(skin,{item:{id:'previous'}}),true);
 assert.equal(arms.waitForOwnRigArms(skin,{item:{id:'soldier'}}),false);
 assert.equal(arms.waitForOwnRigArms({...skin,placeholder:true},null),false);
 assert.equal(arms.waitForOwnRigArms({item:{rig:'ual'}},null),false);
});

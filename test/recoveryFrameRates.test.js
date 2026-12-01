import test from 'node:test';
import assert from 'node:assert/strict';
import { regenStep } from '../src/player/Vitals.js';
import { createStamina, updateStamina } from '../src/player/Stamina.js';

const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8, `${a} != ${b}`);
test('health regeneration integrates only time after the delay and through the ramp',()=>{
 const cfg={delay:1,ramp:1,rate:10};
 close(regenStep(20,100,1.5,1,cfg),21.25);
 let health=20;for(let i=1;i<=15;i++) health=regenStep(health,100,i*.1,.1,cfg);
 close(health,21.25);
 close(regenStep(20,100,2.5,2,cfg),30);
});
test('health regeneration handles instantaneous ramp, dead players and invalid time',()=>{
 const cfg={delay:1,ramp:0,rate:10};
 close(regenStep(20,100,1.5,1,cfg),25);
 assert.equal(regenStep(0,100,10,1,cfg),0);
 assert.equal(regenStep(20,100,2,0,cfg),20);
 assert.equal(regenStep(20,100,2,NaN,cfg),20);
});
test('stamina regeneration uses only the fraction after the delay',()=>{
 const cfg={drainPerSecond:1,regenPerSecond:.5,regenDelay:.7,unlockAt:.35};
 const run=(steps)=>{const s=createStamina();s.value=0;s.locked=true;s.regenWait=.7;for(const dt of steps)updateStamina(s,dt,{},cfg);return s;};
 close(run([1]).value,.15);close(run([.5,.5]).value,.15);close(run(Array(10).fill(.1)).value,.15);
});

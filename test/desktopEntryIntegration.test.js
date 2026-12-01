import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera } from 'three';
import { PointerLockControls } from 'three/examples/jsm/controls/PointerLockControls.js';
import { PointerLockRequest } from '../src/core/PointerLockRequest.js';
import { readFileSync } from 'node:fs';

test('real Three controls start acquisition only on actual document change, not request resolution',async()=>{
  const doc=new EventTarget();let resolve;
  const p=new Promise(r=>{resolve=r});
  const element={ownerDocument:doc,requestPointerLock:()=>p};
  const controls=new PointerLockControls(new PerspectiveCamera(),element),gate=new PointerLockRequest(element);
  let locks=0;controls.addEventListener('lock',()=>locks++);
  try {
    assert.equal(gate.request(),'requested');assert.equal(locks,0);
    resolve();await p;await Promise.resolve();assert.equal(locks,0);assert.equal(controls.isLocked,false);
    doc.pointerLockElement=element;doc.dispatchEvent(new Event('pointerlockchange'));
    assert.equal(controls.isLocked,true);assert.equal(locks,1);assert.equal(gate.request(),'locked');
  } finally {gate.dispose();controls.dispose();}
});

const main=readFileSync(new URL('../src/main.js',import.meta.url),'utf8');
const helper=main.slice(main.indexOf('function requestGamePointerLock()'),main.indexOf('\nfunction enterGame()'));
function fixture({canRender=true,rewardBlocked=false,result='requested',gesture=true}={}) {
  return new Function(`
    let requests=0,entered=0,observed=null;
    const contextRecovery={canRender:${canRender}},retryMatchReward=${rewardBlocked?'()=>{}':'null'};
    const startScreen={style:{display:'flex'}},overScreen={style:{display:'flex'}},pauseScreen={style:{display:'none'}};
    const navigator={userActivation:{isActive:${gesture}}},bootDiagnostics={mark(){}};
    const pointerLockRequest={request(options){requests++;observed={...options,pause:pauseScreen.style.display,start:startScreen.style.display,over:overScreen.style.display};return ${JSON.stringify(result)};}};
    const enterGame=()=>entered++;
    ${helper}
    return {request:requestGamePointerLock,state:()=>({requests,entered,observed})};
  `)();
}
test('actual shared desktop helper exposes pause before request and never treats requested as playing',()=>{
  const f=fixture();f.request();assert.deepEqual(f.state(),{requests:1,entered:0,observed:{userGesture:true,pause:'flex',start:'none',over:'none'}});
});
test('actual desktop helper cannot request or enter while GPU recovery blocks play',()=>{
  const f=fixture({canRender:false,result:'locked'});f.request();assert.equal(f.state().requests,0);assert.equal(f.state().entered,0);
});
test('actual desktop helper cannot request or enter with uncommitted reward retry',()=>{
  const f=fixture({rewardBlocked:true,result:'locked'});f.request();assert.equal(f.state().requests,0);assert.equal(f.state().entered,0);
});
test('actual desktop helper forwards fresh-gesture status and supports already-held lock',()=>{
  const f=fixture({gesture:false,result:'awaiting-gesture'});f.request();assert.equal(f.state().observed.userGesture,false);assert.equal(f.state().entered,0);
  const held=fixture({result:'locked'});held.request();assert.equal(held.state().entered,1);
});

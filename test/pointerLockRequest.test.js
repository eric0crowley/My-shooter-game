import test from 'node:test';
import assert from 'node:assert/strict';
import { PointerLockRequest } from '../src/core/PointerLockRequest.js';
const deferred = () => { let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}; };
function fixture(request = () => undefined) {
  const doc=new EventTarget(), failures=[];let calls=0;
  const element={ownerDocument:doc,requestPointerLock(){calls++;return request();}};
  const gate=new PointerLockRequest(element,{onFailure:e=>failures.push(e)});
  return {doc,element,gate,failures,get calls(){return calls}};
}
test('desktop reload without fresh gesture does not request pointer lock',()=>{
  const f=fixture();assert.equal(f.gate.request({userGesture:false}),'awaiting-gesture');assert.equal(f.calls,0);
});
test('promise rejection is consumed and permits explicit retry',async()=>{
  const p=deferred(),f=fixture(()=>p.promise);assert.equal(f.gate.request(),'requested');assert.equal(f.gate.request(),'pending');
  const e=Error('gesture expired');p.reject(e);await p.promise.catch(()=>{});await Promise.resolve();
  assert.equal(f.failures.length,1);assert.equal(f.failures[0],e);assert.equal(f.gate.request(),'requested');
});
test('synchronous denial is reported once without escaping or simulating play',()=>{
  const e=Error('sandbox denied'),f=fixture(()=>{throw e});
  assert.equal(f.gate.request(),'failed');assert.deepEqual(f.failures,[e]);assert.equal(f.calls,1);
});
test('missing API is a recoverable unsupported result, not an uncaught TypeError',()=>{
  const f=fixture();delete f.element.requestPointerLock;
  assert.equal(f.gate.request(),'unsupported');assert.equal(f.failures.length,1);
});
test('legacy void API releases pending on actual change/error events',()=>{
  const f=fixture();f.gate.request();assert.equal(f.gate.request(),'pending');
  f.doc.dispatchEvent(new Event('pointerlockerror'));assert.equal(f.failures.length,1);assert.equal(f.gate.request(),'requested');
  f.doc.pointerLockElement=f.element;f.doc.dispatchEvent(new Event('pointerlockchange'));assert.equal(f.gate.request(),'locked');
});
test('event and Promise denial of the same request report one failure',async()=>{
  const p=deferred(),f=fixture(()=>p.promise);f.gate.request();
  f.doc.dispatchEvent(new Event('pointerlockerror'));p.reject(Error('same denial'));await p.promise.catch(()=>{});await Promise.resolve();
  assert.equal(f.failures.length,1);
});
test('stale rejected Promise cannot cancel a newer retry',async()=>{
  const a=deferred(),b=deferred();let n=0;const f=fixture(()=>(n++===0?a:b).promise);
  f.gate.request();f.doc.dispatchEvent(new Event('pointerlockerror'));f.gate.request();
  a.reject(Error('late'));await a.promise.catch(()=>{});await Promise.resolve();
  assert.equal(f.gate.request(),'pending');assert.equal(f.failures.length,1);
  b.resolve();await b.promise;await Promise.resolve();assert.equal(f.gate.request(),'requested');
});
test('fulfilled Promise alone never sets pointer-lock state or enters simulation',async()=>{
  const f=fixture(()=>Promise.resolve());f.gate.request();await Promise.resolve();await Promise.resolve();
  assert.equal(f.doc.pointerLockElement,undefined);assert.equal(f.failures.length,0);
});
test('dispose suppresses delayed failure and removes document listeners',async()=>{
  const p=deferred(),f=fixture(()=>p.promise);f.gate.request();f.gate.dispose();
  p.reject(Error('late'));await p.promise.catch(()=>{});f.doc.dispatchEvent(new Event('pointerlockerror'));
  assert.equal(f.failures.length,0);assert.equal(f.gate.request(),'disposed');
});
test('failure observer throwing cannot turn optional denial into uncaught rejection',async()=>{
  const f=fixture(()=>Promise.reject(Error('denied')));f.gate.onFailure=()=>{throw Error('UI failed')};
  f.gate.request();await Promise.resolve();await Promise.resolve();assert.equal(f.gate.request(),'requested');
});

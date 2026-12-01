import test from 'node:test';
import assert from 'node:assert/strict';
import { HudLayouts, HudEditor } from '../src/ui/HudLayout.js';
function setup(fail=false) {
  let writes=0, removed=false; const jobs=new Map();
  const storage={getItem:()=>null,setItem:()=>{writes++;if(fail)throw new Error('full');}};
  const layouts=new HudLayouts(storage);
  const win={removeEventListener(){},cancelAnimationFrame:id=>jobs.delete(id),requestAnimationFrame:fn=>{jobs.set(1,fn);return 1;}};
  const doc={defaultView:win,getElementById:()=>null,body:{classList:{remove(){}}}};
  const e=new HudEditor({layouts,doc}); e.handles=[];e.bar={remove(){removed=true;}};e.ui={msg:{textContent:''}};e.flash=t=>{e.message=t;};
  return {e,layouts,jobs,get writes(){return writes;},get removed(){return removed;}};
}
test('HUD Cancel restores all slots, selected slot and snap with no storage writes',()=>{
 const f=setup(),before=structuredClone(f.layouts.slots);
 f.layouts.slots[0]={'touch-fire':{x:20,y:0,s:1,o:1}};
 f.layouts.active=1;f.layouts.snap=false;f.e.draft={'touch-jump':{x:10,y:0,s:1,o:1}};
 f.e.close(false);
 assert.deepEqual(f.layouts.slots,before);assert.equal(f.layouts.active,0);assert.equal(f.layouts.snap,true);
 assert.equal(f.writes,0);assert.equal(f.removed,true);
});
test('HUD Save commits draft once and exits only after storage success',()=>{
 const f=setup();f.e.draft={'touch-fire':{x:10,y:0,s:1,o:1}};
 assert.equal(f.e.close(true),true);assert.equal(f.writes,1);assert.equal(f.removed,true);
 assert.equal(f.layouts.current['touch-fire'].x,10);
});
test('HUD failed save keeps editor and draft for retry, never reports success',()=>{
 const f=setup(true);f.e.draft={'touch-fire':{x:10,y:0,s:1,o:1}};
 assert.equal(f.e.close(true),false);assert.equal(f.removed,false);assert.ok(f.e.bar);assert.match(f.e.message,/ذخیره نشد/);
 f.e.close(false);assert.deepEqual(f.layouts.current,{});
});
test('HUD cannot report persistence success when storage is unavailable',()=>{
 assert.equal(new HudLayouts(null).save(),false);
});
test('HUD close cancels pending measurement; even a queued stale callback is harmless',()=>{
 const f=setup();f.e.scheduleSafety();f.e.scheduleSafety();assert.equal(f.jobs.size,1);
 const callback=[...f.jobs.values()][0];f.e.close(false);assert.equal(f.jobs.size,0);assert.doesNotThrow(callback);
});
test('HUD closing during drag unregisters move/up/cancel/capture listeners',()=>{
 const f=setup(),events=new Map();let captured=false;
 const el={setPointerCapture(){captured=true;},hasPointerCapture(){return captured;},releasePointerCapture(){captured=false;},addEventListener:(type,fn)=>events.set(type,fn),removeEventListener:type=>events.delete(type)};
 f.e.select=()=>{};
 f.e.startDrag({preventDefault(){},stopImmediatePropagation(){},currentTarget:el,pointerId:1,clientX:10,clientY:10},'touch-fire');
 assert.equal(events.size,4);f.e.close(false);assert.equal(events.size,0);assert.equal(captured,false);
});

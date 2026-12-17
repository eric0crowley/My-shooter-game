import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { auditHudBoxes, HUD_SAFETY_TARGETS } from '../src/ui/HudSafety.js';
const viewport = { width: 640, height: 360, insets: { left: 32, right: 32, top: 8, bottom: 20 } };
const box = (id,x,y,w=46,h=46,interactive=true) => ({id,x,y,w,h,interactive});
test('C17 44px target and exact safe-area boundary are allowed', () => {
  assert.deepEqual(auditHudBoxes([box('ok',32,8,44,44)],viewport),[]);
});
test('C17 small targets use transformed screen dimensions, not CSS base width', () => {
  const r=auditHudBoxes([box('reload',100,100,41.4,41.4)],viewport);
  assert.deepEqual(r.map(x=>x.type),['small-target']);
});
test('C17 each edge is checked against safe area, not just physical viewport', () => {
  for(const b of [box('l',31,20),box('t',40,7),box('r',563,20),box('b',40,295)]) {
    assert.ok(auditHudBoxes([b],viewport).some(x=>x.type==='unsafe'),b.id);
  }
});
test('C17 overlapping action targets and controls over readouts are reported', () => {
  const r=auditHudBoxes([box('a',100,100),box('b',120,120),box('ammo',130,130,60,30,false)],viewport);
  assert.equal(r.filter(x=>x.type==='overlap').length,3);
});
test('C17 neighboring edges and info-only overlaps are not action collisions', () => {
  assert.deepEqual(auditHudBoxes([box('a',100,100),box('b',146,100),box('info',300,100,100,50,false),box('text',310,110,20,20,false)],viewport),[]);
});
test('C17 tolerance ignores only subpixel noise, never a one-pixel collision', () => {
  assert.equal(auditHudBoxes([box('a',100,100),box('b',145.75,100)],viewport).length,0);
  assert.equal(auditHudBoxes([box('a',100,100),box('b',145,100)],viewport).filter(x=>x.type==='overlap').length,1);
});
test('C17 invalid and hidden rectangles cannot generate false overlap warnings', () => {
  assert.deepEqual(auditHudBoxes([box('zero',0,0,0,46),box('bad',NaN,0),{...box('hidden',0,0),hidden:true}],viewport),[]);
});
test('C17 editor obstruction is separate from a saved-layout collision', () => {
  const r=auditHudBoxes([box('fire',100,100)],{...viewport,editor:box('editor',90,90,100,100,false)});
  assert.deepEqual(r.map(x=>x.type),['editor-covered']);
});
test('C17 no mutation of caller geometry or order', () => {
  const b=Object.freeze(box('a',31,20)),v=Object.freeze(viewport);auditHudBoxes(Object.freeze([b]),v);
  assert.equal(b.x,31);
});
import { collectHudBoxes, readSafeArea, hudIssueText } from '../src/ui/HudSafety.js';
test('C17 DOM collection filters hidden attributes and invisible ancestors',()=>{
 const root={parentElement:null,hidden:false,cs:{display:'block',visibility:'visible',opacity:'1'}};
 const el={parentElement:root,hidden:false,cs:root.cs,getBoundingClientRect:()=>({x:10,y:20,width:40,height:50})};
 const doc={getElementById:id=>id==='touch-fire'?el:null,defaultView:{getComputedStyle:e=>e.cs}};
 assert.equal(collectHudBoxes(doc).length,1);root.cs={...root.cs,display:'none'};assert.deepEqual(collectHudBoxes(doc),[]);
 root.cs={...root.cs,display:'block'};el.hidden=true;assert.deepEqual(collectHudBoxes(doc),[]);
});
test('C17 safe-area probe reads each physical edge independently',()=>{
 const probe={ownerDocument:{defaultView:{getComputedStyle:()=>({paddingTop:'8px',paddingRight:'0px',paddingBottom:'20px',paddingLeft:'44px'})}}};
 assert.deepEqual(readSafeArea(probe),{top:8,right:0,bottom:20,left:44});
});
test('C17 warnings use human-readable labels, including editor obstruction',()=>{
 assert.match(hudIssueText({type:'overlap',ids:['touch-fire','touch-aim']}),/شلیک.*نشانه/);
 assert.match(hudIssueText({type:'editor-covered',ids:['touch-fire']}),/نوار/);
});
test('C17 pause inside its score bar is intentional containment, not a collision',()=>{
 const b=[box('top-bar',100,50,200,52,false),{...box('pause-btn',110,54,44,44),parent:'top-bar'}];
 assert.deepEqual(auditHudBoxes(b,viewport),[]);
 b.push(box('other',110,54));assert.equal(auditHudBoxes(b,viewport).filter(x=>x.type==='overlap').length,2);
});
test('C17 critical mode readout overlapping score bar is a collision, even without buttons',()=>{
 const b=[{...box('snd-panel',200,50,100,30,false),critical:true},box('top-bar',180,30,180,40,false)];
 assert.equal(auditHudBoxes(b,viewport).filter(i=>i.type==='overlap').length,1);
});

test('AAA-Turn3 HUD safety targets include perf-stats/net-stats and CSS separates top-left controls from overlays', () => {
  const ids = HUD_SAFETY_TARGETS.map((t) => t.id);
  assert.ok(ids.includes('perf-stats'));
  assert.ok(ids.includes('net-stats'));

  const modalsCss = readFileSync(new URL('../src/ui/styles/modals.css', import.meta.url), 'utf8');
  const hudCss = readFileSync(new URL('../src/ui/styles/hud.css', import.meta.url), 'utf8');
  assert.match(modalsCss, /#perf-stats\s*\{[^}]*bottom:\s*max\(14px/);
  assert.match(modalsCss, /#perf-stats\s*\{[^}]*left:\s*calc\(50%\s*-\s*48px\)/);
  assert.match(modalsCss, /#perf-stats\s*\{[^}]*font:\s*10px\b/);
  assert.match(modalsCss, /#net-stats\s*\{[^}]*bottom:\s*calc\(max\(14px/);
  assert.match(hudCss, /#kill-feed\s*\{[^}]*top:\s*calc\(max\(18px,\s*env\(safe-area-inset-top\)\)\s*\+\s*100px\)/);
});

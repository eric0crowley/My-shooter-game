// Validate browser-produced geometry reports; this tool does NOT run a browser.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const report=JSON.parse(readFileSync(process.argv[2],'utf8'));
if(report.cases){
  assert.equal(report.cases.length,45,'expected 3 viewports × 3 inset sets × 5 HUD variants');
  const keys=new Set();
  for(const c of report.cases){
    keys.add(JSON.stringify([c.w,c.h,c.safe,c.mode]));
    for(const id of ['touch-fire','touch-aim','pause-btn','view-toggle','emote-btn','bottom-right','top-bar'])assert.ok(c.boxes.some(b=>b.id===id),`missing ${id}`);
    assert.deepEqual(c.issues,[],`${c.w}x${c.h} ${c.mode} unsafe layout`);
  }
  assert.equal(keys.size,45,'duplicate cases');
  console.log('PASS: 45 unique DOM HUD cases; zero small-target/unsafe/interactive-overlap findings.');
}else{
  assert.equal(report.results.length,7);
  for(const t of report.results)assert.equal(t.pass,true,t.name);
  console.log('PASS: all 7 browser DOM editor scenarios.');
}

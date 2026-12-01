// Check a real-browser DOM report; does not drive or emulate a browser.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const r=JSON.parse(readFileSync(process.argv[2],'utf8'));
assert.ok(['overlay','menu'].includes(r.suite));
assert.equal(r.cases.length,r.suite==='overlay'?45:54);
const seen=new Set();
for(const c of r.cases){
 const key=JSON.stringify([c.w,c.h,c.safe,c.lang,c.state]);assert.ok(!seen.has(key),'duplicate case');seen.add(key);
 assert.ok(c.boxes.length>=7,'empty/incomplete fixture');
 if(r.suite==='overlay'){
  for(const id of c.state.startsWith('snd')?['snd-action','snd-panel','snd-bomb-chip']:c.state==='streak-emote'?['streak-btn','emote-btn']:['perk-choice-0','perk-choice-1','perk-choice-2'])assert.ok(c.boxes.some(b=>b.id===id),`missing ${id}`);
 }else if(c.state==='settings')assert.ok(c.reachability.length>=20,'settings scroll sweep missing');
 assert.deepEqual(c.issues,[],`${c.w}x${c.h} ${c.lang} ${c.state} ${JSON.stringify(c.safe)}`);
}
console.log(`PASS: ${r.cases.length} unique ${r.suite} DOM cases; zero recorded geometry/target/reachability findings.`);

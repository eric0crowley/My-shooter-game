import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
function verify(path,expected,bytes) {
  const data=readFileSync(path);
  if(bytes!=null)assert.equal(data.length,bytes,path);
  assert.equal(createHash('sha256').update(data).digest('hex'),expected,path);
}
for(const dir of ['licensed/template-sfx','licensed/hazmob-sfx','third-party/kenney-city-industrial']) {
  test(`${dir}: all shipped media match source manifest`,()=>{
    const root=`public/${dir}/`;
    const names=[];
    for(const line of readFileSync(root+'SHA256SUMS','utf8').trim().split(/\r?\n/)) {
      const [,hash,name]=line.match(/^([a-f0-9]{64}) {2}((?:Textures\/)?[\w.-]+)$/);
      verify(root+name,hash);
      if(/\.(ogg|glb)$/.test(name)) names.push(name);
    }
    assert.deepEqual(names.sort(),readdirSync(root).filter(n=>/\.(ogg|glb)$/.test(n)).sort());
  });
}
test('Poly Haven texture payloads agree with byte counts and digests',()=>{
  const root='public/textures/';
  const {sets}=JSON.parse(readFileSync(root+'manifest.json','utf8'));
  for(const [name,set] of Object.entries(sets)) {
    for(const [file,meta] of Object.entries(set.files))verify(`${root}${name}/${file}.ktx2`,meta.sha256,meta.bytes);
  }
});
test('Rodin attribution records identify the actual nine model files',()=>{
  const root='public/assets/characters/';
  const records=readFileSync(root+'NOTICE.md','utf8').matchAll(/`(\w+\/model\.glb)`[^]*?Output GLB SHA-256: `([a-f0-9]{64})`/g);
  const names=new Set();
  for(const [,path,hash] of records){verify(root+path,hash);names.add(path);}
  assert.equal(names.size,9);
});

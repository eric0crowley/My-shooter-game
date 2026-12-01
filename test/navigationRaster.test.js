import test from 'node:test';
import assert from 'node:assert/strict';
import {NavigationGrid} from '../src/ai/Navigation.js';

function reference(colliders,bounds,cellSize,clearance){
 const width=Math.ceil(bounds*2/cellSize),r=new Uint8Array(width*width);
 for(let z=0;z<width;z++)for(let x=0;x<width;x++){
  const px=-bounds+(x+.5)*cellSize,pz=-bounds+(z+.5)*cellSize;
  r[z*width+x]=colliders.some(b=>px>=b.minX-clearance&&px<=b.maxX+clearance&&pz>=b.minZ-clearance&&pz<=b.maxZ+clearance)?1:0;
 }
 return r;
}
test('single-level raster agrees with exhaustive reference across boundaries and varied boxes',()=>{
 let seed=321;const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
 for(const [bounds,size,clearance] of [[30,2,.65],[8,1,0],[12.3,1.7,.37]]){
  const boxes=[{minX:-Infinity,maxX:-bounds+size/2,minZ:-Infinity,maxZ:Infinity},
   {minX:1,maxX:-1,minZ:-1,maxZ:1},{minX:NaN,maxX:5,minZ:0,maxZ:2}];
  for(let i=0;i<100;i++) {const x=(rand()-.5)*bounds*2.5,z=(rand()-.5)*bounds*2.5;boxes.push({minX:x,maxX:x+rand()*8,minZ:z,maxZ:z+rand()*8});}
  const actual=new NavigationGrid(boxes,bounds,size,clearance);
  assert.deepEqual(actual.blocked,reference(boxes,bounds,size,clearance));
 }
});
test('sparse single-level initialization avoids scanning each collider for each grid cell',()=>{
 let reads=0;const boxes=[];
 for(let i=0;i<256;i++){
  const x=-90+(i%16)*11,z=-90+Math.floor(i/16)*11;
  boxes.push({get minX(){reads++;return x},maxX:x+1,minZ:z,maxZ:z+1});
 }
 const g=new NavigationGrid(boxes,100,2,.65);
 assert.ok(g.blocked.some(Boolean));
 assert.ok(reads < 10000,`collider minX read ${reads} times; expected localized raster work`);
});

test('registered single-level maps match exhaustive blocking',async()=>{
 const THREE=await import('three'); const {MAPS,buildMap}=await import('../src/maps/index.js');
 const oldDoc=globalThis.document, oldLoad=THREE.TextureLoader.prototype.load;
 const ctx=new Proxy({}, {get:(t,k)=>k in t?t[k]:()=>{},set:(t,k,v)=>(t[k]=v,true)});
 globalThis.document={createElement:()=>({width:0,height:0,getContext:()=>ctx})};THREE.TextureLoader.prototype.load=()=>new THREE.Texture();
 let checked=0;
 try{
  for(const m of MAPS){const world=buildMap(m.id,new THREE.Scene());await world.ready;
   if(world.colliders.some(b=>b.floor&&!b.over)) continue;
   const g=new NavigationGrid(world.colliders,world.bounds);
   assert.deepEqual(g.blocked,reference(world.colliders,world.bounds,2,.65),m.id);checked++;
  }
  assert.ok(checked>=5,`only ${checked} maps covered`);
 }finally{globalThis.document=oldDoc;THREE.TextureLoader.prototype.load=oldLoad;}
});

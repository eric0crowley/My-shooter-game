import test from 'node:test';
import assert from 'node:assert/strict';
import {NavigationGrid} from '../src/ai/Navigation.js';
import {distanceField} from '../src/modes/TeamModes.js';

test('objective-distance fields cannot cross a diagonal ledge that bot paths cannot traverse',()=>{
 const nav=new NavigationGrid([{floor:true,minX:100,maxX:101,minZ:100,maxZ:101,minY:0,maxY:1}],1,1,0);
 nav.height.set([1,0,0,2]);
 const start=nav.position(0,0),goal=nav.position(1,1);
 assert.deepEqual(nav.findPath(start,goal),[]);
 assert.equal(distanceField(nav,start)[3],Infinity);
});
test('objective-distance fields retain valid diagonal paths on climbable terrain',()=>{
 const nav=new NavigationGrid([{floor:true,minX:100,maxX:101,minZ:100,maxZ:101,minY:0,maxY:1}],1,1,0);
 nav.height.set([1,1.1,1.2,2]);
 assert.equal(nav.findPath(nav.position(0,0),nav.position(1,1)).length,1);
 assert.ok(Math.abs(distanceField(nav,nav.position(0,0))[3]-1.4)<1e-6);
});

test('distance reachability agrees with bot paths across varied obstacle and height grids',()=>{
 let seed=27091; const rnd=()=>{ seed=(Math.imul(seed,1664525)+1013904223)>>>0; return seed/4294967296; };
 for(let trial=0;trial<12;trial++){
  const nav=new NavigationGrid([{floor:true,minX:100,maxX:101,minZ:100,maxZ:101,minY:0,maxY:1}],3,1,0);
  for(let i=0;i<nav.blocked.length;i++){nav.height[i]=Math.floor(rnd()*4);nav.blocked[i]=rnd()<.18?1:0;}
  nav.blocked[0]=0;const start=nav.position(0,0),d=distanceField(nav,start);
  for(let z=0;z<nav.width;z++) for(let x=0;x<nav.width;x++){
   const id=z*nav.width+x;if(!nav.isOpen(x,z))continue;
   const reachable=id===0 || nav.findPath(start,nav.position(x,z)).length>0;
   assert.equal(Number.isFinite(d[id]),reachable,`trial ${trial} cell ${x},${z}`);
  }
 }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { GRENADE, stepGrenade, GrenadeSystem } from '../src/combat/Explosives.js';

const thinWall={minX:-1,maxX:1,minY:0,maxY:3,minZ:-.02,maxZ:.02};
const thinDeck={minX:-2,maxX:2,minY:2.0,maxY:2.04,minZ:-2,maxZ:2};
test('a fast grenade at the 50ms simulation step cannot pass through a thin wall',()=>{
 const g={pos:{x:0,y:1,z:.45},vel:{x:0,y:0,z:-15},resting:false};
 const result=stepGrenade(g,.05,[thinWall],20);
 assert.ok(result.bounced,'a bounce is reported');
 assert.ok(g.pos.z>=thinWall.maxZ+GRENADE.size-1e-8,`grenade crossed the wall: z=${g.pos.z}`);
 assert.ok(g.vel.z>0,'velocity points away');
});
test('a fast grenade lands on a thin elevated deck, not beneath it',()=>{
 const g={pos:{x:0,y:2.65,z:0},vel:{x:0,y:-15,z:0},resting:false};
 assert.ok(stepGrenade(g,.05,[thinDeck],20).bounced);
 assert.ok(g.pos.y>=thinDeck.maxY+GRENADE.size-1e-8,`grenade tunneled through deck: y=${g.pos.y}`);
 assert.ok(g.vel.y>0);
});
test('a fast grenade hits the underside of a thin elevated deck',()=>{
 const g={pos:{x:0,y:1.4,z:0},vel:{x:0,y:15,z:0},resting:false};
 assert.ok(stepGrenade(g,.05,[thinDeck],20).bounced);
 assert.ok(g.pos.y<=thinDeck.minY-GRENADE.size+1e-8,`grenade tunneled through ceiling: y=${g.pos.y}`);
 assert.ok(g.vel.y<0);
});
test('live grenade system signals bounce once and keeps position on the near side',()=>{
 const s=new GrenadeSystem(new THREE.Scene(),[thinWall],20,()=>{}); const camera=new THREE.PerspectiveCamera();
 camera.position.set(0,1.7,.95);camera.updateMatrixWorld(true); assert.ok(s.throwFrom(camera,{x:0,z:0}));
 const g=s.live[0];Object.assign(g.pos,{x:0,y:1,z:.45});Object.assign(g.vel,{x:0,y:0,z:-15});
 let calls=0;s.onBounce=()=>calls++; s.update(.05);
 assert.equal(calls,1);assert.ok(g.pos.z>=thinWall.maxZ+GRENADE.size-1e-8);s.reset();
});

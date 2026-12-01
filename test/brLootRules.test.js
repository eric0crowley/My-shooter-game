import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyBrInventory,validateBrLoot} from '../src/modes/battleRoyale/LootRules.js';

test('BR inventory is completely empty on creation and each call is independent',()=>{
 const a=emptyBrInventory(),b=emptyBrInventory();
 assert.deepEqual(a,{weapon:null,ammo:{},armor:null});a.ammo.rifle=3;
 assert.deepEqual(b,{weapon:null,ammo:{},armor:null});
});
test('only three explicit categories and three tiers validate',()=>{
 for (const type of ['weapon','ammo','armor']) for(const tier of [1,2,3]) {
  const item={type,tier,id:'item-1',quantity:1};assert.equal(validateBrLoot(item),true,JSON.stringify(item));
 }
 for(const type of ['health','medkit','grenade','weaponry','',null])
  assert.equal(validateBrLoot({type,tier:1,id:'item',quantity:1}),false);
});
test('reject malformed values and attempts to extend categories or levels',()=>{
 for(const item of [null,{},[],{type:'weapon',tier:0,id:'a',quantity:1},{type:'armor',tier:4,id:'a',quantity:1},{type:'ammo',tier:1.5,id:'a',quantity:1},
  {type:'ammo',tier:1,id:'a',quantity:0},{type:'ammo',tier:1,id:'a',quantity:-1},{type:'ammo',tier:1,id:'a',quantity:Infinity},
  {type:'ammo',tier:1,id:'a',quantity:1.5},{type:'weapon',tier:1,id:' ',quantity:1}, {type:'weapon',tier:'1',id:'a',quantity:1}])
  assert.equal(validateBrLoot(item),false,JSON.stringify(item));
});

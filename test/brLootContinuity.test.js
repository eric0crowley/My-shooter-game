import test from 'node:test';
import assert from 'node:assert/strict';
import {BrDirector} from '../src/ai/BrBots.js';
import {BrRuntime} from '../src/modes/battleRoyale/BrRuntime.js';
import {applyBrLoot,brLootById,createBrInventory} from '../src/modes/battleRoyale/BrLoot.js';

const loot = id => ({active:true,item:brLootById(id),x:0,y:0,z:0});
test('switching families cannot erase the best rifle; duplicates supply reserve only',()=>{
  const inv=createBrInventory();
  const take=id=>applyBrLoot(inv,brLootById(id));
  take('rifle-carbine');
  take('pistol-makarov');
  for(const id of ['rifle-ak47','rifle-m4a1','rifle-carbine']) {
    const result=take(id);
    assert.equal(result.equipped,false);
    assert.equal(result.ammoAdded,30);
    assert.equal(inv.weapon.model,'makarov');
  }
  assert.equal(inv.ammo.rifle,120);
});

test('bot leaves obsolete weapons for other survivors and chooses a useful upgrade',()=>{
  const director=Object.create(BrDirector.prototype);
  const bot={group:{position:{x:0,y:0,z:0}},brInventory:createBrInventory(),brBaseDamage:20};
  director.onLootPicked=e=>{e.active=false;};
  director.loot=[loot('rifle-ak47')];
  director.pickupNearbyLoot(bot);
  assert.equal(bot.damage,22);
  const weaker=loot('pistol-makarov'),upgrade=loot('rifle-carbine');
  upgrade.x=1;
  director.loot=[weaker,upgrade];
  assert.equal(director.nearestLoot(bot),upgrade);
  director.pickupNearbyLoot(bot);
  assert.equal(bot.damage,25);
  assert.equal(weaker.active,true);
  assert.equal(director.nearestLoot(bot),null);
});

test('same-slot upgrade stops old magazine actions but keeps other reloads and shot cooldown',()=>{
  const rt=new BrRuntime();
  rt.inventory=createBrInventory();
  rt.inventory.ammo.rifle=30;
  const rifle={id:'rifle',ammo:4,mag:30,cooldown:.08,reloading:true,reloadRemaining:.54,reloadBeat:{shells:26}};
  const sidearm={id:'pistol',ammo:2,reloading:true,reloadRemaining:.6};
  let switched;
  const gun={weapons:[rifle,sidearm],index:0,inspectT:1,autoCadenceWeapon:rifle,
    setLoadout(){},setUnarmed(){},buildViewModel(){},onSwitch(id){switched=id;}};
  rt.equipPickedWeapon(gun,brLootById('rifle-carbine'));
  assert.equal(rifle.reloading,false);
  assert.equal(rifle.reloadRemaining,0);
  assert.ok(!rifle.reloadBeat);
  assert.equal(rifle.cooldown,.08);
  assert.equal(rifle.ammo+rt.inventory.ammo.rifle,34);
  assert.equal(sidearm.reloadRemaining,.6);
  assert.equal(gun.inspectT,0);
  assert.equal(gun.autoCadenceWeapon,null);
  assert.equal(switched,'rifle');
});

test('BR visual ownership follows pickup, knockdown, revive and elimination',()=>{
  const director=Object.create(BrDirector.prototype);
  const bot={alive:true,group:{position:{x:0,y:0,z:0}},brInventory:createBrInventory(),
    brHasWeapon:false,setGunVisible(show){this.visible=show;}};
  director.syncDownedVisual(bot);
  assert.equal(bot.visible,false);
  director.loot=[loot('shotgun-pump')];
  director.pickupNearbyLoot(bot);
  assert.equal(bot.visible,true);
  bot.brDowned=true;
  director.syncDownedVisual(bot);
  assert.equal(bot.visible,false);
  bot.brDowned=false;
  director.syncDownedVisual(bot);
  assert.equal(bot.visible,true);
  bot.alive=false;
  director.syncDownedVisual(bot);
  assert.equal(bot.visible,false);
});

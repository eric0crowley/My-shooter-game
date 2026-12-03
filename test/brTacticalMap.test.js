import test from 'node:test';
import assert from 'node:assert/strict';
import {
  worldToMapPx,
  mapPxToWorld,
  formatBrBackpack,
  buildTacticalMapState,
  drawTacticalMap,
} from '../src/ui/BrTacticalMap.js';
import { Radar } from '../src/ui/Radar.js';
import { BrRuntime } from '../src/modes/battleRoyale/BrRuntime.js';
import { createBrInventory, applyBrLoot, BR_LOOT_TABLE } from '../src/modes/battleRoyale/BrLoot.js';
import { ISLAND_HALF, ISLAND_POIS, islandColliders, islandZoneAt } from '../src/maps/IslandLayout.js';

function mock2dCtx() {
  const ops = [];
  const ctx = new Proxy({}, {
    get: (t, k) => {
      if (k in t) return t[k];
      return (...args) => { ops.push([k, ...args]); };
    },
    set: (t, k, v) => { t[k] = v; return true; },
  });
  return { ctx, ops };
}

test('worldToMapPx and mapPxToWorld invert accurately and clamp to bounds', () => {
  for (const bounds of [120, 140]) {
    for (const [wx, wz] of [[0, 0], [-bounds, -bounds], [bounds, bounds], [42.5, -71.3]]) {
      const p = worldToMapPx(wx, wz, bounds, 440, 18);
      const back = mapPxToWorld(p.x, p.y, bounds, 440, 18);
      assert.ok(Math.abs(back.x - wx) <= 0.2, `x roundtrip ${wx} -> ${back.x}`);
      assert.ok(Math.abs(back.z - wz) <= 0.2, `z roundtrip ${wz} -> ${back.z}`);
    }
    const clamped = mapPxToWorld(-999, 999, bounds, 440, 18);
    assert.deepEqual(clamped, { x: -bounds, z: bounds });
  }
});

test('formatBrBackpack reports armor tier, equipped slots, active slot, and ammo reserves', () => {
  const inv = createBrInventory();
  const weapon = {
    unarmed: true,
    allowedSlots: new Set(),
    current: { id: 'pistol' },
    weapons: [
      { id: 'rifle', name: 'AK-47', ammo: 0, mag: 30 },
      { id: 'shotgun', name: 'شات‌گان پمپی', ammo: 0, mag: 6 },
      { id: 'sniper', name: 'تک‌تیرانداز R700', ammo: 0, mag: 5 },
      { id: 'pistol', name: 'ماکاروف', ammo: 0, mag: 9 },
    ],
  };

  let bag = formatBrBackpack(inv, weapon);
  assert.equal(bag.armor.tier, 0);
  assert.equal(bag.armor.label, 'بدون زره');
  assert.ok(bag.slots.every(s => !s.equipped && !s.active && s.name === 'خالی'));

  const armor3 = BR_LOOT_TABLE.find(i => i.type === 'armor' && i.tier === 3);
  const ar = BR_LOOT_TABLE.find(i => i.slot === 'rifle' && i.tier === 3);
  applyBrLoot(inv, armor3);
  applyBrLoot(inv, ar);
  weapon.allowedSlots.add('rifle');
  weapon.unarmed = false;
  weapon.current = weapon.weapons[0];
  weapon.weapons[0].ammo = 24;

  bag = formatBrBackpack(inv, weapon);
  assert.equal(bag.armor.tier, 3);
  assert.equal(bag.armor.value, 100);
  assert.equal(bag.armor.max, 100);
  assert.equal(bag.armor.absorbPct, 60);
  const pri = bag.slots.find(s => s.id === 'rifle');
  assert.equal(pri.equipped, true);
  assert.equal(pri.active, true);
  assert.equal(pri.ammo, 24);
  assert.ok(pri.reserve >= 0);
});

test('buildTacticalMapState filters nearby loot (<28m) and drawTacticalMap + Radar render waypoints', () => {
  const world = {
    id: 'island',
    bounds: ISLAND_HALF,
    colliders: islandColliders(),
    brPois: ISLAND_POIS,
    zoneAt: islandZoneAt,
  };
  const loot = [
    { active: true, x: 10, z: 10, item: { type: 'weapon', tier: 2, color: 0xffc85c } },
    { active: true, x: 95, z: 95, item: { type: 'armor', tier: 3, color: 0x38d8ff } },
  ];
  const waypoint = { x: 0, z: -90 };
  const storm = {
    phase: 1,
    shrinking: true,
    timer: 18,
    center: { x: 0, z: 0 },
    radius: 110,
    nextCenter: { x: 10, z: -10 },
    nextRadius: 65,
  };

  const state = buildTacticalMapState({
    world,
    position: { x: 0, z: 0 },
    yaw: 0.4,
    storm,
    loot,
    waypoint,
    aliveCount: 5,
    totalCount: 8,
  });
  assert.equal(state.nearbyLoot.length, 1, 'only loot within 28 m appears on big map');
  assert.equal(state.pois.length, ISLAND_POIS.length);
  assert.equal(state.zoneName, 'قله و دکل مخابرات');

  const { ctx, ops } = mock2dCtx();
  drawTacticalMap(ctx, 440, state);
  assert.ok(ops.some(([fn, txt]) => fn === 'fillText' && txt === 'S'), 'renders POI tier badges');
  assert.ok(ops.some(([fn, txt]) => fn === 'fillText' && txt === 'پایگاه رادار و آشیانه'), 'renders POI names');

  const radarCanvas = { clientWidth: 132, width: 132, height: 132, getContext: () => ctx };
  const radar = new Radar(radarCanvas, world.colliders, world.bounds, 26);
  assert.doesNotThrow(() => radar.draw({ position: { x: 0, z: 0 }, yaw: 0, storm, waypoint }));
});

test('BrRuntime bigMap toggle, waypoint exposure, syncNonBr, and clear lifecycle', () => {
  const rt = new BrRuntime();
  assert.equal(rt.isMapOpen(), false);
  rt.bigMap.waypoint = { x: 12, z: -34 };
  assert.deepEqual(rt.radarExtra().waypoint, { x: 12, z: -34 });
  rt.syncNonBr({ world: { bounds: 140 }, mode: 'tdm' });
  assert.equal(rt.radarExtra().waypoint, null, 'syncNonBr clears stale waypoint');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  worldToMapPx,
  mapPxToWorld,
  clientPointToMapWorld,
  formatStormHeader,
  formatBrBackpack,
  buildTacticalMapState,
  drawTacticalMap,
  BrTacticalMap,
} from '../src/ui/BrTacticalMap.js';
import { Radar } from '../src/ui/Radar.js';
import { BrRuntime } from '../src/modes/battleRoyale/BrRuntime.js';
import { StormRing } from '../src/modes/battleRoyale/StormRing.js';
import { createBrInventory, applyBrLoot, brLootById, BR_LOOT_TABLE } from '../src/modes/battleRoyale/BrLoot.js';
import { Weapon } from '../src/player/Weapon.js';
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

function makeFakeElement(tag = 'div', ctx = null) {
  const listeners = new Map();
  const el = {
    tagName: tag.toUpperCase(),
    id: '',
    className: '',
    hidden: false,
    textContent: '',
    width: 440,
    height: 440,
    clientLeft: 0,
    clientTop: 0,
    clientWidth: 440,
    clientHeight: 440,
    children: [],
    _innerHTML: '',
    dataset: {},
    classList: { contains: () => false, add() {}, remove() {} },
    appendChild(child) { this.children.push(child); return child; },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent(ev) {
      for (const fn of listeners.get(ev.type) || []) fn(ev);
    },
    getContext() { return ctx; },
    getBoundingClientRect() { return this._rect || { left: 0, top: 0, width: 440, height: 440 }; },
    querySelector(sel) {
      if (sel === '.br-map-canvas') return this._canvas;
      if (sel === '.br-bag-panel') return this._side;
      if (sel === '[data-map-zone]') return this._zone;
      if (sel === '[data-map-phase]') return this._phase;
      if (sel === '.br-map-close') return this._close;
      return null;
    },
    querySelectorAll() { return []; },
  };
  Object.defineProperty(el, 'innerHTML', {
    get() { return this._innerHTML; },
    set(val) {
      this._innerHTML = val;
      if (val.includes('br-map-canvas')) {
        this._canvas = makeFakeElement('canvas', ctx);
        this._side = makeFakeElement('aside', ctx);
        this._zone = makeFakeElement('strong', ctx);
        this._phase = makeFakeElement('small', ctx);
        this._close = makeFakeElement('button', ctx);
      }
    },
  });
  return el;
}

test('worldToMapPx, mapPxToWorld, and clientPointToMapWorld invert cleanly across responsive CSS widths, borders, and DPR', () => {
  for (const bounds of [120, 140]) {
    for (const [wx, wz] of [[0, 0], [-bounds, -bounds], [bounds, bounds], [-70, 70], [42.5, -71.3]]) {
      const p = worldToMapPx(wx, wz, bounds, 440, 18);
      const back = mapPxToWorld(p.x, p.y, bounds, 440, 18);
      assert.ok(Math.abs(back.x - wx) <= 0.2, `x roundtrip ${wx} -> ${back.x}`);
      assert.ok(Math.abs(back.z - wz) <= 0.2, `z roundtrip ${wz} -> ${back.z}`);
    }
    const clamped = mapPxToWorld(-999, 999, bounds, 440, 18);
    assert.deepEqual(clamped, { x: -bounds, z: bounds });
  }

  // Responsive 220px CSS box (plus 1px border -> clientWidth=218) should still roundtrip (-70, 70)
  const logical = worldToMapPx(-70, 70, 140, 440, 18);
  const clientX = 30 + 1 + (logical.x / 440) * 218;
  const clientY = 50 + 1 + (logical.y / 440) * 218;
  const pt = clientPointToMapWorld(
    clientX,
    clientY,
    { left: 30, top: 50, width: 220, height: 220 },
    { clientLeft: 1, clientTop: 1, clientWidth: 218, clientHeight: 218 },
    140,
    440,
    18,
  );
  assert.ok(Math.abs(pt.x - (-70)) <= 0.2, `responsive bordered x: ${pt.x}`);
  assert.ok(Math.abs(pt.z - 70) <= 0.2, `responsive bordered z: ${pt.z}`);
});

test('formatStormHeader and BrTacticalMap.renderNow use real StormRing snapshot fields across wait/shrink/closed', () => {
  const storm = new StormRing();
  storm.reset(140, () => 0.5);
  assert.equal(formatStormHeader(storm.snapshot()), 'حلقه 1 · زمان امن (14s) · کلیک برای پین');

  storm.update(15); // 1s into phase 1 shrink (14s wait + 1s shrink -> 17s left)
  const shrinkSnap = storm.snapshot();
  assert.equal(shrinkSnap.phase, 1);
  assert.equal(shrinkSnap.state, 'shrink');
  assert.equal(formatStormHeader(shrinkSnap), 'حلقه 1 · در حال کوچک شدن (17s) · کلیک برای پین');

  storm.update(200);
  const closedSnap = storm.snapshot();
  assert.equal(closedSnap.state, 'closed');
  assert.equal(formatStormHeader(closedSnap), 'حلقه 4 · منطقه بسته شد · کلیک برای پین');

  const { ctx } = mock2dCtx();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const body = makeFakeElement('body', ctx);
  globalThis.window = { devicePixelRatio: 2 };
  globalThis.document = {
    body,
    pointerLockElement: null,
    createElement: (tag) => makeFakeElement(tag, ctx),
    getElementById: () => null,
    addEventListener() {},
  };
  try {
    const map = new BrTacticalMap();
    map.setContext({
      world: { id: 'island', bounds: 140, colliders: [], brPois: [], zoneAt: islandZoneAt },
      camera: { position: { x: 0, z: 0 }, rotation: { y: 0 } },
      storm,
      loot: [],
      inventory: createBrInventory(),
      weapon: null,
      aliveCount: 8,
      totalCount: 8,
      mode: 'br',
    });
    storm.reset(140, () => 0.5);
    storm.update(15);
    map.show();
    assert.equal(map.headerPhase.textContent, 'حلقه 1 · در حال کوچک شدن (17s) · کلیک برای پین');
    assert.equal(map.canvas.width, 880, 'renders crisp 440 * dpr(2) backing canvas');

    // Simulate pointerdown on responsive 220px CSS canvas (with 1px border)
    map.canvas.clientLeft = 1;
    map.canvas.clientTop = 1;
    map.canvas.clientWidth = 218;
    map.canvas.clientHeight = 218;
    map.canvas._rect = { left: 10, top: 20, width: 220, height: 220 };
    const p = worldToMapPx(-70, 70, 140, 440, 18);
    map.canvas.dispatchEvent({
      type: 'pointerdown',
      clientX: 10 + 1 + (p.x / 440) * 218,
      clientY: 20 + 1 + (p.y / 440) * 218,
      preventDefault() {},
      stopPropagation() {},
    });
    assert.ok(Math.abs(map.waypoint.x - (-70)) <= 0.2, `pointerdown x ${map.waypoint.x}`);
    assert.ok(Math.abs(map.waypoint.z - 70) <= 0.2, `pointerdown z ${map.waypoint.z}`);
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});

test('formatBrBackpack shows real weapon model displayName after BrRuntime.equipPickedWeapon', () => {
  const inv = createBrInventory();
  const cam = new THREE.PerspectiveCamera();
  const weapon = new Weapon(cam, new THREE.Scene(), () => [], []);
  const rt = new BrRuntime();
  rt.inventory = inv;
  rt.allowedSlots.add('rifle');
  weapon.allowedSlots = rt.allowedSlots;
  weapon.ammoSupply = inv.ammo;
  weapon.setUnarmed(true);

  const carbine = brLootById('rifle-carbine');
  applyBrLoot(inv, carbine);
  rt.equipPickedWeapon(weapon, carbine);

  const armor3 = BR_LOOT_TABLE.find(i => i.type === 'armor' && i.tier === 3);
  applyBrLoot(inv, armor3);

  const bag = formatBrBackpack(inv, weapon);
  assert.equal(bag.armor.tier, 3);
  assert.equal(bag.armor.value, 100);
  assert.equal(bag.armor.max, 100);
  assert.equal(bag.armor.absorbPct, 60);

  const rifle = bag.slots.find(s => s.id === 'rifle');
  assert.equal(rifle.equipped, true);
  assert.equal(rifle.active, true);
  assert.equal(rifle.name, weapon.name, 'backpack slot name matches Weapon.name model displayName');
  assert.equal(rifle.name, 'کارابین OS-4');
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
  const storm = new StormRing();
  storm.reset(ISLAND_HALF, () => 0.5);
  storm.update(15);

  const state = buildTacticalMapState({
    world,
    position: { x: 0, z: 0 },
    yaw: 0.4,
    storm: storm.snapshot(),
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
  assert.doesNotThrow(() => radar.draw({ position: { x: 0, z: 0 }, yaw: 0, storm: storm.snapshot(), waypoint }));
});

test('BrRuntime bigMap toggle, waypoint exposure, syncNonBr, and clear lifecycle', () => {
  const rt = new BrRuntime();
  assert.equal(rt.isMapOpen(), false);
  rt.bigMap.waypoint = { x: 12, z: -34 };
  assert.deepEqual(rt.radarExtra().waypoint, { x: 12, z: -34 });
  rt.syncNonBr({ world: { bounds: 140 }, mode: 'tdm' });
  assert.equal(rt.radarExtra().waypoint, null, 'syncNonBr clears stale waypoint');
});

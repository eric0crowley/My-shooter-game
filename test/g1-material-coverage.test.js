// Independent G1 proposal: tag only the fixed map walls/cover that had no
// material tag, without changing the ballistics of already-tagged surfaces.
// Geometry hashes are from pristine r95, so this file also proves that adding
// tags did not move, resize, add or remove any collider.

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  MATERIALS, DEFAULT_MATERIAL, TAG_PENETRATION_MATERIAL,
  materialOf, penetrationFor, resolvePenetration,
} from '../src/combat/Penetration.js';
import { IMPACT_FX, materialForBox } from '../src/combat/Materials.js';
import { rangeColliders } from '../src/maps/RangeLayout.js';
import { harborColliders } from '../src/maps/HarborLayout.js';
import { shahrakColliders } from '../src/maps/ShahrakLayout.js';
import { bazaarColliders } from '../src/maps/BazaarLayout.js';
import { persepolisColliders } from '../src/maps/PersepolisLayout.js';
import { metroColliders } from '../src/maps/MetroLayout.js';
import { lenjColliders } from '../src/maps/LenjLayout.js';
import { outpostColliders } from '../src/maps/OutpostLayout.js';
import { qayenColliders } from '../src/maps/QayenLayout.js';
import { islandColliders } from '../src/maps/IslandLayout.js';

const maps = {
  range: rangeColliders(),
  harbor: harborColliders(),
  shahrak: shahrakColliders(),
  bazaar: bazaarColliders(),
  persepolis: persepolisColliders(),
  metro: metroColliders(),
  lenj: lenjColliders(),
  outpost: outpostColliders(),
  qayen: qayenColliders(),
  island: islandColliders(),
};
const NEW_TAGS = new Set([
  'concrete', 'steel', 'container', 'tires', 'sandbag', 'crate',
  'tree', 'brick', 'wood', 'jersey', 'rock',
]);
const count = (boxes, tag) => boxes.filter(b => b.tag === tag).length;
const pick = (boxes, pred, label) => {
  const found = boxes.find(pred);
  assert.ok(found, `${label}: not found`);
  return found;
};
const geometryHash = boxes => crypto.createHash('sha256').update(JSON.stringify(
  boxes.map(b => [b.minX, b.maxX, b.minZ, b.maxZ, b.minY, b.maxY]),
)).digest('hex');
const keyOf = b => [b.minX, b.maxX, b.minZ, b.maxZ, b.minY, b.maxY]
  .map(v => Math.round(v * 100) / 100).join(',');
const shotThrough = (box, thickness, weaponId) => resolvePenetration({
  budget: penetrationFor({ id: weaponId }),
  crossings: [{ distance: 5, thickness, box }],
  targetDist: 12,
  range: 100,
});

test('G1: all 882 fixed map colliders now have a tag and a valid impact profile', () => {
  assert.equal(Object.values(maps).reduce((n, b) => n + b.length, 0), 870 + 6 + 6);
  assert.equal(count(maps.qayen, "car"), 6);
  assert.equal(maps.qayen.filter(b => b.minY > 0 && b.tag === "tile").length, 6);
  for (const [mapId, boxes] of Object.entries(maps)) {
    for (const [i, box] of boxes.entries()) {
      assert.equal(typeof box.tag, 'string', `${mapId}[${i}] has no tag`);
      assert.ok(box.tag.length > 0, `${mapId}[${i}] has empty tag`);
      if (NEW_TAGS.has(box.tag)) {
        assert.ok(Object.hasOwn(TAG_PENETRATION_MATERIAL, box.tag),
          `${mapId}[${i}] new tag '${box.tag}' has no penetration mapping`);
        assert.ok(materialOf(box), `${mapId}[${i}] new tag '${box.tag}' is not a real material`);
      }
      const impact = materialForBox(box, mapId);
      assert.ok(IMPACT_FX[impact], `${mapId}[${i}] tag '${box.tag}' has unknown impact '${impact}'`);
    }
  }
});

test('G1: range and harbor assignments match authored cover; all 138 are tagged', () => {
  const r = maps.range, h = maps.harbor;
  assert.deepEqual({
    concrete: count(r, 'concrete'), steel: count(r, 'steel'), container: count(r, 'container'),
    tires: count(r, 'tires'), sandbag: count(r, 'sandbag'), crate: count(r, 'crate'),
    tree: count(r, 'tree'), brick: count(r, 'brick'), wood: count(r, 'wood'),
  }, { concrete: 4, steel: 9, container: 10, tires: 8, sandbag: 8, crate: 10, tree: 6, brick: 14, wood: 4 });
  assert.deepEqual({
    concrete: count(h, 'concrete'), steel: count(h, 'steel'), container: count(h, 'container'),
    jersey: count(h, 'jersey'), crate: count(h, 'crate'),
  }, { concrete: 14, steel: 8, container: 15, jersey: 12, crate: 16 });
  assert.equal(r.length + h.length, 138);
  assert.ok(r.every(b => typeof b.tag === 'string'));
  assert.ok(h.every(b => typeof b.tag === 'string'));
});

test('G1: tags on mirrored range/harbor cover remain point-symmetric', () => {
  for (const b of maps.harbor.slice(0, 4)) assert.equal(b.tag, 'concrete', 'harbor perimeter stays concrete');
  for (const id of ['range', 'harbor']) {
    // Harbor's north quay edge is intentionally lower than the other perimeter
    // walls, so symmetry applies to authored cover, not that edge.
    const cover = id === 'harbor' ? maps[id].slice(4) : maps[id];
    for (const b of cover) {
      const mirror = keyOf({ minX: -b.maxX, maxX: -b.minX, minZ: -b.maxZ, maxZ: -b.minZ, minY: b.minY, maxY: b.maxY });
      assert.ok(cover.some(x => keyOf(x) === mirror && x.tag === b.tag),
        `${id}: ${b.tag} mirror mismatch for ${keyOf(b)}`);
    }
  }
});

test('G1: adding tags did not change any collider geometry on the five edited layouts', () => {
  const expected = {
    range: '6cf5faebabc030751a20629453876c3e821c04d57bf707ead326ba54f1efb73a',
    harbor: '0ac7e7e0be34b91504a2b0192a09bc9707256d5f6c5a730a3cf64e3b62e88856',
    shahrak: '342861a4b6680a8b709d0b4ebc17c8cf7d53ed9af0f0b8d8104c26e819d1605b',
    bazaar: '20e350d82e48474cc5ae17b4459bf813aa354910294ca2878835a205d3bfc5c2',
    persepolis: 'da91b6fb55152861ef723012a1afea56f8832e2398137f50b32cc6ea30e11e3f',
  };
  for (const [id, hash] of Object.entries(expected)) assert.equal(geometryHash(maps[id]), hash, `${id} geometry changed`);
});

test('G1: newly tagged range cover produces material-specific rifle/sniper outcomes', () => {
  const tyre = pick(maps.range, b => b.tag === 'tires', 'range tyre');
  assert.equal(materialOf(tyre), MATERIALS.sandbag);
  assert.equal(shotThrough(tyre, .78, 'rifle').targetReached, false, 'rifle stops in tyre wall');
  assert.equal(shotThrough(tyre, .78, 'sniper').targetReached, true, 'sniper crosses tyre wall');

  const house = pick(maps.range, b => b.tag === 'brick' && b.minX === -24.5, 'range house');
  assert.equal(materialOf(house), MATERIALS.brick);
  assert.equal(shotThrough(house, .3, 'rifle').targetReached, false, 'rifle stops in brick');
  assert.equal(shotThrough(house, .3, 'sniper').targetReached, true, 'sniper crosses thin brick skin');

  const barrier = pick(maps.harbor, b => b.tag === 'jersey', 'harbor jersey barrier');
  assert.equal(materialOf(barrier), MATERIALS.concrete);
  assert.equal(shotThrough(barrier, .6, 'sniper').targetReached, false, 'jersey remains hard cover');

  const container = pick(maps.harbor, b => b.tag === 'container', 'harbor container');
  assert.equal(materialOf(container), MATERIALS.steel);
  assert.equal(shotThrough(container, 2.748, 'sniper').targetReached, false, 'container remains hard cover');
});

test('G1: already-tagged surfaces keep their r95 ballistic/impact behavior', () => {
  const cases = [
    ['shahrak', 'house', MATERIALS.concrete, 'concrete'],
    ['lenj', 'post', MATERIALS.concrete, 'wood'],
    ['qayen', 'metal', MATERIALS.concrete, 'metal'],
    ['bazaar', 'block', MATERIALS.concrete, 'brick'],
    ['metro', 'train', MATERIALS.concrete, 'metal'],
    ['qayen', 'stone', MATERIALS.concrete, 'concrete'],
    ['qayen', 'tile', MATERIALS.concrete, 'concrete'],
    ['shahrak', 'cooler-box', MATERIALS.concrete, 'concrete'],
  ];
  for (const [mapId, tag, penetration, impact] of cases) {
    const box = pick(maps[mapId], b => b.tag === tag, `${mapId}/${tag}`);
    assert.equal(materialOf(box), penetration, `${mapId}/${tag} penetration changed`);
    assert.equal(materialForBox(box, mapId), impact, `${mapId}/${tag} impact changed`);
  }
});

test('G1: new tag names have matching impact profiles; unknown tags still fall back', () => {
  assert.equal(materialForBox(pick(maps.range, b => b.tag === 'steel', 'range steel'), 'range'), 'metal');
  assert.equal(materialForBox(pick(maps.range, b => b.tag === 'brick', 'range brick'), 'range'), 'brick');
  assert.equal(materialForBox(pick(maps.harbor, b => b.tag === 'concrete', 'harbor concrete'), 'harbor'), 'concrete');
  assert.equal(DEFAULT_MATERIAL, 'concrete');
  assert.equal(materialOf({ tag: 'unobtainium' }), MATERIALS[DEFAULT_MATERIAL]);
  assert.equal(materialOf({ material: 'unobtainium' }), MATERIALS[DEFAULT_MATERIAL]);
});

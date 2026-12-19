import test from 'node:test';
import assert from 'node:assert/strict';
import { islandStone } from '../src/render/IslandStone.js';
import { pineCrown } from '../src/render/PineCrown.js';

function checkMesh(geo, limit) {
  const {position,normal} = geo.attributes;
  assert.ok(position.count <= limit * 3);
  for (let i=0;i<normal.count;i++) {
    assert.ok(Math.abs(Math.hypot(normal.getX(i),normal.getY(i),normal.getZ(i))-1)<1e-5);
  }
  geo.computeBoundingBox();
  return geo.boundingBox;
}

test('Island crown keeps the previous clearance and apex with a lighter low-tier mesh', () => {
  for (const low of [true,false]) {
    const geo = pineCrown(low);
    const bounds = checkMesh(geo,low ? 144 : 264);
    assert.ok(bounds.min.y >= -1.9 && bounds.max.y <= 1.9);
    assert.ok(Math.abs(bounds.max.y-1.9)<1e-5);
    assert.equal(geo.attributes.position.count,geo.attributes.color.count);
  }
});

test('rock batches keep layout extents and horizontal mantle tops', () => {
  for (const coastal of [true,false]) {
    const geo = islandStone(coastal);
    const bounds = checkMesh(geo,coastal ? 40 : 48);
    assert.deepEqual(bounds.min.toArray(),[-.5,-.5,-.5]);
    assert.deepEqual(bounds.max.toArray(),[.5,.5,.5]);
    if (!coastal) {
      const {position,normal} = geo.attributes;
      for (let i=0;i<position.count;i++) {
        if (normal.getY(i) > .999) assert.equal(position.getY(i),.5);
      }
    }
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { withCanvasMock } from '../tools/perf-baseline.mjs';
import { buildMap, MAPS } from '../src/maps/index.js';
import { addSky, setSkyColors } from '../src/render/Sky.js';

// H1 regression coverage: every shipped map must produce a valid sky direction
// and real THREE.Material instances. Tint wrappers are batching metadata, not
// materials, and assigning one directly to a Mesh crashes WebGLRenderer.
test('H1: every map sky and mesh material is valid for rendering', () => withCanvasMock(() => {
  assert.equal(MAPS.length, 12, 'all 12 shipped maps must be covered');
  const cases = MAPS.map((map) => [map.id, 'low']);
  for (const id of ['alcatraz', 'island', 'qayen', 'persepolis', 'range', 'outpost', 'lenj', 'harbor', 'shahrak', 'bazaar', 'metro']) cases.push([id, 'high']);

  for (const [id, tier] of cases) {
    const scene = new THREE.Scene();
    const world = buildMap(id, scene, { tier, grass: false, motes: false });
    if (world.sky) {
      assert.ok(Array.isArray(world.sky.sun) && world.sky.sun.length === 3,
        `${id}/${tier}: sky.sun must be an [x,y,z] direction, not a colour`);
      assert.ok(world.sky.sun.every(Number.isFinite), `${id}/${tier}: sky.sun is finite`);

      const sky = addSky(new THREE.Scene());
      assert.doesNotThrow(() => setSkyColors(sky, world.sky), `${id}/${tier}: sky applies`);
      const direction = sky.material.uniforms.sunDirection.value;
      assert.ok(Number.isFinite(direction.x + direction.y + direction.z),
        `${id}/${tier}: sun direction remains finite`);
      assert.ok(Math.abs(direction.length() - 1) < 1e-6,
        `${id}/${tier}: sun direction is normalized`);
    }

    const invalid = [];
    scene.traverse((object) => {
      if (!object.isMesh || !object.material) return;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) {
        if (!material?.isMaterial) {
          invalid.push(`${object.name || object.type}: non-Material${material?.isTint ? ' (tint wrapper)' : ''}`);
        } else if (typeof material.customProgramCacheKey !== 'function') {
          invalid.push(`${object.name || object.type}: customProgramCacheKey is not a function`);
        }
      }
    });
    assert.deepEqual(invalid, [], `${id}/${tier}: invalid mesh materials`);
  }
}));

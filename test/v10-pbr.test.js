import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as THREE from 'three';
import { pbrTierConfig, PBR_SETS, PBRLibrary, applyWorldProjection, FLAT_PBR } from '../src/render/PBR.js';
import { buildMap, MAPS, mapPreview, pbrFor } from '../src/maps/index.js';
import { rangeColliders } from '../src/maps/RangeLayout.js';
import { mountainGeometry } from '../src/maps/Range.js';
import { setSkyColors, addSky } from '../src/render/Sky.js';

const ROOT = new URL('../public/', import.meta.url);

function withCanvasMock(fn) {
  const originalDocument = globalThis.document;
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
  try { return fn(); } finally { globalThis.document = originalDocument; }
}

test('pbrTierConfig: low uses 512 px colour+normal, medium/high 1024 px with ARM', () => {
  assert.deepEqual(pbrTierConfig('low'), { size: 512, maps: ['diff', 'nor'], anisotropy: 1 });
  assert.equal(pbrTierConfig('medium').size, 1024); assert.deepEqual(pbrTierConfig('medium').maps, ['diff', 'nor', 'arm']);
  assert.equal(pbrTierConfig('high').anisotropy, 4); assert.equal(pbrTierConfig().size, 1024);
});

test('texture manifest: every set/size/map exists, matches its sha256 and is CC0', () => {
  const manifest = JSON.parse(readFileSync(new URL('textures/manifest.json', ROOT), 'utf8'));
  const sets = manifest.sets || manifest;
  for (const id of Object.keys(PBR_SETS)) {
    const entry = sets[id]; assert.ok(entry, `manifest has ${id}`);
    assert.match(entry.source, /^https:\/\/polyhaven\.com\/a\//);
    for (const size of [512, 1024]) for (const map of ['diff', 'nor', 'arm']) {
      const rel = `textures/${id}/${size}/${map}.ktx2`;
      const buf = readFileSync(new URL(rel, ROOT));
      assert.deepEqual([...buf.subarray(0, 12)], [0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a], `${rel} is KTX2`);
      const meta = entry.files[`${size}/${map}`];
      assert.equal(buf.length, meta.bytes); assert.equal(createHash('sha256').update(buf).digest('hex'), meta.sha256, `${rel} sha256`);
    }
  }
  assert.match(manifest.licence, /CC0/);
});

test('texture budget: per tier download fits the mobile budget', () => {
  const size = (id, s, maps) => maps.reduce((n, m) => n + statSync(new URL(`textures/${id}/${s}/${m}.ktx2`, ROOT)).size, 0);
  const ids = Object.keys(PBR_SETS);
  const low = ids.reduce((n, id) => n + size(id, 512, pbrTierConfig('low').maps), 0);
  const med = ids.reduce((n, id) => n + size(id, 1024, pbrTierConfig('medium').maps), 0);
  assert.ok(low < 3.5e6, `low tier textures ${low}`);
  assert.ok(med < 10e6, `medium tier textures ${med}`);
  // GPU memory: ETC1S/UASTC transcode to 4–8 bpp block formats (+ mips ≈ 1.33×)
  assert.ok(ids.length * 3 * 1024 * 1024 * 1 * 1.34 < 40e6, 'medium GPU texture memory < 40 MB');
});

test('PBRLibrary without renderer: flat materials, cached per set+options, ready resolves', async () => {
  const lib = new PBRLibrary();
  const a = lib.material('sand', { color: 0xffeecc }), b = lib.material('sand', { color: 0xffeecc }), c = lib.material('sand');
  assert.equal(a, b); assert.notEqual(a, c);
  assert.ok(a.isMeshStandardMaterial && a.customProgramCacheKey() === 'pbr-world-v2');
  await lib.ready; assert.equal(a.map, null);
  assert.throws(() => lib.material('nope'));
  assert.equal(pbrFor({}), FLAT_PBR); const own = new PBRLibrary(); assert.equal(pbrFor({ pbr: own }), own);
});

test('PBRLibrary with a loader assigns colour/normal/ARM with the right colour spaces', async () => {
  const loads = [];
  const loader = { loadAsync: async (url) => { loads.push(url); return new THREE.Texture(); } };
  const lib = new PBRLibrary({ renderer: {}, loader, tier: 'medium', assetUrl: p => '/x/' + p });
  const m = lib.material('plate');
  await lib.ready;
  assert.deepEqual(loads.sort(), ['/x/textures/plate/1024/arm.ktx2', '/x/textures/plate/1024/diff.ktx2', '/x/textures/plate/1024/nor.ktx2']);
  assert.equal(m.map.colorSpace, THREE.SRGBColorSpace); assert.equal(m.normalMap.colorSpace, THREE.NoColorSpace);
  assert.equal(m.roughnessMap, m.aoMap); assert.equal(m.map.wrapS, THREE.RepeatWrapping);
  const low = new PBRLibrary({ renderer: {}, loader, tier: 'low', assetUrl: p => p }); loads.length = 0;
  const lm = low.material('sand'); await low.ready;
  assert.equal(loads.length, 2); assert.ok(loads.every(u => u.includes('/512/'))); assert.equal(lm.aoMap, null);
});

test('world projection shader patch injects world UVs for every map and stays instancing-safe', () => {
  const m = applyWorldProjection(new THREE.MeshStandardMaterial(), { metres: 4, macro: .2 });
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  m.onBeforeCompile(shader);
  assert.equal(shader.uniforms.uWorldTexScale.value, .25);
  for (const v of ['vMapUv = wuv', 'vNormalMapUv = wuv', 'vRoughnessMapUv = wuv', 'instanceMatrix * wpP']) assert.ok(shader.vertexShader.includes(v), v);
  assert.ok(shader.fragmentShader.includes('pbrNoise') && shader.fragmentShader.includes('uMacro'));
});

test('buildMap("range"): complete desert world, batched, within mobile budgets', async () => {
  const scene = new THREE.Scene();
  const world = withCanvasMock(() => buildMap('range', scene));
  await world.ready;
  assert.equal(world.id, 'range'); assert.equal(world.bounds, 30); assert.equal(world.mapProps, false); assert.equal(world.skyline, false);
  assert.deepEqual(world.colliders, rangeColliders());
  assert.equal(world.pickups.length, 4); assert.equal(world.barrelSpots.length, 4);
  assert.ok(world.sky && world.atmosphere.fog.length === 3);
  let draws = 0, tris = 0, plain = 0;
  scene.updateMatrixWorld(true);
  scene.getObjectByName('desert-range').traverse((o) => {
    if (!o.isMesh) return; draws++; if (!o.isInstancedMesh) plain++;
    const g = o.geometry, t = (g.index ? g.index.count : g.attributes.position.count) / 3;
    tris += t * (o.isInstancedMesh ? o.count : 1);
  });
  assert.ok(draws <= 26, `range draw calls ${draws}`);
  assert.ok(plain <= 8, `plain meshes ${plain}`);
  assert.ok(tris < 60000, `range triangles ${tris}`);
  assert.ok(MAPS.some(m => m.id === 'range') && mapPreview('range').boxes.length === world.colliders.length);
});

test('mountain ring and sky colours', () => {
  const g = mountainGeometry();
  g.computeBoundingBox();
  assert.ok(g.boundingBox.max.y < 40 && g.boundingBox.max.x < 130, 'mountains stay inside the sky dome / camera far plane');
  assert.ok(g.index.count / 3 <= 400);
  const sky = addSky(new THREE.Scene());
  setSkyColors(sky, { horizon: 0xff0000, zenith: 0x0000ff, sun: [0, 1, 0] });
  assert.equal(sky.material.uniforms.horizon.value.r, 1); assert.equal(sky.material.uniforms.zenith.value.b, 1);
  assert.equal(sky.material.uniforms.sunDirection.value.y, 1);
});

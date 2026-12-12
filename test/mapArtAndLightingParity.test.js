import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { withCanvasMock } from '../tools/perf-baseline.mjs';
import { buildMap } from '../src/maps/index.js';
import { PBRLibrary } from '../src/render/PBR.js';
import { buildLandmarkShadows } from '../src/render/LandmarkShadows.js';

test('AAA-P1-4: yard migrates from raw JPGs and GridHelper to PBRLibrary KTX2 and clean signage', async () => {
  const worldSrc = readFileSync(new URL('../src/world/World.js', import.meta.url), 'utf8');
  assert.equal(/GridHelper/.test(worldSrc), false, 'World.js must not instantiate GridHelper');
  assert.equal(/openstrike\/textures/.test(worldSrc), false, 'World.js must not load raw openstrike JPG textures');

  const loadedUrls = [];
  const fakeLoader = {
    loadAsync: async (url) => {
      loadedUrls.push(url);
      return new THREE.Texture();
    },
  };
  const pbr = new PBRLibrary({
    renderer: {},
    assetUrl: (p) => `https://asset.test/${p}`,
    tier: 'medium',
    loader: fakeLoader,
  });

  let legacyLoads = 0;
  const origLoad = THREE.TextureLoader.prototype.load;
  const origDoc = globalThis.document;
  THREE.TextureLoader.prototype.load = () => { legacyLoads++; return new THREE.Texture(); };
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };

  let scene, world;
  try {
    scene = new THREE.Scene();
    world = buildMap('yard', scene, { tier: 'medium', grass: false, motes: false, pbr });
    await world.ready;
  } finally {
    THREE.TextureLoader.prototype.load = origLoad;
    globalThis.document = origDoc;
  }

  assert.equal(legacyLoads, 0, 'yard must not invoke THREE.TextureLoader');
  assert.ok(loadedUrls.some((u) => u.includes('textures/asphalt/1024/diff.ktx2')), 'yard loads KTX2 asphalt');
  assert.ok(loadedUrls.some((u) => u.includes('textures/concrete/1024/diff.ktx2')), 'yard loads KTX2 concrete');
  assert.ok(loadedUrls.some((u) => u.includes('textures/corrugated/1024/diff.ktx2')), 'yard loads KTX2 corrugated');
  assert.equal(pbr.textures.size, 9, 'yard keeps KTX2 downloads within 3 sets × 3 maps (Qayen/Island parity)');

  let lines = 0, meshes = 0, instanced = 0, pbrWorldMaterials = 0;
  scene.traverse((o) => {
    if (o.isLineSegments || o.isLine) lines++;
    if (!o.isMesh) return;
    meshes++;
    if (o.isInstancedMesh) instanced++;
    if (o.material?.customProgramCacheKey?.() === 'pbr-world-v2') pbrWorldMaterials++;
  });
  assert.equal(lines, 0, 'yard removes GridHelper wireframes');
  assert.ok(pbrWorldMaterials >= 6, `yard uses world-projected PBR materials (${pbrWorldMaterials})`);
  assert.ok(instanced >= 12, `yard batches walls/coping/trims/covers (${instanced} instanced draws)`);
  assert.ok(meshes <= 24, `yard stays well inside draw budget (${meshes})`);
  assert.equal(world.colliders.length, 15, 'yard colliders preserved');
});

test('AAA-P1-4: Qayen & Island provide 1-draw landmark shadows on low/medium and texel-snapped selective sun shadows on high', async () => {
  for (const id of ['qayen', 'island']) {
    const medScene = new THREE.Scene();
    const medWorld = withCanvasMock(() => buildMap(id, medScene, { tier: 'medium', grass: false, motes: false }));
    await medWorld.ready;

    let medSun = null;
    medScene.traverse((o) => { if (o.isDirectionalLight) medSun = o; });
    assert.ok(medSun, `${id} has directional sun`);
    assert.equal(medSun.castShadow, false, `${id} medium tier keeps shadow-pass cost zero`);
    assert.ok(medWorld.landmarkShadows?.isInstancedMesh, `${id} creates instanced landmark shadows`);
    assert.equal(medWorld.landmarkShadows.visible, true, `${id} shows landmark shadows on medium tier`);
    assert.equal(medWorld.landmarkShadows.userData.noBatch, true);
    assert.deepEqual(new THREE.Raycaster().intersectObject(medWorld.landmarkShadows, false), [], 'landmarkShadows ignores raycasts');

    // Switching live via buildMap's chained world.setTier toggles selective high-tier sun shadows cleanly
    medWorld.setTier('high');
    assert.equal(medSun.castShadow, true, `${id} enables selective sun shadows when switched to high tier`);
    assert.equal(medWorld.landmarkShadows.visible, false, `${id} hides baked landmark shadows to avoid double-darkening`);

    medWorld.update(0.016, new THREE.Vector3(48, 1.7, -36));
    assert.ok(Math.abs(medSun.target.position.x - 48) < 0.25, `${id} shadow target tracks player X`);
    assert.ok(Math.abs(medSun.target.position.z + 36) < 0.25, `${id} shadow target tracks player Z`);
    assert.ok(medSun.position.y > 20, `${id} sun maintains elevation above player`);

    medWorld.setTier('low');
    assert.equal(medSun.castShadow, false, `${id} disables sun shadow pass on low tier`);
    assert.equal(medWorld.landmarkShadows.visible, true, `${id} restores 1-draw landmark shadows on low tier`);
    assert.equal(medSun.target.position.x, 0);
    assert.equal(medSun.target.position.z, 0);

    // Direct high-tier build starts with selective shadows active and tight frustum
    const highScene = new THREE.Scene();
    const highWorld = withCanvasMock(() => buildMap(id, highScene, { tier: 'high', grass: false, motes: false }));
    await highWorld.ready;
    let highSun = null;
    highScene.traverse((o) => { if (o.isDirectionalLight) highSun = o; });
    assert.equal(highSun.castShadow, true);
    assert.equal(highSun.shadow.camera.right, 34);
    assert.equal(highWorld.landmarkShadows.visible, false);
  }
});

test('AAA-P1-4: buildLandmarkShadows produces single no-batch no-raycast InstancedMesh', () => {
  const group = new THREE.Group();
  const mesh = withCanvasMock(() => buildLandmarkShadows(group, [
    { x: 0, z: 0, w: 4, d: 4, h: 12, directional: true },
    { x: 10, z: -8, w: 8, d: 6, h: 5 },
  ], { sun: [30, 40, 20], opacity: 0.3 }));
  assert.equal(mesh.isInstancedMesh, true);
  assert.equal(mesh.count, 2);
  assert.equal(mesh.castShadow, false);
  assert.equal(mesh.receiveShadow, false);
  assert.equal(mesh.userData.noBatch, true);
  assert.equal(group.children.length, 1);
});

test('AAA-P1-4 Fix: PBRLibrary low tier caps Basis workers and MapProps sequences after world.ready', async () => {
  const pbrSrc = readFileSync(new URL('../src/render/PBR.js', import.meta.url), 'utf8');
  assert.match(pbrSrc, /setWorkerLimit\(this\.tier === 'low' \? 1 : 2\)/);

  const propsSrc = readFileSync(new URL('../src/world/MapProps.js', import.meta.url), 'utf8');
  assert.match(propsSrc, /Promise\.resolve\(after\)/);
  assert.match(propsSrc, /for \(const id of ids\)/);
  assert.match(propsSrc, /\['normalMap', 'roughnessMap', 'metalnessMap', 'aoMap'\]/);

  const worldSrc = readFileSync(new URL('../src/world/World.js', import.meta.url), 'utf8');
  assert.match(worldSrc, /const S = 512;/);
  assert.match(worldSrc, /MeshLambertMaterial/);
  assert.match(worldSrc, /tint\(wallMat/);
  assert.match(worldSrc, /tint\(crateMat/);
});

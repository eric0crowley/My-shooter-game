import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { EnemyManager, Enemy, zombieWavePlan, chooseFairSpawn } from '../src/ai/EnemyManager.js';
import { buildMap, MAPS } from '../src/maps/index.js';
import { buildWorld } from '../src/world/World.js';
import { PBRLibrary, FLAT_PBR } from '../src/render/PBR.js';

const root = new URL('..', import.meta.url).pathname;

test('AAA-P1-8: EnemyManager is modularized below 1200 lines and preserves public exports', () => {
  const src = readFileSync(join(root, 'src/ai/EnemyManager.js'), 'utf8');
  const lines = src.split('\n').length;
  assert.ok(lines <= 1200, `Expected EnemyManager.js <= 1200 lines, got ${lines}`);
  assert.equal(typeof EnemyManager, 'function');
  assert.equal(typeof Enemy, 'function');
  assert.equal(typeof zombieWavePlan, 'function');
  assert.equal(typeof chooseFairSpawn, 'function');
});

test('AAA-P1-8: modularized EnemyManager supports training, zombie wave, and network round-trip', () => {
  const scene = new THREE.Scene();
  const mgr = new EnemyManager(scene, [new THREE.Vector3(5, 0, 5), new THREE.Vector3(-5, 0, -5)], [], 30);
  mgr.start('training');
  assert.equal(mgr.enemies.length, 6);
  const snap = mgr.getNetworkState();
  assert.equal(snap.enemies.length, 6);

  const clientScene = new THREE.Scene();
  const clientMgr = new EnemyManager(clientScene, [new THREE.Vector3(0, 0, 0)], [], 30);
  clientMgr.networkClient = true;
  clientMgr.applyNetworkState(snap);
  assert.equal(clientMgr.enemies.length, 6);

  mgr.start('zombie');
  assert.equal(mgr.wave, 1);
  assert.ok(mgr.waveQueue >= 7);
  mgr.clearActors();
  clientMgr.clearActors();
  assert.equal(scene.children.length, 0);
  assert.equal(clientScene.children.length, 0);
});

test('AAA-P1-8: buildWorld and every buildMap provide idempotent world.dispose() that cleans scene and GPU resources', () => {
  const originalDocument = globalThis.document;
  const noopCtx = new Proxy({}, { get: (_t, prop) => prop === 'createLinearGradient' || prop === 'createRadialGradient' ? () => ({ addColorStop() {} }) : () => {} });
  globalThis.document = { createElement: () => ({ width: 64, height: 64, getContext: () => noopCtx }) };
  try {
    const standaloneScene = new THREE.Scene();
    const standalone = buildWorld(standaloneScene);
    assert.equal(typeof standalone.dispose, 'function');
    assert.ok(standaloneScene.children.length > 0);
    standalone.dispose();
    assert.equal(standaloneScene.children.length, 0);
    assert.equal(standalone.disposed, true);
    standalone.dispose(); // idempotent

    for (const map of MAPS) {
      const scene = new THREE.Scene();
      const world = buildMap(map.id, scene, { tier: 'medium' });
      assert.equal(typeof world.dispose, 'function', `${map.id} exposes world.dispose()`);
      assert.ok(scene.children.length > 0, `${map.id} adds objects to scene`);

      let disposedCustom = false;
      world.registerDisposable(() => { disposedCustom = true; });
      world.dispose();
      assert.equal(scene.children.length, 0, `${map.id} removes all map roots on dispose()`);
      assert.equal(disposedCustom, true, `${map.id} runs registered disposables`);
      assert.equal(world.disposed, true, `${map.id} marks world.disposed`);
      world.dispose(); // idempotent
    }
  } finally {
    globalThis.document = originalDocument;
  }
});

test('AAA-P1-8: PBRLibrary.dispose releases materials and keeps FLAT_PBR safe', () => {
  const lib = new PBRLibrary({ tier: 'low' });
  const mat = lib.material('concrete');
  let matDisposed = false;
  const origDispose = mat.dispose.bind(mat);
  mat.dispose = () => { matDisposed = true; origDispose(); };
  lib.dispose();
  assert.equal(lib.disposed, true);
  assert.equal(matDisposed, true);
  assert.equal(lib.materials.size, 0);
  FLAT_PBR.dispose();
  assert.equal(FLAT_PBR.disposed, false);
});

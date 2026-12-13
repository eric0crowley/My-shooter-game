import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';

import { precompileScene, createShaderWarmupController } from '../src/render/ShaderPrecompile.js';
import { PBRLibrary } from '../src/render/PBR.js';
import { MenuStage } from '../src/ui/MenuStage.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => readFileSync(root + p, 'utf8');

test('AAA-P1-1: precompileScene skips gracefully on missing renderer or lost WebGL context', () => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  assert.equal(precompileScene(null, scene, camera).skipped, true);
  assert.equal(precompileScene({}, scene, camera).skipped, true);

  let compiled = 0;
  const lostRenderer = {
    getContext: () => ({ isContextLost: () => true }),
    compile: () => { compiled++; return new Set(); },
  };
  assert.equal(precompileScene(lostRenderer, scene, camera).skipped, true);
  assert.equal(compiled, 0);
});

test('AAA-P1-1: precompileScene compiles world scene and viewmodel against targetScene', () => {
  const calls = [];
  const renderer = {
    getContext: () => ({ isContextLost: () => false }),
    compile: (s, c, target = null) => {
      calls.push({ s, c, target });
      return new Set([{ id: 1 }, { id: 2 }]);
    },
  };
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const viewCamera = new THREE.PerspectiveCamera();
  const viewRoot = new THREE.Group();

  const res = precompileScene(renderer, scene, camera, { viewCamera, viewRoot });
  assert.equal(res.compiled, true);
  assert.equal(res.skipped, false);
  assert.equal(res.count, 4);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].s, scene);
  assert.equal(calls[0].target, null);
  assert.equal(calls[1].s, viewRoot);
  assert.equal(calls[1].c, viewCamera);
  assert.equal(calls[1].target, scene);
});

test('AAA-P1-1: createShaderWarmupController deduplicates, invalidates, and cancels idle warm-up', () => {
  const calls = [];
  const marks = [];
  let viewRoot = new THREE.Group();
  const renderer = {
    getContext: () => ({ isContextLost: () => false }),
    compile: (s, c, target = null) => { calls.push({ s, c, target }); return new Set([{}]); },
  };
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const viewCamera = new THREE.PerspectiveCamera();

  const ctl = createShaderWarmupController({
    renderer,
    scene,
    camera,
    viewCamera,
    getViewRoot: () => viewRoot,
    bootDiagnostics: { mark: (m) => marks.push(m) },
  });

  const first = ctl.warmUpNow();
  assert.equal(first.compiled, true);
  assert.equal(calls.length, 2);
  assert.deepEqual(marks, ['shaders-precompiled']);

  // Second call is a no-op while nothing changed.
  const second = ctl.warmUpNow();
  assert.equal(second.skipped, true);
  assert.equal(calls.length, 2);

  // Swapping the viewmodel root only compiles the viewmodel pass.
  viewRoot = new THREE.Group();
  const third = ctl.warmUpNow();
  assert.equal(third.compiled, true);
  assert.equal(calls.length, 3);
  assert.equal(calls[2].s, viewRoot);
  assert.equal(calls[2].target, scene);

  // Invalidate forces both passes to run again next time.
  ctl.invalidate();
  assert.equal(ctl.state.worldCompiled, false);
  assert.equal(ctl.warmUpNow().compiled, true);
  assert.equal(calls.length, 5);
});

test('AAA-P1-1: PBRLibrary disposes an owned KTX2Loader after ready, but keeps injected loaders', async () => {
  let disposed = 0;
  const injected = {
    loadAsync: async () => new THREE.Texture(),
    dispose: () => { disposed++; },
  };
  const pbrInjected = new PBRLibrary({ renderer: {}, loader: injected, tier: 'low' });
  pbrInjected.material('sand');
  await pbrInjected.ready;
  assert.equal(disposed, 0, 'caller-owned test/shared loaders must not be disposed');

  // Simulate an internally owned loader lifecycle.
  let ownedDisposed = 0;
  const pbrOwned = new PBRLibrary({ renderer: {}, tier: 'low' });
  pbrOwned.ownsLoader = true;
  pbrOwned.loader = { loadAsync: async () => new THREE.Texture(), dispose: () => { ownedDisposed++; } };
  pbrOwned.loaderPromise = Promise.resolve(pbrOwned.loader);
  pbrOwned.material('sand');
  await pbrOwned.ready;
  assert.equal(ownedDisposed, 1, 'owned KTX2Loader worker pool is disposed after textures load');
  assert.equal(pbrOwned.loader, null);
  assert.equal(pbrOwned.loaderPromise, null);
});

test('AAA-P1-1: MenuStage scales operator lobby detail by graphicsTier and trims showcase on match start', () => {
  const calls = [];
  const fakeStage = {
    tier: 'low',
    ready: true,
    actor: {
      setOperatorSkin: (id, opts) => calls.push({ id, opts }),
      setIdleClip: () => {},
      gun: new THREE.Group(),
    },
    library: {},
    pendingOperator: { skinId: 'soldier', silent: true },
    setupOwnLobby: () => {},
    showcaseSpin: new THREE.Group(),
    showcaseDirty: false,
    templates: new Map([['carbine', new THREE.Group()]]),
  };
  fakeStage.showcaseSpin.add(new THREE.Mesh());

  MenuStage.prototype.applyPendingOperator.call(fakeStage);
  assert.equal(calls[0].opts.quality, 'medium');
  assert.equal(calls[0].opts.detail, 'game');

  fakeStage.tier = 'high';
  fakeStage.pendingOperator = { skinId: 'soldier', silent: true };
  MenuStage.prototype.applyPendingOperator.call(fakeStage);
  assert.equal(calls[1].opts.quality, 'high');
  assert.equal(calls[1].opts.detail, 'hi');

  fakeStage.tier = 'low';
  MenuStage.prototype.trimForMatch.call(fakeStage);
  assert.equal(fakeStage.showcaseSpin.children.length, 0);
  assert.equal(fakeStage.showcaseDirty, true);
  assert.equal(fakeStage.templates.size, 0);
});

test('AAA-P1-1: procedural 2D canvases and MapProps/main wiring stay intact', () => {
  for (const file of [
    'src/render/Decals.js',
    'src/maps/Range.js',
    'src/ui/MapMenu.js',
    'src/render/BlobShadows.js',
    'src/player/ShotEffects.js',
  ]) {
    assert.match(read(file), /willReadFrequently:\s*true/, `${file} uses willReadFrequently: true`);
  }
  assert.match(read('src/world/MapProps.js'), /o\.geometry\?\.dispose\?\.\(\)/);
  assert.match(read('src/match/Lifecycle.js'), /trimForMatch\?\.\(\)/);
  assert.match(read('src/match/Lifecycle.js'), /precompileMatchShaders\?\.\(\)/);
  assert.match(read('src/main.js'), /graphicsTier = worldBoot\.getGraphicsTier\(\)/);
  assert.match(read('src/match/WorldBootSetup.js'), /document\.body\.dataset\.graphicsTier = graphicsTier/);
});

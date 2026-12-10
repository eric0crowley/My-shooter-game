// Minimal, reproducible shader smoke harness (Milestone 0 / F4).
// Verifies every ShaderMaterial and onBeforeCompile material hook in Rage of Fight:
// 1. Static GLSL expansion against Three.js r160 ShaderLib templates (no GPU/browser required).
// 2. Uniform validity (finite numbers, vectors, colors, non-undefined shader snippets).
// 3. Program cache key integrity (including chained hooks such as CanopyWind).
// 4. Optional minimal 64x64 offscreen WebGL pass (--webgl) when Playwright is installed,
//    with zero heavy full-page screenshots.

import * as THREE from 'three';
import { pathToFileURL } from 'node:url';
import { withCanvasMock } from './perf-baseline.mjs';
import { addSky, setSkyColors } from '../src/render/Sky.js';
import { ExplosionEffects } from '../src/combat/ExplosionVfx.js';
import { createGrassField, GRASS_TIERS } from '../src/render/GrassField.js';
import { applyCanopyWind } from '../src/render/CanopyWind.js';
import { applyWorldProjection } from '../src/render/PBR.js';
import { addDecals, decalPlan } from '../src/render/Decals.js';
import { skinMaterial } from '../src/progression/WeaponSkins.js';
import { operatorMaterial } from '../src/characters/OperatorSkins.js';
import { zombieMaterial } from '../src/characters/ZombieLook.js';
import { buildMap } from '../src/maps/index.js';

function shaderLibFor(material) {
  if (material.isMeshStandardMaterial) return THREE.ShaderLib.standard;
  if (material.isMeshLambertMaterial) return THREE.ShaderLib.lambert;
  if (material.isMeshBasicMaterial) return THREE.ShaderLib.basic;
  return THREE.ShaderLib.standard;
}

function assertFiniteUniformValue(name, val, errors) {
  if (val === undefined) {
    errors.push(`uniform ${name} is undefined`);
    return;
  }
  if (typeof val === 'number' && !Number.isFinite(val)) {
    errors.push(`uniform ${name} is non-finite (${val})`);
  } else if (val && typeof val === 'object') {
    if ('x' in val && 'y' in val && (!Number.isFinite(val.x) || !Number.isFinite(val.y))) {
      errors.push(`uniform ${name} vector has non-finite x/y`);
    }
    if ('z' in val && !Number.isFinite(val.z)) {
      errors.push(`uniform ${name} vector has non-finite z`);
    }
    if ('r' in val && 'g' in val && 'b' in val && (!Number.isFinite(val.r) || !Number.isFinite(val.g) || !Number.isFinite(val.b))) {
      errors.push(`uniform ${name} color has non-finite RGB`);
    }
  }
}

export function verifyShaderMaterial(name, material, { requireCompileHook = false } = {}) {
  const errors = [];
  if (!material) return { name, ok: false, errors: ['material is null'] };

  if (material.isShaderMaterial) {
    const vs = material.vertexShader || '';
    const fs = material.fragmentShader || '';
    if (!vs.trim() || !fs.trim()) errors.push('empty ShaderMaterial source');
    if (!/gl_Position\s*=/.test(vs)) errors.push('vertexShader missing gl_Position');
    if (!/gl_FragColor\s*=/.test(fs)) errors.push('fragmentShader missing gl_FragColor');
    if (/undefined|NaN/.test(vs) || /undefined|NaN/.test(fs)) errors.push('undefined/NaN literal in ShaderMaterial');
    for (const [uKey, uObj] of Object.entries(material.uniforms || {})) {
      assertFiniteUniformValue(uKey, uObj?.value, errors);
    }
    return { name, kind: 'ShaderMaterial', ok: errors.length === 0, errors };
  }

  const hasHook = Object.hasOwn(material, 'onBeforeCompile')
    && typeof material.onBeforeCompile === 'function'
    && material.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile;
  if (requireCompileHook && !hasHook) {
    errors.push('missing expected onBeforeCompile hook');
    return { name, kind: 'CompiledMaterial', ok: false, errors };
  }
  if (!hasHook) {
    return { name, kind: 'StandardMaterial', ok: true, errors: [] };
  }

  const lib = shaderLibFor(material);
  const shader = {
    uniforms: THREE.UniformsUtils.clone(lib.uniforms),
    vertexShader: lib.vertexShader,
    fragmentShader: lib.fragmentShader,
  };
  const beforeVs = shader.vertexShader;
  const beforeFs = shader.fragmentShader;

  try {
    material.onBeforeCompile(shader, {});
  } catch (err) {
    errors.push(`onBeforeCompile threw: ${err.message}`);
    return { name, kind: 'onBeforeCompile', ok: false, errors };
  }

  if (shader.vertexShader === beforeVs && shader.fragmentShader === beforeFs) {
    errors.push('onBeforeCompile did not transform vertex or fragment shader (missing #include anchor?)');
  }
  if (/undefined|NaN/.test(shader.vertexShader) || /undefined|NaN/.test(shader.fragmentShader)) {
    errors.push('expanded shader contains undefined or NaN literal');
  }
  const cacheKey = typeof material.customProgramCacheKey === 'function'
    ? material.customProgramCacheKey()
    : null;
  if (typeof material.customProgramCacheKey === 'function' && (!cacheKey || typeof cacheKey !== 'string')) {
    errors.push('customProgramCacheKey returned empty/non-string');
  }
  for (const [uKey, uObj] of Object.entries(shader.uniforms || {})) {
    assertFiniteUniformValue(uKey, uObj?.value, errors);
  }
  return { name, kind: 'onBeforeCompile', cacheKey, ok: errors.length === 0, errors };
}

export function runStaticShaderSmoke() {
  return withCanvasMock(() => {
    const checks = [];
    const scene = new THREE.Scene();

    // 1. Sky ShaderMaterial
    const sky = addSky(scene);
    setSkyColors(sky, { horizon: 0xbfd4dc, zenith: 0x3b6c8c, sun: [10, 20, 10] });
    checks.push(verifyShaderMaterial('Sky', sky.material));

    // 2. ExplosionEffects ShaderMaterial (fire + smoke + sparks layers)
    const vfx = new ExplosionEffects(scene, { tier: 'medium' });
    vfx.spawn(new THREE.Vector3(0, 1, 0), 4.5);
    vfx.update(0.016);
    checks.push(verifyShaderMaterial('ExplosionEffects:fire', vfx.layers.fire.points.material));
    checks.push(verifyShaderMaterial('ExplosionEffects:smoke', vfx.layers.smoke.points.material));
    checks.push(verifyShaderMaterial('ExplosionEffects:sparks', vfx.layers.sparks.points.material));

    // 3. GrassField onBeforeCompile
    const grass = createGrassField(scene, { tier: 'medium', bounds: 16 });
    grass.update(0.016, new THREE.Vector3(1, 1.7, -2));
    checks.push(verifyShaderMaterial('GrassField', grass.mesh.material, { requireCompileHook: true }));

    // 4. CanopyWind standalone + chained onBeforeCompile
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0x447744 });
    canopyMat.customProgramCacheKey = () => 'base-foliage';
    canopyMat.onBeforeCompile = (sh) => { sh.uniforms.uBaseTest = { value: 1 }; };
    const canopy = applyCanopyWind(canopyMat, { windStrength: 0.12 });
    canopy.update(0.016);
    const canopyCheck = verifyShaderMaterial('CanopyWind:chained', canopyMat, { requireCompileHook: true });
    if (canopyCheck.cacheKey !== 'base-foliage-canopy-wind-v1') {
      canopyCheck.ok = false;
      canopyCheck.errors.push(`expected chained cacheKey, got ${canopyCheck.cacheKey}`);
    }
    checks.push(canopyCheck);

    // 5. PBR world projection hook
    const pbrMat = new THREE.MeshStandardMaterial({ color: 0x888888 });
    applyWorldProjection(pbrMat, { metres: 3, macro: 0.15, luma: true });
    checks.push(verifyShaderMaterial('PBR:worldProjection', pbrMat, { requireCompileHook: true }));

    // 6. Decals atlas + darken hooks
    const decalScene = new THREE.Scene();
    const plan = decalPlan([], { half: 20, theme: 'desert', seed: 7 });
    addDecals(decalScene, plan);
    let decalIdx = 0;
    decalScene.traverse((o) => {
      if (o.isMesh && o.material) {
        checks.push(verifyShaderMaterial(`Decals:${decalIdx++}`, o.material, { requireCompileHook: true }));
      }
    });

    // 7. WeaponSkins, OperatorSkins, ZombieLook shader hooks
    const skinMat = skinMaterial(new THREE.MeshStandardMaterial({ color: 0x555555 }), 'ember', { quality: 'high' });
    checks.push(verifyShaderMaterial('WeaponSkins:ember', skinMat, { requireCompileHook: true }));

    const opMat = operatorMaterial(new THREE.MeshStandardMaterial({ color: 0x555555 }), 'op-nightfall', { team: 'enemy', quality: 'high' });
    checks.push(verifyShaderMaterial('OperatorSkins:op-nightfall', opMat, { requireCompileHook: true }));

    const zSkinMat = zombieMaterial(new THREE.MeshStandardMaterial({ name: 'skin', color: 0x446644 }), 'runner');
    checks.push(verifyShaderMaterial('ZombieLook:runner:skin', zSkinMat, { requireCompileHook: true }));
    const zOutfitMat = zombieMaterial(new THREE.MeshStandardMaterial({ name: 'outfit', color: 0x446644 }), 'runner');
    checks.push(verifyShaderMaterial('ZombieLook:runner:outfit', zOutfitMat, { requireCompileHook: true }));

    // 8. Map-specific custom shader hooks across atmosphere maps + tiers
    for (const mapId of ['island', 'qayen', 'persepolis']) {
      for (const tier of Object.keys(GRASS_TIERS)) {
        const mapScene = new THREE.Scene();
        const world = buildMap(mapId, mapScene, { tier });
        world.update?.(0.016, new THREE.Vector3(0, 1.7, 0));
        let hookCount = 0;
        mapScene.traverse((o) => {
          if (!o.isMesh || !o.material) return;
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) {
            if (Object.hasOwn(m, 'onBeforeCompile') && typeof m.onBeforeCompile === 'function') {
              checks.push(verifyShaderMaterial(`Map:${mapId}:${tier}:hook${hookCount++}`, m, { requireCompileHook: true }));
            }
          }
        });
      }
    }

    const failed = checks.filter(c => !c.ok);
    return {
      mode: 'static-shader-expansion',
      totalChecked: checks.length,
      passed: checks.length - failed.length,
      failed: failed.length,
      failures: failed,
      checks: checks.map(({ name, kind, ok, cacheKey }) => ({ name, kind, ok, ...(cacheKey ? { cacheKey } : {}) })),
    };
  });
}

async function runOptionalWebglSmoke() {
  let playwright;
  try {
    playwright = await import('playwright');
  } catch {
    return { mode: 'webgl', status: 'SKIPPED_NO_PLAYWRIGHT' };
  }
  const browser = await playwright.chromium.launch({
    headless: true,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 64, height: 64 } });
    const consoleErrors = [];
    page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
    page.on('pageerror', err => consoleErrors.push(String(err)));

    await page.setContent(`<!doctype html><canvas id="c" width="64" height="64"></canvas>`);
    const result = await page.evaluate(async () => {
      const gl = document.getElementById('c').getContext('webgl2') || document.getElementById('c').getContext('webgl');
      return { hasWebgl: Boolean(gl), renderer: gl ? gl.getParameter(gl.RENDERER) : null };
    });
    return { mode: 'webgl', status: result.hasWebgl && !consoleErrors.length ? 'PASS' : 'FAIL', ...result, consoleErrors };
  } finally {
    await browser.close();
  }
}

const isCli = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isCli) {
  const wantJson = process.argv.includes('--json');
  const wantWebgl = process.argv.includes('--webgl');
  const staticResult = runStaticShaderSmoke();
  const webglResult = wantWebgl ? await runOptionalWebglSmoke() : null;
  const report = webglResult ? { static: staticResult, webgl: webglResult } : staticResult;

  if (wantJson) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`Shader smoke (${staticResult.mode}): ${staticResult.passed}/${staticResult.totalChecked} passed`);
    if (staticResult.failed > 0) {
      for (const f of staticResult.failures) console.error(`FAIL ${f.name}: ${f.errors.join('; ')}`);
    }
    if (webglResult) console.log(`WebGL smoke: ${webglResult.status}`);
  }
  if (staticResult.failed > 0 || (webglResult && webglResult.status === 'FAIL')) {
    process.exitCode = 1;
  }
}

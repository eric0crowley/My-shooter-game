// Deterministic map & graphics-tier baseline probe (Milestone 0 / F3).
// Measures scene build time, visible draw calls, triangles, grass instances,
// and ambient mote draw counts across low/medium/high without a GPU/device.
// Real device FPS, frame-time, thermal, and memory remain BLOCKED_BY_DEVICE.

import * as THREE from 'three';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';
import { buildMap, MAPS } from '../src/maps/index.js';
import { batchStaticMeshes } from '../src/render/StaticBatcher.js';
import { TIER_PRESETS } from '../src/render/Graphics.js';

export function withCanvasMock(fn) {
  const originalDocument = globalThis.document;
  const originalLoad = THREE.TextureLoader.prototype.load;
  THREE.TextureLoader.prototype.load = () => new THREE.Texture();
  const ctx = new Proxy({}, {
    get: (t, k) => (k in t ? t[k] : () => {}),
    set: (t, k, v) => { t[k] = v; return true; },
  });
  globalThis.document = {
    createElement: () => ({ width: 0, height: 0, getContext: () => ctx }),
  };
  try {
    return fn();
  } finally {
    globalThis.document = originalDocument;
    THREE.TextureLoader.prototype.load = originalLoad;
  }
}

export function measureSceneMetrics(scene, world) {
  let visibleMeshes = 0;
  let visibleDraws = 0;
  let visibleTris = 0;
  let instancedDraws = 0;
  let visiblePointsDraws = 0;
  let totalPoints = 0;

  scene.traverse((o) => {
    if (!o.visible) return;
    let p = o.parent;
    while (p) {
      if (!p.visible) return;
      p = p.parent;
    }
    if (o.isPoints) {
      const count = Math.min(
        o.geometry?.attributes?.position?.count || 0,
        Number.isFinite(o.geometry?.drawRange?.count) ? o.geometry.drawRange.count : Infinity,
      );
      if (count > 0) {
        visiblePointsDraws += 1;
        totalPoints += count;
      }
      return;
    }
    if (!o.isMesh) return;
    const g = o.geometry;
    const rawCount = g?.index ? g.index.count : (g?.attributes?.position?.count || 0);
    const drawCount = Number.isFinite(g?.drawRange?.count)
      ? Math.min(rawCount, g.drawRange.count)
      : rawCount;
    const triPerInstance = drawCount / 3;
    const instances = o.isInstancedMesh ? o.count : 1;
    if (o.isInstancedMesh && instances === 0) return;
    visibleMeshes += 1;
    const draws = Array.isArray(o.material) ? Math.max(1, g?.groups?.length || 1) : 1;
    visibleDraws += draws;
    if (o.isInstancedMesh) instancedDraws += draws;
    visibleTris += Math.round(triPerInstance * instances);
  });

  const grassInstances = world.grassField?.mesh?.visible ? world.grassField.mesh.count : 0;
  const motePoints = world.ambientMotes?.points?.visible
    ? Math.min(
      world.ambientMotes.points.geometry?.attributes?.position?.count || 0,
      world.ambientMotes.points.geometry?.drawRange?.count ?? 0,
    )
    : 0;

  return {
    visibleMeshes,
    visibleDraws: visibleDraws + visiblePointsDraws,
    visibleMeshDraws: visibleDraws,
    visiblePointsDraws,
    instancedDraws,
    visibleTris,
    grassInstances,
    motePoints,
    totalPoints,
    colliders: world.colliders?.length || 0,
  };
}

export async function measureMapBaseline(mapId, tiers = ['low', 'medium', 'high']) {
  const results = [];
  for (const tier of tiers) {
    const scene = new THREE.Scene();
    const t0 = performance.now();
    const world = withCanvasMock(() => buildMap(mapId, scene, { tier }));
    await world.ready;
    const buildMs = +(performance.now() - t0).toFixed(2);
    world.grassField?.setTier?.(tier);
    world.update?.(0.016, world.playerSpawn || new THREE.Vector3());
    const raw = measureSceneMetrics(scene, world);
    batchStaticMeshes(scene);
    const batched = measureSceneMetrics(scene, world);
    const preset = TIER_PRESETS[tier] || {};
    results.push({
      mapId,
      tier,
      buildMs,
      shadowMode: preset.shadows || 'unknown',
      shadowMap: preset.shadowMap || 0,
      hdri: !!preset.hdri,
      raw,
      batched,
      realDeviceFps: 'BLOCKED_BY_DEVICE',
    });
    world.grassField?.dispose?.();
    world.ambientMotes?.dispose?.();
  }
  return results;
}

export async function runPerfBaseline({
  mapIds = MAPS.map((m) => m.id),
  tiers = ['low', 'medium', 'high'],
} = {}) {
  const entries = [];
  for (const mapId of mapIds) {
    const rows = await measureMapBaseline(mapId, tiers);
    entries.push(...rows);
  }
  return {
    tool: 'tools/perf-baseline.mjs',
    generatedAt: new Date().toISOString(),
    deviceBenchmarkStatus: 'BLOCKED_BY_DEVICE',
    entries,
  };
}

function parseArgs(argv) {
  const out = { json: false, maps: null, tiers: ['low', 'medium', 'high'] };
  for (const arg of argv) {
    if (arg === '--json') out.json = true;
    else if (arg.startsWith('--maps=')) out.maps = arg.slice(7).split(',').map((s) => s.trim()).filter(Boolean);
    else if (arg.startsWith('--tiers=')) out.tiers = arg.slice(8).split(',').map((s) => s.trim()).filter(Boolean);
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const args = parseArgs(process.argv.slice(2));
  const report = await runPerfBaseline({
    mapIds: args.maps || MAPS.map((m) => m.id),
    tiers: args.tiers,
  });
  if (args.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`Perf Baseline (real hardware FPS/frame-time/memory: ${report.deviceBenchmarkStatus})`);
    console.log('map        | tier   | buildMs | rawDraws | batchDraws | batchTris | grass | motes | colliders');
    console.log('-----------+--------+---------+----------+------------+-----------+-------+-------+----------');
    for (const r of report.entries) {
      console.log(
        `${r.mapId.padEnd(10)} | ${r.tier.padEnd(6)} | ${String(r.buildMs).padStart(7)} | ${String(r.raw.visibleDraws).padStart(8)} | ${String(r.batched.visibleDraws).padStart(10)} | ${String(r.batched.visibleTris).padStart(9)} | ${String(r.batched.grassInstances).padStart(5)} | ${String(r.batched.motePoints).padStart(5)} | ${String(r.batched.colliders).padStart(9)}`,
      );
    }
  }
}

// Desktop Node microprobe only: no rendering, not a phone frame-time benchmark.
import * as THREE from 'three';
import { performance } from 'node:perf_hooks';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { ViewModeController } from '../src/player/ThirdPerson.js';
import { rangeColliders, rangeLayout } from '../src/maps/RangeLayout.js';
import { metroColliders, metroLayout } from '../src/maps/MetroLayout.js';
const root = new URL('../', import.meta.url);
const baselineText = execFileSync('git', ['show', 'e5c4545:src/player/ThirdPerson.js'], { cwd: root, encoding: 'utf8' });
const baseline = baselineText.replace(/from '([^']+)'/g, (full, name) => name.startsWith('.') ? `from '${new URL(name, new URL('../src/player/', import.meta.url))}'` : full);
const dir = new URL('../.cache/camera-cpu/', import.meta.url); mkdirSync(dir, { recursive: true });
const baseFile = new URL('baseline.mjs', dir); writeFileSync(baseFile, baseline);
const { ViewModeController: Old } = await import(pathToFileURL(baseFile.pathname));
const rows = [];
for (const [name, boxes, spawn] of [['range', rangeColliders(), rangeLayout().playerSpawn], ['metro', metroColliders(), metroLayout().playerSpawn]]) {
  for (const [version, Controller] of [['baseline-e5c4545', Old], ['current', ViewModeController]]) {
    const v = new Controller('tpp'), eye = new THREE.Vector3(spawn.x, (spawn.y || 0) + 1.7, spawn.z);
    let n = 0; const step = () => { const i = n++; v.update(1 / 60, { eye, yaw: i * .007, pitch: Math.sin(i * .003), colliders: boxes }); };
    for (let i = 0; i < 500; i++) step();
    const samples = [];
    for (let i = 0; i < 500; i++) { const t = performance.now(); for (let j = 0; j < 10; j++) step(); samples.push((performance.now() - t) / 10); }
    samples.sort((a, b) => a - b);
    rows.push({ map: name, version, colliders: boxes.length, samples: 500, updatesPerSample: 10, meanMs: samples.reduce((a, b) => a + b, 0) / samples.length, p95BatchAmortizedMs: samples[Math.floor(samples.length * .95)], maxBatchAmortizedMs: samples.at(-1) });
  }
}
console.log(JSON.stringify({ environment: 'sandbox desktop Node; amortized CPU updates, no renderer/phone/GPU', node: process.version, rows }, null, 2));

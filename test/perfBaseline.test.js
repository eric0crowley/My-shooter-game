import test from 'node:test';
import assert from 'node:assert/strict';
import { runPerfBaseline } from '../tools/perf-baseline.mjs';

test('F3 perf-baseline measures deterministic draws/tris across low/medium/high on atmosphere maps', async () => {
  const report = await runPerfBaseline({
    mapIds: ['island', 'qayen', 'persepolis'],
    tiers: ['low', 'medium', 'high'],
  });
  assert.equal(report.deviceBenchmarkStatus, 'BLOCKED_BY_DEVICE');
  assert.equal(report.entries.length, 9);

  const byKey = new Map(report.entries.map((e) => [`${e.mapId}:${e.tier}`, e]));
  for (const mapId of ['island', 'qayen', 'persepolis']) {
    const low = byKey.get(`${mapId}:low`);
    const med = byKey.get(`${mapId}:medium`);
    const high = byKey.get(`${mapId}:high`);
    assert.ok(low && med && high);
    assert.equal(low.batched.grassInstances, 0, `${mapId} low hides grass`);
    assert.equal(low.batched.motePoints, 0, `${mapId} low hides motes`);
    assert.ok(med.batched.grassInstances > 0, `${mapId} medium enables grass`);
    assert.ok(high.batched.grassInstances >= med.batched.grassInstances, `${mapId} high >= medium grass`);
    assert.equal(med.batched.motePoints, 90, `${mapId} medium has 90 motes`);
    assert.equal(high.batched.motePoints, 180, `${mapId} high has 180 motes`);
    assert.ok(low.batched.visibleDraws <= med.batched.visibleDraws, `${mapId} low draws <= medium`);
    assert.equal(high.realDeviceFps, 'BLOCKED_BY_DEVICE');
  }
});

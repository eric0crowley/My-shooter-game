#!/usr/bin/env node
// PW-01 evidence tool: measure the live HUD in a real browser at several phone viewports.
//
//   CHROMIUM_PATH=/path/to/chromium node tools/pw01-probe.mjs --out docs/evidence/pw01/before
//
// Writes one PNG per viewport plus `index.json` holding every measured box, the hit-test
// routing samples and the conflicts found by `analyse()`. Use the same command with a
// different `--out` for the "after" run so the two JSON files can be diffed.

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  HUD_IDS, FORBIDDEN_OVERLAPS, startDevServer, launchBrowser, openMatch, measureHud, analyse,
} from './hud-geometry.mjs';

const DEFAULT_VIEWPORTS = ['320x568', '360x800', '390x844', '412x915', '640x360', '740x360', '844x390'];

function parseArgs(argv) {
  const args = { out: 'docs/evidence/pw01/run', label: '', viewports: DEFAULT_VIEWPORTS, port: 5391 };
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    const next = argv[i + 1];
    if (key === '--out') { args.out = next; i += 1; }
    else if (key === '--label') { args.label = next; i += 1; }
    else if (key === '--port') { args.port = Number(next); i += 1; }
    else if (key === '--viewports') { args.viewports = next.split(',').filter(Boolean); i += 1; }
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const outDir = path.resolve(process.cwd(), args.out);
  await mkdir(outDir, { recursive: true });

  const server = await startDevServer({ port: args.port });
  const browser = await launchBrowser();
  const report = { label: args.label || path.basename(outDir), url: server.url, pairs: FORBIDDEN_OVERLAPS, viewports: [] };

  try {
    // One context for every viewport: some local Chromium builds run single-process,
    // where a second context cannot be created. A reload re-runs the match boot.
    const context = await browser.newContext({
      viewport: { width: 360, height: 800 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();
    for (const spec of args.viewports) {
      const [w, h] = spec.split('x').map(Number);
      await page.setViewportSize({ width: w, height: h });
      const started = Date.now();
      await openMatch(page, server.url);
      const measurement = await measureHud(page, HUD_IDS);
      measurement.conflicts = analyse(measurement);
      measurement.msToHud = Date.now() - started;
      await page.screenshot({ path: path.join(outDir, `${spec}.png`) });
      report.viewports.push({ spec, ...measurement });
      const { overlaps, hitMisses, tooSmall } = measurement.conflicts;
      console.log(`${spec}: overlaps=${overlaps.length} hitMisses=${hitMisses.length} tooSmall=${tooSmall.length}`);
      for (const o of overlaps) console.log(`  overlap ${o.a} x ${o.b} = ${o.area} px²`);
      for (const m of hitMisses) console.log(`  hit ${m.id}.${m.where} -> ${m.found}`);
      for (const s of tooSmall) console.log(`  small ${s.id} ${s.w}x${s.h}`);
    }
    await context.close();
  } finally {
    await browser.close();
    await server.close();
  }

  report.finishedAt = new Date().toISOString();
  await writeFile(path.join(outDir, 'index.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(`\nwrote ${path.join(args.out, 'index.json')} + ${report.viewports.length} screenshots`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

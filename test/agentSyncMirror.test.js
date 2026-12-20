// TASK-INFRA-01 — guards the Drive ⇄ GitHub agent-sync mirror.
//
// These tests keep the mirror honest in CI without touching the workflow file: they run the same
// checker a session must run before a handover, and they assert the invariants the mirror promises
// (reports present, manifest complete, no binary or secret smuggled in).
//
// What they do NOT do: they never compare against Google Drive. Byte fidelity to Drive is checked by
// the session that copies a file, and is recorded in docs/agent-sync/SYNC-MANIFEST.md.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const MIRROR = join(ROOT, 'docs', 'agent-sync');

test('agent-sync mirror passes its own gate', () => {
  const out = execFileSync('node', [join(ROOT, 'tools', 'check-agent-sync.mjs')], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  assert.match(out, /PASS — mirror structure, manifest, byte counts, secret scan and provenance/);
});

test('every category folder exists and explains itself', () => {
  const categories = [
    '00-PROTOCOL',
    '01-ENGINEERING-REPORTS',
    '02-REVIEW-REPORTS',
    '03-AGENT-DISCUSSION',
    '04-TASK-BOARD',
    '05-DECISIONS-HISTORY',
    '06-HANDOVERS',
    '07-EVIDENCE',
  ];
  for (const category of categories) {
    assert.ok(existsSync(join(MIRROR, category, 'README.md')), `${category}/README.md is missing`);
  }
  for (const top of ['README.md', 'INVENTORY.md', 'SYNC-MANIFEST.md']) {
    assert.ok(existsSync(join(MIRROR, top)), `${top} is missing`);
  }
});

test('the manifest records every report Drive held at the snapshot, with a Drive id and a size', () => {
  const manifest = readFileSync(join(MIRROR, 'SYNC-MANIFEST.md'), 'utf8');
  const reports = [
    'ENG-RPT-20261220-01-baseline-audit-c888484.md',
    'ENG-RPT-20261220-02-eng01-touch-targets-94ae5f6.md',
    'ENG-RPT-20261220-03-eng02-pause-and-toggle-emote-373e4d6.md',
    'XP-ENTRY-ENG-LEAD-01-20261220.md',
    'QA-REVIEW-20261220-01-engineering-cross-review.md',
    'QA-REVIEW-20261220-02-ENG-01-VERIFICATION.md',
    'QA-02-STATE-20261220.md',
    'QA-03-STATE.md',
    'XP-REPORT-QA-03.md',
    'STATE.md',
  ];
  for (const name of reports) {
    const line = manifest
      .split('\n')
      .find((l) => l.startsWith('|') && l.includes(`\`${name}\``) && l.includes('FULL'));
    assert.ok(line, `${name} is not recorded as a FULL copy in SYNC-MANIFEST.md`);
    assert.match(line, /[A-Za-z0-9_-]{20,}/, `${name} has no Drive id`);
    assert.match(line, /\d[\d,]*\s*\|\s*\d[\d,]*\s*\|/, `${name} has no byte columns`);
  }
});

test('the snapshot date and base commit are stated, not implied', () => {
  const manifest = readFileSync(join(MIRROR, 'SYNC-MANIFEST.md'), 'utf8');
  assert.match(manifest, /First snapshot\*\*\s*\|\s*\*\*2026-12-20\*\*/);
  assert.match(manifest, /Base commit of the snapshot\*\*\s*\|\s*`[0-9a-f]{40}`/);
  assert.match(manifest, /Repository visibility\*\*\s*\|\s*\*\*public\*\*/);
});

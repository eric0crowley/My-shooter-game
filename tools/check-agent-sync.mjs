#!/usr/bin/env node
/**
 * check-agent-sync.mjs — mechanical gate for the Drive ⇄ GitHub agent-sync mirror.
 *
 * TASK-INFRA-01. Read-only. Fails (exit 1) when the mirror disagrees with its own manifest, when a
 * file that must be byte-identical is not, or when anything that must never be published appears
 * under docs/agent-sync/.
 *
 * Checks
 *   1. Structure   — the eight category folders, README.md, INVENTORY.md and SYNC-MANIFEST.md exist,
 *                    and every category folder carries a README.md.
 *   2. Manifest    — every row of SYNC-MANIFEST.md §1 marked FULL resolves to a real file whose byte
 *                    count equals both the source size recorded and the file on disk; the count of
 *                    FULL rows equals the number of copied report files.
 *   3. Fidelity    — a copied file is never empty, never contains CRLF-normalised drift of an obvious
 *                    kind (NUL bytes, replacement characters), and never carries a mirror banner that
 *                    would falsify "copied verbatim".
 *   4. Secrets     — high-confidence credential patterns are rejected anywhere under docs/agent-sync/.
 *   5. Binaries    — forbidden extensions and oversize files are rejected.
 *   6. Provenance  — the base commit recorded in the manifest exists in this repository.
 *
 * Usage: node tools/check-agent-sync.mjs [--verbose]
 */

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, relative, extname } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const BASE = 'docs/agent-sync';
const verbose = process.argv.includes('--verbose');

const CATEGORIES = [
  '00-PROTOCOL',
  '01-ENGINEERING-REPORTS',
  '02-REVIEW-REPORTS',
  '03-AGENT-DISCUSSION',
  '04-TASK-BOARD',
  '05-DECISIONS-HISTORY',
  '06-HANDOVERS',
  '07-EVIDENCE',
];

const REQUIRED_TOP = ['README.md', 'INVENTORY.md', 'SYNC-MANIFEST.md'];

const FORBIDDEN_EXT = new Set([
  '.zip', '.bundle', '.patch', '.apk', '.aab', '.jar', '.keystore', '.jks', '.p12', '.pfx',
  '.env', '.so', '.dylib', '.dll', '.glb', '.png', '.jpg', '.jpeg', '.webp', '.mp3', '.wav',
]);

const MAX_BYTES = 512 * 1024;

const SECRET_PATTERNS = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'PEM private key block'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'AWS access key id'],
  [/\bASIA[0-9A-Z]{16}\b/, 'AWS temporary access key id'],
  [/\bgh[pousr]_[A-Za-z0-9]{36,}\b/, 'GitHub token'],
  [/\bxox[baprs]-[A-Za-z0-9-]{10,}\b/, 'Slack token'],
  [/\bAIza[0-9A-Za-z_-]{35}\b/, 'Google API key'],
  [/\bsk-(?:live|test)-[A-Za-z0-9]{16,}\b/, 'Stripe secret key'],
  [/\bAKIAIOSFODNN7EXAMPLE\b/, 'AWS example key'],
  [/\bglpat-[A-Za-z0-9_-]{20,}\b/, 'GitLab token'],
];

const failures = [];
const notes = [];
const fail = (msg) => failures.push(msg);
const note = (msg) => {
  notes.push(msg);
  if (verbose) console.log(`  · ${msg}`);
};

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

// ---------------------------------------------------------------- 1. structure
console.log('1. structure');
if (!existsSync(join(ROOT, BASE))) {
  console.error(`FAIL: ${BASE} does not exist`);
  process.exit(1);
}
for (const rel of REQUIRED_TOP) {
  if (!existsSync(join(ROOT, BASE, rel))) fail(`missing ${BASE}/${rel}`);
}
for (const cat of CATEGORIES) {
  const dir = join(ROOT, BASE, cat);
  if (!existsSync(dir) || !statSync(dir).isDirectory()) {
    fail(`missing category folder ${BASE}/${cat}`);
    continue;
  }
  if (!existsSync(join(dir, 'README.md'))) fail(`missing ${BASE}/${cat}/README.md`);
}

// ---------------------------------------------------------------- 2. manifest
console.log('2. manifest ⇄ filesystem');
const manifestPath = join(ROOT, BASE, 'SYNC-MANIFEST.md');
const manifest = existsSync(manifestPath) ? readFileSync(manifestPath, 'utf8') : '';
if (!manifest) fail('cannot read SYNC-MANIFEST.md');

const fullRows = [];
for (const line of manifest.split('\n')) {
  if (!line.startsWith('|')) continue;
  const cells = line
    .split('|')
    .slice(1, -1)
    .map((c) => c.replace(/`/g, '').trim());
  if (cells.length < 10) continue;
  const [num, source, driveId, localDir, taskId, reportDate, mode, srcBytes, localBytes] = cells;
  if (mode !== 'FULL') continue;
  fullRows.push({ num, source, driveId, localDir, taskId, reportDate, srcBytes, localBytes });
}

if (fullRows.length === 0) fail('SYNC-MANIFEST.md §1 has no FULL rows to verify');

const fullSet = new Set();
for (const row of fullRows) {
  const localRel = join(BASE, row.localDir.replace(/\/$/, ''), row.source);
  fullSet.add(localRel);
  const abs = join(ROOT, localRel);
  if (!existsSync(abs)) {
    fail(`manifest row ${row.num}: ${localRel} does not exist`);
    continue;
  }
  const bytes = statSync(abs).size;
  const srcBytes = Number(row.srcBytes.replace(/,/g, ''));
  const localBytes = Number(row.localBytes.replace(/,/g, ''));
  if (Number.isNaN(srcBytes) || Number.isNaN(localBytes)) {
    fail(`manifest row ${row.num}: byte columns are not numeric`);
    continue;
  }
  if (bytes !== srcBytes) {
    fail(`manifest row ${row.num}: ${localRel} is ${bytes} B, source recorded as ${row.srcBytes} B`);
  }
  if (bytes !== localBytes) {
    fail(`manifest row ${row.num}: ${localRel} is ${bytes} B, local column says ${row.localBytes} B`);
  }
  if (bytes === 0) fail(`manifest row ${row.num}: ${localRel} is empty`);
  if (!/^[A-Za-z0-9_-]{20,}$/.test(row.driveId.replace(/`/g, ''))) {
    fail(`manifest row ${row.num}: Drive id "${row.driveId}" is not a plausible Drive file id`);
  }
  if (!/^2026-\d{2}-\d{2}$/.test(row.reportDate)) {
    fail(`manifest row ${row.num}: report date "${row.reportDate}" is not ISO`);
  }
  note(`${localRel} — ${bytes} B ok`);
}

const manifestFullCount = Number((manifest.match(/\|\s*\*\*(\d+)\*\*\s*\|\s*$|\*\*(\d+)\*\*\s*\|\s*$/m) || [])[1] || NaN);
if (Number.isFinite(manifestFullCount) && manifestFullCount !== fullRows.length) {
  fail(`manifest claims ${manifestFullCount} full copies but lists ${fullRows.length}`);
}
if (notes.length !== fullRows.length) fail('some FULL rows were not verified');

// ---------------------------------------------------------------- 3–5. content
console.log('3. content, secrets and binaries');
const files = walk(join(ROOT, BASE));
let textFiles = 0;
for (const abs of files) {
  const rel = relative(ROOT, abs);
  const size = statSync(abs).size;
  const ext = extname(abs).toLowerCase();

  if (FORBIDDEN_EXT.has(ext)) fail(`${rel}: forbidden extension ${ext}`);
  if (size > MAX_BYTES) fail(`${rel}: ${size} B exceeds the ${MAX_BYTES} B mirror limit`);

  const buf = readFileSync(abs);
  if (buf.includes(0)) {
    fail(`${rel}: contains NUL bytes (binary content)`);
    continue;
  }
  const text = buf.toString('utf8');
  textFiles++;

  if (text.includes('\uFFFD')) fail(`${rel}: contains U+FFFD — encoding damage from a copy`);
  for (const [re, label] of SECRET_PATTERNS) {
    if (re.test(text)) fail(`${rel}: looks like it contains a ${label}`);
  }
  if (fullSet.has(rel) && /^>\s*\*\*Mirrored copy/m.test(text)) {
    fail(`${rel}: carries a mirror banner — copied reports must stay verbatim`);
  }
}

// ---------------------------------------------------------------- 6. provenance
console.log('4. provenance');
const baseSha = (manifest.match(/Base commit of the snapshot\*\*\s*\|\s*`([0-9a-f]{40})`/) || [])[1];
if (!baseSha) fail('SYNC-MANIFEST.md does not record a 40-hex base commit');
else {
  try {
    execFileSync('git', ['cat-file', '-e', `${baseSha}^{commit}`], { cwd: ROOT, stdio: 'pipe' });
    note(`base commit ${baseSha.slice(0, 7)} exists`);
  } catch {
    fail(`base commit ${baseSha} is not present in this repository`);
  }
}

// ---------------------------------------------------------------- verdict
console.log(`\nfiles scanned: ${files.length} (${textFiles} text, ${fullRows.length} full copies)`);
if (failures.length) {
  console.error(`\nFAIL — ${failures.length} problem(s):`);
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}
console.log('PASS — mirror structure, manifest, byte counts, secret scan and provenance all agree.');

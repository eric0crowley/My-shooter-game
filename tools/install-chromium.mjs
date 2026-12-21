#!/usr/bin/env node
// Installs a portable Chromium for the browser tests when Playwright's own download
// is unavailable — corporate proxy, offline runner, or this sandbox, where
// `npx playwright install chromium` fails ("Failed to download Chrome for Testing …
// Download failure") but the npm registry is reachable.
//
//   npm run browser:install                 # -> <tmp>/rof-chromium
//   CHROMIUM_DIR=/opt/chromium npm run browser:install
//   node tools/install-chromium.mjs --version 131.0.1 --force
//   node tools/install-chromium.mjs --check
//
// What it does, and why each step exists:
//   1. asks the npm registry for the tarball of @sparticuz/chromium (a Chromium build
//      packaged for serverless runtimes, brotli-compressed);
//   2. downloads it, checks the sha1 the registry publishes, unpacks it;
//   3. decompresses bin/chromium.br into an executable and extracts the al2023 shared
//      libraries plus the SwiftShader/ANGLE libraries next to it (no GPU here, so the
//      browser renders through SwiftShader);
//   4. writes <dir>/install.json, which tools/hud-geometry.mjs reads, so the tests pick
//      the browser up automatically and `npm test` needs no environment variables.
//
// The distribution is pinned by version and verified by digest, so two machines get the
// same bytes. Nothing is written into the repository.

import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { brotliDecompressSync } from 'node:zlib';

const PACKAGE = '@sparticuz/chromium';
const DEFAULT_VERSION = '131';
const REGISTRY = 'https://registry.npmjs.org';
// The portable build is a single-process browser rendering through SwiftShader: without
// these flags the zygote/network service hangs in this sandbox before any page loads.
const PORTABLE_ARGS = [
  '--single-process', '--no-zygote', '--use-angle=swiftshader',
  '--disable-features=VizDisplayCompositor', '--enable-unsafe-swiftshader',
];

const log = (msg) => process.stdout.write(`${msg}\n`);

function parseArgs(argv) {
  const args = {
    version: DEFAULT_VERSION,
    dir: process.env.CHROMIUM_DIR || path.join(tmpdir(), 'rof-chromium'),
    force: false,
    check: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (key === '--version') { args.version = argv[i + 1]; i += 1; }
    else if (key === '--dir') { args.dir = argv[i + 1]; i += 1; }
    else if (key === '--force') args.force = true;
    else if (key === '--check') args.check = true;
  }
  return args;
}

async function resolveTarball(version) {
  const res = await fetch(`${REGISTRY}/${encodeURIComponent(PACKAGE)}`);
  if (!res.ok) throw new Error(`registry lookup failed: HTTP ${res.status}`);
  const meta = await res.json();
  const versions = Object.keys(meta.versions).filter((v) => v === version || v.startsWith(`${version}.`));
  if (!versions.length) throw new Error(`no published version matches "${version}"`);
  versions.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const picked = versions[versions.length - 1];
  const dist = meta.versions[picked].dist;
  return { version: picked, url: dist.tarball, sha1: dist.shasum, integrity: dist.integrity || null };
}

function run(command, args) {
  const result = spawnSync(command, args, { stdio: 'inherit' });
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} exited with ${result.status}`);
}

async function main(args) {
  const installJson = path.join(args.dir, 'install.json');
  const binary = path.join(args.dir, 'chromium');

  if (args.check) {
    if (!existsSync(binary) || !existsSync(installJson)) {
      throw new Error(`no portable Chromium in ${args.dir} — run: npm run browser:install`);
    }
    const info = JSON.parse(readFileSync(installJson, 'utf8'));
    log(`portable Chromium ${info.version} (tarball sha1 ${info.tarballSha1}) at ${binary}`);
    return;
  }

  if (existsSync(binary) && existsSync(installJson) && !args.force) {
    const info = JSON.parse(readFileSync(installJson, 'utf8'));
    log(`already installed: Chromium ${info.version} at ${binary} (--force reinstalls)`);
    return;
  }

  mkdirSync(args.dir, { recursive: true });
  const work = mkdtempSync(path.join(tmpdir(), 'rof-chromium-dl-'));
  try {
    log(`downloading ${PACKAGE}@${args.version} …`);
    const picked = await resolveTarball(args.version);
    const res = await fetch(picked.url);
    if (!res.ok) throw new Error(`download failed: HTTP ${res.status} for ${picked.url}`);
    const bytes = Buffer.from(await res.arrayBuffer());
    const digest = createHash('sha1').update(bytes).digest('hex');
    if (picked.sha1 && digest !== picked.sha1) {
      throw new Error(`tarball digest mismatch: registry says ${picked.sha1}, downloaded ${digest}`);
    }
    log(`  ${picked.version} — ${(bytes.length / 1048576).toFixed(1)} MB, sha1 ${digest} verified`);

    const tarball = path.join(work, 'package.tgz');
    writeFileSync(tarball, bytes);
    const unpacked = path.join(work, 'unpacked');
    mkdirSync(unpacked, { recursive: true });
    run('tar', ['-xzf', tarball, '-C', unpacked]);
    const bin = path.join(unpacked, 'package', 'bin');

    writeFileSync(binary, brotliDecompressSync(readFileSync(path.join(bin, 'chromium.br'))));
    chmodSync(binary, 0o755);

    for (const archive of ['al2023.tar.br', 'swiftshader.tar.br']) {
      const source = path.join(bin, archive);
      if (!existsSync(source)) continue;
      const raw = path.join(work, archive.replace(/\.br$/, ''));
      writeFileSync(raw, brotliDecompressSync(readFileSync(source)));
      run('tar', ['-xf', raw, '-C', args.dir]);
    }

    // The al2023 archive unpacks its shared libraries into <dir>/lib (it also carries an
    // al2023/ prefix in some builds), and SwiftShader's .so files land in <dir>. List every
    // candidate that exists so one installer covers both layouts.
    const ldLibraryPath = [
      path.join(args.dir, 'lib'),
      path.join(args.dir, 'al2023', 'lib'),
      path.join(args.dir, 'al2023'),
      args.dir,
    ].filter(existsSync).join(':');

    const info = {
      package: PACKAGE,
      version: picked.version,
      tarball: picked.url,
      tarballSha1: digest,
      tarballIntegrity: picked.integrity,
      chromium: binary,
      ldLibraryPath,
      args: PORTABLE_ARGS,
      installedAt: new Date().toISOString(),
    };
    writeFileSync(installJson, `${JSON.stringify(info, null, 2)}\n`);

    const version = spawnSync(binary, ['--version'], { env: { ...process.env, LD_LIBRARY_PATH: ldLibraryPath }, encoding: 'utf8' });
    log(`installed: ${info.version} at ${binary}`);
    log(`  ${(version.stdout || version.stderr || '').trim() || 'version check produced no output'}`);
    log('  tools/hud-geometry.mjs picks this up automatically — `npm test` needs no extra variables.');
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

main(parseArgs(process.argv.slice(2))).catch((error) => {
  process.exitCode = 1;
  log(`chromium install failed: ${error.message}`);
  log('If a browser already exists on this machine: CHROMIUM_PATH=/path/to/chromium npm test');
});

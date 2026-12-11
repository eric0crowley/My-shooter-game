// v1.9.6 — packaging hygiene and a payload budget.
//
// The APK is 62 MB and the request is to bring it down, but the first step is to stop it
// growing while the real diet (re-encoding 46 MB of GLB) waits for a version where it can be
// checked on a phone. Two things are cheap to guarantee now:
//   1. the app no longer ships with Android cloud backup on (progress lives in localStorage);
//   2. public/ has a cap, so an unoptimised asset cannot slip in unnoticed.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = p => readFileSync(root + p, 'utf8');

test('Android cloud backup is off (progress is local, and a restore would fork a save)', () => {
  const manifest = read('android/app/src/main/AndroidManifest.xml');
  assert.match(manifest, /android:allowBackup="false"/);
  assert.match(manifest, /android:fullBackupContent="false"/);
  assert.equal(/android:allowBackup="true"/.test(manifest), false);
  // The manifest still needs to be a single application element, not two.
  assert.equal((manifest.match(/<application\b/g) || []).length, 1);
  assert.match(manifest, /<uses-permission android:name="android\.permission\.INTERNET" \/>/);
});

function dirStats(dir) {
  let bytes = 0, files = 0, biggest = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) { const s = dirStats(p); bytes += s.bytes; files += s.files; biggest.push(...s.biggest); }
    else if (entry.isFile()) { const size = statSync(p).size; bytes += size; files++; biggest.push([size, p.slice(root.length)]); }
  }
  biggest.sort((a, b) => b[0] - a[0]);
  return { bytes, files, biggest: biggest.slice(0, 5) };
}

test('the shipped payload stays inside its budget', () => {
  const { bytes, files } = dirStats(path.join(root, 'public'));
  const mb = bytes / 1048576;
  // v1.9.45 adds the three requested, Meshopt-compressed test characters (7.0 MB total).
  // Measured payload is 80.71 MB in 383 files; keep a small, explicit headroom for packaging
  // noise without allowing another large unreviewed asset to slip in (docs/PAYLOAD-FA.md).
  assert.ok(mb < 81.5, `public/ is ${mb.toFixed(2)} MB (budget 81.5)`);
  assert.ok(files < 400, `public/ has ${files} files (budget 400)`);
  assert.ok(mb > 60, 'the scan actually walked the payload');
});

test('the texture pipeline output is still what the loader expects', () => {
  // tools/build-textures.py writes <id>/<size>/{diff,nor,arm}.ktx2 at 512 and 1024.
  const manifest = JSON.parse(read('public/textures/manifest.json'));
  const sets = Object.keys(manifest.sets || manifest);
  assert.ok(sets.length >= 6, `manifest lists ${sets.length} texture sets`);
  for (const size of ['512', '1024']) {
    for (const id of sets) {
      for (const map of ['diff', 'nor', 'arm']) {
        const file = `public/textures/${id}/${size}/${map}.ktx2`;
        assert.ok(statSync(path.join(root, file)).size > 1024, `${file} exists and is not empty`);
      }
    }
  }
});

test('the KTX2 files stay Basis-compressed (a raw RGBA bake here would multiply the APK)', () => {
  for (const id of ['sand', 'concrete', 'plaster']) {
    const buf = readFileSync(path.join(root, `public/textures/${id}/1024/diff.ktx2`));
    assert.equal(buf.subarray(0, 12).toString('hex'), 'ab4b5458203230bb0d0a1a0a', `${id} is a KTX2 container`);
    // supercompressionScheme 1 = BasisLZ/ETC1S (colour), 2 = UASTC+zstd (normal maps)
    const scheme = buf.readUInt32LE(12 + 8 * 4);
    assert.ok(scheme === 1 || scheme === 2, `${id}/diff uses Basis supercompression, not raw (scheme ${scheme})`);
  }
});

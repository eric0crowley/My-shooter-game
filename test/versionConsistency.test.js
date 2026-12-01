// v1.8.4 — the version string must be the same everywhere.
//
// A tester found the menu showing "v1.8.3-test36" while the APK manifest said 1.8.4-test37: the web
// label was a hard-coded string in index.html and nobody updated it. version.json is now the single
// source of truth (vite.config.js and android/app/build.gradle both read it), and this test fails as
// soon as any copy drifts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { versionLabel, APP_VERSION, APP_BUILD } from '../src/version.js';
import { testFiles } from '../tools/run-tests.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const version = JSON.parse(read('version.json'));
const pkg = JSON.parse(read('package.json'));
const buildGradle = read('android/app/build.gradle');
const viteConfig = read('vite.config.js');
const indexHtml = read('index.html');

test('version.json agrees with package.json', () => {
  assert.equal(version.version, pkg.version, 'bump version.json and package.json together');
  assert.ok(Number.isInteger(version.androidVersionCode) && version.androidVersionCode > 0);
});

test('the Android build takes its version from version.json, not from literals', () => {
  assert.match(buildGradle, /versionCode appVersion\.androidVersionCode/, 'versionCode must be read from version.json');
  assert.match(buildGradle, /versionName "\$\{appVersion\.version\}-test\$\{appVersion\.androidVersionCode\}"/);
  assert.doesNotMatch(buildGradle, /versionName\s+"\d+\.\d+\.\d+-test\d+"/, 'no hard-coded versionName');
  assert.match(buildGradle, /version\.json/, 'build.gradle must say where the version comes from');
});

test('the web build exposes the same version through vite define', () => {
  assert.match(viteConfig, /__APP_VERSION__: JSON\.stringify\(version\.version\)/);
  assert.match(viteConfig, /__APP_BUILD__: JSON\.stringify\(version\.androidVersionCode\)/);
});

test('the static menu label matches the real version', () => {
  const label = versionLabel(version.version, version.androidVersionCode);
  assert.equal(label, `v${version.version}-test${version.androidVersionCode}`);
  const match = indexHtml.match(/<span class="brand-version">([^<]*)<\/span>/);
  assert.ok(match, 'the menu must keep a brand-version span as the pre-JS fallback');
  assert.equal(match[1], label, 'index.html fallback drifted from version.json');
});

test('no stale version strings are left in the shipped sources', () => {
  const stale = /(v?1\.8\.[0-3]|test3[0-6])\b/;
  for (const file of ['index.html', 'src/version.js', 'src/main.js']) {
    const text = read(file);
    const hit = text.split('\n').findIndex(line => stale.test(line) && !line.includes('v1.8.3-test36'));
    assert.equal(hit, -1, `${file} still mentions an old version: ${text.split('\n')[hit]?.trim()}`);
  }
});

test('versionLabel degrades safely when the build defines are missing', () => {
  assert.equal(versionLabel('1.2.3', 9), 'v1.2.3-test9');
  assert.equal(versionLabel('1.2.3', 0), 'v1.2.3');
  assert.equal(versionLabel(''), '');
  // imported directly by node: no define, so the module reports nothing rather than "vundefined"
  assert.equal(APP_VERSION, '');
  assert.equal(APP_BUILD, 0);
});

test('the test runner finds every test file without a shell glob', () => {
  const files = testFiles();
  assert.ok(files.length > 100, `expected the whole suite, found ${files.length}`);
  assert.ok(files.every(f => f.endsWith('.test.js')));
  assert.ok(files.some(f => f.endsWith('versionConsistency.test.js')), 'the runner must include this file');
});

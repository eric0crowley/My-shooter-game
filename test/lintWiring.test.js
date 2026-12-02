// v1.9.5 — lint is part of the contract now.
// The 1.9.1/1.9.4 audits kept finding the same class of problem by hand: an identifier
// that no longer exists, a duplicated object key, code after a return. ESLint in CI is
// only worth it if it cannot silently fall off, so these tests pin the wiring.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = p => readFileSync(root + p, 'utf8');
const pkg = JSON.parse(read('package.json'));
const workflow = read('.github/workflows/android-debug-apk.yml');

test('npm run lint exists and points at eslint', () => {
  assert.equal(pkg.scripts.lint, 'eslint .');
  assert.ok(pkg.devDependencies.eslint || (pkg.devDependencies && pkg.devDependencies['@eslint/js']), 'eslint is a dev dependency');
});

test('CI lints before it tests, in the job that gates the APK', () => {
  const job = workflow.slice(workflow.indexOf('test-and-build:'), workflow.indexOf('build-debug-apk:'));
  const lintAt = job.indexOf('npm run lint');
  const testAt = job.indexOf('npm test');
  assert.ok(lintAt > 0, 'the test job runs the linter');
  assert.ok(testAt > lintAt, 'lint runs before the test suite');
  assert.match(workflow, /build-debug-apk:[\s\S]*needs: test-and-build/, 'the APK still waits on that job');
});

test('the config is a bug net, not a formatting pass', () => {
  assert.ok(existsSync(root + 'eslint.config.js'));
  const config = read('eslint.config.js');
  for (const rule of ['no-undef', 'no-dupe-keys', 'no-unreachable', 'no-fallthrough', 'no-self-assign', 'no-unsafe-optional-chaining']) {
    assert.match(config, new RegExp(`'${rule}': 'error'`), `${rule} must be an error`);
  }
  // Style rules that would produce hundreds of non-bug diffs are deliberately absent.
  for (const rule of ['indent', 'quotes', 'semi', 'max-len']) {
    assert.equal(new RegExp(`'${rule}':`).test(config), false, `${rule} has no place here`);
  }
});

test('the off-limits viewmodel files are still type-checked, just not for unused vars', () => {
  const config = read('eslint.config.js');
  assert.match(config, /files: \['src\/player\/ViewArms\.js', 'src\/player\/SkinViewArms\.js', 'tools\/viewmodel-render\.mjs'\]/);
  const block = config.slice(config.indexOf("files: ['src/player/ViewArms.js'"));
  const body = block.slice(0, block.indexOf('},'));
  assert.match(body, /'no-unused-vars': 'off'/);
  assert.equal(/no-undef/.test(body), false, 'no-undef still applies to them');
});

test('the undefined identifiers ESLint forced us to declare are the guarded ones', () => {
  // __APP_VERSION__ / __APP_BUILD__ come from vite `define`; Buffer is the Node fallback
  // behind `typeof btoa === 'function'`. All three must stay declared, or lint goes red.
  const config = read('eslint.config.js');
  for (const name of ['__APP_VERSION__', '__APP_BUILD__', 'Buffer']) {
    assert.match(config, new RegExp(`${name}: 'readonly'`), `${name} must stay declared`);
  }
  assert.match(read('src/version.js'), /typeof __APP_VERSION__ !== 'undefined'/);
  assert.match(read('src/progression/Gunsmith.js'), /typeof btoa === 'function' \? btoa/);
});

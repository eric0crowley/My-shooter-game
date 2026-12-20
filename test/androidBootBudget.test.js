import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const source = fs.readFileSync(new URL('../android/app/src/androidTest/java/com/rageoffight/game/GameBootTest.java', import.meta.url), 'utf8');

test('C29 WebView QA allows a slow shader compile instead of failing the build', () => {
  // Two red runs (50510877201, 50598482710) died on "No WebView response", not on a
  // wrong screen: the callback sat behind SwiftShader shader compilation, which was
  // measured at ~15.3 s of first-world-render time on the emulator.
  const poll = Number(source.match(/result\.poll\((\d+), TimeUnit\.SECONDS\)/)?.[1]);
  assert.ok(poll >= 40, `evaluate poll budget is ${poll}s`);
  const deadline = Number(source.match(/deadline = started \+ (\d+);/)?.[1]);
  assert.ok(deadline >= 120000, `await deadline is ${deadline}ms`);
  assert.match(source, /Still waiting: .*elapsed/, 'the test logs how long it has been waiting');
});

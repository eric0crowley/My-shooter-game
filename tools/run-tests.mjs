// v1.8.4 — portable test runner.
//
// `node --test "test/**/*.test.js"` relies on the test runner expanding the glob itself, which only
// exists on newer Node (a tester on Node 20 got "could not find" and had to run every file by hand).
// This walks test/ and hands node an explicit file list, so the command works on Node 18/20/22.
import { readdirSync, statSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

/** Every *.test.js under dir, recursively, sorted for a stable order. */
export function testFiles(dir = join(root, 'test')) {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...testFiles(full));
    else if (name.endsWith('.test.js')) out.push(full);
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const files = testFiles();
  if (!files.length) { console.error('no test files found under test/'); process.exit(1); }
  const args = ['--test', ...process.argv.slice(2), ...files];
  const child = spawn(process.execPath, args, { stdio: 'inherit', cwd: root });
  child.on('exit', (code, signal) => process.exit(signal ? 1 : code ?? 1));
  void relative;
}

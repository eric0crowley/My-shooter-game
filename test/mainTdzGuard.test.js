import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const MAIN_PATH = path.resolve(process.cwd(), 'src/main.js');

test('main.js initializes preferenceStorage and preferences before any top-level consumer', () => {
  const src = fs.readFileSync(MAIN_PATH, 'utf8');
  const prefStorageDecl = src.search(/\blet\s+preferenceStorage\s*=/);
  const prefsDecl = src.search(/\bconst\s+preferences\s*=\s*loadSettings\s*\(/);
  assert.ok(prefStorageDecl >= 0, 'preferenceStorage declaration must exist');
  assert.ok(prefsDecl > prefStorageDecl, 'preferences must be declared after preferenceStorage');

  const earlyUses = [
    src.indexOf('weapon.onConfigSync()'),
    src.indexOf('loadSavedRelayUrl(preferenceStorage)'),
    src.indexOf('bindRelayUrlInput(document, preferenceStorage'),
    src.indexOf('new Weapon('),
  ];
  for (const idx of earlyUses) {
    assert.ok(idx > prefsDecl, `top-level consumer at offset ${idx} must follow preferences declaration (${prefsDecl})`);
  }
});

test('main.js executes initial top-level updateHud() only after zombieSession and UI handles are declared', () => {
  const src = fs.readFileSync(MAIN_PATH, 'utf8');
  const zombieSessionDecl = src.search(/\bconst\s+zombieSession\s*=\s*createZombieSessionController\s*\(/);
  const startScreenDecl = src.search(/\bconst\s+startScreen\s*=\s*document\.getElementById/);
  assert.ok(zombieSessionDecl >= 0, 'zombieSession declaration must exist');
  assert.ok(startScreenDecl >= 0, 'startScreen declaration must exist');

  // Every standalone top-level `updateHud();` call (at column 0) must come after zombieSession.
  const lines = src.split('\n');
  const zombieLine = src.slice(0, zombieSessionDecl).split('\n').length;
  const startScreenLine = src.slice(0, startScreenDecl).split('\n').length;
  lines.forEach((line, i) => {
    if (line === 'updateHud();') {
      const lineNo = i + 1;
      assert.ok(
        lineNo > zombieLine && lineNo > startScreenLine,
        `top-level updateHud() at line ${lineNo} precedes zombieSession (${zombieLine}) or startScreen (${startScreenLine})`,
      );
    }
  });
});

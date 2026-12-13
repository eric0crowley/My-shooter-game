import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findEnemyFromObject } from '../src/player/Weapon.js';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function assertPackagedFile(rel) {
  const file = resolve(projectRoot, 'public', rel);
  assert.ok(existsSync(file), `missing replacement asset: public/${rel}`);
  assert.ok(statSync(file).size > 0, `replacement asset is empty: public/${rel}`);
}

test('weapon ray hits find an enemy through nested model group hierarchy', () => {
  const enemy = { takeDamage() {} };
  const enemyRoot = { userData: { enemy }, parent: null };
  const importedObjRoot = { userData: {}, parent: enemyRoot };
  const importedMesh = { userData: { part: 'body' }, parent: importedObjRoot };
  assert.equal(findEnemyFromObject(importedMesh), enemy);
  assert.equal(findEnemyFromObject({ userData: {}, parent: null }), null);
});

test('public/recovered/ legacy asset pack has been retired from the shipped payload', () => {
  assert.equal(existsSync(resolve(projectRoot, 'public/recovered')), false, 'public/recovered/ should be deleted');
  const enemyMgr = readFileSync(resolve(projectRoot, 'src/ai/EnemyManager.js'), 'utf8');
  assert.equal(enemyMgr.includes('this.loadRecoveredZombieModel()'), false);
  assert.equal(enemyMgr.includes('this.loadRealZombie()'), false);
  const sfx = readFileSync(resolve(projectRoot, 'src/audio/SoundEffects.js'), 'utf8');
  assert.equal(sfx.includes('RECOVERED_AUDIO_ASSETS'), false);
  const rec = readFileSync(resolve(projectRoot, 'src/characters/recoveredAssets.js'), 'utf8');
  assert.equal(rec.includes('/recovered/'), false);
});

test('replacement CC0, OpenStrike, Dustline, and Rodin zombie/operator assets are packaged', () => {
  const activeAssets = [
    'openstrike/weapons/carbine.glb',
    'openstrike/weapons/shotgun.glb',
    'third-party/cc0-guns/ak47.glb',
    'third-party/cc0-guns/m4a1.glb',
    'third-party/cc0-guns/makarov.glb',
    'third-party/cc0-guns/shotgun.glb',
    'third-party/cc0-guns/sniper.glb',
    'third-party/cc0-guns/bot_rifle.glb',
    'third-party/dustline/view_deagle.glb',
    'assets/characters/walker/model.glb',
    'assets/characters/screamer/model.glb',
    'assets/characters/mutant/model.glb',
    'assets/characters/spitter/model.glb',
    'assets/characters/tank/model.glb',
    'assets/characters/kaveh/model.glb',
    'third-party/quaternius/zombie_a.glb',
    'third-party/quaternius/zombie_b.glb',
    'third-party/quaternius/zombie_c.glb',
    'third-party/cc0-sfx/ak47_fire.ogg',
    'third-party/cc0-sfx/awp_fire.ogg',
    'licensed/hazmob-sfx/shot_scar.ogg',
    'licensed/hazmob-sfx/shot_deagle.ogg',
  ];
  for (const rel of activeAssets) assertPackagedFile(rel);
});

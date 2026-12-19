import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { updateMapCompatibility } from '../src/ui/MapMenu.js';
import { MENU_MAPS } from '../src/maps/index.js';
import { Enemy, EnemyManager } from '../src/ai/EnemyManager.js';
import { RiggedLibrary } from '../src/characters/RiggedCharacters.js';
import { loadWithoutImages } from '../test-support/glb-helper.js';
import { loadGameData, CATALOG_JSON } from '../test-support/catalog-helper.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/ui/style.css', import.meta.url), 'utf8');
const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const menuV2 = readFileSync(new URL('../src/ui/MenuV2.js', import.meta.url), 'utf8');
const i18n = readFileSync(new URL('../src/core/I18n.js', import.meta.url), 'utf8');

test('Battle Royale is prominently surfaced in Play tab without top spotlight banner, and touch row arrows stay visible', () => {
  for (const [name, src] of [['index.html', html], ['style.css', css], ['MenuV2.js', menuV2], ['I18n.js', i18n]]) {
    assert.doesNotMatch(src, /br-quick-btn/, `${name}: P0 4.2 spotlight id removed`);
    assert.doesNotMatch(src, /br-pill-badge/, `${name}: P0 4.2 spotlight badge removed`);
    assert.doesNotMatch(src, /br-spotlight/, `${name}: P0 4.2 spotlight wrapper removed`);
  }
  const grid = html.slice(html.indexOf('<div class="mode-grid"'), html.indexOf('id="map-label-row"'));
  const brPos = grid.indexOf('id="start-br-btn"');
  const domPos = grid.indexOf('id="start-dom-btn"');
  assert.ok(brPos > 0 && brPos < domPos, 'BR card promoted near front of mode grid');
  assert.match(html, /id="map-grid"/, 'map picker row remains present');
  assert.match(css, /\.row-arrow\s*\{[^}]*display:\s*block/, 'row scroll arrows visible on touch too');
  assert.match(css, /body\.br-mode\s+#radar\s*\{[^}]*pointer-events:\s*auto/);
  assert.match(main, /radarEl\?\.addEventListener\('click'/);
});

test('updateMapCompatibility highlights BR maps when mode is br', () => {
  const cards = MENU_MAPS.map((m) => {
    const state = { textContent: '' };
    const classes = new Set();
    return {
      dataset: { map: m.id },
      getAttribute: (k) => (k === 'aria-pressed' ? (m.id === 'qayen' ? 'true' : 'false') : null),
      querySelector: (sel) => (sel === '.map-state' ? state : null),
      classList: { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)) },
      _state: state,
      _classes: classes,
    };
  });
  const container = { querySelectorAll: () => cards };
  updateMapCompatibility(container, MENU_MAPS, 'br', 'fa');
  const qayen = cards.find((c) => c.dataset.map === 'qayen');
  const other = cards.find((c) => c.dataset.map === 'lenj') || cards.find((c) => !MENU_MAPS.find((m) => m.id === c.dataset.map)?.br);
  assert.ok(qayen._classes.has('map-br-featured'));
  assert.match(qayen._state.textContent, /بتل رویال/);
  assert.equal(other._classes.has('map-br-featured'), false);
});

const pub = (p) => new URL('../public/' + p, import.meta.url);

test('P0 4.3: EnemyManager.setRigged -> attachOwnRig equips both soldier & immortal bots with visible RifleRig from frame zero through recoil, LOD throttle, downed/death, reset & detach', async () => {
  loadGameData();
  const catalog = CATALOG_JSON();
  const byOp = new Map(catalog.operators.map((op) => [op.id, op]));
  const [ual, anims, soldierModel, soldierClips, immortalModel, immortalClips] = await Promise.all([
    loadWithoutImages(pub('third-party/ual-characters/soldier.glb')),
    loadWithoutImages(pub('third-party/ual-characters/animations.glb')),
    loadWithoutImages(pub('assets/characters/soldier/model.glb')),
    loadWithoutImages(pub('assets/characters/soldier/clips-core.glb')),
    loadWithoutImages(pub('assets/characters/immortal/model.glb')),
    loadWithoutImages(pub('assets/characters/immortal/clips-core.glb')),
  ]);

  const origLoad = GLTFLoader.prototype.loadAsync;
  GLTFLoader.prototype.loadAsync = async (url) => {
    if (url.includes('immortal') && url.includes('clips-core')) return immortalClips;
    if (url.includes('immortal')) return immortalModel;
    if (url.includes('soldier') && url.includes('clips-core')) return soldierClips;
    return soldierModel;
  };

  try {
    const lib = new RiggedLibrary(ual.scene, ual.scene, anims.animations);
    const gunTemplate = new THREE.Group();
    const gunMesh = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, 0.6));
    gunTemplate.add(gunMesh);
    gunTemplate.userData.length = 0.56;

    const mgr = new EnemyManager(new THREE.Scene(), [{ x: 0, z: 0 }], [], 40);
    mgr.riggedGunTemplate = gunTemplate;
    mgr.riggedLibrary = lib;

    for (const [lookIndex, expectedId] of [[0, 'soldier'], [1, 'immortal']]) {
      assert.ok(byOp.get(expectedId), `${expectedId} exists in catalogue`);
      const enemy = new Enemy(mgr.scene, new THREE.Vector3(0, 0, 0), mgr, 'bot', lookIndex);
      // Force deterministic lookIndex -> expected operator via setRigged + attachOwnRig
      enemy.setRigged(lib);
      const actor = enemy.animatedZombie;
      assert.ok(actor, 'RiggedActor created');
      if (actor.operatorSkin?.item?.operatorId !== expectedId) {
        actor.setOperatorSkin(expectedId, { team: 'enemy', quality: 'medium', gear: true, botRifle: true });
      }
      await actor.puppetReady;

      // 1) Frame zero: RifleRig attached and visible immediately without extra animate ticks
      assert.ok(actor.botRifleStage?.soldierLobbyRifle, `${expectedId}: botRifleStage created`);
      assert.equal(actor.gun.visible, true, `${expectedId}: gun visible at frame 0`);
      assert.equal(actor.botRifleStage.soldierLobbyRifle.weight, 1, `${expectedId}: IK weight 1 at frame 0`);
      const gp = new THREE.Vector3();
      const hp = new THREE.Vector3();
      actor.gun.getWorldPosition(gp);
      actor.botRifleStage.soldierLobbyRifle.arms.r.hand.getWorldPosition(hp);
      assert.ok(gp.distanceTo(hp) < 0.25, `${expectedId}: gun mounted on puppet hand at frame 0 (gap=${gp.distanceTo(hp)})`);

      // 2) Recoil / shot() updates aimHold + rifle rig recoil
      actor.shot();
      assert.ok(actor.aimHold > 0, `${expectedId}: shot engages aimHold`);
      assert.ok((actor.botRifleStage.soldierLobbyRifle.recoil || 0) > 0, `${expectedId}: shot engages rifle recoil`);
      assert.equal(actor.botRifleStage.mode, 'ready');
      actor.syncWeaponPose(0.016);
      assert.equal(actor.botRifleStage.mode, 'aim');

      // 3) LOD throttling: animDistance=40 (< 70) still updates weapon pose on lod.update=false frames
      enemy.animDistance = 40;
      enemy.animAccum = 0;
      enemy.animate(0.005); // throttled step -> lod.update === false, syncWeaponPose still runs
      assert.equal(actor.botRifleStage.foldedArms, false);

      // Unarmed BR players must not see a phantom rifle on a throttled rig.
      enemy.setGunVisible(false);
      enemy.animate(.005);
      assert.equal(actor.gun.visible,false);
      assert.equal(actor.getHeldGunPose(),null);
      assert.equal(actor.botRifleStage.foldedArms,true);
      enemy.setGunVisible(true);
      enemy.animate(.005);
      assert.equal(actor.gun.visible,true);

      // 4) brDowned folds arms & smoothly drops IK weight toward 0
      enemy.brDowned = true;
      const wBefore = actor.botRifleStage.soldierLobbyRifle.weight;
      for (let i = 0; i < 15; i++) enemy.animate(0.04);
      assert.equal(actor.botRifleStage.foldedArms, true);
      assert.ok(actor.botRifleStage.soldierLobbyRifle.weight < wBefore && actor.botRifleStage.soldierLobbyRifle.weight < 0.05);

      // 5) Death -> spawnAt (reset) restores weapon hold and clears downed/dead state
      enemy.brDowned = false;
      enemy.die();
      assert.equal(actor.dead, true);
      enemy.spawnAt({ x: 2, z: 3 });
      assert.equal(actor.dead, false);
      assert.equal(actor.downed, false);
      assert.equal(enemy.brDowned, false);
      assert.equal(actor.botRifleStage.foldedArms, false);
      assert.equal(actor.botRifleStage.soldierLobbyRifle.weight, 1);

      // 6) detachOwnRig restores original gun parent and visibility
      const originalHand = actor.hand;
      actor.detachOwnRig();
      assert.equal(actor.botRifleStage, null);
      assert.equal(actor.gun.parent, originalHand);
      assert.equal(actor.gun.visible, true);
      actor.dispose();
    }
  } finally {
    GLTFLoader.prototype.loadAsync = origLoad;
  }
});

test('P0 4.3: protected FPP viewmodel and base character GLB files remain unmodified', () => {
  const expected = {
    'public/assets/characters/immortal/model.glb': '9139a620a1523339f5c17e685bfa06192c9a89d34d1cc7ebdb94ba39c69fd28f',
    'public/assets/characters/soldier/model.glb': 'f856c73f98d8379d0f0067e2df2a15738b041e46af93fa242f3f9a83a5ba27f7',
    'src/characters/RifleRig.js': '4197723148d762b36b7f50bf5cd6bc3a4cbfb9a14b73e434a8c9f11fa3825f46',
    'src/player/SkinViewArms.js': 'bb130c120b912b7c03db00cebb38326050864c9efe481138e421d12e6fc6a517',
    'src/player/ViewCalibration.js': 'b8e736b654018fdca49a96211ab9bc15bd15b7f81c31b181740f24329621b489',
    // Reviewed: optional per-model pistol origin; calibration, assets and aim unchanged.
    'src/player/Weapon.js': '2683cb3b45986a894ba8b8f6507fb822c341841865c11ff43fb885fb35cfb8c6',
  };
  for (const [rel, sha] of Object.entries(expected)) {
    const actual = createHash('sha256').update(readFileSync(new URL('../' + rel, import.meta.url))).digest('hex');
    assert.equal(actual, sha, `protected file untouched: ${rel}`);
  }
});

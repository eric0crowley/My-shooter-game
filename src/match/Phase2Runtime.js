import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { TacticalSystem, performQuickMelee, MELEE_COOLDOWN } from '../combat/TacticalGear.js';
import { renderMapPicker, selectionUrlForMap } from '../ui/MapMenu.js';

export function createHdriController({ scene, renderer, assetUrl, debugFlags, world, preferences, shaderWarmup }) {
  let hdriRequested = false;
  let hdriTexture = null;
  return function applyHighGraphics(on) {
    if (!on) { scene.environment = null; return; }
    if (hdriTexture) { scene.environment = hdriTexture; scene.environmentIntensity = .45; return; }
    if (hdriRequested || debugFlags.has('nohdri')) return;
    hdriRequested = true;
    new RGBELoader().loadAsync(assetUrl('third-party/polyhaven/hanger_exterior_cloudy_1k.hdr')).then((hdr) => {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const env = pmrem.fromEquirectangular(hdr).texture;
      hdr.dispose(); pmrem.dispose();
      hdriTexture = env;
      world?.registerDisposable?.(() => { hdriTexture?.dispose?.(); hdriTexture = null; });
      if (preferences.highGraphics) { scene.environment = env; scene.environmentIntensity = .45; shaderWarmup.invalidate(); }
    }).catch((error) => { hdriRequested = false; console.warn('HDRI environment unavailable.', error); });
  };
}

export function mountMapPicker({ document, MENU_MAPS, MAPS, menuMapId, mapPreview, saveMapId, mapStorage, sessionStore, SESSION_MAP_KEY, world }) {
  const grid = document.getElementById('map-grid');
  renderMapPicker(grid, {
    maps: MENU_MAPS, current: menuMapId, preview: mapPreview,
    onPick(id) {
      const saved = saveMapId(id, mapStorage);
      try { sessionStore?.removeItem(SESSION_MAP_KEY); } catch { /* private mode */ }
      grid?.classList.add('loading');
      world?.dispose?.();
      location.replace(selectionUrlForMap(location.href, id, saved));
    },
  });
  const label = document.getElementById('map-current-label');
  if (label) label.textContent = '— ' + (MAPS.find(m => m.id === menuMapId)?.name || '');
}

export function createPhase2Runtime({
  document, scene, camera, player, world, enemyMgr, barrels,
  weapon, soundEffects, combatFeed, cameraFeel, preferences,
  getElapsed, isRunning, isGameOver, isFrozen, onKill,
  onTap,
}) {
  const flashEl = document.getElementById('flash-overlay');
  const tacticalBtn = document.getElementById('touch-tactical');
  const meleeBtn = document.getElementById('touch-melee');

  const tactical = new TacticalSystem(scene, {
    colliders: () => world.colliders || [],
    enemies: () => enemyMgr.enemies || [],
    player,
    camera,
    getElapsed,
    onSmokePop: () => soundEffects.ui?.('choose'),
    onFlashPop: () => soundEffects.explosion?.(0.55),
  });

  function syncTacticalUi() {
    if (tacticalBtn) {
      const icon = tactical.selected === 'smoke' ? '☁' : '⚡';
      tacticalBtn.textContent = tactical.charges > 0 ? `${icon}${tactical.charges}` : icon;
      tacticalBtn.disabled = tactical.charges <= 0;
    }
    if (flashEl) {
      const alpha = tactical.flashAlpha;
      if (alpha > 0.01) {
        flashEl.style.opacity = String(Math.min(0.95, alpha).toFixed(3));
        flashEl.dataset.reduced = preferences.reduceFlash ? '1' : '0';
      } else {
        flashEl.style.opacity = '0';
      }
    }
  }

  function throwTactical() {
    if (!isRunning() || isGameOver() || isFrozen() || player.alive === false) return false;
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
    const origin = camera.position.clone().addScaledVector(dir, 0.55);
    const ok = tactical.throwFrom(origin, dir, tactical.selected);
    if (ok) {
      soundEffects.ui?.('choose');
      combatFeed.showBanner(
        tactical.selected === 'smoke'
          ? (preferences.lang === 'en' ? 'Smoke Deployed' : 'نارنجک دودزا')
          : (preferences.lang === 'en' ? 'Flashbang Out' : 'نارنجک کورکننده'),
        '',
        'wave',
      );
      syncTacticalUi();
    }
    return ok;
  }

  function swapTactical() {
    const next = tactical.cycleType();
    syncTacticalUi();
    combatFeed.showBanner(next === 'smoke' ? (preferences.lang === 'en' ? 'Tactical: Smoke' : 'تجهیز: دودزا') : (preferences.lang === 'en' ? 'Tactical: Flashbang' : 'تجهیز: فلش‌بنگ'), '', 'wave');
    return next;
  }

  function quickMelee() {
    if (!isRunning() || isGameOver() || isFrozen() || player.alive === false) return false;
    if (tactical.meleeCooldown > 0) return false;
    tactical.meleeCooldown = MELEE_COOLDOWN;
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const res = performQuickMelee({
      origin: camera.position,
      forward,
      enemies: enemyMgr.enemies || [],
      barrels,
      colliders: world.colliders || [],
      onSwing: () => {
        cameraFeel?.punch?.({ kick: 0.04, roll: 0.04, fovKick: -1.5 });
        soundEffects.ui?.('click');
      },
      onHit: ({ enemy, damage, headshot, killed }) => {
        cameraFeel?.punch?.({ kick: 0.09, roll: -0.06, fovKick: -2.5 });
        soundEffects.hit?.(headshot);
        if (killed) onKill?.({ enemy, headshot, weapon: 'melee', damage });
      },
    });
    return res.hit;
  }

  if (enemyMgr) {
    enemyMgr.onBotTactical = (bot, kind, memory) => {
      if (!bot?.group?.position || !memory) return;
      const from = bot.group.position;
      const dx = memory.x - from.x;
      const dz = memory.z - from.z;
      const dist = Math.hypot(dx, dz) || 1;
      tactical.throwFrom(
        { x: from.x, y: from.y + 1.45, z: from.z },
        { x: dx / dist, y: 0.22, z: dz / dist },
        kind,
        { free: true },
      );
    };
  }

  if (typeof onTap === 'function') {
    onTap(tacticalBtn, () => throwTactical());
    onTap(meleeBtn, () => quickMelee());
  }

  return {
    tactical,
    throwTactical,
    swapTactical,
    quickMelee,
    reset() {
      tactical.reset();
      syncTacticalUi();
    },
    update(dt) {
      tactical.update(dt);
      syncTacticalUi();
    },
    handleKeyDown(event) {
      if (event.repeat) return false;
      if (event.code === 'KeyX') { quickMelee(); return true; }
      if (event.code === 'KeyZ') { throwTactical(); return true; }
      if (event.code === 'KeyN') { swapTactical(); return true; }
      return false;
    },
  };
}

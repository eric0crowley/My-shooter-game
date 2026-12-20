import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { TacticalSystem, performQuickMelee, MELEE_COOLDOWN } from '../combat/TacticalGear.js';
import { renderMapPicker, selectionUrlForMap } from '../ui/MapMenu.js';
import { KillcamRecorder, renderPostMatchBreakdown } from '../combat/Killcam.js';
import { TacticalCommsController, COMMAND_WHEEL_ITEMS } from '../ui/TacticalComms.js';
import { TutorialController } from '../ui/TutorialMission.js';
import { DynamicGlyphController } from '../ui/InputGlyphs.js';
import { PRACTICE_MODES } from '../progression/SeasonalRank.js';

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

export function mountMapPicker({ document, MAPS, menuMapId, opts }) {
  const grid = document.getElementById('map-grid');
  renderMapPicker(grid, {
    ...opts,
    onPick(id) {
      const saved = opts.saveMapId(id, opts.mapStorage);
      try { opts.sessionStore?.removeItem(opts.SESSION_MAP_KEY); } catch { /* private mode */ }
      grid?.classList.add('loading');
      opts.world?.dispose?.();
      location.replace(selectionUrlForMap(location.href, id, saved));
    },
  });
  const label = document.getElementById('map-current-label');
  if (label) label.textContent = '— ' + (MAPS.find(m => m.id === menuMapId)?.name || '');
}

export function createPhase2Runtime({
  document, scene, camera, player, world, enemyMgr, barrels,
  weapon, soundEffects, combatFeed, cameraFeel, preferences,
  matchStats = null, scoreKeeper = null, playerCard = null,
  preferenceStorage = null, isTouchDevice = false, input = null,
  getElapsed, isRunning, isGameOver, isFrozen, onKill,
  getPlayerBodyCtl = null,
  onTap,
}) {
  const flashEl = document.getElementById('flash-overlay');
  const tacticalBtn = document.getElementById('touch-tactical');
  const meleeBtn = document.getElementById('touch-melee');
  const pingBtn = document.getElementById('touch-ping');

  const tactical = new TacticalSystem(scene, {
    colliders: () => world.colliders || [],
    enemies: () => enemyMgr.enemies || [],
    player,
    camera,
    getElapsed,
    onSmokePop: () => soundEffects.ui?.('choose'),
    onFlashPop: (pos) => { soundEffects.flashbang?.(pos, camera?.position, { colliders: world?.colliders || [] }); },
  });

  const killcam = new KillcamRecorder();
  const comms = new TacticalCommsController({
    document, scene, camera, colliders: () => world.colliders || [],
    combatFeed, soundEffects, getLang: () => preferences.lang,
  });
  const glyphs = new DynamicGlyphController({
    document, isTouchDevice, getLang: () => preferences.lang,
  });
  let activeMode = 'training';
  const tutorial = new TutorialController({
    document,
    storage: preferenceStorage,
    getLang: () => preferences.lang,
    onComplete: () => {
      soundEffects.ui?.('choose');
      combatFeed.showBanner(
        preferences.lang === 'en' ? 'Training Complete! +150 XP' : 'آموزش کامل شد! +۱۵۰ تجربه',
        preferences.lang === 'en' ? 'Ready for Combat' : 'آمادهٔ نبرد',
        'wave',
      );
      if (playerCard) playerCard.record({ score: 250, kills: 0, headshots: 0, won: false, ranked: false });
    },
  });

  function syncTacticalUi() {
    if (tacticalBtn) {
      const icon = tactical.selected === 'smoke' ? '☁' : '⚡';
      const glyph = tactical.charges > 0 ? `${icon}${tactical.charges}` : icon;
      // v1.7: the count lives in the glyph span, never in the button, so the
      // «دود/فلش» caption under it survives — a bare ☁1 told a newcomer nothing.
      const glyphEl = tacticalBtn.querySelector('span');
      if (glyphEl) glyphEl.textContent = glyph;
      else tacticalBtn.textContent = glyph;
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
      getPlayerBodyCtl?.()?.throwGrenade?.();
      matchStats?.tacticalUsed?.();
      tutorial.completeStep('tactical');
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
    tutorial.completeStep('tactical');
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const res = performQuickMelee({
      origin: camera.position,
      forward,
      enemies: enemyMgr.enemies || [],
      barrels,
      colliders: world.colliders || [],
      onSwing: () => {
        getPlayerBodyCtl?.()?.melee?.();
        cameraFeel?.punch?.({ kick: 0.04, roll: 0.04, fovKick: -1.5 });
        soundEffects.ui?.('click');
      },
      onHit: ({ enemy, damage, headshot, killed }) => {
        cameraFeel?.punch?.({ kick: 0.09, roll: -0.06, fovKick: -2.5 });
        soundEffects.hit?.(headshot);
        matchStats?.hit?.(headshot, damage);
        if (killed) {
          matchStats?.meleeKill?.();
          onKill?.({ enemy, headshot, weapon: 'melee', damage });
        }
      },
    });
    return res.hit;
  }

  function recordKillEvent({ enemy, headshot = false, explosion = false, melee = false, points = 100 } = {}) {
    if (!enemy) return;
    tutorial.completeStep('kill');
    const ep = enemy.group?.position || enemy.position;
    const distance = ep ? Math.hypot(ep.x - camera.position.x, ep.z - camera.position.z) : 0;
    killcam.record({
      killer: playerCard?.profile?.name || (preferences.lang === 'en' ? 'You' : 'تو'),
      victim: enemy.sndName || (enemy.kind === 'zombie' ? 'Zombie' : 'Bot'),
      weapon: melee ? (preferences.lang === 'en' ? 'Combat Knife' : 'چاقوی رزمی') : explosion ? (preferences.lang === 'en' ? 'Explosion' : 'انفجار') : (weapon?.name || 'Rifle'),
      headshot,
      melee,
      distance,
      chain: scoreKeeper?.chain || 1,
      points,
      time: getElapsed?.() || 0,
      killerPos: camera.position,
      victimPos: ep,
    });
  }

  function buildPostMatchBreakdown(mmrUpdate = null) {
    return renderPostMatchBreakdown({
      stats: matchStats,
      mmrUpdate,
      practice: !mmrUpdate && PRACTICE_MODES.includes(activeMode),
      potm: killcam.selectPotm(),
      finalKill: killcam.selectFinalKill(),
      lang: preferences.lang,
    });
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
    onTap(tacticalBtn, () => { glyphs.notify('touch'); throwTactical(); });
    onTap(meleeBtn, () => { glyphs.notify('touch'); quickMelee(); });
    onTap(pingBtn, () => { glyphs.notify('touch'); comms.toggleWheel(); });
  }

  document?.getElementById('pause-tutorial-btn')?.addEventListener('click', () => {
    tutorial.start({ mode: 'training', force: true });
    document.getElementById('resume-btn')?.click();
  });

  return {
    tactical,
    killcam,
    comms,
    tutorial,
    glyphs,
    throwTactical,
    swapTactical,
    quickMelee,
    recordKillEvent,
    buildPostMatchBreakdown,
    onMatchStart(mode) {
      activeMode = mode;
      tutorial.start({ mode });
      if (enemyMgr) enemyMgr.practiceCeasefire = tutorial.active && mode === 'training';
      glyphs.sync(true);
    },
    onPlayerShot() {
      tutorial.completeStep('fire');
    },
    notifyInput(source) {
      glyphs.notify(source);
    },
    reset() {
      if (enemyMgr) enemyMgr.practiceCeasefire = false;
      tactical.reset();
      killcam.reset();
      comms.reset();
      syncTacticalUi();
    },
    update(dt) {
      tactical.update(dt);
      comms.update(dt);
      if (tutorial.active) {
        if (input && (Math.abs(input.moveX) + Math.abs(input.moveY) > 0.25 || input.forward || input.back || input.left || input.right)) {
          tutorial.completeStep('move');
        }
        if (weapon?.reloading) tutorial.completeStep('reload');
      }
      // Safety follows the live lesson: it ends the moment the tutorial closes
      // (done, skip or completion) and never leaks into other modes.
      if (enemyMgr) enemyMgr.practiceCeasefire = tutorial.active && activeMode === 'training';
      syncTacticalUi();
    },
    handleKeyDown(event) {
      glyphs.notify('kbm');
      if (event.repeat) return false;
      if (comms.wheelOpen && event.code >= 'Digit1' && event.code <= 'Digit4') {
        const idx = Number(event.code[5]) - 1;
        if (COMMAND_WHEEL_ITEMS[idx]) {
          comms.issueCommand(COMMAND_WHEEL_ITEMS[idx].id);
          comms.setWheelOpen(false);
          return true;
        }
      }
      if (event.code === 'KeyX') { quickMelee(); return true; }
      if (event.code === 'KeyZ') { throwTactical(); return true; }
      if (event.code === 'KeyN') { swapTactical(); return true; }
      if (event.code === 'KeyY') {
        if (comms.wheelOpen) { comms.setWheelOpen(false); }
        else { comms.placePing('enemy'); comms.setWheelOpen(true); }
        return true;
      }
      return false;
    },
  };
}

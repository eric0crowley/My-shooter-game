// C4-Z / Z1 — Runtime controller for Zombie Mystery Box, Supply Shop,
// pooled 3D kill-drop orbs (zero per-frame allocations), armor mitigation,
// and Wave-5 Extraction victory.

import * as THREE from 'three';
import { ZombieMysteryBoxState, ZOMBIE_COSTS, ZOMBIE_MAX_DROPS, ZOMBIE_TARGET_WAVES } from './ZombieMysteryBox.js';

export function createZombieSessionController({
  scene,
  document,
  getActiveMode,
  getLanRole,
  getRunning,
  getGameOver,
  isTouchDevice,
  requestGamePointerLock,
  controls,
  player,
  weapon,
  grenades,
  combatFeed,
  soundEffects,
  numberFa,
  updateHud,
  baseDamageMul,
  endGame,
}) {
  const state = new ZombieMysteryBoxState();
  const shopBtn = document.getElementById('zombie-shop-btn');
  const shopModal = document.getElementById('zombie-shop-modal');
  const creditsEl = document.getElementById('zombie-credits-value');
  const modalCreditsEl = document.getElementById('zombie-modal-credits');
  const modalStatusEl = document.getElementById('zombie-modal-status');
  const spinBtn = document.getElementById('zshop-mystery-btn');
  const closeBtn = document.getElementById('zombie-shop-close');

  // Pooled 3D drop orbs (pre-allocated geometry + 4 materials = 0 runtime allocs).
  let orbGeo = null;
  let orbMats = null;
  const orbPool = [];

  function ensureOrbs() {
    if (orbGeo || !scene) return;
    orbGeo = new THREE.OctahedronGeometry(0.28, 0);
    orbMats = {
      ammo: new THREE.MeshBasicMaterial({ color: 0xffc85c }),
      armor: new THREE.MeshBasicMaterial({ color: 0x5cc4ff }),
      heal: new THREE.MeshBasicMaterial({ color: 0x5ee68a }),
      double: new THREE.MeshBasicMaterial({ color: 0xc878ff }),
    };
    for (let i = 0; i < ZOMBIE_MAX_DROPS; i++) {
      const mesh = new THREE.Mesh(orbGeo, orbMats.ammo);
      mesh.visible = false;
      mesh.frustumCulled = false;
      scene.add(mesh);
      orbPool.push(mesh);
    }
  }

  function syncOrbs(elapsed = 0) {
    if (!orbPool.length) return;
    const isZombie = getActiveMode() === 'zombie';
    for (let i = 0; i < orbPool.length; i++) {
      const mesh = orbPool[i];
      const drop = isZombie ? state.drops[i] : null;
      if (!drop) {
        mesh.visible = false;
        continue;
      }
      mesh.visible = true;
      mesh.material = orbMats[drop.type] || orbMats.ammo;
      mesh.position.set(drop.x, drop.y + 0.55 + Math.sin(elapsed * 3.2 + drop.id) * 0.12, drop.z);
      mesh.rotation.y = elapsed * 2.1 + drop.id;
    }
  }

  function syncDamageMul() {
    const slot = weapon.current?.id;
    const base = baseDamageMul();
    weapon.damageMul = slot && state.isOvercharged(slot) ? base * 1.25 : base;
  }

  function syncShopUi() {
    const active = getActiveMode() === 'zombie' && !getGameOver();
    if (shopBtn) shopBtn.hidden = !active;
    if (creditsEl) creditsEl.textContent = numberFa.format(state.credits);
    if (modalCreditsEl) modalCreditsEl.textContent = numberFa.format(state.credits);
    if (spinBtn) spinBtn.disabled = state.credits < ZOMBIE_COSTS.mysteryBox;
    if (!shopModal) return;
    for (const btn of shopModal.querySelectorAll('[data-zshop]')) {
      const id = btn.dataset.zshop;
      const cost = ZOMBIE_COSTS[id];
      if (cost) btn.disabled = state.credits < cost;
    }
  }

  function setStatus(msg, warn = false) {
    if (!modalStatusEl) return;
    modalStatusEl.textContent = msg;
    modalStatusEl.classList.toggle('warn', warn);
  }

  function equipMysteryWeapon(res) {
    const savedAmmo = weapon.weapons.map((w) => w.ammo);
    const loadout = JSON.parse(JSON.stringify(weapon.loadout || {}));
    loadout[res.slot] = { ...(loadout[res.slot] || {}), model: res.model };
    weapon.setLoadout(loadout, { deferViewBuild: true });
    weapon.weapons.forEach((w, i) => {
      if (w.id === res.slot) w.ammo = w.mag;
      else w.ammo = savedAmmo[i];
    });
    const idx = weapon.weapons.findIndex((w) => w.id === res.slot);
    if (idx >= 0) {
      if (weapon.index !== idx) weapon.switchTo(idx);
      else weapon.buildViewModel();
    }
    syncDamageMul();
  }

  function openShop() {
    if (getActiveMode() !== 'zombie' || !getRunning() || getGameOver() || !shopModal) return;
    if (controls?.isLocked) controls.unlock();
    syncShopUi();
    setStatus('از جعبهٔ شانس سلاح تازه بگیر یا تجهیزات بخر.');
    shopModal.hidden = false;
  }

  function closeShop({ lock = true } = {}) {
    if (!shopModal || shopModal.hidden) return;
    shopModal.hidden = true;
    if (lock && !isTouchDevice && getRunning() && !getGameOver()) requestGamePointerLock?.();
  }

  function toggleShop() {
    if (!shopModal) return;
    if (shopModal.hidden) openShop();
    else closeShop();
  }

  function handleSpin() {
    const res = state.spinMysteryBox(weapon.loadout, weapon.current?.id);
    if (!res.ok) {
      setStatus(`امتیاز کافی نیست (نیاز: ${numberFa.format(ZOMBIE_COSTS.mysteryBox)})`, true);
      soundEffects.tone(220, 0.08, 'square', 0.04);
      return;
    }
    equipMysteryWeapon(res);
    const tag = res.overchargedNow ? ' · ارتقا +۲۵٪ آسیب!' : '';
    setStatus(`دریافت شد: ${res.name}${tag}`);
    combatFeed.showBanner('جعبهٔ شانس', `${res.name}${tag}`, 'streak');
    soundEffects.tone(740, 0.14, 'triangle', 0.08, 1120);
    syncShopUi();
    updateHud();
  }

  function handleBuy(itemId) {
    const res = state.buyShopItem(itemId, {
      needsAmmo: weapon.weapons.some((w) => w.ammo < w.mag),
      health: player.health,
      maxHealth: player.maxHealth,
      grenadeCount: grenades.count,
      grenadeMax: grenades.max,
    });
    if (!res.ok) {
      setStatus(res.reason === 'full' ? 'ظرفیت همین الان کامل است.' : 'امتیاز کافی نیست.', true);
      soundEffects.tone(220, 0.08, 'square', 0.04);
      return;
    }
    if (itemId === 'ammo') {
      weapon.refill();
      if (grenades.count < grenades.max) grenades.add(1);
    } else if (itemId === 'medkit') {
      player.health = Math.min(player.maxHealth, player.health + res.heal);
    } else if (itemId === 'grenade') {
      grenades.add(res.count);
    }
    setStatus(res.label);
    combatFeed.showBanner('فروشگاه بقا', res.label, 'clear');
    soundEffects.pickup?.();
    syncShopUi();
    updateHud();
  }

  shopBtn?.addEventListener('click', () => toggleShop());
  closeBtn?.addEventListener('click', () => closeShop());
  spinBtn?.addEventListener('click', () => handleSpin());
  shopModal?.querySelectorAll('[data-zshop]').forEach((btn) => {
    btn.addEventListener('click', () => handleBuy(btn.dataset.zshop));
  });

  function reset() {
    state.reset();
    if (getActiveMode() === 'zombie') {
      ensureOrbs();
      player.armorFilter = (amount) => state.absorbDamage(amount);
    } else {
      player.armorFilter = null;
    }
    closeShop({ lock: false });
    syncOrbs(0);
    syncShopUi();
  }

  function onZombieKill(enemy, { headshot = false } = {}) {
    if (getActiveMode() !== 'zombie' || !enemy || enemy.kind !== 'zombie') return;
    state.earnKill({ role: enemy.role, headshot });
    if (getLanRole() !== 'client' && enemy.group?.position) {
      state.maybeSpawnDrop({
        role: enemy.role,
        x: enemy.group.position.x,
        y: enemy.group.position.y,
        z: enemy.group.position.z,
      });
    }
    syncShopUi();
  }

  function onWaveCleared(wave) {
    if (getActiveMode() !== 'zombie') return { victory: false };
    const { gained, victory } = state.earnWaveClear(wave);
    syncShopUi();
    if (victory && getLanRole() !== 'client') {
      combatFeed.showBanner('پاک‌سازی کامل!', `تمام ${numberFa.format(ZOMBIE_TARGET_WAVES)} موج دفع شدند (+${numberFa.format(gained)})`, 'clear');
      endGame({ zombie: 'win' });
      return { victory: true };
    }
    return { victory: false };
  }

  function update(dt, elapsed) {
    if (getActiveMode() !== 'zombie') {
      syncOrbs(elapsed);
      return;
    }
    ensureOrbs();
    state.step(dt, player.camera?.position, {
      alive: player.alive,
      health: player.health,
      maxHealth: player.maxHealth,
    }, (res) => {
      if (res.refillAmmo) weapon.refill();
      if (res.addGrenades && grenades.count < grenades.max) grenades.add(res.addGrenades);
      if (res.heal) player.health = Math.min(player.maxHealth, player.health + res.heal);
      combatFeed.showBanner('غنایم میدان', res.label, 'streak');
      soundEffects.pickup?.();
      syncShopUi();
      updateHud();
    });
    syncOrbs(elapsed);
    syncDamageMul();
    syncShopUi();
  }

  return {
    state,
    reset,
    update,
    openShop,
    closeShop,
    toggleShop,
    isShopOpen: () => !!(shopModal && !shopModal.hidden),
    onZombieKill,
    onWaveCleared,
    syncDamageMul,
    hudStats: () => ({
      credits: state.credits,
      armor: state.armor,
      doublePointsLeft: state.doublePointsLeft,
      targetWaves: ZOMBIE_TARGET_WAVES,
      overcharged: state.isOvercharged(weapon.current?.id),
    }),
  };
}

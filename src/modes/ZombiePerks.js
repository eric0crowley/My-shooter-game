// Zombie wave perks & skill card modifier state controller,
// extracted from src/main.js in Milestone 0 (F1) with zero behavior change.

export function createZombiePerkController({
  perkPicker,
  REGEN,
  perkModifiers,
  rollPerks,
  renderPerkChoices,
  getActiveMode,
  player,
  weapon,
  combatFeed,
  soundEffects,
  numberFa,
  updateHud,
}) {
  let perkSpeedMul = 1;
  let ownedPerks = {};
  let perkChoices = [];
  let perkTimer = 0;

  function regenConfig() {
    const activeMode = getActiveMode();
    const base = REGEN[activeMode] || REGEN.training;
    const cut = perkModifiers(ownedPerks).regenDelayCut;
    return cut ? { ...base, delay: Math.max(2, base.delay - cut) } : base;
  }

  function applyPerks() {
    const m = perkModifiers(ownedPerks);
    const oldMax = player.maxHealth;
    player.maxHealth = 100 + m.maxHealthBonus;
    if (player.maxHealth > oldMax) player.health += player.maxHealth - oldMax;
    player.health = Math.min(player.health, player.maxHealth);
    perkSpeedMul = m.speedMul;
    weapon.reloadSpeed = m.reloadSpeed;
    weapon.damageMul = m.damageMul;
  }

  function choosePerk(i) {
    const perk = perkChoices[i];
    if (!perk || !perkPicker || perkPicker.hidden) return;
    ownedPerks[perk.id] = (ownedPerks[perk.id] || 0) + 1;
    applyPerks();
    perkPicker.hidden = true;
    perkChoices = [];
    combatFeed.showBanner(perk.name, perk.text, 'streak');
    soundEffects.tone(660, .12, 'triangle', .07, 990);
    updateHud();
  }

  function offerPerks() {
    perkChoices = rollPerks(ownedPerks);
    if (!perkChoices.length || !perkPicker) return;
    const cards = perkPicker.querySelector('.perk-cards');
    renderPerkChoices(cards, perkChoices, { owned: ownedPerks, format: numberFa.format, onChoose: choosePerk });
    perkTimer = 12;
    perkPicker.hidden = false;
  }

  function updatePerkPicker(dt) {
    if (!perkPicker || perkPicker.hidden) return;
    perkTimer -= dt;
    const t = perkPicker.querySelector('.perk-timer');
    if (t) t.textContent = numberFa.format(Math.max(0, Math.ceil(perkTimer)));
    if (perkTimer <= 0) choosePerk(0);
  }

  function resetPerks() {
    ownedPerks = {};
    perkChoices = [];
    if (perkPicker) perkPicker.hidden = true;
    applyPerks();
  }

  function grantSkillPerks(perks) {
    Object.assign(ownedPerks, perks);
    applyPerks();
  }

  return {
    regenConfig,
    applyPerks,
    offerPerks,
    choosePerk,
    updatePerkPicker,
    resetPerks,
    grantSkillPerks,
    isOpen: () => !!(perkPicker && !perkPicker.hidden),
    getDamageMul: () => perkModifiers(ownedPerks).damageMul,
    getKillHeal: () => perkModifiers(ownedPerks).killHeal,
    getSpeedMul: () => perkSpeedMul,
  };
}

export function detectInputKind({ isTouchDevice = false, hasActiveGamepad = false, lastSource = null } = {}) {
  if (lastSource === 'gamepad' || (hasActiveGamepad && lastSource !== 'kbm' && lastSource !== 'touch')) return 'gamepad';
  if (lastSource === 'touch' || (isTouchDevice && lastSource !== 'kbm')) return 'touch';
  return 'kbm';
}

export function formatWeaponHint(kind = 'kbm', lang = 'fa') {
  const en = lang === 'en';
  if (kind === 'gamepad') {
    return en
      ? '[X] Reload · [Y] Switch · [RB] Grenade · [RS] Melee · [LB] Tactical · [D-Pad] Ping'
      : '[X] خشاب · [Y] سلاح · [RB] نارنجک · [RS] چاقو · [LB] دود/فلش · [D-Pad] پینگ';
  }
  if (kind === 'touch') {
    return en
      ? 'Tap HUD buttons · Drag right side to aim · Edit layout in Pause'
      : 'دکمه‌های لمسی · کشیدن سمت راست برای نشانه · چیدمان HUD در منوی مکث';
  }
  return en
    ? 'R Reload · H Fire Mode · G Frag · Z/N Smoke/Flash · X Melee · Y Ping · V Inspect · 1-4 Weapon'
    : 'R شارژ · H حالت آتش · G نارنجک · Z/N دود-فلش · X چاقو · Y پینگ · V بازدید · ۱ تا ۴ سلاح';
}

export class DynamicGlyphController {
  constructor({ document, isTouchDevice = false, getLang = () => 'fa' } = {}) {
    this.document = document;
    this.isTouchDevice = isTouchDevice;
    this.getLang = getLang;
    this.lastSource = isTouchDevice ? 'touch' : 'kbm';
    this.hintEl = document?.querySelector('.weapon-hint') || null;
    this.currentKind = null;
    this.sync(true);
  }

  notify(source) {
    if (source !== 'touch' && source !== 'gamepad' && source !== 'kbm') return;
    if (this.lastSource === source) return;
    this.lastSource = source;
    this.sync();
  }

  sync(force = false) {
    const kind = detectInputKind({ isTouchDevice: this.isTouchDevice, lastSource: this.lastSource });
    if (!force && kind === this.currentKind) return;
    this.currentKind = kind;
    if (this.document?.body) this.document.body.dataset.inputKind = kind;
    if (this.hintEl) this.hintEl.textContent = formatWeaponHint(kind, this.getLang());
  }
}

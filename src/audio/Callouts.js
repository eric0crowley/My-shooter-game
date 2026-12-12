// AAA-P1-6: Bilingual (fa / en) tactical radio callouts with cooldowns & announcer toggle support.

export const CALLOUT_TEXT = Object.freeze({
  reload: Object.freeze({ fa: 'خشاب عوض می‌کنم!', en: 'Reloading!' }),
  grenade: Object.freeze({ fa: 'نارنجک انداختم!', en: 'Frag out!' }),
  headshot: Object.freeze({ fa: 'هدشات تمیز!', en: 'Clean headshot!' }),
  enemyDown: Object.freeze({ fa: 'دشمن افتاد!', en: 'Target down!' }),
  multiKill: Object.freeze({ fa: 'پاک‌سازی سریع!', en: 'Multi-kill!' }),
  armorBreak: Object.freeze({ fa: 'زره شکست!', en: 'Armor cracked!' }),
  lowAmmo: Object.freeze({ fa: 'تیر رو به اتمامه!', en: 'Low ammo!' }),
  storm: Object.freeze({ fa: 'طوفان نزدیکه!', en: 'Storm closing in!' }),
});

export const CALLOUT_COOLDOWN_MS = Object.freeze({
  reload: 4500,
  grenade: 4000,
  headshot: 5500,
  enemyDown: 6000,
  multiKill: 4500,
  armorBreak: 3500,
  lowAmmo: 8000,
  storm: 15000,
});

export function calloutMessage(kind, lang = 'fa') {
  const entry = CALLOUT_TEXT[kind];
  if (!entry) return null;
  return lang === 'en' ? entry.en : entry.fa;
}

export class CalloutController {
  constructor({ soundEffects = null, combatFeed = null, getLang = () => 'fa', isEnabled = () => true, now = () => Date.now() } = {}) {
    this.soundEffects = soundEffects;
    this.combatFeed = combatFeed;
    this.getLang = getLang;
    this.isEnabled = isEnabled;
    this.now = now;
    this.lastByKind = new Map();
    this.lastAnyAt = -Infinity;
    this.minGlobalGapMs = 1400;
  }

  reset() {
    this.lastByKind.clear();
    this.lastAnyAt = -Infinity;
  }

  trigger(kind, { force = false } = {}) {
    if (!this.isEnabled()) return null;
    const msg = calloutMessage(kind, this.getLang());
    if (!msg) return null;

    const t = this.now();
    if (!force && t - this.lastAnyAt < this.minGlobalGapMs) return null;
    const prev = this.lastByKind.get(kind) ?? -Infinity;
    const cd = CALLOUT_COOLDOWN_MS[kind] ?? 5000;
    if (!force && t - prev < cd) return null;

    this.lastByKind.set(kind, t);
    this.lastAnyAt = t;

    const urgent = kind === 'lowAmmo' || kind === 'grenade' || kind === 'armorBreak';
    this.soundEffects?.callout?.(kind, { urgent });
    this.combatFeed?.callout?.(msg, kind);
    return msg;
  }
}

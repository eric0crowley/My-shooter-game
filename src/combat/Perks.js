// Zombie survival perks: after each cleared wave the player picks one of three.
// Original design and names (no third-party content). Each perk stacks up to `max`.
export const PERKS = Object.freeze([
  { id: 'tough', icon: '✚', name: 'پوست کلفت', text: '+۲۵ حداکثر سلامتی', max: 3 },
  { id: 'hands', icon: '↻', name: 'دست فرز', text: 'خشاب‌گذاری ۲۰٪ سریع‌تر', max: 3 },
  { id: 'heavy', icon: '✹', name: 'گلولهٔ سنگین', text: '+۱۵٪ آسیب سلاح', max: 3 },
  { id: 'legs', icon: '»', name: 'پای سبک', text: '+۸٪ سرعت حرکت', max: 2 },
  { id: 'recover', icon: '♥', name: 'نفس دوباره', text: 'بازیابی سلامتی ۱٫۵ ثانیه زودتر', max: 2 },
  { id: 'leech', icon: '◆', name: 'خون‌آشام', text: 'هر حذف ۸ سلامتی برمی‌گرداند', max: 3 },
]);
export const PERK_KEYS = Object.freeze(['KeyZ', 'KeyX', 'KeyC']);
export const PERK_KEY_LABELS = Object.freeze(['Z', 'X', 'C']);

export function rollPerks(owned = {}, random = Math.random, n = 3) {
  const pool = PERKS.filter(p => (owned[p.id] || 0) < p.max);
  const out = [];
  while (out.length < n && pool.length) out.push(pool.splice(Math.floor(random() * pool.length), 1)[0]);
  return out;
}

// Derived modifiers from the owned stack counts.
export function perkModifiers(owned = {}) {
  const c = id => owned[id] || 0;
  return {
    maxHealthBonus: 25 * c('tough'),
    reloadSpeed: 1 + .25 * c('hands'),      // reload time ÷ this (1.25 ≈ 20 % faster)
    damageMul: 1 + .15 * c('heavy'),
    speedMul: 1 + .08 * c('legs'),
    regenDelayCut: 1.5 * c('recover'),
    killHeal: 8 * c('leech'),
  };
}

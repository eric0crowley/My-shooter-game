import { WEAPON_MODELS, WEAPON_SKINS, RARITY_LABELS, WEAR_LEVELS, getWear, randomSeed, getModelSpec, getSkin, loadLoadout, saveLoadout, applyModelStats } from '../progression/Loadout.js';
import { WEAPONS } from '../player/Weapon.js';
import { skinAllowed, skinFx, KILL_FX, MYTHIC_LEVELS, MYTHIC_MAX } from '../progression/SkinFx.js';
import { GunsmithMenu } from './GunsmithMenu.js';
import { normalizeBuild, getAttachment } from '../progression/Gunsmith.js';

const faNum = new Intl.NumberFormat('fa-IR', { useGrouping: false, maximumFractionDigits: 0 });
// Bar values for the loadout card (display only; gameplay uses applyModelStats).
export function statBars(slot, modelId) {
  const base = WEAPONS.find(w => w.id === slot);
  const st = applyModelStats(base, getModelSpec(slot, modelId));
  const rpm = 60 / st.fireRate;
  return [
    { label: 'آسیب', value: Math.min(1, st.damage * base.pellets / 110), text: base.pellets > 1 ? `${faNum.format(st.damage)}×${faNum.format(base.pellets)}` : faNum.format(st.damage) },
    { label: 'سرعت شلیک', value: Math.min(1, rpm / 720), text: `${faNum.format(rpm)} در دقیقه` },
    { label: 'دقت', value: Math.max(.05, Math.min(1, 1 - st.spread / .11)), text: '' },
    { label: 'خشاب', value: Math.min(1, st.mag / 30), text: faNum.format(st.mag) },
    { label: 'خشاب‌گذاری', value: Math.min(1, 1.1 / st.reload), text: `${faNum.format(st.reload * 10)}/۱۰ ث` },
  ];
}

const SLOT_LABELS = { rifle: 'اصلی', pistol: 'کمری', shotgun: 'سنگین', sniper: 'تک‌تیر' };
export const SKIN_SWATCH = (skin) => {
  if (skin.pattern === 'none') return 'linear-gradient(135deg,#3b4048,#23272d)';
  const [a, b, c] = skin.colors.map(v => '#' + v.toString(16).padStart(6, '0'));
  if (skin.pattern === 'stripes') return `repeating-linear-gradient(115deg,${a} 0 9px,${b} 9px 14px,${c} 14px 22px)`;
  if (skin.pattern === 'grid') return `linear-gradient(${c} 1px,transparent 1px) 0 0/10px 10px,linear-gradient(90deg,${c} 1px,transparent 1px) 0 0/10px 10px,${a}`;
  if (skin.pattern === 'metal') return `linear-gradient(135deg,${c},${a} 40%,${b} 70%,${a})`;
  if (skin.pattern === 'digital') return `linear-gradient(90deg,${b} 25%,${a} 25% 50%,${c} 50% 62%,${a} 62%) 0 0/12px 12px,linear-gradient(${a} 50%,${b} 50%) 0 0/8px 8px`;
  if (skin.pattern === 'carbon') return `repeating-linear-gradient(45deg,${a} 0 4px,${b} 4px 8px),${a}`;
  if (skin.pattern === 'damascus') return `repeating-radial-gradient(ellipse at 20% 50%,${c} 0 2px,${b} 3px 5px,${a} 6px 8px)`;
  if (skin.pattern === 'circuit') return `linear-gradient(90deg,transparent 45%,${c} 45% 55%,transparent 55%) 0 0/14px 14px,linear-gradient(transparent 45%,${c} 45% 55%,transparent 55%) 7px 0/14px 28px,${a}`;
  if (skin.pattern === 'nebula') return `radial-gradient(circle at 30% 35%,${c} 0 1px,transparent 2px) 0 0/11px 13px,radial-gradient(ellipse at 35% 40%,${a},transparent 60%),radial-gradient(ellipse at 75% 70%,${c}88,transparent 55%),${b}`;
  if (skin.pattern === 'temper') return `radial-gradient(ellipse at 30% 40%,${a},transparent 55%),radial-gradient(ellipse at 75% 65%,${b},transparent 50%),${c}`;
  if (skin.pattern === 'splinter') return `linear-gradient(130deg,${a} 0 30%,${b} 30% 48%,${c} 48% 60%,${a} 60% 78%,${b} 78%)`;
  if (skin.pattern === 'flake') return `radial-gradient(circle,${c} 0 1px,transparent 1.5px) 0 0/5px 5px,linear-gradient(135deg,${a},${b})`;
  if (skin.pattern === 'scales') return `radial-gradient(circle at 50% 0,${a} 0 40%,${c} 41% 45%,${b} 46%) 0 0/12px 10px`;
  if (skin.pattern === 'fade') return `linear-gradient(90deg,${a},${b} 55%,${c})`;
  if (skin.pattern === 'web') return `radial-gradient(circle at 30% 40%,${c} 0 2px,transparent 3px),radial-gradient(circle at 70% 60%,${c} 0 1px,transparent 2px),linear-gradient(135deg,${a},${b})`;
  return `radial-gradient(circle at 25% 30%,${b} 0 22%,transparent 23%),radial-gradient(circle at 72% 64%,${c} 0 18%,transparent 19%),radial-gradient(circle at 60% 20%,${c} 0 12%,transparent 13%),${a}`;
};

// Main menu controller (tabs + loadout). `onLoadoutChange(loadout, slot)` lets
// the game update the first-person weapon and the 3D menu stage.
export class MainMenu {
  constructor(root, { storage, onLoadoutChange, isOwned, mythic, gunsmith } = {}) {
    this.root = root;
    this.storage = storage;
    this.onLoadoutChange = onLoadoutChange || (() => {});
    this.isOwned = isOwned || (() => true);
    // v1.2 mythic levels: { level(id), cards(), upgrade(id) → new level }
    this.mythic = mythic || { level: () => 1, cards: () => 0, upgrade: () => 0 };
    this.loadout = loadLoadout(storage);
    this.slot = 'rifle';
    // v1.2 Gunsmith (attachments per weapon model)
    this.gunsmith = gunsmith || null;
    const gsEl = root.querySelector('#gunsmith-panel');
    if (gsEl && gunsmith?.store) this.gs = new GunsmithMenu(gsEl, {
      store: gunsmith.store, getLoadout: () => this.loadout,
      onChange: () => { gunsmith.onChange?.(); this.renderLoadout(); this.emit(); },
      applyShare: (d) => this.applyShare(d),
    });
    this.tabs = [...root.querySelectorAll('[data-menu-tab]')];
    this.pages = [...root.querySelectorAll('[data-menu-page]')];
    this.tabs.forEach(tab => tab.addEventListener('click', () => this.showTab(tab.dataset.menuTab)));
    addEventListener('keydown', (e) => {
      if (root.style.display === 'none' || e.target?.tagName === 'INPUT') return;
      const i = this.tabs.findIndex(t => t.classList.contains('active'));
      if (e.code === 'KeyE') this.showTab(this.tabs[(i + 1) % this.tabs.length].dataset.menuTab);
      if (e.code === 'KeyQ') this.showTab(this.tabs[(i - 1 + this.tabs.length) % this.tabs.length].dataset.menuTab);
    });
    this.renderLoadout();
  }

  showTab(id) {
    for (const tab of this.tabs) {
      const on = tab.dataset.menuTab === id;
      tab.classList.toggle('active', on);
      tab.setAttribute('aria-selected', String(on));
    }
    for (const page of this.pages) {
      const on = page.dataset.menuPage === id;
      page.hidden = !on;
      page.classList.toggle('active', on);
    }
    this.root.dataset.tab = id;
    this.onTab?.(id);
    if (id === 'loadout') this.emit();
  }

  emit() { this.onLoadoutChange(this.loadout, this.slot); }

  update(mutator) {
    mutator(this.loadout[this.slot]);
    saveLoadout(this.storage, this.loadout);
    this.renderLoadout();
    this.emit();
  }

  renderLoadout() {
    const q = (id) => this.root.querySelector('#' + id);
    const slots = q('slot-tabs'), models = q('model-list'), skins = q('skin-grid');
    if (!slots || !models || !skins) return;
    slots.replaceChildren(...Object.keys(WEAPON_MODELS).map((slot) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'slot-tab' + (slot === this.slot ? ' active' : '');
      b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(slot === this.slot));
      const entry = this.loadout[slot];
      const sk = getSkin(entry.skin);
      b.innerHTML = `<small>${SLOT_LABELS[slot]}</small><strong></strong><span class="slot-skin rarity-${sk.rarity}"><i style="background:${SKIN_SWATCH(sk)}"></i><em></em></span>`;
      b.querySelector('em').textContent = sk.name;
      b.querySelector('strong').textContent = getModelSpec(slot, entry.model).name;
      b.addEventListener('click', () => { this.slot = slot; this.renderLoadout(); this.emit(); });
      return b;
    }));
    const current = this.loadout[this.slot];
    models.replaceChildren(...WEAPON_MODELS[this.slot].map((m) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'model-card' + (m.id === current.model ? ' active' : '');
      b.innerHTML = '<strong></strong><small></small>';
      b.querySelector('strong').textContent = m.name;
      // v1.1.2: players see stats here; licences live on the credits page.
      const sb = statBars(this.slot, m.id);
      b.querySelector('small').textContent = `آسیب ${sb[0].text} · ${sb[1].text}`;
      b.title = m.source === 'cc0-guns' ? 'CC0 · Guns & Explosives' : m.source === 'dustline' ? 'Dustline · MIT' : 'OpenStrike · CC0';
      // v1.2: a signature skin belongs to one model; switching model drops it.
      b.addEventListener('click', () => this.update(e => { e.model = m.id; if (!skinAllowed(getSkin(e.skin), m.id)) e.skin = 'factory'; }));
      return b;
    }));
    // v1.2 skins 2.0: this model's signature line first, then the universal skins.
    const list = WEAPON_SKINS.filter(s => skinAllowed(s, current.model)).sort((a, b) => (b.weapon ? 1 : 0) - (a.weapon ? 1 : 0));
    skins.replaceChildren(...list.map((s) => {
      const b = document.createElement('button');
      const owned = this.isOwned(s.id);
      b.type = 'button'; b.className = `skin-card rarity-${s.rarity}` + (s.id === current.skin ? ' active' : '') + (owned ? '' : ' locked') + (s.weapon ? ' signature' : '');
      b.title = owned ? s.name : `${s.name} — قفل؛ از صندوق‌ها باز کن`;
      const lvl = s.rarity === 'mythic' && owned ? ` · سطح ${faNum.format(this.mythic.level(s.id))}` : '';
      b.innerHTML = `<i style="background:${SKIN_SWATCH(s)}"></i><strong></strong><small>${s.weapon ? 'ویژه · ' : ''}${RARITY_LABELS[s.rarity]}${lvl}</small>`;
      b.querySelector('strong').textContent = s.name;
      b.addEventListener('click', () => owned ? this.update(e => { if (e.skin !== s.id) e.seed = randomSeed(); e.skin = s.id; }) : this.showTab('crates'));
      return b;
    }));
    this.renderMythic(q('mythic-panel'), getSkin(current.skin));
    this.gs?.render(this.slot, current.model);
    const wearRow = q('wear-row');
    if (wearRow) {
      wearRow.replaceChildren(...WEAR_LEVELS.map((w) => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'wear-chip' + (w.id === getWear(current.wear).id ? ' active' : '');
        b.textContent = w.name; b.dataset.wear = w.id;
        b.addEventListener('click', () => this.update(e => { e.wear = w.id; }));
        return b;
      }), Object.assign(document.createElement('button'), {
        type: 'button', className: 'wear-chip seed-chip', title: 'الگوی تازه',
        textContent: `🎲 الگو #${faNum.format(current.seed || 0)}`,
        onclick: () => this.update(e => { e.seed = randomSeed(); }),
      }));
    }
    const stats = q('stat-bars');
    if (stats) {
      const spec = getModelSpec(this.slot, current.model);
      const head = document.createElement('p'); head.className = 'stat-blurb'; head.textContent = `${spec.name} · ${spec.blurb || ''}`;
      stats.replaceChildren(head, ...statBars(this.slot, current.model).map((b) => {
        const row = document.createElement('div'); row.className = 'stat-row';
        row.innerHTML = `<span></span><i><b style="width:${Math.round(b.value * 100)}%"></b></i><small></small>`;
        row.querySelector('span').textContent = b.label; row.querySelector('small').textContent = b.text;
        return row;
      }));
    }
    const skinName = q('skin-name');
    if (skinName) skinName.textContent = `${getSkin(current.skin).name} · ${RARITY_LABELS[getSkin(current.skin).rarity]} · ${getWear(current.wear).name}`;
    const equipped = q('menu-equipped');
    if (equipped) {
      equipped.replaceChildren(...Object.keys(WEAPON_MODELS).map((slot) => {
        const e = this.loadout[slot]; const span = document.createElement('span');
        span.innerHTML = `<i style="background:${SKIN_SWATCH(getSkin(e.skin))}"></i><small>${SLOT_LABELS[slot]}</small> `;
        span.append(getModelSpec(slot, e.model).name);
        return span;
      }));
    }
  }
}

/** v1.2: effects of the equipped legendary/mythic skin + mythic level upgrade. */
MainMenu.prototype.renderMythic = function renderMythic(panel, skin) {
  if (!panel) return;
  const top = skin && (skin.rarity === 'mythic' || skin.rarity === 'legendary');
  panel.hidden = !top;
  if (!top) { panel.replaceChildren(); return; }
  const owned = this.isOwned(skin.id);
  const level = skin.rarity === 'mythic' ? this.mythic.level(skin.id) : 0;
  const fx = skinFx(skin, skin.rarity === 'mythic' ? level : 1);
  const hex = v => '#' + v.toString(16).padStart(6, '0');
  panel.className = `mythic-panel rarity-${skin.rarity}`;
  const chips = [];
  if (fx.tracer !== null) chips.push(`<span class="fx-chip"><i style="background:${hex(fx.tracer)}"></i>ردّ گلوله</span>`);
  if (fx.flash !== null) chips.push(`<span class="fx-chip"><i style="background:${hex(fx.flash)}"></i>فلش دهانه</span>`);
  if (fx.kill) chips.push(`<span class="fx-chip"><i style="background:${hex(KILL_FX[fx.kill].color)}"></i>حذف: ${KILL_FX[fx.kill].name}</span>`);
  if (fx.stages > 1) chips.push(`<span class="fx-chip">کموی واکنشی ${faNum.format(fx.stages)} مرحله‌ای</span>`);
  if (skin.rarity === 'legendary') {
    panel.innerHTML = `<p class="mythic-head"><strong>افکت‌های افسانه‌ای</strong></p><div class="fx-chips">${chips.join('') || '<small>بدون افکت</small>'}</div>`;
    return;
  }
  const cards = this.mythic.cards();
  const steps = MYTHIC_LEVELS.map((t, i) => `<li class="${i < level ? 'done' : ''}"><b>${faNum.format(i + 1)}</b>${t}</li>`).join('');
  panel.innerHTML = `<p class="mythic-head"><strong>اسطوره‌ای · سطح ${faNum.format(level)} از ${faNum.format(MYTHIC_MAX)}</strong><small>کارت اسطوره‌ای: ${faNum.format(cards)}</small></p>
    <div class="fx-chips">${chips.join('')}</div><ol class="mythic-steps">${steps}</ol>
    <button type="button" class="mythic-upgrade"></button>`;
  const btn = panel.querySelector('.mythic-upgrade');
  const can = owned && level < MYTHIC_MAX && cards > 0;
  btn.disabled = !can;
  btn.textContent = level >= MYTHIC_MAX ? 'حداکثر سطح ★' : !owned ? 'اول از صندوق باز کن' : cards > 0 ? `ارتقا به سطح ${faNum.format(level + 1)} (۱ کارت)` : 'کارت اسطوره‌ای نداری — از صندوق‌ها';
  btn.addEventListener('click', () => { if (this.mythic.upgrade(skin.id)) { this.renderLoadout(); this.emit(); } });
};

/** v1.2: apply a decoded share code: models, owned+allowed skins, unlocked attachments. */
MainMenu.prototype.applyShare = function applyShare(d) {
  if (!d?.loadout) return false;
  let any = false;
  for (const [slot, e] of Object.entries(d.loadout)) {
    if (!WEAPON_MODELS[slot]?.some(m => m.id === e.model)) continue;
    const entry = this.loadout[slot]; entry.model = e.model; any = true;
    const sk = e.skin ? getSkin(e.skin) : null;
    if (sk && sk.id === e.skin && this.isOwned(sk.id) && skinAllowed(sk, e.model)) entry.skin = sk.id;
    else if (!skinAllowed(getSkin(entry.skin), e.model)) entry.skin = 'factory';
    const store = this.gunsmith?.store;
    if (store && d.builds?.[e.model]) {
      const lvl = store.level(e.model), b = {};
      for (const [k, id] of Object.entries(d.builds[e.model])) if ((getAttachment(id)?.level || 99) <= lvl) b[k] = id;
      store.builds[e.model] = normalizeBuild(b, slot);
    }
  }
  if (!any) return false;
  this.gunsmith?.store?.save();
  saveLoadout(this.storage, this.loadout);
  this.gunsmith?.onChange?.();
  this.renderLoadout(); this.emit();
  return true;
};

/** Equip a skin on the current slot from outside (e.g. crate reveal). */
MainMenu.prototype.equipSkin = function equipSkin(skinId) {
  const skin = getSkin(skinId);
  // a signature skin also switches its slot to the weapon model it was made for
  if (skin.weapon) {
    const slot = Object.keys(WEAPON_MODELS).find(k => WEAPON_MODELS[k].some(m => m.id === skin.weapon));
    if (slot) { this.slot = slot; this.loadout[slot].model = skin.weapon; }
  }
  this.update(e => { if (e.skin !== skinId) e.seed = randomSeed(); e.skin = skinId; });
  this.showTab('loadout');
};

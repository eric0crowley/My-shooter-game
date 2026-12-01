import { getOperatorSkin, loadOperator, saveOperator, defaultOperatorId, OPERATOR_SKINS } from '../characters/OperatorSkins.js';
import { getItem, getOperator, sortedOperators, sortedSkins, isUnlocked, unlockHint, unlockRule, usesPlaceholder, STATUS, hasCatalog, getCatalog } from '../characters/CharacterCatalog.js';
import { RARITY_LABELS, RARITY_COLORS } from '../progression/Rarity.js';

// v1.8 "Operator" page (design brief §6): operators sorted highest tier first, then the
// selected operator's skins. Rarity = card border + glow (mythic glow is animated); items
// the player does not have yet are greyed with a lock and a "how to get it" line. Tapping a
// locked card previews it on the 3D stage without equipping it.

export const BODY_PERK = 'مدل کامل اختصاصی: بدن، لباس و تجهیزات';
export const PLACEHOLDER_NOTE = 'نمونهٔ موقت — مدل نهایی را تیم طراحی می‌سازد';
export const REVIEW_NOTE = 'پیش‌نمایش برای تأیید صاحب پروژه';
const faNum = new Intl.NumberFormat('fa-IR');

/** Card background: the render icon when it exists, else the placeholder look's swatch. */
export function itemSwatch(item, swatch, url = (p) => p) {
  if (item?.icon) return `center/cover no-repeat url("${url(item.icon)}"), #14171c`;
  const d = getOperatorSkin(item?.id);
  if (d?.body && !d.placeholder) return `radial-gradient(circle at 50% 30%, ${RARITY_COLORS[item.rarity]}55, #14171c 70%)`;
  return swatch ? swatch(d) : '#2a2f36';
}

export class OperatorMenu {
  /** opts: { storage, swatch(skin), url(path), isOwned(id), level(), rules(), onChange(id), onPreview(id), onLocked(item), onEmote(emote, item) } */
  constructor(root, opts) {
    this.root = root; this.opts = opts;
    this.state = loadOperator(opts.storage);
    if (!this.unlocked(getItem(this.state.skin))) this.state.skin = getOperatorSkin(defaultOperatorId()).id;
    this.browse = getItem(this.state.skin)?.operatorId || defaultOperatorId();
    this.focus = this.state.skin; // card shown in the info box (may be a locked preview)
    this.render();
  }
  get skinId() { return this.state.skin; }
  ctx() { return { owned: (id) => this.opts.isOwned(id), level: this.opts.level?.() || 1, rules: this.opts.rules?.() || {} }; }
  unlocked(item) { return hasCatalog() ? !!item && isUnlocked(item, this.ctx()) : true; }

  /** Equip an item id (also accepts ≤ v1.7 op-* ids). */
  equip(id) {
    const skin = getOperatorSkin(id);
    this.state.skin = skin.id; saveOperator(this.opts.storage, this.state);
    this.browse = getItem(skin.id)?.operatorId || this.browse; this.focus = skin.id;
    this.render(); this.opts.onChange?.(skin.id);
  }

  pick(item) {
    if (!item) return;
    if (item.kind === 'operator') this.browse = item.id;
    this.focus = item.id;
    if (this.unlocked(item)) { this.equip(item.id); return; }
    this.render(); this.opts.onPreview?.(item.id); // locked: try it on, keep the equipped one saved
  }

  card(item, cls = '') {
    const b = document.createElement('button');
    const owned = this.unlocked(item);
    b.type = 'button';
    b.className = `skin-card operator-card rarity-${item.rarity} ${cls}` + (item.id === this.state.skin ? ' active' : '') + (item.id === this.focus ? ' focus' : '') + (owned ? '' : ' locked');
    b.style.setProperty('--rar', RARITY_COLORS[item.rarity]);
    b.dataset.item = item.id;
    const badge = item.status === STATUS.review ? 'تأیید' : usesPlaceholder(item) ? 'موقت' : '';
    b.innerHTML = `<i style="background:${itemSwatch(item, this.opts.swatch, this.opts.url)}"></i><strong></strong><small>${RARITY_LABELS[item.rarity]}</small>${badge ? `<em class="op-badge">${badge}</em>` : ''}${owned ? '' : '<b class="op-lock" aria-hidden="true">🔒</b>'}`;
    b.querySelector('strong').textContent = item.name;
    b.title = owned ? item.name : `${item.name} — ${unlockHint(item, this.ctx().rules, (n) => faNum.format(n))}`;
    b.addEventListener('click', () => this.pick(item));
    return b;
  }

  render() {
    const grid = this.root.querySelector('#operator-grid'), skins = this.root.querySelector('#operator-skins');
    const info = this.root.querySelector('#operator-info'), label = this.root.querySelector('#operator-skins-label');
    if (!grid) return;
    if (!hasCatalog()) { // no catalogue (offline fallback): legacy procedural list
      grid.replaceChildren(...OPERATOR_SKINS.slice(0, 3).map(s => { const b = document.createElement('button'); b.type = 'button'; b.className = 'skin-card operator-card'; b.textContent = s.name; b.addEventListener('click', () => this.equip(s.id)); return b; }));
      return;
    }
    grid.replaceChildren(...sortedOperators().filter(op => !getCatalog().testVisualsOnly || op.status === STATUS.ready).map(op => this.card(op, op.id === this.browse ? 'browsing' : '')));
    const op = getOperator(this.browse);
    if (skins) {
      const list = op ? [op, ...sortedSkins(op.id)].filter(it => !getCatalog().testVisualsOnly || it.status === STATUS.ready) : [];
      skins.replaceChildren(...list.map(it => this.card(it, it.kind === 'operator' ? 'base-skin' : '')));
      if (label) { label.textContent = op ? `اسکین‌های ${op.name}` : ''; label.hidden = !op; }
      skins.hidden = !op;
    }
    if (info) this.renderInfo(info, getItem(this.focus) || getItem(this.state.skin));
  }

  renderInfo(info, item) {
    if (!item) { info.replaceChildren(); return; }
    const owned = this.unlocked(item), rules = this.ctx().rules;
    const rule = unlockRule(item, rules);
    info.className = `operator-info rarity-${item.rarity}` + (item.rarity === 'mythic' ? ' mythic-glow' : '');
    info.style.setProperty('--rar', RARITY_COLORS[item.rarity]);
    info.innerHTML = '<strong></strong><small></small><p class="op-how"></p><p class="op-note"></p><p class="op-lore"></p>';
    info.querySelector('strong').textContent = item.name;
    const kind = item.kind === 'operator' ? 'اپراتور' : item.type === 'texture' ? 'اسکین محیطی' : 'اسکین تم‌دار';
    info.querySelector('small').textContent = `${RARITY_LABELS[item.rarity]} · ${kind}`;
    info.querySelector('.op-how').textContent = item.id === this.state.skin ? '✓ مجهز است'
      : owned ? 'داری — برای مجهز کردن بزن' : `🔒 ${unlockHint(item, rules, (n) => faNum.format(n))}`;
    info.querySelector('.op-note').textContent = item.status === STATUS.review ? REVIEW_NOTE : usesPlaceholder(item) ? PLACEHOLDER_NOTE : '';
    info.querySelector('.op-lore').textContent = item.lore || '';
    // v1.8 emotes and dances (own-rig operators): try them on the lobby stage
    const emotes = (item.emotes || []);
    if (emotes.length && this.opts.onEmote) {
      for (const kind of ['emote', 'dance']) {
        const list = emotes.filter(e => e.kind === kind);
        if (!list.length) continue;
        const row = document.createElement('div'); row.className = 'op-emotes';
        const h = document.createElement('small'); h.textContent = kind === 'dance' ? 'رقص‌ها' : 'حرکت‌ها'; row.append(h);
        for (const e of list) {
          const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'op-emote'; btn.textContent = e.name;
          btn.addEventListener('click', () => this.opts.onEmote(e, item));
          row.append(btn);
        }
        info.append(row);
      }
    }
    if (!owned && rule.type === 'crate') {
      const go = document.createElement('button'); go.type = 'button'; go.className = 'op-go-crates'; go.textContent = 'صندوق‌ها';
      go.addEventListener('click', () => this.opts.onLocked?.(item));
      info.append(go);
    }
  }
}

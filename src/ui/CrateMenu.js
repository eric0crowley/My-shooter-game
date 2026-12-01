import { CRATES, crateOdds, buildReel, getCrate, getProgression, poolOf } from '../progression/Crates.js';
import { MYTHIC_CARD_PRICE } from '../progression/SkinFx.js';
import { RARITY_LABELS, RARITY_COLORS, RARITY_ORDER } from '../progression/Rarity.js';

const faNum = new Intl.NumberFormat('fa-IR');
const faPct = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 2 });
const dupNote = () => getProgression().duplicates.mode === 'coins' ? 'آیتم تکراری به سکه تبدیل می‌شود.' : '';
const CARD_W = 118; // px incl. gap, must match .reel-card width + margin in CSS

/**
 * Crate page: crate cards, odds sheet, the spinning reel and the reveal.
 * opts: { wallet, swatch(skin) -> css background, onWin(result), onEquip(skin), sound }
 */
export class CrateMenu {
  constructor(root, opts) {
    this.root = root; this.opts = opts; this.wallet = opts.wallet;
    this.busy = false;
    this.els = {
      list: root.querySelector('#crate-list'),
      reel: root.querySelector('#crate-reel'),
      strip: root.querySelector('#crate-strip'),
      odds: root.querySelector('#crate-odds'),
      reveal: root.querySelector('#crate-reveal'),
    };
    // Skip: click/tap the reel (or press Space/Enter while it spins).
    this.els.reel?.addEventListener('click', () => this.skip());
    addEventListener('keydown', (e) => { if (this.busy && (e.code === 'Space' || e.code === 'Enter')) { e.preventDefault(); this.skip(); } });
    this.render();
      }

  coinsText() { return faNum.format(this.wallet.coins); }

  render() { this.renderList(); this.updateCoins(); }

  updateCoins() {
    for (const el of document.querySelectorAll('[data-coins]')) el.textContent = this.coinsText();
    for (const el of document.querySelectorAll('[data-owned]')) el.textContent = `${faNum.format(Object.values(this.wallet.crates || {}).reduce((a, b) => a + b, 0))} صندوق`;
  }

  renderList() {
    const { list } = this.els; if (!list) return;
    // v1.8: crates are earned by playing (progression.json → earn); the card shows how many you have
    list.replaceChildren(...CRATES.map((crate) => {
      const card = document.createElement('article');
      const have = this.wallet.crateCount(crate.id);
      card.className = 'crate-card' + (have ? ' has-crates' : ''); card.style.setProperty('--crate', crate.color);
      const pity = crate.pity ? `<small class="crate-pity">تضمین رده‌های بالا: ${faNum.format(Math.max(0, crate.pity - (this.wallet.pity[crate.id] || 0)))} بازکردن دیگر</small>` : '<small class="crate-pity">&nbsp;</small>';
      card.innerHTML = `<div class="crate-art" aria-hidden="true"><i></i><b class="crate-count">×${faNum.format(have)}</b></div><strong></strong><small class="crate-blurb"></small>${pity}
        <div class="crate-actions"><button type="button" class="crate-open">${have ? 'باز کن' : 'نداری'}</button><button type="button" class="crate-odds-btn" title="احتمال‌ها">٪</button></div>`;
      card.querySelector('strong').textContent = crate.name;
      card.querySelector('.crate-blurb').textContent = poolOf(crate).length ? crate.blurb : 'فعلاً آیتم آماده‌ای ندارد؛ صندوق‌های شما محفوظ‌اند.';
      const open = card.querySelector('.crate-open');
      if (!poolOf(crate).length) open.textContent = 'به‌زودی';
      open.disabled = this.busy || !this.wallet.canOpen(crate);
      open.addEventListener('click', () => this.open(crate.id));
      card.querySelector('.crate-odds-btn').addEventListener('click', () => this.showOdds(crate.id));
      return card;
    }), this.cardShop(), this.earnSheet());
  }

  /** How crates are earned (straight from progression.json). */
  earnSheet() {
    const el = document.createElement('article');
    el.className = 'crate-card crate-earn';
    const rules = getProgression().earn;
    el.innerHTML = '<strong>چطور صندوق بگیرم؟</strong><ul></ul><small class="crate-blurb">صندوق خریدنی نیست؛ فقط با بازی کردن به دست می‌آید.</small>';
    el.querySelector('ul').replaceChildren(...rules.map(r => { const li = document.createElement('li'); li.textContent = `${r.label} ← ${getCrate(r.crate)?.name || r.crate}${r.count > 1 ? ` ×${faNum.format(r.count)}` : ''}`; return li; }));
    return el;
  }

  /** v1.2: mythic card (levels a mythic skin up by one). */
  cardShop() {
    const card = document.createElement('article');
    card.className = 'crate-card mythic-card-shop'; card.style.setProperty('--crate', '#ff3b4a');
    card.innerHTML = `<div class="crate-art" aria-hidden="true"><i></i></div><strong>کارت اسطوره‌ای</strong><small class="crate-blurb">یک سطح ارتقا برای اسکین اسطوره‌ای (تا سطح ۸). تکراری‌های افسانه‌ای و اسطوره‌ای هم کارت می‌دهند.</small>
      <small class="crate-pity">داری: ${faNum.format(this.wallet.cards || 0)} کارت</small>
      <div class="crate-actions"><button type="button" class="crate-open"><b>◈ ${faNum.format(MYTHIC_CARD_PRICE)}</b> بخر</button></div>`;
    const buy = card.querySelector('.crate-open');
    buy.disabled = this.busy || this.wallet.coins < MYTHIC_CARD_PRICE;
    buy.addEventListener('click', () => { if (this.wallet.buyCard?.()) { this.opts.sound?.reveal?.('legendary'); this.updateCoins(); this.renderList(); this.opts.onWin?.(); } });
    return card;
  }

  showOdds(crateId) {
    const crate = getCrate(crateId); const { odds } = this.els; if (!crate || !odds) return;
    const o = crateOdds(crate);
    odds.hidden = false;
    odds.innerHTML = `<p class="odds-title"></p>` + RARITY_ORDER.filter(r => o[r]).map(r =>
      `<div class="odds-row" style="--rar:${RARITY_COLORS[r]}"><span>${RARITY_LABELS[r]}</span><i><b style="width:${Math.max(2, o[r])}%"></b></i><small>${faPct.format(o[r])}٪</small></div>`).join('') +
      (crate.pity ? `<p class="odds-note">اگر ${faNum.format(crate.pity)} بار پشت سر هم رده‌های بالا نیاید، بار بعد حتماً می‌آید. ${dupNote()}</p>` : `<p class="odds-note">${dupNote()}</p>`) +
      `<p class="odds-note">${faNum.format(poolOf(crate).length)} آیتم در این صندوق.</p>`;
    odds.querySelector('.odds-title').textContent = `احتمال‌های ${crate.name}`;
  }

  card(skin) {
    const el = document.createElement('div');
    el.className = `reel-card rarity-${skin.rarity}`; el.style.setProperty('--rar', RARITY_COLORS[skin.rarity]);
    el.innerHTML = `<i style="background:${this.opts.swatch(skin)}"></i><strong></strong><small>${RARITY_LABELS[skin.rarity]}</small>`;
    el.querySelector('strong').textContent = skin.name;
    return el;
  }

  open(crateId, rand = Math.random) {
    if (this.busy) return null;
    const result = this.wallet.open(crateId, rand);
    if (!result) return null;
    this.busy = true; this.updateCoins(); this.renderList();
    const { strip, reel, reveal, odds } = this.els;
    if (odds) odds.hidden = true;
    if (reveal) reveal.hidden = true;
    const { reel: items, winIndex } = buildReel(result.crate, result.skin, rand);
    strip.replaceChildren(...items.map(s => this.card(s)));
    reel.hidden = false; reel.classList.remove('done');
    this.opts.sound?.open?.();
    const reduce = matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const duration = reduce ? 600 : 5600;
    // land somewhere inside the winning card, not always dead-centre
    const jitter = (rand() - .5) * CARD_W * .6;
    const target = winIndex * CARD_W + CARD_W / 2 - reel.clientWidth / 2 + jitter;
    strip.style.transition = 'none'; strip.style.transform = 'translateX(0)';
    void strip.offsetWidth;
    strip.style.transition = `transform ${duration}ms cubic-bezier(.08,.72,.16,1)`;
    // RTL page: the strip runs left→right in LTR inside the reel
    strip.style.transform = `translateX(${-target}px)`;
    // ticking: one click per card passing the marker
    let last = -1; const t0 = performance.now();
    const tick = () => {
      if (!this.busy) return;
      const m = new DOMMatrixReadOnly(getComputedStyle(strip).transform);
      const idx = Math.floor((-m.m41 + reel.clientWidth / 2) / CARD_W);
      if (idx !== last) { last = idx; this.opts.sound?.tick?.(); }
      if (performance.now() - t0 < duration + 50) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    this.spin = { result, winIndex, target };
    this.pending = setTimeout(() => this.finish(result, winIndex), duration + 120);
    return result;
  }

  skip() {
    if (!this.busy || !this.spin) return;
    clearTimeout(this.pending);
    const { strip } = this.els;
    strip.style.transition = 'none';
    strip.style.transform = `translateX(${-this.spin.target}px)`;
    this.finish(this.spin.result, this.spin.winIndex);
  }

  finish(result, winIndex) {
    if (!this.busy) return;
    this.busy = false; this.spin = null;
    const { strip, reel, reveal } = this.els;
    reel.classList.add('done');
    strip.children[winIndex]?.classList.add('winner');
    this.opts.sound?.reveal?.(result.skin.rarity);
    if (reveal) {
      reveal.hidden = false;
      reveal.style.setProperty('--rar', RARITY_COLORS[result.skin.rarity]);
      reveal.className = `crate-reveal rarity-${result.skin.rarity}`;
      reveal.innerHTML = `<i style="background:${this.opts.swatch(result.skin)}"></i><div><small>${RARITY_LABELS[result.skin.rarity]}${result.pityHit ? ' · تضمینی' : ''}</small><strong></strong>
        <p></p></div><button type="button" class="crate-equip">مجهز کن</button>`;
      reveal.querySelector('strong').textContent = result.skin.name;
      reveal.querySelector('p').textContent = result.duplicate ? (result.refund ? `تکراری بود: ${faNum.format(result.refund)} سکه گرفتی${result.cards ? ` + ${faNum.format(result.cards)} کارت اسطوره‌ای` : ''}.` : 'تکراری بود.') : 'به مجموعه‌ات اضافه شد.';
      reveal.querySelector('.crate-equip').addEventListener('click', () => this.opts.onEquip?.(result.skin));
    }
    this.updateCoins(); this.renderList();
    this.opts.onWin?.(result);
  }
}

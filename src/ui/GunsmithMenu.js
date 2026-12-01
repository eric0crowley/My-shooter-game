// v1.2 Gunsmith panel inside the loadout page: 9 slots, attachment cards with
// pros/cons and unlock level, before/after stat bars, presets and share code.
import { GS_SLOTS, ATTACHMENTS, MAX_ATTACHMENTS, WEAPON_LEVEL_KILLS, fits, canEquip, attachmentNotes, buildStats, gunsmithBars, encodeShare, decodeShare } from '../progression/Gunsmith.js';
import { WEAPONS } from '../player/Weapon.js';
import { getModelSpec, applyModelStats } from '../progression/Loadout.js';

const faNum = new Intl.NumberFormat('fa-IR');

export function modelBaseStats(weaponSlot, modelId) {
  const base = WEAPONS.find(w => w.id === weaponSlot); const spec = getModelSpec(weaponSlot, modelId);
  return buildStats({ ...base, ...applyModelStats(base, spec) }, {});
}

export class GunsmithMenu {
  /** opts: { store, getLoadout(), onChange(), applyShare(decoded) → bool } */
  constructor(el, opts) {
    this.el = el; this.opts = opts; this.slotId = 'optic'; this.msg = '';
  }

  render(weaponSlot, modelId) {
    const el = this.el; if (!el) return;
    const { store } = this.opts;
    const level = store.level(modelId), kills = store.kills[modelId] || 0;
    const build = store.build(modelId, weaponSlot);
    const count = Object.keys(build).length;
    const next = WEAPON_LEVEL_KILLS[level];
    const base = modelBaseStats(weaponSlot, modelId);
    const after = buildStats(base, build);
    el.innerHTML = `<p class="gs-head"><strong>گان‌اسمیت</strong><span>سطح سلاح ${faNum.format(level)}${next ? ` · ${faNum.format(kills)} از ${faNum.format(next)} حذف` : ' · حداکثر'}</span><span class="gs-count${count >= MAX_ATTACHMENTS ? ' full' : ''}">قطعه ${faNum.format(count)} از ${faNum.format(MAX_ATTACHMENTS)}</span></p>
      <div class="gs-slots" role="tablist"></div><div class="gs-options"></div><div class="gs-bars"></div>
      <div class="gs-share"><input class="gs-code" dir="ltr" spellcheck="false" aria-label="کد لودآوت" /><button type="button" class="gs-copy">کپی کد</button><button type="button" class="gs-apply">اعمال کد</button></div>
      <div class="gs-presets"></div><p class="gs-msg" aria-live="polite"></p>`;
    const slots = el.querySelector('.gs-slots');
    slots.replaceChildren(...GS_SLOTS.map((s) => {
      const any = ATTACHMENTS.some(a => a.slot === s.id && fits(a, weaponSlot));
      const b = document.createElement('button'); b.type = 'button';
      const cur = ATTACHMENTS.find(a => a.id === build[s.id]);
      b.className = 'gs-slot' + (s.id === this.slotId ? ' active' : '') + (cur ? ' filled' : '') + (any ? '' : ' na');
      b.disabled = !any;
      b.innerHTML = `<small></small><strong></strong>`;
      b.querySelector('small').textContent = s.name; b.querySelector('strong').textContent = cur ? cur.name : '—';
      b.addEventListener('click', () => { this.slotId = s.id; this.msg = ''; this.render(weaponSlot, modelId); });
      return b;
    }));
    if (!ATTACHMENTS.some(a => a.slot === this.slotId && fits(a, weaponSlot))) this.slotId = 'muzzle';
    const opts = el.querySelector('.gs-options');
    const list = ATTACHMENTS.filter(a => a.slot === this.slotId && fits(a, weaponSlot));
    const none = document.createElement('button'); none.type = 'button';
    none.className = 'gs-att' + (!build[this.slotId] ? ' active' : ''); none.innerHTML = '<strong>بدون قطعه</strong><small>آمار پایهٔ سلاح</small>';
    none.addEventListener('click', () => this.set(weaponSlot, modelId, null));
    opts.replaceChildren(none, ...list.map((a) => {
      const b = document.createElement('button'); b.type = 'button';
      const why = build[this.slotId] === a.id ? '' : canEquip(build, a.id, weaponSlot, level);
      const locked = a.level > level;
      b.className = 'gs-att' + (build[this.slotId] === a.id ? ' active' : '') + (locked ? ' locked' : '');
      b.innerHTML = `<strong></strong><span class="gs-notes"></span>${locked ? `<em>🔒 سطح ${faNum.format(a.level)}</em>` : ''}`;
      b.querySelector('strong').textContent = a.name;
      const notes = b.querySelector('.gs-notes');
      for (const n of attachmentNotes(a)) { const i = document.createElement('i'); i.className = n.good ? 'pro' : 'con'; i.textContent = n.text; notes.append(i); }
      b.title = why || a.name;
      // preview: hovering/pressing shows its effect on the bars
      b.addEventListener('pointerenter', () => this.bars(base, buildStats(base, { ...build, [this.slotId]: a.id })));
      b.addEventListener('pointerleave', () => this.bars(base, after));
      b.addEventListener('click', () => this.set(weaponSlot, modelId, a.id));
      return b;
    }));
    this.bars(base, after);
    const code = el.querySelector('.gs-code');
    code.value = encodeShare(this.opts.getLoadout(), store.builds);
    el.querySelector('.gs-copy').addEventListener('click', async () => {
      code.select();
      try { await navigator.clipboard.writeText(code.value); this.say('کد کپی شد'); } catch { try { document.execCommand('copy'); this.say('کد کپی شد'); } catch { this.say('کد را دستی کپی کن'); } }
    });
    el.querySelector('.gs-apply').addEventListener('click', () => {
      const d = decodeShare(code.value);
      if (!d) { this.say('کد معتبر نیست'); return; }
      this.say(this.opts.applyShare(d) ? 'لودآوت اعمال شد' : 'کد معتبر نیست');
    });
    const presets = el.querySelector('.gs-presets');
    const save = document.createElement('button'); save.type = 'button'; save.className = 'gs-preset save'; save.textContent = '+ ذخیرهٔ لودآوت';
    save.addEventListener('click', () => {
      const name = store.savePreset(`لودآوت ${faNum.format(store.presets.length + 1)}`, encodeShare(this.opts.getLoadout(), store.builds));
      this.msg = `«${name}» ذخیره شد`; this.render(weaponSlot, modelId);
    });
    presets.replaceChildren(...store.presets.map((p) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'gs-preset'; b.textContent = p.name; b.title = 'بارگذاری';
      b.addEventListener('click', () => { const d = decodeShare(p.code); if (d && this.opts.applyShare(d)) this.say(`«${p.name}» بارگذاری شد`); });
      const x = document.createElement('i'); x.textContent = '×'; x.title = 'حذف';
      x.addEventListener('click', (e) => { e.stopPropagation(); store.removePreset(p.name); this.render(weaponSlot, modelId); });
      b.append(x); return b;
    }), save);
    this.say(this.msg);
  }

  bars(base, after) {
    const box = this.el.querySelector('.gs-bars'); if (!box) return;
    box.replaceChildren(...gunsmithBars(base, after).map((b) => {
      const row = document.createElement('div'); row.className = 'stat-row gs-bar';
      const d = Math.round((b.after - b.before) * 100);
      row.innerHTML = `<span></span><i><b style="width:${Math.round(Math.min(b.before, b.after) * 100)}%"></b><u class="${d >= 0 ? 'up' : 'down'}" style="inset-inline-start:${Math.round(Math.min(b.before, b.after) * 100)}%;width:${Math.abs(d)}%"></u></i><small class="${d > 0 ? 'up' : d < 0 ? 'down' : ''}">${d ? (d > 0 ? '+' : '−') + faNum.format(Math.abs(d)) : ''}</small>`;
      row.querySelector('span').textContent = b.label;
      return row;
    }));
  }

  set(weaponSlot, modelId, attId) {
    const why = this.opts.store.setAttachment(modelId, weaponSlot, this.slotId, attId);
    this.msg = why;
    this.render(weaponSlot, modelId);
    if (!why) this.opts.onChange();
  }

  say(t) { const m = this.el.querySelector('.gs-msg'); if (m) m.textContent = t || ''; this.msg = ''; }
}

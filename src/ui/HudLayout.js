import { HUD_MIN_TARGET, auditHudBoxes, collectHudBoxes, createSafeAreaProbe, readSafeArea, hudIssueText } from './HudSafety.js';

// v0.7 HUD layout editor (inspired by CoD Mobile "Customize" controls):
// drag any HUD element / touch button, resize it, change its transparency,
// keep 3 saved layouts and share a layout as a short code.
//
// Each element keeps its normal CSS anchor; the layout only stores an offset
// (in % of the viewport, so it survives rotation and other screen sizes), a
// scale and an opacity. They are applied with the individual CSS `translate`
// and `scale` properties, so they never fight existing `transform`s.

export const HUD_KEY = 'rof-hud-v1';
export const LAYOUT_SLOTS = 3;
export const CODE_PREFIX = 'ROF1-';
export const LIMITS = { offset: 95, scaleMin: .5, scaleMax: 1.8, opacityMin: .15, opacityMax: 1 };

export const HUD_ELEMENTS = [
  { id: 'top-bar', label: 'نوار امتیاز' },
  { id: 'bottom-left', label: 'سلامتی' },
  { id: 'bottom-right', label: 'سلاح و مهمات' },
  { id: 'radar', label: 'رادار' },
  { id: 'kill-feed', label: 'فهرست حذف' },
  { id: 'move-pad', label: 'دستهٔ حرکت', touch: true },
  { id: 'touch-fire', label: 'شلیک', touch: true },
  { id: 'touch-aim', label: 'نشانه', touch: true },
  { id: 'touch-reload', label: 'خشاب', touch: true },
  { id: 'touch-switch', label: 'تعویض سلاح', touch: true },
  { id: 'touch-jump', label: 'پرش', touch: true },
  { id: 'touch-sprint', label: 'دویدن', touch: true },
  { id: 'touch-crouch', label: 'نشستن', touch: true },
  { id: 'touch-grenade', label: 'نارنجک', touch: true },
  { id: 'touch-altfire', label: 'حالت آتش', touch: true },
  { id: 'touch-melee', label: 'ضربهٔ چاقو', touch: true },
  { id: 'touch-tactical', label: 'نارنجک تاکتیکی', touch: true },
  { id: 'touch-ping', label: 'پینگ و فرمان', touch: true },
  { id: 'view-toggle', label: 'دید اول/سوم‌شخص' },
];

export const HUD_PRESETS = Object.freeze({
  classic: Object.freeze({
    id: 'classic',
    label: 'دو شست کلاسیک',
    layout: Object.freeze({}),
  }),
  claw4: Object.freeze({
    id: 'claw4',
    label: '۴ انگشتی (Claw)',
    layout: Object.freeze({
      'touch-fire': { x: -64, y: -48, s: 1.05, o: 0.9 },
      'touch-aim': { x: 4, y: -40, s: 1.05, o: 0.92 },
      'touch-jump': { x: 2, y: -22, s: 0.95, o: 0.9 },
      'touch-crouch': { x: -2, y: -12, s: 0.95, o: 0.9 },
      'touch-melee': { x: -10, y: -26, s: 0.95, o: 0.9 },
      'touch-tactical': { x: -12, y: -12, s: 0.9, o: 0.88 },
      'touch-ping': { x: -4, y: 12, s: 0.88, o: 0.88 },
    }),
  }),
  compact: Object.freeze({
    id: 'compact',
    label: 'جمع‌وجور',
    layout: Object.freeze({
      'move-pad': { x: 2, y: -2, s: 0.9, o: 0.85 },
      'touch-fire': { x: -2, y: -2, s: 0.9, o: 0.88 },
      'touch-aim': { x: 3, y: 3, s: 0.85, o: 0.85 },
      'touch-reload': { x: 2, y: 3, s: 0.85, o: 0.85 },
      'touch-switch': { x: 1, y: 3, s: 0.85, o: 0.85 },
      'touch-jump': { x: 0, y: 3, s: 0.85, o: 0.85 },
      'touch-melee': { x: 2, y: 1, s: 0.85, o: 0.85 },
      'touch-tactical': { x: 1, y: 1, s: 0.85, o: 0.85 },
      'touch-ping': { x: 0, y: 1, s: 0.82, o: 0.82 },
    }),
  }),
});

export function presetLayout(presetId) {
  const preset = HUD_PRESETS[presetId];
  return preset ? normalizeLayout(preset.layout) : null;
}
const IDS = HUD_ELEMENTS.map(e => e.id);

export const DEFAULT_ENTRY = Object.freeze({ x: 0, y: 0, s: 1, o: 1 });

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const round = (v, p = 100) => Math.round(v * p) / p;

export function normalizeEntry(e) {
  const src = e && typeof e === 'object' ? e : {};
  return {
    x: round(clamp(num(src.x, 0), -LIMITS.offset, LIMITS.offset), 10),
    y: round(clamp(num(src.y, 0), -LIMITS.offset, LIMITS.offset), 10),
    s: round(clamp(num(src.s, 1), LIMITS.scaleMin, LIMITS.scaleMax)),
    o: round(clamp(num(src.o, 1), LIMITS.opacityMin, LIMITS.opacityMax)),
  };
}

/** A layout only contains elements that differ from the default. */
export function normalizeLayout(layout) {
  const out = {};
  if (!layout || typeof layout !== 'object') return out;
  for (const id of IDS) {
    if (!layout[id]) continue;
    const e = normalizeEntry(layout[id]);
    if (e.x || e.y || e.s !== 1 || e.o !== 1) out[id] = e;
  }
  return out;
}

export function snapValue(v, step) { return step > 0 ? Math.round(v / step) * step : v; }

export function encodeLayout(layout) {
  const l = normalizeLayout(layout);
  // compact: index:x,y,s,o;...
  const body = IDS.map((id, i) => l[id] ? `${i.toString(36)}:${l[id].x},${l[id].y},${l[id].s},${l[id].o}` : null).filter(Boolean).join(';');
  const b64 = typeof btoa === 'function' ? btoa(body) : Buffer.from(body, 'binary').toString('base64');
  return CODE_PREFIX + b64.replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}

export function decodeLayout(code) {
  if (typeof code !== 'string') return null;
  const trimmed = code.trim();
  if (!trimmed.startsWith(CODE_PREFIX)) return null;
  let b64 = trimmed.slice(CODE_PREFIX.length).replace(/-/g, '+').replace(/_/g, '/');
  if (!/^[A-Za-z0-9+/]*$/.test(b64) || b64.length > 2000) return null;
  while (b64.length % 4) b64 += '=';
  let body;
  try { body = typeof atob === 'function' ? atob(b64) : Buffer.from(b64, 'base64').toString('binary'); } catch { return null; }
  if (body === '') return {};
  const layout = {};
  for (const part of body.split(';')) {
    const m = /^([0-9a-z]+):(-?[\d.]+),(-?[\d.]+),([\d.]+),([\d.]+)$/.exec(part);
    if (!m) return null;
    const id = IDS[parseInt(m[1], 36)];
    if (!id) return null;
    layout[id] = { x: +m[2], y: +m[3], s: +m[4], o: +m[5] };
  }
  return normalizeLayout(layout);
}

export class HudLayouts {
  constructor(storage) {
    this.storage = storage;
    let d = {};
    try { d = JSON.parse(storage?.getItem(HUD_KEY) || '{}') || {}; } catch { d = {}; }
    const slots = Array.isArray(d.slots) ? d.slots : [];
    this.slots = Array.from({ length: LAYOUT_SLOTS }, (_, i) => normalizeLayout(slots[i]));
    this.active = Number.isInteger(d.active) ? clamp(d.active, 0, LAYOUT_SLOTS - 1) : 0;
    this.snap = d.snap !== false;
  }
  get current() { return this.slots[this.active]; }
  set current(layout) { this.slots[this.active] = normalizeLayout(layout); }
  save() {
    if (!this.storage?.setItem) return false;
    try { this.storage.setItem(HUD_KEY, JSON.stringify({ slots: this.slots, active: this.active, snap: this.snap })); return true; } catch { return false; }
  }
}

const TOUCH_IDS = new Set(HUD_ELEMENTS.filter((e) => e.touch).map((e) => e.id));

// v1.9.1: the "how big are my buttons" preference lives here as well as in Settings, because the HUD
// EDITOR calls applyLayout itself (drag, refresh, close). Those calls used to fall back to 1 and the
// player's slider was silently undone the moment they opened the editor.
let globalTouchScale = 1;
/** Set the global touch-button scale (the settings slider). Returns the clamped value. */
export function setTouchScale(value) {
  globalTouchScale = clamp(num(value, 1), LIMITS.scaleMin, LIMITS.scaleMax);
  return globalTouchScale;
}

/**
 * Apply a saved layout. `touchScale` is the global "how big are my buttons" preference (v1.9): touch
 * buttons get it multiplied on top of their own saved scale, so the slider keeps working for players
 * who have already resized individual buttons. Everything is clamped to the layout limits.
 * Defaults to the value set with setTouchScale(), so every caller (editor included) agrees.
 */
export function applyLayout(layout, doc = document, { touchScale = globalTouchScale } = {}) {
  const global = clamp(num(touchScale, 1), LIMITS.scaleMin, LIMITS.scaleMax);
  for (const id of IDS) {
    const el = doc.getElementById(id); if (!el) continue;
    const e = layout[id] || DEFAULT_ENTRY;
    const scale = TOUCH_IDS.has(id) ? clamp(e.s * global, LIMITS.scaleMin, LIMITS.scaleMax) : e.s;
    el.style.translate = e.x || e.y ? `${e.x}vw ${e.y}vh` : '';
    el.style.scale = scale !== 1 ? String(round(scale)) : '';
    el.style.opacity = e.o !== 1 ? String(e.o) : '';
  }
}

const faNum = new Intl.NumberFormat('fa-IR');

/** Full-screen editor. Shows the HUD + touch controls with handles over the game. */
export class HudEditor {
  constructor({ layouts, onClose, isTouch = false, doc = globalThis.document }) {
    this.doc = doc; this.win = doc.defaultView;
    this.original = { slots: structuredClone(layouts.slots), active: layouts.active, snap: layouts.snap };
    this.layouts = layouts; this.onClose = onClose; this.isTouch = isTouch;
    this.draft = structuredClone(layouts.current);
    this.selected = null;
    this.bar = null;
  }

  open() {
    this.doc.body.classList.add('hud-editing');
    this.bar = this.doc.createElement('div');
    this.bar.id = 'hud-editor';
    this.bar.innerHTML = `
      <div class="he-row he-top">
        <strong>ویرایش چیدمان HUD</strong>
        <div class="he-slots" role="tablist" aria-label="چیدمان‌های ذخیره‌شده"></div>
        <div class="he-presets" role="group" aria-label="پیش‌تنظیم‌های لمسی"></div>
        <label class="he-snap"><input type="checkbox" /> چسبیدن به شبکه</label>
      </div>
      <div class="he-row he-sel">
        <span class="he-name">یک دکمه یا پنل را انتخاب کن و بکش</span>
        <label>اندازه <input class="he-scale" type="range" min="${LIMITS.scaleMin * 100}" max="${LIMITS.scaleMax * 100}" step="5" /><output class="he-scale-v"></output></label>
        <label>شفافیت <input class="he-opacity" type="range" min="${LIMITS.opacityMin * 100}" max="100" step="5" /><output class="he-opacity-v"></output></label>
        <button type="button" class="he-reset-one">بازنشانی این</button>
      </div>
      <div class="he-row he-actions">
        <button type="button" class="he-copy-slot">کپی از اسلات دیگر</button>
        <button type="button" class="he-export">کپی کد چیدمان</button>
        <button type="button" class="he-import">واردکردن کد</button>
        <button type="button" class="he-reset-all">پیش‌فرض</button>
        <span class="he-msg" aria-live="polite"></span>
        <button type="button" class="he-dock" title="جابه‌جایی نوار ویرایش بالا/پایین">⇅ نوار</button>
        <button type="button" class="he-cancel">انصراف</button>
        <button type="button" class="he-save">ذخیره و خروج</button>
      </div>
      <p class="he-safety" role="status" aria-live="polite"></p>`;
    this.doc.body.append(this.bar);
    const q = (s) => this.bar.querySelector(s);
    this.ui = { scale: q('.he-scale'), scaleV: q('.he-scale-v'), opacity: q('.he-opacity'), opacityV: q('.he-opacity-v'), name: q('.he-name'), msg: q('.he-msg'), slots: q('.he-slots'), presets: q('.he-presets'), snap: q('.he-snap input'), safety: q('.he-safety') };
    this.ui.snap.checked = this.layouts.snap;
    this.ui.snap.addEventListener('change', () => { this.layouts.snap = this.ui.snap.checked; });
    this.ui.scale.addEventListener('input', () => this.patch({ s: this.ui.scale.value / 100 }));
    this.ui.opacity.addEventListener('input', () => this.patch({ o: this.ui.opacity.value / 100 }));
    q('.he-reset-one').addEventListener('click', () => { if (this.selected) { delete this.draft[this.selected]; this.refresh(); } });
    q('.he-reset-all').addEventListener('click', () => { this.draft = {}; this.refresh(); this.flash('چیدمان پیش‌فرض برگشت'); });
    q('.he-copy-slot').addEventListener('click', () => {
      const next = (this.layouts.active + 1) % LAYOUT_SLOTS;
      this.draft = structuredClone(this.layouts.slots[next] || {});
      this.selected = null; this.refresh();
      this.flash(`از چیدمان ${faNum.format(next + 1)} کپی شد`);
    });
    q('.he-export').addEventListener('click', () => this.exportCode());
    q('.he-import').addEventListener('click', () => this.importCode());
    q('.he-dock').addEventListener('click', () => { this.bar.classList.toggle('dock-bottom'); this.scheduleSafety(); });
    q('.he-cancel').addEventListener('click', () => this.close(false));
    q('.he-save').addEventListener('click', () => this.close(true));
    this.renderSlots();
    this.renderPresets();
    this.handles = HUD_ELEMENTS.map((meta) => {
      const el = this.doc.getElementById(meta.id); if (!el) return null;
      el.classList.add('hud-editable'); el.dataset.hudLabel = meta.label;
      const down = (e) => this.startDrag(e, meta.id);
      el.addEventListener('pointerdown', down, true);
      return { el, down };
    }).filter(Boolean);
    this.keyHandler = (e) => this.onKey(e);
    this.win.addEventListener('keydown', this.keyHandler, true);
    this.safeProbe = createSafeAreaProbe(this.doc);
    this.resizeHandler = () => this.scheduleSafety();
    this.win.addEventListener('resize', this.resizeHandler);
    this.refresh();
  }

  renderSlots() {
    this.ui.slots.replaceChildren(...Array.from({ length: LAYOUT_SLOTS }, (_, i) => {
      const b = this.doc.createElement('button');
      b.type = 'button'; b.className = 'he-slot' + (i === this.layouts.active ? ' active' : '');
      b.textContent = `چیدمان ${faNum.format(i + 1)}`;
      b.addEventListener('click', () => {
        this.layouts.slots[this.layouts.active] = normalizeLayout(this.draft);
        this.layouts.active = i; this.draft = structuredClone(this.layouts.current);
        this.renderSlots(); this.refresh();
      });
      return b;
    }));
  }

  renderPresets() {
    if (!this.ui?.presets) return;
    this.ui.presets.replaceChildren(...Object.values(HUD_PRESETS).map((preset) => {
      const b = this.doc.createElement('button');
      b.type = 'button'; b.className = 'he-preset';
      b.textContent = preset.label;
      b.addEventListener('click', () => {
        this.draft = presetLayout(preset.id) || {};
        this.selected = null;
        this.refresh();
        this.flash(`پیش‌تنظیم «${preset.label}» اعمال شد`);
      });
      return b;
    }));
  }

  entry(id) { return { ...DEFAULT_ENTRY, ...(this.draft[id] || {}) }; }

  patch(p) {
    if (!this.selected) return;
    this.draft[this.selected] = normalizeEntry({ ...this.entry(this.selected), ...p });
    this.refresh();
  }

  select(id) { this.selected = id; this.refresh(); }

  refresh() {
    applyLayout(normalizeLayout(this.draft), this.doc);
    for (const h of this.handles || []) h.el.classList.toggle('hud-selected', h.el.id === this.selected);
    this.scheduleSafety();
    const has = !!this.selected;
    this.bar.classList.toggle('has-selection', has);
    if (has) {
      const e = this.entry(this.selected);
      this.ui.name.textContent = HUD_ELEMENTS.find(m => m.id === this.selected).label;
      this.ui.scale.value = Math.round(e.s * 100); this.ui.scaleV.textContent = `${faNum.format(Math.round(e.s * 100))}٪`;
      this.ui.opacity.value = Math.round(e.o * 100); this.ui.opacityV.textContent = `${faNum.format(Math.round(e.o * 100))}٪`;
    }
  }

  startDrag(e, id) {
    this.dragCleanup?.();
    e.preventDefault(); e.stopImmediatePropagation();
    this.select(id);
    const el = e.currentTarget; const start = this.entry(id);
    const sx = e.clientX, sy = e.clientY;
    el.setPointerCapture?.(e.pointerId);
    const move = (ev) => {
      ev.preventDefault();
      let x = start.x + (ev.clientX - sx) / this.win.innerWidth * 100;
      let y = start.y + (ev.clientY - sy) / this.win.innerHeight * 100;
      if (this.layouts.snap) { x = snapValue(x, 1); y = snapValue(y, 1); }
      this.draft[id] = normalizeEntry({ ...this.entry(id), x, y });
      applyLayout(normalizeLayout(this.draft), this.doc);
      this.scheduleSafety();
    };
    const cleanup = () => {
      for (const [type, fn] of [['pointermove', move], ['pointerup', up], ['pointercancel', up], ['lostpointercapture', up]]) el.removeEventListener(type, fn);
      this.dragCleanup = null;
      if (el.hasPointerCapture?.(e.pointerId)) el.releasePointerCapture(e.pointerId);
    };
    const up = () => { cleanup(); if (this.bar) this.refresh(); };
    this.dragCleanup = cleanup;
    el.addEventListener('pointermove', move);
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(type, up);
  }

  onKey(e) {
    if (e.target?.tagName === 'INPUT' && e.target.type !== 'checkbox' && e.target.type !== 'range') return;
    if (e.code === 'Escape') { e.preventDefault(); this.close(false); return; }
    if (!this.selected) return;
    const step = e.shiftKey ? 5 : 1; const cur = this.entry(this.selected);
    const map = { ArrowLeft: { x: cur.x - step }, ArrowRight: { x: cur.x + step }, ArrowUp: { y: cur.y - step }, ArrowDown: { y: cur.y + step } };
    if (map[e.code]) { e.preventDefault(); e.stopPropagation(); this.patch(map[e.code]); }
  }

  async exportCode() {
    const code = encodeLayout(this.draft);
    try { await navigator.clipboard.writeText(code); this.flash('کد کپی شد: ' + code.slice(0, 18) + '…'); }
    catch { prompt('این کد را کپی کن:', code); }
  }

  importCode() {
    const code = prompt('کد چیدمان (با ROF1- شروع می‌شود):');
    if (code == null) return;
    const layout = decodeLayout(code);
    if (!layout) { this.flash('کد نامعتبر است'); return; }
    this.draft = layout; this.selected = null; this.refresh(); this.flash('چیدمان وارد شد');
  }

  flash(text) { this.ui.msg.textContent = text; clearTimeout(this.msgT); this.msgT = setTimeout(() => { if (this.ui) this.ui.msg.textContent = ''; }, 3000); }

  scheduleSafety() {
    if (!this.bar || this.safetyFrame != null) return;
    this.safetyFrame = this.win.requestAnimationFrame(() => {
      this.safetyFrame = null;
      if (!this.bar) return;
      const r = this.bar.getBoundingClientRect();
      const issues = auditHudBoxes(collectHudBoxes(this.doc), {
        width: this.win.innerWidth, height: this.win.innerHeight,
        insets: readSafeArea(this.safeProbe),
        editor: { x: r.x, y: r.y, w: r.width, h: r.height },
        // Desktop pointer layouts do not impose a touch-target minimum.
        minTarget: this.isTouch ? HUD_MIN_TARGET : 0,
      });
      // Real layout problems precede temporary editor-bar obstruction notices.
      const priority = { unsafe: 0, 'small-target': 1, overlap: 2, 'editor-covered': 3 };
      const text = issues.length ? [...issues].sort((a, b) => priority[a.type] - priority[b.type]).map(hudIssueText).join(' · ')
        : 'چیدمان در ناحیهٔ امن است؛ هم‌پوشانی شناسایی نشد.';
      if (this.ui.safety.textContent !== text) this.ui.safety.textContent = text;
      this.ui.safety.dataset.issues = String(issues.length);
      this.issues = issues;
    });
  }

  close(save) {
    if (save) {
      this.layouts.current = this.draft;
      if (!this.layouts.save()) {
        this.flash('چیدمان ذخیره نشد؛ حافظه را بررسی و دوباره تلاش کن.');
        return false;
      }
    } else {
      // Slot switches edit in-memory drafts, not the persisted layout.
      // Cancel must undo ALL slots/snap/active state and must never write.
      this.layouts.slots = structuredClone(this.original.slots);
      this.layouts.active = this.original.active; this.layouts.snap = this.original.snap;
    }
    this.dragCleanup?.();
    if (this.safetyFrame != null) this.win.cancelAnimationFrame(this.safetyFrame);
    this.safetyFrame = null;
    this.win.removeEventListener('resize', this.resizeHandler);
    clearTimeout(this.msgT);
    applyLayout(this.layouts.current, this.doc);
    for (const h of this.handles) { h.el.removeEventListener('pointerdown', h.down, true); h.el.classList.remove('hud-editable', 'hud-selected'); }
    this.win.removeEventListener('keydown', this.keyHandler, true);
    this.safeProbe?.remove();
    this.bar.remove(); this.bar = null; this.ui = null;
    this.doc.body.classList.remove('hud-editing');
    this.onClose?.(save);
    return true;
  }
}

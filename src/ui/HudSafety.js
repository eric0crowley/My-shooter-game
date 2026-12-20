/** The minimum interactive touch target, in CSS pixels. Every touch control and
 * every check (this module, the HUD editor, the regression test) must use it. */
export const HUD_MIN_TARGET = 44;

/** Screen-space HUD diagnostics. Advisory only: never moves or saves a layout.
 * Boxes must be measured AFTER CSS transforms, in CSS pixels, not device pixels. */
export const HUD_SAFETY_TARGETS = [
  ['move-pad', 'دستهٔ حرکت', true], ['touch-fire', 'شلیک', true],
  ['touch-aim', 'نشانه', true], ['touch-reload', 'خشاب', true],
  ['touch-switch', 'تعویض سلاح', true], ['touch-jump', 'پرش', true],
  ['touch-sprint', 'دویدن', true], ['touch-crouch', 'نشستن', true],
  ['touch-grenade', 'نارنجک', true], ['view-toggle', 'تغییر دید', true],
  ['emote-btn', 'حرکت‌ها', true], ['pause-btn', 'مکث', true],
  ['bottom-left', 'سلامتی', false], ['bottom-right', 'مهمات', false],
  ['radar', 'رادار', false], ['kill-feed', 'فهرست حذف', false],
  ['top-bar', 'نوار امتیاز', false],
  ['perf-stats', 'آمار عملکرد', false], ['net-stats', 'وضعیت شبکه', false],
  ['snd-panel', 'امتیاز بمب', false], ['snd-bomb-chip', 'وضعیت بمب', false],
  ['snd-action', 'کاشتن/خنثی کردن', true], ['streak-btn', 'کیل‌استریک', true],
  ['perk-choice-0', 'مهارت اول', true], ['perk-choice-1', 'مهارت دوم', true], ['perk-choice-2', 'مهارت سوم', true],
].map(([id, label, interactive]) => ({ id, label, interactive, parent: id === 'pause-btn' ? 'top-bar' : null, critical: id === 'snd-panel' }));

const valid = b => b && !b.hidden && [b.x, b.y, b.w, b.h].every(Number.isFinite) && b.w > 0 && b.h > 0;
const overlap = (a, b, t) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > t
  && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > t;
export function auditHudBoxes(boxes, { width, height, insets = {}, minTarget = HUD_MIN_TARGET, tolerance = .5, editor = null }) {
  const visible = boxes.filter(valid), issues = [];
  const left = insets.left || 0, right = width - (insets.right || 0);
  const top = insets.top || 0, bottom = height - (insets.bottom || 0);
  for (const b of visible) {
    if (b.interactive && (b.w < minTarget - tolerance || b.h < minTarget - tolerance)) issues.push({ type: 'small-target', ids: [b.id] });
    if (b.x < left - tolerance || b.y < top - tolerance || b.x + b.w > right + tolerance || b.y + b.h > bottom + tolerance) issues.push({ type: 'unsafe', ids: [b.id] });
    if (b.interactive && valid(editor) && overlap(b, editor, tolerance)) issues.push({ type: 'editor-covered', ids: [b.id] });
  }
  for (let i = 0; i < visible.length; i++) for (let j = i + 1; j < visible.length; j++) {
    const a = visible[i], b = visible[j];
    if (a.parent === b.id || b.parent === a.id) continue; // Containment by design, not a collision.
    if ((a.interactive || b.interactive || a.critical || b.critical) && overlap(a, b, tolerance)) issues.push({ type: 'overlap', ids: [a.id, b.id] });
  }
  return issues;
}

export function collectHudBoxes(doc) {
  const win = doc.defaultView;
  return HUD_SAFETY_TARGETS.flatMap(meta => {
    const el = doc.getElementById(meta.id); if (!el) return [];
    for (let p = el; p; p = p.parentElement) {
      const cs = win.getComputedStyle(p);
      if (p.hidden || cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity < .05) return [];
    }
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 ? [{ ...meta, x: r.x, y: r.y, w: r.width, h: r.height }] : [];
  });
}

/** Invisible environment probe, owned/removed by the editor. Real env() values
 * come from the browser; the DOM-only QA fixture substitutes explicit variables. */
export function createSafeAreaProbe(doc) {
  const probe = doc.createElement('div');
  probe.setAttribute('aria-hidden', 'true');
  probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;width:0;height:0;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);';
  doc.body.append(probe);
  return probe;
}
export function readSafeArea(probe) {
  const cs = probe.ownerDocument.defaultView.getComputedStyle(probe);
  return Object.fromEntries(['top', 'right', 'bottom', 'left'].map(side => [side, parseFloat(cs['padding' + side[0].toUpperCase() + side.slice(1)]) || 0]));
}

export function hudIssueText(issue) {
  const label = id => HUD_SAFETY_TARGETS.find(m => m.id === id)?.label || id;
  const names = issue.ids.map(label).join(' / ');
  return issue.type === 'overlap' ? `هم‌پوشانی: ${names}`
    : issue.type === 'unsafe' ? `بیرون ناحیهٔ امن: ${names}`
    : issue.type === 'small-target' ? `هدف لمسی کوچک‌تر از ۴۴ پیکسل: ${names}`
    : `زیر نوار ویرایش: ${names}؛ نوار را جابه‌جا کن`;
}

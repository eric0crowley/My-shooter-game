export const TUTORIAL_STORAGE_KEY = 'rof-tutorial-done-v1';
/** Step the player actually reached, so a defeat mid-lesson resumes instead of
 * restarting from "move" (checkpoint 29: first-timers were killed at 4/5). */
export const TUTORIAL_PROGRESS_KEY = 'rof-tutorial-progress-v1';

export const TUTORIAL_STEPS = Object.freeze([
  { id: 'move', fa: 'حرکت و چرخش دوربین', en: 'Move & Look Around', hintFa: 'WASD یا جوی‌استیک چپ', hintEn: 'WASD or Left Stick', touchHintFa: 'جوی‌استیک چپ و کشیدن صفحه', touchHintEn: 'Left Stick & Drag Screen' },
  { id: 'fire', fa: 'شلیک به هدف', en: 'Fire Your Weapon', hintFa: 'کلیک چپ یا دکمهٔ شلیک', hintEn: 'Left Click or Fire', touchHintFa: 'دکمهٔ شلیک روی صفحه', touchHintEn: 'Tap Fire Button' },
  { id: 'reload', fa: 'تعویض خشاب', en: 'Reload Magazine', hintFa: 'کلید R یا دکمهٔ خشاب', hintEn: 'Press R or Reload', touchHintFa: 'دکمهٔ خشاب', touchHintEn: 'Tap Reload Button' },
  { id: 'tactical', fa: 'تجهیز تاکتیکی یا ضربهٔ چاقو', en: 'Tactical Grenade or Quick Melee', hintFa: 'کلید Z / X یا دکمهٔ لمسی', hintEn: 'Press Z / X or Touch', touchHintFa: 'دکمهٔ چاقو یا دودزا / فلش', touchHintEn: 'Tap Melee or Smoke / Flash' },
  { id: 'kill', fa: 'حذف ۱ دشمن', en: 'Eliminate 1 Enemy', hintFa: 'یک ربات تمرینی را از پای درآور', hintEn: 'Defeat 1 training bot', touchHintFa: 'یک ربات تمرینی را از پای درآور', touchHintEn: 'Defeat 1 training bot' },
]);

export function isTutorialDone(storage) {
  try { return storage?.getItem(TUTORIAL_STORAGE_KEY) === '1'; } catch { return false; }
}

export function loadTutorialStep(storage) {
  try {
    const n = Number.parseInt(storage?.getItem(TUTORIAL_PROGRESS_KEY) || '0', 10);
    return Number.isFinite(n) ? Math.max(0, Math.min(TUTORIAL_STEPS.length - 1, n)) : 0;
  } catch { return 0; }
}

export function saveTutorialStep(storage, index) {
  try {
    const n = Math.max(0, Math.min(TUTORIAL_STEPS.length - 1, Math.round(Number(index) || 0)));
    if (n <= 0) storage?.removeItem(TUTORIAL_PROGRESS_KEY);
    else storage?.setItem(TUTORIAL_PROGRESS_KEY, String(n));
    return true;
  } catch { return false; }
}

export function setTutorialDone(storage, done = true) {
  try {
    if (done) storage?.setItem(TUTORIAL_STORAGE_KEY, '1');
    else storage?.removeItem(TUTORIAL_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}

export class TutorialController {
  constructor({ document, storage, getLang = () => 'fa', onComplete = null } = {}) {
    this.document = document;
    this.storage = storage;
    this.getLang = getLang;
    this.onComplete = onComplete;

    this.cardEl = document?.getElementById('tutorial-card') || null;
    this.active = false;
    this.stepIndex = 0;
    this.completed = new Set();

    document?.getElementById('tutorial-skip-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.dismiss();
    });
  }

  start({ mode = 'training', force = false } = {}) {
    if (!force && (mode !== 'training' || isTutorialDone(this.storage))) {
      this.active = false;
      this.render();
      return false;
    }
    this.active = true;
    this.stepIndex = force ? 0 : loadTutorialStep(this.storage);
    this.completed = new Set(TUTORIAL_STEPS.slice(0, this.stepIndex).map(s => s.id));
    this.trainingSafety = mode === 'training';
    this.render();
    return true;
  }

  dismiss() {
    this.active = false;
    setTutorialDone(this.storage, true);
    saveTutorialStep(this.storage, 0);
    this.render();
  }

  completeStep(stepId) {
    if (!this.active || this.completed.has(stepId)) return false;
    this.completed.add(stepId);
    while (this.stepIndex < TUTORIAL_STEPS.length && this.completed.has(TUTORIAL_STEPS[this.stepIndex].id)) {
      this.stepIndex++;
    }
    if (this.stepIndex >= TUTORIAL_STEPS.length) {
      this.active = false;
      setTutorialDone(this.storage, true);
      saveTutorialStep(this.storage, 0);
      this.render();
      this.onComplete?.();
      return true;
    }
    saveTutorialStep(this.storage, this.stepIndex);
    this.render();
    return true;
  }

  render() {
    if (!this.cardEl) return;
    const controls = this.document?.getElementById('touch-controls');
    if (controls?.dataset) {
      if (this.active) controls.dataset.lesson = TUTORIAL_STEPS[this.stepIndex].id;
      else delete controls.dataset.lesson;
    }
    if (!this.active) {
      this.cardEl.hidden = true;
      return;
    }
    const en = this.getLang() === 'en';
    const isTouch = !!this.document?.body?.classList?.contains('touch-device');
    const step = TUTORIAL_STEPS[this.stepIndex] || TUTORIAL_STEPS[TUTORIAL_STEPS.length - 1];
    const titleEl = this.cardEl.querySelector('[data-tut-title]');
    const stepEl = this.cardEl.querySelector('[data-tut-step]');
    const hintEl = this.cardEl.querySelector('[data-tut-hint]');
    const progEl = this.cardEl.querySelector('[data-tut-progress]');
    if (titleEl) titleEl.textContent = en ? `TRAINING ${this.stepIndex + 1}/${TUTORIAL_STEPS.length}` : `آموزش ${this.stepIndex + 1}/${TUTORIAL_STEPS.length}`;
    if (stepEl) stepEl.textContent = en ? step.en : step.fa;
    if (hintEl) hintEl.textContent = en ? (isTouch && step.touchHintEn ? step.touchHintEn : step.hintEn) : (isTouch && step.touchHintFa ? step.touchHintFa : step.hintFa);
    if (progEl) progEl.style.width = `${Math.round((this.stepIndex / TUTORIAL_STEPS.length) * 100)}%`;
    const safeEl = this.cardEl.querySelector('[data-tut-safe]');
    if (safeEl) {
      const on = !!this.trainingSafety;
      safeEl.hidden = !on;
      safeEl.textContent = on
        ? (en ? 'Bots hold fire until training ends' : 'ربات‌ها تا پایان آموزش شلیک نمی‌کنند')
        : '';
    }
    this.cardEl.hidden = false;
  }
}

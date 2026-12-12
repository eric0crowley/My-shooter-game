export const TUTORIAL_STORAGE_KEY = 'rof-tutorial-done-v1';

export const TUTORIAL_STEPS = Object.freeze([
  { id: 'move', fa: 'حرکت و چرخش دوربین', en: 'Move & Look Around', hintFa: 'WASD یا جوی‌استیک چپ', hintEn: 'WASD or Left Stick' },
  { id: 'fire', fa: 'شلیک به هدف', en: 'Fire Your Weapon', hintFa: 'کلیک چپ یا دکمهٔ شلیک', hintEn: 'Left Click or Fire' },
  { id: 'reload', fa: 'تعویض خشاب', en: 'Reload Magazine', hintFa: 'کلید R یا دکمهٔ خشاب', hintEn: 'Press R or Reload' },
  { id: 'tactical', fa: 'تجهیز تاکتیکی یا ضربهٔ چاقو', en: 'Tactical Grenade or Quick Melee', hintFa: 'کلید Z / X یا دکمهٔ لمسی', hintEn: 'Press Z / X or Touch' },
  { id: 'kill', fa: 'حذف ۱ دشمن', en: 'Eliminate 1 Enemy', hintFa: 'یک ربات تمرینی را از پای درآور', hintEn: 'Defeat 1 training bot' },
]);

export function isTutorialDone(storage) {
  try { return storage?.getItem(TUTORIAL_STORAGE_KEY) === '1'; } catch { return false; }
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
    this.stepIndex = 0;
    this.completed.clear();
    this.render();
    return true;
  }

  dismiss() {
    this.active = false;
    setTutorialDone(this.storage, true);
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
      this.render();
      this.onComplete?.();
      return true;
    }
    this.render();
    return true;
  }

  render() {
    if (!this.cardEl) return;
    if (!this.active) {
      this.cardEl.hidden = true;
      return;
    }
    const en = this.getLang() === 'en';
    const step = TUTORIAL_STEPS[this.stepIndex] || TUTORIAL_STEPS[TUTORIAL_STEPS.length - 1];
    const titleEl = this.cardEl.querySelector('[data-tut-title]');
    const stepEl = this.cardEl.querySelector('[data-tut-step]');
    const hintEl = this.cardEl.querySelector('[data-tut-hint]');
    const progEl = this.cardEl.querySelector('[data-tut-progress]');
    if (titleEl) titleEl.textContent = en ? `TRAINING ${this.stepIndex + 1}/${TUTORIAL_STEPS.length}` : `آموزش ${this.stepIndex + 1}/${TUTORIAL_STEPS.length}`;
    if (stepEl) stepEl.textContent = en ? step.en : step.fa;
    if (hintEl) hintEl.textContent = en ? step.hintEn : step.hintFa;
    if (progEl) progEl.style.width = `${Math.round((this.stepIndex / TUTORIAL_STEPS.length) * 100)}%`;
    this.cardEl.hidden = false;
  }
}

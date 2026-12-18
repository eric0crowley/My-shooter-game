/**
 * Non-blocking 20Hz interpolated Killcam / Play-of-the-Match camera replay.
 * Runs purely over the frozen KillcamRingBuffer snapshot and restores the
 * live camera transform cleanly when finished or skipped.
 */
export class KillcamReplayController {
  constructor({ document, onDone = null } = {}) {
    this.document = document || null;
    this.onDone = onDone;
    this.active = false;
    this.frames = [];
    this.elapsed = 0;
    this.duration = 0;
    this.title = '';
    this.subtitle = '';
    this.el = null;
    this.barEl = null;
    this.titleEl = null;
    this.subEl = null;
    this.savedPos = { x: 0, y: 0, z: 0 };
    this.savedRot = { x: 0, y: 0, z: 0 };
  }

  ensureOverlay(lang = 'fa') {
    if (this.el || !this.document) return;
    const doc = this.document;
    const el = doc.createElement('div');
    el.id = 'killcam-replay';
    el.className = 'kc-replay';
    el.style.display = 'none';
    const skip = lang === 'en' ? 'Skip' : 'رد کردن';
    const binding = doc.body?.classList?.contains?.('touch-device') ? '' : ' [SPACE]';
    el.innerHTML =
      `<div class="kc-badge"><span class="kc-rec">●</span><strong class="kc-title"></strong><small class="kc-sub"></small></div>`
      + `<div class="kc-progress"><i></i></div>`
      + `<button type="button" class="kc-skip">${skip}${binding}</button>`;
    el.querySelector('.kc-skip')?.addEventListener('click', () => this.stop());
    doc.body?.appendChild?.(el);
    this.el = el;
    this.barEl = el.querySelector('.kc-progress i');
    this.titleEl = el.querySelector('.kc-title');
    this.subEl = el.querySelector('.kc-sub');
  }

  start({
    frames = [],
    camera = null,
    title = 'KILLCAM',
    subtitle = '',
    lang = 'fa',
    onFinish = null,
  } = {}) {
    if (!frames || frames.length < 2) {
      onFinish?.();
      return false;
    }
    this.ensureOverlay(lang);
    this.frames = frames;
    this.elapsed = 0;
    this.duration = Math.max(1.2, Math.min(3.5, frames.length / 20));
    this.title = title;
    this.subtitle = subtitle;
    this._finishCb = onFinish;
    if (camera) {
      this.savedPos.x = camera.position.x;
      this.savedPos.y = camera.position.y;
      this.savedPos.z = camera.position.z;
      this.savedRot.x = camera.rotation.x;
      this.savedRot.y = camera.rotation.y;
      this.savedRot.z = camera.rotation.z;
    }
    if (this.el) {
      this.el.style.display = 'flex';
      if (this.titleEl) this.titleEl.textContent = title;
      if (this.subEl) this.subEl.textContent = subtitle;
      if (this.barEl) this.barEl.style.transform = 'scaleX(0)';
    }
    this.active = true;
    return true;
  }

  stop(camera = null) {
    if (!this.active) return false;
    this.active = false;
    if (this.el) this.el.style.display = 'none';
    if (camera) {
      camera.position.set(this.savedPos.x, this.savedPos.y, this.savedPos.z);
      camera.rotation.set(this.savedRot.x, this.savedRot.y, this.savedRot.z);
    }
    const cb = this._finishCb || this.onDone;
    this._finishCb = null;
    this.frames = [];
    cb?.();
    return true;
  }

  update(dt, camera) {
    if (!this.active) return false;
    this.elapsed += Math.max(0, dt || 0);
    const p = Math.min(1, this.elapsed / this.duration);
    if (this.barEl) this.barEl.style.transform = `scaleX(${p.toFixed(3)})`;

    if (camera && this.frames.length >= 2) {
      const fIdx = p * (this.frames.length - 1);
      const i0 = Math.min(this.frames.length - 2, Math.floor(fIdx));
      const t = fIdx - i0;
      const a = this.frames[i0];
      const b = this.frames[i0 + 1];
      const kx = a.kx + (b.kx - a.kx) * t;
      const ky = a.ky + (b.ky - a.ky) * t + 1.52;
      const kz = a.kz + (b.kz - a.kz) * t;
      const px = a.px + (b.px - a.px) * t;
      const py = a.py + (b.py - a.py) * t;
      const pz = a.pz + (b.pz - a.pz) * t;
      camera.position.set(kx, ky, kz);
      const dx = px - kx;
      const dy = py - ky;
      const dz = pz - kz;
      const horiz = Math.hypot(dx, dz) || 1;
      camera.rotation.set(Math.atan2(dy, horiz), Math.atan2(-dx, -dz), 0);
    }

    if (p >= 1) {
      this.stop(camera);
      return false;
    }
    return true;
  }

  dispose() {
    this.active = false;
    this._finishCb = null;
    this.frames = [];
    this.el?.remove?.();
    this.el = null;
  }
}

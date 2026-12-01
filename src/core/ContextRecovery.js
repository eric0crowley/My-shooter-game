/** GPU loss is a pause, never a match end or an automatic resume.
 * Three's own canvas listeners restore GPU resources before our restored callback.
 * Callbacks are synchronous so rendering is enabled only after state is rebuilt.
 * The deadline needs a responsive JS thread; it cannot rescue a hung renderer process. */
export class ContextRecovery {
  constructor(canvas, { lost = () => {}, restored = () => {}, failed = () => {},
    timeoutMs = 15000, schedule = (fn, ms) => setTimeout(fn, ms), cancel = id => clearTimeout(id),
  } = {}) {
    this.blocked = false;
    let fatal = false, disposed = false, timer = null, generation = 0;
    const clearDeadline = () => {
      generation++;
      if (timer !== null) cancel(timer);
      timer = null;
    };
    const pause = () => { try { lost(); } catch (error) { failed(error); } };
    this.onLost = event => {
      event.preventDefault();
      if (disposed || this.blocked) return;
      this.blocked = true;
      pause();
      const token = ++generation;
      timer = schedule(() => {
        if (disposed || token !== generation || !this.blocked) return;
        clearDeadline();
        failed(new Error('Graphics recovery timed out.'));
      }, timeoutMs);
      timer?.unref?.();
    };
    this.onRestored = () => {
      if (disposed || fatal || !this.blocked) return;
      clearDeadline();
      try { restored(); this.blocked = false; }
      catch (error) { failed(error); }
    };
    // A JavaScript/render exception is not evidence of a recoverable context loss.
    // Stop retrying it every animation frame; require explicit reload instead.
    this.fail = error => {
      if (disposed || fatal) return;
      fatal = true;
      clearDeadline();
      const wasBlocked = this.blocked;
      this.blocked = true;
      if (!wasBlocked) pause();
      failed(error);
    };
    canvas.addEventListener('webglcontextlost', this.onLost, false);
    canvas.addEventListener('webglcontextrestored', this.onRestored, false);
    this.dispose = () => {
      disposed = true;
      clearDeadline();
      canvas.removeEventListener('webglcontextlost', this.onLost, false);
      canvas.removeEventListener('webglcontextrestored', this.onRestored, false);
    };
  }
  get canRender() { return !this.blocked; }
}

// v1.9 — a performance report a player can actually send back.
//
// "The game is laggy" is not something anybody can act on. "Seven-player free-for-all, 42 FPS average,
// worst 1 % of frames at 27 FPS, 512k triangles, 310 draw calls, pixel ratio 1.25, tier medium" is.
// This module keeps a rolling window of frame times and turns it into that sentence.
//
// Pure: no THREE, no DOM. The game feeds it frame times and reads `summary()`.

/** Frames of history to keep (~70 s at 60 FPS): long enough to cover a whole firefight. */
export const DEFAULT_CAPACITY = 4096;

export class PerfReport {
  constructor({ capacity = DEFAULT_CAPACITY } = {}) {
    this.capacity = Math.max(16, capacity);
    this.times = new Float32Array(this.capacity);
    this.count = 0;
    this.head = 0;
    this.dropped = 0;
  }

  /** Feed one frame time in seconds. Absurd values (tab switch, breakpoint) are ignored. */
  push(dt) {
    if (!Number.isFinite(dt) || dt <= 0) return false;
    if (dt > 1) { this.dropped += 1; return false; }   // a stall is not a frame; do not poison the average
    this.times[this.head] = dt;
    this.head = (this.head + 1) % this.capacity;
    this.count = Math.min(this.count + 1, this.capacity);
    return true;
  }

  reset() {
    this.count = 0; this.head = 0; this.dropped = 0;
  }

  /** All samples, oldest first. */
  samples() {
    const out = [];
    for (let i = 0; i < this.count; i++) {
      const idx = (this.head - this.count + i + this.capacity) % this.capacity;
      out.push(this.times[idx]);
    }
    return out;
  }

  /**
   * @returns {{frames: number, fps: number, avg: number, low: number, worst: number, best: number,
   *            stutter: number, ms: number}}
   *   fps   — frames per second over the window
   *   avg   — mean frame time in ms
   *   low   — the 1 % low FPS (the framerate during the bad moments, which is what you feel)
   *   worst — the single worst frame in ms
   *   stutter — share of frames slower than 33 ms (below 30 FPS)
   */
  summary() {
    const n = this.count;
    if (!n) return { frames: 0, fps: 0, avg: 0, low: 0, worst: 0, best: 0, stutter: 0, ms: 0 };
    const all = this.samples().sort((a, b) => a - b);
    const total = all.reduce((sum, v) => sum + v, 0);
    const avg = total / n;
    const worst = all[n - 1];
    const best = all[0];
    // The 1 % low is the average of the worst 1 % of frames (at least one frame), because a single
    // 50 ms hitch in a hundred good frames is exactly the thing a player notices.
    const worstCount = Math.max(1, Math.ceil(n * 0.01));
    let worstSum = 0;
    for (let i = n - worstCount; i < n; i++) worstSum += all[i];
    const p99 = worstSum / worstCount;
    const slow = all.filter((v) => v > 1 / 30).length;
    return {
      frames: n,
      fps: avg > 0 ? Math.round(1 / avg) : 0,
      avg: Math.round(avg * 1000),
      low: p99 > 0 ? Math.round(1 / p99) : 0,
      worst: Math.round(worst * 1000),
      best: Math.round(best * 1000),
      stutter: Math.round((slow / n) * 100),
      ms: Math.round(total * 1000),
    };
  }

  /**
   * A one-line-ish report in Persian, ready to paste into a chat with the developer.
   * @param {{mode?: string, tier?: string, bots?: number, calls?: number, triangles?: number,
   *          pixelRatio?: number, device?: string, resolution?: string}} context
   */
  text(context = {}) {
    const s = this.summary();
    const parts = [];
    if (context.mode) parts.push(`حالت: ${context.mode}`);
    if (Number.isFinite(context.bots)) parts.push(`ربات‌های زنده: ${context.bots}`);
    parts.push(`میانگین ${s.fps} فریم`);
    parts.push(`بدترین ۱٪: ${s.low} فریم`);
    parts.push(`بدترین فریم: ${s.worst} میلی‌ثانیه`);
    parts.push(`فریم‌های کند (<۳۰): ${s.stutter}٪`);
    if (context.tier) parts.push(`کیفیت: ${context.tier}`);
    if (Number.isFinite(context.calls)) parts.push(`draw: ${context.calls}`);
    if (Number.isFinite(context.triangles)) parts.push(`مثلث: ${Math.round(context.triangles / 1000)}k`);
    if (Number.isFinite(context.pixelRatio)) parts.push(`وضوح: ×${context.pixelRatio.toFixed(2)}`);
    if (context.resolution) parts.push(`صفحه: ${context.resolution}`);
    if (context.device) parts.push(context.device);
    return parts.join(' · ');
  }
}

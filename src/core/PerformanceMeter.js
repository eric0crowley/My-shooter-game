// Wall-clock FPS and renderer counters are only a rough diagnostic; they are
// not a benchmark and are sampled only while the game is running.
export class PerformanceMeter {
  constructor(interval = 1) { this.interval=interval; this.reset(); }
  reset() { this.time=0; this.frames=0; }
  frame(elapsed, render) {
    if (!Number.isFinite(elapsed) || elapsed <= 0) return null;
    this.time += elapsed; this.frames++;
    if (this.time < this.interval) return null;
    const result = { fps: Math.round(this.frames / this.time), calls:render.calls, triangles:render.triangles };
    this.reset(); return result;
  }
}

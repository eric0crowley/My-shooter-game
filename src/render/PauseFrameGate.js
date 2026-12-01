/** Keep the last world image under the pause overlay instead of submitting
 * the same expensive GPU scene every vsync. Menus, results and active play
 * pass paused=false and keep their normal presentation/animation behavior. */
export class PauseFrameGate {
  constructor() { this.invalidate(); }
  invalidate() { this.paused = false; }
  tick(paused, width, height) {
    const draw = !paused || !this.paused || width !== this.width || height !== this.height;
    this.paused = paused; this.width = width; this.height = height;
    return draw;
  }
}

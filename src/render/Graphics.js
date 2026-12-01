// v0.9 — graphics tiers for low/mid phones (target: Galaxy A52 / Adreno 618
// class at a steady 60 FPS, weaker Mali/Adreno 5xx phones at 30–60 FPS).
//
//  low    : pixel ratio ≤ 1.0, no shadow map, blob shadows, no skyline
//  medium : pixel ratio ≤ 1.5, static (baked once) sun shadows, blob shadows
//  high   : pixel ratio ≤ 2,   dynamic soft shadows + HDRI image lighting
//
// Plus a dynamic-resolution controller and an optional frame cap (battery).

export const GRAPHICS_TIERS = ['low', 'medium', 'high'];

export const TIER_PRESETS = {
  low:    { maxPixelRatio: 1.0, minScale: .7,  shadows: 'off',     shadowMap: 512,  hdri: false, skyline: false, anisotropy: 1, clutter: false },
  medium: { maxPixelRatio: 1.5, minScale: .65, shadows: 'static',  shadowMap: 1024, hdri: false, skyline: true,  anisotropy: 2, clutter: true },
  high:   { maxPixelRatio: 2.0, minScale: .6,  shadows: 'dynamic', shadowMap: 2048, hdri: true,  skyline: true,  anisotropy: 4, clutter: true },
};

/**
 * Pick a tier from what the browser tells us. `info` = {
 *   renderer: WEBGL_debug_renderer_info string (may be ''),
 *   memory: navigator.deviceMemory (GB, may be undefined),
 *   cores: navigator.hardwareConcurrency, touch: boolean, maxTexture: number }
 */
export function detectTier(info = {}) {
  const gpu = String(info.renderer || '').toLowerCase();
  const mem = Number(info.memory) || 0;
  const cores = Number(info.cores) || 0;
  if (!info.touch) {
    // Desktops / laptops: integrated Intel HD still gets "medium".
    if (/swiftshader|llvmpipe|software|basic render/.test(gpu)) return 'low';
    if (/intel|uhd|hd graphics|iris/.test(gpu) && !/arc/.test(gpu)) return 'medium';
    return 'high';
  }
  if (/swiftshader|llvmpipe|software/.test(gpu)) return 'low';
  const adreno = gpu.match(/adreno[^\d]*(\d{3})/);
  if (adreno) {
    const n = +adreno[1];
    if (n >= 730) return 'high';          // Snapdragon 8 Gen 2+
    if (n >= 610) return mem && mem < 4 ? 'low' : 'medium'; // 610/618/619/620/642L/650/660 (A52 = 618)
    return 'low';                          // Adreno 5xx and older
  }
  const mali = gpu.match(/mali-?([gt])(\d+)/);
  if (mali) {
    const n = +mali[2];
    if (mali[1] === 'g' && n >= 710) return mem >= 8 ? 'high' : 'medium';
    if (mali[1] === 'g' && (n >= 68 || n === 77 || n === 78)) return 'medium';
    return 'low';                          // G52/G57/T-series
  }
  if (/apple|powervr.*(a1[5-9]|a[2-9]\d)/.test(gpu)) return 'high';
  if (/xclipse|immortalis/.test(gpu)) return 'high';
  if (mem && mem <= 3) return 'low';
  if (cores && cores <= 4) return 'low';
  return 'medium';
}

export function resolveTier(setting, info) {
  return GRAPHICS_TIERS.includes(setting) ? setting : detectTier(info);
}

export function gpuInfo(renderer, nav = globalThis.navigator) {
  let name = '';
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    name = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  } catch { /* privacy mode */ }
  const touch = (nav?.maxTouchPoints || 0) > 0;
  return { renderer: name || '', memory: nav?.deviceMemory, cores: nav?.hardwareConcurrency, touch };
}

export function pixelRatioFor(tier, devicePixelRatio = 1, scale = 1) {
  const p = TIER_PRESETS[tier] || TIER_PRESETS.medium;
  const base = Math.min(devicePixelRatio || 1, p.maxPixelRatio);
  return Math.max(.5, +(base * scale).toFixed(3));
}

/**
 * Dynamic resolution: lowers the render scale when frames are slow and raises
 * it again (slowly) when there is headroom. Hysteresis + cooldown so the
 * buffer is not reallocated every frame.
 */
export class DynamicResolution {
  constructor({ target = 60, min = .65, max = 1, step = .1, window = 1.5, cooldown = 2.5 } = {}) {
    Object.assign(this, { target, min, max, step, window, cooldown });
    this.scale = max; this.t = 0; this.frames = 0; this.wait = 1; this.goodStreak = 0; this.enabled = true;
  }
  reset(scale = this.max) { this.scale = Math.min(this.max, Math.max(this.min, scale)); this.t = 0; this.frames = 0; this.wait = 1; this.goodStreak = 0; }
  /** Feed one rendered frame. Returns the new scale when it changed, else null. */
  frame(dt) {
    if (!this.enabled || !(dt > 0) || dt > .5) return null;
    if (this.wait > 0) { this.wait -= dt; return null; }
    this.t += dt; this.frames++;
    if (this.t < this.window) return null;
    const fps = this.frames / this.t; this.t = 0; this.frames = 0;
    let next = this.scale;
    if (fps < this.target * .88) { next = Math.max(this.min, this.scale - (fps < this.target * .6 ? this.step * 2 : this.step)); this.goodStreak = 0; }
    else if (fps > this.target * .97) { if (++this.goodStreak >= 3) { next = Math.min(this.max, this.scale + this.step / 2); this.goodStreak = 0; } }
    else this.goodStreak = 0;
    next = +next.toFixed(3);
    if (next === this.scale) return null;
    this.scale = next; this.wait = this.cooldown;
    return next;
  }
}

/** Frame cap for 120/90 Hz phones: render only when enough time passed. */
export class FrameLimiter {
  constructor(fps = 0) { this.set(fps); }
  set(fps) { this.fps = Number(fps) || 0; this.interval = this.fps > 0 ? 1 / this.fps : 0; this.last = -Infinity; }
  /** now in seconds (rAF timestamp / 1000). True = run + render this frame. */
  tick(now) {
    if (!this.interval) return true;
    // 4 ms slack: a 60 Hz cap on a 120 Hz screen renders every 2nd vsync.
    if (now - this.last < this.interval - .004) return false;
    this.last = now - this.last > this.interval * 3 ? now : this.last + this.interval;
    if (now - this.last > this.interval) this.last = now;
    return true;
  }
}

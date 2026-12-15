// v1.4 ambient audio (roadmap §9): per-map procedural beds (wind, harbour
// waves, bazaar murmur, distant traffic) plus scheduled one-shots (birds,
// gulls, distant gunfire). Everything is synthesised with Web Audio — no
// downloads, a handful of nodes, and nothing runs while the game is paused.
// Indoors the outdoor bed is muffled (lowpass) and quieter.

/** How much a zone sounds like an enclosed space (0 outdoors … 1 vaulted hall). */
export function indoorLevel(zoneName = '') {
  const z = String(zoneName || '');
  if (!z) return 0;
  if (/سرپوشیده|تیمچه|دالان|سردر|انبار|تالار|کاخ/.test(z)) return 1;
  if (/خانه/.test(z)) return .7;
  if (/سایه|ایوان/.test(z)) return .45;
  return 0;
}

// layer gains (0..1) and one-shot rates (events per minute)
export const AMBIENT_PROFILES = {
  yard: { wind: .45, birds: 5, gunfire: 3 },
  range: { wind: .85, birds: 1.5, gunfire: 4 },
  harbor: { wind: .35, waves: .75, gulls: 5 },
  shahrak: { wind: .2, traffic: .45, birds: 7 },
  bazaar: { wind: .18, murmur: .55, birds: 4 },
  persepolis: { wind: .75, birds: 3 },
  lenj: { wind: .4, waves: .85, gulls: 7 }, // v1.5 Persian Gulf boatyard: sea breeze, surf on the quay, gulls
  outpost: { wind: .95, birds: 1, gunfire: 2 }, // v1.6.1 open desert: strong wind, a far firefight now and then
  qayen: { wind: .72, birds: 2.5, murmur: .25, gunfire: 2 }, // 1.4a Qaen city: plateau breeze, town murmur, far shots
  island: { wind: .45, waves: .85, gulls: 5, birds: 4, gunfire: 1.5 }, // 1.4b Open Island: sea breeze, surf, gulls & forest birds
  alcatraz: { wind: .55, waves: .85, gulls: 6, birds: 2, gunfire: 1.5 }, // Alcatraz Island: San Francisco Bay breeze, surf & gulls
  metro: { hum: .5, murmur: .22, trains: 1.6 }, // v1.5 underground: electrical hum, far voices, passing trains
};
export const ambientProfile = (mapId) => AMBIENT_PROFILES[mapId] || AMBIENT_PROFILES.yard;

export class Ambience {
  constructor(sound) {
    this.sound = sound;
    this.nodes = [];
    this.rainNodes = [];
    this.bus = null;
    this.on = false;
    this.paused = false;
    this.timers = {};
    this.indoor = 0;
    this.level = .2;
    this.volumeScale = 1;
    this.weatherMood = 'calm';
    this.lastThunderAt = -10;
    if (this.sound) this.sound.onDuck = (scale, dur) => this.setDuck(scale, dur);
  }
  get ctx() { return this.sound?.context || null; }

  setDuck(scale = 0.45, holdSec = 0.30) {
    if (!this.on || !this.bus || !this.ctx) return;
    const now = this.ctx.currentTime;
    const base = this.effectiveLevel();
    const target = base * Math.max(0.15, Math.min(1, scale));
    const dur = Math.max(0.20, Math.min(0.40, holdSec));
    try {
      this.bus.gain.cancelScheduledValues?.(now);
      this.bus.gain.setValueAtTime?.(this.bus.gain.value ?? base, now);
      this.bus.gain.linearRampToValueAtTime?.(target, now + 0.025);
      this.bus.gain.setTargetAtTime?.(base, now + dur * 0.5, dur * 0.25);
    } catch { /* ignore */ }
  }

  effectiveLevel() {
    if (this.paused) return 0;
    return this.level * this.volumeScale * (1 - this.indoor * .45);
  }

  setVolume(v) {
    const n = Number(v);
    this.volumeScale = Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 1;
    if (this.on && this.bus) {
      this.bus.gain.setTargetAtTime(this.effectiveLevel(), this.ctx.currentTime, .12);
    }
    return this.volumeScale;
  }

  noise(seconds = 3, brown = false) {
    const ctx = this.ctx, n = Math.floor(ctx.sampleRate * seconds), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; if (brown) { last = (last + .02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w; }
    return buf;
  }

  /** Looped noise → filter → gain (optionally swelled by a slow LFO). */
  bed(gain, { type = 'bandpass', freq = 600, q = .7, lfo = 0, depth = .5, brown = false }) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource(); src.buffer = brown ? (this.brownBuf ||= this.noise(4, true)) : (this.whiteBuf ||= this.noise(3)); src.loop = true;
    src.loopStart = Math.random(); // decorrelate layers that share the buffer
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.value = gain * (1 - depth * .5);
    src.connect(f); f.connect(g); g.connect(this.bus);
    this.nodes.push(src, f, g);
    if (lfo) {
      const o = ctx.createOscillator(), og = ctx.createGain();
      o.frequency.value = lfo; og.gain.value = gain * depth * .5;
      o.connect(og); og.connect(g.gain); o.start(); this.nodes.push(o, og);
    }
    src.start(0, src.loopStart);
  }

  start(mapId) {
    this.stop();
    const ctx = this.ctx; if (!ctx || !this.sound.master) return false;
    this.profile = ambientProfile(mapId);
    this.filter = ctx.createBiquadFilter(); this.filter.type = 'lowpass'; this.filter.frequency.value = 18000;
    this.bus = ctx.createGain(); this.bus.gain.value = 0;
    this.bus.connect(this.filter); this.filter.connect(ctx.destination);
    const p = this.profile;
    if (p.wind) { this.bed(p.wind * .7, { freq: 520, q: .5, lfo: .07, depth: .8 }); this.bed(p.wind * .35, { freq: 1500, q: 1.2, lfo: .11, depth: .9 }); }
    if (p.waves) { this.bed(p.waves, { type: 'lowpass', freq: 520, q: .3, lfo: .13, depth: .9, brown: true }); this.bed(p.waves * .3, { freq: 2200, q: .4, lfo: .13, depth: 1 }); }
    if (p.murmur) { this.bed(p.murmur, { freq: 380, q: 1.4, lfo: .2, depth: .4 }); this.bed(p.murmur * .45, { freq: 900, q: 2.2, lfo: .31, depth: .6 }); }
    if (p.hum) { this.bed(p.hum, { type: 'lowpass', freq: 140, q: .9, lfo: .04, depth: .3, brown: true }); this.bed(p.hum * .12, { freq: 100, q: 18, lfo: .5, depth: .2 }); }
    if (p.traffic) this.bed(p.traffic, { type: 'lowpass', freq: 220, q: .4, lfo: .05, depth: .6, brown: true });
    this.on = true;
    this.timers = { birds: this.nextIn(p.birds), gulls: this.nextIn(p.gulls), gunfire: this.nextIn(p.gunfire), trains: this.nextIn(p.trains) };
    this.paused = false;
    this.bus.gain.setTargetAtTime(this.effectiveLevel(), ctx.currentTime, 1.2); // fade in
    if (this.weatherMood === 'storm') this.startRainBed();
    return true;
  }

  startRainBed() {
    this.stopRainBed();
    const ctx = this.ctx; if (!this.on || !ctx || !this.bus) return;
    const makeRain = (gain, freq, q, brown = false) => {
      const src = ctx.createBufferSource();
      src.buffer = brown ? (this.brownBuf ||= this.noise(4, true)) : (this.whiteBuf ||= this.noise(3));
      src.loop = true;
      src.loopStart = Math.random();
      const f = ctx.createBiquadFilter(); f.type = brown ? 'lowpass' : 'bandpass'; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain(); g.gain.value = gain;
      src.connect(f); f.connect(g); g.connect(this.bus);
      src.start(0, src.loopStart);
      this.rainNodes.push(src, f, g);
    };
    makeRain(.52, 2200, .45, false);
    makeRain(.45, 550, .4, true);
  }

  stopRainBed() {
    for (const n of this.rainNodes) { try { n.stop?.(); } catch { /* not started */ } try { n.disconnect(); } catch { /* already */ } }
    this.rainNodes = [];
  }

  setWeatherMood(mood = 'calm') {
    const next = String(mood || 'calm');
    if (next === this.weatherMood && (next !== 'storm' || this.rainNodes.length > 0)) return;
    this.weatherMood = next;
    if (!this.on) return;
    if (next === 'storm') this.startRainBed();
    else this.stopRainBed();
  }

  triggerThunder(distance = .5) {
    const ctx = this.ctx;
    if (!this.on || !ctx || !this.bus || this.paused || this.volumeScale <= 0) return false;
    const t = ctx.currentTime || 0;
    if (t - this.lastThunderAt < 2) return false;
    this.lastThunderAt = t;
    const dist = Math.max(.1, Math.min(1, Number(distance) || .5));
    const dur = 2.4 + dist * 1.6;
    const src = ctx.createBufferSource();
    src.buffer = this.brownBuf ||= this.noise(4, true);
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(520 - dist * 260, t);
    f.frequency.exponentialRampToValueAtTime(85, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(.0001, t);
    g.gain.linearRampToValueAtTime(.95 - dist * .35, t + .09);
    g.gain.exponentialRampToValueAtTime(.0001, t + dur);
    let out = g;
    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = (Math.random() - .5) * .9;
      g.connect(p);
      out = p;
    }
    src.connect(f); f.connect(g); out.connect(this.bus);
    src.start(t); src.stop(t + dur + .05);
    return true;
  }

  nextIn(perMinute) { return perMinute ? (60 / perMinute) * (.4 + Math.random() * 1.2) : Infinity; }

  setIndoor(v) {
    if (!this.on || Math.abs(v - this.indoor) < .05) return;
    this.indoor = v;
    const t = this.ctx.currentTime;
    this.filter.frequency.setTargetAtTime(18000 - v * 17200, t, .25);
    this.bus.gain.setTargetAtTime(this.effectiveLevel(), t, .25);
  }

  /** dt in seconds while the match runs. */
  update(dt) {
    if (!this.on) return;
    for (const k of Object.keys(this.timers)) {
      this.timers[k] -= dt;
      if (this.timers[k] > 0) continue;
      this.timers[k] = this.nextIn(this.profile[k]);
      if (this.indoor > .6 && (k === 'birds' || k === 'gulls')) continue; // no birds inside a hall
      if (k === 'birds') this.chirps();
      else if (k === 'gulls') this.gull();
      else if (k === 'gunfire') this.distantBurst();
      else if (k === 'trains') this.trainPass();
    }
  }

  tone(type, f0, f1, at, dur, vol, pan = 0) {
    const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, at); o.frequency.exponentialRampToValueAtTime(f1, at + dur);
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(vol, at + dur * .2); g.gain.exponentialRampToValueAtTime(.0001, at + dur);
    let out = g;
    if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); out = p; }
    o.connect(g); out.connect(this.bus); o.start(at); o.stop(at + dur + .02);
  }

  chirps() {
    const t = this.ctx.currentTime, pan = Math.random() * 1.6 - .8, base = 2600 + Math.random() * 1600, n = 2 + Math.floor(Math.random() * 4);
    for (let i = 0; i < n; i++) this.tone('sine', base, base * (1.2 + Math.random() * .4), t + i * (.09 + Math.random() * .06), .07, .05, pan);
  }

  gull() {
    const t = this.ctx.currentTime, pan = Math.random() * 1.6 - .8;
    for (let i = 0; i < 2 + Math.floor(Math.random() * 2); i++) this.tone('triangle', 1350, 760, t + i * .32, .28, .045, pan);
  }

  /** A train passing in the next tunnel: brown-noise rumble swelling and fading over ~7 s, panned across. */
  trainPass() {
    const ctx = this.ctx, t = ctx.currentTime, dur = 7;
    const src = ctx.createBufferSource(); src.buffer = this.brownBuf ||= this.noise(4, true); src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(90, t); f.frequency.linearRampToValueAtTime(420, t + dur * .5); f.frequency.linearRampToValueAtTime(110, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.55, t + dur * .5); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
    let out = g;
    if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); const s = Math.random() < .5 ? -1 : 1; p.pan.setValueAtTime(-.8 * s, t); p.pan.linearRampToValueAtTime(.8 * s, t + dur); g.connect(p); out = p; }
    src.connect(f); f.connect(g); out.connect(this.bus); src.start(t); src.stop(t + dur + .05);
  }

  distantBurst() {
    const ctx = this.ctx, t = ctx.currentTime, pan = Math.random() * 1.6 - .8, n = 2 + Math.floor(Math.random() * 5);
    for (let i = 0; i < n; i++) {
      const src = ctx.createBufferSource(); src.buffer = this.whiteBuf ||= this.noise(3);
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 360;
      const g = ctx.createGain(), at = t + i * (.11 + Math.random() * .05);
      g.gain.setValueAtTime(.0001, at); g.gain.exponentialRampToValueAtTime(.12, at + .01); g.gain.exponentialRampToValueAtTime(.0001, at + .35);
      let out = g;
      if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); out = p; }
      src.connect(f); f.connect(g); out.connect(this.bus); src.start(at, Math.random() * 2, .4);
    }
  }

  /** Pause/resume follows the match (the context keeps running for UI sounds). */
  setPaused(paused) {
    this.paused = !!paused;
    if (this.on && this.bus) this.bus.gain.setTargetAtTime(this.effectiveLevel(), this.ctx.currentTime, .3);
  }

  stop() {
    this.stopRainBed();
    for (const n of this.nodes) { try { n.stop?.(); } catch { /* not started */ } try { n.disconnect(); } catch { /* already */ } }
    this.nodes = [];
    if (this.bus) { try { this.bus.disconnect(); this.filter.disconnect(); } catch { /* already */ } }
    this.bus = null; this.on = false; this.paused = false; this.indoor = 0;
  }
}

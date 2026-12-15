/**
 * Clean-room zero-asset procedural Web Audio accent synthesizer.
 * Adapted from Hollow Wake Cleanroom (MIT):
 * - Synthesizes filtered noise wet/metallic steps, electric arc zaps, door/gate hydraulics,
 *   and subtle BiquadFilter occlusion + low-HP stress pulse with zero external files.
 */
export function createProceduralSynth() {
  let ctx = null;
  let master = null;
  let noiseBuffer = null;
  let droneOsc = null;
  let droneGain = null;
  let occlusionFilter = null;
  let muted = false;
  let started = false;
  let nextHeartAt = 0;

  function ensureStarted() {
    if (started) {
      if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
      return true;
    }
    const g = typeof globalThis !== 'undefined' ? globalThis : {};
    const AC = g.AudioContext || g.webkitAudioContext;
    if (!AC) return false;

    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.45;
    master.connect(ctx.destination);

    const len = Math.floor(ctx.sampleRate * 1.5);
    noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    let seed = 918273;
    for (let i = 0; i < len; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      data[i] = (seed / 4294967296) * 2 - 1;
    }

    occlusionFilter = ctx.createBiquadFilter();
    occlusionFilter.type = 'lowpass';
    occlusionFilter.frequency.value = 140;
    occlusionFilter.Q.value = 1.2;

    droneGain = ctx.createGain();
    droneGain.gain.value = 0.0;

    droneOsc = ctx.createOscillator();
    droneOsc.type = 'sawtooth';
    droneOsc.frequency.value = 54;
    droneOsc.connect(occlusionFilter);
    occlusionFilter.connect(droneGain);
    droneGain.connect(master);
    droneOsc.start();

    started = true;
    return true;
  }

  function playStep(wet = false) {
    if (!ensureStarted() || !ctx || muted) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(wet ? 1150 : 380, now);
    bp.Q.value = wet ? 2.2 : 1.5;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.exponentialRampToValueAtTime(wet ? 0.065 : 0.08, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, now + (wet ? 0.11 : 0.08));

    src.connect(bp);
    bp.connect(g);
    g.connect(master);
    src.start(now, (now * 0.37) % 0.8, 0.14);
  }

  function playArcZap() {
    if (!ensureStarted() || !ctx || muted) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(920, now);
    osc.frequency.exponentialRampToValueAtTime(88, now + 0.18);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.16, now);
    og.gain.exponentialRampToValueAtTime(0.0001, now + 0.2);
    osc.connect(og);
    og.connect(master);
    osc.start(now);
    osc.stop(now + 0.21);

    const n = ctx.createBufferSource();
    n.buffer = noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(1850, now);
    hp.Q.value = 0.9;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.14, now);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);
    n.connect(hp);
    hp.connect(ng);
    ng.connect(master);
    n.start(now, 0, 0.17);
  }

  function playDoor(opening) {
    if (!ensureStarted() || !ctx || muted) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(opening ? 95 : 135, now);
    osc.frequency.linearRampToValueAtTime(opening ? 140 : 82, now + 0.42);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 340;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.11, now + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.44);
    osc.connect(lp);
    lp.connect(g);
    g.connect(master);
    osc.start(now);
    osc.stop(now + 0.46);
  }

  function playClick() {
    if (!ensureStarted() || !ctx || muted) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1400, now);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.07, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.035);
    osc.connect(g);
    g.connect(master);
    osc.start(now);
    osc.stop(now + 0.04);
  }

  function update(time, openAmount = 0, stressLevel = 0, humGain = 0) {
    if (!ctx || muted) return;
    const cutoff = 125 + Math.max(0, Math.min(1, openAmount)) ** 2 * 1325;
    occlusionFilter.frequency.setTargetAtTime(cutoff, ctx.currentTime, 0.06);
    droneGain.gain.setTargetAtTime(Math.max(0, humGain) * (0.04 + openAmount * 0.05), ctx.currentTime, 0.08);

    if (stressLevel > 0.35 && time >= nextHeartAt) {
      nextHeartAt = time + 0.85 - stressLevel * 0.25;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(58, now);
      osc.frequency.exponentialRampToValueAtTime(34, now + 0.14);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.1 * stressLevel, now + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
      osc.connect(g);
      g.connect(master);
      osc.start(now);
      osc.stop(now + 0.19);
    }
  }

  function toggleMute(force) {
    muted = typeof force === 'boolean' ? force : !muted;
    if (master && ctx) master.gain.setTargetAtTime(muted ? 0 : 0.45, ctx.currentTime, 0.03);
    return muted;
  }

  function dispose() {
    if (droneOsc) {
      try { droneOsc.stop(); } catch { /* ignore */ }
    }
    if (ctx) {
      ctx.close().catch(() => {});
      ctx = null;
    }
    started = false;
  }

  return {
    ensureStarted,
    playStep,
    playArcZap,
    playDoor,
    playClick,
    update,
    toggleMute,
    get isMuted() {
      return muted;
    },
    dispose,
  };
}

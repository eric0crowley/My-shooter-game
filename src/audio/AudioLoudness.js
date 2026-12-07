// Roadmap 2.7 — Runtime RMS + peak loudness normalization across all decoded audio clips
// so quiet samples and hot clips sit in a consistent, non-clipping range on phone speakers.

export const LOUDNESS_DEFAULTS = Object.freeze({
  targetRms: 0.16,
  targetPeak: 0.88,
  minGain: 0.35,
  maxGain: 2.2,
  activeThreshold: 0.004,
});

/**
 * Measure active RMS (ignoring near-silent tails) and peak amplitude across all channels.
 * Works on real Web Audio `AudioBuffer` objects and lightweight test stubs.
 */
export function measureBufferLoudness(buffer, activeThreshold = LOUDNESS_DEFAULTS.activeThreshold) {
  if (!buffer || typeof buffer.getChannelData !== 'function') {
    return { rms: 0, peak: 0, activeSamples: 0 };
  }
  const channels = Math.max(1, Math.floor(Number(buffer.numberOfChannels) || 1));
  let sumSq = 0;
  let totalSumSq = 0;
  let totalCount = 0;
  let activeSamples = 0;
  let peak = 0;

  for (let c = 0; c < channels; c++) {
    const data = buffer.getChannelData(c);
    if (!data || !data.length) continue;
    for (let i = 0; i < data.length; i++) {
      const s = Math.abs(data[i]);
      if (!Number.isFinite(s)) continue;
      if (s > peak) peak = s;
      const sq = s * s;
      totalSumSq += sq;
      totalCount++;
      if (s >= activeThreshold) {
        sumSq += sq;
        activeSamples++;
      }
    }
  }

  if (totalCount === 0 || peak <= 0) return { rms: 0, peak: 0, activeSamples: 0 };
  const rms = activeSamples > 0
    ? Math.sqrt(sumSq / activeSamples)
    : Math.sqrt(totalSumSq / totalCount);
  return { rms, peak, activeSamples };
}

/**
 * Compute a safe linear gain multiplier that pulls RMS toward `targetRms` while
 * clamping inside [minGain, maxGain] and preventing peaks above `targetPeak`.
 */
export function computeNormalizationGain(stats, cfg = LOUDNESS_DEFAULTS) {
  const rms = Number(stats?.rms);
  const peak = Number(stats?.peak);
  if (!(rms > 0) || !(peak > 0) || !Number.isFinite(rms) || !Number.isFinite(peak)) return 1;
  const targetRms = cfg.targetRms ?? LOUDNESS_DEFAULTS.targetRms;
  const targetPeak = cfg.targetPeak ?? LOUDNESS_DEFAULTS.targetPeak;
  const minGain = cfg.minGain ?? LOUDNESS_DEFAULTS.minGain;
  const maxGain = cfg.maxGain ?? LOUDNESS_DEFAULTS.maxGain;

  let gain = targetRms / rms;
  gain = Math.max(minGain, Math.min(maxGain, gain));
  if (peak * gain > targetPeak) {
    gain = Math.min(gain, targetPeak / peak);
  }
  return +Math.max(0.1, gain).toFixed(4);
}

export class AudioLoudnessTable {
  constructor(cfg = LOUDNESS_DEFAULTS) {
    this.cfg = { ...LOUDNESS_DEFAULTS, ...cfg };
    this.entries = new Map();
  }

  register(id, buffer) {
    if (!id || !buffer) return 1;
    const measured = measureBufferLoudness(buffer, this.cfg.activeThreshold);
    const gain = computeNormalizationGain(measured, this.cfg);
    this.entries.set(id, { ...measured, gain });
    return gain;
  }

  gainFor(id) {
    return this.entries.get(id)?.gain ?? 1;
  }

  stats(id) {
    return this.entries.get(id) || null;
  }
}

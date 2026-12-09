// Dynamic atmosphere/weather mood presets inspired by Samurai Field Demo,
// driving grass wind gusts and floating mote drift without extra render passes.

export const WEATHER_MOODS = Object.freeze({
  sunny: {
    label: 'آفتابی',
    windMul: 1.0,
    gustAmp: 0.28,
    gustPeriod: 9.0,
    moteSpeed: 1.0,
    tipGlowMul: 1.0,
  },
  goldenHour: {
    label: 'غروب طلایی',
    windMul: 0.88,
    gustAmp: 0.24,
    gustPeriod: 11.0,
    moteSpeed: 0.85,
    tipGlowMul: 1.45,
  },
  windy: {
    label: 'باد شدید',
    windMul: 1.55,
    gustAmp: 0.44,
    gustPeriod: 6.5,
    moteSpeed: 1.8,
    tipGlowMul: 1.05,
  },
  calm: {
    label: 'آرام',
    windMul: 0.55,
    gustAmp: 0.12,
    gustPeriod: 14.0,
    moteSpeed: 0.55,
    tipGlowMul: 0.9,
  },
  storm: {
    label: 'طوفانی',
    windMul: 1.85,
    gustAmp: 0.55,
    gustPeriod: 4.8,
    moteSpeed: 2.25,
    tipGlowMul: 0.65,
  },
});

export function createMoodController({
  grassField = null,
  ambientMotes = null,
  canopyWind = null,
  baseWind = 0.13,
  baseTipGlow = 0.16,
  mood = 'sunny',
} = {}) {
  let currentMood = WEATHER_MOODS[mood] ? mood : 'sunny';
  let clock = 0;

  const applyInstant = () => {
    const cfg = WEATHER_MOODS[currentMood];
    const gustPhase = Math.sin((clock / cfg.gustPeriod) * Math.PI * 2);
    const gustFactor = 1 + cfg.gustAmp * gustPhase;
    if (grassField?.uniforms?.uWindStrength) {
      grassField.uniforms.uWindStrength.value = baseWind * cfg.windMul * gustFactor;
    }
    if (grassField?.uniforms?.uTipGlow) {
      grassField.uniforms.uTipGlow.value = baseTipGlow * cfg.tipGlowMul;
    }
    if (canopyWind?.uniforms?.uWindStrength) {
      canopyWind.uniforms.uWindStrength.value = canopyWind.baseWind * cfg.windMul * gustFactor;
    }
    ambientMotes?.setWindScale?.(cfg.moteSpeed * gustFactor);
  };

  const setMood = (nextMood) => {
    if (!WEATHER_MOODS[nextMood]) return false;
    currentMood = nextMood;
    applyInstant();
    return true;
  };

  const update = (dt) => {
    clock += Math.min(0.05, Math.max(0, dt || 0));
    applyInstant();
  };

  applyInstant();

  return {
    getMood: () => currentMood,
    setMood,
    update,
  };
}

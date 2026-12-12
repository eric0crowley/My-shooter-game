import * as THREE from 'three';

// Dynamic atmosphere/weather mood presets driving sky, fog, lighting, exposure,
// grass wind gusts, canopy sway, and floating mote drift without extra render passes.

export const WEATHER_MOODS = Object.freeze({
  sunny: {
    label: 'آفتابی',
    windMul: 1.0,
    gustAmp: 0.28,
    gustPeriod: 9.0,
    moteSpeed: 1.0,
    tipGlowMul: 1.0,
    skyTint: 0xffffff,
    skyTintStrength: 0.0,
    skyDarken: 0.0,
    skyDesat: 0.0,
    warmth: 0.0,
    sunElevOffset: 0.0,
    fogNearMul: 1.0,
    fogFarMul: 1.0,
    fogDarken: 0.0,
    hemiIntensityMul: 1.0,
    sunIntensityMul: 1.0,
    exposureOffset: 0.0,
  },
  goldenHour: {
    label: 'غروب طلایی',
    windMul: 0.88,
    gustAmp: 0.24,
    gustPeriod: 11.0,
    moteSpeed: 0.85,
    tipGlowMul: 1.45,
    skyTint: 0xffb86c,
    skyTintStrength: 0.24,
    skyDarken: 0.04,
    skyDesat: 0.0,
    warmth: 0.35,
    sunElevOffset: -0.18,
    fogNearMul: 0.88,
    fogFarMul: 0.90,
    fogDarken: 0.04,
    hemiIntensityMul: 0.94,
    sunIntensityMul: 0.92,
    exposureOffset: 0.04,
  },
  windy: {
    label: 'باد شدید',
    windMul: 1.55,
    gustAmp: 0.44,
    gustPeriod: 6.5,
    moteSpeed: 1.8,
    tipGlowMul: 1.05,
    skyTint: 0xead8be,
    skyTintStrength: 0.14,
    skyDarken: 0.06,
    skyDesat: 0.12,
    warmth: 0.10,
    sunElevOffset: -0.04,
    fogNearMul: 0.84,
    fogFarMul: 0.86,
    fogDarken: 0.06,
    hemiIntensityMul: 0.96,
    sunIntensityMul: 0.95,
    exposureOffset: -0.01,
  },
  calm: {
    label: 'آرام',
    windMul: 0.55,
    gustAmp: 0.12,
    gustPeriod: 14.0,
    moteSpeed: 0.55,
    tipGlowMul: 0.9,
    skyTint: 0xeaf4ff,
    skyTintStrength: 0.08,
    skyDarken: -0.02,
    skyDesat: 0.0,
    warmth: 0.03,
    sunElevOffset: 0.04,
    fogNearMul: 1.08,
    fogFarMul: 1.12,
    fogDarken: -0.02,
    hemiIntensityMul: 1.0,
    sunIntensityMul: 0.98,
    exposureOffset: 0.01,
  },
  storm: {
    label: 'طوفانی',
    windMul: 1.85,
    gustAmp: 0.55,
    gustPeriod: 4.8,
    moteSpeed: 2.25,
    tipGlowMul: 0.65,
    skyTint: 0x5c6f82,
    skyTintStrength: 0.56,
    skyDarken: 0.42,
    skyDesat: 0.48,
    warmth: -0.18,
    sunElevOffset: -0.14,
    fogNearMul: 0.52,
    fogFarMul: 0.56,
    fogDarken: 0.38,
    hemiIntensityMul: 0.78,
    sunIntensityMul: 0.52,
    exposureOffset: -0.16,
  },
});

const _scratchTint = new THREE.Color();

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function modulateColor(out, base, defCfg, tgtCfg, { linearHex = false, darkenScale = 1, tintScale = 0.75, desatScale = 1, useFogDarken = false } = {}) {
  out.copy(base);
  if (defCfg === tgtCfg) return out;

  const tgtDark = useFogDarken ? (tgtCfg.fogDarken ?? tgtCfg.skyDarken ?? 0) : (tgtCfg.skyDarken || 0);
  const defDark = useFogDarken ? (defCfg.fogDarken ?? defCfg.skyDarken ?? 0) : (defCfg.skyDarken || 0);
  const relDarken = (tgtDark - defDark) * darkenScale;
  const relDesat = ((tgtCfg.skyDesat || 0) - (defCfg.skyDesat || 0)) * desatScale;
  const relWarmth = (tgtCfg.warmth || 0) - (defCfg.warmth || 0);

  const mul = clamp(1 - relDarken, 0.25, 1.35);
  out.multiplyScalar(mul);

  if (relDesat > 0) {
    const k = clamp(relDesat, 0, 0.85);
    const luma = out.r * 0.2126 + out.g * 0.7152 + out.b * 0.0722;
    out.setRGB(
      out.r + (luma - out.r) * k,
      out.g + (luma - out.g) * k,
      out.b + (luma - out.b) * k,
    );
  }

  if (relWarmth !== 0) {
    out.r = clamp(out.r * clamp(1 + relWarmth * 0.16, 0.75, 1.35), 0, 1.5);
    out.b = clamp(out.b * clamp(1 - relWarmth * 0.18, 0.65, 1.35), 0, 1.5);
  }

  const strength = clamp((tgtCfg.skyTintStrength || 0) * tintScale, 0, 0.85);
  if (tgtCfg.skyTint !== undefined && strength > 0) {
    _scratchTint.setHex(
      tgtCfg.skyTint,
      linearHex ? THREE.LinearSRGBColorSpace : THREE.SRGBColorSpace,
    );
    out.lerp(_scratchTint, strength);
  }
  return out;
}

function colorDiff(a, b) {
  return Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b);
}

export function createMoodController({
  grassField = null,
  ambientMotes = null,
  canopyWind = null,
  stormWeather = null,
  baseWind = 0.13,
  baseTipGlow = 0.16,
  mood = 'sunny',
  supportedMoods = null,
  scene = null,
  sky = null,
  renderer = null,
  baseExposure = null,
  transitionSpeed = 1.6,
} = {}) {
  const validList = Array.isArray(supportedMoods)
    ? supportedMoods.filter((id) => Boolean(WEATHER_MOODS[id]))
    : [];
  const defaultMood = WEATHER_MOODS[mood]
    ? mood
    : (validList.length ? validList[0] : 'sunny');
  if (validList.length && !validList.includes(defaultMood)) {
    validList.unshift(defaultMood);
  }
  const allowedMoods = validList.length ? Array.from(new Set(validList)) : Object.keys(WEATHER_MOODS);
  const allowedSet = new Set(allowedMoods);
  const defCfg = WEATHER_MOODS[defaultMood];
  let currentMood = defaultMood;
  let clock = 0;
  let converged = true;
  let lastFlash = 0;

  // Atmosphere targets (attached once; updated in-place with zero per-frame allocs).
  let targetScene = null;
  let targetSky = null;
  let targetRenderer = null;

  let hasSky = false;
  const baseHorizon = new THREE.Color();
  const baseZenith = new THREE.Color();
  const baseSunDir = new THREE.Vector3(0, 1, 0);
  const curHorizon = new THREE.Color();
  const curZenith = new THREE.Color();
  const curSunDir = new THREE.Vector3(0, 1, 0);
  const tgtHorizon = new THREE.Color();
  const tgtZenith = new THREE.Color();
  const tgtSunDir = new THREE.Vector3(0, 1, 0);

  let hasBg = false;
  const baseBg = new THREE.Color();
  const tgtBg = new THREE.Color();

  let hasFog = false;
  const baseFogColor = new THREE.Color();
  const tgtFogColor = new THREE.Color();
  let baseFogNear = 50;
  let baseFogFar = 200;
  let tgtFogNear = 50;
  let tgtFogFar = 200;

  let hasExposure = false;
  let baseExp = 1.05;
  let curExp = 1.05;
  let tgtExp = 1.05;

  const hemiLights = [];
  const dirLights = [];

  const computeTargets = () => {
    const tgtCfg = WEATHER_MOODS[currentMood];

    if (hasSky) {
      modulateColor(tgtHorizon, baseHorizon, defCfg, tgtCfg, { linearHex: true, darkenScale: 0.9, tintScale: 0.72 });
      modulateColor(tgtZenith, baseZenith, defCfg, tgtCfg, { linearHex: true, darkenScale: 1.05, tintScale: 0.78 });
      tgtSunDir.copy(baseSunDir);
      if (defCfg !== tgtCfg) {
        const elevShift = (tgtCfg.sunElevOffset || 0) - (defCfg.sunElevOffset || 0);
        tgtSunDir.y = clamp(tgtSunDir.y + elevShift, 0.08, 1.0);
        tgtSunDir.normalize();
      }
    }

    if (hasBg) {
      modulateColor(tgtBg, baseBg, defCfg, tgtCfg, { linearHex: false, darkenScale: 0.95, tintScale: 0.72 });
    }

    if (hasFog) {
      modulateColor(tgtFogColor, baseFogColor, defCfg, tgtCfg, { linearHex: false, darkenScale: 0.9, tintScale: 0.68, useFogDarken: true });
      const nearMul = (tgtCfg.fogNearMul || 1) / (defCfg.fogNearMul || 1);
      const farMul = (tgtCfg.fogFarMul || 1) / (defCfg.fogFarMul || 1);
      tgtFogNear = Math.max(1, baseFogNear * nearMul);
      tgtFogFar = Math.max(tgtFogNear + 12, baseFogFar * farMul);
    }

    if (hasExposure) {
      const expShift = (tgtCfg.exposureOffset || 0) - (defCfg.exposureOffset || 0);
      tgtExp = clamp(baseExp + expShift, 0.55, 1.65);
    }

    const hemiMul = (tgtCfg.hemiIntensityMul || 1) / (defCfg.hemiIntensityMul || 1);
    for (let i = 0; i < hemiLights.length; i++) {
      const entry = hemiLights[i];
      modulateColor(entry.tgtSky, entry.baseSky, defCfg, tgtCfg, { linearHex: false, darkenScale: 0.65, tintScale: 0.45, desatScale: 0.6 });
      modulateColor(entry.tgtGround, entry.baseGround, defCfg, tgtCfg, { linearHex: false, darkenScale: 0.75, tintScale: 0.35, desatScale: 0.6 });
      entry.tgtIntensity = Math.max(0.1, entry.baseIntensity * hemiMul);
    }

    const sunMul = (tgtCfg.sunIntensityMul || 1) / (defCfg.sunIntensityMul || 1);
    for (let i = 0; i < dirLights.length; i++) {
      const entry = dirLights[i];
      modulateColor(entry.tgtColor, entry.baseColor, defCfg, tgtCfg, { linearHex: false, darkenScale: 0.45, tintScale: 0.42, desatScale: 0.5 });
      entry.tgtIntensity = Math.max(0.1, entry.baseIntensity * sunMul);
    }
  };

  const snapAtmosphereToTargets = () => {
    curHorizon.copy(tgtHorizon);
    curZenith.copy(tgtZenith);
    curSunDir.copy(tgtSunDir);
    curExp = tgtExp;
    const u = targetSky?.material?.uniforms;
    if (hasSky && u) {
      u.horizon?.value?.copy(tgtHorizon);
      u.zenith?.value?.copy(tgtZenith);
      u.sunDirection?.value?.copy(tgtSunDir);
    }
    if (hasBg && targetScene?.background?.isColor) {
      targetScene.background.copy(tgtBg);
    }
    if (hasFog && targetScene?.fog) {
      targetScene.fog.color?.copy(tgtFogColor);
      if ('near' in targetScene.fog) targetScene.fog.near = tgtFogNear;
      if ('far' in targetScene.fog) targetScene.fog.far = tgtFogFar;
    }
    if (hasExposure && targetRenderer) {
      targetRenderer.toneMappingExposure = tgtExp;
    }
    for (let i = 0; i < hemiLights.length; i++) {
      const entry = hemiLights[i];
      entry.curIntensity = entry.tgtIntensity;
      entry.light.color.copy(entry.tgtSky);
      entry.light.groundColor.copy(entry.tgtGround);
      entry.light.intensity = entry.tgtIntensity;
    }
    for (let i = 0; i < dirLights.length; i++) {
      const entry = dirLights[i];
      entry.curIntensity = entry.tgtIntensity;
      entry.light.color.copy(entry.tgtColor);
      entry.light.intensity = entry.tgtIntensity;
    }
    converged = true;
  };

  const stepAtmosphere = (alpha) => {
    let maxDiff = 0;
    const u = targetSky?.material?.uniforms;
    if (hasSky && u) {
      if (u.horizon?.value) {
        curHorizon.lerp(tgtHorizon, alpha);
        u.horizon.value.copy(curHorizon);
        maxDiff = Math.max(maxDiff, colorDiff(curHorizon, tgtHorizon));
      }
      if (u.zenith?.value) {
        curZenith.lerp(tgtZenith, alpha);
        u.zenith.value.copy(curZenith);
        maxDiff = Math.max(maxDiff, colorDiff(curZenith, tgtZenith));
      }
      if (u.sunDirection?.value) {
        curSunDir.lerp(tgtSunDir, alpha).normalize();
        u.sunDirection.value.copy(curSunDir);
        maxDiff = Math.max(maxDiff, curSunDir.distanceTo(tgtSunDir));
      }
    }
    if (hasBg && targetScene?.background?.isColor) {
      targetScene.background.lerp(tgtBg, alpha);
      maxDiff = Math.max(maxDiff, colorDiff(targetScene.background, tgtBg));
    }
    if (hasFog && targetScene?.fog) {
      if (targetScene.fog.color) {
        targetScene.fog.color.lerp(tgtFogColor, alpha);
        maxDiff = Math.max(maxDiff, colorDiff(targetScene.fog.color, tgtFogColor));
      }
      if ('near' in targetScene.fog) {
        targetScene.fog.near += (tgtFogNear - targetScene.fog.near) * alpha;
        maxDiff = Math.max(maxDiff, Math.abs(targetScene.fog.near - tgtFogNear) * 0.01);
      }
      if ('far' in targetScene.fog) {
        targetScene.fog.far += (tgtFogFar - targetScene.fog.far) * alpha;
        maxDiff = Math.max(maxDiff, Math.abs(targetScene.fog.far - tgtFogFar) * 0.005);
      }
    }
    if (hasExposure && targetRenderer) {
      curExp += (tgtExp - curExp) * alpha;
      targetRenderer.toneMappingExposure = curExp;
      maxDiff = Math.max(maxDiff, Math.abs(curExp - tgtExp));
    }
    for (let i = 0; i < hemiLights.length; i++) {
      const entry = hemiLights[i];
      entry.light.color.lerp(entry.tgtSky, alpha);
      entry.light.groundColor.lerp(entry.tgtGround, alpha);
      entry.curIntensity += (entry.tgtIntensity - entry.curIntensity) * alpha;
      entry.light.intensity = entry.curIntensity;
      maxDiff = Math.max(
        maxDiff,
        colorDiff(entry.light.color, entry.tgtSky),
        colorDiff(entry.light.groundColor, entry.tgtGround),
        Math.abs(entry.curIntensity - entry.tgtIntensity),
      );
    }
    for (let i = 0; i < dirLights.length; i++) {
      const entry = dirLights[i];
      entry.light.color.lerp(entry.tgtColor, alpha);
      entry.curIntensity += (entry.tgtIntensity - entry.curIntensity) * alpha;
      entry.light.intensity = entry.curIntensity;
      maxDiff = Math.max(
        maxDiff,
        colorDiff(entry.light.color, entry.tgtColor),
        Math.abs(entry.curIntensity - entry.tgtIntensity),
      );
    }
    if (maxDiff < 1e-4) {
      snapAtmosphereToTargets();
    }
  };

  const applyFlashOverlay = (flash) => {
    const f = clamp(flash, 0, 1);
    if (f <= 0 && lastFlash <= 0) return;
    lastFlash = f;
    const u = targetSky?.material?.uniforms;
    if (hasSky && u) {
      _scratchTint.setRGB(0.84, 0.90, 1.0);
      if (u.horizon?.value) u.horizon.value.copy(curHorizon).lerp(_scratchTint, f * 0.42);
      if (u.zenith?.value) u.zenith.value.copy(curZenith).lerp(_scratchTint, f * 0.55);
    }
    if (hasExposure && targetRenderer) {
      targetRenderer.toneMappingExposure = clamp(curExp + f * 0.28, 0.55, 1.75);
    }
    for (let i = 0; i < hemiLights.length; i++) {
      const entry = hemiLights[i];
      entry.light.intensity = entry.curIntensity * (1 + f * 0.75);
    }
    for (let i = 0; i < dirLights.length; i++) {
      const entry = dirLights[i];
      entry.light.intensity = entry.curIntensity * (1 + f * 1.15);
    }
  };

  const attachTargets = ({
    scene: nextScene = targetScene,
    sky: nextSky = targetSky,
    renderer: nextRenderer = targetRenderer,
    baseExposure: nextBaseExp = null,
  } = {}) => {
    targetScene = nextScene || null;
    targetSky = nextSky || null;
    targetRenderer = nextRenderer || null;

    const u = targetSky?.material?.uniforms;
    hasSky = Boolean(u?.horizon?.value && u?.zenith?.value && u?.sunDirection?.value);
    if (hasSky) {
      baseHorizon.copy(u.horizon.value);
      baseZenith.copy(u.zenith.value);
      baseSunDir.copy(u.sunDirection.value).normalize();
    }

    hasBg = Boolean(targetScene?.background?.isColor);
    if (hasBg) baseBg.copy(targetScene.background);

    hasFog = Boolean(targetScene?.fog?.color);
    if (hasFog) {
      baseFogColor.copy(targetScene.fog.color);
      baseFogNear = Number.isFinite(targetScene.fog.near) ? targetScene.fog.near : 50;
      baseFogFar = Number.isFinite(targetScene.fog.far) ? targetScene.fog.far : 200;
    }

    hasExposure = Boolean(targetRenderer && Number.isFinite(nextBaseExp ?? targetRenderer.toneMappingExposure));
    if (hasExposure) {
      baseExp = Number.isFinite(nextBaseExp) ? nextBaseExp : targetRenderer.toneMappingExposure;
    }

    hemiLights.length = 0;
    dirLights.length = 0;
    if (targetScene?.traverse) {
      targetScene.traverse((o) => {
        if (o.isHemisphereLight) {
          hemiLights.push({
            light: o,
            baseSky: o.color.clone(),
            baseGround: o.groundColor.clone(),
            tgtSky: o.color.clone(),
            tgtGround: o.groundColor.clone(),
            baseIntensity: o.intensity,
            curIntensity: o.intensity,
            tgtIntensity: o.intensity,
          });
        } else if (o.isDirectionalLight) {
          dirLights.push({
            light: o,
            baseColor: o.color.clone(),
            tgtColor: o.color.clone(),
            baseIntensity: o.intensity,
            curIntensity: o.intensity,
            tgtIntensity: o.intensity,
          });
        }
      });
    }

    computeTargets();
    snapAtmosphereToTargets();
  };

  const applyWindAndMotes = () => {
    const cfg = WEATHER_MOODS[currentMood];
    const gustPhase = Math.sin((clock / cfg.gustPeriod) * Math.PI * 2);
    const gustFactor = 1 + cfg.gustAmp * gustPhase;
    if (grassField?.uniforms?.uWindStrength) {
      grassField.uniforms.uWindStrength.value = baseWind * cfg.windMul * gustFactor;
    }
    if (grassField?.uniforms?.uTipGlow) {
      grassField.uniforms.uTipGlow.value = baseTipGlow * cfg.tipGlowMul;
    }
    if (grassField?.uniforms?.uWetness) {
      const targetWet = currentMood === 'storm' ? 0.92 : 0.0;
      const curWet = grassField.uniforms.uWetness.value || 0;
      grassField.uniforms.uWetness.value = curWet + (targetWet - curWet) * 0.15;
    }
    if (canopyWind?.uniforms?.uWindStrength) {
      const canopyActive = typeof canopyWind.isActive === 'function' ? canopyWind.isActive() : true;
      canopyWind.uniforms.uWindStrength.value = canopyActive ? canopyWind.baseWind * cfg.windMul * gustFactor : 0;
    }
    ambientMotes?.setWindScale?.(cfg.moteSpeed * gustFactor);
  };

  const setMood = (nextMood, { immediate = false } = {}) => {
    if (!WEATHER_MOODS[nextMood] || !allowedSet.has(nextMood)) return false;
    currentMood = nextMood;
    stormWeather?.setStorm?.(currentMood === 'storm');
    applyWindAndMotes();
    computeTargets();
    if (immediate) {
      snapAtmosphereToTargets();
    } else {
      converged = false;
    }
    return true;
  };

  const update = (dt) => {
    const rawDt = dt || 0;
    const step = rawDt > 0 ? Math.min(0.25, rawDt) : 0;
    clock += Math.min(0.05, step);
    applyWindAndMotes();
    if (!converged && step > 0) {
      const rate = Number.isFinite(transitionSpeed) && transitionSpeed > 0 ? transitionSpeed : 1.6;
      const alpha = 1 - Math.exp(-rate * step);
      stepAtmosphere(alpha);
    }
    const flash = stormWeather?.getFlashIntensity ? stormWeather.getFlashIntensity() : 0;
    applyFlashOverlay(flash);
  };

  if (scene || sky || renderer || baseExposure !== null) {
    attachTargets({ scene, sky, renderer, baseExposure });
  }
  stormWeather?.setStorm?.(currentMood === 'storm');
  applyWindAndMotes();

  return {
    getMood: () => currentMood,
    getDefaultMood: () => defaultMood,
    getSupportedMoods: () => allowedMoods.slice(),
    isTransitioning: () => !converged,
    attachTargets,
    setMood,
    update,
  };
}

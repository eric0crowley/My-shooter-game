import { assetUrl } from '../core/AssetUrl.js';
import { SampleLoadQueue } from './SampleLoadQueue.js';
import { spatialize, occludedBy } from './Spatial.js';
import { gunfireMix } from './Gunfire.js';
import { AudioLoudnessTable } from './AudioLoudness.js';
import { createProceduralSynth } from './ProceduralSynth.js';
import { buildProceduralImpulseData } from './Acoustics.js';

const ZOMBIE_SAMPLES = Object.freeze({
  'zombie:0': 'third-party/zombie-sfx/01.mp3',
  'zombie:1': 'third-party/zombie-sfx/02.mp3',
  'zombie:2': 'third-party/zombie-sfx/03.mp3',
});

// v0.5: CC0 Freesound one-shots (see public/third-party/cc0-sfx/NOTICE.md).
const SFX_DIR = 'third-party/cc0-sfx/';
export const CC0_SFX = Object.freeze([
  'ak47_fire', 'awp_fire', 'ak47_distant_a', 'ak47_distant_b', 'ak47_reload_1', 'ak47_reload_2', 'ak47_reload_3',
  'awp_bolt_1', 'brass_1', 'brass_2', 'brass_3', 'bodyfall', 'headshot', 'hurt', 'impact_concrete_1',
  'impact_concrete_2', 'impact_concrete_3', 'impact_concrete_4', 'impact_dirt', 'impact_flesh_1', 'impact_flesh_2',
  'impact_flesh_3', 'ricochet_1', 'whiz', 'step_concrete_1', 'step_concrete_2', 'step_concrete_3', 'step_concrete_4',
  'c4_explode',
]);
// How each weapon slot / model sounds: one recorded rifle shot re-pitched per gun.
export const SHOT_VOICES = Object.freeze({
  rifle: { id: 'ak47_fire', rate: 1.04, volume: .5 },
  'rifle:ak47': { id: 'ak47_fire', rate: .96, volume: .56 },
  'rifle:m4a1': { id: 'ak47_fire', rate: 1.12, volume: .46 },
  pistol: { id: 'ak47_fire', rate: 1.42, volume: .4 },
  'pistol:makarov': { id: 'ak47_fire', rate: 1.6, volume: .34 },
  shotgun: { id: 'awp_fire', rate: .8, volume: .58 },
  sniper: { id: 'awp_fire', rate: 1, volume: .66 },
  'shotgun:classic': { id: 'awp_fire', rate: .74, volume: .62 },
});
export function shotVoice(weaponId, modelId) {
  return SHOT_VOICES[`${weaponId}:${modelId}`] || SHOT_VOICES[weaponId] || SHOT_VOICES.rifle;
}

// v0.8: licensed Hazmob FPS audio (public/licensed/hazmob-sfx, see NOTICE.md).
// Kept separate from the CC0 pack; if a file is missing the CC0 voice above
// (or the synthesized fallback) plays instead. ?nolicensed disables the pack.
export const LICENSED_DIR = 'licensed/hazmob-sfx/';
const range = (base, n, from = 0) => Array.from({ length: n }, (_, i) => `${base}_${i + from}`);
export const LICENSED_SFX = Object.freeze([
  'shot_scar', 'shot_akm', 'shot_m4a1', 'shot_deagle', 'shot_glock', 'shot_benelli', 'shot_sawedoff', 'shot_m24', 'shot_awp', 'shot_aks74',
  ...range('step', 5), ...range('step_metal', 5), 'land', ...range('flyby', 6), 'hitmarker', 'hitmarker_head', 'headshot_0', 'headshot_1',
  ...range('crouch', 3, 1), 'dryfire', 'pickup', 'ui_click', 'ui_tab', 'ui_choose', 'crate_open', 'roulette_tick', 'crate_win', 'coin',
  'vo_double', 'vo_triple', 'vo_quad', 'vo_penta', 'vo_headshot', 'vo_firstblood', 'vo_enemy_down',
  'match_start', 'siren', 'timer', 'jump', 'achieve',
]);
export const LICENSED_MUSIC = Object.freeze({ menu: 'music_menu', win: 'music_win', lose: 'music_lose' });
// T2.2: packed Ogg Opus audio-sprites inside public/licensed/hazmob-sfx/ (keeps public/ < 400 files).
export const LICENSED_SPRITES = Object.freeze({
  sprite_surfaces: Object.freeze({
    step_grass_0: Object.freeze({ offset: 0.02, duration: 0.376 }),
    step_grass_1: Object.freeze({ offset: 0.556, duration: 0.376 }),
    step_grass_2: Object.freeze({ offset: 1.092, duration: 0.376 }),
    step_grass_3: Object.freeze({ offset: 1.628, duration: 0.47 }),
    step_grass_4: Object.freeze({ offset: 2.258, duration: 0.47 }),
    step_water_0: Object.freeze({ offset: 2.888, duration: 0.47 }),
    step_water_1: Object.freeze({ offset: 3.518, duration: 0.376 }),
    step_water_2: Object.freeze({ offset: 4.054, duration: 0.47 }),
    step_water_3: Object.freeze({ offset: 4.684, duration: 0.376 }),
    step_water_4: Object.freeze({ offset: 5.22, duration: 0.47 }),
    step_wood_0: Object.freeze({ offset: 5.85, duration: 0.376 }),
    step_wood_1: Object.freeze({ offset: 6.386, duration: 0.376 }),
    step_wood_2: Object.freeze({ offset: 6.922, duration: 0.376 }),
    step_wood_3: Object.freeze({ offset: 7.458, duration: 0.376 }),
    step_wood_4: Object.freeze({ offset: 7.994, duration: 0.376 }),
    land_grass: Object.freeze({ offset: 8.53, duration: 0.95 }),
    land_water: Object.freeze({ offset: 9.64, duration: 0.8 }),
    land_wood: Object.freeze({ offset: 10.6, duration: 0.95 }),
    land_metal: Object.freeze({ offset: 11.71, duration: 0.95 }),
  }),
  sprite_lowhealth: Object.freeze({
    lowhealth_heartbeat: Object.freeze({ offset: 0.02, duration: 1.0 }),
    lowhealth_breath: Object.freeze({ offset: 1.18, duration: 2.3 }),
  }),
  sprite_flashbang: Object.freeze({
    gr_flashbang_2: Object.freeze({ offset: 0.02, duration: 4.5 }),
  }),
});
export const LICENSED_SPRITE_INDEX = Object.freeze(
  Object.fromEntries(
    Object.entries(LICENSED_SPRITES).flatMap(([sprite, cues]) =>
      Object.entries(cues).map(([cue, spec]) => [cue, Object.freeze({ sprite, ...spec })])
    )
  )
);
// Real per-gun recordings: OS-4 carbine → SCAR-L, D-50 → Desert Eagle, R-7 (Remington 700) → M24.
export const LICENSED_SHOT_VOICES = Object.freeze({
  rifle: { id: 'shot_scar', volume: .5 },
  'rifle:ak47': { id: 'shot_akm', volume: .52 },
  'rifle:m4a1': { id: 'shot_m4a1', volume: .48 },
  pistol: { id: 'shot_deagle', volume: .5 },
  'pistol:makarov': { id: 'shot_glock', volume: .44, rate: 1.06 },
  shotgun: { id: 'shot_benelli', volume: .56 },
  'shotgun:classic': { id: 'shot_sawedoff', volume: .58 },
  sniper: { id: 'shot_m24', volume: .62 },
});
export function licensedShotVoice(weaponId, modelId) {
  return LICENSED_SHOT_VOICES[`${weaponId}:${modelId}`] || LICENSED_SHOT_VOICES[weaponId] || LICENSED_SHOT_VOICES.rifle;
}
// Announcer: multi-kill chain length → line. Pure, so it is unit-tested.
export function announcerLine({ chain = 1, headshot = false, firstBlood = false } = {}) {
  if (chain >= 5) return 'vo_penta';
  if (chain === 4) return 'vo_quad';
  if (chain === 3) return 'vo_triple';
  if (chain === 2) return 'vo_double';
  if (firstBlood) return 'vo_firstblood';
  if (headshot) return 'vo_headshot';
  return null;
}
const hz = (name) => `hz:${name}`;

// v1.1.2: audio from the owner-purchased "sample shooter" template
// (public/licensed/template-sfx, see NOTICE.md). Loaded as `sfx:tp:<name>`;
// every use falls back to the Hazmob / CC0 / synth voices when missing.
export const TEMPLATE_DIR = 'licensed/template-sfx/';
const nums = (base, n) => Array.from({ length: n }, (_, i) => `${base}_${i + 1}`);
export const TEMPLATE_SFX = Object.freeze([
  'm4_reload', 'm4_ready', 'ak_reload', 'ak_ready', 'mp5_reload', 'mp5_ready', 'pistol_reload', 'pistol_ready',
  'shotgun_reload', 'shotgun_reload_last', 'shotgun_ready', 'sights_up', 'sights_down', 'weapon_switch', 'no_ammo',
  'grenade_pull', ...nums('shell', 3), 'shell_sg', ...nums('impact_flesh', 2), ...nums('impact', 5), ...nums('impact_metal', 3),
  ...nums('impact_wood', 2), 'pain_small', 'pain_large', 'player_dead', 'catch_breath',
  ...nums('z_taunt', 3), 'z_brains', 'z_attack', 'z_die', 'explosion',
  ...nums('step_grass', 4), ...nums('step_gravel', 4), ...nums('step_stone', 4),
  ...nums('step_metal', 5), ...nums('step_wood', 5), ...nums('step_water', 5),
  'land_default', 'land_metal', 'land_wood', 'land_water',
]);
const tp = (name) => `tp:${name}`;
const STEP_VARIANTS = { grass: 4, gravel: 4, stone: 4, metal: 5, wood: 5, water: 5 };
/** Reload / draw recordings per slot and model (sniper keeps the CC0 bolt). */
export const TEMPLATE_WEAPON_VOICES = Object.freeze({
  rifle: { reload: 'm4_reload', ready: 'm4_ready' },
  'rifle:ak47': { reload: 'ak_reload', ready: 'ak_ready' },
  'rifle:m4a1': { reload: 'm4_reload', ready: 'm4_ready' },
  pistol: { reload: 'pistol_reload', ready: 'pistol_ready' },
  shotgun: { reload: 'shotgun_reload', last: 'shotgun_reload_last', ready: 'shotgun_ready' },
  sniper: { reload: null, ready: 'mp5_ready' },
});
export function templateWeaponVoice(weaponId, modelId) {
  return TEMPLATE_WEAPON_VOICES[`${weaponId}:${modelId}`] || TEMPLATE_WEAPON_VOICES[weaponId] || TEMPLATE_WEAPON_VOICES.rifle;
}
/** Playback rate that fits a recorded reload into the gun's real reload time. */
export function fitRate(clipSeconds, targetSeconds, min = .85, max = 1.4) {
  if (!(clipSeconds > 0) || !(targetSeconds > 0)) return 1;
  return Math.max(min, Math.min(max, clipSeconds / targetSeconds));
}
/** Footstep surface: map ground by default; crates/containers when standing on top of them. */
export function surfaceFor(mapId, feetY = 0) {
  const elevated = feetY > .25;
  if (mapId === 'harbor') return elevated ? 'metal' : 'concrete';
  if (mapId === 'yard') return elevated ? 'metal' : 'stone';
  if (mapId === 'range') return elevated ? 'wood' : 'gravel';
  return elevated ? 'wood' : 'concrete';
}
const pick = (base, n) => `${base}_${1 + Math.floor(Math.random() * n)}`;

export const REVERB = { outdoor: .05, indoor: .55 };

export class SoundEffects {
  constructor() {
    this.context = null;
    this.master = null;
    this.noiseBuffer = null;
    this.samples = new Map();
    this.sampleLoads = new SampleLoadQueue(4);
    this.samplesLoading = null;
    this.licensed = !(typeof location !== 'undefined' && new URLSearchParams(location.search).has('nolicensed'));
    this.voBusyUntil = 0;
    // v1.9.4 voice budget: a firefight plus explosions plus echo used to start as many buffer sources as
    // the graph was asked for, and every one of them costs a mixer voice on a phone. 24 simultaneous
    // one-shots is well past what is audible; past that the oldest non-priority voice is cut.
    this.voices = new Map();
    this.maxVoices = 24;
    this.loudness = new AudioLoudnessTable();
    this.musicEnabled = true;
    this.musicVolume = .32;
    this.musicEl = null; this.musicKind = null; this.musicFade = null;
    this.duckGain = null;
    this.onDuck = null;
    this.synth = createProceduralSynth();
    this.acousticProfile = { zoneType: 'open', indoor: 0, reverbGain: REVERB.outdoor, toneHz: 1800, slapDelay: 0.12, slapGain: 0.04 };
  }

  updateSynth(time, openAmount = 1, stressLevel = 0, humGain = 0) {
    if (!this.context) return;
    this.synth?.update?.(time, openAmount, stressLevel, humGain);
  }

  playArcZap() {
    if (!this.context) return;
    this.synth?.playArcZap?.();
  }

  disposeSynth() {
    this.synth?.dispose?.();
  }

  /**
   * Pillar 3: Dynamic 200-400ms mix ducking on heavy explosions, flashbangs, or
   * critical damage so footsteps, gunfire transients, and callouts stay clear.
   */
  duckMix(level = 0.48, durationSec = 0.30) {
    const dur = Math.max(0.20, Math.min(0.40, Number.isFinite(durationSec) ? durationSec : 0.30));
    const target = Math.max(0.22, Math.min(1, Number.isFinite(level) ? level : 0.48));
    try { this.onDuck?.(target, dur); } catch { /* ignore */ }
    if (!this.context || !this.duckGain?.gain) return false;
    const now = this.context.currentTime;
    const g = this.duckGain.gain;
    try {
      g.cancelScheduledValues?.(now);
      g.setValueAtTime?.(g.value ?? 1, now);
      g.linearRampToValueAtTime?.(target, now + 0.025);
      g.setTargetAtTime?.(1, now + dur * 0.45, dur * 0.25);
    } catch { /* fake audio context */ }
    return true;
  }

  async unlock() {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return false;
    if (!this.context) {
      this.context = new AudioContextClass();
      this.master = this.context.createGain();
      this.master.gain.value = 0.32;
      this.duckGain = this.context.createGain();
      this.duckGain.gain.value = 1;
      this.master.connect(this.duckGain);
      // Roadmap 2.7: safety compressor/limiter keeps stacked explosions & gunfire from clipping phone speakers.
      if (typeof this.context.createDynamicsCompressor === 'function') {
        this.compressor = this.context.createDynamicsCompressor();
        this.compressor.threshold.value = -10;
        this.compressor.knee.value = 12;
        this.compressor.ratio.value = 6;
        this.compressor.attack.value = 0.003;
        this.compressor.release.value = 0.16;
        this.duckGain.connect(this.compressor);
        this.compressor.connect(this.context.destination);
      } else {
        this.duckGain.connect(this.context.destination);
      }
      // v1.4 + v1.9.46 multi-zone stereo impulse response + acoustic slapback echo tap
      try {
        const ctx = this.context;
        this._zoneIrBuffers = new Map();
        this._activeIrZone = 'alley';
        const getZoneIr = (zoneType) => {
          const z = zoneType || 'alley';
          if (this._zoneIrBuffers.has(z)) return this._zoneIrBuffers.get(z);
          const data = buildProceduralImpulseData(ctx.sampleRate, z);
          const buf = ctx.createBuffer(2, data.length, ctx.sampleRate);
          buf.getChannelData(0).set(data.channels[0]);
          buf.getChannelData(1).set(data.channels[1]);
          this._zoneIrBuffers.set(z, buf);
          return buf;
        };
        this._getZoneIr = getZoneIr;
        this.reverb = ctx.createConvolver();
        this.reverb.buffer = getZoneIr('alley');
        this.reverbSend = ctx.createGain(); this.reverbSend.gain.value = REVERB.outdoor;
        this.reverbTone = ctx.createBiquadFilter?.();
        if (this.reverbTone) {
          this.reverbTone.type = 'lowpass';
          this.reverbTone.frequency.value = 1800;
          this.master.connect(this.reverbSend);
          this.reverbSend.connect(this.reverbTone);
          this.reverbTone.connect(this.reverb);
        } else {
          this.master.connect(this.reverbSend);
          this.reverbSend.connect(this.reverb);
        }
        if (typeof ctx.createDelay === 'function') {
          this.slapDelayNode = ctx.createDelay(0.35);
          this.slapDelayNode.delayTime.value = this.acousticProfile?.slapDelay || 0.055;
          this.slapGainNode = ctx.createGain();
          this.slapGainNode.gain.value = (this.acousticProfile?.slapGain || 0.04) * 0.45;
          this.master.connect(this.slapDelayNode);
          this.slapDelayNode.connect(this.slapGainNode);
          this.slapGainNode.connect(this.reverbTone || this.reverb);
        }
        this.reverb.connect(ctx.destination);
      } catch { this.reverb = null; this.reverbTone = null; this.slapDelayNode = null; this.slapGainNode = null; }
      this.noiseBuffer = this.context.createBuffer(1, Math.floor(this.context.sampleRate * 0.22), this.context.sampleRate);
      const samples = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    }
    if (this.context.state === 'suspended') await this.context.resume();
    if (!this.samplesLoading) this.samplesLoading = Promise.all([this.loadRecoveredSamples(), this.loadCC0Samples(), this.loadLicensedSamples(), this.loadTemplateSamples()]);
    return true;
  }

  async loadRecoveredSamples() {
    // Retired /recovered/ audio pack; load CC0 zombie vocals directly.
    await Promise.all(Object.entries(ZOMBIE_SAMPLES).map(([id, url]) => this.sampleLoads.run(async () => {
      try {
        const response = await fetch(assetUrl(url));
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const encoded = await response.arrayBuffer();
        const decoded = await this.context.decodeAudioData(encoded);
        this.samples.set(id, decoded);
        this.loudness.register(id, decoded);
      } catch (error) {
        // Synthesized fallbacks below keep audio working if an asset is unavailable.
        console.warn(`Could not load recovered audio sample ${id}.`, error);
      }
    })));
  }

  async loadCC0Samples() {
    await Promise.all(CC0_SFX.map(name => this.sampleLoads.run(async () => {
      try {
        const response = await fetch(assetUrl(`${SFX_DIR}${name}.ogg`));
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const decoded = await this.context.decodeAudioData(await response.arrayBuffer());
        this.samples.set(`sfx:${name}`, decoded);
        this.loudness.register(`sfx:${name}`, decoded);
      } catch (error) {
        console.warn(`Could not load CC0 sample ${name}.`, error);
      }
    })));
  }

  async loadLicensedSamples() {
    if (!this.licensed) return;
    await Promise.all([...LICENSED_SFX, ...Object.keys(LICENSED_SPRITES)].map(name => this.sampleLoads.run(async () => {
      try {
        const response = await fetch(assetUrl(`${LICENSED_DIR}${name}.ogg`));
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const decoded = await this.context.decodeAudioData(await response.arrayBuffer());
        this.samples.set(`sfx:${hz(name)}`, decoded);
        this.loudness.register(`sfx:${hz(name)}`, decoded);
      } catch { /* optional pack: CC0/synth fallbacks cover it */ }
    })));
  }

  async loadTemplateSamples() {
    if (!this.licensed) return;
    await Promise.all(TEMPLATE_SFX.map(name => this.sampleLoads.run(async () => {
      try {
        const response = await fetch(assetUrl(`${TEMPLATE_DIR}${name}.ogg`));
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const decoded = await this.context.decodeAudioData(await response.arrayBuffer());
        this.samples.set(`sfx:${tp(name)}`, decoded);
        this.loudness.register(`sfx:${tp(name)}`, decoded);
      } catch { /* optional pack */ }
    })));
  }

  tp(name, options, fallback) {
    if (this.sfx(tp(name), options)) return true;
    return fallback ? fallback() : false;
  }
  tpDuration(name) { return this.samples.get(`sfx:${tp(name)}`)?.duration || 0; }

  // ---------- v1.1.2 template handling sounds ----------
  ready(weaponId = 'rifle', modelId = null) {
    const v = templateWeaponVoice(weaponId, modelId);
    this.tp(v.ready, { volume: .38, jitter: .02, rate: weaponId === 'sniper' ? .9 : 1 }, () => this.tp('weapon_switch', { volume: .3 }));
  }
  sights(up = true) { this.tp(up ? 'sights_up' : 'sights_down', { volume: up ? .22 : .18, jitter: .03 }); }
  catchBreath() { this.tp('catch_breath', { volume: .22, jitter: .02 }); }
  zombieAttack(position, listener, camera, role = 'walker') {
    if (role === 'screamer' || role === 'caller') {
      this.tp('z_attack', { volume: .58, rate: 1.42, jitter: .06, position, listener, camera, range: 26 });
      return;
    }
    if (role === 'spitter') {
      this.tp('z_attack', { volume: .56, rate: 1.18, jitter: .07, position, listener, camera, range: 24 });
      return;
    }
    if (role === 'tank') {
      this.tp('z_attack', { volume: .72, rate: .55, jitter: .04, position, listener, camera, range: 28 });
      return;
    }
    if (role === 'mutant' || role === 'breaker') {
      this.tp('z_attack', { volume: .62, rate: .68, jitter: .05, position, listener, camera, range: 24 });
      return;
    }
    this.tp('z_attack', { volume: .5, jitter: .08, position, listener, camera, range: 18 });
  }
  zombieDie(position, listener, camera, role = 'walker') {
    const rate = (role === 'screamer' || role === 'caller') ? 1.28
      : role === 'spitter' ? 1.15
      : role === 'tank' ? .58
      : (role === 'mutant' || role === 'breaker') ? .72 : 1;
    this.tp('z_die', { volume: .42, rate, jitter: .1, position, listener, camera, range: 30 });
  }

  /** Licensed one-shot (falls back to `fallback()` when not loaded). */
  hz(name, options, fallback) {
    if (this.sfx(hz(name), options)) return true;
    return fallback ? fallback() : false;
  }

  // ---------- announcer (one line at a time, never stacked) ----------
  announce(line, { force = false } = {}) {
    if (!line || !this.context) return false;
    const now = this.context.currentTime;
    if (!force && now < this.voBusyUntil) return false;
    // headshot call-outs are rationed so a precise player does not hear it every kill
    if (line === 'vo_headshot' && now - (this.lastHeadshotVo ?? -99) < 8) return false;
    const buffer = this.samples.get(`sfx:${hz(line)}`);
    if (!buffer) return false;
    if (line === 'vo_headshot') this.lastHeadshotVo = now;
    this.voBusyUntil = now + buffer.duration * .85;
    return this.sfx(hz(line), { volume: .62, jitter: 0, priority: true });
  }

  // ---------- music: streamed <audio> (a 2.5 min track would cost ~28 MB decoded) ----------
  /** v1.4: 0 outdoors … 1 vaulted hall — scales the reverb send. */
  setIndoor(v) {
    if (!this.reverbSend || Math.abs((this.indoor ?? -1) - v) < .05) return;
    this.indoor = v;
    this.reverbSend.gain.setTargetAtTime(REVERB.outdoor + (REVERB.indoor - REVERB.outdoor) * v, this.context.currentTime, .2);
  }
  /** AAA-P1-6: apply full dynamic acoustic zone profile (reverb wetness + tone cutoff + slapback params). */
  setAcousticProfile(profile) {
    if (!profile) return;
    this.acousticProfile = profile;
    const ind = Number.isFinite(profile.indoor) ? profile.indoor : 0;
    if (this.reverbSend && this.context) {
      const targetGain = Number.isFinite(profile.reverbGain) ? profile.reverbGain : (REVERB.outdoor + (REVERB.indoor - REVERB.outdoor) * ind);
      this.indoor = ind;
      this.reverbSend.gain.setTargetAtTime(targetGain, this.context.currentTime, .2);
      if (this.reverbTone && Number.isFinite(profile.toneHz)) {
        this.reverbTone.frequency.setTargetAtTime(profile.toneHz, this.context.currentTime, .2);
      }
      if (this.slapDelayNode && this.slapGainNode) {
        if (Number.isFinite(profile.slapDelay)) {
          this.slapDelayNode.delayTime.setTargetAtTime(Math.max(0.01, Math.min(0.3, profile.slapDelay)), this.context.currentTime, .15);
        }
        if (Number.isFinite(profile.slapGain)) {
          this.slapGainNode.gain.setTargetAtTime(Math.max(0, Math.min(0.4, profile.slapGain * 0.45)), this.context.currentTime, .15);
        }
      }
      if (this.reverb && this._getZoneIr && profile.zoneType && profile.zoneType !== this._activeIrZone) {
        this._activeIrZone = profile.zoneType;
        this.reverb.buffer = this._getZoneIr(profile.zoneType);
      }
    } else {
      this.setIndoor(ind);
    }
  }
  setMusicEnabled(on) { this.musicEnabled = !!on; if (!on) this.music(null); }
  music(kind) {
    if (typeof Audio === 'undefined') return;
    if (!this.musicEnabled || !this.licensed) kind = null;
    if (kind === this.musicKind) return;
    const old = this.musicEl; this.musicKind = kind;
    clearInterval(this.musicFade); this.musicFade = null;
    if (old) { const el = old; const step = () => { el.volume = Math.max(0, el.volume - .04); if (el.volume <= 0) { el.pause(); return true; } return false; }; const t = setInterval(() => { if (step()) clearInterval(t); }, 40); }
    this.musicEl = null;
    if (!kind || !LICENSED_MUSIC[kind]) return;
    const el = new Audio(assetUrl(`${LICENSED_DIR}${LICENSED_MUSIC[kind]}.ogg`));
    el.loop = kind === 'menu'; el.volume = 0; el.preload = 'auto';
    this.musicEl = el;
    const target = kind === 'menu' ? this.musicVolume : this.musicVolume * 1.1;
    el.play().then(() => {
      // play() may resolve after mute, a match transition or another track.
      // An obsolete promise must not revive that track or steal the new timer.
      if (this.musicEl !== el) { el.volume = 0; el.pause(); return; }
      const fade = setInterval(() => {
        el.volume = Math.min(target, el.volume + .02);
        if (el.volume >= target) { clearInterval(fade); if (this.musicFade === fade) this.musicFade = null; }
      }, 50);
      this.musicFade = fade;
    }).catch(() => { if (this.musicEl === el) { this.musicEl = null; this.musicKind = null; } });
  }

  // ---------- small v0.8 cues ----------
  ui(kind = 'click') { this.hz(kind === 'tab' ? 'ui_tab' : kind === 'choose' ? 'ui_choose' : 'ui_click', { volume: kind === 'choose' ? .3 : .34, jitter: .02 }); }
  crouch() {
    this.hz(`crouch_${1 + Math.floor(Math.random() * 3)}`, { volume: .22, jitter: .05 });
    this.noise(0.065, 0.022, 1700); // subtle tactical gear / cloth shift
  }
  /** v1.8.16: your own slide — cloth and gravel scraping under you, not a body thump. */
  playerSlide(surface = 'concrete') {
    this.noise(0.26, 0.12, 760);
    this.tone(96, 0.2, 'sawtooth', 0.05, 58);
    if (this.tp(`step_${surface}_${1 + Math.floor(Math.random() * 4)}`, { volume: .22, rate: .82, jitter: .1 })) return;
    this.sfx(pick('step_concrete', 4), { volume: .2, rate: .8, jitter: .1 });
  }
  /** v1.8.16: pulling yourself up onto a ledge — a scuff, a grunt of effort, then a landed thud. */
  climb() {
    this.noise(0.14, 0.09, 1500);
    this.tone(190, 0.09, 'square', 0.035, 120);
    this.tp('catch_breath', { volume: .16, delay: .08 });
  }
  /** v1.8.16: an enemy sliding on the ground, from where it is (so you can hear the flank). */
  botSlide(position, listener, camera, { colliders = null } = {}) {
    const place = { position, listener, camera, colliders, range: 26, muffle: .45 };
    this.noise(0.24, 0.09, 820);
    if (position) this.hz('step_0', { ...place, volume: .18, rate: .74, jitter: .12 });
    else this.sfx(pick('step_concrete', 4), { volume: .16, rate: .74, jitter: .12 });
  }
  jump() { this.hz('jump', { volume: .2, jitter: .04 }); }
  dryFire() { if (this.tp('no_ammo', { volume: .4, jitter: .02 })) return; this.hz('dryfire', { volume: .35, jitter: .02 }, () => this.tone(900, .03, 'square', .03, 600)); }
  lowAmmoTick(remaining = 1) {
    if (remaining < 1 || remaining > 3) return;
    this.tone(2200 + (4 - remaining) * 280, 0.024, 'triangle', 0.032, 1350);
  }
  pickup() { this.hz('pickup', { volume: .4 }, () => this.tone(740, .09, 'triangle', .06, 1100)); }
  matchStart() { this.hz('match_start', { volume: .42, jitter: 0 }); }
  crateOpen() { this.hz('crate_open', { volume: .45, jitter: 0 }); }
  crateTick() { this.hz('roulette_tick', { volume: .28, jitter: .04 }, () => this.tone(1400, .025, 'square', .025, 900)); }
  crateWin(rarity) {
    const f = { common: 330, rare: 494, epic: 587, legendary: 740, mythic: 880 }[rarity] || 440;
    const high = rarity === 'legendary' || rarity === 'mythic';
    if (this.hz('crate_win', { volume: high ? .55 : .42, rate: high ? 1.06 : 1, jitter: 0 })) { if (high) this.hz('achieve', { volume: .4, delay: .25 }); return; }
    this.tone(f, .35, 'triangle', .07, f * 2);
  }
  coin() { this.hz('coin', { volume: .4 }); }

  /**
   * v1.9.1: free the node chain when the sound ends.
   *
   * Every shot used to leave its GainNode (plus a panner or filter) connected to the master bus
   * for the life of the page: a busy firefight creates ~70 nodes a second, so a few minutes of
   * play piled up tens of thousands of them, which costs memory and makes the audio graph slower
   * to traverse. `onended` fires for every started source, delayed or not.
   */
  /**
   * v1.9.4: count this one-shot against the voice budget and cut the oldest voice when it is full.
   * `priority` voices (announcer lines) are never the ones cut.
   */
  budgetVoice(source, gain, priority = false) {
    if (!source || !this.voices || !this.context) return;
    this.voices.set(source, { gain, priority });
    if (this.voices.size <= this.maxVoices) return;
    for (const [oldest, entry] of this.voices) {
      if (oldest === source || entry.priority) continue;
      const now = this.context?.currentTime ?? 0;
      try {
        const g = entry.gain?.gain;
        if (g?.cancelScheduledValues) g.cancelScheduledValues(now);
        if (g?.setValueAtTime) g.setValueAtTime(g.value ?? 0, now);
        if (g?.linearRampToValueAtTime) g.linearRampToValueAtTime(0.0001, now + 0.03);
      } catch { /* fake or closed context */ }
      try { oldest.stop?.(now + 0.035); } catch { /* already stopped */ }
      this.voices.delete(oldest);
      break;
    }
  }

  release(source, ...nodes) {
    if (!source) return;
    source.onended = () => {
      this.voices?.delete(source);
      try { source.disconnect(); } catch { /* already disconnected (context closed) */ }
      for (const node of nodes) { try { node?.disconnect?.(); } catch { /* already gone */ } }
    };
  }

  // Generic one-shot: optional rate, delay (s), and world position with
  // distance falloff + stereo pan relative to the camera.
  sfx(name, { volume = .5, rate = 1, jitter = .03, delay = 0, position = null, listener = null, camera = null, range = 40, colliders = null, muffle = .5, priority = false } = {}) {
    let buffer = this.samples.get(`sfx:${name}`);
    let sampleKey = `sfx:${name}`;
    let spriteCue = null;
    if (!buffer && typeof name === 'string' && name.startsWith('hz:')) {
      spriteCue = LICENSED_SPRITE_INDEX[name.slice(3)] || null;
      if (spriteCue) {
        sampleKey = `sfx:${hz(spriteCue.sprite)}`;
        buffer = this.samples.get(sampleKey);
      }
    }
    if (!this.context || !this.master || !buffer) return false;
    let k = 1, pan = 0, blocked = false, elevation = null;
    if (position && listener) {
      // v1.8.13 + AAA-P1-6: one model for distance, stereo pan, vertical elevation cue, and wall occlusion
      const mix = spatialize(position, listener, camera?.rotation?.y || 0, { range, colliders, muffle, listenerLift: 0 });
      if (mix.silent) return true;
      k = mix.gain; pan = mix.pan; blocked = mix.occluded; elevation = mix.elevation;
    }
    const source = this.context.createBufferSource();
    const gain = this.context.createGain();
    source.buffer = buffer;
    const pitchMul = elevation?.pitchMul ?? 1;
    source.playbackRate.value = rate * pitchMul * (1 - jitter + Math.random() * jitter * 2);
    gain.gain.value = volume * k * this.loudness.gainFor(sampleKey);
    source.connect(gain);
    let out = gain;
    const chain = [gain];
    if (blocked && typeof this.context.createBiquadFilter === 'function') {
      // behind a wall: keep it audible, take the edge off it (a wall is a lowpass, not a fade)
      const filter = this.context.createBiquadFilter();
      filter.type = 'lowpass'; filter.frequency.value = 1100; filter.Q.value = .6;
      if (elevation?.band === 'below') filter.frequency.value = Math.min(950, elevation.brightHz);
      out.connect(filter); out = filter; chain.push(filter);
    } else if (elevation && elevation.band !== 'level' && typeof this.context.createBiquadFilter === 'function') {
      const filter = this.context.createBiquadFilter();
      if (elevation.band === 'above') {
        filter.type = 'highshelf';
        filter.frequency.value = 2800;
        filter.gain.value = 3.5;
      } else {
        filter.type = 'lowpass';
        filter.frequency.value = elevation.brightHz;
        filter.Q.value = .5;
      }
      out.connect(filter); out = filter; chain.push(filter);
    }
    if (position && camera && this.context.createStereoPanner) {
      const panner = this.context.createStereoPanner();
      panner.pan.value = Math.max(-.85, Math.min(.85, pan));
      out.connect(panner); out = panner; chain.push(panner);
    }
    out.connect(this.master);
    this.release(source, ...chain);
    this.budgetVoice(source, gain, priority);
    if (spriteCue) source.start(this.context.currentTime + delay, spriteCue.offset, spriteCue.duration);
    else source.start(this.context.currentTime + delay);
    return true;
  }

  // Enemy rifle fire: close shots use the full report, far ones the echoey tail.
  enemyShot(position, listener, camera, { colliders = null, indoor = 0 } = {}) {
    if (!position || !listener) return;
    const d = Math.hypot(position.x - listener.x, (position.y ?? 0) - (listener.y ?? 0), position.z - listener.z);
    const place = { position, listener, camera, colliders, muffle: .45 };
    const mix = gunfireMix(d, indoor);
    const distant = Math.random() < .5 ? 'ak47_distant_a' : 'ak47_distant_b';
    // The near crack and the far report overlap instead of switching at a hard distance line.
    if (mix.near > 0.02) {
      if (!this.sfx(hz('shot_aks74'), { ...place, volume: .34 * mix.near, range: 48 })) {
        this.sfx('ak47_fire', { ...place, volume: .32 * mix.near, rate: 1.06, range: 48 });
      }
    }
    if (mix.far > 0.02) {
      if (!this.sfx(distant, { ...place, volume: .42 * mix.far, range: 90 }) && this.context) {
        this.synth?.playDistantShot?.(mix.far);
      }
    }
    // What comes back off the world: a long tail outside, a hard slapback in the metro.
    for (const echo of mix.echoes) {
      this.sfx(distant, { ...place, volume: echo.gain * .42, rate: echo.rate, delay: echo.delay, range: 120, muffle: .6 });
    }
  }

  /**
   * v1.8.13: an enemy footstep. Bots used to move in complete silence, which made them impossible to
   * track by ear. Distance and walls both matter: a step behind a wall is duller, not just quieter.
   */
  botStep(position, listener, camera, { colliders = null, sprint = false, zombie = false } = {}) {
    if (!this.context || !position || !listener) return false;
    if (Math.hypot(position.x - listener.x, (position.y ?? 0) - (listener.y ?? 0), position.z - listener.z) > 30) return false;
    const place = { position, listener, camera, colliders, muffle: .45, range: zombie ? 18 : 26 };
    const volume = zombie ? .3 : sprint ? .34 : .24;
    const rate = sprint ? 1.16 : zombie ? .82 : .97;
    if (this.sfx(hz(`step_${Math.floor(Math.random() * 5)}`), { ...place, volume, rate, jitter: .06 })) return true;
    if (this.tp(`step_concrete_${1 + Math.floor(Math.random() * 4)}`, { ...place, volume: volume * .85, rate, jitter: .06 })) return true;
    this.noise(0.05, volume * .25, 380);
    return false;
  }

  whiz(position, listener, camera, { colliders = null } = {}) {
    if (this.sfx(hz(`flyby_${Math.floor(Math.random() * 6)}`), { volume: .42, jitter: .06, position, listener, camera, colliders, range: 60 })) return;
    this.sfx('whiz', { volume: .3, rate: 1, jitter: .08, position, listener, camera, colliders, range: 12 });
  }

  impact(position, listener, camera, flesh = false, material = null, { colliders = null } = {}) {
    const r = (n) => 1 + Math.floor(Math.random() * n);
    if (flesh) {
      if (Math.random() < .5 && this.tp(`impact_flesh_${r(2)}`, { volume: .34, position, listener, camera, colliders, range: 30 })) return true;
      return this.sfx(pick('impact_flesh', 3), { volume: .32, position, listener, camera, colliders, range: 30 });
    }
    if (material === 'metal' && this.tp(`impact_metal_${r(3)}`, { volume: .2, jitter: .08, position, listener, camera, colliders, range: 30 })) return true;
    if (material === 'wood' && this.tp(`impact_wood_${r(2)}`, { volume: .24, jitter: .08, position, listener, camera, colliders, range: 30 })) return true;
    if (material === 'dirt' && this.sfx('impact_dirt', { volume: .26, jitter: .1, position, listener, camera, colliders, range: 30 })) return true;
    if (material === 'water') { this.noise?.(.12, .08, 2400); return this.sfx('impact_dirt', { volume: .2, rate: 1.5, jitter: .1, position, listener, camera, colliders, range: 30 }); }
    if (Math.random() < .5 && this.tp(`impact_${r(5)}`, { volume: .22, jitter: .08, position, listener, camera, colliders, range: 30 })) return true;
    if (Math.random() < .12) this.sfx('ricochet_1', { volume: .16, jitter: .1, position, listener, camera, colliders, range: 30 });
    return this.sfx(pick('impact_concrete', 4), { volume: .2, jitter: .08, position, listener, camera, colliders, range: 30 });
  }

  bodyfall(position, listener, camera) { this.sfx('bodyfall', { volume: .35, position, listener, camera, range: 35 }); }

  // Low-health heartbeat: Hazmob heartbeat + breath sprite when available, synthesized fallback otherwise.
  heartbeat(strength = 1) {
    if (this.sfx(hz('lowhealth_heartbeat'), { volume: 0.38 * strength, rate: 0.96 + 0.12 * strength, jitter: 0.03 })) {
      const now = this.context?.currentTime ?? 0;
      if (strength >= 0.7 && now - (this.lastBreathAt ?? -99) >= 2.25) {
        this.lastBreathAt = now;
        this.sfx(hz('lowhealth_breath'), { volume: 0.16 * strength, jitter: 0.03 });
      }
      return;
    }
    this.tone(62, .11, 'sine', .14 * strength, 44);
    if (typeof window !== 'undefined') window.setTimeout(() => this.tone(56, .12, 'sine', .1 * strength, 40), 170);
  }

  playRecoveredSample(id, volume = 0.65) {
    const buffer = this.samples.get(id);
    if (!this.context || !this.master || !buffer) return false;
    const source = this.context.createBufferSource();
    const gain = this.context.createGain();
    source.buffer = buffer;
    source.playbackRate.value = 0.96 + Math.random() * 0.08;
    gain.gain.setValueAtTime(volume * this.loudness.gainFor(id), this.context.currentTime);
    source.connect(gain);
    gain.connect(this.master);
    this.release(source, gain);
    source.start();
    return true;
  }

  zombie(position, listener, camera) {
    if (!this.context || !this.master || !position || !listener) return false;
    if (Math.random() < .45) {
      const name = ['z_taunt_1', 'z_taunt_2', 'z_taunt_3', 'z_brains'][Math.floor(Math.random() * 4)];
      if (this.tp(name, { volume: name === 'z_brains' ? .4 : .5, rate: .92, jitter: .1, position, listener, camera, range: 24 })) return true;
    }
    const dx = position.x - listener.x, dz = position.z - listener.z;
    const distance = Math.hypot(dx, dz);
    if (distance >= 24) return false;
    const buffer = this.samples.get(`zombie:${Math.floor(Math.random() * 3)}`);
    if (!buffer) {
      const att = Math.max(0, 1 - distance / 24);
      if (att > 0.05) this.synth?.playZombieFoley?.('walker', att);
      return att > 0.05;
    }
    const source = this.context.createBufferSource();
    const gain = this.context.createGain();
    source.buffer = buffer;
    source.playbackRate.value = 0.8 + Math.random() * 0.35;
    gain.gain.value = 0.58 * Math.max(0, 1 - distance / 24);
    source.connect(gain);
    // Camera's right vector projected onto the horizontal plane for stereo.
    if (typeof this.context.createStereoPanner === 'function' && camera?.matrixWorld && distance > 0.001) {
      const elements = camera.matrixWorld.elements;
      const pan = Math.max(-1, Math.min(1, (dx * elements[0] + dz * elements[2]) / distance));
      const panner = this.context.createStereoPanner();
      panner.pan.value = pan;
      gain.connect(panner); panner.connect(this.master);
    } else gain.connect(this.master);
    source.start();
    return true;
  }

  tone(frequency, duration, type = 'sine', volume = 0.12, endFrequency = frequency) {
    if (!this.context || !this.master) return;
    const now = this.context.currentTime;
    const oscillator = this.context.createOscillator();
    const gain = this.context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(Math.max(20, frequency), now);
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, endFrequency), now + duration);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    oscillator.connect(gain);
    gain.connect(this.master);
    this.release(oscillator, gain);
    this.budgetVoice(oscillator, gain);
    oscillator.start(now);
    oscillator.stop(now + duration + 0.012);
  }

  noise(duration, volume, cutoff = 1800) {
    if (!this.context || !this.master || !this.noiseBuffer) return;
    const now = this.context.currentTime;
    const source = this.context.createBufferSource();
    const filter = this.context.createBiquadFilter();
    const gain = this.context.createGain();
    source.buffer = this.noiseBuffer;
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, now);
    gain.gain.setValueAtTime(Math.max(0.0001, volume), now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    this.release(source, filter, gain);
    this.budgetVoice(source, gain);
    source.start(now);
    source.stop(now + duration);
  }

  shot(weaponId, modelId, quiet = false) {
    if (!this.context) return;
    const lv = licensedShotVoice(weaponId, modelId);
    const ac = this.acousticProfile;
    // Pillar 3: 3-layer gunfire (Layer 1: mechanical transient, Layer 2: body punch, Layer 3: room/outdoor tail)
    this.noise(0.016, quiet ? 0.032 : 0.055, quiet ? 3200 : 4400);
    this.tone(weaponId === 'shotgun' ? 68 : (weaponId === 'pistol' ? 112 : 88), 0.085, 'sine', quiet ? 0.032 : 0.09, 36);
    const addTail = () => {
      if (quiet) return;
      if (ac && ac.indoor > 0.35) {
        const slapVol = Math.min(0.24, (ac.slapGain ?? 0.14) * (weaponId === 'sniper' ? 1.25 : 0.95));
        const slapDelay = ac.slapDelay ?? 0.045;
        this.sfx(Math.random() < .5 ? 'ak47_distant_a' : 'ak47_distant_b', { volume: slapVol, delay: slapDelay, rate: ac.zoneType === 'tunnel' ? 1.06 : 0.96, jitter: .04 });
      } else {
        this.sfx(Math.random() < .5 ? 'ak47_distant_a' : 'ak47_distant_b', { volume: weaponId === 'sniper' ? 0.14 : 0.085, delay: 0.065, rate: 0.92, jitter: .04 });
      }
    };
    // v1.2 suppressor: quieter, higher, shorter-sounding shot
    if (this.sfx(hz(lv.id), { volume: lv.volume * (quiet ? .32 : 1), rate: (lv.rate || 1) * (quiet ? 1.22 : 1), jitter: .025 })) { addTail(); return; }
    const voice = shotVoice(weaponId, modelId);
    if (this.sfx(voice.id, { volume: voice.volume, rate: voice.rate, jitter: .02 })) {
      if (weaponId === 'sniper') this.sfx('awp_bolt_1', { volume: .5, delay: .42 });
      addTail();
      return;
    }
    const isShotgun = weaponId === 'shotgun';
    const isPistol = weaponId === 'pistol';
    const sampleVolume = isShotgun ? 0.52 : (isPistol ? 0.4 : 0.46);
    if (this.playRecoveredSample(`shot:${weaponId}`, sampleVolume)) { addTail(); return; }
    this.tone(isShotgun ? 88 : (isPistol ? 145 : 112), isShotgun ? 0.19 : 0.12, 'sawtooth', isShotgun ? 0.2 : 0.12, isShotgun ? 38 : 62);
    this.noise(isShotgun ? 0.17 : 0.1, isShotgun ? 0.22 : (isPistol ? 0.14 : 0.09), isShotgun ? 1200 : 2600);
  }

  /**
   * v1.8.16 + AAA-P1-6: four distinct combat feedback layers:
   *   body  — dull tick
   *   armor — crisp ceramic/metallic plate crack
   *   head  — varied high harmonic tick + skull ring
   *   kill  — varied falling cadence depending on headshot / streak
   */
  hit(headshot = false, killed = false, { armor = false, chain = 1 } = {}) {
    const body = () => {
      if (this.sfx(hz('hitmarker'), { volume: .3, jitter: .05 })) return true;
      this.sfx(pick('impact_flesh', 3), { volume: .18, jitter: .06 });
      this.tone(1040 + Math.random() * 120, 0.045, 'sine', 0.08, 720);
      return false;
    };
    if (armor) this.armorCrack(killed);
    if (headshot) {
      if (this.sfx(hz('hitmarker_head'), { volume: .42, jitter: .03 })) this.sfx(hz(`headshot_${Math.random() < .5 ? 0 : 1}`), { volume: .3, jitter: .04 });
      else if (!this.sfx('headshot', { volume: .42, jitter: .04 })) { body(); this.tone(1460 + Math.random() * 180, 0.055, 'sine', 0.048, 1180); }
    } else body();
    if (killed) this.killConfirmWith({ headshot, chain });
  }

  /** AAA-P1-6: armor hit / break metallic ceramic crack. */
  armorCrack(broken = false) {
    const r = 1 + Math.floor(Math.random() * 3);
    if (!this.tp(`impact_metal_${r}`, { volume: broken ? .34 : .22, rate: broken ? 1.25 : 1.05, jitter: .08 })) {
      this.noise(0.055, broken ? 0.12 : 0.075, 3400);
    }
    this.tone(broken ? 1860 : 1420, broken ? 0.09 : 0.05, 'triangle', broken ? 0.09 : 0.06, broken ? 880 : 1080);
  }

  /** Kill confirmation: a short, unmistakable drop in pitch under the hitmarker. */
  killConfirm() {
    return this.killConfirmWith({});
  }

  /** Varied kill confirmation cadence for standard, headshot, or multi-kill finish. */
  killConfirmWith({ headshot = false, chain = 1 } = {}) {
    const pitchBoost = Math.min(1.24, 1 + Math.max(0, chain - 1) * 0.055);
    this.tone((headshot ? 740 : 660) * pitchBoost, 0.075, 'triangle', 0.075, 495 * pitchBoost);
    this.tone((headshot ? 466 : 392) * pitchBoost, 0.11, 'sine', 0.055, 300);
    this.tp('achieve', { volume: headshot ? .15 : .12, rate: headshot ? 1.6 : 1.48, jitter: .04 });
  }

  /** AAA-P1-6: tactical radio squelch cue accompanying bilingual callouts. */
  callout(_kind, { urgent = false } = {}) {
    if (!this.context || !this.master) return false;
    this.noise(0.032, 0.045, 2900);
    this.tone(urgent ? 1320 : 1040, 0.05, 'sine', 0.04, urgent ? 1560 : 1180);
    return true;
  }

  damage(amount = 10) {
    if (amount >= 25) this.duckMix(0.55, 0.26);
    if (this.tp(amount >= 25 ? 'pain_large' : 'pain_small', { volume: .34, jitter: .05 })) { this.tone(92, 0.18, 'sawtooth', 0.08, 42); return; }
    if (Math.random() < .55) this.sfx('hurt', { volume: .28, jitter: .06 });
    this.tone(92, 0.24, 'sawtooth', 0.14, 42);
    this.noise(0.18, 0.045, 420);
  }

  // Three-stage reload (mag out, mag in, bolt) spread over the real reload time.
  reload(weaponId = 'rifle', duration = 1.4, modelId = null) {
    const t = Math.max(.5, duration);
    // v1.1.2: real per-gun recordings from the template, time-fitted to the reload.
    const v = templateWeaponVoice(weaponId, modelId);
    if (v.reload && v.last) {
      const shells = Math.max(2, Math.min(5, Math.round((t - .5) / .42)));
      if (this.tp(v.reload, { volume: .5, jitter: .03 })) {
        for (let i = 1; i < shells; i++) this.tp(v.reload, { volume: .5, jitter: .03, delay: i * (t - .55) / shells });
        this.tp(v.last, { volume: .5, jitter: 0, delay: t - .55 });
        return;
      }
    } else if (v.reload && this.tpDuration(v.reload)) {
      this.tp(v.reload, { volume: .55, jitter: 0, rate: fitRate(this.tpDuration(v.reload), t) });
      return;
    }
    if (weaponId === 'shotgun') {
      if (this.sfx('ak47_reload_2', { volume: .4, rate: 1.15 })) {
        this.sfx('ak47_reload_2', { volume: .38, rate: 1.2, delay: t * .42 });
        this.sfx('awp_bolt_1', { volume: .5, rate: 1.1, delay: t * .82 });
        return;
      }
    } else if (this.sfx('ak47_reload_1', { volume: .45, rate: weaponId === 'pistol' ? 1.25 : 1 })) {
      this.sfx('ak47_reload_2', { volume: .5, rate: weaponId === 'pistol' ? 1.25 : 1, delay: t * .45 });
      this.sfx('ak47_reload_3', { volume: .45, rate: weaponId === 'pistol' ? 1.3 : 1, delay: t * .8 });
      return;
    }
    if (this.playRecoveredSample(`reload:${weaponId}`, 0.7)) return;
    this.tone(420, 0.035, 'square', 0.035, 260);
    window.setTimeout(() => this.tone(620, 0.055, 'square', 0.04, 380), 160);
  }

  /**
   * AAA-P1-2 (C): Phase-locked reload audio triggered directly from ReloadHands
   * transitions ('mag-out', 'mag-in', 'bolt') so cancelling reload never leaves
   * orphaned scheduled sounds playing.
   */
  reloadStage(stage, weaponId = 'rifle', modelId = null, _duration = 1.4) {
    const v = templateWeaponVoice(weaponId, modelId);
    const rate = weaponId === 'pistol' ? 1.25 : (weaponId === 'shotgun' ? 1.15 : 1);
    if (stage === 'mag-out') {
      if (this.sfx('ak47_reload_1', { volume: weaponId === 'shotgun' ? 0.32 : 0.45, rate: weaponId === 'shotgun' ? 1.25 : rate })) return true;
      if (this.context) this.synth?.playReloadClick?.('mag-out');
      this.tone(360, 0.04, 'triangle', 0.055, 210);
      this.noise(0.04, 0.035, 1400);
      return true;
    }
    if (stage === 'mag-in') {
      if (weaponId === 'shotgun' && v.reload && this.tp(v.reload, { volume: 0.48, jitter: 0.04 })) return true;
      if (this.sfx('ak47_reload_2', { volume: weaponId === 'shotgun' ? 0.4 : 0.5, rate: weaponId === 'shotgun' ? 1.18 : rate, jitter: 0.03 })) return true;
      if (this.context) this.synth?.playReloadClick?.('mag-in');
      this.tone(weaponId === 'shotgun' ? 540 : 480, 0.05, 'triangle', 0.06, weaponId === 'shotgun' ? 740 : 320);
      this.noise(0.045, 0.04, 1850);
      return true;
    }
    if (stage === 'bolt') {
      if (weaponId === 'shotgun') {
        if (v.last && this.tp(v.last, { volume: 0.5, jitter: 0.02 })) return true;
        if (this.sfx('awp_bolt_1', { volume: 0.48, rate: 1.15 })) return true;
      } else if (weaponId === 'sniper') {
        if (this.sfx('awp_bolt_1', { volume: 0.52, rate: 1.05 })) return true;
        if (v.ready && this.tp(v.ready, { volume: 0.46 })) return true;
      } else {
        if (v.ready && this.tp(v.ready, { volume: 0.44 })) return true;
        if (this.sfx('ak47_reload_3', { volume: 0.45, rate })) return true;
      }
      if (this.context) this.synth?.playReloadClick?.('bolt');
      this.tone(720, 0.05, 'square', 0.042, 460);
      this.noise(0.04, 0.038, 2400);
      return true;
    }
    return false;
  }

  waveStart(wave) {
    if (this.hz('siren', { volume: wave >= 3 && wave % 3 === 0 ? .3 : .2, jitter: 0 })) return;
    const base = wave > 1 ? 350 : 260;
    this.tone(base, 0.14, 'triangle', 0.09, base * 1.5);
    window.setTimeout(() => this.tone(base * 1.5, 0.19, 'triangle', 0.075, base * 2), 110);
  }

  // Distance attenuation shared by world-positioned synthesized sounds.
  static falloff(position, listener, range) {
    if (!position || !listener) return 1;
    const d = Math.hypot(position.x - listener.x, (position.y ?? 0) - (listener.y ?? 0), position.z - listener.z);
    return Math.max(0, 1 - d / range);
  }

  explosion(position, listener, { colliders = null } = {}) {
    // A blast behind a wall keeps most of its weight but loses its crack (v1.8.13).
    const k = (0.35 + 0.65 * SoundEffects.falloff(position, listener, 60)) * (occludedBy(position, listener, colliders || [], {ear: .15, listenerLift: 0, lowest: 0}) ? .62 : 1);
    if (k > 0.38) this.duckMix(Math.max(0.32, 0.72 - k * 0.4), 0.32);
    if (Math.random() < .4 && this.tp('explosion', { volume: .7 * k, jitter: .05 })) { this.tone(64, 0.6, 'sine', 0.2 * k, 26); return; }
    if (this.sfx('c4_explode', { volume: .75 * k, jitter: .05 })) { this.tone(64, 0.6, 'sine', 0.2 * k, 26); return; }
    this.tone(64, 0.9, 'sine', 0.42 * k, 26);
    this.tone(120, 0.35, 'sawtooth', 0.12 * k, 40);
    this.noise(0.22, 0.55 * k, 2600);
    if (typeof window !== 'undefined') window.setTimeout(() => this.noise(0.22, 0.22 * k, 520), 70);
  }

  /**
   * v1.8.15: an enemy pulls the pin. Positional on purpose: the sound is the warning that tells you
   * which side to run to, so it must come from the bot, not from the middle of the screen.
   */
  botGrenade(position, listener, camera, { colliders = null } = {}) {
    const place = { position, listener, camera, colliders, range: 34, muffle: .45 };
    if (this.tp('grenade_pull', { ...place, volume: .55, jitter: .04 })) return true;
    this.tone(240, .07, 'square', .04, 150);
    return false;
  }

  grenadeThrow() {
    this.tp('grenade_pull', { volume: .4, jitter: .03 });
    this.noise(0.12, 0.05, 900);
    this.tone(260, 0.05, 'square', 0.02, 180);
  }

  grenadeBounce(position, listener) {
    const k = SoundEffects.falloff(position, listener, 30);
    if (k <= 0) return;
    this.tone(1300 + Math.random() * 400, 0.05, 'triangle', 0.05 * k, 900);
  }

  shellTink(position, listener, weaponId = null) {
    const k = SoundEffects.falloff(position, listener, 8);
    if (k <= 0) return;
    if (this.tp(weaponId === 'shotgun' ? 'shell_sg' : `shell_${1 + Math.floor(Math.random() * 3)}`, { volume: .2 * k, jitter: .08 })) return;
    if (this.sfx(pick('brass', 3), { volume: .14 * k, jitter: .08 })) return;
    this.tone(3200 + Math.random() * 1400, 0.035, 'sine', 0.018 * k, 2600);
  }

  flashbang(position = null, listener = null, { colliders = null } = {}) {
    const k = (position && listener)
      ? (0.25 + 0.75 * SoundEffects.falloff(position, listener, 32)) * (occludedBy(position, listener, colliders || [], {ear: .15, listenerLift: 0, lowest: 0}) ? .55 : 1)
      : 0.85;
    this.duckMix(Math.max(0.28, 0.56 - k * 0.24), 0.35);
    if (this.sfx(hz('gr_flashbang_2'), { volume: Math.max(0.14, 0.52 * k), jitter: 0.02, priority: true })) return true;
    this.tone(2850, 0.45, 'sine', 0.065 * k, 2400);
    this.noise(0.14, 0.18 * k, 2600);
    return false;
  }

  footstep(sprinting = false, surface = 'concrete') {
    // Pillar 3: subtle tactical gear / sling rustle on movement
    this.noise(0.042, sprinting ? 0.028 : 0.014, sprinting ? 2150 : 1600);
    if (this.context && (surface === 'water' || surface === 'metal')) {
      this.synth?.playStep?.(surface === 'water');
    }
    if (surface === 'sand' || surface === 'dirt') {
      if (this.tp(`step_gravel_${1 + Math.floor(Math.random() * 4)}`, { volume: sprinting ? .36 : .25, rate: surface === 'sand' ? .88 : .96, jitter: .07 })) return;
      this.noise(0.075, sprinting ? 0.065 : 0.042, surface === 'sand' ? 920 : 1150);
      this.tone(54, 0.055, 'sine', sprinting ? 0.04 : 0.025, 38);
      return;
    }
    const n = STEP_VARIANTS[surface];
    if (n && this.tp(`step_${surface}_${1 + Math.floor(Math.random() * n)}`, { volume: (sprinting ? .4 : .28) * (surface === 'water' ? .8 : 1), jitter: .06 })) return;
    if ((surface === 'grass' || surface === 'water' || surface === 'wood') && this.sfx(hz(`step_${surface}_${Math.floor(Math.random() * 5)}`), { volume: (sprinting ? .36 : .25) * (surface === 'water' ? .85 : 1), jitter: .06 })) return;
    const base = surface === 'metal' ? 'step_metal' : 'step';
    if (this.sfx(hz(`${base}_${Math.floor(Math.random() * 5)}`), { volume: sprinting ? .34 : .24, jitter: .06 })) return;
    if (this.sfx(pick('step_concrete', 4), { volume: sprinting ? .3 : .2, jitter: .06 })) return;
    this.noise(sprinting ? 0.07 : 0.055, sprinting ? 0.06 : 0.04, sprinting ? 520 : 380);
    this.tone(sprinting ? 78 : 66, 0.06, 'sine', sprinting ? 0.05 : 0.035, 46);
  }

  land(speed = 8, surface = 'concrete') {
    const k = Math.min(1, speed / 14);
    this.tone(520, 0.04, 'triangle', 0.024 * k, 320); // gear buckle settle
    if (surface === 'sand' || surface === 'dirt') {
      this.noise(0.12, 0.08 * k, 940);
      this.tone(52, 0.11, 'sine', 0.085 * k, 34);
      return;
    }
    const ls = { metal: 'land_metal', wood: 'land_wood', water: 'land_water' }[surface];
    if (ls && this.tp(ls, { volume: .2 + .3 * k, jitter: .04 })) return;
    const hls = { metal: 'land_metal', wood: 'land_wood', water: 'land_water', grass: 'land_grass' }[surface];
    if (hls && this.sfx(hz(hls), { volume: .18 + .3 * k, jitter: .04 })) return;
    if (this.sfx(hz('land'), { volume: .18 + .3 * k, jitter: .04 })) return;
    this.noise(0.1, 0.08 * k, 300);
    this.tone(58, 0.12, 'sine', 0.09 * k, 38);
  }

  emptyGrenade() { this.tone(240, 0.06, 'square', 0.03, 200); }

  death() {
    if (this.tp('player_dead', { volume: .45, jitter: 0 })) return;
    this.tone(190, 0.42, 'sawtooth', 0.12, 48);
  }
}

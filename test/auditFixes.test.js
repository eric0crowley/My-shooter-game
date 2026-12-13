import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { applyLayout, setTouchScale, LIMITS } from '../src/ui/HudLayout.js';
import { SoundEffects } from '../src/audio/SoundEffects.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

// ------------------------------------------------------------------ HUD: the touch scale survives the editor
function fakeEl() {
  return { style: {}, classList: { toggle() {}, add() {}, remove() {} } };
}
function fakeDoc(ids) {
  const els = new Map(ids.map((id) => [id, fakeEl()]));
  return { getElementById: (id) => els.get(id) || null, els };
}

test('the HUD editor applies layouts with the same button size the player chose', () => {
  // The editor calls applyLayout() without arguments of its own (drag, refresh, close). Before this
  // fix that fell back to 1 and the settings slider was undone as soon as the editor opened.
  setTouchScale(1.25);
  const doc = fakeDoc(['touch-fire', 'top-bar']);
  applyLayout({}, doc);
  assert.equal(doc.els.get('touch-fire').style.scale, '1.25');
  assert.equal(doc.els.get('top-bar').style.scale, '', 'non-touch panels are unaffected');

  // an explicit option still wins, so tests and callers can be precise
  applyLayout({}, doc, { touchScale: 1 });
  assert.equal(doc.els.get('touch-fire').style.scale, '');

  // and the value is clamped like any other scale
  assert.equal(setTouchScale(99), LIMITS.scaleMax);
  setTouchScale(1);
});

test('main.js keeps the editor and the slider in sync, and clears the FPS history per match', () => {
  const main = read('src/main.js');
  const lobby = read('src/match/LobbyMenuBinder.js');
  const lifecycle = read('src/match/Lifecycle.js');
  assert.match(main, /import \{[^}]*setTouchScale[^}]*\} from '\.\/ui\/HudLayout\.js';/);
  const wrapper = lobby.slice(lobby.indexOf('const applyHudLayout = () =>'), lobby.indexOf('applyHudLayout();'));
  assert.ok(wrapper.includes('setTouchScale(preferences.touchScale)'), 'the wrapper must publish the preference');
  assert.ok(wrapper.includes('applyLayout(hudLayouts.current, document'), 'and still apply the saved layout');
  assert.match(main, /createMatchLifecycle/);
  const reset = lifecycle.slice(lifecycle.indexOf('function resetGame('), lifecycle.indexOf('function startGame('));
  assert.match(reset, /perfReport\.reset\(\)/, 'a new match must not average the previous match');
});

// ------------------------------------------------------------------ HUD: no DOM writes for an unchanged frame
function countingDoc() {
  const writes = { count: 0 };
  const make = () => {
    const el = {
      children: [{}, {}],
      textContent: '',
      innerHTML: '',
      style: {},
      classList: { toggle() { writes.count++; }, add() {}, remove() {} },
    };
    Object.defineProperty(el, 'textContent', { get: () => el._text, set: (v) => { writes.count++; el._text = v; } });
    Object.defineProperty(el, 'innerHTML', { get: () => el._html, set: (v) => { writes.count++; el._html = v; } });
    // style.width is the one style property the HUD keeps changing
    el.style = new Proxy({}, { set: (t, k, v) => { writes.count++; t[k] = v; return true; } });
    return el;
  };
  const ids = ['health-fill', 'health-value', 'bottom-left', 'ammo', 'weapon-name', 'score', 'mode-label', 'wave-panel',
    'wave-value', 'wave-hint', 'gg-panel', 'gg-level', 'gg-hint', 'snd-panel', 'snd-round', 'snd-us', 'snd-them',
    'snd-hint', 'snd-alive', 'snd-bomb-chip', 'dom-flags', 'hitmarker', 'crosshair', 'damage-vignette',
    'grenade-count', 'stamina-fill', 'stamina-bar', 'damage-direction'];
  const els = new Map(ids.map((id) => [id, make()]));
  return { writes, doc: { getElementById: (id) => els.get(id) || null, els } };
}

test('a steady frame does not rewrite the HUD', async () => {
  const { writes, doc } = countingDoc();
  globalThis.document = doc;
  const { HUD } = await import('../src/ui/HUD.js');
  const hud = new HUD();
  const player = { health: 100, maxHealth: 100 };
  const weapon = { ammo: 30, maxAmmo: 30, name: 'تفنگ تهاجمی', reloading: false, shotPenalty: 0, movementPenalty: 0, aimBlend: 0 };
  const stats = { mode: 'tdm', kills: 3, online: false, team: { mode: 'tdm', us: 5, them: 4, timer: 61, phase: 'live', flags: [] } };

  hud.update(player, weapon, stats);
  hud.updateTactical({ grenades: 2, stamina: 1 });
  hud.setAimFeedback(weapon);
  const afterFirstFrame = writes.count;
  assert.ok(afterFirstFrame > 0, 'the first frame must draw something');

  for (let i = 0; i < 10; i++) {
    hud.update(player, weapon, stats);
    hud.updateTactical({ grenades: 2, stamina: 1 });
    hud.setAimFeedback(weapon);
  }
  assert.equal(writes.count, afterFirstFrame, 'ten identical frames must not touch the DOM at all');

  // and it still updates when something really changes
  weapon.ammo = 29;
  hud.update(player, weapon, stats);
  assert.ok(writes.count > afterFirstFrame, 'an ammo change must be drawn');
  assert.match(doc.els.get('ammo').innerHTML, /۲۹/);
  delete globalThis.document;
});

// ------------------------------------------------------------------ audio: the node chain is released
function fakeAudioGraph() {
  const created = { sources: [], gains: [], filters: [], panners: [] };
  const node = (bucket) => {
    const n = { disconnected: 0, connect() {}, disconnect() { n.disconnected++; } };
    created[bucket].push(n);
    return n;
  };
  const context = {
    currentTime: 0,
    createBufferSource: () => { const n = node('sources'); n.start = () => {}; n.stop = () => {}; n.playbackRate = { value: 1 }; n.buffer = null; return n; },
    createGain: () => { const n = node('gains'); n.gain = { value: 1, setValueAtTime() {}, exponentialRampToValueAtTime() {} }; return n; },
    createBiquadFilter: () => { const n = node('filters'); n.frequency = { value: 1, setValueAtTime() {} }; n.Q = { value: 1 }; return n; },
    createStereoPanner: () => { const n = node('panners'); n.pan = { value: 0 }; return n; },
    createOscillator: () => {
      const n = node('sources');
      n.type = 'sine';
      n.frequency = { value: 440, setValueAtTime() {}, exponentialRampToValueAtTime() {} };
      n.start = () => {}; n.stop = () => {};
      return n;
    },
  };
  const master = node('gains');
  return { context, master, created };
}

test('each sound frees its nodes when it ends, so a firefight does not pile up the audio graph', () => {
  const fx = new SoundEffects();
  const { context, master, created } = fakeAudioGraph();
  fx.context = context;
  fx.master = master;
  fx.samples.set('sfx:test', { duration: 1 });

  assert.equal(fx.sfx('test', { volume: .5 }), true);
  assert.equal(created.sources.length, 1);
  const source = created.sources[0];
  assert.equal(typeof source.onended, 'function', 'the source must clean up after itself');
  assert.equal(source.disconnected, 0);
  source.onended();
  assert.equal(source.disconnected, 1, 'the source is disconnected');
  assert.ok(created.gains.some((g) => g.disconnected === 1), 'and so is its gain node');

  // a positional sound also owns a filter/panner chain
  const before = created.sources.length;
  fx.sfx('test', { position: { x: 3, y: 1, z: 0 }, listener: { x: 0, y: 1, z: 0 }, camera: { rotation: { y: 0 } }, colliders: [] });
  assert.equal(created.sources.length, before + 1);
  const positional = created.sources[before];
  positional.onended();
  assert.ok(created.panners.length === 0 || created.panners.every((p) => p.disconnected === 1), 'panner released');
  assert.ok(created.filters.every((f) => f.disconnected === 1), 'occlusion filter released');

  // oscillators (UI tones) and noise bursts follow the same rule
  fx.tone(440, .1);
  assert.equal(typeof created.sources[0].onended, 'function');
  fx.noiseBuffer = {};
  fx.noise(.1, .1);
  const noiseSource = created.sources[created.sources.length - 1];
  assert.equal(typeof noiseSource.onended, 'function');
  noiseSource.onended();
  assert.equal(noiseSource.disconnected, 1);
});

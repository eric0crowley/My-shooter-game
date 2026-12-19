import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import {
  MuzzleLightPool,
  DamageFlinchController,
  createReloadAudioSync,
  createHapticsController,
} from '../src/player/GunplayJuice.js';
import { resolveReloadPhase } from '../src/player/ReloadHands.js';
import { SoundEffects } from '../src/audio/SoundEffects.js';

test('AAA-P1-2 MuzzleLightPool: pre-allocates fixed capacity with viewLayer, reuses slots, decays, and clears', () => {
  const added = [];
  const fakeScene = { add(obj) { added.push(obj); } };
  const pool = new MuzzleLightPool(fakeScene, { capacity: 3, viewLayer: 1 });

  assert.equal(added.length, 3, 'exactly 3 lights pre-allocated at boot');
  for (const light of added) {
    assert.equal(light.intensity, 0);
    assert.equal(light.layers.test((() => { const l = new THREE.Layers(); l.set(1); return l; })()), true);
  }

  // No-flash & invalid positions are ignored cleanly.
  assert.equal(pool.flash({ x: 1, y: 1, z: 1 }, { noFlash: true }), false);
  assert.equal(pool.flash(null), false);
  assert.equal(pool.activeCount, 0);

  // Suppressed shots emit dimmer, shorter-range flash.
  assert.equal(pool.flash({ x: 2, y: 1.5, z: -4 }, { intensity: 6, distance: 10, quiet: true, duration: 0.06 }), true);
  assert.equal(pool.activeCount, 1);
  assert.ok(added[0].intensity < 3, 'suppressed flash intensity reduced');
  assert.ok(added[0].distance < 7, 'suppressed flash distance reduced');

  // Burst beyond pool capacity steals the oldest/lowest-remaining slot without adding scene nodes.
  pool.update(0.02);
  pool.flash({ x: 4, y: 1.5, z: -4 }, { duration: 0.08 });
  pool.flash({ x: 6, y: 1.5, z: -4 }, { duration: 0.08 });
  pool.flash({ x: 8, y: 1.5, z: -4 }, { duration: 0.08 });
  assert.equal(added.length, 3, 'burst never adds extra lights to scene');
  assert.equal(pool.activeCount, 3);
  assert.equal(added[0].position.x, 8, 'slot with smallest remaining life was stolen');

  pool.update(0.1);
  assert.equal(pool.activeCount, 0);
  assert.equal(added[0].intensity, 0);

  pool.flash({ x: 1, y: 2, z: 3 });
  pool.clear();
  assert.equal(pool.activeCount, 0);
  assert.equal(added[0].intensity, 0);
});

test('AAA-P1-2 DamageFlinchController: directional bearing, scoped boost, damping, and reduceMotion safety', () => {
  const flinch = new DamageFlinchController();

  // Hit from right (+PI/2) rolls left (negative roll) and settles back cleanly.
  flinch.trigger(25, Math.PI / 2, { reduceMotion: false, scoped: false });
  flinch.update(0.016, { reduceMotion: false });
  flinch.update(0.016, { reduceMotion: false });
  const rightRoll = flinch.out.roll;
  assert.ok(rightRoll < -0.005, `right hit rolls negative (got ${rightRoll})`);

  for (let i = 0; i < 60; i++) flinch.update(0.016, { reduceMotion: false });
  assert.ok(Math.abs(flinch.out.roll) < 0.002, 'spring damps back near zero');

  // Hit from left (-PI/2) rolls right (positive roll).
  flinch.reset();
  flinch.trigger(25, -Math.PI / 2, { reduceMotion: false, scoped: false });
  flinch.update(0.016, { reduceMotion: false });
  flinch.update(0.016, { reduceMotion: false });
  assert.ok(flinch.out.roll > 0.005, 'left hit rolls opposite direction');

  // Scoped hits amplify kick within safe bounds.
  flinch.reset();
  const unscoped = flinch.trigger(20, 0, { scoped: false });
  flinch.reset();
  const scoped = flinch.trigger(20, 0, { scoped: true });
  assert.ok(scoped > unscoped);

  // reduceMotion disables new impulses and clears current deflection.
  flinch.update(0.016, { reduceMotion: false });
  assert.equal(flinch.trigger(40, Math.PI / 2, { reduceMotion: true }), 0);
  flinch.update(0.016, { reduceMotion: true });
  assert.deepEqual(flinch.out, { pitch: 0, yaw: 0, roll: 0 });
});

test('AAA-P1-2 reloadAudioSync + SoundEffects.reloadStage: phase-locked stages & clean cancel', () => {
  const calls = [];
  const sync = createReloadAudioSync({
    resolveReloadPhase,
    soundEffects: {
      reloadStage(stage, weaponId, modelId, duration) {
        calls.push({ stage, weaponId, modelId, duration });
      },
    },
  });

  // Rifle progression: mag-out -> mag-in -> bolt, once per phase.
  const total = 1.4;
  sync.update({ reloading: true, reloadRemaining: total * 0.85, reloadTotal: total, weaponId: 'rifle', modelId: 'm4a1' });
  sync.update({ reloading: true, reloadRemaining: total * 0.72, reloadTotal: total, weaponId: 'rifle', modelId: 'm4a1' });
  sync.update({ reloading: true, reloadRemaining: total * 0.45, reloadTotal: total, weaponId: 'rifle', modelId: 'm4a1' });
  sync.update({ reloading: true, reloadRemaining: total * 0.20, reloadTotal: total, weaponId: 'rifle', modelId: 'm4a1' });
  sync.update({ reloading: true, reloadRemaining: total * 0.16, reloadTotal: total, weaponId: 'rifle', modelId: 'm4a1' });
  assert.deepEqual(calls.map(c => c.stage), ['mag-out', 'mag-in', 'bolt']);
  assert.equal(calls[0].modelId, 'm4a1');

  // Cancelling mid-reload prevents bolt from ever firing.
  calls.length = 0;
  sync.update({ reloading: false, reloadRemaining: 0, reloadTotal: total, weaponId: 'rifle' });
  sync.update({ reloading: true, reloadRemaining: total * 0.85, reloadTotal: total, weaponId: 'rifle' });
  sync.update({ reloading: true, reloadRemaining: total * 0.40, reloadTotal: total, weaponId: 'rifle' });
  sync.update({ reloading: false, reloadRemaining: 0, reloadTotal: total, weaponId: 'rifle' });
  assert.deepEqual(calls.map(c => c.stage), ['mag-out', 'mag-in']);

  // Shotgun emits multiple mag-in shell clicks + final bolt rack.
  calls.length = 0;
  sync.reset();
  const sgTotal = 2.0;
  for (let p = 0.05; p <= 0.92; p += 0.1) {
    sync.update({ reloading: true, reloadRemaining: sgTotal * (1 - p), reloadTotal: sgTotal, weaponId: 'shotgun' });
  }
  assert.ok(calls.filter(c => c.stage === 'mag-in').length >= 3, 'shotgun plays multi-shell mag-in ticks');
  assert.equal(calls.at(-1).stage, 'bolt', 'shotgun ends with bolt pump rack');

  // SoundEffects.reloadStage exercises all 3 stages cleanly without WebAudio context errors.
  const sfx = new SoundEffects();
  sfx.sfx = () => false;
  sfx.tp = () => false;
  const tones = [];
  sfx.tone = (...args) => tones.push(args);
  sfx.noise = () => {};
  assert.equal(sfx.reloadStage('mag-out', 'rifle'), true);
  assert.equal(sfx.reloadStage('mag-in', 'shotgun'), true);
  assert.equal(sfx.reloadStage('bolt', 'sniper'), true);
  assert.equal(sfx.reloadStage('idle', 'rifle'), false);
  assert.equal(tones.length, 3);
});

test('AAA-P1-2 createHapticsController: touch-gated, cooldown-throttled, distinct event patterns', () => {
  let touch = false;
  let enabled = true;
  let clock = 0;
  const patterns = [];
  const haptics = createHapticsController({
    isTouch: () => touch,
    isEnabled: () => enabled,
    vibrate: p => patterns.push(p),
    now: () => clock,
  });

  // Desktop is silent.
  assert.equal(haptics.shot('rifle'), false);
  assert.equal(patterns.length, 0);

  touch = true;
  assert.equal(haptics.shot('rifle'), true);
  assert.equal(haptics.shot('rifle'), false, 'cooldown prevents vibrator stutter');
  clock += 60;
  assert.equal(haptics.shot('sniper', { suppressed: true }), true);
  assert.ok(patterns[1] > patterns[0], 'suppressed sniper still feels slightly punchier than suppressed small arms or stays bounded');

  assert.equal(haptics.hit({ headshot: true }), true);
  assert.deepEqual(patterns[2], [12, 16, 16]);

  assert.equal(haptics.reloadStage('mag-in'), true);
  clock += 70;
  assert.equal(haptics.reloadStage('bolt'), true);
  assert.equal(haptics.reloadStage('mag-out'), false);

  assert.equal(haptics.damage(30), true);
  assert.deepEqual(patterns[5], [28, 24, 34]);

  assert.equal(haptics.explosion(20, 6), false, 'far blasts do not vibrate');
  assert.equal(haptics.explosion(2, 6), true, 'near blasts vibrate');

  enabled = false;
  clock += 500;
  assert.equal(haptics.damage(50), false);
});

test('AAA-P1-2 wiring: FrameLoop, Lifecycle, and main.js stay coherent and render-only', () => {
  const mainSrc = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const combatSrc = readFileSync(new URL('../src/match/CombatFeedbackBinder.js', import.meta.url), 'utf8');
  const frameSrc = readFileSync(new URL('../src/match/FrameLoop.js', import.meta.url), 'utf8');
  const lifecycleSrc = readFileSync(new URL('../src/match/Lifecycle.js', import.meta.url), 'utf8');

  assert.match(mainSrc, /muzzleLights\.flash\(/);
  assert.match(mainSrc, /enemyMgr\.onBotShot[\s\S]*muzzleLights\.flash\(/);
  assert.match(combatSrc, /damageFlinch\.trigger\(/);
  assert.match(mainSrc, /createReloadAudioSync\(/);
  assert.match(frameSrc, /muzzleLights\?\.update\(dt\)/);
  assert.match(frameSrc, /damageFlinch\?\.update\(dt/);
  assert.match(frameSrc, /reloadAudioSync\?\.update\(/);
  assert.match(frameSrc, /flinch\.pitch/);
  assert.match(lifecycleSrc, /muzzleLights\?\.clear\?\.\(\)/);
  assert.match(lifecycleSrc, /damageFlinch\?\.reset\?\.\(\)/);
  assert.match(lifecycleSrc, /reloadAudioSync\?\.reset\?\.\(\)/);
});

test('shotgun insertion events track actual load and survive pause and re-equip',()=>{
  for(const hz of [30,60,90,120]) for(const shells of [1,2,5,6]) {
    const reloadBeat={shells};
    const events=[];
    const sync=createReloadAudioSync({resolveReloadPhase,onStage:s=>events.push(s)});
    for(let i=0;i<=hz*2;i++) {
      const args={weaponId:'shotgun',reloadBeat,reloading:true,reloadTotal:2,reloadRemaining:2-i/hz};
      sync.update(args);
      sync.update({...args,paused:true});
      if(i===hz) sync.update({weaponId:'rifle',reloading:false});
      sync.update(args);
    }
    assert.deepEqual(events,['mag-out',...Array(shells).fill('mag-in'),'bolt']);
  }
});

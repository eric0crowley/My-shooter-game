import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { TutorialController, TUTORIAL_STEPS, isTutorialDone, loadTutorialStep, saveTutorialStep } from '../src/ui/TutorialMission.js';
import { detectInputKind, formatWeaponHint } from '../src/ui/InputGlyphs.js';
import { installGrading, applyVignette } from '../src/render/Grading.js';
import { TIER_PRESETS } from '../src/render/Graphics.js';

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

describe('AAA-P2-4 Tutorial, Input Glyphs, High-Tier Post-FX & Release Minify', () => {
  it('TutorialController advances through all 5 steps and fires onComplete once', () => {
    const storage = makeMemoryStorage();
    let completedCount = 0;
    const tut = new TutorialController({
      storage,
      getLang: () => 'en',
      onComplete: () => { completedCount++; },
    });
    assert.equal(tut.start({ mode: 'snd' }), false);
    assert.equal(tut.start({ mode: 'training' }), true);
    for (const s of TUTORIAL_STEPS) tut.completeStep(s.id);
    assert.equal(completedCount, 1);
    assert.equal(isTutorialDone(storage), true);
    assert.equal(tut.start({ mode: 'training' }), false);
  });

  it('detectInputKind and formatWeaponHint reflect kbm, gamepad, and touch', () => {
    assert.equal(detectInputKind({ isTouchDevice: false, lastSource: 'kbm' }), 'kbm');
    assert.equal(detectInputKind({ isTouchDevice: true, lastSource: 'touch' }), 'touch');
    assert.equal(detectInputKind({ hasActiveGamepad: true, lastSource: 'gamepad' }), 'gamepad');
    assert.ok(formatWeaponHint('kbm', 'en').includes('Inspect'));
    assert.ok(formatWeaponHint('gamepad', 'en').includes('[RS] Melee'));
    assert.ok(formatWeaponHint('touch', 'fa').includes('HUD'));
  });

  it('high-tier Post-FX grading and vignette apply cleanly without extra render pass', () => {
    assert.equal(TIER_PRESETS.high.hdri, true);
    assert.equal(TIER_PRESETS.high.shadows, 'dynamic');
    const chunks = { tonemapping_pars_fragment: '/* base pars */', tonemapping_fragment: '/* base frag */' };
    const { grade } = installGrading('desert', { chunks });
    assert.ok(chunks.tonemapping_pars_fragment.includes('rofGrade'));
    assert.ok(chunks.tonemapping_fragment.includes('rofGrade'));
    const el = { style: {} };
    applyVignette(el, grade.vignette);
    assert.ok(el.style.background.includes('radial-gradient'));
  });

  it('pruned legacy city-zombie assets and enabled Android release minification', () => {
    assert.equal(fs.existsSync('public/third-party/city-zombie'), false);
    const gradle = fs.readFileSync('android/app/build.gradle', 'utf8');
    assert.match(gradle, /release\s*\{[\s\S]*minifyEnabled\s+true/);
  });
});

it('touch guidance follows unfinished steps and disappears on skip',()=>{
  const controls={dataset:{}};
  const doc={getElementById:id=>id==='touch-controls'?controls:id==='tutorial-card'?{querySelector:()=>null}:null};
  const t=new TutorialController({document:doc,storage:makeMemoryStorage()});
  t.start(); assert.equal(controls.dataset.lesson,'move');
  t.completeStep('fire'); assert.equal(controls.dataset.lesson,'move');
  t.completeStep('move'); assert.equal(controls.dataset.lesson,'reload');
  t.completeStep('reload'); assert.equal(controls.dataset.lesson,'tactical');
  t.dismiss(); assert.equal(controls.dataset.lesson,undefined);
});

it('a lesson interrupted by defeat resumes at the step the player reached', () => {
  const storage = makeMemoryStorage();
  const doc = { getElementById: id => (id === 'touch-controls' ? { dataset: {} } : id === 'tutorial-card' ? { querySelector: () => null } : null) };
  const t = new TutorialController({ document: doc, storage });
  assert.equal(t.start(), true);
  t.completeStep('move'); t.completeStep('fire');
  assert.equal(loadTutorialStep(storage), 2);
  const again = new TutorialController({ document: doc, storage });
  again.start();
  assert.equal(again.stepIndex, 2, 'resumes at reload instead of replaying move/fire');
  again.dismiss();
  assert.equal(loadTutorialStep(storage), 0, 'skipping clears the saved step');
  assert.equal(isTutorialDone(storage), true);
});

it('restarting the guide from the pause menu starts a clean lesson', () => {
  const storage = makeMemoryStorage();
  const doc = { getElementById: id => (id === 'touch-controls' ? { dataset: {} } : id === 'tutorial-card' ? { querySelector: () => null } : null) };
  saveTutorialStep(storage, 3);
  const t = new TutorialController({ document: doc, storage });
  t.start({ mode: 'training', force: true });
  assert.equal(t.stepIndex, 0);
  assert.equal(t.completed.size, 0);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeSettings } from '../src/core/Settings.js';
import { clampHudScale, applyAccessibility, bindAccessibilityControls } from '../src/core/Accessibility.js';

function makeFakeDoc() {
  const vars = new Map();
  const makeEl = () => ({
    value: '',
    textContent: '',
    checked: false,
    listeners: new Map(),
    addEventListener(ev, fn) { this.listeners.set(ev, fn); },
    trigger(ev) { this.listeners.get(ev)?.(); },
  });
  const elements = new Map([
    ['hud-scale', makeEl()],
    ['hud-scale-value', makeEl()],
    ['high-contrast', makeEl()],
    ['reduce-flash', makeEl()],
  ]);
  return {
    vars,
    elements,
    documentElement: { style: { setProperty: (k, v) => vars.set(k, v) } },
    body: { dataset: {} },
    getElementById(id) { return elements.get(id) || null; },
  };
}

test('roadmap 0.5: hudScale and highContrast normalize safely and clamp bounds', () => {
  assert.equal(clampHudScale(0.2), 0.85);
  assert.equal(clampHudScale(2.5), 1.35);
  assert.equal(clampHudScale('bad'), 1);
  assert.equal(clampHudScale(1.13), 1.15);

  assert.equal(normalizeSettings({ hudScale: 1.3, highContrast: true }).hudScale, 1.3);
  assert.equal(normalizeSettings({ hudScale: 1.3, highContrast: true }).highContrast, true);
  assert.equal(normalizeSettings({ hudScale: 99, highContrast: 'yes' }).hudScale, 1.35);
  assert.equal(normalizeSettings({ hudScale: 99, highContrast: 'yes' }).highContrast, false);
});

test('roadmap 0.5: applyAccessibility and bindAccessibilityControls sync CSS vars, dataset, and storage', () => {
  const doc = makeFakeDoc();
  const prefs = { hudScale: 1.2, highContrast: false, reduceMotion: true };
  let saved = 0;

  const sync = bindAccessibilityControls({
    preferences: prefs,
    storage: {},
    saveSettings: () => { saved++; },
    doc,
  });

  assert.equal(doc.vars.get('--hud-scale'), '1.2');
  assert.equal(doc.body.dataset.highContrast, 'false');
  assert.equal(doc.body.dataset.reduceMotion, 'true');
  assert.equal(doc.elements.get('hud-scale').value, '120');
  assert.equal(doc.elements.get('hud-scale-value').textContent, '120٪');

  doc.elements.get('hud-scale').value = '130';
  doc.elements.get('hud-scale').trigger('input');
  doc.elements.get('high-contrast').checked = true;
  doc.elements.get('high-contrast').trigger('change');
  doc.elements.get('reduce-flash').checked = true;
  doc.elements.get('reduce-flash').trigger('change');
  assert.equal(prefs.hudScale, 1.3);
  assert.equal(prefs.highContrast, true);
  assert.equal(prefs.reduceFlash, true);
  assert.equal(saved, 3);
  assert.equal(doc.vars.get('--hud-scale'), '1.3');
  assert.equal(doc.body.dataset.highContrast, 'true');
  assert.equal(doc.body.dataset.reduceFlash, 'true');

  prefs.reduceMotion = false;
  sync();
  assert.equal(doc.body.dataset.reduceMotion, 'false');
  assert.equal(applyAccessibility({}, null).hudScale, 1);
});

test('roadmap 0.5: index.html and style.css expose HUD scale, high-contrast, and reduce-motion rules', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../src/ui/style.css', import.meta.url), 'utf8');
  assert.match(html, /id="hud-scale"/);
  assert.match(html, /id="high-contrast"/);
  assert.match(css, /--hud-scale/);
  assert.match(css, /body\[data-high-contrast="true"\]/);
  assert.match(css, /body\[data-reduce-motion="true"\]/);
});

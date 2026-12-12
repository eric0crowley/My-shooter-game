import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { HUD_ELEMENTS, HUD_PRESETS, presetLayout, encodeLayout, decodeLayout } from '../src/ui/HudLayout.js';

const root = new URL('..', import.meta.url).pathname;

test('AAA-P2-1: touch HUD elements include new P2 action buttons and presets round-trip', () => {
  for (const id of ['touch-altfire', 'touch-melee', 'touch-tactical', 'touch-ping']) {
    assert.ok(HUD_ELEMENTS.some((e) => e.id === id && e.touch), `HUD_ELEMENTS includes ${id}`);
  }
  for (const preset of Object.values(HUD_PRESETS)) {
    const normalized = presetLayout(preset.id);
    assert.ok(normalized && typeof normalized === 'object');
    const code = encodeLayout(normalized);
    assert.deepEqual(decodeLayout(code), normalized);
  }
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  assert.match(html, /id="touch-melee"/);
  assert.match(html, /id="touch-tactical"/);
  assert.match(html, /id="touch-ping"/);
  assert.match(html, /id="pause-hud-btn"/);
});

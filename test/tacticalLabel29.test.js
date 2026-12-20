// v1.7 first-look QA: #touch-tactical overwrote the whole button with "☁1", deleting the
// «دود/فلش» caption from index.html. A newcomer saw a bare glyph and had no name for the button.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const runtime = readFileSync('src/match/Phase2Runtime.js', 'utf8');
const html = readFileSync('index.html', 'utf8');

test('tactical charge count is written into the glyph span, not the button', () => {
  assert.match(runtime, /tacticalBtn\.querySelector\('span'\)/);
  assert.match(runtime, /glyphEl\.textContent = glyph/);
  assert.doesNotMatch(runtime, /tacticalBtn\.textContent = tactical\.charges/, 'the old code wiped the caption');
});

test('the tactical button still ships with its own caption', () => {
  const btn = html.match(/<button id="touch-tactical"[\s\S]*?<\/button>/);
  assert.ok(btn, 'touch-tactical button missing');
  assert.match(btn[0], /<small>دود\/فلش<\/small>/);
});

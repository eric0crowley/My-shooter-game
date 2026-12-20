// v1.7: at 390 px landscape height the death banner's backdrop sat over the score digits.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync('src/ui/styles/hud.css', 'utf8');
const binder = readFileSync('src/match/ModeControllersBinder.js', 'utf8');

test('banners clear the top-centre score panel on short landscape', () => {
  assert.match(css, /@media \(orientation: landscape\) and \(max-height: 460px\)\s*\{\s*body\.touch-device #center-banner \{ top: \d+%; \}/);
  const rule = css.match(/body\.touch-device #center-banner \{ top: (\d+)%; \}/);
  const top = Number(rule[1]);
  assert.ok(top >= 27, `banner top ${top}% must clear the 100 px score strip on a 390 px screen`);
});

test('the announcement layer stays above the score strip and the bomb chip', () => {
  const banner = css.match(/#center-banner \{[^}]*z-index: (\d+);/);
  assert.ok(banner && Number(banner[1]) >= 7, 'a banner hidden behind the score panel says nothing');
});

test('banner text carries a shadow so it stays legible over bright sand', () => {
  assert.match(css, /#center-banner strong \{[^}]*text-shadow:/);
  assert.match(css, /#center-banner small \{[^}]*text-shadow:/);
});

test('both death paths announce the same banner copy', () => {
  assert.match(binder, /کشته شدی/);
  assert.match(binder, /بازگشت تا/);
});

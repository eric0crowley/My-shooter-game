import test from 'node:test';
import assert from 'node:assert/strict';
import { CombatFeedView, ScoreKeeper } from '../src/ui/CombatFeed.js';

test('rapid eliminations display the earned total without carrying it across deaths or rounds', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const element = () => ({ children: [], classList: new Set(),
    append(child) { this.children.push(child); }, replaceChildren(...children) { this.children = children; } });
  const popup = element();
  const view = new CombatFeedView({ querySelector: id => id === '#score-popup' ? popup : null });
  const score = new ScoreKeeper();
  const kill = time => view.kill(score.kill({ time }), 'test');
  const points = () => popup.children[0].children[0].textContent;
  globalThis.document = { createElement: element };
  t.after(() => { view.clear(); delete globalThis.document; });
  kill(0);
  t.mock.timers.tick(800);
  kill(.8);
  assert.equal(points(), '+۲۵۰');
  assert.equal(popup.children[0].children[1].textContent, '۲ حذف پیاپی');
  t.mock.timers.tick(400);
  assert.ok(!popup.children[0].classList.has('fade'));
  score.died();
  kill(1.2);
  assert.equal(points(), '+۱۰۰');
  t.mock.timers.tick(1100);
  assert.ok(popup.children[0].classList.has('fade'));
  kill(2.4);
  assert.equal(points(), '+۱۵۰');
  view.clear();
  kill(2.5);
  assert.equal(points(), '+۲۰۰');
});

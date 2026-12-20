import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { teamGoalLabel } from '../src/ui/HUD.js';

test('C29 team score strip states the win condition in words, not a bare number', () => {
  const fa = (n) => String(n).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
  assert.equal(teamGoalLabel({ mode: 'tdm', limit: 40 }, fa), 'تا ۴۰ حذف');
  assert.equal(teamGoalLabel({ mode: 'dom', limit: 150 }, fa), 'تا ۱۵۰ امتیاز');
  assert.equal(teamGoalLabel({ mode: 'hp', limit: 150 }, fa), 'تا ۱۵۰ امتیاز');
  assert.equal(teamGoalLabel({ mode: 'ffa', limit: 30 }, fa), 'تا ۳۰ حذف');
});

test('C29 team objective line is at least 11px so it can be read on a phone', () => {
  const css = fs.readFileSync(new URL('../src/ui/style.css', import.meta.url), 'utf8');
  const rule = css.match(/#snd-panel \.mid small \{[^}]+\}/)?.[0] ?? '';
  const size = Number(rule.match(/font-size:\s*([\d.]+)px/)?.[1]);
  assert.ok(size >= 11, `objective line font-size is ${size}px`);
  assert.match(rule, /white-space:\s*nowrap/, 'the line never wraps and pushes the strip taller');
});

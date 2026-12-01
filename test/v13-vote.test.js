import test from 'node:test';
import assert from 'node:assert/strict';
import { voteOptions, tallyVotes, modesFor, VOTE_MODES } from '../src/ui/MapVote.js';
import { MAPS, MENU_MAPS } from '../src/maps/index.js';

const seq = (vals) => { let i = 0; return () => vals[i++ % vals.length]; };

test('map vote: three distinct map+mode options, S&D only on maps with bomb sites', () => {
  for (let k = 0; k < 40; k++) {
    for (const mode of ['zombie', 'gungame', 'snd', 'tdm']) {
      const opts = voteOptions(MENU_MAPS, 'bazaar', mode);
      assert.equal(opts.length, 3);
      assert.equal(new Set(opts.map(o => o.map + o.mode)).size, 3);
      for (const o of opts) {
        const map = MAPS.find(m => m.id === o.map); assert.ok(map, o.map);
        assert.ok(modesFor(map).includes(o.mode)); assert.ok(VOTE_MODES[o.mode]);
        if (o.mode === 'snd') assert.ok(map.snd, 'S&D needs bomb sites');
      }
      assert.equal(opts[0].mode, mode, 'the first option keeps the current mode');
      if (mode !== 'snd') assert.notEqual(opts[0].map, 'bazaar', 'on another map');
    }
  }
  assert.ok(MAPS.filter(m => m.snd).length >= 1);
});

test('map vote: bots vote, ties go to the player, the player alone decides with no bots', () => {
  const opts = [{ map: 'a' }, { map: 'b' }, { map: 'c' }];
  assert.deepEqual(tallyVotes(opts, 2, 0), { counts: [0, 0, 1], winner: 2 });
  // bots split 1/1/1 + the player on option 1 → 1 wins
  const r = tallyVotes(opts, 1, 3, seq([.9, 0, .9, .5, .9, .9]));
  assert.equal(r.counts.reduce((a, b) => a + b, 0), 4); assert.equal(r.winner, 1);
  const none = tallyVotes(opts, -1, 7, seq([.1, .1, .5, .9, .1, .1, .5]));
  assert.equal(none.counts.reduce((a, b) => a + b, 0), 7); assert.equal(none.winner, 0);
});

import { zoneAtFor } from '../src/maps/Zones.js';
test('zone names: every map names the player spawn area; mirrored halves swap north/south', () => {
  const sh = zoneAtFor('shahrak');
  assert.equal(sh(-6, 14), 'خانهٔ جنوبی'); assert.equal(sh(6, -14), 'خانهٔ شمالی');
  assert.equal(sh(10, 3), 'خیابان'); assert.equal(sh(0, 1), 'کنار اتوبوس');
  assert.equal(zoneAtFor('harbor')(20, 20), 'انبار جنوبی'); assert.equal(zoneAtFor('harbor')(-20, -20), 'انبار شمالی');
  assert.equal(zoneAtFor('range')(0, 0), 'برج دیده‌بانی');
  assert.equal(zoneAtFor('yard')(0, 0), 'مرکز محوطه');
  assert.equal(zoneAtFor('nope'), null);
});

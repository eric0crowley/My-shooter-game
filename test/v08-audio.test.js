import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { LICENSED_SFX, LICENSED_MUSIC, LICENSED_DIR, LICENSED_SHOT_VOICES, licensedShotVoice, announcerLine } from '../src/audio/SoundEffects.js';
import { normalizeSettings } from '../src/core/Settings.js';
import { WEAPON_MODELS } from '../src/progression/Loadout.js';

const dir = `public/${LICENSED_DIR}`;

test('every licensed sound and music track exists, is OGG and is listed in SHA256SUMS', () => {
  const sums = Object.fromEntries(fs.readFileSync(`${dir}SHA256SUMS`, 'utf8').trim().split('\n').map(l => { const [h, f] = l.split(/\s+/); return [f, h]; }));
  for (const name of [...LICENSED_SFX, ...Object.values(LICENSED_MUSIC)]) {
    const file = `${name}.ogg`;
    const buf = fs.readFileSync(dir + file);
    assert.equal(buf.subarray(0, 4).toString(), 'OggS', file);
    assert.equal(crypto.createHash('sha256').update(buf).digest('hex'), sums[file], `checksum ${file}`);
  }
});

test('licensed pack is documented (NOTICE + CREDITS) and stays small', () => {
  const notice = fs.readFileSync(`${dir}NOTICE.md`, 'utf8');
  for (const name of LICENSED_SFX) assert.ok(notice.includes(`\`${name}.ogg\``), `NOTICE lists ${name}`);
  assert.match(fs.readFileSync('CREDITS.md', 'utf8'), /Hazmob/);
  const total = fs.readdirSync(dir).reduce((n, f) => n + fs.statSync(dir + f).size, 0);
  assert.ok(total < 3 * 1024 * 1024, `pack is ${total} B`);
});

test('every weapon model resolves to a real licensed gun recording', () => {
  const used = new Set();
  for (const [slot, models] of Object.entries(WEAPON_MODELS)) {
    for (const { id } of models) {
      const v = licensedShotVoice(slot, id);
      assert.ok(LICENSED_SFX.includes(v.id), `${slot}:${id}`);
      used.add(v.id);
    }
  }
  assert.equal(used.size, 8, 'each of the 8 guns has its own recording');
  for (const v of Object.values(LICENSED_SHOT_VOICES)) assert.ok(LICENSED_SFX.includes(v.id), v.id);
  assert.notEqual(licensedShotVoice('rifle', 'ak47').id, licensedShotVoice('rifle', 'm4a1').id);
});

test('announcer picks the right call-out', () => {
  assert.equal(announcerLine({ chain: 1 }), null);
  assert.equal(announcerLine({ chain: 1, firstBlood: true }), 'vo_firstblood');
  assert.equal(announcerLine({ chain: 1, headshot: true }), 'vo_headshot');
  assert.equal(announcerLine({ chain: 2, headshot: true }), 'vo_double');
  assert.equal(announcerLine({ chain: 3 }), 'vo_triple');
  assert.equal(announcerLine({ chain: 4 }), 'vo_quad');
  assert.equal(announcerLine({ chain: 7 }), 'vo_penta');
  for (const c of [2, 3, 4, 5]) assert.ok(LICENSED_SFX.includes(announcerLine({ chain: c })));
});

test('music and announcer settings default on and persist off', () => {
  assert.equal(normalizeSettings({}).music, true);
  assert.equal(normalizeSettings({}).announcer, true);
  assert.equal(normalizeSettings({ music: false, announcer: false }).music, false);
  assert.equal(normalizeSettings({ music: false, announcer: false }).announcer, false);
});

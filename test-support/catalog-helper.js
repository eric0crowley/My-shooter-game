// Loads the shipped data files (public/assets/…) into the catalogue + crate modules for node tests.
import { readFileSync } from 'node:fs';
import { setCatalog } from '../src/characters/CharacterCatalog.js';
import { setProgression } from '../src/progression/Crates.js';

export const readJson = (rel) => JSON.parse(readFileSync(new URL(`../public/${rel}`, import.meta.url), 'utf8'));
export const CATALOG_JSON = () => readJson('assets/characters/operators.json');
export const PROGRESSION_JSON = () => readJson('assets/config/progression.json');
/** Load both files (review items hidden unless { review: true }). */
export function loadGameData({ review = false } = {}) {
  setCatalog(CATALOG_JSON(), { review });
  setProgression(PROGRESSION_JSON());
}

// Historical generic contracts are tested against a synthetic pre-test-mode catalogue.
export function loadLegacyGameData({review = false} = {}) {
  const raw = CATALOG_JSON(); raw.test_visuals_only = false;
  for (const id of ['immortal', 'kaveh']) {
    const entry = raw.operators.find(o => o.id === id);
    if (entry) entry.status = 'review';
  }
  const progression = PROGRESSION_JSON();
  progression.unlocks.immortal = { type: 'locked' };
  progression.unlocks.kaveh = { type: 'locked' };
  setCatalog(raw, {review}); setProgression(progression);
}

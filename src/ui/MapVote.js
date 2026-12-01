// v1.3 end-of-match vote (roadmap §9): three map + mode options, the player
// and the bots vote, the winner is the next match. Pure logic (unit-tested);
// main.js renders the cards on the game-over panel and applies the result.

export const VOTE_SECONDS = 12;
export const VOTE_MODES = {
  training: 'تمرین با ربات',
  zombie: 'بقای زامبی',
  gungame: 'گان‌گیم',
  snd: 'جست‌وجو و نابودی',
  tdm: 'نبرد تیمی',
  dom: 'تسلط',
  hp: 'هاردپوینت',
};

export const VOTE_MODES_EN = {
  training: 'Bot training', zombie: 'Zombie survival', gungame: 'Gun Game',
  snd: 'Search & Destroy', tdm: 'Team Deathmatch', dom: 'Domination', hp: 'Hardpoint',
};

/** Which modes a map supports: S&D needs bomb sites; Gun Game prefers small maps. */
export function modesFor(map) {
  if (map.trainingOnly) return []; // v1.5 menu 3: the training yard is only for the Bot-training icon
  const out = ['zombie', 'gungame', 'tdm', 'dom', 'hp']; // v1.4 team modes (+ v1.5 Hardpoint) work on every map; training lives in the yard
  if (map.snd) out.push('snd');
  return out;
}

function shuffle(list, random) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/**
 * Three distinct {map, mode} options. The first keeps the current mode on
 * another map when possible (or the same map when it is the only one that
 * supports the mode); the other two are random, preferring maps not shown yet.
 */
export function voteOptions(maps, currentMap, currentMode, random = Math.random) {
  const all = [];
  for (const m of maps) for (const mode of modesFor(m)) all.push({ map: m.id, mode });
  const key = (o) => o.map + '/' + o.mode;
  const picked = [], seen = new Set();
  const add = (o) => { if (o && !seen.has(key(o)) && picked.length < 3) { seen.add(key(o)); picked.push(o); } };
  const sameMode = shuffle(all.filter(o => o.mode === currentMode), random);
  add(sameMode.find(o => o.map !== currentMap) || sameMode[0]);
  // S&D and Gun Game get a fair share of the slots (they are the featured modes)
  const featured = shuffle(all.filter(o => (o.mode === 'snd' || o.mode === 'gungame') && o.mode !== currentMode), random);
  add(featured.find(o => !picked.some(p => p.map === o.map)));
  const rest = shuffle(all, random);
  for (const o of rest) if (!picked.some(p => p.map === o.map)) add(o);
  for (const o of rest) add(o);
  return picked;
}

/**
 * Bots vote at random with a lean toward the player's pick (friends follow).
 * Returns { counts, winner } — ties go to the player's pick, then the first option.
 */
export function tallyVotes(options, playerChoice = -1, botCount = 7, random = Math.random) {
  const counts = options.map(() => 0);
  if (playerChoice >= 0 && playerChoice < options.length) counts[playerChoice]++;
  for (let i = 0; i < botCount; i++) {
    const lean = playerChoice >= 0 && random() < .3;
    counts[lean ? playerChoice : Math.floor(random() * options.length)]++;
  }
  const best = Math.max(...counts);
  let winner = counts.indexOf(best);
  if (playerChoice >= 0 && counts[playerChoice] === best) winner = playerChoice;
  return { counts, winner };
}

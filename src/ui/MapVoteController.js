// End-of-match map & mode vote panel controller,
// extracted from src/main.js in Milestone 0 (F1) with zero behavior change.
import { PRACTICE_MODES } from '../progression/SeasonalRank.js';

export function createMapVoteController({
  document: doc,
  MAPS,
  VOTE_SECONDS,
  VOTE_MODES,
  VOTE_MODES_EN,
  mapPreview,
  drawMapPreview,
  getVoteOptions,
  tallyVotes,
  isTeamMode,
  numberFa,
  soundEffects,
  getLang,
  getLanRole,
  getActiveMode,
  setIntervalFn = setInterval,
  clearIntervalFn = clearInterval,
}) {
  const mapVoteEl = doc.getElementById('map-vote');
  const voteOptionsEl = doc.getElementById('vote-options');
  const voteTimerEl = doc.getElementById('vote-timer');
  const restartBtn = doc.getElementById('restart-btn');
  let vote = null;

  const voteEn = () => getLang() === 'en';
  const voteMapName = (id) => { const m = MAPS.find((x) => x.id === id); return (voteEn() ? m?.en : m?.name) || id; };
  const voteModeName = (mode) => (voteEn() ? VOTE_MODES_EN : VOTE_MODES)[mode] || mode;
  const voteNum = (n) => (voteEn() ? String(n) : numberFa.format(n));
  const restartText = () => (voteEn() ? 'Play again' : 'شروع دوباره');
  const voteLabel = (o) => `${voteMapName(o.map)} — ${voteModeName(o.mode)}`;
  const nextMatchText = (o) => (voteEn() ? `Next match: ${voteLabel(o)}` : `بازی بعدی: ${voteLabel(o)}`);

  function stopVote() {
    if (vote?.timer) clearIntervalFn(vote.timer);
    vote = null;
    if (mapVoteEl) mapVoteEl.hidden = true;
    if (restartBtn) restartBtn.textContent = restartText();
    return null;
  }

  function resolveVote() {
    if (!vote) return null;
    if (vote.result) return vote.result;
    clearIntervalFn(vote.timer);
    const activeMode = getActiveMode();
    const r = tallyVotes(vote.options, vote.choice, activeMode === 'snd' || isTeamMode(activeMode) ? 7 : 6);
    vote.result = r;
    vote.cards.forEach((card, i) => {
      card.classList.toggle('won', i === r.winner);
      card.querySelector('.vote-count').textContent = voteEn()
        ? `${r.counts[i]} vote${r.counts[i] === 1 ? '' : 's'}`
        : `${numberFa.format(r.counts[i])} رأی`;
    });
    voteTimerEl.textContent = '';
    restartBtn.textContent = nextMatchText(vote.options[r.winner]);
    return r;
  }

  function startVote() {
    stopVote();
    if (getLanRole() || !mapVoteEl || !voteOptionsEl) return null;
    // Practice (training/zombie) is about learning, not matchmaking: replay is
    // the one obvious next step, so no foreign map is offered as the big CTA.
    if (PRACTICE_MODES.includes(getActiveMode())) return null;
    const options = getVoteOptions();
    vote = { options, choice: -1, left: VOTE_SECONDS, result: null, timer: 0, cards: [] };
    voteOptionsEl.textContent = '';
    options.forEach((o, i) => {
      const card = doc.createElement('button');
      card.type = 'button';
      card.className = 'vote-card';
      const c = doc.createElement('canvas');
      c.width = c.height = 64;
      drawMapPreview(c, mapPreview(o.map));
      const name = doc.createElement('strong');
      name.textContent = voteMapName(o.map);
      const mode = doc.createElement('small');
      mode.textContent = voteModeName(o.mode);
      const count = doc.createElement('em');
      count.className = 'vote-count';
      card.append(c, name, mode, count);
      card.addEventListener('click', () => {
        if (!vote || vote.result) return;
        vote.choice = i;
        vote.cards.forEach((k, j) => k.classList.toggle('mine', j === i));
        restartBtn.textContent = nextMatchText(o);
        soundEffects.tone(720, .06, 'triangle', .05, 900);
      });
      vote.cards.push(card);
      voteOptionsEl.append(card);
    });
    voteTimerEl.textContent = voteNum(vote.left);
    mapVoteEl.hidden = false;
    if (restartBtn) restartBtn.textContent = voteEn() ? 'Play vote winner' : 'اجرای برندهٔ رأی‌گیری';
    vote.timer = setIntervalFn(() => {
      if (!vote) return;
      vote.left--;
      voteTimerEl.textContent = voteNum(Math.max(0, vote.left));
      if (vote.left <= 0) resolveVote();
    }, 1000);
    return vote;
  }

  return {
    stopVote,
    startVote,
    resolveVote,
    getVote: () => vote,
  };
}

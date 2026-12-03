// Post-match reward & weapon-XP DOM rendering extracted from src/main.js.
import { loadProfile } from '../progression/PlayerCard.js';
import { Wallet } from '../progression/Crates.js';
import { weaponLevel, WEAPON_LEVEL_KILLS } from '../progression/Gunsmith.js';

export function weaponXpSummaryText(matchWeaponKills, gunsmithStore, numberFa) {
  const out = [];
  for (const [model, k] of Object.entries(matchWeaponKills)) {
    const total = gunsmithStore.kills?.[model] || 0;
    const lvl = weaponLevel(total);
    const next = WEAPON_LEVEL_KILLS[lvl];
    out.push(`${model.toUpperCase()} +${numberFa.format(k)} · سطح ${numberFa.format(lvl)}` + (next ? ` (${numberFa.format(total)}/${numberFa.format(next)})` : ' (حداکثر)'));
  }
  return out.slice(0, 2).join(' — ');
}

export function publishMatchRewardUi(receipt, { wallet, preferenceStorage, playerCard, daily, numberFa, scoreKeeper, crateMenu, drawDaily }) {
  Object.assign(wallet, new Wallet(preferenceStorage));
  playerCard.profile = loadProfile(preferenceStorage);
  daily.load();
  playerCard.render();
  const put = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
  put('final-coins', `+${numberFa.format(receipt.coins)} ◈`);
  put('final-xp', receipt.rec ? `+${numberFa.format(receipt.rec.gained)} XP` + (receipt.rec.levelUp ? ` · سطح ${numberFa.format(receipt.rec.levelUp)}!` : '') : '—');
  put('final-winstreak', receipt.streak ? numberFa.format(receipt.streak.cur) : '—');
  const row = document.getElementById('final-crates-row');
  const el = document.getElementById('final-crates');
  if (row && el) {
    row.hidden = !receipt.got.length;
    el.textContent = receipt.got.map(g => `${g.crate.name}${g.count > 1 ? ' ×' + numberFa.format(g.count) : ''}`).join(' · ');
  }
  const best = document.getElementById('final-best');
  if (best) {
    best.textContent = receipt.newBest ? '★ رکورد جدید!' : `رکورد: ${numberFa.format(Math.max(receipt.previousBest, scoreKeeper.score))}`;
    best.classList.toggle('new-record', receipt.newBest);
  }
  crateMenu.updateCoins();
  crateMenu.renderList();
  drawDaily();
}

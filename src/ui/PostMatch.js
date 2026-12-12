// v1.6 post-match line-up (CODM-style): after a team match the squad stands side by side on the lobby
// stage; under each operator a card with name, level, kills, the MVP badge and a like button.
// "Continue" (or the timer) opens the full results. The 3D part lives in MenuStage (lineup mode).

import { lineup, botLikes } from './Squad.js';

const FA = '۰۱۲۳۴۵۶۷۸۹';
const fa = n => String(n).replace(/\d/g, d => FA[d]);

export const POST_MATCH_SECONDS = 12;

export class PostMatchScreen {
  /** el: #post-match; stage: MenuStage (or null → screen is skipped). */
  constructor(el, stage, { lang = () => 'fa', sound = null, seconds = POST_MATCH_SECONDS } = {}) {
    this.el = el; this.stage = stage; this.lang = lang; this.sound = sound; this.seconds = seconds;
    this.open = false; this.cards = []; this.members = []; this.likes = []; this.t = 0; this.done = null;
    el?.querySelector('[data-pm-continue]')?.addEventListener('click', () => this.finish());
  }
  get available() { return !!(this.el && this.stage); }

  /** rows: MatchStats.table('ally'); result 'win'|'lose'|'draw'|null; score: [ally, enemy] or null. */
  show({ rows, result = null, score = null, youSkin = null, playerLevel = 1, mvp = null, mvpId = null, youLabel = 'تو', breakdownHtml = '' }, onDone) {
    if (!this.available || !rows?.length) { onDone?.(); return false; }
    const en = this.lang() === 'en';
    const num = n => (en ? String(n) : fa(n));
    this.members = lineup(rows, { youSkin, playerLevel, mvp, mvpId });
    this.likes = botLikes(this.members);
    this.count = new Map(this.members.map(m => [m.id, 0]));
    this.t = 0; this.done = onDone; this.open = true;
    void this.stage.setSquad(this.members.map(m => ({ ...m })), 'lineup');
    const title = this.el.querySelector('.pm-title');
    if (title) {
      title.className = 'pm-title ' + (result || 'none');
      const word = result === 'win' ? (en ? 'VICTORY' : 'پیروزی') : result === 'lose' ? (en ? 'DEFEAT' : 'شکست') : result === 'draw' ? (en ? 'DRAW' : 'مساوی') : (en ? 'MATCH OVER' : 'پایان مسابقه');
      title.querySelector('strong').textContent = word;
      title.querySelector('small').textContent = score ? `${num(score[0])} : ${num(score[1])}` : '';
    }
    const box = this.el.querySelector('.pm-cards');
    box.textContent = '';
    this.cards = this.members.map((m) => {
      const card = document.createElement('div');
      card.className = 'pm-card' + (m.you ? ' you' : '') + (m.mvp ? ' mvp' : '');
      const name = m.you ? youLabel : m.name;
      card.innerHTML = `${m.mvp ? '<em class="pm-mvp">MVP</em>' : ''}<b></b><small></small><span class="pm-kills"></span>`
        + `<button class="pm-like" type="button" aria-label="${en ? 'Like' : 'لایک'}"><i>👍</i><span>${num(0)}</span></button>`;
      card.querySelector('b').textContent = name;
      card.querySelector('small').textContent = en ? `Lv ${m.level}` : `سطح ${fa(m.level)}`;
      card.querySelector('.pm-kills').textContent = en ? `${m.kills} kills` : `${fa(m.kills)} حذف`;
      const btn = card.querySelector('.pm-like');
      if (m.you) btn.disabled = true; // likes for you come from the squad
      btn.addEventListener('click', () => { if (btn.classList.contains('liked')) return; btn.classList.add('liked'); btn.disabled = true; this.addLike(m.id); this.sound?.(); });
      box.append(card);
      return card;
    });
    const extra = this.el.querySelector('.pm-extra');
    if (extra) extra.innerHTML = breakdownHtml || '';
    this.el.style.display = 'flex';
    this.el.classList.remove('leaving');
    return true;
  }
  addLike(id) {
    const i = this.members.findIndex(m => m.id === id); if (i < 0) return;
    const n = (this.count.get(id) || 0) + 1; this.count.set(id, n);
    const card = this.cards[i], span = card?.querySelector('.pm-like span');
    if (span) span.textContent = this.lang() === 'en' ? String(n) : fa(n);
    if (card) { card.classList.remove('pop'); void card.offsetWidth; card.classList.add('pop'); }
  }
  /** Per frame while open: place the cards under the operators' feet, bot likes, countdown. */
  update(dt) {
    if (!this.open) return;
    this.t += dt;
    while (this.likes.length && this.likes[0].at <= this.t) this.addLike(this.likes.shift().toId);
    const pts = this.stage.squadPoints();
    this.cards.forEach((c, i) => {
      const p = pts[i]; if (!p) return;
      c.style.transform = `translate(${Math.round(p.feet.x)}px, ${Math.round(Math.min(innerHeight - 140, p.feet.y + 4))}px) translate(-50%, 0)`;
    });
    const left = Math.max(0, Math.ceil(this.seconds - this.t));
    const timer = this.el.querySelector('[data-pm-timer]');
    if (timer) timer.textContent = this.seconds > 600 ? '' : this.lang() === 'en' ? String(left) : fa(left);
    if (this.t >= this.seconds) this.finish();
  }
  finish() {
    if (!this.open) return;
    this.open = false;
    this.el.style.display = 'none';
    void this.stage.setSquad(this.lobbyMembers || [], 'lobby');
    const cb = this.done; this.done = null; cb?.();
  }
  /** Close without the callback (menu / restart pressed elsewhere). */
  close() { if (!this.open) return; this.done = null; this.finish(); }
}

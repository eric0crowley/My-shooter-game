import { inputHint } from './InputHint.js';
const persianDigits = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 0, useGrouping: false });
const formatNumber = (value) => persianDigits.format(Math.max(0, Math.floor(value || 0)));

// v1.9.1: this HUD is refreshed on every rendered frame (60-120 times a second), so a write that
// changes nothing is pure cost: the browser invalidates style/layout for it anyway. Each helper
// remembers the last value it wrote on the element and skips the identical one. A steady frame
// (standing still, full mag) now touches almost no DOM instead of a dozen properties.
const setText = (el, value) => { if (!el || el.__rofText === value) return; el.__rofText = value; el.textContent = value; };
const setHtml = (el, value) => { if (!el || el.__rofHtml === value) return; el.__rofHtml = value; el.innerHTML = value; };
const setWidth = (el, percent) => {
  if (!el) return;
  const value = `${Math.round(percent)}%`;
  if (el.__rofWidth === value) return;
  el.__rofWidth = value; el.style.width = value;
};
const setDisplay = (el, value) => {
  if (!el || el.__rofDisplay === value) return;
  el.__rofDisplay = value; el.style.display = value;
};
const toggleClass = (el, name, on) => {
  if (!el) return;
  const key = `__rofClass_${name}`, want = !!on;
  if (el[key] === want) return;
  el[key] = want; el.classList.toggle(name, want);
};

/** Pure: the win-condition line shown under the team score strip. */
export function teamGoalLabel({ mode, limit }, num = String) {
  const target = num(limit);
  return mode === 'dom' || mode === 'hp' ? `تا ${target} امتیاز` : `تا ${target} حذف`;
}

export class HUD {
  constructor() {
    this.healthFill = document.getElementById('health-fill');
    this.healthValue = document.getElementById('health-value');
    this.healthPanel = document.getElementById('bottom-left');
    this.ammoPanel = document.getElementById('bottom-right');
    this.armorRow = document.getElementById('armor-row');
    this.armorFill = document.getElementById('armor-fill');
    this.armorValue = document.getElementById('armor-value');
    this.ammoEl = document.getElementById('ammo');
    this.weaponEl = document.getElementById('weapon-name');
    this.fireModeEl = document.getElementById('fire-mode-badge');
    this.scoreEl = document.getElementById('score');
    this.modeEl = document.getElementById('mode-label');
    this.wavePanel = document.getElementById('wave-panel');
    this.waveValue = document.getElementById('wave-value');
    this.waveHint = document.getElementById('wave-hint');
    this.ggPanel = document.getElementById('gg-panel');
    this.ggLevel = document.getElementById('gg-level');
    this.ggHint = document.getElementById('gg-hint');
    this.sndPanel = document.getElementById('snd-panel');
    this.sndRound = document.getElementById('snd-round');
    this.sndUs = document.getElementById('snd-us'); this.sndThem = document.getElementById('snd-them');
    this.sndHint = document.getElementById('snd-hint');
    this.sndAlive = document.getElementById('snd-alive');
    this.sndChip = document.getElementById('snd-bomb-chip');
    this.sndKey = '';
    this.domFlags = document.getElementById('dom-flags'); this.teamKey = '';
    this.hitmarker = document.getElementById('hitmarker');
    this.crosshair = document.getElementById('crosshair');
    this.damageVignette = document.getElementById('damage-vignette');
    this.grenadeEl = document.getElementById('grenade-count');
    this.staminaFill = document.getElementById('stamina-fill');
    this.staminaBar = document.getElementById('stamina-bar');
    this.damageDirection = document.getElementById('damage-direction');
    this.directionArrows = [];
    this.hitTimer = 0;
    this.damageTimer = 0;
  }

  updateTactical({ grenades = 0, stamina = 1, staminaLocked = false, sprinting = false } = {}) {
    setText(this.grenadeEl, formatNumber(grenades));
    setWidth(this.staminaFill, Math.max(0, Math.min(1, stamina)) * 100);
    toggleClass(this.staminaBar, 'locked', staminaLocked);
    toggleClass(this.staminaBar, 'sprinting', sprinting);
    toggleClass(this.staminaBar, 'full', stamina >= .999 && !sprinting);
  }

  // angle: radians clockwise from straight ahead (see Radar.relativeBearing).
  showDamageDirection(angle) {
    if (!this.damageDirection || !Number.isFinite(angle)) return;
    const arrow = document.createElement('div');
    arrow.className = 'damage-arc';
    arrow.style.transform = `rotate(${angle}rad)`;
    this.damageDirection.append(arrow);
    this.directionArrows.push(arrow);
    while (this.directionArrows.length > 4) this.directionArrows.shift().remove();
    window.setTimeout(() => {
      arrow.remove();
      this.directionArrows = this.directionArrows.filter(item => item !== arrow);
    }, 900);
  }

  update(player, weapon, stats) {
    const health = Math.max(0, Math.ceil(player.health));
    const healthPercent = (health / player.maxHealth) * 100;
    setWidth(this.healthFill, healthPercent);
    setText(this.healthValue, formatNumber(health));
    toggleClass(this.healthPanel, 'low-health', healthPercent <= 30);

    const ammoRight = weapon.reserve !== null && weapon.reserve !== undefined ? weapon.reserve : weapon.maxAmmo;
    const reloading = !!weapon.reloading;
    const lowAmmo = !reloading && weapon.maxAmmo >= 4 && weapon.ammo > 0 && weapon.ammo <= Math.max(2, Math.ceil(weapon.maxAmmo * 0.25));
    const emptyAmmo = !reloading && weapon.ammo === 0;
    toggleClass(this.ammoPanel, 'low-ammo', lowAmmo);
    toggleClass(this.ammoPanel, 'empty-ammo', emptyAmmo);
    toggleClass(this.ammoPanel, 'reloading', reloading);
    setHtml(this.ammoEl, reloading
      ? 'خشاب‌گذاری'
      : `${formatNumber(weapon.ammo)} <small>/ ${formatNumber(ammoRight)}</small>`);
    setText(this.weaponEl, weapon.name);
    if (this.fireModeEl && stats.fireMode) {
      setText(this.fireModeEl, stats.fireMode.label || '');
      toggleClass(this.fireModeEl, 'alt', !!stats.fireMode.secondaryActive);
    }
    setText(this.scoreEl, formatNumber(stats.kills));

    const isZombie = stats.mode === 'zombie', isGG = stats.mode === 'gungame', isSnd = stats.mode === 'snd', isTeam = stats.mode === 'tdm' || stats.mode === 'dom' || stats.mode === 'hp', isFfa = stats.mode === 'ffa', isBr = stats.mode === 'br';
    setText(this.modeEl, stats.online
      ? `${isZombie ? 'بقا' : 'تمرینی'} · ${stats.relay ? 'آنلاین اینترنتی' : 'شبکهٔ محلی'}`
      : (isZombie ? 'بقا · آفلاین' : isGG ? 'گان‌گیم · آفلاین' : isSnd ? 'جست‌وجو و نابودی' : isFfa ? 'همه علیه همه · ۸ نفر' : isBr ? (stats.br?.squad ? 'بتل رویال · جوخه ۴ نفره' : 'بتل رویال · ۸ نفر') : isTeam ? (stats.mode === 'dom' ? 'تسلط · ۴ در ۴' : stats.mode === 'hp' ? 'هاردپوینت · ۴ در ۴' : 'نبرد تیمی · ۴ در ۴') : 'تمرینی · آفلاین'));
    if (this.armorRow) {
      const zombieArmor = isZombie ? Math.max(0, Math.round(stats.zombie?.armor || 0)) : 0;
      const showArmor = isBr || zombieArmor > 0;
      setDisplay(this.armorRow, showArmor ? 'grid' : 'none');
      if (showArmor) {
        const armor = isBr ? Math.max(0, Math.round(stats.br?.armor || 0)) : zombieArmor;
        setWidth(this.armorFill, Math.min(100, armor));
        setText(this.armorValue, formatNumber(armor));
      }
    }
    // v1.8.1: always clear S&D-only state first. Skipping this for team modes left the
    // bomb-carrier chip ($ on) and S&D urgency classes behind when a match switched mode.
    // A team/FFA match reuses the S&D score panel: tell updateSnd to keep its hands off the
    // visibility, otherwise the panel is hidden and shown again on every single frame.
    const teamPanel = isTeam || isFfa;
    this.updateSnd(isSnd ? stats.snd : null, { keepPanel: teamPanel });
    this.updateTeam(teamPanel ? (isTeam ? stats.team : stats.ffa) : null);
    if (isBr) this.updateBr(stats.br);
    if (this.ggPanel) {
      setDisplay(this.ggPanel, isGG && stats.gg ? 'grid' : 'none');
      if (isGG && stats.gg) {
        const g = stats.gg;
        setText(this.ggLevel, `${formatNumber(Math.min(g.level + 1, g.levels))}/${formatNumber(g.levels)}`);
        setText(this.ggHint, g.leader ? `${formatNumber(g.tierKills)}/${formatNumber(g.tierNeed)} · رهبر ${g.leader.name} ${formatNumber(g.leader.level + 1)}` : `${formatNumber(g.tierKills)}/${formatNumber(g.tierNeed)} حذف`);
      }
    }
    setDisplay(this.wavePanel, isZombie ? 'grid' : 'none');
    if (isZombie) {
      const targetWaves = stats.zombie?.targetWaves || 5;
      setText(this.waveValue, `${formatNumber(stats.wave)}/${formatNumber(targetWaves)}`);
      const bonus = stats.zombie?.doublePointsLeft > 0 ? ` · ۲× (${formatNumber(Math.ceil(stats.zombie.doublePointsLeft))}ث)` : '';
      setText(this.waveHint, (stats.waveIntermission > 0
        ? `موج بعدی تا ${formatNumber(Math.ceil(stats.waveIntermission))} ثانیه`
        : `${formatNumber(stats.remainingCount)} زامبی باقی‌مانده`) + bonus);
    }
  }

  /** v1.3 S&D: round/score panel, alive pips under it, "bomb is yours" chip. */
  updateSnd(s, { keepPanel = false } = {}) {
    if (!keepPanel) setDisplay(this.sndPanel, s ? 'flex' : 'none');
    if (!s) { this.sndKey = ''; this.sndPanel?.classList.remove('planted'); this.sndPanel?.classList.remove('urgent'); }
    setDisplay(this.sndAlive, s ? 'flex' : 'none');
    toggleClass(this.sndChip, 'on', !!s?.carrier);   // off for null / non-carrier
    if (!s) return;
    const clock = (t) => { const v = Math.max(0, Math.ceil(t)); return `${formatNumber(Math.floor(v / 60))}:${persianDigits.format(v % 60).padStart(2, '۰')}`; };
    const hint = s.phase === 'prep' ? `آماده‌باش ${formatNumber(Math.ceil(s.timer))}`
      : s.phase === 'planted' ? `بمب ${s.site}  ${clock(s.fuse)}`
        : s.phase === 'live' ? clock(s.timer) : '—';
    const key = [s.round, s.side, s.us, s.them, hint, s.allyAlive, s.enemyAlive, s.allyTotal, s.enemyTotal].join('|');
    if (key === this.sndKey) return;
    this.sndKey = key;
    this.sndRound.textContent = `راند ${formatNumber(s.round)} — ${s.side === 'att' ? 'حمله' : 'دفاع'}`;
    this.sndUs.textContent = formatNumber(s.us); this.sndThem.textContent = formatNumber(s.them);
    this.sndHint.textContent = hint;
    this.sndPanel.classList.toggle('planted', s.phase === 'planted');
    this.sndPanel.classList.toggle('urgent', (s.phase === 'planted' && s.fuse <= 10) || (s.phase === 'live' && s.timer <= 15));
    const pips = (alive, total) => Array.from({ length: total }, (_, i) => `<i class="${i < alive ? 'on' : ''}"></i>`).join('');
    this.sndAlive.children[0].innerHTML = pips(s.allyAlive, s.allyTotal);
    this.sndAlive.children[1].innerHTML = pips(s.enemyAlive, s.enemyTotal);
  }

  /** Battle Royale: alive/squad count, kills/enemy squad, storm or bleedout clock inside the top pill. */
  updateBr(b) {
    const phase = b?.drop?.phase;
    toggleClass(globalThis.document?.body, 'br-aboard', phase === 'aboard');
    toggleClass(globalThis.document?.body, 'br-air-action', phase === 'aboard' || phase === 'freefall');
    setDisplay(this.domFlags, 'none');
    if (!b) return;
    setDisplay(this.sndPanel, 'flex');
    setDisplay(this.sndAlive, b.squad ? 'flex' : 'none');
    const s = b.storm || { phase: 1, state: 'wait', timeLeft: 0 };
    const sec = Math.max(0, Math.ceil(s.timeLeft || 0));
    const clock = `${formatNumber(Math.floor(sec / 60))}:${persianDigits.format(sec % 60).padStart(2, '۰')}`;
    const dropHint = b.drop && b.drop.phase !== 'landed'
      ? (b.drop.phase === 'aboard'
        ? inputHint('در هواپیما · پرش: Space/E', 'دکمهٔ پرش را لمس کن')
        : b.drop.phase === 'freefall'
          ? `گلایدر ${formatNumber(b.drop.altitude)}م · جت‌پک ${formatNumber(b.drop.jetpackFuel ?? 100)}٪`
          : `چتر + جت‌پک ${formatNumber(b.drop.jetpackFuel ?? 100)}٪ · ${formatNumber(b.drop.altitude)}م`)
      : '';
    const outM = Math.max(0, Math.round(b.outsideMeters || 0));
    const hint = b.downed
      ? `زمین‌خورده! احیا: ${formatNumber(Math.max(0, Math.ceil(b.bleedLeft || 0)))}ث`
      : dropHint || (b.phase === 'prep'
        ? `آماده‌باش ${formatNumber(Math.ceil(b.timer))}`
        : `${outM > 0 ? `خارج حلقه · ${formatNumber(outM)}م` : s.state === 'shrink' ? 'کوچک‌شدن' : s.state === 'closed' ? 'طوفان کامل' : `حلقه ${formatNumber(s.phase)}`} · ${clock}`);
    const key = ['br', b.squad ? 1 : 0, b.alive, b.teamAlive, b.enemyAlive, b.kills, hint, s.state, outM > 0 ? 1 : 0, b.downed ? 1 : 0].join('|');
    if (key === this.teamKey) return;
    this.teamKey = key; this.sndKey = '';
    this.sndRound.textContent = b.squad
      ? `جوخه ۴ نفره · زنده ${formatNumber(b.alive)}/${formatNumber(b.total)}`
      : `بتل رویال · زنده ${formatNumber(b.alive)}/${formatNumber(b.total)}`;
    this.sndUs.textContent = formatNumber(b.squad ? (b.teamAlive ?? 0) : b.alive);
    this.sndThem.textContent = formatNumber(b.squad ? (b.enemyAlive ?? 0) : b.kills);
    this.sndHint.textContent = hint;
    this.sndPanel.classList.remove('planted');
    this.sndPanel.classList.toggle('urgent', !!b.downed || outM > 0 || s.state === 'shrink' || s.state === 'closed');
    if (b.squad && this.sndAlive?.children?.length >= 2) {
      const pips = (alive, total) => Array.from({ length: total }, (_, i) => `<i class="${i < alive ? 'on' : ''}"></i>`).join('');
      this.sndAlive.children[0].innerHTML = pips(b.teamAlive ?? 0, b.squadTotal || 4);
      this.sndAlive.children[1].innerHTML = pips(b.enemyAlive ?? 0, Math.max(1, (b.total || 8) - (b.squadTotal || 4)));
    }
  }

  /** Win condition in words, sized for a phone: "تا ۴۰ حذف" / "تا ۱۵۰ امتیاز". */
  teamGoal(t) {
    return teamGoalLabel(t, formatNumber);
  }

  /** v1.4 TDM / Domination: the S&D score panel (us · clock · them) plus flag chips. */
  updateTeam(t) {
    setDisplay(this.domFlags, t && (t.mode === 'dom' || t.mode === 'hp') ? 'flex' : 'none');
    const ffa = t && t.mode === 'ffa';
    if (!t) { this.teamKey = ''; return; }
    setDisplay(this.sndPanel, 'flex');
    const v = Math.max(0, Math.ceil(t.timer));
    const hint = t.phase === 'prep' ? `آماده‌باش ${formatNumber(v)}` : `${formatNumber(Math.floor(v / 60))}:${persianDigits.format(v % 60).padStart(2, '۰')}`;
    const flags = (t.flags || []).map(f => `${f.name}${f.owner || '-'}${f.contested ? '!' : ''}${Math.round(f.progress * 10)}`).join(',');
    const key = [t.mode, t.us, t.them, hint, flags, Math.ceil(t.hillClock || 0), ffa ? t.leader?.name : ''].join('|');
    if (key === this.teamKey) return;
    this.teamKey = key; this.sndKey = '';
    // State the win condition in words a first-timer understands ("until 40
    // eliminations"). The mode name is already in the top bar, so repeating it
    // here only stole the width the goal needed at a readable size.
    this.sndRound.textContent = this.teamGoal(t);
    this.sndUs.textContent = formatNumber(t.us); this.sndThem.textContent = formatNumber(t.them);
    // FFA: your kills on the left, the leader's on the right, the leader's name in the hint
    this.sndHint.textContent = ffa ? `${hint}${t.leader ? ` · رهبر ${t.leader.name} ${formatNumber(t.leader.kills)}` : ''}` : hint;
    this.sndPanel.classList.remove('planted');
    this.sndPanel.classList.toggle('urgent', t.phase === 'live' && t.timer <= 30);
    if (this.domFlags && t.mode === 'hp') { // v1.5: the live zone + seconds until it moves
      const f = t.flags[0];
      this.domFlags.innerHTML = f ? `<i class="hill ${f.owner || ''}${f.contested ? ' contested' : ''}" style="--p:${f.owner ? 1 : 0}">${f.name}</i><b class="hill-clock">${formatNumber(Math.max(0, Math.ceil(t.hillClock || 0)))}</b>` : '';
    }
    if (this.domFlags && t.mode === 'dom') {
      this.domFlags.innerHTML = t.flags.map(f => {
        const lean = f.progress > 0 ? 'ally' : f.progress < 0 ? 'enemy' : '';
        return `<i class="${f.owner || ''}${f.contested ? ' contested' : ''}" style="--p:${Math.abs(f.progress).toFixed(2)}" data-lean="${lean}">${f.name}</i>`;
      }).join('');
    }
  }

  setAimFeedback(weapon) {
    // Visual cue, not a precise angular measurement of bullet spread.
    const bloom = Math.min(1, ((weapon.shotPenalty || 0) + (weapon.movementPenalty || 0)) / .02);
    const scale = 1 + .38 * bloom - .24 * (weapon.aimBlend || 0);
    const value = `translate(-50%, -50%) scale(${scale.toFixed(3)})`;
    if (!this.crosshair || this.crosshair.__rofTransform === value) return;
    this.crosshair.__rofTransform = value;
    this.crosshair.style.transform = value;
  }

  showHit({ headshot = false, killed = false, armor = false, armorBroken = false } = {}) {
    this.hitmarker.dataset.hitType = killed ? 'kill' : (headshot ? 'head' : (armor ? 'armor' : 'body'));
    this.hitmarker.dataset.armorBroken = armorBroken ? '1' : '0';
    this.hitmarker.style.opacity = '1';
    this.hitmarker.classList.remove('pulse');
    void this.hitmarker.offsetWidth;
    this.hitmarker.classList.add('pulse');
    window.clearTimeout(this.hitTimer);
    this.hitTimer = window.setTimeout(() => {
      this.hitmarker.style.opacity = '0';
      this.hitmarker.classList.remove('pulse');
    }, killed ? 165 : (headshot ? 140 : 115));
  }

  showDamage() {
    this.damageVignette.classList.add('active');
    window.clearTimeout(this.damageTimer);
    this.damageTimer = window.setTimeout(() => {
      this.damageVignette.classList.remove('active');
    }, 260);
  }
}

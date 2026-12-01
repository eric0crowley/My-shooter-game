const persianDigits = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 0, useGrouping: false });
const formatNumber = (value) => persianDigits.format(Math.max(0, Math.floor(value || 0)));

export class HUD {
  constructor() {
    this.healthFill = document.getElementById('health-fill');
    this.healthValue = document.getElementById('health-value');
    this.healthPanel = document.getElementById('bottom-left');
    this.ammoEl = document.getElementById('ammo');
    this.weaponEl = document.getElementById('weapon-name');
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
    if (this.grenadeEl) this.grenadeEl.textContent = formatNumber(grenades);
    if (this.staminaFill) this.staminaFill.style.width = `${Math.round(Math.max(0, Math.min(1, stamina)) * 100)}%`;
    if (this.staminaBar) {
      this.staminaBar.classList.toggle('locked', staminaLocked);
      this.staminaBar.classList.toggle('sprinting', sprinting);
      this.staminaBar.classList.toggle('full', stamina >= .999 && !sprinting);
    }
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
    this.healthFill.style.width = `${healthPercent}%`;
    this.healthValue.textContent = formatNumber(health);
    this.healthPanel.classList.toggle('low-health', healthPercent <= 30);

    this.ammoEl.innerHTML = weapon.reloading
      ? 'خشاب‌گذاری'
      : `${formatNumber(weapon.ammo)} <small>/ ${formatNumber(weapon.maxAmmo)}</small>`;
    this.weaponEl.textContent = weapon.name;
    this.scoreEl.textContent = formatNumber(stats.kills);

    const isZombie = stats.mode === 'zombie', isGG = stats.mode === 'gungame', isSnd = stats.mode === 'snd', isTeam = stats.mode === 'tdm' || stats.mode === 'dom' || stats.mode === 'hp', isFfa = stats.mode === 'ffa';
    this.modeEl.textContent = stats.online
      ? `${isZombie ? 'بقا' : 'تمرینی'} · شبکهٔ محلی`
      : (isZombie ? 'بقا · آفلاین' : isGG ? 'گان‌گیم · آفلاین' : isSnd ? 'جست‌وجو و نابودی' : isFfa ? 'همه علیه همه · ۸ نفر' : isTeam ? (stats.mode === 'dom' ? 'تسلط · ۴ در ۴' : stats.mode === 'hp' ? 'هاردپوینت · ۴ در ۴' : 'نبرد تیمی · ۴ در ۴') : 'تمرینی · آفلاین');
    // v1.8.1: always clear S&D-only state first. Skipping this for team modes left the
    // bomb-carrier chip ($ on) and S&D urgency classes behind when a match switched mode.
    this.updateSnd(isSnd ? stats.snd : null);
    this.updateTeam(isTeam ? stats.team : isFfa ? stats.ffa : null);
    if (this.ggPanel) {
      this.ggPanel.style.display = isGG && stats.gg ? 'grid' : 'none';
      if (isGG && stats.gg) {
        const g = stats.gg;
        this.ggLevel.textContent = `${formatNumber(Math.min(g.level + 1, g.levels))}/${formatNumber(g.levels)}`;
        this.ggHint.textContent = g.leader ? `${formatNumber(g.tierKills)}/${formatNumber(g.tierNeed)} · رهبر ${g.leader.name} ${formatNumber(g.leader.level + 1)}` : `${formatNumber(g.tierKills)}/${formatNumber(g.tierNeed)} حذف`;
      }
    }
    this.wavePanel.style.display = isZombie ? 'grid' : 'none';
    if (isZombie) {
      this.waveValue.textContent = formatNumber(stats.wave);
      this.waveHint.textContent = stats.waveIntermission > 0
        ? `موج بعدی تا ${formatNumber(Math.ceil(stats.waveIntermission))} ثانیه`
        : `${formatNumber(stats.remainingCount)} زامبی باقی‌مانده`;
    }
  }

  /** v1.3 S&D: round/score panel, alive pips under it, "bomb is yours" chip. */
  updateSnd(s) {
    if (this.sndPanel) this.sndPanel.style.display = s ? 'flex' : 'none';
    if (!s) { this.sndKey = ''; this.sndPanel?.classList.remove('planted'); this.sndPanel?.classList.remove('urgent'); }
    if (this.sndAlive) this.sndAlive.style.display = s ? 'flex' : 'none';
    if (this.sndChip) this.sndChip.classList.toggle('on', !!s?.carrier);   // off for null / non-carrier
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

  /** v1.4 TDM / Domination: the S&D score panel (us · clock · them) plus flag chips. */
  updateTeam(t) {
    if (this.domFlags) this.domFlags.style.display = t && (t.mode === 'dom' || t.mode === 'hp') ? 'flex' : 'none';
    const ffa = t && t.mode === 'ffa';
    if (!t) { this.teamKey = ''; return; }
    if (this.sndPanel) this.sndPanel.style.display = 'flex';
    const v = Math.max(0, Math.ceil(t.timer));
    const hint = t.phase === 'prep' ? `آماده‌باش ${formatNumber(v)}` : `${formatNumber(Math.floor(v / 60))}:${persianDigits.format(v % 60).padStart(2, '۰')}`;
    const flags = (t.flags || []).map(f => `${f.name}${f.owner || '-'}${f.contested ? '!' : ''}${Math.round(f.progress * 10)}`).join(',');
    const key = [t.mode, t.us, t.them, hint, flags, Math.ceil(t.hillClock || 0), ffa ? t.leader?.name : ''].join('|');
    if (key === this.teamKey) return;
    this.teamKey = key; this.sndKey = '';
    this.sndRound.textContent = ffa
      ? `همه علیه همه · تا ${formatNumber(t.limit)}`
      : `${t.mode === 'dom' ? 'تسلط' : t.mode === 'hp' ? 'هاردپوینت' : 'نبرد تیمی'} · تا ${formatNumber(t.limit)}`;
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
    this.crosshair.style.transform = `translate(-50%, -50%) scale(${scale.toFixed(3)})`;
  }

  showHit({ headshot = false, killed = false } = {}) {
    this.hitmarker.dataset.hitType = killed ? 'kill' : (headshot ? 'head' : 'body');
    this.hitmarker.style.opacity = '1';
    window.clearTimeout(this.hitTimer);
    this.hitTimer = window.setTimeout(() => {
      this.hitmarker.style.opacity = '0';
    }, 115);
  }

  showDamage() {
    this.damageVignette.classList.add('active');
    window.clearTimeout(this.damageTimer);
    this.damageTimer = window.setTimeout(() => {
      this.damageVignette.classList.remove('active');
    }, 260);
  }
}

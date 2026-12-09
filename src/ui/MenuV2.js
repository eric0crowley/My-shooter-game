// v1.5 main menu 2 (the user's mockup, docs/images/menu-mockup-v2.jpg): mode cards
// with artwork in a horizontal row, map cards with artwork, one big red PLAY
// button. Tapping a card selects it (a second tap, PLAY or Enter starts it),
// and the choice is remembered between sessions.

export const MODE_STORAGE_KEY = 'rof-mode-v2';

// order = order of the cards in the row
export const MODE_CARDS = [
  { id: 'gungame', btn: 'start-gungame-btn', art: 'menu/mode-gungame.webp', fa: 'گان‌گیم', en: 'Gun Game', tag: 'رقابتی سریع • سلاح‌های پشت سر هم', tagEn: 'Fast • a new gun every kill' },
  { id: 'zombie', btn: 'start-zombie-btn', art: 'menu/mode-zombie.webp', fa: 'بقای زامبی', en: 'Zombie survival', tag: 'موج به موج • تا آخرین گلوله', tagEn: 'Wave after wave' },
  { id: 'training', btn: 'start-training-btn', art: 'menu/mode-training.webp', fa: 'تمرین با ربات', en: 'Bot training', tag: 'هدف‌گیری • ربات هوشمند', tagEn: 'Aim • smart bots' },
  { id: 'tdm', btn: 'start-tdm-btn', art: 'menu/mode-tdm.webp', fa: 'نبرد تیمی', en: 'Team Deathmatch', tag: '۴ در برابر ۴ • تولد دوباره', tagEn: '4v4 • respawns' },
  { id: 'dom', btn: 'start-dom-btn', art: 'menu/mode-dom.webp', fa: 'تسلط', en: 'Domination', tag: 'سه پرچم • بگیر و نگه دار', tagEn: 'Three flags • capture & hold' },
  { id: 'snd', btn: 'start-snd-btn', art: 'menu/mode-snd.webp', fa: 'جست‌وجو و نابودی', en: 'Search & Destroy', tag: 'یک جان • بمب در سایت A یا B', tagEn: 'One life • bomb at A or B' },
  { id: 'ffa', btn: 'start-ffa-btn', art: 'menu/mode-ffa.webp', fa: 'همه علیه همه', en: 'Free-for-all', tag: '۸ نفر • هر کس برای خودش', tagEn: '8 fighters • every man for himself' },
  { id: 'br', btn: 'start-br-btn', art: 'menu/mode-br.webp', fa: 'بتل رویال', en: 'Battle Royale', tag: '۸ نفر • حلقه و غارت • آخرین بازمانده', tagEn: '8 fighters • loot & storm • last survivor' },
  { id: 'hp', btn: 'start-hp-btn', art: 'menu/mode-hp.webp', fa: 'هاردپوینت', en: 'Hardpoint', tag: 'منطقهٔ چرخان • نگهش دار', tagEn: 'Rotating zone • hold it' },
];
export const isMenuMode = id => MODE_CARDS.some(m => m.id === id);
export const DEFAULT_MENU_MODE = 'training';

export function loadSelectedMode(storage, available = null) {
  let id = null;
  try { id = storage?.getItem(MODE_STORAGE_KEY); } catch { /* private mode */ }
  const ok = m => isMenuMode(m) && (!available || available.includes(m));
  return ok(id) ? id : (ok(DEFAULT_MENU_MODE) ? DEFAULT_MENU_MODE : (available?.[0] || DEFAULT_MENU_MODE));
}
export function saveSelectedMode(storage, id) {
  if (!isMenuMode(id)) return false;
  try { storage?.setItem(MODE_STORAGE_KEY, id); return true; } catch { return false; }
}

/** Tap logic: first tap selects, a tap on the selected card starts it. */
export function tapMode(selected, id) { return selected === id ? { selected: id, start: true } : { selected: id, start: false }; }

/**
 * Vertical wheel → horizontal scroll for a card row (desktop mice). Returns the
 * horizontal delta to apply, or 0 when the row cannot move that way (so the
 * page keeps scrolling vertically). RTL rows scroll toward negative scrollLeft.
 */
export function wheelDelta({ deltaX = 0, deltaY = 0 }, { scrollLeft = 0, scrollWidth = 0, clientWidth = 0, rtl = true }) {
  if (Math.abs(deltaX) > Math.abs(deltaY) || !deltaY || scrollWidth <= clientWidth + 1) return 0;
  const max = scrollWidth - clientWidth;
  const pos = rtl ? -scrollLeft : scrollLeft; // progress 0 … max (Chrome/Firefox RTL: scrollLeft runs 0 … −max)
  if ((deltaY < 0 && pos <= 0.5) || (deltaY > 0 && pos >= max - 0.5)) return 0;
  return rtl ? -deltaY : deltaY;
}

/**
 * Wires the Play page: card selection, PLAY button, Enter key, wheel rows and
 * arrow buttons. `launch(id)` starts a mode; `visible()` tells whether the
 * menu is on screen. Returns { selected, select(id), refresh() }.
 */
export function initMenuV2(root, { storage, launch, visible = () => true, lang = 'fa', onSelect = null } = {}) {
  if (!root) return null;
  const cards = MODE_CARDS.map(m => ({ ...m, el: root.querySelector('#' + m.btn) })).filter(m => m.el);
  const playBtn = root.querySelector('#menu-play-btn');
  const playLabel = root.querySelector('[data-play-mode]');
  const brQuickBtn = root.querySelector('#br-quick-btn');
  const state = { selected: loadSelectedMode(storage, cards.map(c => c.id)) };

  function paint() {
    for (const c of cards) {
      const on = c.id === state.selected;
      c.el.classList.toggle('selected', on);
      c.el.setAttribute('aria-pressed', String(on));
    }
    if (brQuickBtn) {
      const brOn = state.selected === 'br';
      brQuickBtn.classList.toggle('active', brOn);
      brQuickBtn.setAttribute('aria-pressed', String(brOn));
    }
    const cur = cards.find(c => c.id === state.selected);
    if (playLabel && cur) playLabel.textContent = lang === 'en' ? cur.en : cur.fa;
  }
  function select(id, { scroll = true } = {}) {
    if (!cards.some(c => c.id === id)) return;
    state.selected = id; saveSelectedMode(storage, id); paint(); onSelect?.(id);
    if (scroll) cards.find(c => c.id === id)?.el.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }
  for (const c of cards) {
    const art = c.el.querySelector('.mode-art');
    if (art && !art.style.backgroundImage) art.style.backgroundImage = `url("${c.art}")`;
    const tag = c.el.querySelector('.mode-tag');
    if (tag && lang === 'en') tag.textContent = c.tagEn;
    c.el.addEventListener('click', () => {
      const t = tapMode(state.selected, c.id);
      select(t.selected, { scroll: !t.start });
      if (t.start) launch(c.id);
    });
  }
  playBtn?.addEventListener('click', () => launch(state.selected));
  brQuickBtn?.addEventListener('click', () => {
    const t = tapMode(state.selected, 'br');
    select('br', { scroll: true });
    if (t.start) launch('br');
  });
  addEventListener('keydown', (e) => {
    if (e.code !== 'Enter' || !visible() || e.repeat) return;
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || (tag === 'BUTTON' && e.target !== document.body)) return;
    if (root.dataset.tab && root.dataset.tab !== 'play') return;
    e.preventDefault(); launch(state.selected);
  });
  for (const row of root.querySelectorAll('.mode-grid, .map-grid')) enhanceRow(row);
  paint();
  return { get selected() { return state.selected; }, select, refresh: paint };
}

/** Horizontal card row: wheel scrolling + ‹ › buttons (hover devices only via CSS). */
export function enhanceRow(row) {
  if (!row || row.dataset.row) return;
  row.dataset.row = '1';
  const wrap = document.createElement('div'); wrap.className = 'card-row card-row-' + (row.classList.contains('mode-grid') ? 'modes' : 'maps');
  row.parentNode.insertBefore(wrap, row); wrap.append(row);
  const rtl = () => getComputedStyle(row).direction === 'rtl';
  row.addEventListener('wheel', (e) => {
    const dx = wheelDelta(e, { scrollLeft: row.scrollLeft, scrollWidth: row.scrollWidth, clientWidth: row.clientWidth, rtl: rtl() });
    if (!dx) return;
    e.preventDefault(); row.scrollBy({ left: dx * 1.2 });
  }, { passive: false });
  const arrow = (dir, label) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = `row-arrow row-${dir}`; b.setAttribute('aria-label', label);
    b.textContent = dir === 'next' ? '‹' : '›';
    b.addEventListener('click', () => row.scrollBy({ left: (dir === 'next' ? -1 : 1) * (rtl() ? 1 : -1) * row.clientWidth * .8, behavior: 'smooth' }));
    wrap.append(b); return b;
  };
  const prev = arrow('prev', 'قبلی'), next = arrow('next', 'بعدی');
  const update = () => {
    const max = row.scrollWidth - row.clientWidth, pos = Math.abs(row.scrollLeft);
    prev.hidden = pos < 4; next.hidden = pos > max - 4 || max < 4;
    wrap.classList.toggle('at-start', pos < 4); wrap.classList.toggle('at-end', pos > max - 4 || max < 4);
  };
  row.addEventListener('scroll', update, { passive: true });
  addEventListener('resize', update);
  new MutationObserver(update).observe(row, { childList: true });
  setTimeout(update, 0);
}

// v1.3 loading screen tips (shown while the map and the bots load).
export const TIPS = [
  'در «جست‌وجو و نابودی» هر راند فقط یک جان داری؛ قبل از دویدن به سایت، گوشه‌ها را چک کن.',
  'خنثی کردن بمب ۵ ثانیه طول می‌کشد؛ اول دشمن‌های نزدیک سایت را بزن.',
  'سلامتی خودش پر می‌شود: چند ثانیه پشت پوشش بمان.',
  'هدشات آسیب بیشتری می‌زند و امتیاز بیشتری دارد.',
  'بشکه‌های قرمز منفجر می‌شوند؛ دشمن‌های کنارشان را با یک گلوله بزن.',
  'در تنظیمات می‌توانی میدان دید (FOV) و حساسیت هنگام نشانه‌گیری را جدا تنظیم کنی.',
  'حالت کوررنگی رنگ دشمن و هم‌تیمی را روی رادار و فهرست حذف عوض می‌کند.',
  'اسم ناحیه‌ای که در آن هستی زیر رادار نوشته می‌شود؛ برای هماهنگی با هم‌تیمی‌ها خوب است.',
  'در پایان هر بازی به نقشه و حالت بعدی رأی بده؛ در تساوی، رأی تو برنده است.',
  'با بازی کردن XP می‌گیری و سطحت بالا می‌رود؛ قاب‌های آواتار با سطح باز می‌شوند.',
  'در گان‌گیم هر حذف سلاحت را عوض می‌کند؛ با تپانچه هم صبور باش.',
  'دویدن صدای قدم بلندتری دارد؛ نزدیک دشمن آرام راه برو.',
  'نشستن پشت پوشش کوتاه، تو را از بیشتر گلوله‌ها حفظ می‌کند.',
  'اگر گوشی داغ می‌کند، حداکثر FPS را روی ۳۰ بگذار.',
  'سکه فقط با بازی کردن به دست می‌آید؛ صندوق‌ها احتمال هر اسکین را نشان می‌دهند.',
  'چیدمان دکمه‌ها را از «تنظیمات → ویرایش چیدمان HUD» به سلیقهٔ خودت عوض کن.',
];
export const TIPS_EN = [
  'Search & Destroy gives you one life per round — check corners before rushing a site.',
  'Defusing takes 5 seconds; clear the enemies near the site first.',
  'Health regenerates: stay behind cover for a few seconds.',
  'Headshots deal more damage and score more points.',
  'Red barrels explode — one bullet takes out everyone next to them.',
  'Settings let you tune field of view and ADS sensitivity separately.',
  'Colour-blind mode recolours enemies and allies on the radar and kill feed.',
  'The name of your area is shown under the radar — handy for calling positions.',
  'Vote for the next map and mode at the end of a match; ties go to your pick.',
  'Playing earns XP and levels; avatar frames unlock with level.',
];
/** A tip index that differs from the last one shown (stored in sessionStorage by the caller). */
export function pickTip(count, last = -1, random = Math.random) {
  if (count <= 1) return 0;
  let i = Math.floor(random() * (count - 1));
  if (i >= last && last >= 0) i++;
  return Math.min(count - 1, i);
}
export function showLoadingTip(doc = globalThis.document, lang = 'fa', storage = globalThis.sessionStorage) {
  const el = doc?.getElementById('loading-tip'); if (!el) return null;
  const list = lang === 'en' ? TIPS_EN : TIPS;
  let last = -1; try { last = Number(storage?.getItem('rof-tip') ?? -1); } catch { /* optional */ }
  const i = pickTip(list.length, last);
  try { storage?.setItem('rof-tip', String(i)); } catch { /* optional */ }
  el.textContent = list[i];
  return i;
}

// ---------- v1.6 loading screen 2 (CODM-style): two tip cards + a percent bar ----------
// Match loads (a map change reloads the page) show the map art + name + mode instead of the boot art.
// Each card: art (menu/*.webp already shipped), a yellow headline and one line. `mode` = shown first for that mode.
export const TIP_CARDS = [
  { id: 'snd-life', mode: 'snd', art: 'menu/mode-snd.webp', fa: ['یک جان در هر راند', 'قبل از دویدن به سایت گوشه‌ها را چک کن؛ مردن یعنی تماشا تا راند بعد.'], en: ['One life per round', 'Check corners before rushing a site — dying means spectating.'] },
  { id: 'snd-defuse', mode: 'snd', art: 'menu/map-bazaar.webp', fa: ['خنثی کردن ۵ ثانیه', 'اول دشمن‌های نزدیک سایت را بزن، بعد بمب را خنثی کن.'], en: ['Defusing takes 5 s', 'Clear the site first, then defuse.'] },
  { id: 'hp-zone', mode: 'hp', art: 'menu/mode-hp.webp', fa: ['منطقه جابه‌جا می‌شود', 'هر ۶۰ ثانیه منطقه عوض می‌شود؛ ده ثانیه قبل به سمت منطقهٔ بعدی برو.'], en: ['The zone moves', 'It rotates every 60 s — head to the next one early.'] },
  { id: 'dom-flags', mode: 'dom', art: 'menu/mode-dom.webp', fa: ['دو پرچم کافی است', 'نگه داشتن دو پرچم از سه، بازی را می‌بَرد؛ همه با هم به یک پرچم نروید.'], en: ['Two flags win', 'Holding two of three flags wins — don\u2019t all stack on one.'] },
  { id: 'tdm-streak', mode: 'tdm', art: 'menu/mode-tdm.webp', fa: ['کیل‌استریک', 'با سه حذف پشت سر هم پهپاد UAV آزاد می‌شود و دشمن‌ها روی رادار دیده می‌شوند.'], en: ['Killstreaks', 'Three kills in a row unlock the UAV — enemies show on the radar.'] },
  { id: 'gun-game', mode: 'gungame', art: 'menu/mode-gungame.webp', fa: ['هر حذف، سلاح تازه', 'با هر حذف سلاحت عوض می‌شود؛ با تپانچه هم صبور باش.'], en: ['A new gun every kill', 'Each kill swaps your weapon — stay patient with the pistol.'] },
  { id: 'zombie', mode: 'zombie', art: 'menu/mode-zombie.webp', fa: ['موج به موج', 'زامبی‌ها هر موج بیشتر و سریع‌تر می‌شوند؛ پشت به دیوار بجنگ.'], en: ['Wave after wave', 'Each wave is bigger and faster — keep your back to a wall.'] },
  { id: 'headshot', art: 'menu/mode-training.webp', fa: ['هدشات', 'شلیک به سر آسیب بیشتری می‌زند و امتیاز بیشتری دارد.'], en: ['Headshots', 'Head hits deal more damage and score more.'] },
  { id: 'regen', art: 'menu/map-range.webp', fa: ['سلامتی پر می‌شود', 'چند ثانیه پشت پوشش بمان تا سلامتی دوباره پر شود.'], en: ['Health regenerates', 'Stay behind cover for a few seconds to heal.'] },
  { id: 'barrel', art: 'menu/map-harbor.webp', fa: ['بشکهٔ قرمز', 'بشکه‌های قرمز منفجر می‌شوند؛ دشمن‌های کنارشان را با یک گلوله بزن.'], en: ['Red barrels', 'They explode — one bullet takes out everyone nearby.'] },
  { id: 'levels', art: 'menu/map-metro.webp', fa: ['نقشه‌های چندطبقه', 'در مترو و لنج از پله‌ها بالا برو؛ از بالا دید بهتری داری.'], en: ['Multi-level maps', 'Take the stairs in Metro and Lenj — height wins fights.'] },
  { id: 'crouch', art: 'menu/map-shahrak.webp', fa: ['بنشین', 'نشستن پشت پوشش کوتاه تو را از بیشتر گلوله‌ها حفظ می‌کند.'], en: ['Crouch', 'Crouching behind low cover blocks most bullets.'] },
  { id: 'hud', art: 'menu/map-persepolis.webp', fa: ['چیدمان دکمه‌ها', 'از «تنظیمات ← ویرایش چیدمان HUD» جای دکمه‌ها را به سلیقهٔ خودت عوض کن.'], en: ['Your HUD', 'Settings → Edit HUD layout moves every button.'] },
  { id: 'fps', art: 'menu/map-lenj.webp', fa: ['گوشی داغ شد؟', 'حداکثر FPS را در تنظیمات روی ۳۰ بگذار تا باتری و دما بهتر شود.'], en: ['Phone running hot?', 'Cap FPS at 30 in Settings to save battery.'] },
];

/** Two distinct cards: one for the mode (if any), the other random; avoids the last pair shown. */
export function pickCards(mode = null, random = Math.random, avoid = []) {
  const pick = (arr) => arr[Math.floor(random() * arr.length) % arr.length];
  const fresh = (arr) => { const f = arr.filter(c => !avoid.includes(c.id)); return f.length ? f : arr; };
  // never a tip for another mode; the mode's own card even if it was shown last time
  const forMode = TIP_CARDS.filter(c => c.mode && c.mode === mode);
  const general = TIP_CARDS.filter(c => !c.mode);
  const first = forMode.length ? pick(fresh(forMode)) : pick(fresh(general));
  const second = pick(fresh(general.filter(c => c !== first)));
  return [first, second];
}

/** C16: tips never impose a minimum wait. Retained export for compatibility. */
export const LOADING_MIN_MS = { boot: 0, match: 0 };
/**
 * Shown percent: real loader progress, but never stuck at 0 — an eased timer creeps to 90 % (~8 s).
 * With `minMs` the bar also never runs ahead of a steady ramp to 98 % over that time, so a fast load
 * does not sit at 96 % for seconds while the screen is held.
 */
export function loadingPercent(real = 0, elapsedMs = 0, done = false, minMs = 0) {
  if (done) return 100;
  const t = Math.max(0, Number.isFinite(elapsedMs) ? elapsedMs : 0);
  const timer = 90 * (1 - Math.exp(-t / 3200));
  const r = Number.isFinite(real) ? Math.max(0, Math.min(1, real)) * 96 : 0;
  let p = Math.max(r, timer);
  if (minMs > 0) p = Math.min(p, Math.max(timer, 98 * Math.min(1, t / minMs)));
  return Math.max(0, Math.min(99, Math.round(p)));
}
/** v1.6.1: while the screen is held, the second tip card changes every `everyMs`. */
export function rotateTipCard(doc = globalThis.document, { lang = 'fa', random = Math.random } = {}) {
  const root = doc?.getElementById?.('loading-screen'); if (!root) return null;
  const cards = root.querySelectorAll('.tip-card'); const last = cards[cards.length - 1]; if (!last) return null;
  const shown = [...cards].map(c => c.dataset.tip);
  const pool = TIP_CARDS.filter(c => !c.mode && !shown.includes(c.id));
  if (!pool.length) return null;
  const c = pool[Math.floor(random() * pool.length) % pool.length];
  const [h, p] = lang === 'en' ? c.en : c.fa;
  last.dataset.tip = c.id;
  const img = last.querySelector('i'); if (img) img.style.backgroundImage = `url("${c.art}")`;
  const hb = last.querySelector('b'); if (hb) hb.textContent = h;
  const pp = last.querySelector('span'); if (pp) pp.textContent = p;
  last.classList.remove('tip-swap'); void last.offsetWidth; last.classList.add('tip-swap');
  return c.id;
}
const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
export const faNum = n => String(n).replace(/\d/g, d => FA_DIGITS[d]);

/**
 * Fill #loading-screen. `match` = { mapName, mapArt, modeName } when a match is loading, else null (boot art).
 * Returns the chosen card ids. Safe without a DOM (returns null).
 */
export function renderLoadingScreen(doc = globalThis.document, { lang = 'fa', match = null, mode = null, storage = globalThis.sessionStorage, random = Math.random } = {}) {
  const root = doc?.getElementById?.('loading-screen'); if (!root) return null;
  let avoid = []; try { avoid = String(storage?.getItem('rof-tipcards') || '').split(',').filter(Boolean); } catch { /* optional */ }
  const cards = pickCards(mode, random, avoid);
  try { storage?.setItem('rof-tipcards', cards.map(c => c.id).join(',')); } catch { /* optional */ }
  const en = lang === 'en';
  const skip = root.querySelector('#loading-skip-tips');
  if (skip) skip.textContent = en ? 'Hide tips' : 'رد کردن نکته‌ها';
  root.classList.add(match ? 'is-match' : 'is-boot');
  const bootArt = random() < .5 ? 'menu/loading-1.webp' : 'menu/loading-2.webp';
  // set on the element itself: a relative url() inside a CSS variable would resolve against the stylesheet's folder
  const art = root.querySelector('.loading-art');
  if (art) art.style.backgroundImage = `url("${match?.mapArt ? match.mapArt : bootArt}")`;
  const title = root.querySelector('.loading-title');
  if (title) {
    title.querySelector('small').textContent = match ? (match.modeName || '') : (en ? 'Season 0 · Beta' : 'فصل صفر، نسخه بتا');
    title.querySelector('strong').textContent = match ? (match.mapName || '') : (en ? 'RAGE OF FIGHT' : 'خشم نبرد');
  }
  const box = root.querySelector('.loading-cards');
  if (box) {
    box.textContent = '';
    for (const c of cards) {
      const [h, p] = en ? c.en : c.fa;
      const card = doc.createElement('div'); card.className = 'tip-card'; if (card.dataset) card.dataset.tip = c.id;
      const img = doc.createElement('i'); img.style.backgroundImage = `url("${c.art}")`;
      const txt = doc.createElement('div');
      const hb = doc.createElement('b'); hb.textContent = h;
      const pp = doc.createElement('span'); pp.textContent = p;
      txt.append(hb, pp); card.append(img, txt); box.append(card);
    }
  }
  return cards.map(c => c.id);
}
/** Update the bar + percent label. */
export function setLoadingPercent(doc, pct, lang = 'fa') {
  const root = doc?.getElementById?.('loading-screen'); if (!root) return;
  const bar = root.querySelector('.loading-bar i'); if (bar) bar.style.width = pct + '%';
  const lab = root.querySelector('.loading-pct'); if (lab) lab.textContent = (lang === 'en' ? pct : faNum(pct)) + (lang === 'en' ? '%' : '٪');
}

/** Hide optional reading, NOT the resource gate or progress indicator. */
export function skipLoadingTips(doc) {
  const root = doc?.getElementById?.('loading-screen'); if (!root) return false;
  const cards = root.querySelector('.loading-cards'); if (cards) cards.hidden = true;
  const button = root.querySelector('#loading-skip-tips'); if (button) button.hidden = true;
  return true;
}

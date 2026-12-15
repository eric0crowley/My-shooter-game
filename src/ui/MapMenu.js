import { mapSupportsMode } from '../maps/MapCompatibility.js';

// v0.8 map picker for the Play tab. Previews are drawn from the real collider
// data, so the thumbnail is always an accurate top-down map (no image files).

const heightColor = (h) => (h < 1.4 ? '#c9b98a' : h < 2.8 ? '#5e9bc4' : h < 5.5 ? '#3b6f93' : '#7b8790');

export function drawMapPreview(canvas, preview) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true }); if (!ctx) return;
  const S = canvas.width, H = preview.half, pad = 6, k = (S - pad * 2) / (H * 2 + 1);
  const px = (x) => pad + (x + H + .5) * k;
  ctx.fillStyle = '#0d171c'; ctx.fillRect(0, 0, S, S);
  ctx.fillStyle = preview.sand ? '#4a3f2c' : '#1f2c31'; ctx.fillRect(px(-H), px(-H), H * 2 * k, H * 2 * k);
  if (preview.water) { ctx.fillStyle = '#1d4b5c'; ctx.fillRect(0, 0, S, px(-H - .5)); }
  for (const b of preview.boxes) {
    ctx.fillStyle = heightColor(b.maxY);
    ctx.fillRect(px(b.minX), px(b.minZ), Math.max(1, (b.maxX - b.minX) * k), Math.max(1, (b.maxZ - b.minZ) * k));
  }
  // spawn hints: player south (cyan), enemy north (red)
  ctx.fillStyle = '#69e2df'; ctx.fillRect(S / 2 - 7, px(H - 3), 14, 3);
  ctx.fillStyle = '#ff5a61'; ctx.fillRect(S / 2 - 7, px(-H + 2), 14, 3);
  // bomb sites (S&D maps)
  if (preview.sites) for (const site of Object.values(preview.sites)) {
    ctx.strokeStyle = '#ff9b3d'; ctx.lineWidth = 1.5; ctx.beginPath?.(); ctx.arc?.(px(site.x), px(site.z), site.r * k, 0, Math.PI * 2); ctx.stroke?.();
    ctx.fillStyle = '#ffd08a'; ctx.font = `bold ${Math.max(9, Math.round(k * 4))}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText?.(site.name, px(site.x), px(site.z));
  }
}

/**
 * maps: [{id, name, en, desc, size}], current: id, preview(id) → {half, boxes},
 * onPick(id) is called when another map is chosen.
 */
const faDigits = n => String(n).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]);
export function renderMapPicker(container, { maps, current, preview, onPick }) {
  if (!container) return;
  container.textContent = '';
  for (const map of maps) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'map-card' + (map.id === current ? ' active' : '');
    button.dataset.map = map.id;
    button.setAttribute('aria-pressed', String(map.id === current));
    // v1.5 menu 2: artwork on top (falls back to the live top-down preview)
    const media = document.createElement('span'); media.className = 'map-media';
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 112; canvas.className = 'map-thumb';
    drawMapPreview(canvas, preview(map.id));
    media.append(canvas);
    if (map.art) {
      const img = document.createElement('img'); img.className = 'map-art'; img.alt = ''; img.loading = 'lazy'; img.decoding = 'async';
      img.addEventListener('error', () => img.remove()); img.src = map.art; media.append(img);
      button.classList.add('has-art');
    }
    const check = document.createElement('i'); check.className = 'map-check'; check.setAttribute('aria-hidden', 'true'); check.textContent = '✓';
    media.append(check);
    const text = document.createElement('span'); text.className = 'map-text';
    const title = document.createElement('strong'); title.textContent = map.name;
    const en = document.createElement('em'); en.textContent = map.en;
    const desc = document.createElement('small'); desc.textContent = map.desc;
    const state = document.createElement('b'); state.className = 'map-state';
    state.textContent = map.id === current ? 'انتخاب شده ✓' : 'انتخاب نقشه';
    text.append(title, en, desc);
    // v1.6.1: the badge sits in the art's top corner (it used to hang off the text block and got clipped)
    media.append(state);
    const count = document.createElement('i'); count.className = 'map-count'; count.setAttribute('aria-hidden', 'true');
    count.textContent = `${faDigits(maps.indexOf(map) + 1)} / ${faDigits(maps.length)}`;
    media.append(count);
    button.append(media, text);
    button.addEventListener('click', () => { if (map.id !== current) onPick(map.id); });
    container.append(button);
  }
}

/** Align within the horizontal map row after layout is ready, without scrolling the page. */
export function alignSelectedMap(grid) {
  const card = grid?.querySelector('.map-card.active:not([hidden])') || grid?.querySelector('.map-card:not([hidden])');
  if (!card || !grid.clientWidth) return false;
  grid.scrollLeft += card.getBoundingClientRect().left - grid.getBoundingClientRect().left;
  return true;
}

/** Keep the selected map unchanged, filter BR vs standard maps, disable incompatible options, and show eligibility before PLAY. */
export function updateMapCompatibility(container, maps, mode, lang = 'fa') {
  if (!container) return;
  const brMode = mode === 'br';
  const cards = Array.from(container.querySelectorAll('.map-card'));
  const visibleMaps = [];
  for (const card of cards) {
    const map = maps.find(m => m.id === card.dataset.map);
    if (!map) continue;
    const visible = brMode ? !!map.br : !map.br;
    card.hidden = !visible;
    if (card.style) card.style.display = visible ? '' : 'none';
    if (visible) visibleMaps.push({ card, map });
    const selected = card.getAttribute('aria-pressed') === 'true';
    const unsupported = !mapSupportsMode(mode, map);
    const snd = mode === 'snd';
    const brBest = brMode && !!map.br;
    const label = lang === 'en'
      ? (snd ? (unsupported ? (selected ? 'Selected · no bomb sites' : 'No bomb sites') : (selected ? 'Selected · bomb sites' : 'Bomb sites'))
        : brMode ? (brBest ? (selected ? 'Selected · BR map ✓' : 'BR map') : (selected ? 'Selected · not a BR map' : 'BR only (Qayen / Island / Alcatraz)'))
          : (selected ? 'Selected ✓' : 'Select map'))
      : (snd ? (unsupported ? (selected ? 'انتخاب‌شده · بدون سایت بمب' : 'بدون سایت بمب') : (selected ? 'انتخاب‌شده · دارای سایت بمب' : 'دارای سایت بمب'))
        : brMode ? (brBest ? (selected ? 'انتخاب‌شده · نقشهٔ بتل رویال ✓' : 'نقشهٔ بتل رویال') : (selected ? 'انتخاب‌شده · مناسب بتل رویال نیست' : 'فقط بتل رویال (قاین، جزیره، آلکاتراز)'))
          : (selected ? 'انتخاب شده ✓' : 'انتخاب نقشه'));
    const state = card.querySelector('.map-state');
    if (state) state.textContent = label;
    card.disabled = unsupported;
    card.setAttribute?.('aria-hidden', String(!visible));
    card.setAttribute?.('aria-disabled', String(unsupported));
    card.classList.toggle('map-unsupported', unsupported);
    card.classList.toggle('map-snd', snd);
    card.classList.toggle('map-br-featured', brBest);
  }
  const totalVisible = visibleMaps.length;
  visibleMaps.forEach(({ card }, idx) => {
    const count = card.querySelector?.('.map-count');
    if (count) count.textContent = `${faDigits(idx + 1)} / ${faDigits(totalVisible)}`;
  });
}

/** URL for reloading into a map: drops ?map= so the saved choice applies, keeps dev flags. */
export function reloadUrlForMap(href) {
  const url = new URL(href);
  url.searchParams.delete('map');
  return url.toString();
}

/** URL fallback preserves selection for this session if persistent storage fails. */
export function selectionUrlForMap(href, id, saved) {
  const url = new URL(reloadUrlForMap(href));
  if (!saved) url.searchParams.set('map', id);
  return url.toString();
}

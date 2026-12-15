import { buildWorld, YARD_COVER } from '../world/World.js';
import { buildHarbor } from './Harbor.js';
import { buildRange } from './Range.js';
import { rangeColliders, RANGE_HALF } from './RangeLayout.js';
import { PBRLibrary, FLAT_PBR } from '../render/PBR.js';
import { harborColliders, HARBOR_HALF } from './HarborLayout.js';
import { buildShahrak } from './Shahrak.js';
import { shahrakColliders, SHAHRAK_HALF, shahrakSurfaceAt } from './ShahrakLayout.js';
import { buildBazaar } from './Bazaar.js';
import { zoneAtFor } from './Zones.js';
import { buildPersepolis } from './Persepolis.js';
import { persepolisColliders, PERSEPOLIS_HALF, persepolisSurfaceAt, persepolisHeightAt, SITES as PERSEPOLIS_SITES } from './PersepolisLayout.js';
import { buildMetro } from './Metro.js';
import { metroColliders, METRO_HALF, metroSurfaceAt, SITES as METRO_SITES } from './MetroLayout.js';
import { buildLenj } from './Lenj.js';
import { lenjColliders, LENJ_HALF, lenjSurfaceAt, SITES as LENJ_SITES } from './LenjLayout.js';
import { buildOutpost } from './Outpost.js';
import { outpostColliders, OUTPOST_HALF, outpostSurfaceAt, SITES as OUTPOST_SITES } from './OutpostLayout.js';
import { bazaarColliders, BAZAAR_HALF, bazaarSurfaceAt, SITES as BAZAAR_SITES } from './BazaarLayout.js';
import { buildQayen } from './Qayen.js';
import { qayenColliders, QAYEN_HALF, qayenSurfaceAt, qayenHeightAt } from './QayenLayout.js';
import { buildIsland } from './Island.js';
import { islandColliders, ISLAND_HALF, islandSurfaceAt, islandHeightAt } from './IslandLayout.js';
import { buildAlcatraz } from './Alcatraz.js';
import { alcatrazColliders, ALCATRAZ_HALF, alcatrazSurfaceAt, alcatrazHeightAt } from './AlcatrazLayout.js';
import { createGrassField } from '../render/GrassField.js';
import { createAmbientMotes } from '../render/AmbientMotes.js';
import { createMoodController } from '../render/MoodWeather.js';
import { createStormWeather } from '../render/StormWeather.js';
import { attachWorldDisposer } from '../world/WorldDispose.js';

// v0.8 map registry. The map is chosen before the scene is built (menu choice
// is stored and the page reloads), so every system keeps its static colliders.
export const MAP_STORAGE_KEY = 'rof-map-v1';
export const MAPS = [
  // v1.5 menu 3: the yard belongs to the Bot-training icon — not in the map card, the vote or the saved choice
  { id: 'yard', art: 'menu/map-yard.webp', name: 'محوطهٔ تمرین', en: 'TRAINING YARD', desc: 'میدان باز با کاورهای فلزی؛ مناسب گرم کردن دست.', size: '60×60 m', trainingOnly: true },
  { id: 'range', art: 'menu/map-range.webp', name: 'میدان تیر صحرایی', en: 'DESERT RANGE', desc: 'برج دیده‌بانی وسط، خانهٔ گچی برای درگیری نزدیک، کانتینرها در شرق؛ لاستیک و کیسه‌شن.', size: '60×60 m' },
  { id: 'harbor', art: 'menu/map-harbor.webp', name: 'بندر', en: 'HARBOR', desc: 'سه مسیر: کوچه‌های کانتینری، اسکلهٔ باز زیر جرثقیل، انبار. کاور کوتاه برای سرک کشیدن.', size: '60×60 m' },
  { id: 'shahrak', art: 'menu/map-shahrak.webp', name: 'شهرک سازمانی', en: 'SHAHRAK', desc: 'نقشهٔ کوچک و سریع: دو خانهٔ روبه‌رو، اتوبوس و پیکان وسط خیابان؛ مخصوص Gun Game.', size: '44×44 m', small: true },
  { id: 'bazaar', art: 'menu/map-bazaar.webp', name: 'بازار تهران', en: 'TEHRAN BAZAAR', desc: 'سه مسیر: خیابان بلند تا میدان (A)، کوچهٔ وسط و حیاط حوض، بازار سرپوشیده تا تیمچه (B)؛ مخصوص جست‌وجو و نابودی.', size: '64×64 m', snd: true },
  { id: 'persepolis', art: 'menu/map-persepolis.webp', name: 'تخت‌جمشید', en: 'PERSEPOLIS', desc: 'ویرانه‌های پارسه: ستون‌های آپادانا (A)، دروازهٔ ملل با لاماسوها در میانه، کاخ صد ستون زیر کوه رحمت (B)؛ برای جست‌وجو و نابودی و نبرد تیمی.', size: '64×64 m', snd: true },
  { id: 'metro', art: 'menu/map-metro.webp', name: 'مترو تهران', en: 'TEHRAN METRO', desc: 'ایستگاه دوطبقهٔ دروازه دولت: سالن‌های بلیت بالا، سکوها و ریل‌ها پایین، قطار ایستاده؛ سایت A روی سکوی غربی، B در سالن شمالی بالای پله‌ها.', size: '44×64 m', snd: true, levels: 2 },
  { id: 'lenj', art: 'menu/map-lenj.webp', name: 'اسکلهٔ لنج', en: 'LENJ DOCK', desc: 'لنج‌سازی کنار خلیج فارس: لنج نیمه‌کاره وسط کارگاه با عرشهٔ قابل‌صعود، روستای بادگیردار در غرب (B کنار آب‌انبار)، بازار ماهی روی اسکله در شرق (A).', size: '60×60 m', snd: true, levels: 2 },
  { id: 'outpost', art: 'menu/map-outpost.webp', name: 'پاسگاه کویر', en: 'DESERT OUTPOST', desc: 'محوطهٔ متروکه وسط کویر: فروشگاه قدیمی وسط، کلبه‌های دوطبقه و آشیانه‌های زنگ‌زده در گوشه‌ها، دیوار بتنی و سیم‌خاردار؛ سایت A در حیاط شمال‌شرقی، B در حیاط غربی.', size: '60×60 m', snd: true },
  { id: 'qayen', art: 'menu/map-qayen.webp', name: 'شهر قاین', en: 'QAYEN CITY', desc: 'شهر تاریخی قاین (۲۴۰×۲۴۰): مسجد جامع در میانه، ارگ و قلعه در شمال، محلهٔ خشتی در غرب، بازار و جادهٔ سنتو در شرق و قنات در جنوب؛ ۵ محله و ۳ رده لوت بتل رویال.', size: '240×240 m', br: true },
  { id: 'island', art: 'menu/map-island.webp', name: 'جزیرهٔ جهان‌باز', en: 'OPEN ISLAND', desc: 'جزیرهٔ ساحلی و جنگلی (۲۸۰×۲۸۰): قلهٔ مخابراتی میانه، پایگاه رادار و آشیانه در شمال، اسکلهٔ چوبی در جنوب، روستای نخلستان در غرب و ویرانه‌های شرق؛ ۵ منطقه و ۳ رده لوت بتل رویال.', size: '280×280 m', br: true },
  { id: 'alcatraz', art: 'menu/map-alcatraz.webp', name: 'آلکاتراز', en: 'ALCATRAZ', desc: 'جزیرهٔ زندان آلکاتراز (۴۰۰×۴۰۰): زندان مرکزی سه‌طبقه با زیرزمین و حیاط هواخوری، اسکله و انبار، صنایع مدل و جدید، نیروگاه، باشگاه افسران، خانهٔ رئیس، فانوس دریایی و لاشهٔ کشتی؛ ۱۲ منطقه و ۳ رده لوت بتل رویال.', size: '400×400 m', br: true },
];
export const DEFAULT_MAP = 'range';
export const TRAINING_MAP = 'yard';
export const isMapId = id => MAPS.some(m => m.id === id);
/** Maps on the menu card / in the vote / allowed as the saved choice (everything but the training yard). */
export const MENU_MAPS = MAPS.filter(m => !m.trainingOnly);
export const isMenuMapId = id => MENU_MAPS.some(m => m.id === id);
/** Use the selected menu map in every mode; unsupported modes are checked before launch. */
export const mapForMode = (mode, menuMap) => (isMenuMapId(menuMap) ? menuMap : DEFAULT_MAP);

/** ?map=… wins (shareable / dev), then the session map (training yard), then the saved menu choice, then default. */
export function resolveMapId(search = '', storage = null, session = null) {
  const fromUrl = new URLSearchParams(search).get('map');
  if (isMapId(fromUrl)) return fromUrl;
  try { const s = session?.getItem(SESSION_MAP_KEY); if (isMapId(s)) return s; } catch { /* private mode */ }
  return savedMenuMap(storage);
}
/** The map on the menu card (a saved training yard from older builds falls back to the default). */
export function savedMenuMap(storage = null) {
  try { const saved = storage?.getItem(MAP_STORAGE_KEY); if (isMenuMapId(saved)) return saved; } catch { /* private mode */ }
  return DEFAULT_MAP;
}
export const SESSION_MAP_KEY = 'rof-session-map';
export function saveMapId(id, storage) {
  if (!isMenuMapId(id) || !storage?.setItem) return false;
  try { storage.setItem(MAP_STORAGE_KEY, id); return true; } catch { return false; }
}

/** v1.0: one PBR texture library per scene (flat materials without a renderer, e.g. tests). */
export function pbrFor(options = {}) {
  if (options.pbr) return options.pbr;
  if (!options.renderer) return FLAT_PBR;
  return new PBRLibrary({ renderer: options.renderer, assetUrl: options.assetUrl, tier: options.tier });
}

function atmosphereConfigFor(id) {
  if (id === 'island') {
    return {
      bounds: 102,
      species: 'bowed',
      windStrength: 0.16,
      mood: 'sunny',
      palette: [[0.18, 0.45, 0.15], [0.31, 0.64, 0.22]],
      isGrass: (x, z) => islandSurfaceAt(x, z) === 'grass',
      heightAt: islandHeightAt,
      motes: { color: 0xd9f29b, radius: 22, height: 4.5, windSpeed: 1.35, opacity: 0.62 },
    };
  }
  if (id === 'qayen') {
    return {
      bounds: 74,
      species: 'fescue',
      windStrength: 0.11,
      mood: 'windy',
      palette: [[0.25, 0.40, 0.15], [0.38, 0.52, 0.22]],
      isGrass: (x, z) => qayenSurfaceAt(x, z) === 'gravel' && (Math.abs(x) > 16 || Math.abs(z) > 16),
      heightAt: qayenHeightAt,
      motes: { color: 0xebd6b0, radius: 20, height: 4.0, windSpeed: 1.45, opacity: 0.50 },
    };
  }
  if (id === 'persepolis') {
    return {
      bounds: 34,
      species: 'ryegrass',
      windStrength: 0.10,
      mood: 'goldenHour',
      palette: [[0.22, 0.40, 0.16], [0.35, 0.50, 0.23]],
      isGrass: (x, z) => persepolisSurfaceAt(x, z) === 'gravel' && Math.abs(x) <= 22 && Math.abs(z) <= 24,
      heightAt: persepolisHeightAt,
      motes: { color: 0xf5e0ad, radius: 18, height: 4.0, windSpeed: 1.05, opacity: 0.55 },
    };
  }
  // W2-a: range, outpost, lenj, harbor
  if (id === 'range') {
    return {
      windStrength: 0.13,
      mood: 'sunny',
      supportedMoods: ['sunny', 'windy', 'goldenHour', 'storm'],
      motes: { color: 0xf4e3bd, radius: 18, height: 4.0, windSpeed: 1.35, opacity: 0.45 },
    };
  }
  if (id === 'outpost') {
    return {
      bounds: 29.2,
      species: 'fescue',
      bladeHeight: 0.34,
      densityScale: 0.45,
      windStrength: 0.12,
      mood: 'windy',
      supportedMoods: ['windy', 'sunny', 'goldenHour', 'storm'],
      palette: [[0.36, 0.34, 0.16], [0.54, 0.48, 0.24]],
      isGrass: (x, z) => outpostSurfaceAt(x, z) === 'gravel' && Math.abs(x) > 5.0 && (Math.abs(x) > 21.5 || Math.abs(z) > 21.5),
      motes: { color: 0xeed4a6, radius: 19, height: 3.8, windSpeed: 1.65, opacity: 0.48 },
    };
  }
  if (id === 'lenj') {
    return {
      windStrength: 0.11,
      mood: 'goldenHour',
      supportedMoods: ['goldenHour', 'sunny', 'windy', 'storm'],
      motes: { color: 0xf5deb0, radius: 19, height: 4.2, windSpeed: 1.25, opacity: 0.50 },
    };
  }
  if (id === 'harbor') {
    return {
      windStrength: 0.10,
      mood: 'calm',
      supportedMoods: ['calm', 'windy', 'storm'],
      motes: { color: 0xc8dce6, radius: 18, height: 4.0, windSpeed: 1.10, opacity: 0.42 },
    };
  }
  // W2-b: shahrak, bazaar, metro (complete coverage of all 10 active MENU_MAPS; yard remains trainingOnly baseline)
  if (id === 'shahrak') {
    return {
      windStrength: 0.09,
      mood: 'goldenHour',
      supportedMoods: ['goldenHour', 'sunny', 'calm', 'windy', 'storm'],
      motes: { color: 0xf3e4c2, radius: 17, height: 3.8, windSpeed: 0.85, opacity: 0.44 },
    };
  }
  if (id === 'bazaar') {
    return {
      windStrength: 0.08,
      mood: 'goldenHour',
      supportedMoods: ['goldenHour', 'sunny', 'calm', 'windy', 'storm'],
      motes: { color: 0xf2dab0, radius: 16, height: 3.6, windSpeed: 0.72, opacity: 0.45 },
    };
  }
  if (id === 'metro') {
    return {
      windStrength: 0.04,
      mood: 'calm',
      supportedMoods: ['calm'],
      motes: { color: 0x9c8b74, radius: 14, height: 3.2, windSpeed: 0.25, opacity: 0.10 },
    };
  }
  if (id === 'alcatraz') {
    return {
      windStrength: 0.13,
      mood: 'calm',
      supportedMoods: ['calm', 'windy', 'goldenHour', 'storm'],
      heightAt: alcatrazHeightAt,
      motes: { color: 0xc8dce6, radius: 22, height: 4.5, windSpeed: 1.30, opacity: 0.45 },
    };
  }
  return null;
}

export function buildMap(id, scene, options = {}) {
  const beforeChildren = new Set(scene?.children || []);
  const world = buildMapRaw(id, scene, options);
  world.zoneAt ??= zoneAtFor(world.id); // v1.3 zone name under the radar
  const atmoCfg = atmosphereConfigFor(world.id);
  const resolvedHeightAt = typeof options.heightAt === 'function'
    ? options.heightAt
    : (typeof world.heightAt === 'function' ? world.heightAt : atmoCfg?.heightAt);
  if (resolvedHeightAt) world.heightAt ??= resolvedHeightAt;
  if (atmoCfg) {
    const ambientMotes = (atmoCfg.motes && options.motes !== false)
      ? createAmbientMotes(scene, { tier: options.tier || 'medium', ...atmoCfg.motes })
      : null;
    if (ambientMotes) world.ambientMotes = ambientMotes;

    const grassField = (atmoCfg.species && options.grass !== false)
      ? createGrassField(scene, {
        tier: options.tier || 'medium',
        species: atmoCfg.species,
        bladeHeight: atmoCfg.bladeHeight ?? null,
        bounds: atmoCfg.bounds,
        colliders: world.colliders || [],
        isGrass: atmoCfg.isGrass,
        heightAt: resolvedHeightAt,
        palette: atmoCfg.palette,
        windStrength: atmoCfg.windStrength,
        densityScale: atmoCfg.densityScale ?? 1,
        sunDir: world.sky?.sun || null,
        tiled: world.id === 'island' || world.id === 'qayen',
        onTierChange: (nextTier) => ambientMotes?.setTier?.(nextTier),
      })
      : null;
    if (grassField) world.grassField = grassField;

    const supportsStorm = !atmoCfg.supportedMoods || atmoCfg.supportedMoods.includes('storm');
    const stormWeather = (supportsStorm && options.storm !== false)
      ? createStormWeather(scene, {
        tier: options.tier || 'medium',
        reduceMotion: options.reduceMotion === true,
        reduceFlash: options.reduceFlash === true,
        onThunder: options.onThunder || null,
      })
      : null;
    if (stormWeather) world.stormWeather = stormWeather;

    const moodController = createMoodController({
      grassField,
      ambientMotes,
      canopyWind: world.canopyWind || null,
      stormWeather,
      baseWind: atmoCfg.windStrength,
      baseTipGlow: grassField?.species?.tipGlow ?? 0.16,
      mood: options.mood || atmoCfg.mood || 'sunny',
      supportedMoods: atmoCfg.supportedMoods || null,
      scene,
      sky: options.sky || null,
      renderer: options.renderer || null,
      baseExposure: options.baseExposure ?? null,
    });
    world.mood = moodController;
    world.setMood = (nextMood, moodOpts) => {
      const ok = moodController.setMood(nextMood, moodOpts);
      if (ok) options.onMoodChange?.(nextMood);
      return ok;
    };
    const prevSetTier = world.setTier;
    world.setTier = (nextTier) => {
      prevSetTier?.(nextTier);
      grassField?.setTier?.(nextTier);
      ambientMotes?.setTier?.(nextTier);
      world.canopyWind?.setTier?.(nextTier);
      stormWeather?.setTier?.(nextTier);
    };
    world.canopyWind?.setTier?.(options.tier || 'medium');

    const prevUpdate = world.update;
    world.update = (dt, pos, extra = null) => {
      prevUpdate?.(dt, pos, extra);
      stormWeather?.update(dt, pos);
      moodController.update(dt);
      grassField?.update(dt, pos, extra);
      ambientMotes?.update(dt, pos);
    };
  } else {
    const prevSetTier = world.setTier;
    world.mood = null;
    world.setMood = () => false;
    world.setTier = (nextTier) => {
      prevSetTier?.(nextTier);
      world.grassField?.setTier?.(nextTier);
      world.ambientMotes?.setTier?.(nextTier);
      world.canopyWind?.setTier?.(nextTier);
    };
  }
  const trackedRoots = (scene?.children || []).filter((child) => !beforeChildren.has(child));
  return attachWorldDisposer(world, scene, trackedRoots);
}
function buildMapRaw(id, scene, options) {
  const pbr = pbrFor(options);
  let world;
  if (id === 'harbor') world = buildHarbor(scene, { ...options, pbr });
  else if (id === 'range') world = buildRange(scene, { ...options, pbr });
  else if (id === 'shahrak') world = buildShahrak(scene, { ...options, pbr });
  else if (id === 'bazaar') world = buildBazaar(scene, { ...options, pbr });
  else if (id === 'persepolis') world = buildPersepolis(scene, { ...options, pbr });
  else if (id === 'metro') world = buildMetro(scene, { ...options, pbr });
  else if (id === 'lenj') world = buildLenj(scene, { ...options, pbr });
  else if (id === 'outpost') world = buildOutpost(scene, { ...options, pbr });
  else if (id === 'qayen') world = buildQayen(scene, { ...options, pbr });
  else if (id === 'island') world = buildIsland(scene, { ...options, pbr });
  else if (id === 'alcatraz') world = buildAlcatraz(scene, { ...options, pbr });
  else world = { id: 'yard', mapProps: true, skyline: {}, ...buildWorld(scene, { ...options, pbr }) };
  if (world && !world.pbr && pbr !== FLAT_PBR) world.pbr = pbr;
  return world;
}

/** Top-down outline used by the menu preview: { half, boxes:[{minX..maxY}] }. */
export function mapPreview(id) {
  if (id === 'harbor') return { half: HARBOR_HALF, boxes: harborColliders(), water: true };
  if (id === 'range') return { half: RANGE_HALF, boxes: rangeColliders(), sand: true };
  if (id === 'shahrak') return { half: SHAHRAK_HALF, boxes: shahrakColliders(), street: true };
  if (id === 'bazaar') return { half: BAZAAR_HALF, boxes: bazaarColliders(), sand: true, sites: BAZAAR_SITES };
  if (id === 'persepolis') return { half: PERSEPOLIS_HALF, boxes: persepolisColliders(), sand: true, sites: PERSEPOLIS_SITES };
  if (id === 'metro') return { half: METRO_HALF, boxes: metroColliders(), street: true, sites: METRO_SITES };
  if (id === 'lenj') return { half: LENJ_HALF, boxes: lenjColliders(), sand: true, water: true, sites: LENJ_SITES };
  if (id === 'outpost') return { half: OUTPOST_HALF, boxes: outpostColliders(), sand: true, sites: OUTPOST_SITES };
  if (id === 'qayen') return { half: QAYEN_HALF, boxes: qayenColliders(), sand: true, street: true };
  if (id === 'island') return { half: ISLAND_HALF, boxes: islandColliders(), sand: true, water: true };
  if (id === 'alcatraz') return { half: ALCATRAZ_HALF, boxes: alcatrazColliders(), sand: true, water: true };
  const half = 30;
  const boxes = [
    { minX: -30.5, maxX: 30.5, minZ: -30.5, maxZ: -29.5, maxY: 6 }, { minX: -30.5, maxX: 30.5, minZ: 29.5, maxZ: 30.5, maxY: 6 },
    { minX: -30.5, maxX: -29.5, minZ: -30.5, maxZ: 30.5, maxY: 6 }, { minX: 29.5, maxX: 30.5, minZ: -30.5, maxZ: 30.5, maxY: 6 },
    ...YARD_COVER.map(([x, z, w, d, h]) => ({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, maxY: h })),
  ];
  return { half, boxes };
}

/** v1.2 position-based footstep surface (null = use the height-based default). */
export function surfaceAt(mapId, x = 0, z = 0) {
  if (mapId === 'shahrak') return shahrakSurfaceAt(x, z);
  if (mapId === 'bazaar') return bazaarSurfaceAt(x, z);
  if (mapId === 'persepolis') return persepolisSurfaceAt(x, z);
  if (mapId === 'metro') return metroSurfaceAt(x, z);
  if (mapId === 'lenj') return lenjSurfaceAt(x, z);
  if (mapId === 'outpost') return outpostSurfaceAt(x, z);
  if (mapId === 'qayen') return qayenSurfaceAt(x, z);
  if (mapId === 'island') return islandSurfaceAt(x, z);
  if (mapId === 'alcatraz') return alcatrazSurfaceAt(x, z);
  return null;
}

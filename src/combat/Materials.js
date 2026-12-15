import { persepolisSurfaceAt } from '../maps/PersepolisLayout.js';
import { metroSurfaceAt } from '../maps/MetroLayout.js';
import { levelAt as lenjLevelAt } from '../maps/LenjLayout.js';
import { qayenSurfaceAt } from '../maps/QayenLayout.js';
import { islandSurfaceAt } from '../maps/IslandLayout.js';
import { alcatrazSurfaceAt } from '../maps/AlcatrazLayout.js';
// v1.4 per-material bullet impacts. Pure: which surface a collider (or the
// ground) is made of, and how a bullet hit on it looks and sounds.
//
// Canonical impact materials: concrete, brick, stone, metal, wood, dirt,
// cloth, water, tile, glass.

const TAG_MATERIAL = {
  // Bazaar / Persepolis
  truck: 'metal', kiosk: 'metal', elec: 'metal', barrel: 'metal', cart: 'wood', crate: 'wood',
  sacks: 'cloth', carpets: 'cloth', planter: 'brick', lowwall: 'brick', basin: 'stone', pool: 'tile',
  platform: 'stone', column: 'stone', saqqa: 'tile', stair: 'stone', relief: 'stone', capital: 'stone',
  mud: 'brick', hall: 'brick', gate: 'stone', tripylon: 'stone', ashlar: 'stone', drum: 'stone', rock: 'stone',
  // Metro
  concourse: 'tile', step: 'tile', front: 'tile', pillar: 'tile', sign: 'metal', train: 'metal', turnstile: 'metal',
  booth: 'metal', bench: 'wood', vending: 'metal', bin: 'metal', mcart: 'metal', buffer: 'metal',
  // Lenj dock (v1.5)
  hull: 'wood', rail: 'wood', cabin: 'wood', scaffold: 'wood', post: 'wood', roof: 'metal', timber: 'wood', cargo: 'cloth',
  tires: 'dirt', boat: 'wood', stall: 'wood', icebox: 'metal', coral: 'stone', badgir: 'stone', cistern: 'stone', well: 'stone',
  coldstore: 'concrete', office: 'concrete', quay: 'concrete', palm: 'wood',
  // Desert outpost (v1.6.1)
  shack: 'wood', shanty: 'wood', hangar: 'metal', shed: 'metal', jersey: 'concrete', cblock: 'concrete', twall: 'concrete', cwall: 'concrete', cfence: 'concrete',
  // Shahrak
  fence: 'metal', car: 'metal', bus: 'metal', shop: 'concrete', tree: 'wood', lamp: 'metal',
  dumpster: 'metal', pallet: 'wood',
  // generic
  container: 'metal', sandbag: 'dirt', wood: 'wood', pier: 'wood', metal: 'metal', glass: 'glass',
  // G1: impact names for the newly tagged fixed cover. Existing tag mappings
  // are deliberately left unchanged so this stays a cover-tagging pass.
  concrete: 'concrete', steel: 'metal', brick: 'brick',
};

/** Material of an axis-aligned collider {minX..maxZ, maxY, minY?, tag?}. */
export function materialForBox(box, mapId = 'yard') {
  if (!box) return 'concrete';
  if (box.material) return box.material;
  if (box.tag && TAG_MATERIAL[box.tag]) return TAG_MATERIAL[box.tag];
  const w = box.maxX - box.minX, d = box.maxZ - box.minZ, h = box.maxY - (box.minY || 0);
  const short = Math.min(w, d), long = Math.max(w, d);
  // 20 ft shipping containers (single or stacked)
  if (short > 2.3 && short < 3.1 && long > 5.6 && long < 6.6 && h > 2.3 && h < 5.4) return 'metal';
  // crane legs / poles
  if (short < 1.0 && long < 1.0 && h > 4) return 'metal';
  // loose crates (1.3 m cubes, stacked)
  if (short > 1.0 && long < 1.6 && h > 1 && h < 3.9 && (box.minY || 0) < .1) return 'wood';
  // barrels
  if (long < .95 && h > .7 && h < 1.4) return 'metal';
  if (mapId === 'range' && h < 1.3 && long > 1.6) return 'dirt'; // sandbag / earth berms
  if (mapId === 'metro') return 'tile';
  if (mapId === 'lenj') return 'stone';
  if (mapId === 'bazaar' || mapId === 'persepolis') return mapId === 'persepolis' ? 'stone' : 'brick';
  return 'concrete';
}

/** Material of the ground under a hit at (x, z). */
export function materialForGround(mapId = 'yard', x = 0, z = 0) {
  if (mapId === 'range') return 'dirt';
  if (mapId === 'persepolis') return persepolisSurfaceAt(x, z) === 'gravel' ? 'dirt' : 'stone';
  if (mapId === 'metro') return metroSurfaceAt(x, z) === 'gravel' ? 'stone' : 'tile';
  if (mapId === 'harbor') return z < -29.5 ? 'water' : 'concrete';
  if (mapId === 'lenj') return lenjLevelAt(x, z) > 0 ? 'wood' : (x < -12 || x > 13 ? 'concrete' : 'dirt');
  if (mapId === 'bazaar') return z > 22 ? 'dirt' : 'stone';
  if (mapId === 'shahrak') return Math.abs(z) < 7.4 ? 'concrete' : 'dirt';
  if (mapId === 'outpost') return 'dirt';
  if (mapId === 'qayen') return qayenSurfaceAt(x, z) === 'gravel' ? 'dirt' : qayenSurfaceAt(x, z);
  if (mapId === 'island') {
    const s = islandSurfaceAt(x, z);
    return (s === 'gravel' || s === 'sand' || s === 'grass') ? 'dirt' : s;
  }
  if (mapId === 'alcatraz') {
    const s = alcatrazSurfaceAt(x, z);
    return (s === 'gravel' || s === 'sand' || s === 'grass') ? 'dirt' : s;
  }
  return 'concrete';
}

// Look of each material. Colours are linear-ish RGB 0..1.
//   sparks: bright orange points that fly fast; debris: chunks with gravity;
//   puff: soft dust cloud count + colour; hole: atlas cell (0 concrete,
//   1 metal, 2 wood, 3 soft dark spot) or -1 for none; sound: SoundEffects material.
export const IMPACT_FX = {
  concrete: { sparks: 1, debris: 4, debrisColor: [.62, .6, .56], puff: 2, puffColor: [.72, .7, .66], hole: 0, sound: 'concrete' },
  brick: { sparks: 0, debris: 5, debrisColor: [.62, .36, .24], puff: 2, puffColor: [.74, .55, .42], hole: 0, sound: 'concrete' },
  stone: { sparks: 2, debris: 4, debrisColor: [.78, .72, .6], puff: 2, puffColor: [.84, .78, .66], hole: 0, sound: 'concrete' },
  tile: { sparks: 1, debris: 4, debrisColor: [.2, .55, .62], puff: 1, puffColor: [.8, .8, .78], hole: 0, sound: 'concrete' },
  metal: { sparks: 9, debris: 0, debrisColor: [1, .8, .4], puff: 0, puffColor: [.5, .5, .5], hole: 1, sound: 'metal' },
  wood: { sparks: 0, debris: 6, debrisColor: [.62, .45, .26], puff: 1, puffColor: [.6, .5, .38], hole: 2, sound: 'wood' },
  dirt: { sparks: 0, debris: 3, debrisColor: [.6, .5, .36], puff: 4, puffColor: [.78, .66, .48], hole: 3, sound: 'dirt' },
  sand: { sparks: 0, debris: 4, debrisColor: [.84, .72, .52], puff: 4, puffColor: [.9, .79, .58], hole: 3, sound: 'dirt' },
  flesh: { sparks: 0, debris: 5, debrisColor: [.52, .05, .05], puff: 1, puffColor: [.38, .05, .05], hole: -1, sound: 'dirt' },
  cloth: { sparks: 0, debris: 3, debrisColor: [.72, .6, .42], puff: 2, puffColor: [.82, .74, .6], hole: 3, sound: 'dirt' },
  water: { sparks: 0, debris: 7, debrisColor: [.8, .9, .95], puff: 2, puffColor: [.9, .95, 1], hole: -1, sound: 'water', splash: true },
  glass: { sparks: 2, debris: 6, debrisColor: [.8, .9, .92], puff: 0, puffColor: [.9, .9, .9], hole: 0, sound: 'metal' },
};
const PENETRATION_TO_IMPACT = {
  sheetmetal: 'metal',
  steel: 'metal',
  fence: 'metal',
  plywood: 'wood',
  sandbag: 'dirt',
  rock: 'stone',
  terrain: 'dirt',
};

export const impactFx = (mat) => IMPACT_FX[PENETRATION_TO_IMPACT[mat] || mat] || IMPACT_FX.concrete;

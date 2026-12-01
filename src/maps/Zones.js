// v1.3 zone names for the label under the radar. The Bazaar has its own
// area list (BazaarLayout.bazaarZoneAt); the older maps use these rectangle
// tables [minX, maxX, minZ, maxZ, name] (point-symmetric maps list one half
// and mirror it with the "north"/"south" names). Smallest match wins.

const inside = (x, z, r) => x >= r[0] && x <= r[1] && z >= r[2] && z <= r[3];
function pick(rects, x, z) {
  let best = null, area = Infinity;
  for (const r of rects) if (inside(x, z, r)) { const a = (r[1] - r[0]) * (r[3] - r[2]); if (a < area) { area = a; best = r[4]; } }
  return best;
}
/** half: the south (z > 0, player side) rectangles; mirrored to the north with names swapped. */
function mirrored(half, swap) {
  const out = [];
  for (const r of half) {
    out.push(r);
    out.push([-r[1], -r[0], -r[3], -r[2], swap(r[4])]);
  }
  return out;
}
const ns = (name) => name.replace('جنوبی', '§').replace('شمالی', 'جنوبی').replace('§', 'شمالی')
  .replace('شرقی', '¤').replace('غربی', 'شرقی').replace('¤', 'غربی');

export const ZONES = {
  shahrak: mirrored([
    [-22, 22, 7, 22, 'حیاط جنوبی'],
    [-10, 2, 10, 17, 'خانهٔ جنوبی'],
    [-22, 22, 0, 7, 'خیابان'],
    [-5.5, 5.5, 0, 2, 'کنار اتوبوس'],
    [-22, -13, 0, 7, 'خیابان — غربی'],
  ], ns),
  harbor: mirrored([
    [-30, 30, 0, 30, 'اسکلهٔ جنوبی'],
    [14, 29.5, 10, 29.5, 'انبار جنوبی'],
    [-9, 9, 0, 4.5, 'زیر جرثقیل'],
    [-30, -9, 0, 12, 'کوچهٔ کانتینری غربی'],
    [9, 30, 0, 10, 'اسکلهٔ باز شرقی'],
  ], ns),
  range: [
    [-30, 30, -30, 30, 'میدان تیر'],
    [-3.5, 3.5, -3.5, 3.5, 'برج دیده‌بانی'],
    [-24.5, -15.5, 10, 17.5, 'خانهٔ گچی'],
    [19.5, 27.8, -1.2, 4.4, 'سایهٔ تیراندازی'],
    [-30, -24.5, 6, 30, 'لاین هدف'],
    [8, 30, -30, -6, 'کانتینرهای شرقی'],
    [-30, 30, 20, 30, 'جنوب میدان'],
    [-30, 30, -30, -20, 'شمال میدان'],
  ],
  yard: [
    [-30, 30, -30, 30, 'محوطه'],
    [-30, 30, 10, 30, 'ضلع جنوبی'],
    [-30, 30, -30, -10, 'ضلع شمالی'],
    [-8, 8, -8, 8, 'مرکز محوطه'],
  ],
};

export function zoneAtFor(mapId) {
  const rects = ZONES[mapId];
  return rects ? (x, z) => pick(rects, x, z) : null;
}

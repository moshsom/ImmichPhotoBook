// Photo arrangements as fractions of the photo area: [x, y, width, height].
const T = 1 / 3
export const TEMPLATES = {
  1: [[[0, 0, 1, 1]]],
  2: [[[0, 0, .5, 1], [.5, 0, .5, 1]], [[0, 0, .64, 1], [.64, 0, .36, 1]], [[0, 0, .36, 1], [.36, 0, .64, 1]], [[0, 0, 1, .5], [0, .5, 1, .5]], [[0, 0, 1, .62], [0, .62, 1, .38]]],
  3: [[[0, 0, .62, 1], [.62, 0, .38, .5], [.62, .5, .38, .5]], [[.38, 0, .62, 1], [0, 0, .38, .5], [0, .5, .38, .5]], [[0, 0, 1, .6], [0, .6, .5, .4], [.5, .6, .5, .4]], [[0, 0, T, 1], [T, 0, T, 1], [2 * T, 0, T, 1]], [[0, 0, 1, T], [0, T, 1, T], [0, 2 * T, 1, T]]],
  4: [[[0, 0, .5, .5], [.5, 0, .5, .5], [0, .5, .5, .5], [.5, .5, .5, .5]], [[0, 0, .66, 1], [.66, 0, .34, T], [.66, T, .34, T], [.66, 2 * T, .34, T]], [[0, 0, 1, .64], [0, .64, T, .36], [T, .64, T, .36], [2 * T, .64, T, .36]], [[0, 0, .6, .5], [.6, 0, .4, .5], [0, .5, .4, .5], [.4, .5, .6, .5]], [[0, 0, .4, .6], [.4, 0, .6, .4], [0, .6, .4, .4], [.4, .4, .6, .6]]],
  5: [[[0, 0, .5, 1], [.5, 0, .25, .5], [.75, 0, .25, .5], [.5, .5, .25, .5], [.75, .5, .25, .5]], [[0, 0, .5, .55], [.5, 0, .5, .55], [0, .55, T, .45], [T, .55, T, .45], [2 * T, .55, T, .45]], [[.27, 0, .46, 1], [0, 0, .27, .5], [0, .5, .27, .5], [.73, 0, .27, .5], [.73, .5, .27, .5]], [[0, 0, .64, .62], [.64, 0, .36, .31], [.64, .31, .36, .31], [0, .62, .4, .38], [.4, .62, .6, .38]]],
  6: [[0, 1, 2, 3, 4, 5].map(i => [i % 3 * T, i > 2 ? .5 : 0, T, .5]), [0, 1, 2, 3, 4, 5].map(i => [i % 2 * .5, Math.floor(i / 2) * T, .5, T]), [[0, 0, 2 * T, 2 * T], [2 * T, 0, T, T], [2 * T, T, T, T], [0, 2 * T, T, T], [T, 2 * T, T, T], [2 * T, 2 * T, T, T]], [[0, 0, .3, .55], [.3, 0, .4, .55], [.7, 0, .3, .55], [0, .55, .4, .45], [.4, .55, .3, .45], [.7, .55, .3, .45]]],
  9: [Array.from({ length: 9 }, (_, i) => [i % 3 * T, Math.floor(i / 3) * T, T, T])],
}
export const COUNTS = Object.keys(TEMPLATES).map(Number)
export const nearestCount = n => COUNTS.reduce((best, c) => c <= n && c > best ? c : best, 1)

/** Slots in page units with an even gap between photos. */
export function frames(zone, count, index, gap) {
  const list = TEMPLATES[count] || TEMPLATES[1]
  const g = gap / 2, area = { x: zone.x - g, y: zone.y - g, w: zone.w + gap, h: zone.h + gap }
  return list[index % list.length].map(([x, y, w, h]) => ({ x: area.x + x * area.w + g, y: area.y + y * area.h + g, w: w * area.w - gap, h: h * area.h - gap }))
}
// Loosely stacked prints: center x, center y, width, tilt.
const PILES = {
  1: [[.5, .5, .62, -2.5]], 2: [[.31, .47, .46, -5], [.69, .54, .46, 4]], 3: [[.25, .4, .4, -6], [.74, .38, .4, 5], [.5, .66, .42, -1.5]],
  4: [[.26, .3, .4, -5], [.73, .28, .4, 4], [.28, .73, .4, 3], [.74, .71, .4, -4]], 5: [[.22, .28, .34, -6], [.77, .27, .34, 5], [.21, .75, .34, 4], [.78, .74, .34, -5], [.5, .51, .38, -1.5]],
  6: [[.19, .28, .31, -5], [.5, .25, .31, 3], [.81, .29, .31, -3], [.2, .74, .31, 4], [.51, .76, .31, -4], [.81, .73, .31, 5]],
}
export const PILE_COUNTS = Object.keys(PILES).map(Number)
export function pile(zone, photos) {
  const spots = PILES[photos.length] || PILES[6]
  return photos.slice(0, spots.length).map((photo, i) => {
    const [cx, cy, size, tilt] = spots[i], ar = Math.min(1.35, Math.max(.76, photo?.ar || 1)), side = Math.min(zone.w * size, zone.h * size * 1.22)
    const w = ar >= 1 ? side : side * ar, h = ar >= 1 ? side / ar : side
    return { x: zone.x + cx * zone.w - w / 2, y: zone.y + cy * zone.h - h / 2, w, h, tilt }
  })
}

const loss = (photo, slot) => { const r = (photo.ar || 1.4) / (slot.w / slot.h); return 1 - Math.min(r, 1 / r) }
/** Best order of photos for these slots: least cropping, strongest photo in the largest slot. */
export function arrange(photos, slots) {
  const total = slots.reduce((sum, s) => sum + s.w * s.h, 0) || 1
  const cost = (photo, slot) => { const share = slot.w * slot.h / total; return loss(photo, slot) * (.4 + share) - (photo.score || 0) * share * .35 }
  let best = { cost: Infinity, order: photos }
  if (photos.length > 6) return { order: photos, cost: photos.reduce((s, p, i) => s + cost(p, slots[i]), 0) }
  const walk = (order, left, sum) => {
    if (sum - left.length * .4 >= best.cost) return
    if (!left.length) { best = { cost: sum, order }; return }
    left.forEach((p, i) => walk([...order, p], left.filter((_, j) => j !== i), sum + cost(p, slots[order.length])))
  }
  walk([], photos, 0)
  return best
}
export const cropLoss = (photos, slots) => photos.reduce((sum, p, i) => sum + loss(p, slots[i]), 0) / (photos.length || 1)

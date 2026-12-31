// Small vector drawings, made of absolute M/L/C/Z paths in a -50..50 box so that
// the browser and the PDF writer draw exactly the same thing.
const n = v => Math.round(v * 100) / 100
const at = (x, y, deg, px, py) => {
  const a = deg * Math.PI / 180
  return `${n(x + px * Math.cos(a) - py * Math.sin(a))} ${n(y + px * Math.sin(a) + py * Math.cos(a))}`
}
const K = .5523
export const ellipse = (x, y, rx, ry = rx, deg = 0) => {
  const p = (a, b) => at(x, y, deg, a, b)
  return `M${p(rx, 0)}C${p(rx, ry * K)} ${p(rx * K, ry)} ${p(0, ry)}C${p(-rx * K, ry)} ${p(-rx, ry * K)} ${p(-rx, 0)}C${p(-rx, -ry * K)} ${p(-rx * K, -ry)} ${p(0, -ry)}C${p(rx * K, -ry)} ${p(rx, -ry * K)} ${p(rx, 0)}Z`
}
const leafAt = (x, y, len, wide, deg) => {
  const p = (a, b) => at(x, y, deg, a, b)
  return `M${p(0, 0)}C${p(len * .25, -wide)} ${p(len * .7, -wide)} ${p(len, 0)}C${p(len * .7, wide)} ${p(len * .25, wide)} ${p(0, 0)}Z`
}
const petal = (x, y, len, wide, deg) => {
  const p = (a, b) => at(x, y, deg, a, b)
  return `M${p(0, 0)}C${p(len * .3, -wide * .7)} ${p(len * .75, -wide * 1.5)} ${p(len, -wide * .3)}C${p(len * 1.06, 0)} ${p(len * 1.06, 0)} ${p(len, wide * .3)}C${p(len * .75, wide * 1.5)} ${p(len * .3, wide * .7)} ${p(0, 0)}Z`
}
const line = (...points) => points.map((p, i) => (i ? 'L' : 'M') + n(p[0]) + ' ' + n(p[1])).join('')
const poly = (...points) => line(...points) + 'Z'
const ring = (count, fn, start = -90) => Array.from({ length: count }, (_, i) => fn(start + i * 360 / count)).join('')
const star = (outer, inner, points = 5) => poly(...Array.from({ length: points * 2 }, (_, i) => {
  const a = (-90 + i * 180 / points) * Math.PI / 180, r = i % 2 ? inner : outer
  return [Math.cos(a) * r, Math.sin(a) * r]
}))
const bezier = (p, t) => [0, 1].map(k => (1 - t) ** 3 * p[0][k] + 3 * (1 - t) ** 2 * t * p[1][k] + 3 * (1 - t) * t * t * p[2][k] + t ** 3 * p[3][k])
function sprig(pairs, len, wide, spread) {
  const stem = [[-46, 16], [-18, 14], [12, 6], [40, -14]]
  let leaves = ''
  for (let i = 0; i < pairs; i++) {
    const t = .16 + i * .74 / pairs, [x, y] = bezier(stem, t), [x2, y2] = bezier(stem, t + .02)
    const deg = Math.atan2(y2 - y, x2 - x) * 180 / Math.PI, size = len * (1 - t * .45)
    leaves += leafAt(x, y, size, wide * (1 - t * .4), deg - spread) + leafAt(x, y, size * .92, wide * (1 - t * .4), deg + spread)
  }
  const [x, y] = stem[3]
  return { stem: `M${stem[0].join(' ')}C${stem.slice(1).map(p => p.join(' ')).join(' ')}`, leaves: leaves + leafAt(x - 1, y + .6, len * .55, wide * .6, -36) }
}
// Colors are roles, filled in by the look: a = accent, b = second color, c = soft tint, p = paper, i = ink.
const fill = (d, color = 'a') => ({ d, fill: color })
const stroke = (d, color = 'a', width = 2) => ({ d, stroke: color, width })
const fern = sprig(6, 22, 5, 42), olive = sprig(4, 26, 9, 34)

export const MOTIFS = {
  sprig: [stroke(olive.stem, 'a', 1.6), fill(olive.leaves)],
  fern: [stroke(fern.stem, 'a', 1.4), fill(fern.leaves)],
  leaf: [fill(leafAt(-38, 26, 88, 26, -34)), stroke(line([-44, 30], [22, -14]), 'p', 1.8), stroke(line([-14, 10], [-10, -8]) + line([-14, 10], [6, 12]) + line([4, -2], [8, -17]) + line([4, -2], [20, -2]), 'p', 1.2)],
  flower: [fill(ring(6, d => petal(0, 0, 40, 13, d))), fill(ellipse(0, 0, 10), 'b')],
  daisy: [fill(ring(12, d => leafAt(0, 0, 44, 7, d))), fill(ellipse(0, 0, 12), 'b')],
  blossom: [fill(ring(5, d => ellipse(Math.cos(d * Math.PI / 180) * 21, Math.sin(d * Math.PI / 180) * 21, 18, 15, d))), stroke(ring(5, d => { const a = d * Math.PI / 180; return line([Math.cos(a) * 6, Math.sin(a) * 6], [Math.cos(a) * 19, Math.sin(a) * 19]) }), 'b', 2), fill(ellipse(0, 0, 6), 'b')],
  tulip: [stroke('M0 48C-2 30 2 14 0 0', 'b', 3), fill(leafAt(0, 46, 46, 9, -64) + leafAt(0, 46, 40, 8, -118), 'b'), fill('M-20 -36C-30 -4 -14 8 0 8C14 8 30 -4 20 -36C14 -30 10 -24 9 -18C6 -30 3 -38 0 -44C-3 -38 -6 -30 -9 -18C-10 -24 -14 -30 -20 -36Z')],
  heart: [fill('M0 40C-12 26 -44 8 -44 -16C-44 -34 -30 -42 -20 -42C-10 -42 -3 -36 0 -28C3 -36 10 -42 20 -42C30 -42 44 -34 44 -16C44 8 12 26 0 40Z')],
  star: [fill(star(46, 19))],
  sparkle: [fill('M0 -46C4 -12 12 -4 46 0C12 4 4 12 0 46C-4 12 -12 4 -46 0C-12 -4 -4 -12 0 -46Z')],
  snow: [stroke(ring(6, d => { const a = d * Math.PI / 180, p = (r, s = 0) => [Math.cos(a) * r - Math.sin(a) * s, Math.sin(a) * r + Math.cos(a) * s]; return line([0, 0], p(44)) + line(p(36, -10), p(27), p(36, 10)) + line(p(22, -7), p(15), p(22, 7)) }), 'a', 3.4)],
  sun: [fill(ellipse(0, 0, 21)), stroke(ring(12, d => { const a = d * Math.PI / 180; return line([Math.cos(a) * 29, Math.sin(a) * 29], [Math.cos(a) * 43, Math.sin(a) * 43]) }), 'a', 4.5)],
  holly: [fill('M-3 4C-10 -4 -14 2 -20 -4C-24 -10 -30 -6 -34 -12C-38 -18 -42 -18 -46 -24C-36 -28 -32 -24 -26 -28C-20 -30 -18 -24 -12 -24C-6 -22 -8 -16 -3 -14C2 -10 -4 -4 -3 4Z', 'b'), fill('M3 4C10 -4 14 2 20 -4C24 -10 30 -6 34 -12C38 -18 42 -18 46 -24C36 -28 32 -24 26 -28C20 -30 18 -24 12 -24C6 -22 8 -16 3 -14C-2 -10 4 -4 3 4Z', 'b'), fill(ellipse(-9, 10, 9) + ellipse(9, 10, 9) + ellipse(0, 24, 9))],
  tree: [fill(poly([0, -46], [18, -18], [10, -18], [26, 6], [15, 6], [33, 32], [-33, 32], [-15, 6], [-26, 6], [-10, -18], [-18, -18]), 'b'), fill(poly([-5, 32], [5, 32], [5, 44], [-5, 44])), fill(ellipse(-6, -8, 3.4) + ellipse(9, 2, 3.4) + ellipse(-12, 20, 3.4) + ellipse(12, 22, 3.4))],
  pumpkin: [fill(ellipse(-20, 8, 22, 28) + ellipse(20, 8, 22, 28)), fill(ellipse(0, 8, 19, 30)), stroke('M-10 -16C-18 -2 -18 18 -10 34M10 -16C18 -2 18 18 10 34', 'p', 1.6), fill('M-4 -20C-4 -30 -2 -36 6 -42L12 -37C6 -32 5 -28 5 -20Z', 'b')],
  umbrella: [fill('M-44 4C-42 -48 42 -48 44 4C38 -4 26 -4 22 4C16 -4 -16 -4 -22 4C-26 -4 -38 -4 -44 4Z'), stroke('M0 0L0 34C0 46 -14 46 -14 35M0 -40L0 -34', 'b', 3.4)],
  balloon: [fill('M0 22C-20 12 -30 -6 -28 -20C-26 -36 -14 -46 0 -46C14 -46 26 -36 28 -20C30 -6 20 12 0 22Z'), fill(poly([0, 20], [5, 28], [-5, 28])), stroke('M0 28C-6 36 6 40 0 49', 'i', 1.4), stroke('M-17 -20C-17 -29 -12 -35 -6 -37', 'p', 2.6)],
  cake: [fill(poly([-34, 6], [34, 6], [34, 40], [-34, 40]), 'c'), fill('M-34 4L34 4L34 16C30 24 24 24 21 17C17 25 10 25 7 17C3 25 -4 25 -7 17C-11 25 -18 25 -21 17C-24 24 -30 24 -34 16Z'), fill(poly([-3, -18], [3, -18], [3, 4], [-3, 4]), 'b'), fill('M0 -42C8 -32 7 -22 0 -22C-7 -22 -8 -32 0 -42Z'), stroke(line([-42, 42], [42, 42]), 'a', 3.4)],
  wave: [stroke('M-46 -8C-36 -22 -26 -22 -16 -8C-6 6 4 6 14 -8C24 -22 34 -22 46 -8M-46 14C-36 0 -26 0 -16 14C-6 28 4 28 14 14C24 0 34 0 46 14', 'a', 4)],
  shell: [fill('M0 34C-10 34 -14 28 -14 22C-34 10 -44 -6 -38 -20C-28 -40 28 -40 38 -20C44 -6 34 10 14 22C14 28 10 34 0 34Z'), stroke(line([0, 24], [0, -32]) + line([-5, 23], [-17, -28]) + line([5, 23], [17, -28]) + line([-9, 21], [-31, -16]) + line([9, 21], [31, -16]), 'p', 1.8)],
  dot: [fill(ellipse(0, 0, 30))],
}
export const STICKERS = ['heart', 'star', 'sparkle', 'sun', 'flower', 'daisy', 'blossom', 'tulip', 'sprig', 'fern', 'leaf', 'balloon', 'cake', 'snow', 'holly', 'tree', 'pumpkin', 'shell', 'wave', 'umbrella']
export const SEASON_MOTIFS = ['snow', 'heart', 'umbrella', 'blossom', 'tulip', 'daisy', 'sun', 'shell', 'leaf', 'pumpkin', 'fern', 'holly']

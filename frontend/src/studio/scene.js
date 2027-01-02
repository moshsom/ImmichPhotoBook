// Turns a project page into a flat list of shapes, photos and text in points (top left origin).
// SceneView draws that list on screen and backend/scene_pdf.py draws the same list in the PDF.
import { monthGrid, eventKey } from '../utils/dates.js'
import { FONTS, printable } from './fonts.js'
import { MOTIFS, SEASON_MOTIFS, ellipse } from './motifs.js'
import { SEASON_COLORS, mix, readable } from './looks.js'
import { frames, pile, PILE_COUNTS } from './collage.js'

export const SIZES = {
  'letter-tall': [612, 792], letter: [792, 612], 'a4-tall': [595.28, 841.89], a4: [841.89, 595.28],
  'tabloid-tall': [792, 1224], 'a3-tall': [841.89, 1190.55], square: [864, 864],
  '5x7': [360, 504], '7x5': [504, 360], 'a6-tall': [297.64, 419.53], a6: [419.53, 297.64],
  '8x10': [576, 720], '10x8': [720, 576], '11x14': [792, 1008], '12x18': [864, 1296], '18x12': [1296, 864], '12x12': [864, 864],
}
export const KIND_SIZES = {
  calendar: ['letter-tall', 'letter', 'tabloid-tall', 'a4-tall', 'a4', 'a3-tall', 'square'],
  card: ['5x7', '7x5', 'a6-tall', 'a6'],
  print: ['8x10', '10x8', '11x14', '12x18', '18x12', '12x12', 'a4-tall', 'a4', 'a3-tall'],
}
export const pageCount = draft => ({ calendar: 13, card: 2, print: 1 })[draft.kind]

const seeded = seed => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296 }
const cap = s => s.charAt(0).toUpperCase() + s.slice(1)
export const monthName = (language, year, month) => cap(new Intl.DateTimeFormat(language, { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(year, month, 1))))
export const weekdayNames = (language, weekStart, width = 'short') => Array.from({ length: 7 }, (_, i) =>
  new Intl.DateTimeFormat(language, { weekday: width, timeZone: 'UTC' }).format(new Date(Date.UTC(2023, 0, 1 + i + (weekStart === 'monday' ? 1 : 0)))))

/** Break text into lines that fit. Only words longer than a whole line are split. */
export function wrap(text, width, font, size, measure) {
  const lines = []
  for (const paragraph of text.split('\n')) {
    let line = ''
    for (let word of paragraph.split(' ')) {
      if (measure(line ? line + ' ' + word : word, font, size) <= width) { line = line ? line + ' ' + word : word; continue }
      if (line) { lines.push(line); line = '' }
      while (measure(word, font, size) > width && word.length > 1) {
        let cut = word.length - 1
        while (cut > 1 && measure(word.slice(0, cut), font, size) > width) cut--
        lines.push(word.slice(0, cut)); word = word.slice(cut)
      }
      line = word
    }
    lines.push(line)
  }
  return lines
}
/** Largest size at which the text fits on one line. */
const fitSize = (text, width, font, size, measure) => Math.min(size, size * width / Math.max(measure(text, font, size), .01))

export function pageLook(draft, index) {
  const look = draft.look
  if (look.decor !== 'seasons' || draft.kind !== 'calendar') return look
  const [paper, ink, accent, second] = SEASON_COLORS[index ? index - 1 : 6]
  return index ? { ...look, paper, ink, accent, second } : look
}

export function buildScene(draft, index, measure) {
  const [w, h] = SIZES[draft.size], look = pageLook(draft, index), page = draft.pages[index]
  const m = Math.min(w, h) * .05, unit = Math.min(w, h) / 612
  const nodes = [], back = [], days = [], blocked = []
  const ctx = { draft, page, index, look, w, h, m, unit, nodes, back, days, blocked, measure, warnings: [] }
  const soft = mix(look.paper, look.accent, .13)
  ctx.colors = { a: look.accent, b: look.second, c: soft, p: look.paper, i: look.ink }
  if (draft.kind === 'calendar' && index) monthPage(ctx)
  else if (draft.kind === 'card' && index) messagePage(ctx)
  else coverPage(ctx)
  const extras = overlays(ctx)
  return { w, h, paper: look.paper, nodes: [{ t: 'rect', x: 0, y: 0, w, h, fill: look.paper }, ...back, ...nodes], days, extras, warnings: ctx.warnings }
}

// ── Building blocks ──────────────────────────────────────────────────────────
function text(ctx, value, x, baseline, size, font, fill, { align = 'left', spacing = 0, opacity, rot, into } = {}) {
  if (!value) return 0
  const width = ctx.measure(value, font, size) + spacing * (value.length - 1)
  const left = align === 'center' ? x - width / 2 : align === 'right' ? x - width : x
  ;(into || ctx.nodes).push({ t: 'text', x: left, y: baseline, size, font, fill, text: value, ...(spacing ? { spacing } : {}), ...(opacity ? { opacity } : {}), ...(rot ? { rot } : {}) })
  return width
}
function motif(ctx, name, x, y, size, { deg = 0, flip = false, opacity, colors = ctx.colors, into = ctx.back } = {}) {
  for (const part of MOTIFS[name] || []) into.push({ t: 'path', d: part.d, x, y, s: size / 100, deg, flip,
    ...(part.fill ? { fill: colors[part.fill] } : { stroke: colors[part.stroke], sw: part.width }), ...(opacity ? { opacity } : {}) })
}
function photoNode(ctx, slot, i, extra = {}) {
  const photo = ctx.page.photos[i]
  ctx.nodes.push({ t: 'photo', ref: i, x: slot.x, y: slot.y, w: slot.w, h: slot.h, fill: ctx.colors.c,
    ...(photo ? { id: photo.id, ar: photo.ar, fx: photo.fx, fy: photo.fy, zoom: photo.zoom } : {}), ...extra })
}
export const usesPile = (look, page) => page.arrange === 'snaps' && PILE_COUNTS.includes(page.photos.length)

function collage(ctx, zone, edge = false) {
  const { page, look, unit } = ctx
  if (usesPile(look, page)) {
    pile(zone, page.photos).forEach((slot, i) => {
      const b = Math.min(slot.w, slot.h) * .055, foot = b * 3.2, rot = [slot.tilt, slot.x + slot.w / 2, slot.y + slot.h / 2]
      const card = { x: slot.x - b, y: slot.y - b, w: slot.w + 2 * b, h: slot.h + b + foot }
      for (const [d, o] of [[3.4, .05], [2.2, .07], [1.1, .09]]) ctx.nodes.push({ t: 'rect', x: card.x - d * unit * .4, y: card.y + d * unit, w: card.w + d * unit * .8, h: card.h, fill: '#000000', opacity: o, rot })
      ctx.nodes.push({ t: 'rect', ...card, fill: '#ffffff', rot })
      photoNode(ctx, slot, i, { rot })
    })
    return
  }
  const gap = (edge ? 5 : 8) * unit, slots = frames(zone, page.photos.length, page.template, gap)
  slots.forEach((slot, i) => {
    if (look.frame === 'print') {
      const b = 7 * unit
      ctx.nodes.push({ t: 'rect', ...slot, fill: '#ffffff', stroke: mix(look.paper, '#000000', .14), sw: .6 })
      photoNode(ctx, { x: slot.x + b, y: slot.y + b, w: slot.w - 2 * b, h: slot.h - 2 * b }, i)
      return
    }
    const arch = look.frame === 'arch' && !edge && slot.h > slot.w * 1.05
    const r = arch ? slot.w / 2 : look.frame === 'plain' || edge ? 0 : Math.min(16 * unit, slot.w * .12, slot.h * .12)
    photoNode(ctx, slot, i, arch ? { shape: 'arch' } : r ? { r } : look.frame === 'arch' && !edge ? { r: 12 * unit } : {})
  })
}

const SCATTER = { confetti: null, stars: ['sparkle', 'dot', 'dot'], hearts: ['heart'], floral: ['blossom', 'daisy', 'flower'] }
/** Small pieces in the free space around photos, title and dates. */
function scatter(ctx, names, count, sizes, opacity) {
  const { w, h, blocked, look, photoZone: z } = ctx, random = seeded(ctx.index * 7919 + 17), placed = []
  const tones = [look.accent, look.second, mix(look.accent, look.second, .5), mix(look.accent, look.paper, .45)]
  for (let tries = 0; placed.length < count && tries < count * 40; tries++) {
    const size = sizes[0] + random() * random() * (sizes[1] - sizes[0]), x = random() * w, y = random() * h, r = size * .55
    if (blocked.some(b => x + r > b.x && x - r < b.x + b.w && y + r > b.y && y - r < b.y + b.h)) continue
    // Larger pieces may peek out from behind the photos, but not vanish behind them.
    if (z && x - r * .2 > z.x && x + r * .2 < z.x + z.w && y - r * .2 > z.y && y + r * .2 < z.y + z.h) continue
    if (placed.some(p => Math.hypot(p.x - x, p.y - y) < (p.r + r) * 1.5)) continue
    placed.push({ x, y, r })
    const tone = tones[Math.floor(random() * tones.length)], deg = random() * 360
    if (names) { const name = names[Math.floor(random() * names.length)]; motif(ctx, name, x, y, name === 'dot' ? size * .32 : size, { deg: name === 'heart' ? deg / 9 - 20 : deg, opacity, colors: { ...ctx.colors, a: tone } }) }
    else if (random() < .45) ctx.back.push({ t: 'path', d: ellipse(0, 0, 50), x, y, s: size / 170, deg: 0, fill: tone })
    else ctx.back.push({ t: 'path', d: 'M-50 -13L50 -13L50 13L-50 13Z', x, y, s: size / 110, deg, fill: tone })
  }
}
function decorate(ctx, head) {
  const { look, w, h, unit, m, index, draft } = ctx, u = unit * 100
  const flank = (name, size, deg = 0) => {
    if (!head) return
    const y = head.y, d = head.half + size * .72
    if (head.cx - d - size * .4 < head.x0 || head.cx + d + size * .4 > head.x1) return
    motif(ctx, name, head.cx - d, y, size, { deg, flip: true, into: ctx.nodes }); motif(ctx, name, head.cx + d, y, size, { deg, into: ctx.nodes })
  }
  const corners = (name, size, opacity) => {
    if (!(draft.kind === 'calendar' && index)) { motif(ctx, name, size * .28, h - size * .2, size, { deg: -58, opacity }); motif(ctx, name, w - size * .28, h - size * .2, size, { deg: -58, flip: true, opacity }) }
    motif(ctx, name, size * .2, size * .3, size, { deg: 40, opacity }); motif(ctx, name, w - size * .2, size * .3, size, { deg: 40, flip: true, opacity })
  }
  if (look.decor === 'garden') { corners('sprig', 1.9 * u, .5); flank('sprig', .62 * u) }
  if (look.decor === 'floral') { flank('blossom', .3 * u); scatter(ctx, SCATTER.floral, 20, [.26 * u, .72 * u], .9) }
  if (look.decor === 'hearts') { flank('heart', .17 * u); scatter(ctx, SCATTER.hearts, 13, [.13 * u, .36 * u], .7) }
  if (look.decor === 'stars') scatter(ctx, SCATTER.stars, 60, [.06 * u, .3 * u], .85)
  if (look.decor === 'confetti') scatter(ctx, null, 90, [.1 * u, .22 * u])
  if (look.decor === 'waves') {
    for (const [i, o] of [[0, .16], [1, .22], [2, .3]]) {
      const top = h - (30 - i * 9) * unit, step = w / 6, a = 9 * unit
      let d = `M${-step + i * step / 3} ${top}`
      for (let x = -step + i * step / 3; x < w + step; x += step) d += `C${x + step * .3} ${top - a} ${x + step * .7} ${top + a} ${x + step} ${top}`
      ctx.back.push({ t: 'path', d: d + `L${w + 2 * step} ${h + 5}L${-step} ${h + 5}Z`, x: 0, y: 0, s: 1, deg: 0, fill: look.accent, opacity: o })
    }
  }
  if (look.decor === 'shapes') {
    const flip = index % 2, blob = (x, y, r, fill, opacity) => ctx.back.push({ t: 'path', d: ellipse(0, 0, 50), x: flip ? w - x : x, y, s: r / 50, deg: 0, fill, opacity })
    blob(w * .98, h * .03, 1.35 * u, look.second, .55); blob(0, h * .52, 1.1 * u, look.accent, .22); if (!(draft.kind === 'calendar' && index)) blob(w * .93, h * .98, 1.0 * u, look.accent, .3)
  }
  if (look.decor === 'festive') { flank('holly', .4 * u); scatter(ctx, ['snow', 'snow', 'sparkle'], 24, [.14 * u, .46 * u], .5) }
  if (look.decor === 'seasons') {
    const month = draft.kind === 'calendar' ? (index || 7) - 1 : 5
    const name = SEASON_MOTIFS[month]
    flank(name, .34 * u); scatter(ctx, [name], 14, [.26 * u, .66 * u], .55)
  }
}

function backdrop(ctx) {
  const { page, look, w, h } = ctx
  photoNode(ctx, { x: 0, y: 0, w, h }, 0)
  return { page, look }
}
function shade(ctx, y, height, strength) {
  // Overlapping steps make a smooth fade that needs no gradient support in the PDF.
  const steps = 26, each = 1 - (1 - strength) ** (1 / steps)
  for (let i = 0; i < steps; i++) { const top = y + height * (i / steps) ** 1.15; ctx.nodes.push({ t: 'rect', x: 0, y: top, w: ctx.w, h: ctx.h - top, fill: '#000000', opacity: each }) }
}

// ── Month page ───────────────────────────────────────────────────────────────
function monthPage(ctx) {
  const { draft, page, index, w, h, m, look, unit, measure } = ctx, wide = w / h > 1.15
  let photo, grid
  const arrange = page.arrange
  if (arrange === 'full') {
    backdrop(ctx)
    grid = wide ? { x: w * .5, y: m, w: w * .5 - m, h: h - 2 * m } : { x: m, y: h * .5, w: w - 2 * m, h: h * .5 - m }
    ctx.nodes.push({ t: 'rect', ...grid, r: look.frame === 'plain' || look.frame === 'print' ? 0 : 14 * unit, fill: look.paper, opacity: .93 })
    const pad = 16 * unit
    grid = { x: grid.x + pad, y: grid.y + pad * .7, w: grid.w - 2 * pad, h: grid.h - pad * 1.5 }
  } else {
    const edge = arrange === 'edge'
    if (wide && arrange !== 'band') {
      photo = edge ? { x: 0, y: 0, w: w * .5, h } : { x: m, y: m, w: w * .5 - m, h: h - 2 * m }
      grid = { x: w * .5 + m * .9, y: m, w: w * .5 - m * 1.9, h: h - 2 * m }
    } else {
      const share = wide ? .45 : h / w > 1.2 ? .54 : .5
      photo = edge ? { x: 0, y: 0, w, h: h * share } : { x: m, y: m, w: w - 2 * m, h: h * share - m }
      grid = { x: m, y: h * share + m * .55, w: w - 2 * m, h: h * (1 - share) - m * 1.45 }
    }
    if (look.decor === 'waves') grid.h -= 14 * unit
    collage(ctx, photo, edge)
    ctx.photoZone = photo
  }

  // Month name and year.
  const font = FONTS[look.display], upper = look.caps && !font.script, name = monthName(draft.language, draft.year, index - 1)
  const label = upper ? name.toLocaleUpperCase(draft.language) : name, centered = look.head === 'center'
  const spacing = look.display === 'josefin' && upper ? 4 * unit : 0
  const headH = Math.min(grid.h * .2, 62 * unit), want = Math.min(headH * .82, 46 * unit) * font.scale
  const size = fitSize(label, grid.w * (centered ? .62 : .72) - spacing * label.length, look.display, want, measure)
  const baseline = grid.y + headH * .72, year = String(draft.year)
  const nameW = measure(label, look.display, size) + spacing * (label.length - 1)
  if (centered) {
    text(ctx, label, w === grid.w ? w / 2 : grid.x + grid.w / 2, baseline, size, look.display, look.ink, { align: 'center', spacing })
    text(ctx, year, grid.x + grid.w, grid.y + headH * .3, 11 * unit, 'bodybold', readable(look.accent, look.paper, 4.5), { align: 'right', spacing: 1 * unit })
    ctx.blocked.push({ x: grid.x + grid.w - 40 * unit, y: grid.y, w: 44 * unit, h: headH * .5 })
  } else {
    text(ctx, label, grid.x, baseline, size, look.display, look.ink, { spacing })
    text(ctx, year, grid.x + grid.w, baseline, fitSize(year, grid.w * .2, look.display, size * .5, measure), look.display, look.accent, { align: 'right' })
  }
  const body = { x: grid.x, y: grid.y + headH, w: grid.w, h: grid.h - headH }
  drawDays(ctx, body)
  if (arrange === 'full') return
  ctx.blocked.push({ x: grid.x - 3 * unit, y: body.y - 4 * unit, w: grid.w + 6 * unit, h: body.h + 7 * unit },
    centered ? { x: grid.x + grid.w / 2 - nameW / 2 - 50 * unit, y: grid.y, w: nameW + 100 * unit, h: headH } : { x: grid.x, y: grid.y, w: grid.w, h: headH })
  decorate(ctx, centered ? { cx: grid.x + grid.w / 2, half: nameW / 2, y: baseline - size * .28 / font.scale, x0: grid.x, x1: grid.x + grid.w - 34 * unit } : null)
}

function drawDays(ctx, box) {
  const { draft, index, look, unit, measure } = ctx, month = index - 1
  const cells = monthGrid(draft.year, month, draft.week_start), rows = Math.ceil((cells.findLastIndex(Boolean) + 1) / 7)
  const headH = 17 * unit, cw = box.w / 7, ch = (box.h - headH) / rows, top = box.y + headH, style = look.grid
  const rule = mix(look.paper, look.ink, style === 'boxes' ? .55 : .2), number = Math.min(ch * .32, cw * .26, 15 * unit)
  const small = look.accent === look.paper ? look.ink : readable(look.accent, look.paper, 4.5)
  weekdayNames(draft.language, draft.week_start).forEach((name, i) => {
    const s = Math.min(8.6 * unit, cw * .2)
    const value = name.replace('.', '').toLocaleUpperCase(draft.language)
    if (style === 'open' || style === 'lines') text(ctx, value, box.x + i * cw + 3 * unit, box.y + headH * .55, s, 'bodybold', small, { spacing: .6 * unit })
    else text(ctx, value, box.x + (i + .5) * cw, box.y + headH * .55, s, 'bodybold', small, { align: 'center', spacing: .6 * unit })
  })
  if (style === 'open') ctx.nodes.push({ t: 'rect', x: box.x, y: top - .5, w: box.w, h: 1.1 * unit, fill: look.ink })
  if (style === 'lines') for (let r = 0; r <= rows; r++) ctx.nodes.push({ t: 'rect', x: box.x, y: top + r * ch, w: box.w, h: .6, fill: rule })
  if (style === 'boxes') {
    for (let r = 0; r <= rows; r++) ctx.nodes.push({ t: 'rect', x: box.x, y: top + r * ch - .5, w: box.w, h: 1, fill: rule })
    for (let c = 0; c <= 7; c++) ctx.nodes.push({ t: 'rect', x: box.x + c * cw - .5, y: top, w: 1, h: rows * ch, fill: rule })
  }
  cells.slice(0, rows * 7).forEach((day, i) => {
    if (!day) return
    const x = box.x + i % 7 * cw, y = top + Math.floor(i / 7) * ch, date = eventKey(draft.year, month, day)
    const label = printable(draft.events[date]), picture = draft.day_photos?.[date], round = picture?.round && picture, photo = round ? null : picture, g = 1.6 * unit, r = style === 'soft' ? 5 * unit : 0
    ctx.days.push({ date, day, x, y, w: cw, h: ch })
    if (style === 'soft' || label) ctx.nodes.push({ t: 'rect', x: x + g, y: y + g, w: cw - 2 * g, h: ch - 2 * g, r, fill: mix(look.paper, look.accent, label ? .24 : .07) })
    if (round) {
      // A person's face beside the number, the name underneath.
      const d = Math.min((ch - 2 * g) * (label ? .6 : .84), cw * .5)
      ctx.nodes.push({ t: 'photo', x: x + cw - g - 2.5 * unit - d, y: y + g + 2 * unit, w: d, h: d, r: d / 2, id: round.id, ar: round.ar, fx: round.fx, fy: round.fy, zoom: round.zoom || 1, fill: ctx.colors.c })
    }
    if (photo) ctx.nodes.push({ t: 'photo', x: x + g, y: y + g, w: cw - 2 * g, h: ch - 2 * g, r, id: photo.id, ar: photo.ar, fx: photo.fx, fy: photo.fy, zoom: photo.zoom || 1, fill: ctx.colors.c })
    const pad = 4 * unit, ny = y + pad + number * .8
    if (photo) ctx.nodes.push({ t: 'rect', x: x + g, y: y + g, w: measure(String(day), 'bodybold', number) + pad * 1.6, h: number * 1.25, r: Math.min(r, 3 * unit), fill: look.paper })
    text(ctx, String(day), x + pad, ny, number, label || photo ? 'bodybold' : 'body', label && !photo ? readable(look.ink, mix(look.paper, look.accent, .24), 4.5) : look.ink)
    if (!label) return
    const width = cw - 2 * pad, space = round ? (ch - 2 * g) * .4 - 3.5 * unit : photo ? ch * .42 : ch - number - pad * 1.9, names = 'body'
    let size = Math.min(8.4 * unit, space / 1.2), lines
    for (;; size -= .3) { lines = wrap(label, width, names, size, measure); if (lines.length * size * 1.12 <= space || size <= 5) break }
    const fits = Math.max(1, Math.floor(space / (size * 1.12)))
    if (lines.length > fits) { ctx.warnings.push(date); lines = lines.slice(0, fits); lines[fits - 1] = lines[fits - 1].slice(0, -1).trimEnd() + '…' }
    const block = lines.length * size * 1.12
    const start = photo || round ? y + ch - g - block - 1.5 * unit : ny + size * .55
    const ink = readable(look.ink, mix(look.paper, look.accent, .24), 4.5)
    if (photo) ctx.nodes.push({ t: 'rect', x: x + g, y: start - 1.5 * unit, w: cw - 2 * g, h: block + 3 * unit, fill: look.paper, opacity: .92 })
    lines.forEach((line, k) => text(ctx, line, x + pad, start + size * (.86 + k * 1.12), size, names, photo ? look.ink : ink))
  })
}

// ── Cover, card front and print ──────────────────────────────────────────────
function coverPage(ctx) {
  const { draft, page, look, w, h, m, unit, measure } = ctx, font = FONTS[look.display]
  const calendar = draft.kind === 'calendar', upper = look.caps && !font.script
  let title = printable(draft.title), sub = printable(draft.subtitle)
  if (calendar) [title, sub] = [String(draft.year), title]
  if (upper) title = title.toLocaleUpperCase(draft.language)
  const cx = w / 2, fits = (value, width, size, key) => fitSize(value, width, key, size, measure)
  if (page.arrange === 'full') {
    backdrop(ctx)
    if (title || sub) {
      shade(ctx, h * .48, h * .52, .72)
      const size = title ? fits(title, w - 3 * m, Math.min(h * (calendar ? .19 : .13), w * .3) * font.scale, look.display) : 0, y = h - m * 1.5
      const s = sub ? fits(sub, w - 3 * m, 19 * unit, 'body') : 0
      if (sub) text(ctx, sub, cx, y, s, 'body', '#ffffff', { align: 'center', spacing: .4 * unit })
      if (title) text(ctx, title, cx, y - (sub ? s * 1.1 + 13 * unit : 0) - (font.script ? size * .12 : 0), size, look.display, '#ffffff', { align: 'center' })
    }
    return
  }
  const edge = page.arrange === 'edge', titled = title || sub, bigTitle = titled ? Math.min(h * (calendar ? .15 : .115), w * .2) * font.scale : 0
  const size = title ? fits(title, w - 4 * m, bigTitle, look.display) : 0, s = sub ? fits(sub, w - 4 * m, 17 * unit, 'body') : 0
  const rise = title ? size * (font.cap || .71) : s * .7, drop = !title ? 0 : font.low ? size * .24 : font.script ? size * .14 : 0
  const footer = titled ? rise + drop + (sub && title ? s * 1.7 : 0) + m * 1.5 : 0
  const zone = edge ? { x: 0, y: 0, w, h: h - footer - (titled ? m * .8 : 0) } : { x: m * 1.2, y: m * 1.2, w: w - 2.4 * m, h: h - 2.4 * m - footer + (titled ? m * .3 : 0) }
  if (look.decor === 'waves' && titled) zone.h -= 18 * unit
  collage(ctx, zone, edge)
  ctx.photoZone = zone
  const y = zone.y + zone.h + m * (edge ? 1 : .85) + rise
  const titleW = title ? measure(title, look.display, size) : 0, subW = sub ? measure(sub, 'body', s) : 0
  if (title) text(ctx, title, cx, y, size, look.display, look.ink, { align: 'center' })
  if (sub) text(ctx, sub, cx, title ? y + drop + s * 1.65 : y, s, 'body', readable(look.accent, look.paper, 4.5), { align: 'center' })
  if (titled) ctx.blocked.push({ x: cx - Math.max(titleW, subW) / 2 - 10 * unit, y: zone.y + zone.h, w: Math.max(titleW, subW) + 20 * unit, h: h - zone.y - zone.h })
  decorate(ctx, title ? { cx, half: titleW / 2, y: y - size * .3 / font.scale, x0: m * .4, x1: w - m * .4 } : null)
}

function messagePage(ctx) {
  const { draft, page, look, w, h, m, unit, measure } = ctx
  const half = page.photos.length > 0, zone = { x: m * 1.4, y: m * 1.4, w: w - 2.8 * m, h: h * .5 - m * 1.4 }
  if (half) { collage(ctx, zone); ctx.photoZone = zone }
  const area = { x: m * 2.2, y: half ? h * .5 + m * .6 : m * 2, w: w - 4.4 * m, h: half ? h * .5 - m * 2.2 : h - 4 * m }
  const message = String(draft.message || '').split('\n').map(printable).join('\n').trim(), signature = printable(draft.signature), font = FONTS[look.display]
  const signSize = signature ? fitSize(signature, area.w, look.display, 24 * unit * 1.35 * font.scale, measure) : 0, space = area.h - (signature ? signSize * 1.5 : 0)
  let size = 25 * unit, lines = []
  if (message) for (;; size -= .5) { lines = wrap(message, area.w, 'body', size, measure); if (lines.length * size * 1.45 <= space || size <= 8 * unit) break }
  const fit = Math.max(1, Math.floor(space / (size * 1.45)))
  if (lines.length > fit) { ctx.warnings.push('message'); lines = lines.slice(0, fit) }
  const total = lines.length * size * 1.45 + (signature ? signSize * 1.5 : 0)
  let y = area.y + (area.h - total) / 2
  lines.forEach(line => { y += size * 1.45; text(ctx, line, w / 2, y - size * .4, size, 'body', look.ink, { align: 'center' }) })
  if (signature) text(ctx, signature, w / 2, y + signSize * 1.05, signSize, look.display, readable(look.accent, look.paper, 4.5), { align: 'center' })
  ctx.blocked.push({ ...area, x: area.x - m * .3, w: area.w + m * .6 })
  decorate(ctx, null)
}

// ── Text and stickers the person adds ────────────────────────────────────────
function overlays(ctx) {
  const { page, w, h, measure, look } = ctx, base = Math.min(w, h)
  return (page.extras || []).map(extra => {
    const cx = extra.x * w, cy = extra.y * h, size = extra.size * base, rot = extra.rot ? [extra.rot, cx, cy] : undefined
    if (extra.kind === 'sticker') {
      motif(ctx, extra.name, cx, cy, size, { deg: extra.rot || 0, into: ctx.nodes, colors: { ...ctx.colors, a: extra.color || look.accent } })
      return { id: extra.id, x: cx - size / 2, y: cy - size / 2, w: size, h: size, deg: 0 }
    }
    const value = String(extra.text || '').split('\n').map(printable).join('\n'), lines = wrap(value, w * .84, extra.font, size, measure)
    const widths = lines.map(l => measure(l, extra.font, size)), width = Math.max(size, ...widths), lh = size * 1.16, height = lh * lines.length
    const box = { x: cx - width / 2 - size * .3, y: cy - height / 2 - size * .16, w: width + size * .6, h: height + size * .32 }
    if (extra.style === 'label') ctx.nodes.push({ t: 'rect', ...box, r: size * .18, fill: extra.color === '#ffffff' ? '#1b1d1f' : '#ffffff', opacity: .88, rot })
    lines.forEach((line, i) => {
      const y = cy - height / 2 + lh * (i + .5) + size * .31
      if (extra.style === 'shadow') for (const [d, o] of [[.055, .16], [.035, .2], [.018, .24]]) text(ctx, line, cx + size * d, y + size * d, size, extra.font, '#000000', { align: 'center', opacity: o, rot })
      text(ctx, line, cx, y, size, extra.font, extra.color, { align: 'center', rot })
    })
    return { id: extra.id, ...box, deg: extra.rot || 0 }
  })
}

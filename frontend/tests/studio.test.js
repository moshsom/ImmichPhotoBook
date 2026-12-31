import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { newDraft, autoDesign, dealPhotos, layoutChoices, shufflePage, applyLook, moveYear, newExtra, OCCASIONS } from '../src/studio/auto.js'
import { buildScene, wrap, SIZES, KIND_SIZES, pageCount } from '../src/studio/scene.js'
import { LOOKS, SEASON_COLORS, lookFromWords, looksFromPalette, normalizeLook } from '../src/studio/looks.js'
import { frames, TEMPLATES, arrange } from '../src/studio/collage.js'
import { MOTIFS, STICKERS, SEASON_MOTIFS } from '../src/studio/motifs.js'
import { monthGrid } from '../src/utils/dates.js'
import { contrast } from '../src/utils/studioDesign.js'

const measure = (text, font, size) => text.length * size * .52
const pool = n => Array.from({ length: n }, (_, i) => ({ id: 'p' + i, ar: i % 3 ? 1.5 : .67, score: 1 - i / n, date: `2025-${String(i % 5 + 1).padStart(2, '0')}-10T10:00:00`, place: '', fx: .5, fy: .4 }))
const make = (kind, values = {}) => autoDesign(newDraft(kind, { pool: pool(50), title: 'The Rossi family', ...values }))

test('month grid handles leap years and both week starts', () => {
  assert.equal(monthGrid(2028, 1).filter(Boolean).length, 29)
  assert.equal(monthGrid(2027, 0, 'sunday').indexOf(1), 5)
  assert.equal(monthGrid(2027, 0, 'monday').indexOf(1), 4)
})
test('every look, size and product makes a valid page', () => {
  const colors = /^#[0-9a-f]{6}$/i
  for (const kind of ['calendar', 'card', 'print']) for (const look of [...LOOKS, ...Object.values(OCCASIONS)]) for (const size of KIND_SIZES[kind]) {
    const draft = make(kind, { look, size, events: { '2027-02-10': 'Anna’s birthday 🎂 at the lake' } })
    assert.equal(draft.pages.length, pageCount(draft))
    draft.pages.forEach((_, i) => {
      const scene = buildScene(draft, i, measure)
      for (const node of scene.nodes) {
        for (const [key, value] of Object.entries(node)) if (typeof value === 'number') assert.ok(Number.isFinite(value), `${look.name} ${key}`)
        for (const key of ['fill', 'stroke']) if (node[key]) assert.match(node[key], colors)
        if (node.t === 'rect' || node.t === 'photo') assert.ok(node.w > 0 && node.h > 0)
        if (node.t === 'path') assert.match(node.d, /^[MLCZ0-9 .e-]+$/)
        if (node.t === 'text') assert.doesNotMatch(node.text, /\p{Extended_Pictographic}/u)
      }
    })
  }
})
test('day numbers and photos stay on the page and inside their month', () => {
  for (const size of KIND_SIZES.calendar) {
    const draft = make('calendar', { size }), [w, h] = SIZES[size]
    for (let i = 1; i <= 12; i++) {
      const { days } = buildScene(draft, i, measure)
      assert.equal(days.length, new Date(Date.UTC(draft.year, i, 0)).getUTCDate())
      assert.ok(days.every(d => d.x >= 0 && d.y >= 0 && d.x + d.w <= w + .01 && d.y + d.h <= h + .01))
    }
  }
})
test('photos land in the month they were taken, without repeats when there are enough', () => {
  const pages = dealPhotos(pool(50)), ids = pages.flat().map(p => p.id)
  assert.equal(new Set(ids).size, ids.length)
  assert.ok(pages.every(p => p.length))
  const all = Object.fromEntries(pool(50).map(p => [p.id, Number(p.date.slice(5, 7)) - 1]))
  for (let m = 0; m < 5; m++) assert.ok(pages[m].every(p => all[p.id] === m))
  assert.ok(dealPhotos(pool(3)).every(p => p.length === 1))
  assert.ok(dealPhotos([]).every(p => p.length === 0))
})
test('collage slots fill the area and never overlap', () => {
  for (const [count, list] of Object.entries(TEMPLATES)) list.forEach((slots, i) => {
    assert.equal(slots.length, Number(count))
    assert.ok(Math.abs(slots.reduce((sum, [, , w, h]) => sum + w * h, 0) - 1) < 1e-9, `${count}:${i}`)
    const boxes = frames({ x: 10, y: 10, w: 400, h: 300 }, count, i, 8)
    boxes.forEach((a, x) => boxes.forEach((b, y) => x < y && assert.ok(a.x + a.w <= b.x + .01 || b.x + b.w <= a.x + .01 || a.y + a.h <= b.y + .01 || b.y + b.h <= a.y + .01)))
  })
  const { order } = arrange([{ id: 'wide', ar: 1.8 }, { id: 'tall', ar: .6 }], [{ w: 50, h: 100 }, { w: 180, h: 100 }])
  assert.deepEqual(order.map(p => p.id), ['tall', 'wide'])
})
test('looks stay readable, including generated ones', () => {
  const generated = [...looksFromPalette(['#c8a020', '#3060a0', '#a03040'], ['a', 'b', 'c']), lookFromWords('navy and gold wedding'), lookFromWords('mare, azzurro'), normalizeLook({ paper: '#ffff00', ink: '#ffff10', accent: '#ffff20', display: 'x' })]
  for (const look of [...LOOKS, ...generated, ...SEASON_COLORS.map(([paper, ink, accent]) => ({ paper, ink, accent, name: paper }))]) {
    assert.ok(contrast(look.paper, look.ink) >= 7, look.name)
    assert.ok(contrast(look.paper, look.accent) >= 2.4, look.name + ' accent')
  }
  assert.equal(lookFromWords('zzzz'), null)
  assert.deepEqual(looksFromPalette([], []), [])
})
test('stickers and season drawings exist', () => { for (const name of [...STICKERS, ...SEASON_MOTIFS]) assert.ok(MOTIFS[name]?.length, name) })
test('long words are split and nothing is lost when wrapping', () => {
  const lines = wrap('Compleanno di Massimiliano-Alessandro', 40, 'body', 8, measure)
  assert.ok(lines.every(l => measure(l, 'body', 8) <= 40))
  assert.equal(lines.join('').replace(/ /g, ''), 'CompleannodiMassimiliano-Alessandro')
})
test('shuffle and layout choices keep added text and use real photos', () => {
  const draft = make('calendar')
  draft.pages[3].extras = [newExtra('text', { text: 'Hi', font: 'body', size: .05, color: '#ffffff', style: 'plain' })]
  for (let i = 0; i < 30; i++) {
    const page = shufflePage(draft, 3)[3]
    assert.equal(page.extras.length, 1)
    assert.ok(page.photos.length && page.photos.every(p => p?.id))
  }
  assert.ok(layoutChoices(draft, 3).every(c => c.photos.length <= 9 && c.photos.every(Boolean)))
})
test('changing look keeps photos and text; changing year keeps birthdays', () => {
  const draft = make('calendar', { events: { '2028-02-29': 'Leap', '2028-05-01': 'May' }, year: 2028 })
  const there = applyLook(draft, LOOKS.find(l => l.frame === 'print')), back = applyLook(there, LOOKS[0])
  back.pages.forEach((p, i) => assert.deepEqual(new Set(p.photos.map(x => x.id)), new Set(draft.pages[i].photos.map(x => x.id))))
  assert.deepEqual(moveYear(draft, 2029).events, { '2029-02-28': 'Leap', '2029-05-01': 'May' })
})
test('the server accepts every size, look option and font the editor offers', () => {
  const model = readFileSync(new URL('../../backend/studio_project.py', import.meta.url), 'utf8')
  for (const key of [...Object.keys(SIZES), ...LOOKS.flatMap(l => [l.display, l.frame, l.grid, l.decor])]) assert.ok(model.includes(`"${key}"`), key)
})

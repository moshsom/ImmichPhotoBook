// The automatic designer: picks photos, spreads them over the pages and chooses arrangements.
import { LOOKS, normalizeLook } from './looks.js'
import { SIZES, pageCount } from './scene.js'
import { TEMPLATES, COUNTS, PILE_COUNTS, arrange, cropLoss, frames, nearestCount } from './collage.js'

const RHYTHM = [3, 1, 4, 2, 5, 3, 1, 4, 3, 2, 6, 3]
const uid = () => Math.random().toString(36).slice(2, 10)
export const newExtra = (kind, values) => ({ id: uid(), kind, x: .5, y: .3, rot: 0, ...values })
const slim = p => ({ id: p.id, ar: p.ar, fx: p.fx, fy: p.fy, zoom: 1, score: p.score })
const monthOf = p => p.date ? Number(p.date.slice(5, 7)) - 1 : -1
const time = p => p.date ? Date.parse(p.date) || 0 : 0

export function newDraft(kind, values = {}) {
  const draft = { version: 2, kind, name: '', title: '', subtitle: '', message: '', signature: '', year: new Date().getFullYear() + 1, week_start: 'sunday', language: 'en',
    palette: [], size: { calendar: 'letter-tall', card: '5x7', print: '11x14' }[kind], look: LOOKS[kind === 'calendar' ? 1 : 0], events: {}, day_photos: {}, pool: [], hidden: [], people: [], pages: [], ...values }
  return { ...draft, look: normalizeLook(draft.look), pages: draft.pages.length ? draft.pages : Array.from({ length: pageCount(draft) }, () => ({ arrange: 'inset', template: 0, photos: [], extras: [] })) }
}

/** Shape of the area photos go into, used to judge cropping. */
function zoneFor(draft, index, kind) {
  const [w, h] = SIZES[draft.size], wide = w / h > 1.15
  if (kind === 'full') return { x: 0, y: 0, w, h }
  if (index === 0) return { x: 0, y: 0, w: w * .9, h: h * (draft.kind === 'print' && !draft.title ? .9 : .7) }
  if (draft.kind === 'card') return { x: 0, y: 0, w: w * .86, h: h * .43 }
  if (wide && kind !== 'band') return { x: 0, y: 0, w: w * .46, h: h * .9 }
  return { x: 0, y: 0, w: w * .9, h: h * (wide ? .4 : .5) }
}
/** Best arrangement for these photos on this page. avoid: shapes to pass over for variety. */
export function layOut(draft, index, photos, { avoid = [], arrangeAs = 'inset' } = {}) {
  const count = photos.length || 1, zone = zoneFor(draft, index, arrangeAs)
  if (arrangeAs === 'snaps' || arrangeAs === 'full') return { arrange: arrangeAs, template: 0, photos, cost: arrangeAs === 'full' ? cropLoss(photos, [zone]) : 0 }
  const options = TEMPLATES[count].map((_, template) => {
    const slots = frames(zone, count, template, 6), { order, cost } = arrange(photos, slots)
    return { arrange: arrangeAs, template, photos: order, cost: cost + (avoid.includes(count + ':' + template) ? .22 : 0) }
  })
  return options.sort((a, b) => a.cost - b.cost)[0]
}

/** The page with these photos instead, in an arrangement that fits their number. */
export function relay(draft, index, photos) {
  const now = draft.pages[index].arrange, arrangeAs = (now === 'full' && photos.length > 1) || (now === 'snaps' && photos.length === 1) ? 'inset' : now
  const { cost, ...rest } = layOut(draft, index, photos, { arrangeAs })
  return rest
}

/** Which photos go on which month: photos taken that month first, then the best of the rest. */
export function dealPhotos(pool, months = 12) {
  const ranked = [...pool].sort((a, b) => (b.score || 0) - (a.score || 0)), used = new Set(), counts = Array(months).fill(1)
  const target = Math.min(ranked.length, RHYTHM.reduce((a, b) => a + b))
  let total = months
  for (let round = 2; round <= 6; round++) for (let i = 0; i < months; i++) if (RHYTHM[i] >= round && total < target) { counts[i]++; total++ }
  const take = (list, count) => {
    const hero = list.find(p => !used.has(p.id))
    if (!hero) return []
    const near = list.filter(p => !used.has(p.id) && p !== hero).sort((a, b) => Math.min(Math.abs(time(a) - time(hero)) / 864e5, 60) / 60 - (a.score || 0) - Math.min(Math.abs(time(b) - time(hero)) / 864e5, 60) / 60 + (b.score || 0))
    const picks = [hero, ...near.slice(0, count - 1)]
    picks.forEach(p => used.add(p.id))
    return picks
  }
  const pages = counts.map((count, i) => take(ranked.filter(p => monthOf(p) === i), count))
  pages.forEach((page, i) => { while (page.length < counts[i]) { const more = take(ranked, counts[i] - page.length); if (!more.length) break; page.push(...more) } })
  // Fewer photos than months: start again from the best ones rather than leaving a month empty.
  let next = 0
  return pages.map(page => (page.length ? page : ranked.length ? [ranked[next++ % ranked.length]] : []).slice(0, nearestCount(Math.max(page.length, 1))).map(slim))
}

export function autoDesign(draft) {
  const pool = [...draft.pool].sort((a, b) => (b.score || 0) - (a.score || 0)), look = draft.look, [w, h] = SIZES[draft.size]
  if (!pool.length) return draft
  const page = (index, photos, options) => { const { cost, ...rest } = layOut(draft, index, photos, options); return { ...rest, extras: draft.pages[index]?.extras || [] } }
  // The photo that suits a full page best: strong, and close to the page's own shape.
  const poster = pool.slice(0, 12).map(p => ({ p, v: (p.score || 0) - cropLoss([p], [{ w, h }]) })).sort((a, b) => b.v - a.v)[0].p
  const full = cropLoss([poster], [{ w, h }]) < .4
  if (draft.kind === 'print') {
    const count = nearestCount(Math.min(pool.length, 9))
    return { ...draft, pages: [page(0, pool.slice(0, count).map(slim), {})] }
  }
  const front = look.frame === 'print' && pool.length > 2 ? page(0, pool.slice(0, 3).map(slim), { arrangeAs: 'snaps' })
    : full && ['none', 'stars'].includes(look.decor) ? page(0, [slim(poster)], { arrangeAs: 'full' }) : page(0, [slim(pool[0])], {})
  if (draft.kind === 'card') return { ...draft, pages: [front, page(1, pool.slice(1, 1 + nearestCount(Math.min(3, Math.max(1, pool.length - 1)))).map(slim), {})] }
  let recent = []
  const months = dealPhotos(pool).map((photos, i) => {
    const alone = photos.length === 1 && cropLoss(photos, [{ w, h }]) < .3
    const as = look.frame === 'print' && PILE_COUNTS.includes(photos.length) && photos.length > 1 ? 'snaps' : alone && i % 2 ? 'full' : i % 4 === 3 && look.frame === 'plain' ? 'edge' : 'inset'
    const result = page(i + 1, photos, { arrangeAs: as, avoid: recent })
    recent = [...recent.slice(-3), photos.length + ':' + result.template]
    return result
  })
  return { ...draft, pages: [front, ...months] }
}

const unusedFor = (draft, index) => {
  const used = new Set(draft.pages.flatMap(p => p.photos.map(x => x?.id))), here = draft.pages[index].photos.map(p => p?.id)
  const free = draft.pool.filter(p => !used.has(p.id)), others = draft.pool.filter(p => used.has(p.id) && !here.includes(p.id))
  const close = p => (draft.kind === 'calendar' && index && monthOf(p) === index - 1 ? 1 : 0) + (p.score || 0)
  return [...free.sort((a, b) => close(b) - close(a)), ...others.sort((a, b) => close(b) - close(a))]
}
/** Good replacements for one photo: same day or month first, then unused, strong and of a similar shape. */
export function alternativesFor(draft, index, photo, limit = 6) {
  const used = new Set(draft.pages.flatMap(p => p.photos.map(x => x?.id))), here = new Set(draft.pages[index].photos.map(p => p?.id))
  const about = photo?.date ? photo : draft.pool.find(p => p.id === photo?.id), month = draft.kind === 'calendar' && index ? index - 1 : about ? monthOf(about) : -1
  const value = p => (p.score || 0) + (about?.date && p.date?.slice(0, 10) === about.date.slice(0, 10) ? .5 : 0) + (month >= 0 && monthOf(p) === month ? .5 : 0)
    + (used.has(p.id) ? 0 : .4) - Math.min(.3, Math.abs(Math.log((p.ar || 1.5) / (photo?.ar || 1.5))) * .3)
  return draft.pool.filter(p => !here.has(p.id) && p.id !== photo?.id).map(p => ({ p, v: value(p) })).sort((a, b) => b.v - a.v).slice(0, limit).map(x => x.p)
}
/** Puts a photo aside: another takes its place on every page and it is not offered again. */
export function neverUse(draft, id) {
  let next = { ...draft, pool: draft.pool.filter(p => p.id !== id), hidden: [...draft.hidden.filter(x => x !== id), id].slice(-2000), day_photos: Object.fromEntries(Object.entries(draft.day_photos).filter(([, p]) => p.id !== id)) }
  draft.pages.forEach((page, index) => page.photos.forEach((photo, slot) => {
    if (photo?.id !== id) return
    const [other] = alternativesFor(next, index, { ...photo, date: draft.pool.find(p => p.id === id)?.date }, 1)
    const photos = next.pages[index].photos.map((x, i) => i === slot ? other ? slim(other) : null : x)
    next = { ...next, pages: next.pages.map((p, i) => i === index ? { ...p, photos } : p) }
  }))
  return next
}
/** The same page with another number of photos: keeps the current ones, adds from the album. */
export function withCount(draft, index, count) {
  const now = draft.pages[index].photos.filter(Boolean)
  return now.length >= count ? now.slice(0, count) : [...now, ...unusedFor(draft, index).slice(0, count - now.length).map(slim)]
}
/** Every arrangement worth offering for a page, ready to apply. */
export function layoutChoices(draft, index) {
  const [w, h] = SIZES[draft.size], wide = w / h > 1.15, month = draft.kind === 'calendar' && index > 0, back = draft.kind === 'card' && index === 1
  const out = back ? [{ arrange: 'inset', template: 0, photos: [] }] : []
  const zones = back ? ['inset'] : month && wide ? ['inset', 'edge', 'band'] : ['inset', 'edge']
  for (const count of COUNTS) {
    const photos = withCount(draft, index, count)
    if (photos.length < count) continue
    if (count === 1 && !back) out.push({ arrange: 'full', template: 0, photos })
    for (const zone of zones) {
      if (zone !== 'inset' && count > 4) continue
      const ranked = TEMPLATES[count].map((_, template) => {
        const slots = frames(zoneFor(draft, index, zone), count, template, 6), best = arrange(photos, slots)
        return { arrange: zone, template, photos: best.order, cost: best.cost }
      }).sort((a, b) => a.cost - b.cost)
      out.push(...ranked.slice(0, zone === 'inset' ? 3 : 1).map(({ cost, ...rest }) => rest))
    }
    if (PILE_COUNTS.includes(count) && count > 1) out.push({ arrange: 'snaps', template: 0, photos })
  }
  return out
}
export const layoutKey = page => [page.arrange, page.photos.length, page.template].join(':')

/** Surprise: another good arrangement and other photos for this page. */
export function shufflePage(draft, index, random = Math.random) {
  const page = draft.pages[index], fresh = unusedFor(draft, index).slice(0, 14)
  const sizes = COUNTS.filter(c => c <= Math.min(6, fresh.length + page.photos.length) && (draft.kind !== 'card' || c <= 4))
  const count = sizes[Math.floor(random() * sizes.length)] || 1
  const picks = [...fresh.map(slim), ...page.photos.filter(Boolean)].map(p => ({ p, v: random() * .6 + (p.score || 0) })).sort((a, b) => b.v - a.v).slice(0, count).map(x => x.p)
  const next = { ...draft, pages: draft.pages.map((p, i) => i === index ? { ...p, photos: picks } : p) }
  const choices = layoutChoices(next, index).filter(c => c.photos.length === count && layoutKey(c) !== layoutKey(page) && !(c.arrange === 'full' && cropLoss(c.photos, [zoneFor(draft, index, 'full')]) > .45))
  const chosen = choices[Math.floor(random() * choices.length)] || { arrange: 'inset', template: 0, photos: picks }
  return next.pages.map((p, i) => i === index ? { ...p, ...chosen } : p)
}
/** Change the look. Snapshot looks stack the photos; leaving one returns them to a tidy arrangement. */
export function applyLook(draft, raw) {
  const look = normalizeLook(raw), next = { ...draft, look }, stacks = look.frame === 'print'
  if (stacks === (draft.look.frame === 'print')) return next
  return { ...next, pages: draft.pages.map((page, i) => {
    const photos = page.photos.filter(Boolean)
    if (stacks && photos.length > 1 && photos.length <= 6 && page.arrange !== 'full') return { ...page, photos, arrange: 'snaps', template: 0 }
    if (!stacks && page.arrange === 'snaps') { const { cost, ...rest } = layOut(next, i, photos); return { ...page, ...rest } }
    return page
  }) }
}
/** Birthdays keep their day when the calendar moves to another year. */
export function moveYear(draft, year) {
  const shift = map => Object.fromEntries(Object.entries(map).map(([date, value]) => [year + (date.slice(5) === '02-29' && !(year % 4 === 0 && (year % 100 || year % 400 === 0)) ? '-02-28' : date.slice(4)), value]))
  return { ...draft, year, events: shift(draft.events), day_photos: shift(draft.day_photos) }
}
export const OCCASIONS = {
  christmas: { ...LOOKS[0], name: 'Christmas', paper: '#f4f7f2', ink: '#17351f', accent: '#b3262e', second: '#2f7547', display: 'youngserif', decor: 'festive', head: 'center' },
  birthday: LOOKS[5], thanks: LOOKS[2], love: LOOKS[4], baby: { ...LOOKS[10], name: 'Baby', paper: '#eef6fb', ink: '#23405a', accent: '#5aa0c8', second: '#f3c04b', display: 'fredoka' },
  wedding: { ...LOOKS[8], name: 'Wedding', paper: '#fbfbf9', ink: '#2a2a28', accent: '#8a7440', second: '#c9b98e', decor: 'garden' }, note: LOOKS[0],
}
export { slim }

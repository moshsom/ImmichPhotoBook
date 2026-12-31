import { getPageDims, marginsForPage, slotRect } from './pageGeometry.js'

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n))
const validAspect = n => Number.isFinite(n) && n > 0
const rounded = n => Math.round(n * 1000000) / 1000000

// Never repurpose text, maps, empty placeholders, cover or divider pages.
export function canSuggestLayouts(page) {
  return Boolean(page && !page._album_cover && !page._album_divider && page.items?.length >= 1 &&
    page.items.length <= 8 && page.items.every(({slot, item}) =>
      item?.type === 'photo' && item.asset_id && (!slot?.slot_type || slot.slot_type === 'photo')))
}

function compositions(n, limit = 4) {
  if (n === 0) return [[]]
  return Array.from({length: Math.min(n, limit)}, (_, i) => i + 1)
    .flatMap(k => compositions(n - k, limit).map(rest => [k, ...rest]))
}

function partition(weights, total = 100) {
  const sum = weights.reduce((a, b) => a + b, 0)
  let edge = 0
  return weights.map((weight, i) => {
    const next = i === weights.length - 1 ? total : edge + total * weight / sum
    const part = [edge, next - edge]
    edge = next
    return part
  })
}

// A justified row assigns more width to broad images, and more height
// to rows whose images are mostly portrait. Columns use the transposed rule.
function tiled(groups, aspects, transpose = false, uniform = false, hero = false) {
  let cursor = 0
  const weights = groups.map(count => {
    const row = aspects.slice(cursor, cursor += count)
    return row.map(a => uniform ? 1 : clamp(transpose ? 1/a : a, 0.45, 2.8))
  })
  const heights = weights.map(row => uniform ? 1 : clamp(1 / row.reduce((a,b)=>a+b,0), 0.17, 1.8))
  if (hero) {
    const remaining = heights.slice(1).reduce((a,b)=>a+b,0)
    heights[0] = remaining * 1.25
  }
  return partition(heights).flatMap(([y,h], i) => partition(weights[i]).map(([x,w]) =>
    transpose ? {x:y,y:x,w:h,h:w} : {x,y,w,h}))
}

function inset(slots, amount) {
  return slots.map(({x,y,w,h}) => ({x: amount+x*(1-amount/50), y: amount+y*(1-amount/50),
    w:w*(1-amount/50), h:h*(1-amount/50)}))
}

export function suggestEditorialLayouts(page, photoAspects = {}, profile = {}, pageNum) {
  if (!canSuggestLayouts(page)) return []
  const [pw, ph] = getPageDims(profile)
  const m = marginsForPage(profile, pageNum)
  const uw = pw-m.ml-m.mr, uh = ph-m.mt-m.mb
  if (uw <= 0 || uh <= 0) return []
  const aspects = page.items.map(({item}) => {
    const a = photoAspects[item.asset_id]
    return validAspect(a) ? a : null
  })
  const known = aspects.filter(validAspect).length
  const estimate = aspects.map(a => a ?? 1)
  const n = estimate.length
  const candidates = []
  function add(style, slots) {
    slots = slots.map(slot => Object.fromEntries(Object.entries(slot).map(([k,v])=>[k,rounded(v)])))
    const rects = slots.map(s => slotRect(s,pw,ph,profile,1,pageNum))
    if (rects.some(r => r.w < 12 || r.h < 12 || !Number.isFinite(r.w+r.h))) return
    const fit = rects.reduce((acc,r,i) => {
      const ratio = r.w/r.h / estimate[i]
      return acc + Math.min(ratio,1/ratio)
    },0)/n
    const areas = rects.map(r=>r.w*r.h)
    // A high-fit but unusably tiny photo should not win a suggestion.
    const sizePenalty = Math.max(0, 0.34 - Math.min(...areas)/(uw*uh/n))
    candidates.push({style,slots,fit,known,score:fit-sizePenalty*0.6})
  }
  if (n === 1) {
    add('full', [{x:0,y:0,w:100,h:100}])
    // Center the image with an intentional border, close to its native ratio.
    const ratio = estimate[0] / (uw/uh)
    const w = Math.min(86,86*ratio), h = Math.min(86,86/ratio)
    add('gallery', [{x:(100-w)/2,y:(100-h)/2,w,h}])
  } else {
    for (const groups of compositions(n).filter(g=>g.length<=4)) {
      for (const transpose of [false,true]) {
        const slots = tiled(groups,estimate,transpose)
        add(transpose?'columns':'rows',slots)
        add('grid',tiled(groups,estimate,transpose,true))
        add('gallery',inset(slots,7))
        if (groups.length > 1 && groups[0]===1 && n>=3)
          add('hero',tiled(groups,estimate,transpose,false,true))
      }
    }
  }
  // At most one option per editorial style, and no duplicate geometries.
  const seen = new Set(), styles = new Set()
  return candidates.sort((a,b)=>b.score-a.score).filter(candidate=>{
    const key = JSON.stringify(candidate.slots)
    if (seen.has(key) || styles.has(candidate.style)) return false
    seen.add(key); styles.add(candidate.style); return true
  })
}

export function applyEditorialLayout(page, candidate) {
  if (!canSuggestLayouts(page) || candidate?.slots?.length !== page.items.length) return page
  const slots = candidate.slots.map(s=>({...s}))
  return {...page, page_type_id:'custom', page_type:{id:'custom',label:'Custom',slots},
    items:page.items.map((entry,i)=>({...entry,slot:slots[i]}))}
}

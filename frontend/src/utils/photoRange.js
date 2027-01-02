const pad = n => String(n).padStart(2, '0')
const key = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

/** 'recent' is the last twelve months, 'any' is everything, otherwise a year. */
export function rangeOf(when, now = new Date()) {
  if (when === 'any') return {}
  if (when !== 'recent') return { first: `${when}-01-01`, last: `${when}-12-31` }
  return { first: key(new Date(now.getFullYear() - 1, now.getMonth(), now.getDate() + 1)), last: key(now) }
}
export const recentYears = (count = 6, now = new Date()) => Array.from({ length: count }, (_, i) => String(now.getFullYear() - i))
/** Names as they are printed on a cover. Long lists are left for the owner to word. */
export const coverNames = names => { const text = names.join(' & '); return names.length <= 3 && text.length <= 40 ? text : '' }

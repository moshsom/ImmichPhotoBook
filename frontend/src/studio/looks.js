import { contrast } from '../utils/studioDesign.js'
import { DISPLAY_FONTS } from './fonts.js'

export const FRAMES = ['plain', 'round', 'arch', 'print']
export const GRIDS = ['open', 'lines', 'boxes', 'soft']
export const DECOR = ['none', 'garden', 'floral', 'hearts', 'stars', 'confetti', 'seasons', 'waves', 'shapes', 'festive']
const look = (name, paper, ink, accent, second, display, frame, grid, decor, head = 'left', caps = false) => ({ name, paper, ink, accent, second, display, frame, grid, decor, head, caps })

export const LOOKS = [
  look('Gallery', '#ffffff', '#1b1d1f', '#2f5f8a', '#c8a24a', 'gloock', 'plain', 'open', 'none'),
  look('Seasons', '#ffffff', '#23302c', '#2f7d6b', '#e0a43a', 'youngserif', 'round', 'soft', 'seasons', 'center'),
  look('Garden', '#f2f6ee', '#24382b', '#4f7a56', '#d98f87', 'cormorant', 'arch', 'open', 'garden', 'center'),
  look('Bloom', '#fdf3f4', '#4b2338', '#c04f74', '#e8ab3f', 'cormorant', 'round', 'soft', 'floral', 'center'),
  look('Love letter', '#fff9f8', '#571c2b', '#b3283f', '#e79aa0', 'vibes', 'plain', 'lines', 'hearts', 'center'),
  look('Party', '#ffffff', '#23235b', '#e23f6d', '#ffb81f', 'fredoka', 'round', 'soft', 'confetti', 'center'),
  look('Snapshots', '#e9eef1', '#27343d', '#d0572f', '#e8b54a', 'caveat', 'print', 'open', 'none'),
  look('Poster', '#f6c945', '#17130a', '#c2371f', '#ffffff', 'bebas', 'plain', 'boxes', 'none', 'left', true),
  look('Midnight', '#141d35', '#f3ecdc', '#e6bd68', '#7d93c9', 'italiana', 'plain', 'lines', 'stars', 'center'),
  look('Seaside', '#e8f3f6', '#123d4c', '#1e7f98', '#e8916b', 'josefin', 'round', 'open', 'waves', 'left', true),
  look('Studio', '#eceafb', '#271d57', '#5b46c9', '#f08a5d', 'bodybold', 'round', 'soft', 'shapes'),
]
/** One color story per month for looks that follow the year: [paper, ink, accent, second]. */
export const SEASON_COLORS = [
  ['#eef4f9', '#1d3448', '#4681ab', '#9dbdd4'], ['#fdf0f2', '#4f1d2e', '#cc4563', '#f0a3b0'], ['#eff4f3', '#1f3a3c', '#3c8286', '#e5b04c'],
  ['#fcf1f5', '#472539', '#d0668f', '#8aa65a'], ['#f2f7ec', '#263d22', '#d65a4a', '#6f9d4d'], ['#fff9e6', '#3f3312', '#c98500', '#7ea35b'],
  ['#fff4dd', '#43290e', '#e08a00', '#3b93ad'], ['#e8f5f7', '#123c47', '#1f8aa3', '#ef9268'], ['#fbf2e7', '#46290f', '#bd6420', '#d9a441'],
  ['#fdf0e2', '#432310', '#d86a1b', '#6d7f3a'], ['#f3f1e8', '#383018', '#7d7431', '#b4622f'], ['#f1f6f1', '#17351f', '#b92f35', '#2f7547'],
]

const HEX = /^#[0-9a-f]{6}$/i
const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
const hex = channels => '#' + channels.map(v => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')
export const mix = (a, b, amount) => { const x = rgb(a), y = rgb(b); return hex(x.map((v, i) => v + (y[i] - v) * amount)) }
/** Move a color toward black or white until it can be read on the paper. */
export function readable(color, paper, ratio) {
  const target = contrast(paper, '#000000') > contrast(paper, '#ffffff') ? '#000000' : '#ffffff'
  for (let i = 0; i <= 10; i++) { const c = mix(color, target, i / 10); if (contrast(c, paper) >= ratio) return c }
  return target
}
export function normalizeLook(raw) {
  const base = LOOKS[0], pick = (list, value, fallback) => list.includes(value) ? value : fallback
  if (!raw || typeof raw !== 'object') return base
  const paper = HEX.test(raw.paper) ? raw.paper : base.paper
  const color = (key, ratio) => readable(HEX.test(raw[key]) ? raw[key] : base[key], paper, ratio)
  return {
    name: String(raw.name || 'Custom').trim().slice(0, 60) || 'Custom', paper, ink: color('ink', 7), accent: color('accent', 3),
    second: HEX.test(raw.second) ? raw.second : base.second, display: pick(DISPLAY_FONTS, raw.display, base.display),
    frame: pick(FRAMES, raw.frame, 'plain'), grid: pick(GRIDS, raw.grid, 'open'), decor: pick(DECOR, raw.decor, 'none'),
    head: raw.head === 'center' ? 'center' : 'left', caps: raw.caps === true,
  }
}
/** Three looks built from the colors that stand out in the person's own photos. */
export function looksFromPalette(palette, names) {
  const colors = (palette || []).filter(c => HEX.test(c))
  if (!colors.length) return []
  const [a, b = a, c = b] = colors
  return [
    { ...LOOKS[0], accent: a, second: b, paper: mix(a, '#ffffff', .93), ink: mix(a, '#000000', .78), display: 'gloock' },
    { ...LOOKS[2], accent: b, second: a, paper: mix(b, '#ffffff', .88), ink: mix(b, '#000000', .76), display: 'cormorant', decor: 'garden' },
    { ...LOOKS[8], accent: mix(c, '#ffffff', .45), second: a, paper: mix(a, '#000000', .74), ink: '#f6f3ec', display: 'italiana', decor: 'none' },
  ].map((l, i) => normalizeLook({ ...l, name: names[i] }))
}

// Works without an AI model: reads the description for familiar themes and colors, in English and Italian.
const IDEAS = [
  [/christmas|xmas|natal|holiday|feste/i, { paper: '#f4f7f2', ink: '#17351f', accent: '#b3262e', second: '#2f7547', display: 'youngserif', decor: 'festive', head: 'center' }],
  [/beach|sea|ocean|coast|nautic|surf|mare|spiaggia|lake|lago/i, LOOKS[9]],
  [/wedding|matrimon|elegan|classic|formal|anniver/i, { ...LOOKS[8], paper: '#fbfaf7', ink: '#2c2a26', accent: '#8c7336', second: '#cdbb8a', decor: 'garden' }],
  [/kid|child|baby|bambin|party|festa|birthday|complean|fun|playful|allegr|rainbow|arcobaleno/i, LOOKS[5]],
  [/flower|floral|fior|bloom|spring|primavera|cottage/i, LOOKS[3]],
  [/garden|botanic|forest|bosco|nature|natura|leaf|leaves|foglie|giardin|boho/i, LOOKS[2]],
  [/love|romantic|romantico|amore|valentin|heart|cuor/i, LOOKS[4]],
  [/night|star|moon|space|notte|stell|luna|luxur|lusso/i, LOOKS[8]],
  [/vintage|retro|film|polaroid|scrapbook|snapshot|handwrit|scritto a mano/i, LOOKS[6]],
  [/bold|poster|graphic|sport|loud|forte|pop\b/i, LOOKS[7]],
  [/season|stagion/i, LOOKS[1]],
  [/minimal|clean|simple|modern|gallery|semplice|pulito|moderno/i, LOOKS[0]],
]
const COLOR_WORDS = [[/navy|blu notte/i, '#1f3560'], [/teal|petrolio/i, '#14747c'], [/blue|azzurr|\bblu\b/i, '#2f6db3'], [/sage|salvia/i, '#6f8f72'], [/green|verde/i, '#2f7a4d'], [/blush|pink|rosa/i, '#d0628a'], [/burgundy|wine|bordeaux/i, '#7d2140'], [/red|ross/i, '#c0302f'], [/orange|arancio/i, '#d9701c'], [/yellow|giall/i, '#e0a800'], [/gold|oro\b/i, '#b08a35'], [/purple|lavender|viola|lavanda/i, '#7657b8'], [/brown|marrone|chocolate/i, '#80502f'], [/black|nero/i, '#1c1c1e'], [/gr[ae]y|grigi/i, '#66707a']]
export function lookFromWords(text) {
  const idea = IDEAS.find(([re]) => re.test(text))?.[1]
  const colors = COLOR_WORDS.filter(([re]) => re.test(text)).map(([, c]) => c)
  if (!idea && !colors.length) return null
  let next = { ...LOOKS[0], ...idea }
  if (colors.length) next = { ...next, accent: colors[0], second: colors[1] || next.second, paper: mix(colors[0], '#ffffff', .91), ink: mix(colors[0], '#000000', .72), ...(next.decor === 'seasons' ? { decor: 'floral' } : {}) }
  if (/dark|scuro|night|notte/i.test(text)) next = { ...next, paper: mix(next.accent, '#000000', .78), ink: '#f6f1e6', accent: mix(next.accent, '#ffffff', .4) }
  const name = text.trim().replace(/\s+/g, ' ')
  return normalizeLook({ ...next, name: name[0].toUpperCase() + name.slice(1, 40) })
}

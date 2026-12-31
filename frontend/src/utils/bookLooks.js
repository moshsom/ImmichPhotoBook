// Turns a studio look into a whole designed book: cover, spine, section pages, paper and captions.
import { applyBookStyle, normalizeTheme, proposeDesign } from './studioDesign.js'
import { LOOKS, normalizeLook, readable } from '../studio/looks.js'
import { FONTS } from '../studio/fonts.js'
import { MOTIFS } from '../studio/motifs.js'

const SANS = ['bebas', 'fredoka', 'josefin', 'bodybold']
const ORNAMENT = { garden: 'sprig', floral: 'blossom', hearts: 'heart', stars: 'sparkle', confetti: 'star', festive: 'holly', seasons: 'sun', waves: 'shell' }
const TO_EDGE = ['bebas', 'josefin', 'bodybold']

export function bookTheme(raw) {
  const look = normalizeLook(raw)
  return normalizeTheme({
    ...look, font: SANS.includes(look.display) ? 'sans' : 'serif', align: look.head, italic: false,
    preferred_layout: { bebas: 'hero', gloock: 'gallery', fredoka: 'grid' }[look.display] || 'adaptive',
  })
}
export const BOOK_THEMES = LOOKS.filter(look => look.decor !== 'seasons').map(bookTheme)

function ornament(theme, y) {
  const name = ORNAMENT[theme.decor]
  if (!name) return null
  const colors = { a: theme.accent, b: theme.second, c: theme.accent, p: theme.paper, i: theme.ink }
  return { id: 'e_art', type: 'art', enabled: true, x: 50, y, w: name === 'sprig' ? 7 : 4, opacity: 100,
    parts: MOTIFS[name].map(part => ({ d: part.d, ...(part.fill ? { fill: colors[part.fill] } : {}), ...(part.stroke ? { stroke: colors[part.stroke], width: part.width } : {}) })) }
}
function face(theme, elements, y) {
  const art = y && ornament(theme, y)
  const all = art ? [...elements, art] : elements
  const lines = y && !art ? [{ id: 'l1', orientation: 'h', x: 50, y, length: 9, thickness: 2, color: theme.accent, opacity: 100 }] : []
  return { bg: theme.paper, elements: all, lines, layer_order: [...all, ...lines].map(x => x.id) }
}
const text = (theme, id, type, y, size, display = false, extra = {}) => {
  const font = display ? theme.display : 'body'
  return { id, type, enabled: true, x: 50, y, font, font_size: size * (display ? FONTS[theme.display].scale : 1), align: 'center', opacity: 100,
    color: display ? theme.ink : readable(theme.accent, theme.paper, 4.5), ...(display && theme.caps ? { caps: true } : {}), ...extra }
}
const picture = (box, photo) => ({ id: 'e_photo', type: 'photo', enabled: true, opacity: 100, ...box,
  ...(photo?.id ? { photo_id: photo.id, photo_zoom: photo.zoom || 1, photo_pan_x: Math.round(50 - (photo.fx ?? .5) * 100), photo_pan_y: Math.round(50 - (photo.fy ?? .5) * 100) } : {}) })

export function bookCover(theme, photo) {
  const edge = TO_EDGE.includes(theme.display)
  const front = face(theme, [
    ...(photo?.id ? [picture(edge ? { x: 50, y: 35, w: 100, h: 70 } : { x: 50, y: 38.5, w: 86, h: 63 }, photo)] : []),
    text(theme, 'e_title', 'title', photo?.id ? 80 : 44, 7.5, true), text(theme, 'e_date', 'date_range', photo?.id ? 93 : 60, 2.1),
  ], photo?.id ? 87.8 : 53)
  const blank = face(theme, [])
  return { front, inside_front: blank, inside_back: blank, back: face(theme, [], 50),
    spine: { bg: theme.paper, title_color: theme.ink, subtitle_color: theme.ink, year_color: readable(theme.accent, theme.paper, 4.5), custom_text_color: theme.ink, font: theme.display } }
}
/** A section opener shows a photo of its album. A book of one album has that photo on the cover already. */
export function bookSection(theme, withPhoto) {
  return face(theme, [
    ...(withPhoto ? [picture({ x: 50, y: 37, w: 58, h: 46 })] : []),
    text(theme, 'e_title', 'title', withPhoto ? 70 : 45, 6.2, true), text(theme, 'e_date', 'date_range', withPhoto ? 84 : 60, 2),
  ], withPhoto ? 77.5 : 53)
}
const coverPhoto = layout => {
  const el = layout.profile?.cover?.front?.elements?.find(x => x.type === 'photo' && x.enabled !== false && x.photo_id)
  return el && { id: el.photo_id, zoom: el.photo_zoom, fx: (50 - (el.photo_pan_x || 0)) / 100, fy: (50 - (el.photo_pan_y || 0)) / 100 }
}

/** Design a complete book. Photo placement on the inside pages is not touched. */
export function designBook(layout, theme, { photo, title } = {}) {
  if (!theme) return layout
  const styled = applyBookStyle(layout, theme)
  if (!theme.display) return styled
  const sections = layout.pages.filter(page => page._album_divider).length
  const best = layout.pages.find(page => page._album_info?.best_photo_id)?._album_info.best_photo_id
  const cover = bookCover(theme, photo || coverPhoto(layout) || (best && { id: best }))
  return {
    ...styled,
    ...(title ? { album: { ...layout.album, albumName: title } } : {}),
    pages: styled.pages.map(page => page._album_divider ? { ...page, _divider_style: bookSection(theme, sections > 1),
      ...(title && sections === 1 ? { _album_info: { ...page._album_info, albumName: title } } : {}) } : page),
    profile: { ...styled.profile, cover: { ...styled.profile.cover, ...cover, spine: { ...styled.profile.cover.spine, ...cover.spine } } },
  }
}
/** Used by the designer: page layouts and captions first, then the matching cover. */
export function proposeBook(layout, context, plan, options) {
  const proposal = proposeDesign(layout, context, plan, options)
  if (!proposal || !options.changeCover || !proposal.theme.display) return proposal
  const designed = designBook(proposal.layout, proposal.theme)
  // Pages someone locked keep the look they had.
  return { ...proposal, layout: { ...designed, pages: designed.pages.map((page, i) => layout.pages[i]._studio_design_locked ? layout.pages[i] : page.items?.length ? proposal.layout.pages[i] : page) } }
}

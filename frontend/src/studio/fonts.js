import { useEffect, useState } from 'react'

// The same font files are used by the browser preview and by the PDF, so line breaks,
// sizes and positions on screen are the ones that print.
// scale evens out how large the fonts look; low marks old-style figures that hang below the line.
export const FONTS = {
  gloock: { name: 'Gloock', scale: 1 },
  youngserif: { name: 'Young Serif', scale: .95, low: true },
  cormorant: { name: 'Cormorant', scale: 1.2, low: true, cap: .63 },
  italiana: { name: 'Italiana', scale: 1.1, low: true },
  josefin: { name: 'Josefin', scale: 1 },
  bebas: { name: 'Bebas', scale: 1.25 },
  fredoka: { name: 'Fredoka', scale: 1 },
  caveat: { name: 'Caveat', scale: 1.3, script: true },
  vibes: { name: 'Great Vibes', scale: 1.35, script: true },
  bodybold: { name: 'Hanken', scale: .9 },
}
export const DISPLAY_FONTS = Object.keys(FONTS)
export const family = key => `pb-${key}`

let loading
export function loadFonts() {
  loading ||= Promise.all([...DISPLAY_FONTS, 'body'].map(async key => {
    const face = new FontFace(family(key), `url(/api/print-fonts/${key}.ttf)`)
    document.fonts.add(await face.load())
  })).catch(error => { loading = null; throw error })
  return loading
}

/** True once the print fonts can be measured. */
export function useFonts() {
  const [ready, setReady] = useState(false)
  useEffect(() => { let on = true; loadFonts().then(() => on && setReady(true)).catch(() => {}); return () => { on = false } }, [])
  return ready
}

let context
const widths = new Map()
/** Width of text in points. Kerning is off because the PDF writer does not kern. */
export function measure(text, font, size) {
  const id = font + '\n' + text
  if (!widths.has(id)) {
    context ||= document.createElement('canvas').getContext('2d')
    context.font = `200px ${family(font)}`
    if ('fontKerning' in context) context.fontKerning = 'none'
    if (widths.size > 6000) widths.clear()
    widths.set(id, context.measureText(text).width / 200)
  }
  return widths.get(id) * size
}
/** The print fonts have no emoji. Drop them from the page instead of printing empty boxes. */
export const printable = text => String(text ?? '').replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\u200d\ufe0f]/gu, '').replace(/ {2,}/g, ' ').trim()

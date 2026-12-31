// ── Blank page factory (used to pad pages.length to even) ─────────────────────
export function makeBlankPage(profile, neighbour) {
  const pts = (profile?.page_types) || []
  const defaultPT = pts[0] || { id:'blank', label:'', slots:[{x:0,y:0,w:100,h:100}] }
  return {
    page_type_id: defaultPT.id,
    page_type: defaultPT,
    items: defaultPT.slots.map(slot => ({ slot, item: null })),
    // Blank pages keep the paper color of the page beside them.
    ...(neighbour?._studio_theme ? { _studio_theme: neighbour._studio_theme } : {}),
  }
}
export function ensureEvenPages(pagesArr, profile) {
  if (!pagesArr || pagesArr.length % 2 === 0) return pagesArr
  return [...pagesArr, makeBlankPage(profile, pagesArr.at(-1))]
}

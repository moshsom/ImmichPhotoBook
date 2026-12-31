import test from 'node:test'
import assert from 'node:assert/strict'
import { BOOK_THEMES, bookTheme, bookCover, designBook, proposeBook } from '../src/utils/bookLooks.js'
import { migrateCoverConfig } from '../src/components/CoverConfig.js'
import { contrast, designRequest } from '../src/utils/studioDesign.js'
import { LOOKS } from '../src/studio/looks.js'

const slot = { x: 0, y: 0, w: 100, h: 50 }
const book = (albums = 1) => ({ album: { albumName: 'Toscana' }, profile: {}, pages: Array.from({ length: albums }, (_, i) => [
  { _album_divider: true, items: [], _album_info: { albumName: 'A' + i, best_photo_id: 'best' + i }, _divider_style: { bg: '#000000' } },
  { items: [{ slot, item: { type: 'photo', asset_id: 'p' + i } }, { slot, item: { type: 'caption', text: 'Hi' } }] }]).flat() })
const of = (face, type) => face.elements.find(e => e.type === type && e.enabled !== false)

test('a look designs cover, sections, paper and captions without moving photos', () => {
  const source = book(), before = JSON.stringify(source), theme = BOOK_THEMES[1]
  const out = designBook(source, theme, { photo: { id: 'x', fx: .2, fy: .3 }, title: 'Our summer' })
  assert.equal(JSON.stringify(source), before)
  assert.equal(of(out.profile.cover.front, 'photo').photo_id, 'x')
  assert.equal(of(out.profile.cover.front, 'photo').photo_pan_x, 30)
  assert.equal(of(out.profile.cover.front, 'title').font, theme.display)
  assert.equal(out.album.albumName, 'Our summer')
  assert.equal(out.pages[0]._album_info.albumName, 'Our summer')
  assert.deepEqual(out.pages[1].items.map(i => i.slot), [slot, slot])
  assert.equal(out.pages[1].items[1].item.caption_style.font, 'pb-body')
  assert.equal(of(migrateCoverConfig(out.profile.cover).back, 'title'), undefined)
})
test('several albums keep their own names and photos on section pages', () => {
  const out = designBook(book(2), BOOK_THEMES[0], { title: 'Both' })
  assert.equal(out.pages[2]._album_info.albumName, 'A1')
  assert.ok(of(out.pages[2]._divider_style, 'photo'))
  assert.equal(of(out.profile.cover.front, 'photo').photo_id, 'best0')
})
test('cover text is readable in every look and the cover works without a photo', () => {
  for (const theme of LOOKS.map(bookTheme)) for (const photo of [null, { id: 'x' }]) {
    const { front } = bookCover(theme, photo)
    assert.equal(Boolean(of(front, 'photo')), Boolean(photo))
    for (const el of front.elements.filter(e => e.color)) assert.ok(contrast(front.bg, el.color) >= 4.5, theme.name)
  }
})
test('changing the look later keeps the cover photo and locked pages', () => {
  const first = designBook(book(), BOOK_THEMES[0], { photo: { id: 'x', fx: .2, fy: .3 } })
  first.pages[1]._studio_design_locked = true
  const { layout } = proposeBook(first, [], { theme: BOOK_THEMES[3], choices: [] }, { restyleCaptions: true, changeLayouts: false, changeCover: true })
  assert.equal(of(layout.profile.cover.front, 'photo').photo_id, 'x')
  assert.equal(of(layout.profile.cover.front, 'photo').photo_pan_x, 30)
  assert.equal(layout.profile.cover.front.bg, BOOK_THEMES[3].paper)
  assert.equal(layout.pages[1], first.pages[1])
})
test('the AI request only carries the fields the server knows', () => {
  assert.deepEqual(Object.keys(designRequest([], 'x', BOOK_THEMES[0]).current_theme).sort(), ['align', 'font', 'ink', 'italic', 'name', 'paper', 'preferred_layout'])
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { addBirthdays, birthdaysFor, missingBirthdays } from '../src/utils/birthdays.js'
import { coverNames, rangeOf, recentYears } from '../src/utils/photoRange.js'
import { alternativesFor, autoDesign, neverUse, newDraft, slim } from '../src/studio/auto.js'
import { buildScene } from '../src/studio/scene.js'

const people = [{ id: 'a', name: 'Anna', birthday: '1952-02-29' }, { id: 'b', name: 'Leo', birthday: '2019-05-14' }, { id: 'c', name: 'Mia', birthday: '2019-05-14' },
  { id: 'd', name: 'Later', birthday: '2030-01-01' }, { id: 'e', name: 'Unknown', birthday: null }]
const face = id => ({ id, ar: .7, fx: .4, fy: .2, zoom: 2.5, score: .6 })
const pool = Array.from({ length: 60 }, (_, i) => ({ id: 'p' + i, ar: i % 3 ? 1.5 : .67, score: 1 - i / 60, date: `2026-${String(i % 12 + 1).padStart(2, '0')}-10T10:00:00`, place: '', fx: .5, fy: .4 }))
const made = (values = {}) => autoDesign(newDraft('calendar', { pool, year: 2027, title: 'Us', ...values }))

test('birthdays land on the right day, also for 29 February and people not born yet', () => {
  assert.deepEqual(birthdaysFor(people, 2027, 'en').map(b => [b.date, b.label]), [['2027-02-28', 'Anna\'s birthday'], ['2027-05-14', 'Leo\'s birthday'], ['2027-05-14', 'Mia\'s birthday']])
  assert.equal(birthdaysFor(people, 2028, 'it')[0].date, '2028-02-29')
  assert.match(birthdaysFor(people, 2028, 'it')[0].label, /Anna/)
  assert.equal(birthdaysFor(people, 2031, 'en').length, 4)
})
test('adding birthdays keeps what is there, shares a day and happens once', () => {
  const draft = made({ events: { '2027-02-28': 'Dentist' }, day_photos: { '2027-02-28': face('mine') } })
  const next = addBirthdays(draft, people, { a: face('fa'), b: face('fb'), c: face('fc') })
  assert.equal(next.events['2027-02-28'], 'Dentist, Anna\'s birthday')
  assert.equal(next.day_photos['2027-02-28'].id, 'mine')
  assert.match(next.events['2027-05-14'], /Leo.*Mia/)
  assert.equal(next.day_photos['2027-05-14'].id, 'fb')
  assert.equal(missingBirthdays(next, people).length, 0)
  assert.deepEqual(addBirthdays(next, people, {}), next)
  const photo = buildScene(next, 5, (t, f, s) => t.length * s * .5).nodes.find(n => n.id === 'fb')
  assert.equal(photo.zoom, 2.5)
  assert.ok(Math.abs(photo.w - photo.h) < .01 && Math.abs(photo.r - photo.w / 2) < .01)
})
test('photo periods and cover names', () => {
  const now = new Date(2027, 0, 2)
  assert.deepEqual(rangeOf('recent', now), { first: '2026-01-03', last: '2027-01-02' })
  assert.deepEqual(rangeOf('2024', now), { first: '2024-01-01', last: '2024-12-31' })
  assert.deepEqual(rangeOf('any', now), {})
  assert.deepEqual(recentYears(3, now), ['2027', '2026', '2025'])
  assert.equal(coverNames(['Anna', 'Leo']), 'Anna & Leo')
  assert.equal(coverNames(['a', 'b', 'c', 'd']), '')
})
test('suggestions come from the same month and never repeat the page', () => {
  const draft = made(), here = draft.pages[4].photos.map(p => p.id), ideas = alternativesFor(draft, 4, draft.pages[4].photos[0])
  assert.equal(ideas.length, 6)
  assert.ok(ideas.every(p => !here.includes(p.id)))
  assert.equal(ideas[0].date.slice(5, 7), '04')
})
test('a photo that is never used leaves every page and day, and does not come back', () => {
  const start = made(), id = start.pages[1].photos[0].id
  const draft = { ...start, pages: start.pages.map((p, i) => i === 2 ? { ...p, photos: [slim(pool.find(x => x.id === id)), ...p.photos.slice(1)] } : p), day_photos: { '2027-03-03': face(id), '2027-03-04': face('p9') } }
  const next = neverUse(draft, id), all = d => d.pages.flatMap(p => p.photos.map(x => x?.id))
  assert.ok(all(draft).includes(id))
  assert.ok(!all(next).includes(id))
  assert.deepEqual(next.pages.map(p => p.photos.length), draft.pages.map(p => p.photos.length))
  next.pages.forEach(p => assert.equal(new Set(p.photos.map(x => x.id)).size, p.photos.length))
  assert.deepEqual(Object.keys(next.day_photos), ['2027-03-04'])
  assert.deepEqual(next.hidden, [id])
  assert.ok(!all(autoDesign(next)).includes(id))
  const only = autoDesign(newDraft('print', { pool: pool.slice(0, 1) }))
  assert.deepEqual(neverUse(only, 'p0').pages[0].photos, [null])
})

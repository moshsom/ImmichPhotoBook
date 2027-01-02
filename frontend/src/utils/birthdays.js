// Birthdays saved with people in Immich, as dates on a calendar.
import en from '../locales/en.js'
import it from '../locales/it.js'
import { mergeDates } from './importDates.js'

const leap = year => year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)

/** One date per person who was born by that year. 29 February moves to the 28th in short years. */
export function birthdaysFor(people, year, language) {
  const { birthday } = (language === 'it' ? it : en).importDates.labels
  return people.filter(p => p.birthday && Number(p.birthday.slice(0, 4)) <= year).map(p => {
    const day = p.birthday.slice(5)
    return { date: `${year}-${day === '02-29' && !leap(year) ? '02-28' : day}`, label: birthday(p.name), person: p.id }
  }).sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label))
}
/** Birthdays that are not on this calendar yet. */
export const missingBirthdays = (draft, people) => birthdaysFor(people, draft.year, draft.language)
  .filter(b => mergeDates(draft.events, [b]).events[b.date] !== draft.events[b.date])

/** Puts birthdays on a calendar with a photo of each person. Text and photos already there stay. */
export function addBirthdays(draft, people, photos = {}) {
  const dates = missingBirthdays(draft, people), day_photos = { ...draft.day_photos }
  for (const { date, person } of dates) {
    const p = photos[person]
    if (p && !day_photos[date]) day_photos[date] = { id: p.id, ar: p.ar, fx: p.fx, fy: p.fy, zoom: p.zoom || 1, round: true, score: p.score || 0 }
  }
  return { ...draft, events: mergeDates(draft.events, dates).events, day_photos }
}

// Reads birthdays and dates from iCalendar (.ics) and contact (.vcf) files.
// Everything happens in the browser: the file itself is never uploaded.
import { eventKey } from './calendarStudio.js'

export const LABEL_MAX = 40
const MAX_BYTES = 25 * 1024 * 1024
const daysIn = (year, month) => new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
const clean = s => s.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()

/** Split into {BEGIN type, props} blocks. Nested blocks such as VALARM are ignored. */
function blocks(text, type) {
  const found = []
  let current = null, nested = 0
  for (const line of text.replace(/^\uFEFF/, '').replace(/\r?\n[ \t]/g, '').split(/\r\n|\n|\r/)) {
    const upper = line.trim().toUpperCase()
    if (!current) { if (upper === 'BEGIN:' + type) { current = []; nested = 0 } continue }
    if (upper.startsWith('BEGIN:')) { nested++; continue }
    if (upper.startsWith('END:') && nested) { nested--; continue }
    if (upper === 'END:' + type) { found.push(current); current = null; continue }
    if (nested) continue
    const match = /^((?:[^:"]|"[^"]*")*):(.*)$/.exec(line)
    if (!match) continue
    const [full, ...params] = match[1].split(';')
    const [, group = '', name] = /^(?:([^.]+)\.)?(.*)$/.exec(full)
    current.push({ group, name: name.toUpperCase(), params: params.join(';').toUpperCase(), value: match[2] })
  }
  return found
}
const get = (props, name) => props.find(p => p.name === name)

/** Contact dates may omit the year: --0412, --04-12, or Apple's placeholder year 1604. */
function contactDate(value) {
  const m = /^(?:\d{4}|--)-?(\d{2})-?(\d{2})/.exec(value.trim())
  const month = m && Number(m[1]) - 1, day = m && Number(m[2])
  return m && month >= 0 && month < 12 && day >= 1 && day <= daysIn(2024, month) ? { month, day } : null
}
const inYear = (year, { month, day }) => ({ month, day: Math.min(day, daysIn(year, month)) }) // 29 Feb becomes 28 Feb

function fromContacts(text, year, words) {
  return blocks(text, 'VCARD').flatMap(card => {
    const name = clean(get(card, 'FN')?.value || (get(card, 'N')?.value || '').split(';').slice(0, 2).reverse().join(' ') || get(card, 'ORG')?.value || '')
    if (!name) return []
    const dates = card.flatMap(p => {
      if (p.name === 'BDAY') return [['birthday', p.value]]
      if (p.name === 'ANNIVERSARY' || p.name === 'X-ANNIVERSARY') return [['anniversary', p.value]]
      if (p.name === 'X-ABDATE' && /anniversary/i.test(card.find(q => q.group === p.group && q.name === 'X-ABLABEL')?.value || '')) return [['anniversary', p.value]]
      return []
    })
    return dates.flatMap(([kind, value]) => {
      const date = contactDate(value)
      return date ? [{ ...inYear(year, date), label: words[kind](name), yearly: true }] : []
    })
  })
}

function eventStart({ value, params }) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?/.exec(value.trim())
  if (!m) return null
  let [year, month, day] = [Number(m[1]), Number(m[2]) - 1, Number(m[3])]
  if (m[7] && !params.includes('VALUE=DATE')) {
    const local = new Date(Date.UTC(year, month, day, Number(m[4]), Number(m[5])))
    ;[year, month, day] = [local.getFullYear(), local.getMonth(), local.getDate()]
  }
  return month >= 0 && month < 12 && day >= 1 && day <= daysIn(year, month) ? { year, month, day } : null
}
const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']
/** "4TH" is the fourth Thursday, "-1MO" the last Monday. */
function nthWeekday(year, month, rule) {
  const m = /^([+-]?\d)([A-Z]{2})$/.exec(rule)
  const weekday = m && WEEKDAYS.indexOf(m[2])
  if (!m || weekday < 0) return null
  const matches = Array.from({ length: daysIn(year, month) }, (_, i) => i + 1).filter(d => new Date(Date.UTC(year, month, d)).getUTCDay() === weekday)
  const n = Number(m[1])
  return matches[n > 0 ? n - 1 : matches.length + n] || null
}

function fromEvents(text, year) {
  return blocks(text, 'VEVENT').flatMap(event => {
    const label = clean(get(event, 'SUMMARY')?.value || '')
    const start = get(event, 'DTSTART') && eventStart(get(event, 'DTSTART'))
    if (!label || !start || get(event, 'STATUS')?.value.trim().toUpperCase() === 'CANCELLED') return []
    const rrule = get(event, 'RRULE')?.value.toUpperCase()
    if (!rrule) return start.year === year ? [{ month: start.month, day: start.day, label, yearly: false }] : []
    const rule = Object.fromEntries(rrule.split(';').map(part => part.split('=')))
    const interval = Number(rule.INTERVAL || 1), since = year - start.year
    // Weekly and monthly routines do not belong on a printed calendar.
    if (rule.FREQ !== 'YEARLY' || since < 0 || since % interval || (rule.COUNT && since / interval >= Number(rule.COUNT))) return []
    const month = /^\d+$/.test(rule.BYMONTH || '') ? Number(rule.BYMONTH) - 1 : start.month
    const day = rule.BYDAY ? nthWeekday(year, month, rule.BYDAY) || (rule.BYSETPOS && nthWeekday(year, month, rule.BYSETPOS + rule.BYDAY)) : inYear(year, { month, day: start.day }).day
    if (!day) return []
    const stamp = eventKey(year, month, day).replaceAll('-', '')
    if (rule.UNTIL && stamp > rule.UNTIL.slice(0, 8)) return []
    if (event.some(p => p.name === 'EXDATE' && p.value.split(',').some(v => v.startsWith(stamp)))) return []
    return [{ month, day, label, yearly: true }]
  })
}

/** Dates found for one calendar year, sorted, without repeats.
 *  words: {birthday(name), anniversary(name)} in the calendar's language. */
export function parseDates(text, year, words) {
  const seen = new Set()
  return [...fromContacts(text, year, words), ...fromEvents(text, year)]
    .map(({ month, day, label, yearly }) => ({ date: eventKey(year, month, day), label, yearly }))
    .filter(({ date, label }) => { const id = date + label.toLowerCase(); return !seen.has(id) && seen.add(id) })
    .sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label))
}

/** Add dates to a calendar. Existing text stays first; days whose text had to be cut are reported. */
export function mergeDates(events, dates) {
  const merged = { ...events }, shortened = new Set()
  for (const { date, label } of dates) {
    const now = merged[date]
    if (now && now.toLowerCase().includes(label.toLowerCase())) continue
    const full = now ? `${now}, ${label}` : label
    if (full.length > LABEL_MAX) shortened.add(date)
    merged[date] = full.length > LABEL_MAX ? full.slice(0, LABEL_MAX - 3).trimEnd() + '...' : full
  }
  return { events: merged, shortened: [...shortened] }
}

/** Google Calendar exports a zip. Return the calendar and contact files inside it. */
async function unzip(buffer) {
  const view = new DataView(buffer), texts = []
  let end = buffer.byteLength - 22
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--
  if (end < 0) throw new Error('not a zip')
  let at = view.getUint32(end + 16, true)
  for (let i = view.getUint16(end + 10, true); i > 0; i--) {
    const method = view.getUint16(at + 10, true), size = view.getUint32(at + 20, true), fullSize = view.getUint32(at + 24, true)
    const nameLength = view.getUint16(at + 28, true), local = view.getUint32(at + 42, true)
    const name = new TextDecoder().decode(new Uint8Array(buffer, at + 46, nameLength))
    if (/\.(ics|vcf)$/i.test(name) && fullSize <= MAX_BYTES) {
      const from = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
      const data = new Blob([new Uint8Array(buffer, from, size)])
      texts.push(await new Response(method ? data.stream().pipeThrough(new DecompressionStream('deflate-raw')) : data).text())
    }
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
  }
  return texts.join('\n')
}

export async function readDateFile(file) {
  if (file.size > MAX_BYTES) throw new Error('too large')
  const buffer = await file.arrayBuffer()
  const isZip = buffer.byteLength > 22 && new DataView(buffer).getUint32(0, true) === 0x04034b50
  return isZip ? unzip(buffer) : new TextDecoder().decode(buffer)
}

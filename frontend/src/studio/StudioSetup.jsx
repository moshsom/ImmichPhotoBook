import { useState } from 'react'
import { useLang } from '../i18n.jsx'
import PhotoSource, { usePhotoSource, ChosenFaces } from '../components/PhotoSource'
import Sheet from '../components/Sheet'
import { birthdaysFor } from '../utils/birthdays'
import { coverNames } from '../utils/photoRange'
import { OCCASIONS } from './auto'
import { KIND_SIZES } from './scene'

/** Pick who it is about and press one button. Everything else has a sensible answer already. */
export default function StudioSetup({ kind, busy, error, onMake }) {
  const { lang, t } = useLang(), s = t.studio, k = s[kind], f = t.source
  const source = usePhotoSource()
  const [occasion, setOccasion] = useState('christmas')
  const now = new Date()
  const [year, setYear] = useState(String(now.getFullYear() + (now.getMonth() > 1 ? 1 : 0)))
  const [words, setWords] = useState(null) // null: use the suggestion
  const [birthdays, setBirthdays] = useState(true)
  const [details, setDetails] = useState(false)
  const [size, setSize] = useState(lang === 'it' ? { calendar: 'a4-tall', card: 'a6-tall', print: 'a3-tall' }[kind] : KIND_SIZES[kind][kind === 'print' ? 2 : 0])
  const people = source.mode === 'people', validYear = Number(year) >= 1900 && Number(year) <= 2200
  const suggested = kind === 'calendar' && people ? coverNames(source.names) : ''
  const title = words ?? suggested
  const dates = kind === 'calendar' && validYear ? birthdaysFor(source.people || [], Number(year), lang) : []
  const listed = new Intl.ListFormat(lang, { type: 'conjunction' }).format(source.names.length > 4 ? [...source.names.slice(0, 3), f.more(source.names.length - 3)] : source.names)

  const make = () => {
    const text = kind === 'card' ? { title: s.occasions[occasion].title, message: s.occasions[occasion].message, signature: title } : { title }
    const name = kind === 'card' ? s.occasions[occasion].name : title.trim() || (kind === 'calendar' ? `${k.name} ${year}` : source.names.join(', ') || k.name)
    onMake({ source, birthdays: birthdays && dates.length ? source.people.filter(p => p.birthday) : [], values: { size, year: validYear ? Number(year) : now.getFullYear() + 1, ...text, name: name.slice(0, 100) }, occasion })
  }
  const summary = [kind === 'calendar' ? year : kind === 'card' ? s.occasions[occasion].name : s.sizes[size],
    people && (f[source.when] || source.when), kind === 'calendar' && birthdays && dates.length > 0 && f.birthdays(dates.length)].filter(Boolean).join(' · ')

  return (
    <div className="fine">
      <div className="fine-in">
        <header className="fine-head"><h1>{people ? k.who : k.title}</h1><p>{people ? k.whoIntro : k.intro}</p></header>
        {error && <p role="alert" className="form-error">{error}</p>}
        {kind === 'card' && (
          <fieldset className="fine-block"><legend>{s.occasion}</legend>
            <div className="chips">{Object.keys(OCCASIONS).map(key => <button key={key} type="button" className="chip" aria-pressed={occasion === key} onClick={() => setOccasion(key)}>{s.occasions[key].name}</button>)}</div>
          </fieldset>
        )}
        <PhotoSource source={source}/>
      </div>
      {source.ready && <div className="fine-bar"><div className="fine-bar-in">
        <ChosenFaces source={source}/>
        <div className="what" aria-live="polite"><strong>{listed}</strong><span>{summary}</span></div>
        <button type="button" className="quiet" onClick={() => setDetails(true)}>{f.details}</button>
        <button type="button" className="btn btn-primary" disabled={!!busy || !validYear} onClick={make}>{k.make}</button>
      </div></div>}
      {details && <Sheet title={f.details} done={s.done} onClose={() => setDetails(false)}>
        <label className="field">{kind === 'card' ? s.signature : s.titleField}<input maxLength={80} value={title} placeholder={k.placeholder} onChange={e => setWords(e.target.value)}/></label>
        {kind === 'calendar' && <label className="field">{s.year}<input type="number" inputMode="numeric" min={1900} max={2200} value={year} onChange={e => setYear(e.target.value)}/></label>}
        <label className="field">{s.size}<select value={size} onChange={e => setSize(e.target.value)}>{KIND_SIZES[kind].map(key => <option key={key} value={key}>{s.sizes[key]}</option>)}</select></label>
        {dates.length > 0 && <label className="switch"><span>{f.addBirthdays}<small>{new Intl.ListFormat(lang).format(source.people.filter(p => p.birthday).map(p => p.name).slice(0, 6))}</small></span><input type="checkbox" role="switch" checked={birthdays} onChange={e => setBirthdays(e.target.checked)}/></label>}
      </Sheet>}
      {busy && <div className="making" role="status"><ChosenFaces source={source} size="large"/><div><strong>{busy}</strong><p>{f.makingHint}</p></div><span className="line"/></div>}
    </div>
  )
}

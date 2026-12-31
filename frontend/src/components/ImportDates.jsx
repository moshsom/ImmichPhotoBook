import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import './ImportDates.css'
import { useT } from '../i18n.jsx'
import en from '../locales/en.js'
import it from '../locales/it.js'
import { parseDates, readDateFile, mergeDates } from '../utils/importDates'

/** Import birthdays and dates from a phone, Google or iCloud file, with a review step. */
export default function ImportDates({ year, language, events, onApply }) {
  const t = useT().importDates
  const input = useRef(null)
  const dialog = useRef(null)
  const [open, setOpen] = useState(false)
  const [found, setFound] = useState([])
  const [chosen, setChosen] = useState(new Set())
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const close = () => { setOpen(false); setFound([]); setError('') }

  const read = async e => {
    const files = [...e.target.files]
    e.target.value = ''
    if (!files.length) return
    setBusy(true); setError('')
    try {
      const text = (await Promise.all(files.map(readDateFile))).join('\n')
      // Printed labels follow the calendar's language, not the interface's.
      const dates = parseDates(text, year, (language === 'it' ? it : en).importDates.labels)
      setFound(dates)
      setChosen(new Set(dates.flatMap((d, i) => d.yearly ? [i] : [])))
      if (!dates.length) setError(t.none(year))
    } catch { setFound([]); setError(t.error) } finally { setBusy(false) }
  }
  const toggle = i => setChosen(prev => { const next = new Set(prev); if (!next.delete(i)) next.add(i); return next })
  const apply = () => {
    const picked = found.filter((_, i) => chosen.has(i))
    const { events: merged, shortened } = mergeDates(events, picked)
    onApply(merged, t.added(picked.length) + (shortened.length ? ' ' + t.shortened(shortened.length) : ''))
    close()
  }
  const day = date => new Intl.DateTimeFormat(t.locale, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(date + 'T00:00:00Z'))
  const group = (yearly, title) => {
    const rows = found.map((d, i) => ({ ...d, i })).filter(d => d.yearly === yearly)
    if (!rows.length) return null
    const all = rows.every(r => chosen.has(r.i))
    return (
      <section>
        <div className="import-group"><h3>{title}</h3>
          <button className="btn btn-sm btn-ghost" onClick={() => setChosen(prev => {
            const next = new Set(prev); rows.forEach(r => all ? next.delete(r.i) : next.add(r.i)); return next
          })}>{all ? t.clear : t.all}</button></div>
        {rows.map(r => (
          <label key={r.i} className="import-row"><input type="checkbox" checked={chosen.has(r.i)} onChange={() => toggle(r.i)}/>
            <span className="import-day">{day(r.date)}</span><span>{r.label}</span></label>
        ))}
      </section>
    )
  }

  return <>
    <button type="button" className="btn btn-sm" onClick={() => { setOpen(true); setTimeout(() => dialog.current?.focus()) }}>{t.open}</button>
    {open && createPortal(
      <div className="import-overlay" onClick={e => e.target === e.currentTarget && close()} onKeyDown={e => e.key === 'Escape' && close()}>
        <div ref={dialog} tabIndex={-1} className="import-dialog" role="dialog" aria-modal="true" aria-label={t.title}>
          <header><h2>{t.title}</h2><p>{t.privacy}</p></header>
          <div className="import-body">
            {!found.length && <dl>{t.sources.map(([name, how]) => <div key={name}><dt>{name}</dt><dd>{how}</dd></div>)}</dl>}
            {error && <p role="alert" className="form-error">{error}</p>}
            {group(true, t.yearly)}
            {group(false, t.other(year))}
          </div>
          <footer>
            <input ref={input} type="file" hidden multiple accept=".ics,.vcf,.zip,text/calendar,text/vcard,text/x-vcard,application/zip" onChange={read}/>
            <button className="btn btn-ghost" onClick={close}>{t.cancel}</button>
            <button className={`btn${found.length ? '' : ' btn-primary'}`} disabled={busy} onClick={() => input.current.click()}>{found.length ? t.another : t.choose}</button>
            {found.length > 0 && <button className="btn btn-primary" disabled={!chosen.size} onClick={apply}>{t.add(chosen.size)}</button>}
          </footer>
        </div>
      </div>, document.body)}
  </>
}

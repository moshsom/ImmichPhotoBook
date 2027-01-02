import { useEffect, useMemo, useState } from 'react'
import axios from 'axios'
import Icon from '../components/Icon'
import { alternativesFor, neverUse, relay, slim } from './auto'
import '../components/fine.css'

const thumb = (id, big) => `/api/thumb/${encodeURIComponent(id)}${big ? '?size=preview' : ''}`

/** Every photo of the project. The ones from this month come first. */
export function PhotoGrid({ s, draft, index, current, onPick }) {
  const [limit, setLimit] = useState(60)
  const used = useMemo(() => new Set(draft.pages.flatMap(p => p.photos.map(x => x?.id))), [draft.pages])
  const month = draft.kind === 'calendar' && index ? String(index).padStart(2, '0') : ''
  const pool = useMemo(() => [...draft.pool].sort((a, b) => (month ? (b.date.slice(5, 7) === month) - (a.date.slice(5, 7) === month) : 0) || b.score - a.score), [draft.pool, month])
  return <>
    <div className="photo-grid">{pool.slice(0, limit).map(p => <button key={p.id} aria-label={[p.place, p.date.slice(0, 10)].filter(Boolean).join(', ') || s.photo} aria-pressed={current === p.id} className={used.has(p.id) ? 'used' : ''} onClick={() => onPick(p)}>
      <img src={thumb(p.id)} alt="" loading="lazy"/>{used.has(p.id) && <i><Icon name="check" size={13}/></i>}</button>)}</div>
    {pool.length > limit && <button className="btn" onClick={() => setLimit(v => v + 60)}>{s.more}</button>}
  </>
}

/** Tap a photo on the page, see better ones, tap one. */
export default function SwapPanel({ s, lang, draft, index, page, edit, editPage, selected, setSelected, setPhoto, setStatus }) {
  const at = selected.i, photo = page.photos[at]
  // The suggestions belong to the photo that was tapped and stay put while trying them.
  const [first] = useState(() => ({ ...draft.pool.find(p => p.id === photo.id), ...photo }))
  const [ideas] = useState(() => alternativesFor(draft, index, photo, 8))
  const [near, setNear] = useState([])
  const [all, setAll] = useState(false)
  useEffect(() => {
    if (!first.date) return
    const controller = new AbortController()
    axios.post('/api/photo-near', { id: first.id, date: first.date.slice(0, 10), people: draft.people }, { signal: controller.signal }).then(r => setNear(r.data.photos)).catch(() => {})
    return () => controller.abort()
  }, [])
  const gone = new Set(draft.hidden), here = new Set(page.photos.filter((_, i) => i !== at).map(p => p?.id))
  const free = p => !gone.has(p.id) && !here.has(p.id) && p.id !== first.id
  const sameDay = near.filter(free).slice(0, 5), shown = new Set(sameDay.map(p => p.id))
  const others = ideas.filter(p => free(p) && !shown.has(p.id)).slice(0, 6)

  const pick = p => {
    if (p.id === photo.id) return
    const other = page.photos.findIndex((x, i) => i !== at && x?.id === p.id)
    edit(d => ({ ...d,
      pool: d.pool.some(x => x.id === p.id) || p.zoom ? d.pool : [...d.pool, p].slice(-400),
      // Choosing a photo already on this page swaps the two.
      pages: d.pages.map((pg, n) => n !== index ? pg : { ...pg, photos: pg.photos.map((x, i) => i === at ? other >= 0 ? pg.photos[other] : p.id === first.id ? slim(first) : slim(p) : i === other ? pg.photos[at] : x) }) }))
  }
  const say = p => [p.date && new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(p.date)), p.place].filter(Boolean).join(', ') || s.photo
  const tiles = list => list.map(p => <button key={p.id} type="button" aria-label={say(p)} aria-pressed={p.id === photo.id} onClick={() => pick(p)}><img src={thumb(p.id, true)} alt=""/>{p.id === photo.id && <i><Icon name="check" size={15}/></i>}</button>)

  return (
    <div className="swap">
      <div className="swap-head grip"><h2>{s.swapTitle}</h2><button type="button" className="quiet strong" onClick={() => setSelected(null)}>{s.done}</button></div>
      {all ? <PhotoGrid s={s} draft={draft} index={index} current={photo.id} onPick={pick}/> : <>
        <div className="swap-grid">{tiles([first, ...others].filter(p => !gone.has(p.id)))}</div>
        {sameDay.length > 0 && <><h3>{s.sameDay}</h3><div className="swap-grid small">{tiles(sameDay)}</div></>}
      </>}
      <button type="button" className="quiet" onClick={() => setAll(v => !v)}>{all ? s.showBest : s.showAllPhotos}</button>
      <label className="swap-zoom">{s.zoom}<input type="range" min={1} max={3} step={.02} value={photo.zoom} onChange={e => setPhoto(at, { zoom: Number(e.target.value) }, 'zoom')}/></label>
      <p className="swap-tip">{s.moveHint}</p>
      <div className="rows">
        {page.photos.length > 1 && <button type="button" onClick={() => { editPage(relay(draft, index, page.photos.filter((x, i) => x && i !== at))); setSelected(null) }}><Icon name="minus"/>{s.takeOff}</button>}
        <button type="button" onClick={() => { edit(d => neverUse(d, photo.id)); setSelected(null); setStatus(s.neverDone) }}><Icon name="hide"/><span>{s.never}<small>{s.neverHint}</small></span></button>
      </div>
    </div>
  )
}

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import axios from 'axios'
import { useLang } from '../i18n.jsx'
import Icon from '../components/Icon'
import ImportDates from '../components/ImportDates'
import StudioCanvas from './StudioCanvas'
import PageThumb from './PageThumb'
import { LOOKS, looksFromPalette, lookFromWords, normalizeLook } from './looks'
import { FONTS, DISPLAY_FONTS, family, measure, loadFonts } from './fonts'
import { MOTIFS, STICKERS } from './motifs'
import { KIND_SIZES, buildScene, monthName, pageLook } from './scene'
import { applyLook, autoDesign, layoutChoices, layoutKey, layOut, moveYear, newExtra, shufflePage, slim } from './auto'
import { eventKey } from '../utils/dates'

const thumb = id => `/api/thumb/${encodeURIComponent(id)}`
const GROUP_MS = 900
function reducer(state, action) {
  const { past, now, future } = state
  if (action.type === 'undo') return past.length ? { past: past.slice(0, -1), now: past.at(-1), future: [now, ...future] } : state
  if (action.type === 'redo') return future.length ? { past: [...past, now], now: future[0], future: future.slice(1) } : state
  const next = action.update(now)
  if (next === now) return state
  // One drag or one stretch of typing is one undo step.
  const joined = action.group && action.group === state.group && action.at - state.at < GROUP_MS
  return { past: joined ? past : [...past.slice(-59), now], now: next, future: [], group: action.group, at: action.at }
}

export default function StudioEditor({ id, initial }) {
  const { lang, t } = useLang(), s = t.studio
  const [history, dispatch] = useReducer(reducer, { past: [], now: initial, future: [] })
  const draft = history.now, kind = draft.kind, calendar = kind === 'calendar'
  const [index, setIndex] = useState(0)
  const [tab, setTab] = useState('look')
  const [selected, setSelected] = useState(null)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState('saved')
  const [exporting, setExporting] = useState(false)
  const page = draft.pages[index]

  const edit = useCallback((update, group) => dispatch({ type: 'edit', update: typeof update === 'function' ? update : d => ({ ...d, ...update }), group, at: Date.now() }), [])
  const editPage = useCallback((update, group) => edit(d => ({ ...d, pages: d.pages.map((p, i) => i === index ? { ...p, ...(typeof update === 'function' ? update(p, d) : update) } : p) }), group), [edit, index])
  const go = i => { setIndex(i); setSelected(null) }
  const choose = useCallback(target => {
    setSelected(target)
    if (target) setTab({ photo: 'photos', day: 'dates', extra: 'text' }[target.type])
  }, [])

  // Save by itself, one request at a time, always ending on the latest version.
  const saved = useRef(initial), latest = useRef(draft), running = useRef(false)
  latest.current = draft
  const save = useCallback(async () => {
    if (running.current) return
    running.current = true
    try {
      while (saved.current !== latest.current) {
        const version = latest.current
        setSaving('saving')
        await axios.put(`/api/calendars/${id}`, version)
        saved.current = version
      }
      setSaving('saved')
    } catch { setSaving('error') } finally { running.current = false }
  }, [id])
  useEffect(() => {
    if (saved.current === draft) return
    setSaving('saving')
    const timer = setTimeout(save, 800)
    return () => clearTimeout(timer)
  }, [draft, save])
  useEffect(() => () => { if (saved.current !== latest.current) axios.put(`/api/calendars/${id}`, latest.current).catch(() => {}) }, [id])
  useEffect(() => {
    const warn = e => { if (saved.current !== latest.current) { e.preventDefault(); e.returnValue = '' } }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [])
  useEffect(() => {
    const keys = e => {
      if (/input|textarea|select/i.test(e.target.tagName)) return
      const mod = e.metaKey || e.ctrlKey, key = e.key.toLowerCase()
      if (mod && key === 'z') { e.preventDefault(); dispatch({ type: e.shiftKey ? 'redo' : 'undo' }) }
      else if (mod && key === 'y') { e.preventDefault(); dispatch({ type: 'redo' }) }
      else if ((key === 'delete' || key === 'backspace') && selected?.type === 'extra') { e.preventDefault(); removeExtra(selected.id) }
      else if (key === 'escape') setSelected(null)
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  }, [selected, index])

  const setPhoto = useCallback((i, patch, group) => editPage(p => ({ photos: p.photos.map((x, k) => k === i && x ? { ...x, ...patch } : x) }), group), [editPage])
  const setExtra = useCallback((eid, patch, group) => editPage(p => ({ extras: p.extras.map(x => x.id === eid ? { ...x, ...patch } : x) }), group), [editPage])
  const removeExtra = eid => { editPage(p => ({ extras: p.extras.filter(x => x.id !== eid) })); setSelected(null) }
  const addExtra = extra => { editPage(p => ({ extras: [...p.extras, extra] })); setSelected({ type: 'extra', id: extra.id }) }

  const pageName = i => calendar ? i ? monthName(lang, draft.year, i - 1) : s.cover : kind === 'card' ? [s.front, s.inside][i] : s.print.name
  const download = async () => {
    setExporting(true); setError(''); setStatus(s.exporting)
    try {
      await loadFonts()
      const scenes = draft.pages.map((_, i) => buildScene(draft, i, measure))
      const r = await axios.post('/api/scene-export', { title: draft.name, pages: scenes.map(({ w, h, nodes }) => ({ w, h, nodes })) }, { responseType: 'blob' })
      const url = URL.createObjectURL(r.data), a = document.createElement('a')
      a.href = url; a.download = `${draft.name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'photobook'}.pdf`; a.click()
      setTimeout(() => URL.revokeObjectURL(url), 30000)
      const low = (r.headers['x-low-dpi'] || '').split(',').filter(Boolean).map(v => pageName(Number(v.split(':')[0]) - 1))
      const cut = scenes.flatMap((x, i) => x.warnings.length ? [pageName(i)] : [])
      setStatus([s.exported, low.length ? s.lowQuality(low.join(', ')) : '', cut.length ? s.cutText(cut.join(', ')) : ''].filter(Boolean).join(' '))
    } catch (e) {
      let where = ''
      try { const { detail } = JSON.parse(await e.response.data.text()); if (detail?.page) where = pageName(detail.page - 1) } catch { /* no detail */ }
      setStatus(''); setError(where ? s.exportPageError(where) : s.exportError)
    } finally { setExporting(false) }
  }
  const tabs = [['look', 'look'], ['layout', 'layout'], ['photos', 'photos'], ['text', 'text'], ...(calendar ? [['dates', 'date']] : []), ['details', 'settings']]
  const strip = useRef(null)
  useEffect(() => { strip.current?.children[index]?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' }) }, [index])
  const shared = { s, lang, draft, index, page, edit, editPage, selected, setSelected, setPhoto, setExtra, removeExtra, addExtra, setTab, setStatus, setError }

  return (
    <div className="studio">
      <div className="studio-bar">
        <input className="studio-name" aria-label={s.projectName} maxLength={100} defaultValue={draft.name} key={draft.name} onBlur={e => { const name = e.target.value.trim(); if (name && name !== draft.name) edit({ name }); else e.target.value = draft.name }} onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()}/>
        <span className="studio-saved" role="status">{saving === 'error' ? <button className="btn btn-sm btn-danger" onClick={save}>{s.saveRetry}</button> : s[saving]}</span>
        <button className="icon-btn" aria-label={s.undo} title={s.undo} disabled={!history.past.length} onClick={() => dispatch({ type: 'undo' })}><Icon name="undo"/></button>
        <button className="icon-btn" aria-label={s.redo} title={s.redo} disabled={!history.future.length} onClick={() => dispatch({ type: 'redo' })}><Icon name="redo"/></button>
        <button className="btn btn-primary" disabled={exporting} onClick={download}>{exporting ? <span className="spinner"/> : <Icon name="download"/>}<span className="label">{s.download}</span></button>
      </div>
      {(status || error) && <div className={`studio-note${error ? ' bad' : ''}`} role={error ? 'alert' : 'status'}><span>{error || status}</span><button className="icon-btn" aria-label={t.shell.dismiss} onClick={() => { setStatus(''); setError('') }}><Icon name="close" size={16}/></button></div>}
      <div className="studio-body">
        <section className="studio-stage" aria-label={pageName(index)}>
          <div className="studio-page"><StudioCanvas draft={draft} index={index} selected={selected} onSelect={choose} onPhoto={setPhoto} onExtra={setExtra} label={pageName(index)}
            labels={{ photo: s.photoN, extra: s.textItem, day: date => new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(date + 'T00:00:00Z')) }}/></div>
          <div className="studio-foot">
            {draft.pages.length > 1 && <button className="icon-btn" aria-label={s.previous} disabled={!index} onClick={() => go(index - 1)}><Icon name="left"/></button>}
            <strong>{pageName(index)}</strong>
            {draft.pages.length > 1 && <button className="icon-btn" aria-label={s.next} disabled={index === draft.pages.length - 1} onClick={() => go(index + 1)}><Icon name="right"/></button>}
            <button className="btn" onClick={() => { edit(d => ({ ...d, pages: shufflePage(d, index) })); setSelected(null) }}><Icon name="shuffle"/>{s.shuffle}</button>
          </div>
          {draft.pages.length > 1 && <nav ref={strip} className="studio-strip" aria-label={s.pages}>
            {draft.pages.map((_, i) => <button key={i} aria-current={i === index ? 'page' : undefined} onClick={() => go(i)}><PageThumb draft={draft} index={i}/><span>{calendar && i ? pageName(i).slice(0, 3) : pageName(i)}</span></button>)}
          </nav>}
        </section>
        <aside className="studio-panel">
          <div className="studio-tabs" role="tablist">
            {tabs.map(([key, icon]) => <button key={key} role="tab" aria-selected={tab === key} onClick={() => setTab(key)}><Icon name={icon} size={20}/>{s.tabs[key]}</button>)}
          </div>
          <div className="studio-tab" role="tabpanel" aria-label={s.tabs[tab]}>
            {tab === 'look' && <LookTab {...shared}/>}
            {tab === 'layout' && <LayoutTab {...shared}/>}
            {tab === 'photos' && <PhotosTab {...shared}/>}
            {tab === 'text' && <TextTab {...shared}/>}
            {tab === 'dates' && <DatesTab {...shared}/>}
            {tab === 'details' && <DetailsTab {...shared} go={go}/>}
          </div>
        </aside>
      </div>
    </div>
  )
}

function LookTab({ s, draft, index, edit, setSelected }) {
  const [words, setWords] = useState(''), [busy, setBusy] = useState(false), [note, setNote] = useState(''), [made, setMade] = useState([])
  const mine = useMemo(() => looksFromPalette(draft.palette, s.photoLooks), [draft.palette])
  const use = look => { edit(d => applyLook(d, look)); setSelected(null) }
  const create = async e => {
    e.preventDefault()
    const text = words.trim()
    if (!text) return
    setBusy(true); setNote('')
    let look = null, failed = false
    try {
      const { data } = await axios.get('/api/ai/status')
      if (data.configured) look = normalizeLook((await axios.post('/api/ai/look', { prompt: text, kind: draft.kind, photo_colors: draft.palette || [] })).data)
    } catch { failed = true }
    look ||= lookFromWords(text)
    setBusy(false)
    if (!look) { setNote(failed ? s.aiFailed : s.noIdea); return }
    if (failed) setNote(s.aiFallback)
    setMade(list => [look, ...list].slice(0, 6)); use(look)
  }
  const sample = index
  const list = (title, looks) => looks.length > 0 && <><h3>{title}</h3><div className="look-grid">{looks.map((look, i) =>
    <LookCard key={look.name + i} draft={draft} index={sample} look={look} name={s.lookNames[look.name] || look.name} on={JSON.stringify(normalizeLook(look)) === JSON.stringify(draft.look)} onUse={use}/>)}</div></>
  return <>
    <form className="ask" onSubmit={create}>
      <label htmlFor="look-words">{s.describeLook}</label>
      <textarea id="look-words" rows={2} maxLength={500} placeholder={s.describeHint} value={words} onChange={e => setWords(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) create(e) }}/>
      <button className="btn btn-primary" disabled={busy || !words.trim()}>{busy ? <><span className="spinner"/>{s.creating}</> : s.createLook}</button>
      {note && <p role="status">{note}</p>}
    </form>
    {list(s.yourLooks, made)}
    {list(s.fromPhotos, mine)}
    {list(s.allLooks, LOOKS)}
    <h3>{s.colors}</h3>
    <div className="color-row">{['paper', 'accent', 'second'].map(key => <label key={key}><input type="color" value={draft.look[key]} disabled={draft.look.decor === 'seasons' && draft.kind === 'calendar' && index > 0} onChange={e => { const value = e.target.value; edit(d => ({ ...d, look: normalizeLook({ ...d.look, [key]: value }) }), 'color' + key) }}/>{s.colorNames[key]}</label>)}</div>
    <h3>{s.titleFont}</h3>
    <FontPicker value={draft.look.display} sample={s.fontSample} onPick={display => edit(d => ({ ...d, look: { ...d.look, display } }))}/>
  </>
}
function LookCard({ draft, index, look, name, on, onUse }) {
  const preview = useMemo(() => applyLook(draft, look), [draft.pages[index], draft.look.frame, draft.size, draft.events, draft.title, draft.year, look])
  return <button className="look-card" aria-pressed={on} onClick={() => onUse(look)}><PageThumb draft={preview} index={index}/><span>{name}</span></button>
}
function FontPicker({ value, sample, onPick }) {
  return <div className="font-grid">{DISPLAY_FONTS.map(key => <button key={key} type="button" aria-pressed={value === key} aria-label={FONTS[key].name} style={{ fontFamily: family(key), fontSize: 19 * FONTS[key].scale ** .6 }} onClick={() => onPick(key)}>{sample}</button>)}</div>
}

function LayoutTab({ s, draft, index, page, editPage, setSelected }) {
  const choices = useMemo(() => layoutChoices(draft, index), [draft.pages, draft.pool, draft.size, index])
  const groups = [...new Set(choices.map(c => c.photos.length))].sort((a, b) => a - b)
  return <>{groups.map(count => <section key={count}><h3>{count ? s.photoCount(count) : s.noPhotosLayout}</h3><div className="look-grid">
    {choices.filter(c => c.photos.length === count).map(choice => <LayoutCard key={layoutKey(choice)} {...{ draft, index, choice }} label={`${s.photoCount(count)}, ${s.arrange[choice.arrange]}`} on={layoutKey(choice) === layoutKey(page)}
      onUse={() => { editPage({ arrange: choice.arrange, template: choice.template, photos: choice.photos }); setSelected(null) }}/>)}
  </div></section>)}</>
}
function LayoutCard({ draft, index, choice, on, onUse, label }) {
  const preview = useMemo(() => ({ ...draft, pages: draft.pages.map((p, i) => i === index ? { ...p, ...choice, extras: [] } : p) }), [draft.look, draft.size, draft.events, choice, index])
  return <button className="look-card" aria-pressed={on} aria-label={label} onClick={onUse}><PageThumb draft={preview} index={index}/></button>
}

function PhotosTab({ s, draft, index, page, edit, editPage, selected, setSelected, setPhoto, setError }) {
  const [albums, setAlbums] = useState([]), [busy, setBusy] = useState(false), [limit, setLimit] = useState(60), [note, setNote] = useState('')
  useEffect(() => { axios.get('/api/albums').then(r => setAlbums(r.data)).catch(() => {}) }, [])
  const at = selected?.type === 'photo' ? selected.i : -1, photo = page.photos[at], day = selected?.type === 'day' ? selected.date : ''
  const used = useMemo(() => new Set(draft.pages.flatMap(p => p.photos.map(x => x?.id))), [draft.pages])
  const month = draft.kind === 'calendar' && index ? String(index).padStart(2, '0') : ''
  const pool = useMemo(() => [...draft.pool].sort((a, b) => (month ? (b.date.slice(5, 7) === month) - (a.date.slice(5, 7) === month) : 0) || b.score - a.score), [draft.pool, month])
  const relay = photos => { const { cost, ...rest } = layOut(draft, index, photos, { arrangeAs: page.arrange === 'full' && photos.length > 1 ? 'inset' : page.arrange === 'snaps' && photos.length === 1 ? 'inset' : page.arrange }); editPage(rest) }
  const pick = p => {
    setNote('')
    if (day) { edit(d => ({ ...d, day_photos: { ...d.day_photos, [day]: slim(p) } })); return }
    if (at >= 0) {
      // Choosing a photo already on this page swaps the two.
      const other = page.photos.findIndex((x, i) => i !== at && x?.id === p.id)
      editPage(pg => ({ photos: pg.photos.map((x, i) => i === at ? (other >= 0 ? pg.photos[other] : slim(p)) : i === other ? pg.photos[at] : x) }))
      return
    }
    if (page.photos.some(x => x?.id === p.id)) { setNote(s.alreadyHere); return }
    if (page.photos.length >= 6) { setNote(s.pageFull); return }
    relay([...page.photos.filter(Boolean), slim(p)])
  }
  const add = async e => {
    const album = e.target.value
    e.target.value = ''
    if (!album) return
    setBusy(true)
    try {
      const { data } = await axios.post('/api/photo-pick', { album_ids: [album] })
      edit(d => { const have = new Set(d.pool.map(p => p.id)); return { ...d, pool: [...d.pool, ...data.photos.filter(p => !have.has(p.id))].slice(-400) } })
    } catch { setError(s.makeError) } finally { setBusy(false) }
  }
  return <>
    {photo ? <div className="picked">
      <img src={thumb(photo.id)} alt=""/>
      <div><label>{s.zoom}<input type="range" min={1} max={3} step={.02} value={photo.zoom} onChange={e => setPhoto(at, { zoom: Number(e.target.value) }, 'zoom')}/></label>
        <p>{s.photoHelp}</p>
        <div className="row"><button className="btn btn-sm" onClick={() => setSelected(null)}>{s.done}</button>
          {page.photos.length > 1 && <button className="btn btn-sm btn-ghost" onClick={() => { relay(page.photos.filter((x, i) => x && i !== at)); setSelected(null) }}>{s.removePhoto}</button>}</div></div>
    </div> : <p className="tip">{day ? s.pickForDay : s.photosTip}</p>}
    {note && <p role="status" className="tip strong">{note}</p>}
    <div className="photo-grid">{pool.slice(0, limit).map(p => <button key={p.id} aria-label={[p.place, p.date.slice(0, 10)].filter(Boolean).join(', ') || s.photo} aria-pressed={photo?.id === p.id || (day && draft.day_photos[day]?.id === p.id) || false} className={used.has(p.id) ? 'used' : ''} onClick={() => pick(p)}>
      <img src={thumb(p.id)} alt="" loading="lazy"/>{used.has(p.id) && <i><Icon name="check" size={13}/></i>}</button>)}</div>
    {pool.length > limit && <button className="btn" onClick={() => setLimit(v => v + 60)}>{s.more}</button>}
    <label className="field">{s.addAlbum}<select disabled={busy} defaultValue="" onChange={add}><option value="">{busy ? s.making : s.chooseAlbum}</option>{albums.map(a => <option key={a.id} value={a.id}>{a.albumName}</option>)}</select></label>
    <button className="btn" onClick={() => { if (window.confirm(s.redesignConfirm)) { edit(d => autoDesign(d)); setSelected(null) } }}><Icon name="design"/>{s.redesign}</button>
  </>
}

function TextTab({ s, lang, draft, index, page, selected, setSelected, setExtra, removeExtra, addExtra }) {
  const look = pageLook(draft, index), extra = selected?.type === 'extra' && page.extras.find(x => x.id === selected.id)
  const frame = useMemo(() => buildScene(draft, index, measure), [draft, index])
  const first = frame.nodes.find(n => n.t === 'photo' && n.ref !== undefined)
  const spot = first ? { x: Math.min(.8, Math.max(.2, (first.x + first.w / 2) / frame.w)), y: Math.min(.95, (first.y + first.h * .82) / frame.h) } : { x: .5, y: .3 }
  const about = draft.pool.find(p => p.id === page.photos[0]?.id)
  const when = about?.date ? new Intl.DateTimeFormat(lang, { month: 'long', year: 'numeric' }).format(new Date(about.date)) : ''
  const ideas = [about?.place, when, [about?.place?.split(',')[0], when].filter(Boolean).join(' · ')].filter((v, i, all) => v && all.indexOf(v) === i)
  const add = (text, style) => addExtra(newExtra('text', { ...spot, text, font: look.display, size: .06, color: '#ffffff', style: 'shadow', ...style }))
  if (extra?.kind === 'text') return <div className="stack">
    <label className="field">{s.textLabel}<textarea rows={3} maxLength={400} autoFocus value={extra.text} onFocus={e => e.target.select()} onChange={e => setExtra(extra.id, { text: e.target.value }, 'type' + extra.id)}/></label>
    <FontPicker value={extra.font} sample={s.fontSample} onPick={font => setExtra(extra.id, { font })}/>
    <div className="segmented" role="group" aria-label={s.background}>{['plain', 'shadow', 'label'].map(style => <button key={style} aria-pressed={extra.style === style} onClick={() => setExtra(extra.id, { style })}>{s.styles[style]}</button>)}</div>
    <Swatches s={s} look={look} value={extra.color} onPick={(color, group) => setExtra(extra.id, { color }, group)}/>
    <Sliders s={s} extra={extra} max={.3} setExtra={setExtra}/>
    <div className="row"><button className="btn" onClick={() => setSelected(null)}>{s.done}</button><button className="btn btn-ghost" onClick={() => removeExtra(extra.id)}><Icon name="trash"/>{s.remove}</button></div>
  </div>
  if (extra) return <div className="stack">
    <Swatches s={s} look={look} value={extra.color || look.accent} onPick={(color, group) => setExtra(extra.id, { color }, group)}/>
    <Sliders s={s} extra={extra} max={.6} setExtra={setExtra}/>
    <div className="row"><button className="btn" onClick={() => setSelected(null)}>{s.done}</button><button className="btn btn-ghost" onClick={() => removeExtra(extra.id)}><Icon name="trash"/>{s.remove}</button></div>
  </div>
  return <>
    <h3>{s.addText}</h3>
    <div className="text-styles">
      <button onClick={() => add(s.sampleTitle, { size: .1 })} style={{ fontFamily: family(look.display), fontSize: 26 }}>{s.textTitle}</button>
      <button onClick={() => add(s.sampleNote, { font: 'caveat', size: .075, rot: -4 })} style={{ fontFamily: family('caveat'), fontSize: 25 }}>{s.textNote}</button>
      <button onClick={() => add(s.sampleCaption, { font: 'bodybold', size: .032, style: 'label', color: '#1b1d1f' })} style={{ fontFamily: family('bodybold'), fontSize: 15 }}>{s.textCaption}</button>
    </div>
    {ideas.length > 0 && <><h3>{s.fromPhoto}</h3><div className="chips">{ideas.map(text => <button key={text} className="chip" onClick={() => add(text, { size: .05 })}>{text}</button>)}</div></>}
    <h3>{s.stickers}</h3>
    <div className="sticker-grid">{STICKERS.map(name => <button key={name} aria-label={s.stickerNames[name]} title={s.stickerNames[name]} onClick={() => addExtra(newExtra('sticker', { ...spot, name, size: .14 }))}>
      <svg viewBox="-50 -50 100 100" aria-hidden="true">{MOTIFS[name].map((part, i) => <path key={i} d={part.d} fill={part.fill ? { a: look.accent, b: look.second, c: '#e3e8e6', p: '#fff', i: look.ink }[part.fill] : 'none'} stroke={part.stroke && { a: look.accent, b: look.second, p: '#fff', i: '#46524d' }[part.stroke]} strokeWidth={part.width} strokeLinecap="round" strokeLinejoin="round"/>)}</svg></button>)}</div>
  </>
}
function Swatches({ s, look, value, onPick }) {
  const colors = [...new Set(['#ffffff', '#1b1d1f', look.ink, look.accent, look.second])]
  return <div className="swatches" role="group" aria-label={s.color}>{colors.map(c => <button key={c} aria-label={c} aria-pressed={value === c} style={{ background: c }} onClick={() => onPick(c)}/>)}<input type="color" aria-label={s.otherColor} value={value} onChange={e => onPick(e.target.value, 'extracolor')}/></div>
}
function Sliders({ s, extra, max, setExtra }) {
  return <><label className="field">{s.sizeLabel}<input type="range" min={.02} max={max} step={.002} value={extra.size} onChange={e => setExtra(extra.id, { size: Number(e.target.value) }, 'size')}/></label>
    <label className="field">{s.tilt}<input type="range" min={-45} max={45} step={1} value={extra.rot} onChange={e => setExtra(extra.id, { rot: Number(e.target.value) }, 'tilt')}/></label></>
}

function DatesTab({ s, lang, draft, index, edit, selected, setSelected, setTab, setStatus }) {
  const date = selected?.type === 'day' ? selected.date : ''
  const show = key => new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(key + 'T00:00:00Z'))
  const prefix = index ? eventKey(draft.year, index - 1, 1).slice(0, 7) : String(draft.year)
  const rows = [...new Set([...Object.keys(draft.events), ...Object.keys(draft.day_photos)])].filter(k => k.startsWith(prefix)).sort()
  const label = (key, value) => edit(d => { const events = { ...d.events }; if (value.trim()) events[key] = value; else delete events[key]; return { ...d, events } }, 'event' + key)
  const noPhoto = key => edit(d => { const day_photos = { ...d.day_photos }; delete day_photos[key]; return { ...d, day_photos } })
  return <>
    <ImportDates year={draft.year} language={draft.language} events={draft.events} onApply={(events, message) => { edit({ events }); setStatus(message) }}/>
    {date ? <div className="stack">
      <DayText key={date} title={show(date)} hint={s.dayHint} value={draft.events[date] || ''} onChange={value => label(date, value)}/>
      <div className="row"><button className="btn btn-sm" onClick={() => setTab('photos')}><Icon name="photos"/>{draft.day_photos[date] ? s.changeDayPhoto : s.addDayPhoto}</button>
        {draft.day_photos[date] && <button className="btn btn-sm btn-ghost" onClick={() => noPhoto(date)}>{s.removePhoto}</button>}
        <button className="btn btn-sm btn-ghost" onClick={() => setSelected(null)}>{s.done}</button></div>
    </div> : <p className="tip">{index ? s.datesTip : s.datesCoverTip}</p>}
    {rows.length > 0 && <ul className="date-list">{rows.map(key => <li key={key}><button onClick={() => index && setSelected({ type: 'day', date: key })} disabled={!index}><span>{show(key)}</span>{draft.events[key] || s.photo}</button>
      <button className="icon-btn" aria-label={`${s.remove}: ${draft.events[key] || show(key)}`} onClick={() => { edit(d => { const events = { ...d.events }, day_photos = { ...d.day_photos }; delete events[key]; delete day_photos[key]; return { ...d, events, day_photos } }) }}><Icon name="close" size={15}/></button></li>)}</ul>}
  </>
}
// Keeps spaces while typing; the saved label is only ever non-blank.
function DayText({ title, hint, value, onChange }) {
  const [text, setText] = useState(value)
  useEffect(() => { if (value.trim() !== text.trim()) setText(value) }, [value])
  return <label className="field">{title}<input maxLength={40} autoFocus placeholder={hint} value={text} onChange={e => { setText(e.target.value); onChange(e.target.value) }}/></label>
}

function DetailsTab({ s, draft, edit, go }) {
  const calendar = draft.kind === 'calendar', card = draft.kind === 'card'
  const field = (key, max) => <label className="field">{s.fields[key]}<input maxLength={max} value={draft[key]} onChange={e => edit({ [key]: e.target.value }, 'field' + key)}/></label>
  return <div className="stack">
    {field('title', 80)}
    {!calendar && field('subtitle', 120)}
    {card && <><label className="field">{s.fields.message}<textarea rows={6} maxLength={1200} value={draft.message} onFocus={() => go(1)} onChange={e => edit({ message: e.target.value }, 'message')}/></label>{field('signature', 80)}</>}
    {calendar && <label className="field">{s.year}<input type="number" min={1900} max={2200} defaultValue={draft.year} key={draft.year} onBlur={e => { const year = Number(e.target.value); if (year >= 1900 && year <= 2200 && year !== draft.year) edit(d => moveYear(d, year)); else e.target.value = draft.year }} onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()}/></label>}
    <label className="field">{s.size}<select value={draft.size} onChange={e => edit({ size: e.target.value })}>{[...new Set([...KIND_SIZES[draft.kind], draft.size])].map(key => <option key={key} value={key}>{s.sizes[key]}</option>)}</select></label>
    {calendar && <><label className="field">{s.weekStart}<select value={draft.week_start} onChange={e => edit({ week_start: e.target.value })}><option value="sunday">{s.sunday}</option><option value="monday">{s.monday}</option></select></label>
      <label className="field">{s.language}<select value={draft.language} onChange={e => edit({ language: e.target.value })}><option value="en">English</option><option value="it">Italiano</option></select></label></>}
  </div>
}

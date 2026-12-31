import { useEffect, useState } from 'react'
import axios from 'axios'
import { useLang } from '../i18n.jsx'
import Icon from '../components/Icon'
import { OCCASIONS } from './auto'
import { KIND_SIZES } from './scene'

/** One screen: pick albums, answer at most three short questions, get a finished design. */
export default function StudioSetup({ kind, busy, error, onMake }) {
  const { lang, t } = useLang(), s = t.studio, k = s[kind]
  const [albums, setAlbums] = useState(null)
  const [failed, setFailed] = useState(false)
  const [picked, setPicked] = useState([])
  const [query, setQuery] = useState('')
  const [occasion, setOccasion] = useState('christmas')
  const now = new Date()
  const [year, setYear] = useState(now.getFullYear() + (now.getMonth() > 1 ? 1 : 0))
  const [title, setTitle] = useState('')
  const [size, setSize] = useState(lang === 'it' ? { calendar: 'a4-tall', card: 'a6-tall', print: 'a3-tall' }[kind] : KIND_SIZES[kind][kind === 'print' ? 2 : 0])
  useEffect(() => { axios.get('/api/albums').then(r => setAlbums(r.data)).catch(() => { setAlbums([]); setFailed(true) }) }, [])
  const toggle = id => setPicked(list => list.includes(id) ? list.filter(x => x !== id) : [...list, id])
  const shown = (albums || []).filter(a => a.albumName.toLowerCase().includes(query.trim().toLowerCase()))
  const make = () => {
    const words = kind === 'card' ? { title: s.occasions[occasion].title, message: s.occasions[occasion].message, signature: title } : { title }
    const name = kind === 'card' ? s.occasions[occasion].name : title.trim() || (kind === 'calendar' ? `${k.name} ${year}` : albums.find(a => a.id === picked[0])?.albumName || k.name)
    onMake({ albums: picked, size, year, occasion, ...words, name: name.slice(0, 100) })
  }

  return (
    <div className="setup">
      <header className="page-header"><h1>{k.title}</h1><p>{k.intro}</p></header>
      <div className="page-body">
        {error && <p role="alert" className="form-error">{error}</p>}
        {kind === 'card' && (
          <fieldset className="setup-block"><legend>{s.occasion}</legend>
            <div className="chips">{Object.keys(OCCASIONS).map(key => <button key={key} type="button" className="chip" aria-pressed={occasion === key} onClick={() => setOccasion(key)}>{s.occasions[key].name}</button>)}</div>
          </fieldset>
        )}
        <div className="setup-block">
          <div className="setup-head"><h2>{s.choosePhotos}</h2>
            {albums?.length > 8 && <label className="search"><Icon name="search"/><input className="form-input" type="search" placeholder={t.create.search} aria-label={t.create.search} value={query} onChange={e => setQuery(e.target.value)}/></label>}
          </div>
          {failed && <p role="alert" className="form-error">{s.albumsError}</p>}
          {!albums && <p role="status">{s.loadingAlbums}</p>}
          <div className="album-grid setup-albums">
            {shown.map(a => (
              <button type="button" key={a.id} className="album-card" aria-pressed={picked.includes(a.id)} onClick={() => toggle(a.id)}>
                <span className="album-thumb">{a.albumThumbnailAssetId && <img src={`/api/thumb/${encodeURIComponent(a.albumThumbnailAssetId)}?size=preview`} alt="" loading="lazy"/>}
                  {picked.includes(a.id) && <span className="album-check"><Icon name="check"/></span>}</span>
                <span className="album-info"><strong>{a.albumName}</strong><span>{s.photoCount(a.assetCount || 0)}</span></span>
              </button>
            ))}
          </div>
        </div>
      </div>
      <form className="setup-bar" onSubmit={e => { e.preventDefault(); make() }}>
        {kind === 'calendar' && <label>{s.year}<input type="number" min={1900} max={2200} value={year} onChange={e => setYear(Number(e.target.value))}/></label>}
        <label className="grow">{kind === 'card' ? s.signature : s.titleField}<input maxLength={80} value={title} placeholder={k.placeholder} onChange={e => setTitle(e.target.value)}/></label>
        <label>{s.size}<select value={size} onChange={e => setSize(e.target.value)}>{KIND_SIZES[kind].map(key => <option key={key} value={key}>{s.sizes[key]}</option>)}</select></label>
        <button className="btn btn-primary btn-lg" disabled={!picked.length || !!busy || year < 1900 || year > 2200}>{busy ? <><span className="spinner"/>{busy}</> : k.make}</button>
      </form>
    </div>
  )
}

import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import axios from 'axios'
import { useLang } from '../i18n.jsx'
import Icon from './Icon'
import { rangeOf, recentYears } from '../utils/photoRange'
import './fine.css'

const portrait = id => `/api/people/${encodeURIComponent(id)}/thumb`
const thumb = id => `/api/thumb/${encodeURIComponent(id)}?size=preview`
const flip = id => list => list.includes(id) ? list.filter(x => x !== id) : [...list, id]
const FIRST = 24

/** Where the photos come from: people the library recognizes, or albums. */
export function usePhotoSource() {
  const { lang } = useLang()
  const [people, setPeople] = useState(null)
  const [reason, setReason] = useState('')
  const [albums, setAlbums] = useState(null)
  const [albumsFailed, setAlbumsFailed] = useState(false)
  const [chosenMode, setMode] = useState('')
  const [who, setWho] = useState([])
  const [picked, setPicked] = useState([])
  const [when, setWhen] = useState('recent')
  useEffect(() => {
    axios.get('/api/people').then(r => { setPeople(r.data.people); setReason(r.data.reason) }).catch(() => { setPeople([]); setReason('unavailable') })
    axios.get('/api/albums').then(r => setAlbums([...r.data].sort((a, b) => new Date(b.endDate || 0) - new Date(a.endDate || 0)))).catch(() => { setAlbums([]); setAlbumsFailed(true) })
  }, [])
  const mode = chosenMode || (people && !people.length ? 'albums' : 'people')
  const chosenPeople = who.map(id => people?.find(p => p.id === id)).filter(Boolean)
  const chosenAlbums = picked.map(id => albums?.find(a => a.id === id)).filter(Boolean)
  const names = (mode === 'people' ? chosenPeople.map(p => p.name) : chosenAlbums.map(a => a.albumName))

  /** Albums to read. When the last year holds too few photos of someone, earlier ones are used as well. */
  const resolve = async (enough = 1) => {
    if (mode === 'albums') return { albums: chosenAlbums, people: [], wider: false }
    const name = new Intl.ListFormat(lang, { type: 'conjunction' }).format(names).slice(0, 200)
    const ask = range => axios.post('/api/people-album', { people: who, name, ...range }).then(r => r.data, e => { if (e.response?.status === 422) return null; throw e })
    let album = await ask(rangeOf(when)), wider = false
    if (when === 'recent' && (album?.assetCount || 0) < enough) {
      const all = await ask({})
      if ((all?.assetCount || 0) > (album?.assetCount || 0)) { album = all; wider = true }
    }
    if (!album) throw Object.assign(new Error('No photos'), { response: { status: 422 } })
    return { albums: [album], people: who, wider }
  }
  return { mode, setMode, people, reason, albums, albumsFailed, who, setWho, picked, setPicked, when, setWhen, chosenPeople, chosenAlbums, names, ready: names.length > 0, resolve }
}

export default function PhotoSource({ source }) {
  const { lang, t } = useLang(), s = t.source
  const { mode, setMode, people, reason, albums, albumsFailed, who, setWho, picked, setPicked, when, setWhen } = source
  const [query, setQuery] = useState('')
  const [all, setAll] = useState(false)
  const words = query.trim().toLocaleLowerCase(lang)
  const list = mode === 'people' ? people : albums
  const found = (list || []).filter(x => (x.name || x.albumName || '').toLocaleLowerCase(lang).includes(words))
  const shown = all || words ? found : found.slice(0, FIRST)
  const swap = next => { setMode(next); setQuery(''); setAll(false) }
  const nobody = people && !people.length

  return (
    <div className="source">
      <div className="source-head">
        <div className="pill-tabs" role="group" aria-label={s.from}>
          {['people', 'albums'].map(key => <button key={key} type="button" aria-pressed={mode === key} onClick={() => swap(key)}>{s[key]}</button>)}
        </div>
        {list?.length > 12 && <label className="search"><Icon name="search"/><input className="form-input" type="search" placeholder={s.find[mode]} aria-label={s.find[mode]} value={query} onChange={e => setQuery(e.target.value)}/></label>}
      </div>
      {!list && <p role="status" className="source-note"><span className="spinner"/>{s.loading}</p>}
      {mode === 'people' && nobody && <p className="source-note">{s.nobody[reason || 'empty']} {reason === 'permission' && <Link to="/config">{t.shell.settings}</Link>}</p>}
      {mode === 'albums' && albumsFailed && <p role="alert" className="form-error">{t.studio.albumsError}</p>}
      {mode === 'albums' && albums && !albumsFailed && !albums.length && <p className="source-note">{s.noAlbums}</p>}
      {words && list?.length > 0 && !found.length && <p role="status" className="source-note">{s.notFound}</p>}

      {mode === 'people' ? (
        <div className="people-grid">
          {shown.map(p => <button key={p.id} type="button" className="person" aria-pressed={who.includes(p.id)} onClick={() => setWho(flip(p.id))}>
            <span className="person-face"><img src={portrait(p.id)} alt="" loading="lazy"/>{who.includes(p.id) && <i><Icon name="check" size={16}/></i>}</span>
            <span>{p.name}</span></button>)}
        </div>
      ) : (
        <div className="album-grid fine-albums">
          {shown.map(a => <button key={a.id} type="button" className="album-card" aria-pressed={picked.includes(a.id)} onClick={() => setPicked(flip(a.id))}>
            <span className="album-thumb">{a.albumThumbnailAssetId && <img src={thumb(a.albumThumbnailAssetId)} alt="" loading="lazy"/>}
              {picked.includes(a.id) && <span className="album-check"><Icon name="check"/></span>}</span>
            <span className="album-info"><strong>{a.albumName}</strong><span>{t.studio.photoCount(a.assetCount || 0)}</span></span></button>)}
        </div>
      )}
      {shown.length < found.length && <button type="button" className="quiet" onClick={() => setAll(true)}>{s.showAll(found.length)}</button>}

      {mode === 'people' && who.length > 0 && (
        <div className="source-when"><h2>{s.when}</h2>
          <div className="chips">{['recent', ...recentYears(), 'any'].map(key => <button key={key} type="button" className="chip" aria-pressed={when === key} onClick={() => setWhen(key)}>{s[key] || key}</button>)}</div>
        </div>
      )}
    </div>
  )
}

/** The small overlapping pictures of what is chosen. */
export function ChosenFaces({ source, size }) {
  const pictures = source.mode === 'people' ? source.chosenPeople.map(p => [p.id, portrait(p.id)]) : source.chosenAlbums.filter(a => a.albumThumbnailAssetId).map(a => [a.id, thumb(a.albumThumbnailAssetId)])
  return <span className={`faces${size ? ' ' + size : ''}`} aria-hidden="true">{pictures.slice(0, 4).map(([id, src]) => <img key={id} src={src} alt=""/>)}</span>
}

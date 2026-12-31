import { useState, useEffect } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import axios from 'axios'
import { useT } from '../i18n.jsx'
import { openSavedBook } from '../utils/bookSession'
import Icon from '../components/Icon'
import ProductArt from '../components/ProductArt'

function Project({ title, meta, photo, onOpen, onDelete, deleteLabel }) {
  return (
    <div className="project">
      <button type="button" className="project-open" onClick={onOpen}>
        <span className="project-cover">
          {photo ? <img src={`/api/thumb/${encodeURIComponent(photo)}?size=preview`} alt="" loading="lazy"/> : <Icon name="pages" size={32}/>}
        </span>
        <strong>{title}</strong>
        <span>{meta}</span>
      </button>
      {onDelete && <button type="button" className="icon-btn" aria-label={`${deleteLabel}: ${title}`} onClick={onDelete}><Icon name="trash"/></button>}
    </div>
  )
}

export default function HomePage({ status }) {
  const t = useT()
  const th = t.home
  const navigate = useNavigate()
  const [projects, setProjects] = useState([])
  const [calendars, setCalendars] = useState([])
  const [photos, setPhotos] = useState([])
  const [showAll, setShowAll] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    axios.get('/api/projects').then(r => setProjects(r.data || [])).catch(() => {})
    axios.get('/api/calendars').then(r => setCalendars(r.data || [])).catch(() => {})
    axios.get('/api/albums')
      .then(r => setPhotos((r.data || []).map(a => a.albumThumbnailAssetId).filter(Boolean).slice(0, 4)))
      .catch(() => {})
  }, [])

  const openBook = async id => {
    try {
      openSavedBook(id, (await axios.get(`/api/projects/${id}`)).data)
      navigate('/preview')
    } catch { setError(th.loadError) }
  }
  const deleteBook = async p => {
    if (!window.confirm(t.preview.projectDeleteConfirm(p.name))) return
    await axios.delete(`/api/projects/${p.id}`)
    setProjects(list => list.filter(x => x.id !== p.id))
  }

  const deleteStudio = async c => {
    if (!window.confirm(t.preview.projectDeleteConfirm(c.name))) return
    await axios.delete(`/api/calendars/${c.id}`)
    setCalendars(list => list.filter(x => x.id !== c.id))
  }

  const connection = status.connected === null ? t.connection.checking
    : !status.connected ? t.connection.disconnected
    : status.sourceType === 'local' ? t.connection.connectedLocal : t.connection.connected
  const shown = showAll ? projects : projects.slice(0, 8)

  return (
    <div className="home">
      {status.connected === false && (
        <div className="callout" role="status">
          <span>{th.disconnected}</span>
          <Link className="btn" to="/config">{th.openSettings}</Link>
        </div>
      )}
      <section className="hero">
        <div>
          <h1>{th.heroTitle}</h1>
          <p>{th.heroText}</p>
          <div className="hero-actions">
            <Link className="btn btn-primary btn-lg" to="/albums">{th.startBook}</Link>
            <Link className="btn btn-lg" to="/calendar">{th.startCalendar}</Link>
          </div>
        </div>
        <div className="hero-art"><ProductArt kind="book" photos={photos}/></div>
      </section>

      {(projects.length > 0 || calendars.length > 0) && (
        <section>
          <h2 className="section-title">{th.recent}</h2>
          {error && <p role="alert" className="mb-4">{error}</p>}
          <div className="project-grid">
            {shown.map(p => (
              <Project key={p.id} title={p.name || th.unnamedProject} photo={p.cover_asset_id}
                meta={[p.album_name, t.preview.pages(p.page_count)].filter(Boolean).join(' · ')}
                onOpen={() => openBook(p.id)} onDelete={() => deleteBook(p)} deleteLabel={th.deleteProjectTitle}/>
            ))}
            {(showAll ? calendars : calendars.slice(0, 8)).map(c => (
              <Project key={c.id} title={c.name} photo={c.cover_asset_id} meta={th.kindMeta[c.kind](c.year)}
                onOpen={() => navigate(`${{ calendar: '/calendar', card: '/cards', print: '/prints' }[c.kind]}?project=${encodeURIComponent(c.id)}`)}
                onDelete={() => deleteStudio(c)} deleteLabel={th.deleteProjectTitle}/>
            ))}
          </div>
          {!showAll && (projects.length > 8 || calendars.length > 8) && <button className="btn mb-4" onClick={() => setShowAll(true)}>{th.showAll}</button>}
        </section>
      )}

      <section>
        <h2 className="section-title">{th.products}</h2>
        <div className="product-grid">
          {[['book', '/albums'], ['calendar', '/calendar'], ['card', '/cards'], ['print', '/prints']].map(([kind, to]) => (
            <Link key={kind} className="product" to={to}>
              <span className="product-stage"><ProductArt kind={kind} photos={photos}/></span>
              <h3>{th[kind]}</h3><p>{th[`${kind}Text`]}</p>
            </Link>
          ))}
        </div>
      </section>

      <footer className="home-foot">
        <span><i className={`conn-dot${status.connected ? ' ok' : status.connected === false ? ' err' : ''}`}/>{connection}</span>
        <span>v{status.version}</span>
        {status.update && <a href={status.update.url} target="_blank" rel="noreferrer">{t.app.updateTooltip(status.update.version)}</a>}
      </footer>
    </div>
  )
}

import { useState, useEffect, createContext, useContext } from 'react'

export const SourceContext = createContext('immich')
import { BrowserRouter, Routes, Route, Link, NavLink, useLocation } from 'react-router-dom'
import axios from 'axios'
import { useT } from './i18n.jsx'
import { version as APP_VERSION } from '../package.json'

const GITHUB_REPO = 'romaruss/ImmichPhotoBook'

function isNewer(current, latest) {
  const a = current.split('.').map(Number)
  const b = latest.split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    if ((b[i] || 0) > (a[i] || 0)) return true
    if ((b[i] || 0) < (a[i] || 0)) return false
  }
  return false
}
import ConfigPage from './pages/ConfigPage'
import HomePage from './pages/HomePage'
import ProfilesPage from './pages/ProfilesPage'
import AlbumsPage from './pages/AlbumsPage'
import PreviewPage from './pages/PreviewPage'
import DeepConfigPage from './pages/DeepConfigPage'
import StudioPage from './pages/StudioPage'
import Icon from './components/Icon'
import { hasDraft } from './utils/bookSession'

function Shell() {
  const t = useT()
  const location = useLocation()
  const [connected, setConnected] = useState(null)
  const [latestVersion, setLatestVersion] = useState(null)
  const [demoMode, setDemoMode] = useState(false)
  const [demoDismissed, setDemoDismissed] = useState(false)
  const [devTools, setDevTools] = useState(false)
  const [sourceType, setSourceType] = useState('immich')
  const [menuOpen, setMenuOpen] = useState(false)

  useEffect(() => {
    axios.get('/api/config/test')
      .then(r => {
        setConnected(r.data.connected)
        setDemoMode(!!r.data.demo)
        setDevTools(!!r.data.dev_tools)
        setSourceType(r.data.source_type || 'immich')
      })
      .catch(() => setConnected(false))
  }, [])

  useEffect(() => {
    fetch(`https://api.github.com/repos/${GITHUB_REPO}/tags`)
      .then(r => r.json())
      .then(d => {
        if (!Array.isArray(d) || !d.length) return
        const tags = d.map(t => (t.name||'').replace(/^v/,'')).filter(Boolean)
        const latest = tags.sort((a,b) => {
          const av = a.split('.').map(Number), bv = b.split('.').map(Number)
          for (let i=0;i<3;i++) { if ((bv[i]||0)!==(av[i]||0)) return (bv[i]||0)-(av[i]||0) }
          return 0
        })[0]
        if (latest) setLatestVersion(latest)
      })
      .catch(() => {})
  }, [])

  const updateAvailable = latestVersion && isNewer(APP_VERSION, latestVersion)

  useEffect(() => { setMenuOpen(false) }, [location.pathname])

  const status = { connected, sourceType, version: APP_VERSION,
    update: updateAvailable ? { version: latestVersion, url: `https://github.com/${GITHUB_REPO}/releases/latest` } : null }

  return (
    <div className="app-shell">
      <header className="site-header">
        <Link className="brand" to="/">PhotoBook Studio</Link>
        <button className="icon-btn nav-toggle" aria-expanded={menuOpen} aria-controls="site-nav" aria-label={t.shell.menu}
          onClick={() => setMenuOpen(o => !o)}><Icon name={menuOpen ? 'close' : 'menu'} size={22}/></button>
        <nav id="site-nav" className={`site-nav${menuOpen ? ' open' : ''}`} aria-label={t.shell.mainNav}>
          <NavLink to="/albums">{t.shell.books}</NavLink>
          <NavLink to="/calendar">{t.shell.calendars}</NavLink>
          <NavLink to="/cards">{t.shell.cards}</NavLink>
          <NavLink to="/prints">{t.shell.prints}</NavLink>
          <span className="nav-gap"/>
          {hasDraft() && <NavLink to="/preview">{t.shell.editor}</NavLink>}
          <NavLink to="/profiles">{t.shell.formats}</NavLink>
          <NavLink to="/config">{t.shell.settings}</NavLink>
          {devTools && <NavLink to="/deep-config">{t.nav.deepConfig}</NavLink>}
        </nav>
      </header>
      {demoMode && !demoDismissed && (
        <div className="notice">
          <span>{t.shell.demo}</span>
          <button className="icon-btn" aria-label={t.shell.dismiss} onClick={() => setDemoDismissed(true)}><Icon name="close" size={16}/></button>
        </div>
      )}
      <main className="main-content">
        <SourceContext.Provider value={sourceType}>
        <Routes>
          <Route path="/"         element={<HomePage status={status} />} />
          <Route path="/config"   element={<ConfigPage />} />
          <Route path="/profiles" element={<ProfilesPage />} />
          <Route path="/profiles/:pid" element={<ProfilesPage />} />
          <Route path="/albums"   element={<AlbumsPage />} />
          <Route path="/preview"  element={<PreviewPage devTools={devTools} />} />
          <Route path="/calendar" element={<StudioPage key="calendar" kind="calendar" />} />
          <Route path="/cards" element={<StudioPage key="card" kind="card" />} />
          <Route path="/prints" element={<StudioPage key="print" kind="print" />} />
          <Route path="/deep-config" element={<DeepConfigPage />} />
        </Routes>
        </SourceContext.Provider>
      </main>
    </div>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <Shell />
    </BrowserRouter>
  )
}


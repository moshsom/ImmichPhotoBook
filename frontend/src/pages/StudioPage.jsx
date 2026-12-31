import { useEffect, useState } from 'react'
import axios from 'axios'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useLang } from '../i18n.jsx'
import { loadFonts } from '../studio/fonts'
import { newDraft, autoDesign, OCCASIONS } from '../studio/auto'
import { looksFromPalette } from '../studio/looks'
import StudioSetup from '../studio/StudioSetup'
import StudioEditor from '../studio/StudioEditor'
import '../studio/studio.css'

const PATHS = { calendar: '/calendar', card: '/cards', print: '/prints' }
const thumb = id => `/api/thumb/${encodeURIComponent(id)}`
const shapeOf = id => new Promise(done => { const img = new Image(); img.onload = () => done(img.naturalWidth / img.naturalHeight || 1.5); img.onerror = () => done(1.5); img.src = thumb(id) })

/** Projects from the first version know nothing about their photos. Measure them once. */
async function withPool(draft) {
  if (draft.pool.length) return draft
  const ids = [...new Set(draft.pages.flatMap(p => p.photos).filter(Boolean).map(p => p.id))]
  const shapes = Object.fromEntries(await Promise.all(ids.map(async id => [id, await shapeOf(id)])))
  return { ...draft, pool: ids.map(id => ({ id, ar: shapes[id], fx: .5, fy: .42, zoom: 1, score: 0, date: '', place: '' })),
    pages: draft.pages.map(p => ({ ...p, photos: p.photos.map(x => x && { ...x, ar: shapes[x.id] }) })) }
}

export default function StudioPage({ kind }) {
  const { lang, t } = useLang(), s = t.studio
  const [params] = useSearchParams(), navigate = useNavigate()
  const wanted = params.get('project')
  const [project, setProject] = useState(null) // {id, draft}
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!wanted || wanted === project?.id) return
    let active = true
    setBusy(s.opening); setError('')
    Promise.all([axios.get(`/api/calendars/${encodeURIComponent(wanted)}`), loadFonts()])
      .then(async ([r]) => { const draft = await withPool(r.data); if (active) setProject({ id: wanted, draft }) })
      .catch(() => active && setError(s.openError)).finally(() => active && setBusy(''))
    return () => { active = false }
  }, [wanted])
  useEffect(() => { if (!wanted) setProject(null) }, [wanted, kind])

  const make = async ({ albums, ...choices }) => {
    setBusy(s.making); setError('')
    try {
      const [picked] = await Promise.all([axios.post('/api/photo-pick', { album_ids: albums }), loadFonts()])
      const { photos, palette } = picked.data
      const look = kind === 'card' ? OCCASIONS[choices.occasion] : kind === 'print' ? looksFromPalette(palette, s.photoLooks)[0] : undefined
      const { occasion, ...values } = choices
      const draft = autoDesign(newDraft(kind, { ...values, language: lang, week_start: lang === 'it' ? 'monday' : 'sunday', pool: photos, palette, ...(look ? { look } : {}) }))
      const { data } = await axios.post('/api/calendars', draft)
      setProject({ id: data.id, draft })
      navigate(`${PATHS[kind]}?project=${data.id}`, { replace: false })
    } catch (e) { setError(e.response?.status === 422 ? s.noPhotos : s.makeError) } finally { setBusy('') }
  }

  if (project && project.id === wanted) return <StudioEditor key={project.id} id={project.id} initial={project.draft}/>
  if (wanted && !error) return <div className="studio-wait" role="status"><span className="spinner"/>{busy || s.opening}</div>
  return <StudioSetup key={kind} kind={kind} busy={busy} error={error} onMake={make}/>
}

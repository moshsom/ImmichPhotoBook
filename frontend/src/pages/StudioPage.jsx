import { useEffect, useState } from 'react'
import axios from 'axios'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useLang } from '../i18n.jsx'
import { loadFonts } from '../studio/fonts'
import { newDraft, autoDesign, OCCASIONS } from '../studio/auto'
import { addBirthdays } from '../utils/birthdays'
import { looksFromPalette } from '../studio/looks'
import StudioSetup from '../studio/StudioSetup'
import StudioEditor from '../studio/StudioEditor'
import '../studio/studio.css'

const PATHS = { calendar: '/calendar', card: '/cards', print: '/prints' }
const thumb = id => `/api/thumb/${encodeURIComponent(id)}`
const shapeOf = id => new Promise(done => { const img = new Image(); img.onload = () => done(img.naturalWidth / img.naturalHeight || 1.5); img.onerror = () => done(1.5); img.src = thumb(id) })

/** Projects from the first version know nothing about their photos. Measure them once. */
async function withPool(draft, never) {
  // Photos put aside since then stay on their pages but are not offered or dealt again.
  if (draft.pool.length) { const gone = new Set(never); return draft.pool.some(p => gone.has(p.id)) ? { ...draft, pool: draft.pool.filter(p => !gone.has(p.id)) } : draft }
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
    Promise.all([axios.get(`/api/calendars/${encodeURIComponent(wanted)}`), axios.get('/api/never-use').then(r => r.data.ids).catch(() => []), loadFonts()])
      .then(async ([r, never]) => { const draft = await withPool(r.data, never); if (active) setProject({ id: wanted, draft }) })
      .catch(() => active && setError(s.openError)).finally(() => active && setBusy(''))
    return () => { active = false }
  }, [wanted])
  useEffect(() => { if (!wanted) setProject(null) }, [wanted, kind])

  const make = async ({ source, values, occasion, birthdays }) => {
    setBusy(s.making); setError('')
    try {
      const { albums, people, wider } = await source.resolve(kind === 'calendar' ? 24 : 1)
      const close = birthdays.length ? axios.post('/api/birthday-photos', { people: birthdays.slice(0, 60).map(p => p.id) }).then(r => r.data).catch(() => ({})) : {}
      const [picked, faces] = await Promise.all([axios.post('/api/photo-pick', { album_ids: albums.map(a => a.id) }), close, loadFonts()])
      const { photos, palette } = picked.data
      const look = kind === 'card' ? OCCASIONS[occasion] : kind === 'print' ? looksFromPalette(palette, s.photoLooks)[0] : undefined
      const designed = autoDesign(newDraft(kind, { ...values, language: lang, week_start: lang === 'it' ? 'monday' : 'sunday', pool: photos, palette, people, ...(look ? { look } : {}) }))
      const draft = birthdays.length ? addBirthdays(designed, birthdays, faces) : designed
      const { data } = await axios.post('/api/calendars', draft)
      setProject({ id: data.id, draft, note: wider ? t.source.wider : '' })
      navigate(`${PATHS[kind]}?project=${data.id}`, { replace: false })
    } catch (e) { setError(e.response?.status === 422 ? source.mode === 'people' ? t.source.noPhotos : s.noPhotos : s.makeError) } finally { setBusy('') }
  }

  if (project && project.id === wanted) return <StudioEditor key={project.id} id={project.id} initial={project.draft} note={project.note}/>
  if (wanted && !error) return <div className="studio-wait" role="status"><span className="spinner"/>{busy || s.opening}</div>
  return <StudioSetup key={kind} kind={kind} busy={busy} error={error} onMake={make}/>
}

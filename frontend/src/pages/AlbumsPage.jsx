import { useState, useEffect, useRef, useContext, useMemo } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { createPortal } from 'react-dom'
import axios from 'axios'
import { useLang, useT } from '../i18n.jsx'
import { migrateDividerStyle } from '../components/DividerEditor'
import { SourceContext } from '../App'
import AIPhotoPicker from '../components/AIPhotoPicker'
import FlowSteps from '../components/FlowSteps'
import Icon from '../components/Icon'
import { BOOK_THEMES, bookTheme, bookCover, designBook } from '../utils/bookLooks'
import { looksFromPalette } from '../studio/looks'
import LookPrompt from '../studio/LookPrompt'
import { DividerCanvas } from '../components/DividerEditor'
import { startDraft } from '../utils/bookSession'
import { getPageDims } from '../utils/pageGeometry'

// ── Default config ─────────────────────────────────────────────────────────────
const DEFAULTS = {
  curation_target:       0,
  temporal_clustering:  true,
  event_gap_min:        60,
  favorites_full_page:  true,
  face_crop:            true,
  quality_filter:       true,
  min_quality:          0.51, // about 0.5 MP. 0.6 silently dropped everything below 5 MP.
  remove_duplicates:    true,
  similarity_threshold: 0.83,
  rhythm_alternation:   true,
  density:              75,
  fill_empty_with_map:  true,
  auto_captions:        true,
  photo_badges:         true,
  event_caption_pages:  true,
}

const STORAGE_KEY  = 'photobook_gen_config'
const PRESETS_KEY  = 'photobook_gen_presets'

function loadConfig() {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') } }
  catch { return { ...DEFAULTS } }
}

function loadPresets() {
  try { return JSON.parse(localStorage.getItem(PRESETS_KEY) || '[]') }
  catch { return [] }
}

function savePresetsStorage(presets) {
  localStorage.setItem(PRESETS_KEY, JSON.stringify(presets))
}

// ── SliderInput — top-level so it never remounts on parent state change ────────
// (defining components inside another component causes remount on every render,
//  breaking drag interaction on <input type="range">)
function SliderInput({ value, onChange, label, help, min, max, step, unit, disabled }) {
  const [txt, setTxt] = useState(String(value))
  useEffect(() => setTxt(String(value)), [value])
  const commit = (raw) => {
    const v = parseFloat(raw)
    if (!isNaN(v)) { const cl = Math.min(max, Math.max(min, v)); onChange(cl); setTxt(String(cl)) }
    else setTxt(String(value))
  }
  return (
    <div style={{ marginBottom:14, opacity:disabled?0.4:1 }}>
      <div style={{ display:'flex', alignItems:'center', gap:10, marginBottom:3 }}>
        <label style={{ fontSize:13, color:'var(--text)', flex:1 }}>{label}</label>
        <div style={{ display:'flex', alignItems:'center', gap:6 }}>
          <input type="range" min={min} max={max} step={step}
            value={value} disabled={disabled}
            onChange={e=>{ if(!disabled){ const v=parseFloat(e.target.value); onChange(v); setTxt(String(v)) } }}
            style={{ width:110, accentColor:'var(--accent)', cursor:'pointer' }}/>
          <input type="number" min={min} max={max} step={step}
            value={txt} disabled={disabled}
            onChange={e=>{ if(!disabled){ setTxt(e.target.value); const v=parseFloat(e.target.value); if(!isNaN(v)&&String(v)===e.target.value){ onChange(Math.min(max,Math.max(min,v))) } } }}
            onBlur={e=>!disabled&&commit(e.target.value)}
            onKeyDown={e=>{ if(e.key==='Enter'){ commit(e.target.value); e.target.blur() } }}
            style={{ width:58, textAlign:'right', background:'var(--bg3)',
              border:'1px solid var(--border)', color:'var(--text)',
              borderRadius:4, padding:'3px 6px', fontSize:12 }}/>
          {unit && <span style={{ fontSize:11, color:'var(--text3)', minWidth:24 }}>{unit}</span>}
        </div>
      </div>
      {help && <p style={{ fontSize:11, color:'var(--text3)', lineHeight:1.5 }}>{help}</p>}
    </div>
  )
}

// ── Config modal ───────────────────────────────────────────────────────────────
function ConfigModal({ config, onChange, onClose, stadiaKeySet }) {
  const a = useT().albums
  const sourceType = useContext(SourceContext)
  const isLocal = sourceType === 'local'
  const [local, setLocal]               = useState({ ...config })
  const [presets, setPresets]           = useState(loadPresets)
  const [selectedPresetId, setSelectedPresetId] = useState('')
  const [namingPreset, setNamingPreset] = useState(false)
  const [presetName, setPresetName]     = useState('')

  const set = (k, v) => setLocal(p => ({ ...p, [k]: v }))

  const save = () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(local))
    onChange(local)
    onClose()
  }

  const reset = () => { setLocal({ ...DEFAULTS }); setSelectedPresetId('') }

  const applyPreset = (id) => {
    const p = presets.find(x => x.id === id)
    if (p) { setLocal({ ...DEFAULTS, ...p.config }); setSelectedPresetId(id) }
  }

  const commitSavePreset = () => {
    const name = presetName.trim()
    if (!name) return
    const id   = Date.now().toString()
    const next = [...presets, { id, name, config: { ...local } }]
    setPresets(next)
    savePresetsStorage(next)
    setSelectedPresetId(id)
    setNamingPreset(false)
    setPresetName('')
  }

  const deletePreset = () => {
    const next = presets.filter(x => x.id !== selectedPresetId)
    setPresets(next)
    savePresetsStorage(next)
    setSelectedPresetId('')
  }

  const Section = ({ title }) => (
    <p style={{ fontSize:11, fontFamily:'var(--font-body)', color:'var(--accent)', marginTop:20, marginBottom:10,
      paddingBottom:5, borderBottom:'1px solid var(--border)' }}>{title}</p>
  )

  const Toggle = ({ k, label, help, disabled, disabledReason }) => (
    <div style={{ marginBottom:12, opacity:disabled?0.4:1 }} title={disabled && disabledReason ? disabledReason : undefined}>
      <div style={{ display:'flex', alignItems:'center', gap:12 }}>
        <label style={{ fontSize:13, color:'var(--text)', flex:1, cursor:disabled?'not-allowed':'pointer' }}
          onClick={() => !disabled && set(k, !local[k])}>
          {label}
          {disabled && disabledReason && (
            <span style={{ marginLeft:6, fontSize:11, color:'var(--text3)', fontStyle:'italic' }}>
              ⓘ
            </span>
          )}
        </label>
        <button type="button" role="switch" aria-checked={!!local[k]} aria-label={label} disabled={disabled}
          onClick={() => set(k, !local[k])}
          style={{
            padding:0, width:38, height:20, borderRadius:10, cursor:disabled?'not-allowed':'pointer',
            background: local[k] ? 'var(--accent)' : 'var(--bg3)',
            border: '1px solid var(--border)', position:'relative', flexShrink:0,
            transition:'background 0.2s',
          }}>
          <span style={{
            position:'absolute', top:2,
            left: local[k] ? 18 : 2,
            width:14, height:14, borderRadius:'50%',
            background: local[k] ? 'var(--on-accent)' : 'var(--text3)',
            transition:'left 0.2s',
          }}/>
        </button>
      </div>
      {help && <p style={{ fontSize:11, color:'var(--text3)', marginTop:3, lineHeight:1.5 }}>{help}</p>}
      {disabled && disabledReason && (
        <p style={{ fontSize:11, color:'var(--text3)', marginTop:2, fontStyle:'italic' }}>{disabledReason}</p>
      )}
    </div>
  )

  // SliderInput is now a top-level component (see above)
  // Passing value and onChange explicitly prevents remount on drag

  return createPortal(
    <>
      <div style={{ position:'fixed', inset:0, background:'var(--scrim)', zIndex:8000 }}
        onClick={e=>e.target===e.currentTarget&&onClose()}/>
      <div data-dialog role="dialog" aria-modal="true" aria-label={a.configTitle} style={{
        position:'fixed', top:'50%', left:'50%', transform:'translate(-50%,-50%)',
        width:580, maxHeight:'88vh',
        background:'var(--bg2)', border:'1px solid var(--border)',
        borderRadius:12, boxShadow:'var(--shadow-lg)',
        zIndex:8001, display:'flex', flexDirection:'column', overflow:'hidden',
      }}>
        {/* Header */}
        <div style={{ padding:'16px 24px 12px', borderBottom:'1px solid var(--border)',
          background:'var(--bg3)', flexShrink:0,
          display:'flex', justifyContent:'space-between', alignItems:'center' }}>
          <div>
            <h3 style={{ fontFamily:'var(--font-body)', fontWeight:600, fontSize:20, marginBottom:2 }}>
              {a.configTitle}
            </h3>
            <p style={{ fontSize:11, color:'var(--text3)', fontFamily:'var(--font-body)' }}>
              {a.configSubtitle}
            </p>
          </div>
          <button onClick={onClose}
            style={{ background:'none', border:'none', color:'var(--text3)', fontSize:22, cursor:'pointer' }}>✕</button>
        </div>

        {/* Preset bar */}
        <div style={{ padding:'10px 24px', borderBottom:'1px solid var(--border)',
          background:'var(--bg)', display:'flex', alignItems:'center', gap:8, flexShrink:0 }}>
          <span style={{ fontSize:11, color:'var(--text3)', whiteSpace:'nowrap', fontFamily:'var(--font-body)' }}>{a.presetLabel}</span>
          <select
            value={selectedPresetId}
            onChange={e => applyPreset(e.target.value)}
            style={{ flex:1, background:'var(--bg3)', border:'1px solid var(--border)',
              color:'var(--text)', borderRadius:5, padding:'4px 8px', fontSize:12 }}>
            <option value="">{a.noPreset}</option>
            {presets.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>

          {selectedPresetId && (
            <button onClick={() => applyPreset(selectedPresetId)} title={a.revertPresetTitle}
              style={{ background:'none', border:'1px solid var(--border)', color:'var(--accent)',
                borderRadius:5, padding:'4px 8px', fontSize:13, cursor:'pointer',
                flexShrink:0 }}>
              ↺
            </button>
          )}
          {selectedPresetId && (
            <button onClick={deletePreset} title={a.deletePresetTitle}
              style={{ background:'none', border:'1px solid var(--border)', color:'var(--text3)',
                borderRadius:5, padding:'4px 8px', fontSize:12, cursor:'pointer',
                flexShrink:0 }}>
              ✕
            </button>
          )}

          {namingPreset ? (
            <>
              <input
                autoFocus
                value={presetName}
                onChange={e => setPresetName(e.target.value)}
                onKeyDown={e => { if (e.key==='Enter') commitSavePreset(); if (e.key==='Escape') { setNamingPreset(false); setPresetName('') } }}
                placeholder={a.presetNamePlaceholder}
                style={{ width:140, background:'var(--bg3)', border:'1px solid var(--accent)',
                  color:'var(--text)', borderRadius:5, padding:'4px 8px', fontSize:12 }}/>
              <button onClick={commitSavePreset}
                style={{ background:'var(--accent)', border:'none', color:'var(--on-accent)',
                  borderRadius:5, padding:'4px 10px', fontSize:12, cursor:'pointer', fontWeight:600, flexShrink:0 }}>
                ✓
              </button>
              <button onClick={() => { setNamingPreset(false); setPresetName('') }}
                style={{ background:'none', border:'1px solid var(--border)', color:'var(--text3)',
                  borderRadius:5, padding:'4px 8px', fontSize:12, cursor:'pointer', flexShrink:0 }}>
                {a.cancelBtn2}
              </button>
            </>
          ) : (
            <button onClick={() => { setNamingPreset(true); setPresetName('') }}
              title={a.savePresetTitle}
              style={{ background:'none', border:'1px solid var(--border)', color:'var(--text2)',
                borderRadius:5, padding:'4px 10px', fontSize:12, cursor:'pointer',
                whiteSpace:'nowrap', flexShrink:0 }}>
              {a.savePresetBtn}
            </button>
          )}
        </div>

        {/* Body */}
        <div style={{ flex:1, overflowY:'auto', padding:'16px 24px' }}>

          <Section title={a.sectionCuration}/>
          <label className="form-label" htmlFor="curation-target">{a.cfgCurationTarget}</label>
          <select id="curation-target" className="form-select" value={local.curation_target || 0}
            onChange={e => set('curation_target', Number(e.target.value))}>
            <option value={0}>{a.cfgCurationOff}</option>
            {[20, 40, 60, 80, 100, 150, 200, 500].map(n => <option key={n} value={n}>{n}</option>)}
          </select>
          <p style={{ fontSize:11, color:'var(--text3)', marginTop:6, lineHeight:1.5 }}>{a.cfgCurationHelp}</p>

          {/* Density */}
          <Section title={a.sectionDensity}/>
          <SliderInput value={local.density} onChange={v=>set("density",v)} min={0} max={100} step={5} unit="%"
            label={a.cfgDensityLabel}
            help={a.cfgDensityHelp(local.density)}/>

          {/* Temporal clustering */}
          <Section title={a.sectionClustering}/>
          <Toggle k="temporal_clustering" label={a.cfgClusterLabel}
            help={a.cfgClusterHelp}/>
          <SliderInput value={local.event_gap_min} onChange={v=>set("event_gap_min",v)} min={5} max={1440} step={5}
            unit="min"
            label={a.cfgGapLabel}
            disabled={!local.temporal_clustering}
            help={a.cfgGapHelp(local.event_gap_min)}/>

          {/* Favorites */}
          <Section title={a.sectionFavorites}/>
          <Toggle k="favorites_full_page" label={a.cfgFavLabel}
            help={a.cfgFavHelp}
            disabled={isLocal}
            disabledReason={isLocal ? a.immichOnlyTooltip : undefined}/>

          {/* Face crop */}
          <Section title={a.sectionFaceCrop}/>
          <Toggle k="face_crop" label={a.cfgFaceLabel}
            help={a.cfgFaceHelp}
            disabled={isLocal}
            disabledReason={isLocal ? a.immichOnlyTooltip : undefined}/>

          {/* Quality filter */}
          <Section title={a.sectionQuality}/>
          <Toggle k="quality_filter" label={a.cfgQualFilterLabel}
            help={a.cfgQualFilterHelp}/>
          <SliderInput value={local.min_quality} onChange={v=>set("min_quality",v)} min={0} max={1} step={0.01} unit=""
            label={a.cfgQualThreshLabel}
            disabled={!local.quality_filter}
            help={a.cfgQualThreshHelp(local.min_quality.toFixed(2))}/>

          {/* Duplicates */}
          <Section title={a.sectionDuplicates}/>
          <Toggle k="remove_duplicates" label={a.cfgDedupLabel}
            help={a.cfgDedupHelp}/>
          <SliderInput value={local.similarity_threshold} onChange={v=>set("similarity_threshold",v)} min={0.5} max={1} step={0.01} unit=""
            label={a.cfgSimLabel}
            disabled={!local.remove_duplicates}
            help={a.cfgSimHelp(local.similarity_threshold.toFixed(2))}/>

          {/* Auto captions */}
          <Section title={a.sectionCaptions}/>
          <Toggle k="auto_captions" label={a.cfgCaptionLabel}
            help={a.cfgCaptionHelp}/>

          {/* Map fill */}
          <Section title={a.sectionMapFill}/>
          <Toggle k="fill_empty_with_map" label={a.cfgMapLabel}
            help={a.cfgMapHelp}/>
          {local.fill_empty_with_map && !stadiaKeySet && (
            <p style={{ fontSize:11, color: 'var(--text3)', marginTop: -4, marginBottom: 8, paddingLeft: 4 }}>
              {a.stadiaHint(a.stadiaConfigLink).split(a.stadiaConfigLink)[0]}
              <a href="/config" style={{ color: 'var(--accent)' }}>{a.stadiaConfigLink}</a>
              {a.stadiaHint(a.stadiaConfigLink).split(a.stadiaConfigLink)[1]}
            </p>
          )}

          {/* Rhythm */}
          <Section title={a.sectionRhythm}/>
          <Toggle k="rhythm_alternation" label={a.cfgRhythmLabel}
            help={a.cfgRhythmHelp}/>

          {/* Photo badges */}
          <Section title={a.sectionBadges}/>
          <Toggle k="photo_badges" label={a.cfgBadgeLabel}
            help={a.cfgBadgeHelp}/>

          {/* Event caption pages */}
          <Section title={a.sectionEventCaptions}/>
          <Toggle k="event_caption_pages" label={a.cfgEventCaptionsLabel}
            help={a.cfgEventCaptionsHelp}
            disabled={!local.temporal_clustering}/>

        </div>

        {/* Footer */}
        <div style={{ padding:'14px 24px', borderTop:'1px solid var(--border)',
          background:'var(--bg3)', flexShrink:0,
          display:'flex', justifyContent:'space-between', alignItems:'center' }}>
          <button className="btn btn-sm" onClick={reset}>{a.resetBtn2}</button>
          <div style={{ display:'flex', gap:10 }}>
            <button className="btn" onClick={onClose}>{a.cancelBtn2}</button>
            <button className="btn btn-primary" onClick={save}>{a.saveCloseBtn}</button>
          </div>
        </div>
      </div>
    </>,
    document.body
  )
}

// ── Album choice, then size and style ──────────────────────────────────────────
export default function AlbumsPage() {
  const navigate = useNavigate()
  const { lang, t } = useLang()
  const a = t.albums
  const c = t.create

  const [albums, setAlbums]               = useState([])
  const [profiles, setProfiles]           = useState([])
  const [loading, setLoading]             = useState(true)
  const [selectedAlbums, setSelectedAlbums] = useState([])
  const [aiSelected,setAiSelected] = useState(null)
  const [selectedProfile, setSelectedProfile] = useState('')
  const [generating, setGenerating]       = useState(false)
  const [cancelConfirm, setCancelConfirm]  = useState(false)  // show 'Sei sicuro?' inline
  const [step, setStep]                   = useState('photos')
  const [style, setStyle]                 = useState(null)     // book theme | 'format' | null = default
  const [made, setMade]                   = useState([])       // looks made from a description
  const [title, setTitle]                 = useState('')
  const [picked, setPicked]               = useState(null)     // best photos and colors of the chosen albums
  const abortRef = useRef(null)  // AbortController for the current request
  const [error, setError]                 = useState(null)
  const [stadiaKeySet, setStadiaKeySet]   = useState(false)
  const [search, setSearch]               = useState('')
  const [showConfig, setShowConfig]       = useState(false)
  const [genConfig, setGenConfig]         = useState(loadConfig)

  const LAST_PROFILE_KEY = 'photobook_last_profile'

  useEffect(() => {
    axios.get('/api/config').then(r => setStadiaKeySet(!!r.data.stadia_api_key_set)).catch(() => {})
    Promise.all([
      axios.get('/api/albums').catch(() => ({ data: [] })),
      axios.get('/api/profiles').catch(() => ({ data: [] })),
    ]).then(([ar, pr]) => {
      const sorted = (ar.data || []).sort((a,b) => new Date(b.endDate||0) - new Date(a.endDate||0))
      setAlbums(sorted)
      setProfiles(pr.data || [])
      if (pr.data?.length) {
        const lastPid = localStorage.getItem(LAST_PROFILE_KEY)
        const match = lastPid && pr.data.find(p => p.id === lastPid)
        setSelectedProfile(match ? lastPid : pr.data[0].id)
      }
    }).catch(e => setError(e.message)).finally(() => setLoading(false))
  }, [])

  const format = profiles.find(p => p.id === selectedProfile)
  // A print format with its own cover or section pages keeps that look unless a style is picked.
  const chosenStyle = style || (format?.cover?.front || format?.divider_style ? 'format' : BOOK_THEMES[0])
  const theme = chosenStyle === 'format' ? null : chosenStyle

  // Read the chosen albums once, for the cover photo and for looks in the colors of the photos.
  const albumKey = selectedAlbums.join()
  useEffect(() => {
    if (step !== 'style' || !albumKey || picked?.key === albumKey) return
    const controller = new AbortController()
    axios.post('/api/photo-pick', { album_ids: albumKey.split(',') }, { signal: controller.signal })
      .then(r => setPicked({ key: albumKey, photo: r.data.photos[0], palette: r.data.palette })).catch(() => {})
    return () => controller.abort()
  }, [step, albumKey])

  const toggleAlbum = (id) => {
    setAiSelected(null)
    setSelectedAlbums(prev => prev.includes(id) ? prev.filter(x=>x!==id) : [...prev, id])
  }

  const cancelGenerate = () => {
    if (cancelConfirm) {
      // Second click → actually abort
      abortRef.current?.abort()
      setGenerating(false)
      setCancelConfirm(false)
    } else {
      // First click → show confirm
      setCancelConfirm(true)
      // Auto-reset after 4s if user doesn't confirm
      setTimeout(() => setCancelConfirm(false), 4000)
    }
  }

  const generate = async () => {
    if (!selectedAlbums.length) return
    if (!selectedProfile) { alert(a.noProfileAlert); return }
    const controller = new AbortController()
    abortRef.current = controller
    const design = { photo: picked?.key === albumKey ? picked.photo : null, title: title.trim() || (selectedAlbums.length > 1 ? bookTitle : '') }
    setCancelConfirm(false)
    setGenerating(true)
    try {
      const BLANK_PAGE = { page_type_id:'__blank__', page_type:{id:'__blank__',label:a.blankPage,slots:[]}, items:[] }

      // Build divider page using profile's divider_style (new element-based format).
      // locations and best_photo_id come from the layout API response and are used
      // in PDF export to render the per-album map and photo slot on divider pages.
      const makeDividerPage = (albumData, locations, prof) => {
        const ds = migrateDividerStyle(prof?.divider_style)
        return {
          page_type_id: '__divider__',
          page_type: { id:'__divider__', label:a.multiAlbumCover, slots:[] },
          items: [],
          _album_divider: true,
          _album_info: {
            albumName:     albumData.albumName      || '',
            assetCount:    albumData.assetCount     || 0,
            countLabel:    t.divider.defaultPhotoCount(albumData.assetCount || 0),
            dateRange:     albumData.dateRange      || '',
            description:   albumData.description    || '',
            best_photo_id: albumData.best_photo_id  || null,
            locations:     locations                || [],
          },
          _divider_style: ds,
        }
      }

      // Fetch profile to get divider_style (shared by single and multi-album paths)
      let profile = null
      try {
        const pr = await axios.get(`/api/profiles/${selectedProfile}`)
        profile = pr.data
      } catch {}

      if (selectedAlbums.length === 1) {
        // ── Single album ────────────────────────────────────────────────────
        const r = await axios.post('/api/layout/generate', {
          album_id: selectedAlbums[0], profile_id: selectedProfile,
          config: { ...genConfig, lang, ...(aiSelected?.album===selectedAlbums[0]?{ai_selected_ids:aiSelected.ids}:{}) },
        }, { signal: controller.signal })
        const { photo_transforms = {}, ...layoutData } = r.data
        const albumData = r.data.album || {}
        const locations = r.data.locations || []

        // Insert divider at index 0 (right-hand page of the "seconda di copertina" spread)
        const divider = makeDividerPage(albumData, locations, profile)
        const pages = [divider, ...(layoutData.pages || [])]

        // Shift all transform keys by 1 (divider now occupies index 0)
        const shiftedTransforms = {}
        Object.entries(photo_transforms).forEach(([key, val]) => {
          const [pi, si] = key.split('_').map(Number)
          shiftedTransforms[`${pi + 1}_${si}`] = val
        })

        // Shift page_num by +1 for the divider inserted at index 0
        const correctedLogs = (layoutData.page_logs || []).map(pl => ({...pl, page_num: pl.page_num + 1}))
        startDraft(designBook({ ...layoutData, page_logs: correctedLogs, pages, gen_config: genConfig }, theme, design), shiftedTransforms)
      } else {
        // ── Multi-album: concatenate with divider pages ────────────────────────
        const results = await Promise.all(
          selectedAlbums.map(id =>
            axios.post('/api/layout/generate', {
              album_id: id, profile_id: selectedProfile,
              config: { ...genConfig, lang },
            }, { signal: controller.signal })
          )
        )

        let allPages = []
        let allTransforms = {}

        // Spread view: index 0 = RIGHT page (seconda di copertina | pages[0])
        //              index 1 = LEFT page of next spread, index 2 = RIGHT, ...
        // Divider must be at EVEN index (0, 2, 4...) to appear on the right-hand page.
        const ensureEvenIndex = () => {
          if (allPages.length % 2 !== 0) {
            allPages.push({...BLANK_PAGE, _album_separator: true})
          }
        }

        results.forEach((r, i) => {
          const { photo_transforms = {}, pages = [] } = r.data
          const albumData = r.data.album || {}
          const albumLocs = r.data.locations || []

          ensureEvenIndex()
          allPages.push({...makeDividerPage(albumData, albumLocs, profile), _album_idx: i})

          const transformOffset = allPages.length
          Object.entries(photo_transforms).forEach(([key, val]) => {
            const [pi, si] = key.split('_').map(Number)
            allTransforms[`${pi + transformOffset}_${si}`] = val
          })

          allPages = [...allPages, ...pages.map(p => ({...p, _album_idx: i}))]
        })

        // Ensure last page lands on a left-hand (odd index) page for proper book closing.
        if (allPages.length % 2 !== 0) {
          allPages.push({...BLANK_PAGE, _album_separator: true})
        }

        // Merge page_logs with corrected page numbers
        let allPageLogs = []
        let logOffset = 0
        results.forEach((r, i) => {
          const logs = r.data.page_logs || []
          const dividerOffset = i === 0 ? 1 : 0
          logs.forEach(pl => allPageLogs.push({...pl, page_num: pl.page_num + logOffset + dividerOffset}))
          logOffset += (r.data.pages||[]).length + dividerOffset
        })

        const mergedLayout = {
          ...results[0].data,
          pages: allPages,
          page_logs: allPageLogs,
          gen_config: genConfig,
          _multi_album: true,
          _album_count: results.length,
          _album_ids:   results.map(r => r.data.album?.id).filter(Boolean),
          _album_names: results.map(r => r.data.album?.albumName || ''),
        }
        startDraft(designBook(mergedLayout, theme, design), allTransforms)
      }
      navigate('/preview')
    } catch (e) {
      if (e.name === 'AbortError' || e.code === 'ERR_CANCELED') {
        // User cancelled — silent
      } else {
        alert(a.generateError(e.response?.data?.detail || e.message))
      }
    } finally {
      setGenerating(false)
      setCancelConfirm(false)
      abortRef.current = null
    }
  }


  const filtered = albums.filter(al => al.albumName?.toLowerCase().includes(search.toLowerCase()))

  const chosen = selectedAlbums.map(id => albums.find(al => al.id === id)).filter(Boolean)
  const photoTotal = chosen.reduce((sum, al) => sum + (al.assetCount || 0), 0)
  const bookTitle = chosen.map(x => x.albumName).join(' & ').slice(0, 60)
  const coverPhoto = (picked?.key === albumKey && picked.photo) || (chosen[0]?.albumThumbnailAssetId ? { id: chosen[0].albumThumbnailAssetId } : null)
  const palette = picked?.key === albumKey ? picked.palette : []
  const photoThemes = useMemo(() => looksFromPalette(palette, t.studio.photoLooks).map(bookTheme), [picked, albumKey, t])
  const [formatW, formatH] = getPageDims(format || {})
  const sampleScale = Math.min(126 / formatW, 164 / formatH), sampleW = Math.round(formatW * sampleScale), sampleH = Math.round(formatH * sampleScale)
  const count = chosen.reduce((sum, x) => sum + (x.assetCount || 0), 0)
  const year = [...new Set(chosen.map(x => x.endDate?.slice(0, 4)).filter(Boolean))].sort().join(' – ')

  const goTo = next => { setStep(next); document.querySelector('.main-content')?.scrollTo(0, 0) }
  const setLimit = n => setGenConfig(prev => {
    const next = { ...prev, curation_target: n }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    return next
  })

  if (loading) return <div className="empty-state" role="status"><span className="spinner"/><p className="mt-2">{a.loading}</p></div>
  if (error) return <div className="empty-state"><h2>{a.errorTitle}</h2><p>{error}</p></div>

  const summary = (
    <div className="summary" aria-live="polite">
      {chosen.length === 0 ? c.none : <>
        <strong>{chosen.map(al => al.albumName).join(', ')}</strong>
        {c.selected(chosen.length, aiSelected ? aiSelected.ids.length : photoTotal)}
      </>}
    </div>
  )

  if (step === 'photos') return (
    <div className="create-page">
      <header className="page-header">
        <FlowSteps current="photos"/>
        <div className="flex justify-between items-center">
          <div><h1>{c.photosTitle}</h1><p>{c.photosHint}</p></div>
          <div className="search">
            <Icon name="search"/>
            <input className="form-input" type="search" aria-label={c.search} placeholder={c.search}
              value={search} onChange={e => setSearch(e.target.value)}/>
          </div>
        </div>
      </header>
      <div className="page-body">
        {filtered.length === 0 ? (
          <div className="empty-state">
            <Icon name="photos" size={32}/>
            <h2>{a.noAlbums}</h2>
            <p>{albums.length === 0 ? a.noAlbumsImmich : a.noAlbumsSearch(search)}</p>
          </div>
        ) : (
          <div className="album-grid">
            {filtered.map(album => {
              const on = selectedAlbums.includes(album.id)
              return (
                <button key={album.id} type="button" className="album-card" aria-pressed={on} onClick={() => toggleAlbum(album.id)}>
                  <span className="album-thumb">
                    {album.albumThumbnailAssetId && <img src={`/api/thumb/${album.albumThumbnailAssetId}?size=preview`} alt="" loading="lazy"/>}
                    {on && <span className="album-check"><Icon name="check"/></span>}
                  </span>
                  <span className="album-info">
                    <strong>{album.albumName}</strong>
                    <span>{a.photos(album.assetCount || 0)}{album.endDate &&
                      ` · ${new Date(album.endDate).toLocaleDateString(a.localeDateLocale, { month:'short', year:'numeric', timeZone:'UTC' })}`}</span>
                  </span>
                </button>
              )
            })}
          </div>
        )}
      </div>
      <div className="action-bar">
        {summary}
        <button className="btn btn-primary btn-lg" disabled={!chosen.length} onClick={() => goTo('style')}>{c.continue}</button>
      </div>
    </div>
  )

  return (
    <div className="create-page">
      <header className="page-header">
        <FlowSteps current="style" onStep={{ photos: generating ? null : () => goTo('photos') }}/>
        <h1>{c.styleTitle}</h1><p>{c.styleHint}</p>
      </header>
      <div className="page-body">
        <section className="choice-section">
          <h2>{c.format}</h2>
          <p>{c.formatHint} <Link to="/profiles">{c.manage}</Link></p>
          {profiles.length === 0 ? <p>{a.noProfiles} <Link to="/profiles">{a.noProfilesLink}</Link></p> : (
            <div className="format-grid">
              {profiles.map(p => {
                const [w, h] = getPageDims(p)
                const k = 46 / Math.max(w, h)
                const mm = p.page_size_mm && (p.orientation === 'landscape' ? [Math.max(...p.page_size_mm), Math.min(...p.page_size_mm)] : p.page_size_mm)
                return (
                  <button key={p.id} type="button" className="choice" aria-pressed={selectedProfile === p.id} disabled={generating}
                    onClick={() => { setSelectedProfile(p.id); localStorage.setItem(LAST_PROFILE_KEY, p.id) }}>
                    <span className="format-shape"><i style={{ width: w * k, height: h * k }}/></span>
                    <span><strong>{p.name}</strong><small>{mm ? `${Math.round(mm[0])} × ${Math.round(mm[1])} mm` : p.page_size}</small></span>
                  </button>
                )
              })}
            </div>
          )}
        </section>

        <section className="choice-section">
          <h2>{c.style}</h2>
          <p>{c.styleSub}</p>
          <label className="book-title"><span>{c.bookTitle}</span>
            <input className="form-input" maxLength={80} value={title} placeholder={bookTitle} disabled={generating} onChange={e => setTitle(e.target.value)}/></label>
          <LookPrompt kind="book" palette={palette} disabled={generating} onLook={look => { const next = bookTheme(look); setMade(list => [next, ...list].slice(0, 6)); setStyle(next) }}/>
          {[[t.studio.yourLooks, made], [t.studio.fromPhotos, photoThemes], [t.studio.allLooks, format?.cover?.front || format?.divider_style ? [...BOOK_THEMES, null] : BOOK_THEMES]].map(([heading, themes]) => themes.length > 0 && (
            <div key={heading}>
              <h3>{heading}</h3>
              <div className="style-grid">
                {themes.map((look, i) => {
                  const on = look ? theme && look.name === theme.name && look.paper === theme.paper : !theme
                  return (
                    <button key={(look?.name || 'format') + i} type="button" className="choice" aria-pressed={on} disabled={generating} onClick={() => setStyle(look || 'format')}>
                      <span className="cover-sample"><DividerCanvas readOnly canvasW={sampleW} canvasH={sampleH} style={look ? bookCover(look, coverPhoto).front : format.cover?.front || format.divider_style}
                        albumInfo={{ albumName: title.trim() || bookTitle, dateRange: '' + year, assetCount: count, best_photo_id: coverPhoto?.id }}/></span>
                      <strong>{look ? t.studio.lookNames[look.name] || look.name : c.formatStyle}</strong>
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
        </section>

        <section className="choice-section">
          <h2>{c.selection}</h2>
          <p>{c.selectionHint}</p>
          <div className="option-row">
            <label htmlFor="photo-limit">{c.limit}</label>
            <select id="photo-limit" className="form-select" value={genConfig.curation_target || 0} disabled={generating}
              onChange={e => setLimit(Number(e.target.value))}>
              <option value={0}>{c.limitAll}</option>
              {[20, 40, 60, 80, 100, 150, 200, 500].map(n => <option key={n} value={n}>{c.limitN(n)}</option>)}
            </select>
          </div>
          {selectedAlbums.length === 1 && (
            <div className="option-row">
              <AIPhotoPicker key={selectedAlbums[0]} albumId={selectedAlbums[0]} count={20}
                onApply={ids => setAiSelected({ album: selectedAlbums[0], ids })}/>
              {aiSelected && <span className="flex gap-2 items-center text-sm">
                {aiSelected.ids.length} {t.aiPlanner.selectedForBook}
                <button className="btn btn-sm" onClick={() => setAiSelected(null)}>{t.aiPlanner.clear}</button>
              </span>}
            </div>
          )}
          <div className="option-row">
            <span>{a.configTitle}</span>
            <button className="btn" disabled={generating} onClick={() => setShowConfig(true)}><Icon name="settings"/>{c.advanced}</button>
          </div>
        </section>
      </div>

      <div className="action-bar">
        {!generating && <button className="btn btn-lg" onClick={() => goTo('photos')}>{c.back}</button>}
        {summary}
        {generating
          ? <button className={`btn btn-lg${cancelConfirm ? ' btn-danger' : ''}`} onClick={cancelGenerate}>
              {cancelConfirm ? a.cancelGenerateConfirm : a.cancelGenerateBtn}</button>
          : null}
        <button className="btn btn-primary btn-lg" onClick={generate} disabled={generating || !chosen.length || !selectedProfile}>
          {generating ? <><span className="spinner"/>{a.generating}</> : c.make}
        </button>
      </div>

      {showConfig && <ConfigModal config={genConfig} onChange={setGenConfig} onClose={() => setShowConfig(false)} stadiaKeySet={stadiaKeySet}/>}
    </div>
  )
}

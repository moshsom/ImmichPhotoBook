import {useEffect,useMemo,useRef,useState} from 'react'
import axios from 'axios'
import {useSearchParams} from 'react-router-dom'
import {useLang} from '../i18n.jsx'
import {CALENDAR_SIZES,CALENDAR_THEMES,newCalendar,monthGrid,eventKey,fillCalendar} from '../utils/calendarStudio'
import './CalendarPage.css'
import AIPhotoPicker from '../components/AIPhotoPicker'
import CalendarThemeDesigner from '../components/CalendarThemeDesigner'
import ImportDates from '../components/ImportDates'
import { normalizeTheme } from '../utils/studioDesign'

const thumb=id=>'/api/thumb/'+encodeURIComponent(id)
export default function CalendarPage(){
  const {lang,t}=useLang()
  const c=t.calendar
  const [draft,setDraft]=useState(()=>newCalendar(undefined,lang))
  const [projectId,setProjectId]=useState('')
  const [projects,setProjects]=useState([])
  const [dirty,setDirty]=useState(false)
  const [month,setMonth]=useState(0)
  const [albums,setAlbums]=useState([])
  const [albumId,setAlbumId]=useState('')
  const [assets,setAssets]=useState([])
  const [loading,setLoading]=useState(false)
  const [busy,setBusy]=useState(false)
  const [status,setStatus]=useState('')
  const [error,setError]=useState('')
  const [limit,setLimit]=useState(80)
  const [eventDay,setEventDay]=useState('')
  const request=useRef(0)
  const [params]=useSearchParams()
  const refreshProjects=()=>axios.get('/api/calendars').then(r=>setProjects(r.data))
  useEffect(()=>{
    axios.get('/api/albums').then(r=>setAlbums(r.data)).catch(()=>setError(c.albumsError))
    refreshProjects().catch(()=>setError(c.projectsError))
    if(params.get('project'))openProject(params.get('project'))
  },[])
  useEffect(()=>{
    const id=++request.current
    setAssets([]);setLimit(80)
    if(!albumId){setLoading(false);return}
    setLoading(true)
    axios.get('/api/albums/'+encodeURIComponent(albumId)).then(r=>{
      if(id===request.current)setAssets((r.data.assets||[]).filter(a=>a.type==='IMAGE'))
    }).catch(()=>{if(id===request.current)setError(c.albumsError)})
      .finally(()=>{if(id===request.current)setLoading(false)})
    return ()=>{request.current++}
  },[albumId])
  useEffect(()=>{setEventDay('')},[month,draft.year])
  useEffect(()=>{
    if(!dirty)return
    const warn=e=>{e.preventDefault();e.returnValue=''}
    window.addEventListener('beforeunload',warn)
    return ()=>window.removeEventListener('beforeunload',warn)
  },[dirty])
  const edit=patch=>{setDraft(prev=>({...prev,...patch}));setDirty(true);setStatus('');setError('')}
  const months=useMemo(()=>Array.from({length:12},(_,i)=>new Intl.DateTimeFormat(draft.language,{month:'long',timeZone:'UTC'}).format(new Date(Date.UTC(draft.year,i,1)))),[draft.language,draft.year])
  const weekdays=useMemo(()=>Array.from({length:7},(_,i)=>new Intl.DateTimeFormat(draft.language,{weekday:'short',timeZone:'UTC'}).format(new Date(Date.UTC(2023,0,1+i+(draft.week_start==='monday'?1:0))))),[draft.language,draft.week_start])
  const [w,h]=CALENDAR_SIZES[draft.size]
  const custom=normalizeTheme(draft.custom_theme)
  const [bg,ink,accent]=custom?[custom.paper,custom.ink,custom.ink]:CALENDAR_THEMES[draft.theme]
  const days=monthGrid(draft.year,month,draft.week_start)
  const setPhoto=id=>edit({photos:draft.photos.map((p,i)=>i===month?id:p)})
  const setYear=year=>{
    if(year<1900||year>2200||year===draft.year)return
    if(Object.keys(draft.events).length&&!window.confirm(c.yearWarning))return
    edit({year,events:{}})
  }
  const openProject=async id=>{
    if(dirty&&!window.confirm(c.unsaved))return
    setBusy(true);setError('');setStatus('')
    try{
      if(id){const r=await axios.get('/api/calendars/'+encodeURIComponent(id));setDraft(r.data)}
      else setDraft(newCalendar(undefined,lang))
      setProjectId(id);setDirty(false);setMonth(0);setEventDay('')
    }catch{setError(c.projectsError)}finally{setBusy(false)}
  }
  const save=async()=>{
    setBusy(true);setError('');setStatus('')
    try{
      const r=projectId?await axios.put('/api/calendars/'+projectId,draft):await axios.post('/api/calendars',draft)
      setProjectId(r.data.id);setDirty(false);setStatus(c.saved)
      await refreshProjects()
    }catch{setError(c.saveError)}finally{setBusy(false)}
  }
  const exportPDF=async()=>{
    setBusy(true);setError('');setStatus(c.exporting)
    try{
      const r=await axios.post('/api/calendar-export',draft,{responseType:'blob'})
      const url=URL.createObjectURL(r.data),a=document.createElement('a')
      a.href=url;a.download='calendar-'+draft.year+'.pdf';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000)
      const warnings=(r.headers['x-calendar-warnings']||'').split(',').filter(Boolean)
      const dpi=warnings.filter(v=>/^\d+:\d+$/.test(v)).map(v=>{const [m,n]=v.split(':');return months[Number(m)-1]+': '+n+' DPI'})
      const events=warnings.filter(v=>v.startsWith('event-')).map(v=>{const [,m,d]=v.split('-');return months[Number(m)-1]+' '+d})
      setStatus([c.exported,dpi.length?c.dpiWarning+' '+dpi.join(', '):'',events.length?c.eventWarning+' '+events.join(', '):''].filter(Boolean).join(' · '))
    }catch(e){
      let detail=''
      try{detail=JSON.parse(await e.response.data.text()).detail}catch{}
      setError(c.exportError+(typeof detail==='string'?' '+detail:''));setStatus('')
    }finally{setBusy(false)}
  }
  const eventDate=eventDay?eventKey(draft.year,month,Number(eventDay)):''
  return <div className="calendar-studio">
    <header className="calendar-header">
      <div><h1>{c.title}</h1><p className="text-muted">{c.subtitle}</p></div>
      <div className="calendar-actions">
        <button className="btn" disabled={busy} onClick={save}>{c.save}{dirty?' •':''}</button>
        <button className="btn btn-primary" disabled={busy} onClick={exportPDF}>{c.export}</button>
      </div>
    </header>
    {status&&<p role="status" className="calendar-status">{status}</p>}
    {error&&<p role="alert" className="calendar-error">{error}</p>}
    <fieldset disabled={busy} className="calendar-workspace">
      <aside className="calendar-settings">
        <label>{c.project}<select value={projectId} onChange={e=>openProject(e.target.value)}>
          <option value="">{c.new}</option>{projects.map(p=><option key={p.id} value={p.id}>{p.name} ({p.year})</option>)}
        </select></label>
        <button className="btn btn-sm" onClick={()=>openProject('')}>{c.new}</button>
        <label>{c.name}<input value={draft.name} maxLength={100} onChange={e=>edit({name:e.target.value})}/></label>
        <label>{c.year}<input type="number" min={1900} max={2200} key={draft.year} defaultValue={draft.year} onBlur={e=>{setYear(Number(e.target.value));e.target.value=String(draft.year)}} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}/></label>
        <label>{c.size}<select value={draft.size} onChange={e=>edit({size:e.target.value})}>
          <option value="letter">Letter · 11 × 8.5 in</option><option value="a4">A4 · 297 × 210 mm</option><option value="square">12 × 12 in</option>
        </select></label>
        <label>{c.layout}<select value={draft.layout} onChange={e=>edit({layout:e.target.value})}>
          <option value="top">{c.top}</option><option value="left">{c.left}</option>
        </select></label>
        <label>{c.theme}<select value={custom?'custom':draft.theme} onChange={e=>edit({theme:e.target.value,custom_theme:null})}>
          <option value="linen">{c.linen}</option>{custom&&<option value="custom" disabled>{custom.name}</option>}<option value="modern">{c.modern}</option><option value="warm">{c.warm}</option>
        </select></label>
        <CalendarThemeDesigner key={projectId} onApply={custom_theme=>edit({custom_theme})}/>
        <label>{c.weekStart}<select value={draft.week_start} onChange={e=>edit({week_start:e.target.value})}><option value="sunday">{c.sunday}</option><option value="monday">{c.monday}</option></select></label>
        <label>{c.language}<select value={draft.language} onChange={e=>edit({language:e.target.value})}><option value="en">English</option><option value="it">Italiano</option></select></label>
        <hr/>
        <ImportDates year={draft.year} language={draft.language} events={draft.events} onApply={(events,message)=>{edit({events});setStatus(message)}}/>
        <label>{c.eventDate}<select value={eventDay} onChange={e=>setEventDay(e.target.value)}><option value="">{c.chooseDay}</option>{days.filter(Boolean).map(day=><option key={day} value={day}>{months[month]} {day}</option>)}</select></label>
        {eventDate&&<label>{c.eventLabel}<input maxLength={40} value={draft.events[eventDate]||''} onChange={e=>{
          const events={...draft.events};if(e.target.value.trim())events[eventDate]=e.target.value;else delete events[eventDate];edit({events})
        }}/></label>}
      </aside>
      <section className="calendar-main">
        <div className="calendar-months" aria-label={c.months}>
          {months.map((name,i)=><button key={i} aria-pressed={month===i} className={'calendar-month '+(month===i?'is-active':'')} onClick={()=>setMonth(i)}>
            {draft.photos[i]?<img src={thumb(draft.photos[i])} alt="" loading="lazy"/>:<div className="calendar-month-placeholder"/>}<span>{name.slice(0,3)}</span>
          </button>)}
        </div>
        <div className="calendar-paper" style={{aspectRatio:w/h,background:bg,color:ink,'--calendar-ink':ink,'--calendar-accent':accent}}>
          <div className={'calendar-photo calendar-photo-'+draft.layout}>
            {draft.photos[month]?<img src={thumb(draft.photos[month])+'?size=preview'} alt=""/>:<span>{c.choosePhoto}</span>}
          </div>
          <div className={'calendar-grid calendar-grid-'+draft.layout}>
            <h2 style={custom?{fontFamily:{serif:'Georgia,serif',sans:'Arial,sans-serif',mono:'Courier,monospace'}[custom.font],fontStyle:custom.italic?'italic':'normal',textAlign:custom.align}:undefined}>{months[month]} {draft.year}</h2>
            <div className="calendar-days">
              {weekdays.map((day,i)=><div className="calendar-weekday" key={'w'+i}>{day}</div>)}
              {days.map((day,i)=><button type="button" key={i} disabled={!day} className={'calendar-day '+(String(day)===eventDay?'selected':'')} onClick={()=>setEventDay(String(day))}>
                <span>{day||''}</span>{day>0&&<small>{draft.events[eventKey(draft.year,month,day)]||''}</small>}
              </button>)}
            </div>
          </div>
        </div>
        <div className="calendar-actions"><button className="btn btn-sm" disabled={!draft.photos[month]} onClick={()=>setPhoto(null)}>{c.clearPhoto}</button>
          <span className="text-muted">{draft.photos.filter(Boolean).length}/12 {c.monthsFilled}</span></div>
      </section>
      <aside className="calendar-library">
        <h2>{c.photos}</h2>
        <label>{c.album}<select value={albumId} onChange={e=>setAlbumId(e.target.value)}><option value="">{c.chooseAlbum}</option>{albums.map(a=><option key={a.id} value={a.id}>{a.albumName}</option>)}</select></label>
        <button className="btn btn-sm" disabled={!assets.length||draft.photos.every(Boolean)} onClick={()=>edit({photos:fillCalendar(draft.photos,assets)})}>{c.autoFill}</button>
        <AIPhotoPicker key={albumId+'_'+draft.photos.join(',')} albumId={albumId}
          count={draft.photos.filter(p=>!p).length} maxCount={draft.photos.filter(p=>!p).length}
          exclude={draft.photos.filter(Boolean)} onApply={ids=>{
            const remaining=[...ids];edit({photos:draft.photos.map(p=>p||remaining.shift()||null)})
          }}/>
        {loading&&<p role="status">{c.loading}</p>}
        <div className="calendar-library-grid">{assets.slice(0,limit).map(a=><button key={a.id} aria-label={a.originalFileName||a.id} aria-pressed={draft.photos[month]===a.id} onClick={()=>setPhoto(a.id)}>
          <img loading="lazy" src={thumb(a.id)} alt=""/>
        </button>)}</div>
        {assets.length>limit&&<button className="btn btn-sm" onClick={()=>setLimit(v=>v+80)}>{c.more}</button>}
      </aside>
    </fieldset>
  </div>
}

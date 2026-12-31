import {useEffect,useState} from 'react'
import axios from 'axios'
import {useT} from '../i18n.jsx'
import {normalizeTheme,STUDIO_THEMES} from '../utils/studioDesign'

export default function CalendarThemeDesigner({onApply}){
  const t=useT().studioDesigner
  const [open,setOpen]=useState(false)
  const [configured,setConfigured]=useState(null)
  const [busy,setBusy]=useState(false)
  const [prompt,setPrompt]=useState('')
  const [theme,setTheme]=useState(null)
  const [error,setError]=useState('')
  useEffect(()=>{if(open)axios.get('/api/ai/status').then(r=>setConfigured(r.data.configured)).catch(()=>setConfigured(false))},[open])
  const generate=async()=>{
    setBusy(true);setError('')
    try{
      const r=await axios.post('/api/ai/design',{prompt:'Design a single cohesive photo calendar theme. Keep calendar grids legible. '+prompt.trim(),
        pages:[{page_id:0,photos:1,captions:0,options:[{style:'keep',fit:0,known:false}]}]})
      const result=normalizeTheme(r.data.theme)
      if(!result)throw new Error(t.invalid)
      setTheme(result)
    }catch{setError(t.error)}finally{setBusy(false)}
  }
  return <div style={{display:'flex',flexDirection:'column',gap:6}}>
    <button className="btn btn-sm" onClick={()=>setOpen(v=>!v)} aria-expanded={open}>{t.title}</button>
    {open&&<>
      <label>{t.brief}<textarea rows={3} maxLength={850} value={prompt} disabled={busy} onChange={e=>setPrompt(e.target.value)} placeholder={t.placeholder}/></label>
      <button className="btn btn-sm btn-primary" onClick={generate} disabled={busy||!configured||!prompt.trim()}>{busy?t.generating:t.generate}</button>
      {configured===false&&<span className="text-xs text-muted">{t.setup}</span>}
      <div style={{display:'grid',gridTemplateColumns:'repeat(3,minmax(0,1fr))',gap:4}}>
        {STUDIO_THEMES.map((p,i)=><button key={p.name} disabled={busy} title={t.presets[i]} aria-label={t.presets[i]}
          onClick={()=>setTheme(p)} style={{border:'1px solid #8885',borderRadius:4,padding:6,background:p.paper,color:p.ink,cursor:'pointer'}}>Aa</button>)}
      </div>
      {error&&<span role="alert" className="text-xs">{error}</span>}
      {theme&&<>
        <div style={{background:theme.paper,color:theme.ink,padding:9,borderRadius:5,textAlign:theme.align,
          fontFamily:{serif:'Georgia,serif',sans:'Arial,sans-serif',mono:'Courier,monospace'}[theme.font],fontStyle:theme.italic?'italic':'normal'}}>
          <strong>{theme.name}</strong><div className="text-xs">{t.sample}</div>
        </div>
        <button className="btn btn-sm" disabled={busy} onClick={()=>{onApply(theme);setOpen(false)}}>{t.apply}</button>
      </>}
    </>}
  </div>
}

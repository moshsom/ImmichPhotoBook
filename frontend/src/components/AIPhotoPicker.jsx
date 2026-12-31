import {useEffect,useState} from 'react'
import axios from 'axios'
import {useT} from '../i18n.jsx'

export default function AIPhotoPicker({albumId, count=20, maxCount=60, exclude=[], onApply}){
  const t=useT().aiPlanner
  const [open,setOpen]=useState(false)
  const [configured,setConfigured]=useState(null)
  const [prompt,setPrompt]=useState('')
  const [target,setTarget]=useState(Math.min(maxCount,count))
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [proposal,setProposal]=useState(null)
  const [selected,setSelected]=useState([])
  useEffect(()=>{if(open)axios.get('/api/ai/status').then(r=>setConfigured(r.data.configured)).catch(()=>setConfigured(false))},[open])
  const generate=async()=>{
    setBusy(true);setError('');setProposal(null);setSelected([])
    try{
      const r=await axios.post('/api/ai/photo-plan',{album_id:albumId,prompt:prompt.trim(),count:Math.max(1,Math.min(maxCount,target)),exclude})
      setProposal(r.data);setSelected(r.data.asset_ids)
    }catch(e){setError(typeof e.response?.data?.detail==='string'?e.response.data.detail:t.error)}
    finally{setBusy(false)}
  }
  if(!albumId||maxCount<1)return null
  return <div style={{margin:'8px 0'}}>
    <button className="btn btn-sm" type="button" onClick={()=>setOpen(v=>!v)} aria-expanded={open}>{t.title} {open?'▴':'▾'}</button>
    {open&&<div style={{padding:12,background:'var(--bg3)',border:'1px solid var(--border)',borderRadius:8,marginTop:8,display:'flex',flexDirection:'column',gap:8}}>
      <span className="text-xs text-muted">{t.privacy}</span>
      {configured===false?<p className="text-sm">{t.setup}</p>:<>
        <label className="form-label">{t.brief}<textarea className="form-input" rows={3} maxLength={1000} value={prompt} onChange={e=>setPrompt(e.target.value)} placeholder={t.placeholder}/></label>
        <label className="form-label">{t.count}<input className="form-input" type="number" min={1} max={maxCount} value={target} onChange={e=>setTarget(Number(e.target.value)||1)}/></label>
        <button className="btn btn-sm btn-primary" disabled={!configured||busy||!prompt.trim()} onClick={generate}>{busy?t.working:t.generate}</button>
        {error&&<span role="alert" className="text-sm">{error}</span>}
        {proposal&&<>
          <span className="text-xs text-muted">{t.review} · {selected.length}/{proposal.asset_ids.length} · {proposal.candidate_count} {t.candidates}</span>
          <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(65px,1fr))',gap:6,maxHeight:260,overflow:'auto'}}>
            {proposal.asset_ids.map((id,i)=><button key={id} title={t.toggle} aria-label={t.toggle+' '+(i+1)} aria-pressed={selected.includes(id)}
              style={{padding:0,borderRadius:5,border:selected.includes(id)?'2px solid var(--gold)':'2px solid transparent',overflow:'hidden',opacity:selected.includes(id)?1:.45,cursor:'pointer',aspectRatio:1}}
              onClick={()=>setSelected(prev=>prev.includes(id)?prev.filter(v=>v!==id):proposal.asset_ids.filter(v=>v===id||prev.includes(v)))}>
              <img src={'/api/thumb/'+encodeURIComponent(id)} alt="" loading="lazy" style={{width:'100%',height:'100%',objectFit:'cover'}}/>
            </button>)}
          </div>
          <button className="btn btn-sm" disabled={!selected.length||selected.length>maxCount} onClick={()=>{onApply(selected);setOpen(false);setProposal(null)}}>{t.apply}</button>
        </>}
      </>}
    </div>}
  </div>
}

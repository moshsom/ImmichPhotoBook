import {useEffect,useRef,useState} from 'react'
import axios from 'axios'
import {useT} from '../i18n.jsx'
import {aiProblem,aiReason} from '../utils/aiProblem'

export default function AIPhotoPicker({albumId, count=20, maxCount=60, exclude=[], onApply}){
  const {aiPlanner:t,aiReasons:reasons}=useT()
  const [open,setOpen]=useState(false)
  const [configured,setConfigured]=useState(null)
  const [provider,setProvider]=useState(null)
  const [visionConfigured,setVisionConfigured]=useState(false)
  const [visual,setVisual]=useState(false)
  const [prompt,setPrompt]=useState('')
  const [target,setTarget]=useState(Math.min(maxCount,count))
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [proposal,setProposal]=useState(null)
  const [selected,setSelected]=useState([])
  const [jobId,setJobId]=useState(null)
  const [progress,setProgress]=useState(null)
  const mounted=useRef(true)
  const jobRef=useRef(null)
  const destination={anthropic:'Anthropic',openai:'OpenAI'}[provider]||t.ownServer
  const limit=visual?Math.min(maxCount,12):maxCount
  useEffect(()=>{
    mounted.current=true
    return ()=>{
      mounted.current=false
      if(jobRef.current)axios.delete('/api/ai/visual-plan/'+jobRef.current).catch(()=>{})
    }
  },[])
  useEffect(()=>{
    if(open)axios.get('/api/ai/status').then(r=>{
      setProvider(r.data.provider);setConfigured(!!r.data.photos_configured);setVisionConfigured(!!r.data.vision_configured)
    }).catch(()=>setConfigured(false))
  },[open])
  useEffect(()=>{
    if(!jobId)return
    let active=true,timer,failures=0
    const poll=async()=>{
      try{
        const r=await axios.get('/api/ai/visual-plan/'+jobId)
        if(!active)return
        failures=0;setProgress(r.data)
        if(r.data.status==='complete'){
          setProposal(r.data.result);setSelected(r.data.result.asset_ids)
        }else if(r.data.status==='running'){
          timer=setTimeout(poll,1200);return
        }else if(r.data.status==='error')setError(aiReason(r.data.reason,reasons)||r.data.error||t.error)
        setBusy(false);setJobId(null);jobRef.current=null
      }catch{
        if(!active)return
        if(++failures<3){timer=setTimeout(poll,2000);return}
        setError(t.error);setBusy(false);setJobId(null);jobRef.current=null
        axios.delete('/api/ai/visual-plan/'+jobId).catch(()=>{})
      }
    }
    poll()
    return ()=>{active=false;clearTimeout(timer)}
  },[jobId])
  const cancel=async()=>{
    if(!jobId)return
    try{
      await axios.delete('/api/ai/visual-plan/'+jobId)
      jobRef.current=null;setJobId(null);setProgress(null);setBusy(false)
    }catch{setError(t.error)}
  }
  const generate=async()=>{
    setBusy(true);setError('');setProposal(null);setSelected([]);setProgress(null)
    const request={album_id:albumId,prompt:prompt.trim(),count:Math.max(1,Math.min(limit,target)),exclude}
    try{
      if(visual){
        const r=await axios.post('/api/ai/visual-plan',request)
        if(!mounted.current){axios.delete('/api/ai/visual-plan/'+r.data.job_id).catch(()=>{});return}
        jobRef.current=r.data.job_id;setJobId(r.data.job_id)
      }else{
        const r=await axios.post('/api/ai/photo-plan',request)
        if(mounted.current){setProposal(r.data);setSelected(r.data.asset_ids);setBusy(false)}
      }
    }catch(e){
      if(mounted.current){setError(aiProblem(e,reasons,t.error));setBusy(false)}
    }
  }
  if(!albumId||maxCount<1)return null
  const stageLabel={loading:t.visualLoading,shortlisting:t.visualShortlist,reviewing:t.visualReview,planning:t.visualPlanning}
  return <div style={{margin:'8px 0'}}>
    <button className="btn btn-sm" type="button" onClick={()=>setOpen(v=>!v)} aria-expanded={open}>{t.title} {open?'▴':'▾'}</button>
    {open&&<div style={{padding:12,background:'var(--bg3)',border:'1px solid var(--border)',borderRadius:8,marginTop:8,display:'flex',flexDirection:'column',gap:8}}>
      {configured&&!visual&&<span className="text-xs text-muted">{t.privacy(destination)}</span>}
      {configured===false?<p className="text-sm">{t.setup}</p>:<>
        {visionConfigured?<label className="text-sm" style={{display:'flex',gap:8,alignItems:'start'}}>
          <input type="checkbox" checked={visual} disabled={busy} onChange={e=>{setVisual(e.target.checked);if(e.target.checked)setTarget(v=>Math.min(v,12));setProposal(null);setSelected([])}}/>
          <span>{t.visionToggle}<br/><span className="text-xs text-muted">{t.visionPrivacy(destination)}</span></span>
        </label>:<span className="text-xs text-muted">{t.visionSetup}</span>}
        <label className="form-label">{t.brief}<textarea disabled={busy} className="form-input" rows={3} maxLength={1000} value={prompt} onChange={e=>setPrompt(e.target.value)} placeholder={t.placeholder}/></label>
        <label className="form-label">{t.count}<input disabled={busy} className="form-input" type="number" min={1} max={limit} value={target} onChange={e=>setTarget(Math.floor(Number(e.target.value))||1)}/></label>
        <button className="btn btn-sm btn-primary" disabled={!configured||busy||!prompt.trim()||(visual&&!visionConfigured)} onClick={generate}>{busy?t.working:t.generate}</button>
        {jobId&&<div role="status" className="text-sm" style={{display:'flex',flexDirection:'column',gap:5}}>
          <span>{stageLabel[progress?.stage]||t.visualLoading}{progress?.total>0?' · '+progress.done+'/'+progress.total:''}</span>
          {progress?.total>0&&<progress value={progress.done} max={progress.total} style={{width:'100%'}}/>}
          <button className="btn btn-sm" onClick={cancel}>{t.visualCancel}</button>
        </div>}
        {error&&<span role="alert" className="text-sm">{error}</span>}
        {proposal&&<>
          <span className="text-xs text-muted">{t.review} · {selected.length}/{proposal.asset_ids.length} · {proposal.candidate_count} {t.candidates}
            {proposal.visual_reviewed!=null?' · '+proposal.visual_reviewed+' '+t.visualCount:''}
            {proposal.visual_failed>0?' · '+proposal.visual_failed+' '+t.visualSkipped:''}
          </span>
          <div style={{display:'grid',gridTemplateColumns:proposal.visual_notes?'repeat(auto-fill,minmax(120px,1fr))':'repeat(auto-fill,minmax(65px,1fr))',gap:6,maxHeight:340,overflow:'auto'}}>
            {proposal.asset_ids.map((id,i)=>{
              const note=proposal.visual_notes?.[id]
              return <button key={id} title={note?note.scene+' · '+note.composition:t.toggle} aria-label={t.toggle+' '+(i+1)} aria-pressed={selected.includes(id)}
                style={{padding:0,borderRadius:5,border:selected.includes(id)?'2px solid var(--accent)':'2px solid transparent',overflow:'hidden',opacity:selected.includes(id)?1:.45,cursor:'pointer',background:'var(--bg2)',color:'var(--text)'}}
                onClick={()=>setSelected(prev=>prev.includes(id)?prev.filter(v=>v!==id):proposal.asset_ids.filter(v=>v===id||prev.includes(v)))}>
                <img src={'/api/thumb/'+encodeURIComponent(id)} alt="" loading="lazy" style={{display:'block',width:'100%',aspectRatio:1,objectFit:'cover'}}/>
                {note&&<span style={{display:'block',padding:4,fontSize:11,textAlign:'left'}}>
                  {note.scene}<br/>{t.visualQuality}: {note.technical_quality}/5
                </span>}
              </button>
            })}
          </div>
          <button className="btn btn-sm" disabled={!selected.length||selected.length>limit} onClick={()=>{onApply(selected);setOpen(false);setProposal(null)}}>{t.apply}</button>
        </>}
      </>}
    </div>}
  </div>
}

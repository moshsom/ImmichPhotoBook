import {useEffect,useMemo,useState} from 'react'
import {createPortal} from 'react-dom'
import axios from 'axios'
import {useT} from '../i18n.jsx'
import {aiProblem} from '../utils/aiProblem'
import {getPageDims,slotRect,photoStyle} from '../utils/pageGeometry'
import {normalizeTheme,pagePaper,isDesignable,buildDesignContext,designRequest} from '../utils/studioDesign'
import {BOOK_THEMES,bookTheme,proposeBook} from '../utils/bookLooks'
import {lookFromWords} from '../studio/looks'
import {family,useFonts} from '../studio/fonts'
import {DividerCanvas} from './DividerEditor'
import './StudioDesigner.css'

function SamplePage({page,idx,profile,aspects,transforms}){
  const [pw,ph]=getPageDims(profile)
  const scale=Math.min(190/pw,152/ph)
  return <div className="designer-paper" style={{width:pw*scale,height:ph*scale,background:pagePaper(page)}}>
    {(page.items||[]).map(({slot,item},i)=>{
      if(!item)return null
      const r=slotRect(slot,pw,ph,profile,scale,idx+2)
      const box={position:'absolute',left:r.x,top:r.y,width:r.w,height:r.h,overflow:'hidden'}
      if(item.type==='photo'){
        return <div key={i} style={{...box,background:'#a9a6a0'}}>
          <img alt="" loading="lazy" src={'/api/thumb/'+encodeURIComponent(item.asset_id)+'?size=preview'}
            style={photoStyle(aspects[item.asset_id],r.w,r.h,transforms[idx+'_'+i])}/>
        </div>
      }
      if(item.type==='caption'){
        const style={...profile?.caption_style,...item.caption_style}
        return <div key={i} style={{...box,background:style.bg||'#111116',color:style.color||'#e8e6e0',
          fontFamily:style.font||'Georgia',fontStyle:style.italic?'italic':'normal',fontSize:Math.max(5,10*scale*2),
          textAlign:style.align||'left',padding:3}}>{item.text}</div>
      }
      if(item.type==='map')return <div key={i} style={box}>
        <img alt="" src={'/api/mapcache/'+encodeURIComponent(item.map_key||'')} style={{width:'100%',height:'100%',objectFit:'contain'}}/>
      </div>
      return null
    })}
  </div>
}

export default function StudioDesigner({layout,currentPage,photoAspects,photoTransforms,onApply,onClose}){
  const all=useT(),t=all.studioDesigner
  useFonts()
  const lookName=name=>all.studio.lookNames[name]||name
  const [scope,setScope]=useState(isDesignable(layout.pages[currentPage])&&!layout.pages[currentPage]._studio_design_locked?'page':'book')
  const [plan,setPlan]=useState(()=>({theme:normalizeTheme(layout.pages[currentPage]?._studio_theme)||BOOK_THEMES[0],choices:[]}))
  const [prompt,setPrompt]=useState('')
  const [revisions,setRevisions]=useState([])
  const [configured,setConfigured]=useState(null)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [changeLayouts,setChangeLayouts]=useState(false)
  const [restyleCaptions,setRestyleCaptions]=useState(true)
  const [changeCover,setChangeCover]=useState(true)
  const [source,setSource]=useState(null)
  const context=useMemo(()=>buildDesignContext(layout,currentPage,scope,photoAspects),[layout,currentPage,scope,photoAspects])
  const proposal=useMemo(()=>proposeBook(layout,context,plan,{restyleCaptions,changeLayouts,changeCover:changeCover&&scope==='book'}),[layout,context,plan,restyleCaptions,changeLayouts,changeCover,scope])
  const stale=source!==null&&source!==layout
  useEffect(()=>{
    axios.get('/api/ai/status').then(r=>setConfigured(r.data.configured)).catch(()=>setConfigured(false))
    const key=e=>{if(e.key==='Escape')onClose()}
    window.addEventListener('keydown',key)
    return ()=>window.removeEventListener('keydown',key)
  },[])
  const updateTheme=(patch,clearChoices=false)=>{
    setPlan(old=>({...old,theme:{...old.theme,...patch},choices:clearChoices?[]:old.choices}))
  }
  const preset=theme=>{setPlan({theme,choices:[]});setSource(null);setError('');setRevisions([])}
  const generate=async()=>{
    setBusy(true);setError('')
    const snapshot=layout
    try{
      const brief=prompt.trim()
      if(!configured){
        const look=lookFromWords(brief)
        if(!look)throw new Error(all.studio.noIdea)
        const next={theme:bookTheme(look),choices:[]};setPlan(next);setSource(snapshot)
        setRevisions(prev=>[...prev,{brief,plan:next}].slice(-6));setPrompt('')
        return
      }
      const r=await axios.post('/api/ai/design',designRequest(context,brief,plan.theme,revisions.map(r=>r.brief)))
      const theme=normalizeTheme(r.data.theme)
      if(!theme)throw new Error(t.invalid)
      const next={...r.data,theme};setPlan(next);setChangeLayouts(true);setSource(snapshot)
      setRevisions(prev=>[...prev,{brief,plan:next}].slice(-6));setPrompt('')
    }catch(e){setError(configured?aiProblem(e,all.aiReasons,t.error):e.message)}
    finally{setBusy(false)}
  }
  const theme=proposal?.theme||plan.theme
  const previewIndices=context.length<=3?context.map(x=>x.page_id):[
    context[0].page_id,context[Math.floor(context.length/2)].page_id,context.at(-1).page_id]
  const [coverW,coverH]=getPageDims(layout.profile),coverScale=Math.min(260/coverW,240/coverH)
  const styles=['adaptive','grid','hero','gallery','rows','columns','full','keep']
  return createPortal(<div className="designer-overlay" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy)onClose()}}>
    <section className="designer-modal" role="dialog" aria-modal="true" aria-labelledby="designer-title">
      <header className="designer-header">
        <div><h2 id="designer-title">{t.title}</h2><p>{t.subtitle}</p></div>
        <button type="button" className="btn btn-sm" aria-label={t.close} onClick={onClose}>×</button>
      </header>
      <div className="designer-body">
        <aside className="designer-controls">
          <label>{t.scope}<select value={scope} disabled={busy} onChange={e=>{setScope(e.target.value);setPlan(p=>({...p,choices:[]}));setSource(null);setRevisions([])}}>
            <option value="page">{t.currentPage}</option><option value="spread">{t.spread}</option><option value="book">{t.wholeBook}</option>
          </select></label>
          <label>{t.brief}<textarea rows={3} maxLength={1000} disabled={busy} value={prompt} onChange={e=>setPrompt(e.target.value)} placeholder={revisions.length?t.refinePlaceholder:t.placeholder}/></label>
          <button className="btn btn-primary" disabled={busy||configured===null||!prompt.trim()||!context.length} onClick={generate}>{busy?t.generating:revisions.length?t.refine:t.generate}</button>
          <span className="designer-hint">{configured===false?t.setup:t.privacy}</span>
          {error&&<p role="alert" className="designer-error">{error}</p>}
          {revisions.length>0&&<div style={{display:'flex',flexDirection:'column',gap:6,maxHeight:200,overflow:'auto'}}>
            <strong className="text-xs">{t.revisions}</strong>
            {revisions.map((revision,i)=><div key={i} style={{border:'1px solid var(--border)',padding:7,borderRadius:6,fontSize:11}}>
              <p style={{margin:'0 0 4px',overflowWrap:'anywhere'}}>{revision.brief}</p>
              <button className="btn btn-sm" disabled={busy||stale} onClick={()=>{setPlan(revision.plan);setRevisions(prev=>prev.slice(0,i+1))}}>{revision.plan.theme.name} · {t.restore}</button>
            </div>)}
          </div>}
          <div className="designer-presets">{BOOK_THEMES.map(p=><button type="button" key={p.name} disabled={busy}
            aria-pressed={plan.theme.name===p.name} onClick={()=>preset(p)} style={{background:p.paper,color:p.ink,}}>
            <span style={{fontSize:19,fontFamily:family(p.display)}}>Aa</span><span>{lookName(p.name)}</span>
          </button>)}</div>
          <div className="designer-swatches">
            <label>{t.paper}<input type="color" value={plan.theme.paper} disabled={busy} onChange={e=>updateTheme({paper:e.target.value})}/></label>
            <label>{t.ink}<input type="color" value={theme.ink} disabled={busy} onChange={e=>updateTheme({ink:e.target.value})}/></label>
          </div>
          <label>{t.font}<select value={theme.font} disabled={busy} onChange={e=>updateTheme({font:e.target.value})}>
            <option value="serif">{t.serif}</option><option value="sans">{t.sans}</option><option value="mono">{t.mono}</option>
          </select></label>
          <label>{t.layout}<select value={theme.preferred_layout} disabled={busy} onChange={e=>updateTheme({preferred_layout:e.target.value},true)}>
            {styles.map(s=><option key={s} value={s}>{t.styles[s]}</option>)}
          </select></label>
          <label className="designer-check"><input type="checkbox" checked={changeLayouts} disabled={busy} onChange={e=>setChangeLayouts(e.target.checked)}/>{t.changeLayouts}</label>
          <label className="designer-check"><input type="checkbox" checked={restyleCaptions} disabled={busy} onChange={e=>setRestyleCaptions(e.target.checked)}/>{t.restyleCaptions}</label>
          {scope==='book'&&<label className="designer-check"><input type="checkbox" checked={changeCover} disabled={busy} onChange={e=>setChangeCover(e.target.checked)}/>{t.changeCover}</label>}
        </aside>
        <main className="designer-preview">
          <div className="designer-theme" style={{background:theme.paper,color:theme.ink,fontFamily:theme.display?family(theme.display):theme.font==='serif'?'Georgia,serif':theme.font==='mono'?'Courier,monospace':'Arial,sans-serif'}}>
            <h3 style={{fontFamily:'inherit',fontWeight:400,fontSize:26}}>{lookName(theme.name)}</h3><span style={{fontStyle:theme.italic?'italic':'normal'}}>{t.sample}</span>
          </div>
          <p className="designer-hint">{t.previewHint}</p>
          {!context.length&&<p>{t.noPages}</p>}
          {stale&&<p role="alert" className="designer-error">{t.stale}</p>}
          {context.length>80&&<p className="designer-hint">{t.largeBook}</p>}
          {scope==='book'&&changeCover&&theme.display&&proposal?.layout.profile?.cover?.front&&<div style={{display:'grid',placeItems:'center',padding:'14px 0'}}><DividerCanvas readOnly style={proposal.layout.profile.cover.front} canvasW={Math.round(coverW*coverScale)} canvasH={Math.round(coverH*coverScale)}
            albumInfo={{albumName:layout.album?.albumName,dateRange:layout.album?.dateRange,assetCount:layout.album?.assetCount}}/></div>}
          <div className="designer-comparisons">{previewIndices.map(idx=><div className="designer-comparison" key={idx}>
            <strong>{t.page} {idx+1}</strong>
            <div className="designer-pair">
              <div><span>{t.before}</span><SamplePage page={layout.pages[idx]} idx={idx} profile={layout.profile} aspects={photoAspects} transforms={photoTransforms}/></div>
              <div><span>{t.after}</span><SamplePage page={proposal.layout.pages[idx]} idx={idx} profile={layout.profile} aspects={photoAspects} transforms={photoTransforms}/></div>
            </div>
          </div>)}</div>
        </main>
      </div>
      <footer className="designer-footer">
        <span className="designer-hint">{proposal?.affected||0} {t.pagesAffected} · {proposal?.layoutChanges||0} {t.layoutsChanged} · {proposal?.captionChanges||0} {t.captionsChanged}</span>
        <button className="btn" onClick={onClose}>{t.cancel}</button>
        <button className="btn btn-primary" disabled={busy||stale||!proposal?.affected} onClick={()=>onApply(layout,proposal.layout)}>{t.apply}</button>
      </footer>
    </section>
  </div>,document.body)
}

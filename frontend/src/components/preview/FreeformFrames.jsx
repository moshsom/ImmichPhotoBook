import {useEffect,useRef,useState} from 'react'
import {useT} from '../../i18n.jsx'
import {marginsForPage,slotRect} from '../../utils/pageGeometry'
import {transformFrame,snapTargets,changeFrame} from '../../utils/freeformFrames'

const handles=['nw','n','ne','e','se','s','sw','w']
const positions={nw:[0,0],n:[50,0],ne:[100,0],e:[100,50],se:[100,100],s:[50,100],sw:[0,100],w:[0,50]}
export default function FreeformFrames({items,pw,ph,profile,scale,pageNum,index,onSelect,onDraft,onCommit}){
  const t=useT().freeform
  const [guides,setGuides]=useState({})
  const [draft,setDraft]=useState(null)
  const drag=useRef(null)
  const margin=marginsForPage(profile,pageNum)
  const width=(pw-margin.ml-margin.mr)*scale,height=(ph-margin.mt-margin.mb)*scale
  const gap=(profile?.gap_mm||3)*2.835
  const minimum={w:Math.min(100,Math.max(4,(gap+12)/(pw-margin.ml-margin.mr)*100)),
    h:Math.min(100,Math.max(4,(gap+12)/(ph-margin.mt-margin.mb)*100))}
  useEffect(()=>()=>onDraft(null),[])
  const start=(event,i,handle)=>{
    if(event.button!==0||width<=0||height<=0)return
    event.preventDefault();event.stopPropagation()
    onSelect(i)
    drag.current={pointer:event.pointerId,i,handle,x:event.clientX,y:event.clientY,original:items[i].slot,last:items[i].slot}
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const move=event=>{
    const d=drag.current
    if(!d||event.pointerId!==d.pointer)return
    const result=transformFrame(d.original,d.handle,(event.clientX-d.x)*100/width,(event.clientY-d.y)*100/height,
      {targets:snapTargets(items,d.i),minimum,tolerance:{x:500/width,y:500/height},snapping:!event.altKey})
    d.last=result.slot
    const next={index:d.i,slot:result.slot}
    setDraft(next);onDraft(next);setGuides(result.guides)
  }
  const end=(event,commit)=>{
    const d=drag.current
    if(!d||event.pointerId!==d.pointer)return
    drag.current=null;setDraft(null);onDraft(null);setGuides({})
    if(commit){const next=changeFrame(items,d.i,d.last);if(next!==items)onCommit(next)}
  }
  const handlers={onPointerMove:move,onPointerUp:e=>end(e,true),onPointerCancel:e=>end(e,false),onLostPointerCapture:e=>end(e,false)}
  const key=(event,i,handle='move')=>{
    const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.key]
    if(!delta)return
    event.preventDefault();event.stopPropagation()
    const step=event.shiftKey?5:0.5
    const slot=transformFrame(items[i].slot,handle,delta[0]*step,delta[1]*step,{minimum,snapping:false}).slot
    const next=changeFrame(items,i,slot)
    if(next!==items)onCommit(next)
  }
  return <div style={{position:'absolute',inset:0,zIndex:40,pointerEvents:'none'}}>
    {items.map((entry,i)=>{
      const slot=draft?.index===i?draft.slot:entry.slot
      const r=slotRect(slot,pw,ph,profile,scale,pageNum)
      return <div key={i} data-drag role="button" tabIndex={0} aria-label={t.frame+' '+(i+1)} aria-pressed={index===i}
        onFocus={()=>onSelect(i)} onKeyDown={e=>key(e,i)}
        onPointerDown={e=>start(e,i,'move')} {...handlers}
        style={{position:'absolute',left:r.x,top:r.y,width:Math.max(1,r.w),height:Math.max(1,r.h),boxSizing:'border-box',
          pointerEvents:'auto',border:index===i?'2px solid var(--success)':'1px dashed #ffffffbd',
          boxShadow:index===i?'0 0 0 1px #155d45':'0 0 0 1px #0005',cursor:'move',touchAction:'none',zIndex:i+1}}>
        <span style={{position:'absolute',top:2,left:2,fontSize:11,background:'#155d45',color:'white',padding:'2px 4px',borderRadius:3,pointerEvents:'none'}}>{i+1}</span>
      </div>
    })}
    {index!=null&&items[index]&&(()=>{
      const r=slotRect(draft?.index===index?draft.slot:items[index].slot,pw,ph,profile,scale,pageNum)
      return <div style={{position:'absolute',left:r.x,top:r.y,width:r.w,height:r.h,pointerEvents:'none',zIndex:items.length+2}}>
        {handles.map(handle=>{
          const [x,y]=positions[handle]
          return <button key={handle} data-drag type="button" aria-label={t.resize+' '+handle} title={t.resize}
            onPointerDown={e=>start(e,index,handle)} onKeyDown={e=>key(e,index,handle)} {...handlers}
            style={{position:'absolute',left:x+'%',top:y+'%',transform:'translate(-50%,-50%)',width:11,height:11,
              border:'1px solid #155d45',background:'#fff',borderRadius:2,padding:0,pointerEvents:'auto',touchAction:'none',
              cursor:handle+'-resize'}}/>
        })}
      </div>
    })()}
    {guides.x!=null&&<div style={{position:'absolute',top:margin.mt*scale,height,left:margin.ml*scale+width*guides.x/100,borderLeft:'1px solid #ffb000',zIndex:items.length+3,pointerEvents:'none'}}/>}
    {guides.y!=null&&<div style={{position:'absolute',left:margin.ml*scale,width,top:margin.mt*scale+height*guides.y/100,borderTop:'1px solid #ffb000',zIndex:items.length+3,pointerEvents:'none'}}/>}
  </div>
}

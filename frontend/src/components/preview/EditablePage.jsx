import { useState, useEffect, useRef, useCallback } from 'react'
import { createPortal } from 'react-dom'
import axios from 'axios'
import { getPageDims, slotRect, isMismatch, marginsForPage } from '../../utils/pageGeometry'
import { usePhone } from '../../utils/phone'
import ActionSheet from '../ActionSheet'
import { useT } from '../../i18n.jsx'
import SlotDividers from './SlotDividers'
import PhotoSlot from './PhotoSlot'
import MapSlot from './MapSlot'
import LayoutPickerDropdown from './LayoutPickerDropdown'
import EditorialLayoutPicker from './EditorialLayoutPicker'
import { pagePaper } from '../../utils/studioDesign'
import FreeformFrames from './FreeformFrames'
import {moveLayer} from '../../utils/freeformFrames'
import { DividerCanvas, DividerEditorModal, migrateDividerStyle } from '../../components/DividerEditor'
import { DEFAULT_COVER_CONFIG } from '../../components/CoverConfig'

export function autoNameSlots(slots, orientation) {
  const pageAR = orientation === 'landscape' ? 504/360 : 360/504
  const photo = slots.filter(s => s.slot_type !== 'caption')
  const capt  = slots.filter(s => s.slot_type === 'caption')
  const n = photo.length
  const suffix = capt.length > 0 ? ` +${capt.length}T` : ''
  if (n === 0) return capt.length === 1 ? '1 didascalia' : `${capt.length} didascalie`
  const nPort = photo.filter(s => (s.w / (s.h || 1)) * pageAR < 1).length
  const nLand = n - nPort
  if (n === 1) return `1 ${nPort ? 'verticale' : 'orizzontale'}${suffix}`
  if (n === 2) {
    if (nPort === 2) return `2 verticali${suffix}`
    if (nLand === 2) return `2 orizzontali${suffix}`
    return `vert + oriz${suffix}`
  }
  if (n === 3) {
    const areas = photo.map(s => s.w * s.h)
    const maxA = Math.max(...areas), minA = Math.min(...areas)
    if (maxA / minA > 2) return `1 grande + 2${suffix}`
    return `3 foto${suffix}`
  }
  const areas = photo.map(s => s.w * s.h)
  const maxA = Math.max(...areas), minA = Math.min(...areas)
  if (maxA / minA < 1.4) {
    if (n === 4) return `4 griglia 2×2${suffix}`
    if (n === 6) return `6 griglia 3×2${suffix}`
  }
  return `${n} foto${suffix}`
}

export default function EditablePage({ page, pageIdx, profile, allPageTypes,
                        photoAspects, photoTransforms, originalTransforms,
                        onTransformChange,
                        onUpdatePage, onOpenPicker, onAddCaption,
                        onDrop, maxW=570, onPhotoClick, onAddMap, isActive=false, zoomFactor=1,
                        fixedScale=null,
                        dividerMapUrl, assets, assetById={}, onSaveCustomLayout,
                        onRemovePermanently }) {
  const t = useT(); const tp = t.preview
  const phone = usePhone()
  const [swapFrom,setSwapFrom]=useState(null)   // phone: this photo is waiting for the one to trade places with
  const [resizing,setResizing]=useState(false)  // phone: show the frame handles
  const [pw,ph]=getPageDims(profile)
  const containerRef = useRef(null)
  const [containerW, setContainerW] = useState(maxW)

  useEffect(()=>{
    if(fixedScale!=null) return
    if(!containerRef.current) return
    const ro = new ResizeObserver(([e])=> setContainerW(e.contentRect.width||maxW))
    ro.observe(containerRef.current)
    return ()=>ro.disconnect()
  },[maxW, fixedScale])

  const maxH_px = typeof window !== 'undefined' ? window.innerHeight * 0.65 : 600
  const scale = fixedScale != null ? fixedScale : Math.min(containerW/pw, maxH_px/ph) * zoomFactor
  const W=pw*scale, H=ph*scale

  const [dragFromIdx,setDragFromIdx]=useState(null)
  const [dragOverIdx,setDragOverIdx]=useState(null)
  const [editCaptionIdx,setEditCaptionIdx]=useState(null)
  const [captionToolbarMore,setCaptionToolbarMore]=useState(false)
  const [syncToImmich,setSyncToImmich]=useState(false)
  const [showSymbols,setShowSymbols]=useState(false)
  const textareaRef=useRef(null)
  const [editPhotoSlot,setEditPhotoSlot]=useState(null)
  const [editMapSlot,setEditMapSlot]=useState(null)
  const [slotMenu,setSlotMenu]=useState(null) // {x,y,yAbove,title,items:[{icon,label,action,color,danger}]}
  const [dividerEditOpen,setDividerEditOpen]=useState(false)
  const [frameMode,setFrameMode]=useState(false)
  const [frameIndex,setFrameIndex]=useState(0)
  const [frameDraft,setFrameDraft]=useState(null)
  const commitFrames=items=>onUpdatePage({...page,items,_studio_freeform:true,page_type_id:'custom',
    page_type:{id:'custom',label:'Custom',slots:items.map(i=>i.slot)}})
  const reorderFrame=step=>{
    const next=frameIndex+step
    const items=moveLayer(page.items,frameIndex,next)
    if(items!==page.items){commitFrames(items);setFrameIndex(next)}
  }
  const addFreeFrame=()=>{
    const items=[...page.items,{slot:{x:30,y:30,w:40,h:40},item:null}]
    commitFrames(items);setFrameIndex(items.length-1)
  }
  useEffect(()=>{setFrameMode(false);setFrameIndex(0);setFrameDraft(null)},[pageIdx])

  // Phone: one tap on anything opens what can be done with it.
  const tapSlot=(e,slotIdx)=>{
    e.stopPropagation()
    if(frameMode||editPhotoSlot===slotIdx||editMapSlot===slotIdx) return
    if(swapFrom!==null){ swapItems(swapFrom,slotIdx); setSwapFrom(null); return }
    const item=page.items[slotIdx].item
    setEditPhotoSlot(null);setEditMapSlot(null)
    if(item?.type==='caption'){ setEditCaptionIdx(slotIdx); return }
    const [title,items]=slotActions(slotIdx)
    setSlotMenu({title,items,slotIdx})
  }
  const openSlotMenu=(e, title, items)=>{
    e.stopPropagation()
    const rect=e.currentTarget.closest('[data-slot-anchor]')?.getBoundingClientRect()
      || e.currentTarget.getBoundingClientRect()
    setSlotMenu({x:rect.left+rect.width/2, y:rect.bottom+8, yAbove:rect.top-8, title, items})
  }

  // Reset edit quando cambia pagina
  useEffect(()=>{setEditPhotoSlot(null);setEditCaptionIdx(null);setCaptionToolbarMore(false);setShowSymbols(false);setSlotMenu(null);setEditMapSlot(null);setSwapFrom(null);setResizing(false)},[pageIdx])

  useEffect(()=>{
    if(!slotMenu||phone) return
    const close=e=>{ if(!e.target.closest?.('[data-slot-menu]')) setSlotMenu(null) }
    const esc=e=>{ if(e.key==='Escape') setSlotMenu(null) }
    setTimeout(()=>{ window.addEventListener('pointerdown',close); window.addEventListener('keydown',esc) },0)
    return ()=>{ window.removeEventListener('pointerdown',close); window.removeEventListener('keydown',esc) }
  },[slotMenu,phone])

  // Quando si apre una caption: imposta syncToImmich in base a for_asset_id
  useEffect(()=>{
    if(editCaptionIdx!==null){
      const it=page.items[editCaptionIdx]?.item
      setSyncToImmich(false)
      setShowSymbols(false)
    }
  },[editCaptionIdx])

  const swapItems=(fromIdx,toIdx)=>{
    if(fromIdx===toIdx) return
    const ni=page.items.map(i=>({...i}))
    const tmp=ni[fromIdx].item;ni[fromIdx]={...ni[fromIdx],item:ni[toIdx].item};ni[toIdx]={...ni[toIdx],item:tmp}
    onUpdatePage({...page,items:ni})
  }

  const removeSlot=(slotIdx)=>{
    const items=page.items; if(items.length<=1) return
    const slot=items[slotIdx].slot; const EPS=1.5
    let mergeIdx=-1,mergeDir=null
    for(let i=0;i<items.length;i++){
      if(i===slotIdx) continue
      const s=items[i].slot
      if(Math.abs(s.y-slot.y)<EPS&&Math.abs(s.h-slot.h)<EPS){
        if(Math.abs((s.x+s.w)-slot.x)<EPS){mergeIdx=i;mergeDir='leftOf';break}
        if(Math.abs((slot.x+slot.w)-s.x)<EPS){mergeIdx=i;mergeDir='rightOf';break}
      }
      if(Math.abs(s.x-slot.x)<EPS&&Math.abs(s.w-slot.w)<EPS){
        if(Math.abs((s.y+s.h)-slot.y)<EPS){mergeIdx=i;mergeDir='above';break}
        if(Math.abs((slot.y+slot.h)-s.y)<EPS){mergeIdx=i;mergeDir='below';break}
      }
    }
    let newItems
    if(mergeIdx>=0){
      newItems=items.map((id,i)=>{
        if(i!==mergeIdx) return id
        const s={...id.slot}
        if(mergeDir==='leftOf')  s.w=parseFloat((s.w+slot.w).toFixed(2))
        if(mergeDir==='rightOf'){s.x=slot.x;s.w=parseFloat((s.w+slot.w).toFixed(2))}
        if(mergeDir==='above')   s.h=parseFloat((s.h+slot.h).toFixed(2))
        if(mergeDir==='below')  {s.y=slot.y;s.h=parseFloat((s.h+slot.h).toFixed(2))}
        return {...id,slot:s}
      }).filter((_,i)=>i!==slotIdx)
    } else {
      newItems=items.filter((_,i)=>i!==slotIdx)
    }
    setEditPhotoSlot(null)
    onUpdatePage({...page,items:newItems,page_type_id:'custom',
      page_type:{id:'custom',label:'Custom',slots:newItems.map(i=>i.slot)}})
  }

  const removeItem=(slotIdx)=>
    onUpdatePage({...page,items:page.items.map((id,i)=>i===slotIdx?{...id,item:null}:id)})

  const updateCaption=(slotIdx, text, style)=>
    onUpdatePage({...page,items:page.items.map((id,i)=>i===slotIdx
      ? {...id,item:{...id.item, ...(text!==undefined?{text}:{}), ...(style?{caption_style:style}:{})}}
      : id)})

  const addBadge=(slotIdx)=>{
    const id=page.items[slotIdx]; if(!id?.item) return
    const it=id.item
    const parts=[it._badge_location, it._badge_date].filter(Boolean)
    if(!parts.length) return
    const text=parts.join(' · ')
    const existing=(it.badges||[]).filter(b=>b.id!=='auto')
    const badge={id:'auto', text, type:'auto'}
    onUpdatePage({...page,items:page.items.map((id2,i)=>i===slotIdx
      ? {...id2,item:{...id2.item,badges:[...existing,badge]}}
      : id2)})
  }

  const removeBadge=(slotIdx, badgeId)=>
    onUpdatePage({...page,items:page.items.map((id,i)=>i===slotIdx
      ? {...id,item:{...id.item,badges:(id.item?.badges||[]).filter(b=>b.id!==badgeId)}}
      : id)})

  // Sync caption text back to Immich as asset description
  const syncCaptionToImmich = async (slotIdx) => {
    const id = page.items[slotIdx]
    if (!id?.item?.for_asset_id || !id.item.text) return
    try {
      await axios.post(`/api/assets/${id.item.for_asset_id}/description`, {
        asset_id: id.item.for_asset_id,
        description: id.item.text,
      })
    } catch(e) { console.warn('Immich sync failed', e) }
  }

  // What can be done with the thing in a slot: [title, actions]. Labels starting with a symbol lose it in the menu.
  const slotActions=slotIdx=>{
    const item=page.items[slotIdx].item
    if(!item){
      const canRemove=page.items.length>1
      return [tp.slotMenuEmpty, [
                      {label:tp.choosePhoto, action:()=>{ onOpenPicker(pageIdx,slotIdx); setSlotMenu(null) }},
                      {label:tp.addCaptionBtn, action:()=>{ onAddCaption(pageIdx,slotIdx); setSlotMenu(null) }},
                      {label:tp.slotAddMap,  action:()=>{ onAddMap?.(pageIdx,slotIdx); setSlotMenu(null) }},
                      ...(canRemove?[{label:tp.removeSlot, action:()=>{ removeSlot(slotIdx); setSlotMenu(null) }, danger:true}]:[]),
      ]]
    }
    if(item.type==='map') return [tp.slotMenuMap, [
                    {label:tp.mapReposition, action:()=>{ setEditMapSlot(slotIdx); setSlotMenu(null) }},
                    {label:tp.mapRegenerate, action:()=>{ onAddMap?.(pageIdx,slotIdx); setSlotMenu(null) }},
                    {label:tp.mapRemove, action:()=>{ removeItem(slotIdx); setSlotMenu(null) }, danger:true},
    ]]
    if(item.type==='caption') return [tp.slotMenuCaption, [
                        {label:tp.editCaption, action:()=>{ setEditCaptionIdx(slotIdx); setSlotMenu(null) }},
                        {label:tp.captionRemove, action:()=>{ removeItem(slotIdx); setSlotMenu(null) }, danger:true},
    ]]
    const mismatch=isMismatch(photoAspects[item.asset_id],page.items[slotIdx].slot)
    const hasBadgeData=!!(item._badge_date||item._badge_location)
    return [tp.slotMenuPhoto, [
                    {id:'move', label: mismatch ? tp.repositionMismatch : tp.reposition, action:()=>{ setEditPhotoSlot(slotIdx); setSlotMenu(null) }, color: mismatch?'var(--danger)':undefined},
                    ...(hasBadgeData?[{id:'badge', label:tp.addBadge, action:()=>{ addBadge(slotIdx); setSlotMenu(null) }}]:[]),
                    {label:tp.slotInsertMap, action:()=>{ onAddMap?.(pageIdx,slotIdx); setSlotMenu(null) }},
                    {id:'change', label:tp.changePhoto, action:()=>{ onOpenPicker(pageIdx,slotIdx); setSlotMenu(null) }},
                    {label:tp.addCaption, action:()=>{ onAddCaption(pageIdx,slotIdx); setSlotMenu(null) }},
                    {label:tp.removePhoto, action:()=>{ removeItem(slotIdx); setSlotMenu(null) }, danger:true},
                    {label:tp.removePermFromAlbum, action:()=>{ const aid=item.asset_id; onRemovePermanently?.(aid,slotIdx); setSlotMenu(null) }, danger:true},
    ]]
  }

  const changePageType=(ptId)=>{
    const pt=allPageTypes.find(p=>p.id===ptId);if(!pt) return
    // Merge visible items + previously pooled overflow so photos are restored when
    // switching back to a layout with more slots.
    const visible = page.items.map(i=>i.item).filter(Boolean)
    const pool    = (page._photo_pool||[]).filter(Boolean)
    const inView  = new Set(visible.map(i=>i.asset_id).filter(Boolean))
    const merged  = [...visible, ...pool.filter(i=>!inView.has(i.asset_id))]
    const newItems= pt.slots.map((slot,idx)=>({slot, item:merged[idx]??null}))
    const newPool = merged.slice(pt.slots.length)
    onUpdatePage({...page, page_type_id:ptId, page_type:pt, items:newItems, _photo_pool:newPool})
  }

  const addSlot=()=>{
    let bigIdx=0,bigArea=0
    page.items.forEach((id,i)=>{const a=id.slot.w*id.slot.h;if(a>bigArea){bigArea=a;bigIdx=i}})
    const slot=page.items[bigIdx].slot
    let s1,s2
    if(slot.w>=slot.h){
      const half=parseFloat((slot.w/2).toFixed(2))
      s1={...slot,w:half}
      s2={x:parseFloat((slot.x+half).toFixed(2)),y:slot.y,w:parseFloat((slot.w-half).toFixed(2)),h:slot.h}
    } else {
      const half=parseFloat((slot.h/2).toFixed(2))
      s1={...slot,h:half}
      s2={x:slot.x,y:parseFloat((slot.y+half).toFixed(2)),w:slot.w,h:parseFloat((slot.h-half).toFixed(2))}
    }
    const ni=[...page.items];ni[bigIdx]={...ni[bigIdx],slot:s1};ni.push({slot:s2,item:null})
    onUpdatePage({...page,items:ni,page_type_id:'custom',
      page_type:{id:'custom',label:'Custom',slots:ni.map(i=>i.slot)}})
  }


  // Special pages: album cover marker and blank separator
  if (page?._album_cover) {
    const cs = profile?.cover_style || {}
    return (
      <div ref={containerRef} style={{width:'100%',display:'flex',flexDirection:'column',alignItems:'center'}}>
        <div style={{width:W,height:H,background:cs.bg||'#0a0a0e',
          boxShadow:'var(--shadow-page)',borderRadius:2,overflow:'hidden',
          display:'flex',alignItems:'center',justifyContent:'center',flexDirection:'column',gap:14}}>
          <div style={{width:'60%',height:1,background:(cs.accent_color||'#d4aa5a')+'99'}}/>
          <p style={{fontFamily:'var(--font-body)',fontWeight:600,
            fontSize:Math.round(24*scale*2),color:cs.text_color||'#f0ede6',textAlign:'center',padding:'0 16px'}}>
            {tp.sectionCover(page._album_info?.albumName)}
          </p>
          {page._album_info?.assetCount>0 && (
            <p style={{fontSize:Math.round(11*scale*2),color:cs.accent_color||'#d4aa5a',fontFamily:'var(--font-mono)'}}>
              {tp.photoCount(page._album_info.assetCount)}
            </p>
          )}
          <div style={{width:'60%',height:1,background:(cs.accent_color||'#d4aa5a')+'99'}}/>
        </div>
      </div>
    )
  }

  if (page?._album_separator) {
    return (
      <div ref={containerRef} style={{width:'100%',display:'flex',flexDirection:'column',alignItems:'center'}}>
        <div style={{width:W,height:H,background:pagePaper(page,'#e8e4dc'),
          boxShadow:'var(--shadow-page)',borderRadius:2,
          display:'flex',alignItems:'center',justifyContent:'center'}}>
          <p style={{fontSize:11,color:'#aaa',fontFamily:'var(--font-body)'}}>{tp.blankPage}</p>
        </div>
      </div>
    )
  }

  const isDivider = !!page?._album_divider

  // Divider pages use a dedicated element-based renderer instead of the slot system.
  if (isDivider) {
    const ds = migrateDividerStyle(page._divider_style)
    return (
      <>
      <div ref={containerRef} style={{width:'100%',display:'flex',flexDirection:'column',alignItems:'center'}}>
        {/* Ghost toolbar — same height as photo-page toolbar so spread alignment matches */}
        {allPageTypes.length>0 && (()=>{
          const slotPreviewH = Math.round(ph/pw * 52)
          return (
            <div style={{display:'flex',gap:6,alignItems:'center',marginBottom:8,flexShrink:0,visibility:'hidden'}}>
              <span className="text-xs text-muted" style={{flexShrink:0}}>Layout:</span>
              <div style={{flex:1,minWidth:0,display:'flex',alignItems:'center',gap:6,
                fontSize:11,padding:'3px 6px',
                background:'var(--bg3)',border:'1px solid var(--border)',
                color:'var(--text)',borderRadius:5,minHeight:slotPreviewH}}>—</div>
              <button className="btn btn-sm" style={{fontSize:11,flexShrink:0,padding:'3px 8px'}}>+ Slot</button>
            </div>
          )
        })()}
        <div style={{position:'relative',flexShrink:0,cursor:'pointer'}} onClick={()=>setDividerEditOpen(true)}>
          <div style={{width:W,height:H,borderRadius:2,boxShadow:'var(--shadow-page)',overflow:'hidden'}}>
            <DividerCanvas
              style={ds}
              albumInfo={page._album_info}
              canvasW={W} canvasH={H}
              readOnly
              dividerMapUrl={dividerMapUrl}
            />
          </div>
        </div>
        <p className="text-xs text-muted" style={{marginTop:6}}>{tp.coverClickToEdit}</p>
      </div>
      {dividerEditOpen && (
        <DividerEditorModal
          value={ds}
          onChange={newDs=>onUpdatePage({...page,_divider_style:newDs})}
          onClose={()=>setDividerEditOpen(false)}
          profile={profile}
          albumInfo={page._album_info}
          dividerMapUrl={dividerMapUrl}
          assets={assets}
        />
      )}
      </>
    )
  }

  return (
    <>
    <div ref={containerRef} style={{width:'100%',display:'flex',flexDirection:'column',alignItems:'center'}}>
      <div className="page-tools">
        {!frameMode&&allPageTypes.length>0&&(<>
          <LayoutPickerDropdown
            allPageTypes={allPageTypes}
            currentId={page.page_type_id||''}
            profile={profile}
            onChange={changePageType}/>
          <button className="btn btn-sm" style={{fontSize:11,flexShrink:0,padding:'3px 8px'}}
            title={tp.addSlot} onClick={addSlot}>+ Slot</button>
          {page.page_type_id==='custom' && onSaveCustomLayout && (
            <button className="btn btn-sm btn-primary" style={{fontSize:11,flexShrink:0,padding:'3px 8px'}}
              title={tp.saveCustomLayoutTitle}
              onClick={()=>onSaveCustomLayout(page.items.map(i=>i.slot))}>
              {tp.saveBtn}
            </button>
          )}
        </>)}
        {!frameMode&&<EditorialLayoutPicker key={pageIdx} page={page} pageIdx={pageIdx} profile={profile}
          photoAspects={photoAspects} photoTransforms={photoTransforms} onUpdatePage={onUpdatePage}/>}
        <button className={'btn btn-sm '+(frameMode?'btn-primary':'')} aria-pressed={frameMode} onClick={()=>{
          setFrameMode(v=>!v);setFrameDraft(null);setEditCaptionIdx(null);setEditPhotoSlot(null);setEditMapSlot(null)
        }}>{frameMode?t.freeform.done:t.freeform.title}</button>
        {phone&&!frameMode&&<button className={'btn btn-sm '+(resizing?'btn-primary':'')} aria-pressed={resizing} onClick={()=>setResizing(v=>!v)}>{resizing?t.mobile.resizeDone:t.mobile.resize}</button>}
        {frameMode&&<>
          <button className="btn btn-sm" onClick={addFreeFrame}>{t.freeform.add}</button>
          <select aria-label={t.freeform.layer} value={Math.min(frameIndex,page.items.length-1)} onChange={e=>setFrameIndex(Number(e.target.value))}
            style={{maxWidth:140,fontSize:11,background:'var(--bg3)',color:'var(--text)',border:'1px solid var(--border)'}}>
            {page.items.map((entry,i)=><option value={i} key={i}>{t.freeform.frame} {i+1} · {entry.item?.type||t.freeform.empty}</option>)}
          </select>
          <button className="btn btn-sm" disabled={frameIndex<=0} onClick={()=>reorderFrame(-1)}>{t.freeform.back}</button>
          <button className="btn btn-sm" disabled={frameIndex>=page.items.length-1} onClick={()=>reorderFrame(1)}>{t.freeform.forward}</button>
          <span className="text-xs text-muted">{t.freeform.hint}</span>
        </>}
      </div>
      {swapFrom!==null&&<p className="swap-hint" role="status">{t.mobile.swapHint}<button className="quiet" onClick={()=>setSwapFrom(null)}>{t.mobile.cancel}</button></p>}
      {/* Page canvas */}
      {(
      <div style={{width:W,height:H,
        background: pagePaper(page),
        position:'relative',
        boxShadow:'var(--shadow-page)',borderRadius:2,overflow:'hidden',
        outline: isActive && !phone ? '2px solid var(--accent)' : 'none', outlineOffset:'3px',
        userSelect:'none',WebkitUserSelect:'none'}}>
        {/* Margin overlay — shows actual margin lines per page */}
        {(()=>{
          const _mo = marginsForPage(profile, pageIdx+2)
          const bleedMm = profile?.bleed ? (profile?.bleed_mm||3) : 0
          const bleedPx = bleedMm * 2.835 * scale
          const mlPx = _mo.ml*scale, mrPx = _mo.mr*scale
          const mtPx = _mo.mt*scale, mbPx = _mo.mb*scale
          return (
            <svg className="page-guides" style={{position:'absolute',inset:0,width:'100%',height:'100%',pointerEvents:'none',zIndex:1}} overflow="visible">
              {/* Margin lines */}
              <line x1={mlPx} y1={0} x2={mlPx} y2={H} stroke="rgba(100,140,200,0.35)" strokeWidth={0.7} strokeDasharray="4,3"/>
              <line x1={W-mrPx} y1={0} x2={W-mrPx} y2={H} stroke="rgba(100,140,200,0.35)" strokeWidth={0.7} strokeDasharray="4,3"/>
              <line x1={0} y1={mtPx} x2={W} y2={mtPx} stroke="rgba(100,140,200,0.35)" strokeWidth={0.7} strokeDasharray="4,3"/>
              <line x1={0} y1={H-mbPx} x2={W} y2={H-mbPx} stroke="rgba(100,140,200,0.35)" strokeWidth={0.7} strokeDasharray="4,3"/>
              {/* Binding edge highlight */}
              {profile?.duplex && (
                <rect
                  x={(pageIdx+2)%2===0 ? W-mrPx-1 : mlPx-2}
                  y={0} width={3} height={H}
                  fill="rgba(21,93,69,0.18)"
                />
              )}
              {/* Bleed indicators (corner marks) */}
              {bleedMm > 0 && profile?.crop_marks && (
                <g stroke="rgba(200,0,0,0.4)" strokeWidth={0.7}>
                  <line x1={0} y1={bleedPx} x2={bleedPx*0.6} y2={bleedPx}/>
                  <line x1={bleedPx} y1={0} x2={bleedPx} y2={bleedPx*0.6}/>
                  <line x1={W} y1={bleedPx} x2={W-bleedPx*0.6} y2={bleedPx}/>
                  <line x1={W-bleedPx} y1={0} x2={W-bleedPx} y2={bleedPx*0.6}/>
                  <line x1={0} y1={H-bleedPx} x2={bleedPx*0.6} y2={H-bleedPx}/>
                  <line x1={bleedPx} y1={H} x2={bleedPx} y2={H-bleedPx*0.6}/>
                  <line x1={W} y1={H-bleedPx} x2={W-bleedPx*0.6} y2={H-bleedPx}/>
                  <line x1={W-bleedPx} y1={H} x2={W-bleedPx} y2={H-bleedPx*0.6}/>
                </g>
              )}
            </svg>
          )
        })()}

        {(page?.items||[]).map((id,slotIdx)=>{
          const slot=(frameMode&&frameDraft?.index===slotIdx?frameDraft.slot:id.slot)||{x:0,y:0,w:100,h:100}
          const item=id.item
          const r=slotRect(slot,pw,ph,profile,scale,pageIdx+2)
          const panKey=`${pageIdx}_${slotIdx}`
          const transform=photoTransforms[panKey]||{x:50,y:50,zoom:1}
          const photoAR=item?.type==='photo'?photoAspects[item.asset_id]:null
          const mismatch=item?.type==='photo'&&isMismatch(photoAR,slot)
          const isPhotoEdit=editPhotoSlot===slotIdx
          const isMapEdit=editMapSlot===slotIdx
          const isDragSrc=dragFromIdx===slotIdx
          const isDragTgt=dragOverIdx===slotIdx
          const isCaptionEdit=editCaptionIdx===slotIdx
          const canDrag=!phone&&!frameMode&&!!item&&!isPhotoEdit&&!isMapEdit&&!isCaptionEdit
          const outlineColor=isPhotoEdit||isMapEdit?'#6a8fd8':mismatch?'var(--danger)':isDragTgt?'var(--accent)':'transparent'
          const outlineStyle=isDragTgt?'2px dashed':'3px solid'

          return (
            <div key={slotIdx}
              onClick={e=>{
                if(phone) { tapSlot(e,slotIdx); return }
                if(item?.type==='photo'&&!isPhotoEdit&&!isCaptionEdit) onPhotoClick?.(item.asset_id)
              }}
              {...(phone&&!frameMode&&!isPhotoEdit&&!isMapEdit?{role:'button',tabIndex:0,'aria-label':`${item?{photo:tp.slotMenuPhoto,map:tp.slotMenuMap,caption:tp.slotMenuCaption}[item.type]:tp.slotMenuEmpty} ${slotIdx+1}`,
                onKeyDown:e=>{ if(e.target===e.currentTarget&&(e.key==='Enter'||e.key===' ')){e.preventDefault();tapSlot(e,slotIdx)} }}:{})}
              draggable={canDrag}
              onDragStart={e=>{if(!canDrag){e.preventDefault();return};setDragFromIdx(slotIdx)}}
              onDragEnd={()=>{setDragFromIdx(null);setDragOverIdx(null)}}
              onDragOver={e=>{
                e.preventDefault()
                // Accetta anche drag dal pannello album
                setDragOverIdx(slotIdx)
              }}
              onDragLeave={()=>setDragOverIdx(null)}
              onDrop={e=>{
                e.preventDefault()
                const extAssetId=e.dataTransfer.getData('asset_id')
                if(extAssetId) {
                  onDrop(pageIdx,slotIdx,extAssetId)
                } else if(dragFromIdx!=null) {
                  swapItems(dragFromIdx,slotIdx)
                }
                setDragFromIdx(null);setDragOverIdx(null)
              }}
              style={{
                position:'absolute',left:r.x,top:r.y,width:r.w,height:r.h,
                overflow:'hidden',boxSizing:'border-box',
                  outline:swapFrom===slotIdx?'3px solid var(--accent)':`${outlineStyle} ${outlineColor}`,outlineOffset:'-3px',
                zIndex:frameMode?1:isDragSrc||isDragTgt?5:isPhotoEdit?8:1,
              }}>

              {/* Empty slot — ＋ opens picker directly, ⋮ opens full menu */}
              {!item&&(
                <>
                  <div
                    style={{width:'100%',height:'100%',background:'#d0cdc6',
                      display:'flex',alignItems:'center',justifyContent:'center',
                      cursor:'pointer',userSelect:'none'}}
                    onClick={e=>{ if(phone) return; e.stopPropagation(); onOpenPicker(pageIdx,slotIdx) }}>
                    <span style={{fontSize:Math.max(10,Math.min(22,r.w*0.18)),color:'#999',
                      fontFamily:'var(--font-body)',lineHeight:1,pointerEvents:'none'}}>＋</span>
                  </div>
                  <button className="slot-menu-btn" title={tp.slotActions} aria-label={tp.slotActions} onClick={e=>{
                    e.stopPropagation()
                    openSlotMenu(e, ...slotActions(slotIdx))
                  }}>⋮</button>
                </>
              )}

              {/* Photo */}
              {item?.type==='photo'&&(
                <PhotoSlot
                  item={item}
                  slotW={r.w} slotH={r.h}
                  transform={transform}
                  photoAR={photoAR}
                  isEditMode={isPhotoEdit}
                  mismatch={mismatch}
                  onEnterEdit={()=>setEditPhotoSlot(slotIdx)}
                  onExitEdit={()=>setEditPhotoSlot(null)}
                  originalTransform={item?.type==='photo'
                    ? (originalTransforms?.[panKey] ?? {x:50, y:50, zoom:1})
                    : null}
                  onTransformChange={t=>onTransformChange(panKey,t)}
                  onResetTransform={(origT)=>{
                    onTransformChange(panKey, origT || {x:50, y:50, zoom:1})
                  }}
                />
              )}

              {/* Favorite / description badges — bottom-left to avoid mismatch badge overlap */}
              {item?.type==='photo'&&!isPhotoEdit&&(()=>{
                const asset = assetById[item.asset_id]
                if (!asset) return null
                const isFav = asset.isFavorite
                const hasDesc = !!(asset.description || asset.exifInfo?.description)
                if (!isFav && !hasDesc) return null
                const sz = Math.max(8,Math.min(14,r.w*0.1))
                return (
                  <div style={{ position:'absolute', bottom:3, left:3, display:'flex', gap:2,
                    pointerEvents:'auto', zIndex:4 }}>
                    {isFav  && <span title={tp.favoriteTitle} style={{ fontSize:sz,
                      lineHeight:1, color:'#fff', filter:'drop-shadow(0 1px 2px rgba(0,0,0,0.8))', cursor:'default' }}>★</span>}
                    {hasDesc && <span title={tp.captionBadgeTitle} style={{ fontSize:sz,
                      lineHeight:1, color:'#fff', filter:'drop-shadow(0 1px 2px rgba(0,0,0,0.8))', cursor:'default' }}>❝</span>}
                  </div>
                )
              })()}

              {/* Photo location/date badges overlay */}
              {item?.type==='photo'&&!isPhotoEdit&&(item.badges||[]).length>0&&(()=>{
                const bc = profile?.badge_config || {}
                const pos = bc.position || 'bottom-right'
                const shape = bc.shape || 'rounded'
                const fs = Math.max(6, (bc.font_size || 10) * scale)
                const br = shape==='pill' ? 99 : shape==='rounded' ? 4 : 1
                return (item.badges||[]).map(badge=>(
                  <div key={badge.id}
                    style={{
                      position:'absolute',
                      ...(pos.includes('top') ? {top: 4*scale} : {bottom: 4*scale}),
                      ...(pos.includes('left') ? {left: 4*scale} : {right: 4*scale}),
                      display:'flex', alignItems:'center', gap: 2*scale,
                      background: bc.bg_color || 'rgba(0,0,0,0.55)',
                      color: bc.text_color || '#ffffff',
                      fontSize: fs,
                      padding: `${1.5*scale}px ${5*scale}px`,
                      borderRadius: br,
                      zIndex:5, pointerEvents:phone?'none':'auto',
                      whiteSpace:'nowrap',
                    }}>
                    <span style={{lineHeight:1}}>{badge.text}</span>
                    {!phone&&<button
                      onClick={e=>{ e.stopPropagation(); removeBadge(slotIdx, badge.id) }}
                      title={tp.removeBadge}
                      style={{ background:'none', border:'none', cursor:'pointer',
                        color: bc.text_color || '#ffffff', padding:0, fontSize: fs,
                        lineHeight:1, opacity:0.75, marginLeft: 2*scale }}>✕</button>}
                  </div>
                ))
              })()}

              {/* ⋮ button — opens floating action menu for photo slot */}
              {item?.type==='photo'&&!isPhotoEdit&&(
                <button className="slot-menu-btn" title={tp.slotActions} aria-label={tp.slotActions} onClick={e=>{
                  e.stopPropagation()
                  openSlotMenu(e, ...slotActions(slotIdx))
                }}>⋮</button>
              )}



              {/* Map */}
              {item?.type==='map'&&(
                <MapSlot
                  item={item} slotW={r.w} slotH={r.h}
                  transform={transform}
                  isEditMode={isMapEdit}
                  onEnterEdit={()=>setEditMapSlot(slotIdx)}
                  onExitEdit={()=>setEditMapSlot(null)}
                  onTransformChange={t=>onTransformChange(panKey,t)}
                  onResetTransform={()=>onTransformChange(panKey,{x:50,y:50,zoom:1})}/>
              )}
              {/* ⋮ button — opens floating action menu for map slot */}
              {item?.type==='map'&&!isMapEdit&&(
                <button className="slot-menu-btn" title={tp.slotActions} aria-label={tp.slotActions} onClick={e=>{
                  e.stopPropagation()
                  openSlotMenu(e, ...slotActions(slotIdx))
                }}>⋮</button>
              )}

              {/* Caption */}
              {item?.type==='caption'&&(()=>{
                const profileCs = profile?.caption_style || {}
                const sessionCs = (() => { try { return JSON.parse(sessionStorage.getItem('pb_caption_style')||'{}') } catch { return {} } })()
                const cs = { ...profileCs, ...sessionCs, ...(item.caption_style||{}) }
                const font          = cs.font          || 'Georgia, serif'
                const size          = cs.size          || 13
                const color         = cs.color         || '#e8e6e0'
                const bg            = cs.bg            || '#111116'
                const align         = cs.align         || 'left'
                const valign        = cs.valign        || 'center'
                const italic        = cs.italic        !== false
                const bold          = cs.bold          || false
                const underline     = cs.underline     || false
                const lineHeight    = cs.lineHeight    || 1.55
                const letterSpacing = cs.letterSpacing || 0

                const setCs = (key, val) => {
                  try {
                    const cur = JSON.parse(sessionStorage.getItem('pb_caption_style')||'{}')
                    sessionStorage.setItem('pb_caption_style', JSON.stringify({...cur, [key]: val}))
                  } catch {}
                  updateCaption(slotIdx, undefined, {...(item.caption_style||{}), [key]: val})
                }

                const insertSymbol = (sym) => {
                  const ta = textareaRef.current
                  if (!ta) return
                  const start = ta.selectionStart, end = ta.selectionEnd
                  const newText = ta.value.substring(0, start) + sym + ta.value.substring(end)
                  updateCaption(slotIdx, newText)
                  requestAnimationFrame(() => {
                    if (textareaRef.current) {
                      textareaRef.current.selectionStart = textareaRef.current.selectionEnd = start + sym.length
                      textareaRef.current.focus()
                    }
                  })
                }

                // ── Toolbar helpers ──────────────────────────────────
                const TB = (active, extra={}) => ({
                  width:22, height:22, flexShrink:0, padding:0,
                  border:`1px solid ${active?'rgba(21,93,69,0.55)':'var(--border)'}`,
                  borderRadius:4, cursor:'pointer',
                  background: active?'rgba(21,93,69,0.22)':'var(--bg3)',
                  color: active?'var(--accent)':'var(--text)', fontSize:11,
                  display:'flex', alignItems:'center', justifyContent:'center',
                  ...extra,
                })
                const SEP = { width:1, height:16, background:'var(--border)', flexShrink:0, margin:'0 2px' }
                const TEXT_PRESETS = ['#ffffff','#f0ede6','#e8e4d0','#d4aa5a','#a8cfe8','#c8a0e8','#a8e0b0','#111116']
                const BG_PRESETS   = ['#111116','#13141a','#1a1a2e','#0a0a0e','transparent','#f0ece4','#2a1a0e','#1a2a1a']
                const FONTS = [
                  ['pb-body',                             'Hanken'],
                  ['pb-caveat',                           'Caveat'],
                  ['pb-cormorant',                        'Cormorant'],
                  ['pb-youngserif',                       'Young Serif'],
                  ['Georgia, serif',                     'Georgia'],
                  ['"Playfair Display", Georgia, serif',  'Playfair'],
                  ['"Helvetica Neue", Arial, sans-serif', 'Helvetica'],
                  ['Montserrat, Arial, sans-serif',       'Montserrat'],
                  ['"Courier New", monospace',            'Courier'],
                  ['var(--font-display)',                 'Display'],
                  ['var(--font-mono)',                    'Mono'],
                ]

                const closeCaption=()=>{ if(syncToImmich) syncCaptionToImmich(slotIdx); setEditCaptionIdx(null) }
                // Floating toolbar — portal to document.body, unaffected by slot size.
                const toolbar = isCaptionEdit && createPortal(
                      <div className="caption-bar" onClick={e=>e.stopPropagation()} style={{
                        position:'fixed', ...(phone?{top:8}:{bottom:20}), left:'50%', transform:'translateX(-50%)',
                        width:'min(calc(100vw - 24px), 720px)',
                        background:'var(--bg2)', backdropFilter:'blur(18px)',
                        borderRadius:14, border:'1px solid var(--border)',
                        boxShadow:'var(--shadow-lg)',
                        zIndex:9999, overflow:'hidden',
                        userSelect:'none', WebkitUserSelect:'none',
                      }}>
                        {phone&&<div className="caption-top">
                          <div><h2>{tp.slotMenuCaption}</h2><button className="quiet" style={{color:'var(--danger)'}} onClick={()=>{setEditCaptionIdx(null);removeItem(slotIdx)}}>{t.mobile.removeText}</button><button className="quiet strong" onClick={closeCaption}>{t.mobile.done}</button></div>
                          <textarea ref={textareaRef} autoFocus rows={3} aria-label={t.mobile.text} value={item.text||''} onChange={e=>updateCaption(slotIdx,e.target.value)}/>
                        </div>}
                        {/* ── Main row ── */}
                        <div className="caption-tools" onMouseDown={e=>e.preventDefault()} style={{
                          display:'flex', gap:3, padding:'7px 10px', alignItems:'center', flexWrap:'wrap',
                        }}>
                          <span style={{fontSize:11,color:'var(--text3)',fontFamily:'var(--font-body)',
                            letterSpacing:'0.08em',flexShrink:0,marginRight:1}}>{tp.slotMenuCaption}</span>
                          <div style={SEP}/>

                          {/* Font family */}
                          <select value={font} onMouseDown={e=>e.stopPropagation()} onChange={e=>setCs('font',e.target.value)}
                            style={{height:26,fontSize:11,background:'var(--bg3)',
                              border:'1px solid var(--border)',borderRadius:6,
                              color:'var(--text)',padding:'0 4px',flexShrink:0,maxWidth:94,cursor:'pointer'}}>
                            {FONTS.map(([v,l])=><option key={v} value={v}>{l}</option>)}
                          </select>

                          {/* Font size ± */}
                          <div style={{display:'flex',alignItems:'center',gap:1,flexShrink:0}}>
                            <button onMouseDown={e=>{e.preventDefault();setCs('size',Math.max(6,size-1))}}
                              style={TB(false,{width:24,height:26,borderRadius:5})}>−</button>
                            <input type="number" min={6} max={120} value={size}
                              onMouseDown={e=>e.stopPropagation()} onChange={e=>setCs('size',+e.target.value)}
                              style={{width:34,height:26,background:'var(--bg3)',
                                border:'1px solid var(--border)',borderRadius:5,
                                color:'var(--text)',fontSize:11,textAlign:'center',padding:0}}/>
                            <button onMouseDown={e=>{e.preventDefault();setCs('size',Math.min(120,size+1))}}
                              style={TB(false,{width:24,height:26,borderRadius:5})}>+</button>
                          </div>

                          <div style={SEP}/>

                          {/* B I U */}
                          <button onMouseDown={e=>{e.preventDefault();setCs('bold',!bold)}}
                            style={TB(bold,{width:26,height:26,borderRadius:5,fontSize:13})}><b>B</b></button>
                          <button onMouseDown={e=>{e.preventDefault();setCs('italic',!italic)}}
                            style={TB(italic,{width:26,height:26,borderRadius:5,fontSize:13})}><i>I</i></button>
                          <button onMouseDown={e=>{e.preventDefault();setCs('underline',!underline)}}
                            style={TB(underline,{width:26,height:26,borderRadius:5,fontSize:13,textDecoration:'underline'})}>U</button>

                          <div style={SEP}/>

                          {/* Text align */}
                          {[['←','left'],['↔','center'],['→','right']].map(([icon,v])=>(
                            <button key={v} onMouseDown={e=>{e.preventDefault();setCs('align',v)}}
                              style={TB(align===v,{width:26,height:26,borderRadius:5,fontSize:14})} title={v}>{icon}</button>
                          ))}

                          <div style={SEP}/>

                          {/* Text color swatches + picker */}
                          <span style={{fontSize:11,color:'var(--text3)',flexShrink:0}}>T</span>
                          {TEXT_PRESETS.map(c=>(
                            <button key={c} onMouseDown={e=>{e.preventDefault();setCs('color',c)}} title={c}
                              style={{width:18,height:18,flexShrink:0,borderRadius:4,background:c,cursor:'pointer',padding:0,
                                border:color===c?'2px solid var(--accent)':'1px solid var(--border-strong)'}}/>
                          ))}
                          <input type="color" value={color} onMouseDown={e=>e.stopPropagation()}
                            onChange={e=>setCs('color',e.target.value)}
                            style={{width:22,height:22,flexShrink:0,padding:1,
                              border:'1px solid var(--border)',borderRadius:5,cursor:'pointer',background:'transparent'}}/>

                          <div style={SEP}/>

                          {/* Ω Simboli */}
                          <button onMouseDown={e=>{e.preventDefault();setShowSymbols(p=>!p);setCaptionToolbarMore(false)}}
                            style={TB(showSymbols,{width:28,height:26,borderRadius:5,fontSize:14})} title={tp.insertSymbol}>Ω</button>

                          {/* ⋯ More */}
                          <button onMouseDown={e=>{e.preventDefault();setCaptionToolbarMore(p=>!p);setShowSymbols(false)}}
                            style={TB(captionToolbarMore,{width:28,height:26,borderRadius:5,fontSize:16})} title={tp.moreOptions}>⋯</button>

                          {/* Push right */}
                          <div style={{marginLeft:'auto',display:'flex',gap:5,flexShrink:0,alignItems:'center'}}>
                            {/* Immich sync toggle */}
                            <button
                              onMouseDown={e=>{e.preventDefault();if(item.for_asset_id) setSyncToImmich(p=>!p)}}
                              title={item.for_asset_id ? (syncToImmich?tp.immichSyncOn:tp.immichSyncOff) : tp.immichSyncNone}
                              style={TB(syncToImmich&&!!item.for_asset_id,{padding:'0 8px',width:'auto',height:26,fontSize:11,
                                whiteSpace:'nowrap',borderRadius:5,
                                opacity:item.for_asset_id?1:0.35,cursor:item.for_asset_id?'pointer':'default'})}>
                              {syncToImmich&&item.for_asset_id?'↑ Immich':'○ Immich'}
                            </button>
                            <button onMouseDown={e=>{e.preventDefault();if(syncToImmich) syncCaptionToImmich(slotIdx);setEditCaptionIdx(null)}}
                              style={{...TB(false),width:30,height:30,background:'rgba(21,93,69,0.2)',
                                color:'var(--accent)',border:'1px solid rgba(21,93,69,0.4)',
                                fontSize:16,borderRadius:8}} title={tp.doneEsc}>✓</button>
                          </div>
                        </div>

                        {/* ── Symbol picker row ── */}
                        {showSymbols&&(
                          <div onMouseDown={e=>e.preventDefault()} style={{
                            display:'flex', gap:2, padding:'6px 10px', alignItems:'center', flexWrap:'wrap',
                            background:'var(--bg3)',
                            borderTop:'1px solid var(--bg3)',
                          }}>
                            {['©','®','™','—','–','•','…','°','×','÷','±','√','≈','≠','≤','≥',
                              '←','→','↑','↓','↔','↕','«','»','„','"','"','\'','\'','‰','€','£','¥','¢',
                              '½','¼','¾','¹','²','³','α','β','γ','δ','∞','♥','★','☆','✓','✗'].map(sym=>(
                              <button key={sym} onMouseDown={e=>{e.preventDefault();insertSymbol(sym)}}
                                style={{width:26,height:26,flexShrink:0,borderRadius:4,cursor:'pointer',padding:0,
                                  background:'var(--bg3)',border:'1px solid var(--border)',
                                  color:'var(--text)',fontSize:13,display:'flex',alignItems:'center',justifyContent:'center'}}>
                                {sym}
                              </button>
                            ))}
                          </div>
                        )}

                        {/* ── Extended row ── */}
                        {captionToolbarMore&&(
                          <div onMouseDown={e=>e.preventDefault()} style={{
                            display:'flex', gap:3, padding:'6px 10px', alignItems:'center', flexWrap:'wrap',
                            background:'var(--bg3)',
                            borderTop:'1px solid var(--bg3)',
                          }}>
                            {/* Vertical align */}
                            <span style={{fontSize:11,color:'var(--text3)',flexShrink:0}}>V-align</span>
                            {[['↑','flex-start'],['↕','center'],['↓','flex-end']].map(([icon,v])=>(
                              <button key={v} onMouseDown={e=>{e.preventDefault();setCs('valign',v)}}
                                style={TB(valign===v,{width:26,height:26,borderRadius:5})}>{icon}</button>
                            ))}

                            <div style={SEP}/>

                            {/* Bg color */}
                            <span style={{fontSize:11,color:'var(--text3)',flexShrink:0}}>BG</span>
                            {BG_PRESETS.map(c=>(
                              <button key={c} onMouseDown={e=>{e.preventDefault();setCs('bg',c)}} title={c==='transparent'?tp.transparentColor:c}
                                style={{width:18,height:18,flexShrink:0,borderRadius:4,cursor:'pointer',padding:0,
                                  background:c==='transparent'?'none':c,
                                  border:bg===c?'2px solid var(--accent)':c==='transparent'?'1px dashed rgba(255,255,255,0.3)':'1px solid var(--border-strong)'}}/>
                            ))}
                            <input type="color" value={bg==='transparent'?'#000000':bg} onMouseDown={e=>e.stopPropagation()}
                              onChange={e=>setCs('bg',e.target.value)}
                              style={{width:22,height:22,flexShrink:0,padding:1,
                                border:'1px solid var(--border)',borderRadius:5,cursor:'pointer',background:'transparent'}}/>

                            <div style={SEP}/>

                            {/* Line height */}
                            <span style={{fontSize:11,color:'var(--text3)',flexShrink:0,whiteSpace:'nowrap'}}>↕ interlinea</span>
                            <input type="range" min={0.9} max={3} step={0.05} value={lineHeight}
                              onMouseDown={e=>e.stopPropagation()} onChange={e=>setCs('lineHeight',parseFloat(e.target.value))}
                              style={{width:80,accentColor:'#d4aa5a',flexShrink:0}}/>
                            <span style={{fontSize:11,color:'#bbb',width:30,textAlign:'right',flexShrink:0}}>{lineHeight.toFixed(2)}</span>

                            <div style={SEP}/>

                            {/* Letter spacing */}
                            <span style={{fontSize:11,color:'var(--text3)',flexShrink:0,whiteSpace:'nowrap'}}>↔ spaziatura</span>
                            <input type="range" min={-2} max={10} step={0.5} value={letterSpacing}
                              onMouseDown={e=>e.stopPropagation()} onChange={e=>setCs('letterSpacing',parseFloat(e.target.value))}
                              style={{width:80,accentColor:'#d4aa5a',flexShrink:0}}/>
                            <span style={{fontSize:11,color:'#bbb',width:30,textAlign:'right',flexShrink:0}}>{letterSpacing}px</span>
                          </div>
                        )}
                      </div>,
                      document.body
                    )

                if (isCaptionEdit && !phone) return (
                  <>
                    {toolbar}
                    {/* Slot content — full-height textarea, gold outline shows active state */}
                    <div style={{width:'100%',height:'100%',background:bg,
                      outline:'2px solid rgba(21,93,69,0.55)',outlineOffset:'-2px'}}>
                      <textarea ref={textareaRef} autoFocus value={item.text||''}
                        onChange={e=>updateCaption(slotIdx, e.target.value)}
                        onKeyDown={e=>{ if(e.key==='Escape'){ if(syncToImmich) syncCaptionToImmich(slotIdx); setEditCaptionIdx(null) } }}
                        style={{
                          width:'100%', height:'100%', background:'transparent',
                          border:'none', outline:'none', resize:'none', boxSizing:'border-box',
                          color, fontFamily:font, fontStyle:italic?'italic':'normal',
                          fontWeight:bold?'bold':'normal',
                          textDecoration:underline?'underline':'none',
                          fontSize:size, lineHeight, letterSpacing:letterSpacing?`${letterSpacing}px`:undefined,
                          padding:Math.max(6,r.w*0.04), textAlign:align,
                        }}/>
                    </div>
                  </>
                )

                // View mode
                return (<>{toolbar}
                  <div style={{width:'100%',height:'100%',background:bg,
                    display:'flex',alignItems:valign,
                    justifyContent:align==='left'?'flex-start':align==='right'?'flex-end':'center',
                    padding:Math.max(8,r.w*0.05),
                    cursor:'text'}}
                    onClick={()=>{ if(!phone) setEditCaptionIdx(slotIdx) }}>
                    <span style={{color,fontFamily:font,fontStyle:italic?'italic':'normal',
                      fontWeight:bold?'bold':'normal',
                      textDecoration:underline?'underline':'none',
                      fontSize:size,textAlign:align,lineHeight,
                      letterSpacing:letterSpacing?`${letterSpacing}px`:undefined,
                      overflow:'hidden',display:'-webkit-box',
                      WebkitLineClamp:Math.max(2,Math.floor(r.h/((size||13)*(lineHeight||1.6)))),
                      WebkitBoxOrient:'vertical'}}>
                      {item.text||<span style={{opacity:0.32}}>{tp.captionPlaceholder}</span>}
                    </span>
                    <button className="slot-menu-btn" title={tp.slotActions} aria-label={tp.slotActions} onClick={e=>{
                      e.stopPropagation()
                      openSlotMenu(e, ...slotActions(slotIdx))
                    }}>⋮</button>
                  </div>
                </>)
              })()}
            </div>
          )
        })}

        {/* Slot dividers */}
        {!frameMode&&(!phone||resizing)&&<SlotDividers items={page.items} pw={pw} ph={ph} profile={profile} scale={scale} pageNum={pageIdx+2}
          onUpdateItems={newItems=>onUpdatePage({...page,items:newItems,page_type_id:'custom',page_type:{id:'custom',label:'Custom',slots:newItems.map(i=>i.slot)}})}/>}
        {frameMode&&<FreeformFrames items={page.items} pw={pw} ph={ph} profile={profile} scale={scale} pageNum={pageIdx+2}
          index={Math.min(frameIndex,page.items.length-1)} onSelect={setFrameIndex} onDraft={setFrameDraft} onCommit={commitFrames}/>}
      </div>
      )}
    </div>

    {/* ── Floating slot action menu (portal, outside page canvas) ── */}
    {slotMenu && phone && (()=>{
      const at=slotMenu.slotIdx, item=page.items[at]?.item
      const plain=label=>label.replace(/^[^a-zA-ZÀ-ÖØ-öø-ÿ\d]+/, '').trim()
      const badge=item?.badges?.[0]
      const rows=slotMenu.items.map(({id,label,action,danger})=>({act:action,danger,
        label:id==='move'?t.mobile.move:id==='change'?t.mobile.change:plain(label),
        ...(id==='badge'&&badge?{label:t.mobile.removeBadge,act:()=>removeBadge(at,badge.id)}:{}), first:id==='change'}))
      const main=[...rows.filter(x=>x.first),...rows.filter(x=>!x.first&&!x.danger)]
      if(item&&page.items.length>1) main.splice(1,0,{label:t.mobile.swap,act:()=>setSwapFrom(at)})
      return <ActionSheet title={slotMenu.title} onClose={()=>setSlotMenu(null)} groups={[main,rows.filter(x=>x.danger)]}/>
    })()}
    {slotMenu && !phone && createPortal(
      (()=>{
        const VH=window.innerHeight, VW=window.innerWidth
        const menuH=32+slotMenu.items.length*46, menuW=200
        const fitsBelow=slotMenu.y+menuH<VH-12
        const top=fitsBelow?slotMenu.y:slotMenu.yAbove-menuH
        const left=Math.max(8,Math.min(slotMenu.x-menuW/2, VW-menuW-8))
        const arrowLeft=slotMenu.x-left
        return (
          <div data-slot-menu="1" style={{
            position:'fixed', top, left, width:menuW, zIndex:9900,
            background:'var(--bg2)', border:'1px solid var(--border)',
            borderRadius:10, boxShadow:'var(--shadow-lg)',
            overflow:'hidden',
          }}>
            {/* Arrow */}
            <div style={{position:'absolute',
              ...(fitsBelow
                ? {top:-6, borderBottom:'6px solid var(--border)'}
                : {bottom:-6, borderTop:'6px solid var(--border)'}),
              left:Math.max(10,Math.min(arrowLeft-6,menuW-22)),
              width:0,height:0,
              borderLeft:'6px solid transparent',borderRight:'6px solid transparent'}}/>
            <div style={{padding:'6px 8px',borderBottom:'1px solid var(--border)',
              fontSize:11,color:'var(--text3)',fontFamily:'var(--font-body)',textAlign:'center',
              }}>
              {slotMenu.title}
            </div>
            {slotMenu.items.map(({label,action,color,danger})=>{
              // Strip leading emoji/symbol from label for a plain menu
              const displayLabel = label.replace(/^[^a-zA-ZÀ-ÖØ-öø-ÿ\d]+/, '').trim()
              return (
              <button key={label} onClick={action} style={{
                display:'flex',alignItems:'center',gap:10,width:'100%',padding:'11px 14px',
                background:'none',border:'none',cursor:'pointer',textAlign:'left',
                color: danger?'var(--danger)':'var(--text)',
                fontSize:13,fontFamily:'var(--font-body)',
                borderBottom:'1px solid var(--border)',transition:'background 0.12s'}}
                onMouseEnter={e=>e.currentTarget.style.background=danger?'rgba(224,80,80,0.08)':'var(--bg3)'}
                onMouseLeave={e=>e.currentTarget.style.background='none'}>
                <span style={{fontWeight:500,color:color||(danger?'var(--danger)':'inherit')}}>{displayLabel}</span>
              </button>
            )})}
          </div>
        )
      })(),
      document.body
    )}
    </>
  )
}


import { isPhone, usePhone } from '../utils/phone'
import { usePageGestures } from '../utils/gestures'
import ActionSheet from '../components/ActionSheet'
import { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import axios from 'axios'
import { useT } from '../i18n.jsx'
import { DEFAULT_COVER_CONFIG, DEFAULT_COVER_FRONT, DEFAULT_COVER_INSIDE, DEFAULT_COVER_BACK, DEFAULT_SPINE, migrateCoverConfig, calcSpineWidthMm } from '../components/CoverConfig'
import CoverEditorModal from '../components/CoverEditorModal'
import LogViewer from '../components/LogViewer'
import { DividerCanvas, DividerEditorModal, migrateDividerStyle } from '../components/DividerEditor'
import ExportModal from '../components/ExportModal'
import StudioDesigner from '../components/StudioDesigner'
import { isDesignable, keepBookStyle } from '../utils/studioDesign'
import ProjectModal from '../components/ProjectModal'
import RecalcMenu from '../components/RecalcMenu'
import { getPageDims, marginsForPage, slotRect, isMismatch, photoStyle } from '../utils/pageGeometry'
import MiniPage from '../components/preview/MiniPage'
import PhotoPickerModal from '../components/preview/PhotoPickerModal'
import AlbumPanel from '../components/preview/AlbumPanel'
import EditablePage, { autoNameSlots } from '../components/preview/EditablePage'
import CoverSpreadPage from '../components/preview/CoverSpreadPage'
import { ensureEvenPages } from '../components/preview/blankPage'
import FlowSteps from '../components/FlowSteps'
import Icon from '../components/Icon'
import SpineStrip from '../components/preview/SpineStrip'
import { useDocumentHistory } from '../utils/useDocumentHistory.js'
import { clearCrop, setCrop, updateDocumentLayout } from '../utils/documentHistory.js'


// ── Main ──────────────────────────────────────────────────────────────────────
export default function PreviewPage({ devTools = false }) {
  const t = useT(); const tp = t.preview
  const navigate=useNavigate()
  const { layout, transforms:photoTransforms, originalTransforms, setLayout, editDocument, resetDocument, undo, redo, canUndo, canRedo } = useDocumentHistory()
  const [currentPage,setCurrentPage]=useState(-1)
  const [photoAspects,setPhotoAspects]=useState({})
  const [photoPicker,setPhotoPicker]=useState(null)
  const [mapPickerSlot, setMapPickerSlot] = useState(null)
  const [mapNPages, setMapNPages] = useState('all')
  const [albumAssets,setAlbumAssets]=useState([])
  const [allAlbumAssets,setAllAlbumAssets]=useState([])
  const [mapUrl,setMapUrl]=useState(null)
  const [dividerMapUrls,setDividerMapUrls]=useState({})
  const [exporting,setExporting]=useState(false)
  const [recalculating,setRecalculating]=useState(false)
  const [logViewerOpen,setLogViewerOpen]=useState(false)
  const [toast,setToast]=useState(null)
  const [hasChanges,setHasChanges]=useState(false)
  const [recalcMenuOpen,setRecalcMenuOpen]=useState(false)
  const [projectModal,setProjectModal]=useState(null)  // null | 'save' | 'load'
  const [lastAutoSave,setLastAutoSave]=useState(null)
  const autoSaveTimerRef = useRef(null)
  const tpRef = useRef(tp)
  tpRef.current = tp
  const [profileMismatch,setProfileMismatch]=useState(null)   // {apiProfile, changes:{margini,formato}}
  const [profileApply,setProfileApply]=useState({margini:true,formato:false})
  const liveLayoutRef = useRef(null)
  const liveTransformsRef = useRef(null)
  const livePageRef = useRef(null)
  const recalcBtnRef = useRef(null)
  const sidebarListRef = useRef(null)
  const phone=usePhone(), [moreOpen,setMoreOpen]=useState(false)
  const pinchFrom=useRef(1), turnPage=useRef(null)
  const gestures=usePageGestures({
    onSwipe:turn=>{ if(viewZoom<=1.01) turnPage.current?.(turn) },
    onPinch:(ratio,held)=>{ if(!ratio) pinchFrom.current=held?0:viewZoom; else if(pinchFrom.current) setViewZoom(Math.min(zoomMax,Math.max(1,+(pinchFrom.current*ratio).toFixed(2)))) },
  })
  const [panelOpen,setPanelOpen]=useState(()=>{if(isPhone())return false;try{return JSON.parse(localStorage.getItem('pb_panelOpen'))??true}catch{return true}})
  const [draggedAsset,setDraggedAsset]=useState(null)
  const [spreadWanted,setSpreadView]=useState(()=>{if(isPhone())return false;try{const v=localStorage.getItem('pb_spreadView');return v!==null?JSON.parse(v):true}catch{return true}})
  const spreadView=spreadWanted&&!phone
  const [viewZoom,setViewZoom]=useState(1.0)
  const zoomStep=0.10
  const zoomMin=0.3
  const zoomMax=2.5
  const canvasAreaRef=useRef(null)
  const previewMainRef=useRef(null)
  const wheelHandlerRef=useRef(null)
  const [pageScaleBase,setPageScaleBase]=useState(0.8)   // single-page auto-fit scale
  const [spreadScaleBase,setSpreadScaleBase]=useState(0.6) // two-page spread auto-fit scale
  const [sidebarDrag,setSidebarDrag]=useState(null)
  const [leftSidebarOpen,setLeftSidebarOpen]=useState(()=>!isPhone())
  const [coverEditOpen,setCoverEditOpen]=useState(false)  // false | tab-index 0-4
  const [exportModalOpen,setExportModalOpen]=useState(false)
  const [designerOpen,setDesignerOpen]=useState(false)
  const [exportSettings,setExportSettings]=useState(null)
  const [highlightedAsset,setHighlightedAsset]=useState(null)  // asset_id highlighted in right panel
  const highlightRef=useRef(null)  // ref to highlighted element in AlbumPanel

  useEffect(() => {
    const stored = sessionStorage.getItem('photobook_layout')
    if (!stored) return
    let data = JSON.parse(stored)
    if (data.pages) {
      data = { ...data, pages: data.pages.map(pg => pg.items ? pg : {...pg, items: []}) }
    }
    if (data.pages && data.pages.length % 2 === 1) {
      data = { ...data, pages: ensureEvenPages(data.pages, data.profile) }
    }
    let transforms = {}
    try { transforms = JSON.parse(sessionStorage.getItem('photobook_transforms') || '{}') || {} } catch {}
    resetDocument(data, transforms)
    if (data.locations?.length)
      axios.post('/api/map',{locations:data.locations, map_style: data.profile?.map_style||{}},{responseType:'blob'})
        .then(r=>setMapUrl(URL.createObjectURL(r.data))).catch(()=>{})
    // Per-divider album map URLs
    if (data.pages) {
      const mapStyle = data.profile?.map_style || {}
      data.pages.forEach((pg, idx) => {
        if (!pg._album_divider) return
        const locs = pg._album_info?.locations
        if (!locs?.length) return
        axios.post('/api/map', { locations:locs, map_style:mapStyle }, { responseType:'blob' })
          .then(r => setDividerMapUrls(prev => ({ ...prev, [idx]: URL.createObjectURL(r.data) })))
          .catch(() => {})
      })
    }
    // Profile mismatch check: compare embedded profile with current API profile
    if (data.profile?.id) {
      axios.get(`/api/profiles/${data.profile.id}`).then(r => {
        const api = r.data
        const cur = data.profile
        const marginiChanged = ['margin_mm','margin_top','margin_right','margin_bottom','margin_left']
          .some(f => (api[f]??null) !== (cur[f]??null))
        const formatoChanged = ['page_size','orientation']
          .some(f => (api[f]??null) !== (cur[f]??null))
        if (marginiChanged || formatoChanged) {
          setProfileMismatch({ apiProfile: api, changes: { margini:marginiChanged, formato:formatoChanged } })
          setProfileApply({ margini: marginiChanged, formato: false })
        }
      }).catch(()=>{})
    }

    const sortAssets = arr => [...(arr||[])].sort((a,b)=>(a.localDateTime||'').localeCompare(b.localDateTime||''))
    if (data._multi_album && data._album_ids?.length) {
      Promise.all(data._album_ids.map(id=>axios.get(`/api/albums/${id}`)))
        .then(results=>{
          const perAlbum = results.map(r=>sortAssets(r.data.assets))
          setAllAlbumAssets(perAlbum)
          setAlbumAssets(perAlbum.flat())
        }).catch(()=>{})
    } else if (data.album?.id) {
      axios.get(`/api/albums/${data.album.id}`)
        .then(r=>{ const s=sortAssets(r.data.assets); setAlbumAssets(s); setAllAlbumAssets([s]) }).catch(()=>{})
    }
  },[])

  // Sync sidebar page list to current page
  useEffect(() => {
    if (!sidebarListRef.current) return
    const active = sidebarListRef.current.querySelector('.page-thumb-item.active')
    if (active) active.scrollIntoView({ behavior:'smooth', block:'nearest' })
  }, [currentPage])

  // Persist committed snapshots, including undo/redo. Keep reducer updates pure.
  useEffect(()=>{
    if (!layout) return
    try {
      sessionStorage.setItem('photobook_layout', JSON.stringify(layout))
      sessionStorage.setItem('photobook_transforms', JSON.stringify(photoTransforms))
    } catch (e) { console.warn('Could not persist editor draft in session storage', e) }
  },[layout,photoTransforms])

  useEffect(()=>{
    if (layout) setCurrentPage(p=>Math.max(-1,Math.min(p,layout.pages.length)))
  },[layout?.pages?.length])

  // Keep live refs in sync (avoid stale closures in auto-save interval)
  useEffect(()=>{ liveLayoutRef.current = layout },[layout])
  useEffect(()=>{ liveTransformsRef.current = photoTransforms },[photoTransforms])
  useEffect(()=>{ livePageRef.current = currentPage },[currentPage])
  useEffect(()=>{ setExportSettings(null) },[layout?.profile])

  // Auto-save every 5 minutes to the currently open project (or a new draft)
  useEffect(()=>{
    if (!layout) return
    autoSaveTimerRef.current = setInterval(async () => {
      const lo = liveLayoutRef.current
      if (!lo) return
      const pid  = sessionStorage.getItem('photobook_project_id')
      const pname = sessionStorage.getItem('photobook_project_name') || tpRef.current.draftName(lo.album?.albumName)
      const payload = {
        name: pname,
        album: lo.album,
        profile: lo.profile,
        pages: lo.pages,
        locations: lo.locations || [],
        photo_transforms: liveTransformsRef.current || {},
        current_page: livePageRef.current ?? 0,
      }
      try {
        if (pid) {
          await axios.put(`/api/projects/${pid}`, payload)
        } else {
          const res = await axios.post('/api/projects', payload)
          sessionStorage.setItem('photobook_project_id', res.data.id)
          sessionStorage.setItem('photobook_project_name', pname)
        }
        setLastAutoSave(new Date())
      } catch {}
    }, 5 * 60 * 1000)
    return () => clearInterval(autoSaveTimerRef.current)
  }, [!!layout])  // restart only when layout goes null↔loaded

  // Stable page dims as dep keys (safe when layout=null → defaults)
  const _pageSize=layout?.profile?.page_size??'20x30'
  const _orientation=layout?.profile?.orientation??'portrait'

  // Shared scale computation — called from useLayoutEffect, ResizeObserver and 100% button
  const computeScaleBases=useCallback(()=>{
    const el=canvasAreaRef.current
    if(!el) return
    const rect=el.getBoundingClientRect()
    if(!rect.width||!rect.height) return
    const [pw,ph]=getPageDims(layout?.profile)
    const availW=Math.max(80,rect.width-16)
    const availH=Math.max(80,rect.height-(isPhone()?84:100))
    setPageScaleBase(Math.max(0.05,Math.min(availW/pw,availH/ph)))
    setSpreadScaleBase(Math.max(0.05,Math.min((availW-12)/(2*pw),availH/ph)))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[_pageSize,_orientation])

  // Synchronous measurement before first paint — prevents 100% flicker on load
  useLayoutEffect(()=>{
    computeScaleBases()
  },[!!layout,computeScaleBases])

  // ResizeObserver for window resize / sidebar collapse / panel toggle
  useEffect(()=>{
    const el=canvasAreaRef.current
    if(!el) return
    const ro=new ResizeObserver(computeScaleBases)
    ro.observe(el)
    return()=>ro.disconnect()
  },[!!layout,computeScaleBases])

  // Native wheel listener (passive:false required for preventDefault)
  // Update ref each render so handler always sees latest state
  wheelHandlerRef.current = {spreadView, layout, setCurrentPage, setViewZoom, zoomMin, zoomMax}
  useEffect(()=>{
    const el=previewMainRef.current
    if(!el) return
    const handler=e=>{
      const {spreadView,layout,setCurrentPage,setViewZoom,zoomMin,zoomMax}=wheelHandlerRef.current
      let node=e.target
      while(node&&node!==el){
        if(node.dataset?.noPageNav) return
        const s=window.getComputedStyle(node)
        if(s.position==='fixed'||s.position==='sticky') return
        const oy=s.overflowY
        if((oy==='auto'||oy==='scroll'||oy==='overlay')&&
           node.scrollHeight>node.clientHeight+2&&
           ((e.deltaY>0&&node.scrollTop<node.scrollHeight-node.clientHeight-2)||
            (e.deltaY<0&&node.scrollTop>0))) return
        node=node.parentElement
      }
      e.preventDefault()
      if(e.ctrlKey){
        const delta=e.deltaY>0?-0.05:0.05
        setViewZoom(z=>Math.max(zoomMin,Math.min(zoomMax,+(z+delta).toFixed(2))))
        return
      }
      if(e.deltaY>0){
        setCurrentPage(p=>{
          if(spreadView&&p>=0&&p<(layout?.pages?.length??0)){const l=p%2===0?p-1:p;return Math.min(layout.pages.length,l+2)}
          return Math.min((layout?.pages?.length??0),p+1)
        })
      } else {
        setCurrentPage(p=>{
          if(spreadView&&p>=0){const l=p%2===0?p-1:p;return l===1?0:Math.max(-1,l-2)}
          return Math.max(-1,p-1)
        })
      }
    }
    el.addEventListener('wheel',handler,{passive:false})
    return ()=>el.removeEventListener('wheel',handler)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[!!layout])

  // Detect aspect ratios
  useEffect(()=>{
    if(!layout) return
    const seen=new Set()
    layout.pages.forEach(pg=>(pg.items||[]).forEach(id=>{
      const item=id.item
      if(item?.type==='photo'&&!photoAspects[item.asset_id]&&!seen.has(item.asset_id)){
        seen.add(item.asset_id)
        const img=new Image()
        img.onload=()=>setPhotoAspects(prev=>({...prev,[item.asset_id]:img.naturalWidth/img.naturalHeight}))
        img.src=`/api/thumb/${item.asset_id}?size=preview&t=${item._updated_at||''}`
      }
    }))
  },[layout])

  // Keyboard navigation
  useEffect(()=>{
    const onKey=e=>{
      if(e.target?.closest?.('textarea,input,select,[contenteditable], [role=dialog]')) return
      if(e.ctrlKey || e.metaKey || e.altKey) return
      if(!layout) return
      if(e.key==='ArrowRight'||e.key==='ArrowDown') setCurrentPage(p=>{
        if(spreadView&&p>=0&&p<layout.pages.length){const l=p%2===0?p-1:p;return Math.min(layout.pages.length,l+2)}
        return Math.min(layout.pages.length,p+1)
      })
      if(e.key==='ArrowLeft'||e.key==='ArrowUp') setCurrentPage(p=>{
        if(spreadView&&p>=0){const l=p%2===0?p-1:p;return Math.max(-1,l-2)}
        return Math.max(-1,p-1)
      })
    }
    window.addEventListener('keydown',onKey)
    return()=>window.removeEventListener('keydown',onKey)
  },[layout,spreadView])

  const historyBusy = designerOpen || exporting || recalculating || !!projectModal || coverEditOpen !== false || !!photoPicker || !!mapPickerSlot || !!exportModalOpen || !!logViewerOpen
  const runUndo = useCallback(()=>{
    if (!historyBusy && canUndo) { undo(); setHasChanges(true) }
  },[historyBusy,canUndo,undo])
  const runRedo = useCallback(()=>{
    if (!historyBusy && canRedo) { redo(); setHasChanges(true) }
  },[historyBusy,canRedo,redo])
  useEffect(()=>{
    const onHistoryKey = e => {
      if (e.defaultPrevented || e.altKey || !(e.metaKey || e.ctrlKey) || historyBusy) return
      if (e.target?.closest?.('textarea,input,select,[contenteditable],[role=dialog]')) return
      const key = e.key.toLowerCase()
      if (key === 'z') { e.preventDefault(); if(e.shiftKey) runRedo(); else runUndo() }
      else if (key === 'y' && !e.shiftKey) { e.preventDefault(); runRedo() }
    }
    window.addEventListener('keydown',onHistoryKey)
    return ()=>window.removeEventListener('keydown',onHistoryKey)
  },[historyBusy,runUndo,runRedo])

  // Compute usage map AND which pages each asset appears on
  const usageMap   = {}
  const usagePages = {}  // assetId → [pageIdx, ...]
  if(layout) {
    layout.pages.forEach((pg, pi) => (pg.items||[]).forEach(id => {
      if(id.item?.type==='photo') {
        const aid = id.item.asset_id
        usageMap[aid]   = (usageMap[aid]   || 0) + 1
        usagePages[aid] = [...(usagePages[aid] || []), pi]
      }
    }))
  }

  const assetById = useMemo(() => Object.fromEntries(albumAssets.map(a=>[a.id,a])), [albumAssets])

  const applyProfileChanges=()=>{
    if(!profileMismatch) return
    const api=profileMismatch.apiProfile
    const np={...layout.profile}
    if(profileApply.margini)
      ['margin_mm','margin_top','margin_right','margin_bottom','margin_left']
        .forEach(f=>{ np[f]=api[f] })
    if(profileApply.formato)
      ['page_size','page_size_mm','orientation']
        .forEach(f=>{ np[f]=api[f] })
    setLayout(prev=> ({...prev,profile:np}))
    setHasChanges(true)
    setProfileMismatch(null)
  }

  const updatePage=useCallback((idx,newPage)=>{
    setLayout(prev=>{const pages=[...prev.pages];pages[idx]=newPage;return {...prev,pages}})
    setHasChanges(true)
  },[setLayout])

  // Remove from this draft, not from Immich. Make the slot and exclusion
  // changes one history action, so a single undo restores both.
  const removePermanently=useCallback((pageIdx,slotIdx,assetId)=>{
    setLayout(prev=>{
      const perm=[...new Set([...(prev.permanently_removed||[]),assetId])]
      const pages=prev.pages.map((page,pi)=>pi!==pageIdx?page:{
        ...page, items:page.items.map((slot,si)=>si!==slotIdx?slot:{...slot,item:null})
      })
      return {...prev,pages,permanently_removed:perm}
    })
    setHasChanges(true)
  },[setLayout])

  // ── Page management ──────────────────────────────────────────────────────────
  const addPage = (afterIdx) => {
    // Add a blank page with the first available page type (or single slot)
    const profile = layout?.profile || {}
    const pts = profile.page_types || []
    const defaultPT = pts[0] || {id:'blank',label:'',slots:[{x:0,y:0,w:100,h:100}]}
    const newPage = {
      page_type_id: defaultPT.id,
      page_type: defaultPT,
      items: defaultPT.slots.map(slot=>({slot,item:null})),
      ...(layout.pages[afterIdx]?._studio_theme?{_studio_theme:layout.pages[afterIdx]._studio_theme}:{}),
    }
    setLayout(prev=>{
      const pages=[...prev.pages]
      pages.splice(afterIdx+1,0,newPage)
      return {...prev,pages:ensureEvenPages(pages,prev.profile)}
    })
    setCurrentPage(afterIdx+1)
    setHasChanges(true)
  }

  const removePage = (idx) => {
    if (!confirm(tp.confirmRemovePage)) return
    setLayout(prev=>{
      const pages=ensureEvenPages(prev.pages.filter((_,i)=>i!==idx),prev.profile)
      return {...prev,pages}
    })
    setCurrentPage(p=>Math.max(-1,Math.min(p,layout.pages.length-2)))
    setHasChanges(true)
  }

  const movePage = (fromIdx, toIdx) => {
    if (fromIdx===toIdx) return
    setLayout(prev=>{
      const pages=[...prev.pages]
      const [moved]=pages.splice(fromIdx,1)
      pages.splice(toIdx,0,moved)
      return {...prev,pages}
    })
    setCurrentPage(toIdx)
    setHasChanges(true)
  }

  const onTransformChange=useCallback((panKey,t)=>{
    editDocument(document=>setCrop(document,panKey,t), 'crop:'+panKey)
    setHasChanges(true)
  },[editDocument])

  const openPicker=useCallback((pageIdx,slotIdx)=>{
    const albumIdx=layout?.pages[pageIdx]?._album_idx ?? 0
    setPhotoPicker({pageIdx,slotIdx,albumIdx})
  },[layout])

  const doAddMap = useCallback(async(pageIdx, slotIdx, nPages) => {
    const allLocations = layout?.locations || []
    if (!allLocations.length) { showToast(tp.mapNoData,'warning'); setMapPickerSlot(null); return }
    const locations = (nPages === 'all' || isNaN(parseInt(nPages)))
      ? allLocations
      : allLocations.slice(0, Math.max(1, Math.min(parseInt(nPages) * 5, allLocations.length)))
    try {
      const r = await axios.post('/api/map', { locations, map_style: layout?.profile?.map_style || {} }, { responseType:'blob' })
      const mapUrl = URL.createObjectURL(r.data)
      const mapItem = { type:'map', _map_url: mapUrl, _n_pages: nPages }
      setLayout(prev=>{
        const pages = prev.pages.map((pg,pi)=>pi!==pageIdx?pg:{
          ...pg, items: pg.items.map((id,si)=>si!==slotIdx?id:{...id, item:mapItem})
        })
        return {...prev, pages}
      })
      setHasChanges(true)
    } catch(e) { showToast(tp.mapError(e.message),'error') }
    setMapPickerSlot(null)
  },[layout])

  const addMapToSlot=useCallback((pageIdx,slotIdx)=>{
    setMapPickerSlot({pageIdx,slotIdx})
    setMapNPages('all')
  },[])

  // Drop from album panel onto slot
  const handleDropFromPanel=useCallback((pageIdx,slotIdx,assetId)=>{
    const asset=albumAssets.find(a=>a.id===assetId)
    if(!asset) return
    const exif=asset.exifInfo||{}
    const desc=(exif.description||asset.description||'').trim()
    const photoItem={type:'photo',asset_id:asset.id,description:desc,
      originalFileName:asset.originalFileName||'',localDateTime:asset.localDateTime||'',
      exif,has_caption:!!desc,_updated_at:asset.updatedAt||''}
    editDocument(document=>{
      const next=updateDocumentLayout(document,prev=>{
        const pages=prev.pages.map((pg,pi)=>pi!==pageIdx?pg:{
          ...pg,items:pg.items.map((id,si)=>si!==slotIdx?id:{...id,item:photoItem})
        })
        return {...prev,pages}
      })
      return clearCrop(next, `${pageIdx}_${slotIdx}`)
    })
    setHasChanges(true)
  },[albumAssets,editDocument])

  const onPhotoSelected=useCallback((asset)=>{
    if(!photoPicker||!layout) return
    const {pageIdx,slotIdx}=photoPicker
    handleDropFromPanel(pageIdx,slotIdx,asset.id)
    setPhotoPicker(null)
  },[photoPicker,layout,handleDropFromPanel])

  const addCaption=useCallback((pageIdx,slotIdx)=>{
    setLayout(prev=>{
      const page=prev.pages[pageIdx]; const items=page.items
      const item=items[slotIdx].item
      const captionItem={type:'caption',text:item?.description||'',for_asset_id:item?.asset_id||'',originalFileName:item?.originalFileName||''}
      let newItems
      if(!item){
        // Empty slot: convert it directly to caption
        newItems=items.map((id,i)=>i===slotIdx?{...id,item:captionItem}:id)
      } else {
        const emptyIdx=items.findIndex((id,i)=>i!==slotIdx&&!id.item)
        if(emptyIdx>=0){
          newItems=items.map((id,i)=>i===emptyIdx?{...id,item:captionItem}:id)
        } else {
          const slot=items[slotIdx].slot
          const photoSlot={...slot,h:parseFloat((slot.h*0.68).toFixed(2))}
          const capSlot={x:slot.x,y:parseFloat((slot.y+slot.h*0.68).toFixed(2)),w:slot.w,h:parseFloat((slot.h*0.32).toFixed(2))}
          newItems=items.map((id,i)=>i===slotIdx?{slot:photoSlot,item:id.item}:id)
          newItems.push({slot:capSlot,item:captionItem})
        }
      }
      const newPages=prev.pages.map((pg,pi)=>pi!==pageIdx?pg:{
        ...pg,items:newItems,page_type_id:'custom',
        page_type:{id:'custom',label:'Custom',slots:newItems.map(i=>i.slot)}
      })
      return {...prev,pages:newPages}
    })
    setHasChanges(true)
  },[setLayout])

  // ── Helper: collect photo items from a page range (deduplicated) ──────────
  const collectPhotos = (pages, from, to) => {
    const items=[], seen=new Set()
    pages.slice(from, to).forEach(pg=>(pg.items||[]).forEach(id=>{
      const it=id.item
      if(it?.type==='photo'&&!seen.has(it.asset_id)){seen.add(it.asset_id);items.push(it)}
    }))
    return items
  }

  // ── Helper: greedy orientation swap within one page ─────────────────────
  const optimizePageOrientation = (page, aspects) => {
    const items = page.items.map(id=>({...id}))
    const pIdx = items.map((id,i)=>id.item?.type==='photo'?i:-1).filter(i=>i>=0)
    if(pIdx.length<=1) return page
    const score = arr => pIdx.reduce((s,i)=>{
      const ar=aspects[arr[i].item?.asset_id]; return s+(isMismatch(ar,arr[i].slot)?1:0)},0)
    let cur=items, improved=true
    while(improved){
      improved=false
      for(let a=0;a<pIdx.length;a++) for(let b=a+1;b<pIdx.length;b++){
        const ai=pIdx[a],bi=pIdx[b]
        const sw=cur.map((id,i)=>i===ai?{...id,item:cur[bi].item}:i===bi?{...id,item:cur[ai].item}:id)
        if(score(sw)<score(cur)){cur=sw;improved=true}
      }
    }
    return {...page,items:cur}
  }

  // ── 1. Consolida fino alla pagina corrente, ricalcola il resto ──────────────
  //    - Blocca pagine 0..currentPage (inclusa)
  //    - Copertine e divisori DOPO currentPage restano intatti (posizione preservata)
  //    - Pagine fotografiche successive vengono ricostruite con le opzioni originali
  //    - Reinserisce foto tolte dall'utente (non quelle rimosse definitivamente o
  //      escluse dall'algoritmo per qualità/duplicati)
  const recalcFromNext=async()=>{
    const lockUntil=Math.max(0,currentPage)
    setRecalculating(true)
    try{
      const lockedPages=layout.pages.slice(0,lockUntil+1)
      const restPages  =layout.pages.slice(lockUntil+1)

      const isProtected=pg=>!!(pg._album_cover||pg._album_divider||pg._album_separator)

      // Foto già nelle pagine bloccate → da escludere
      const lockedIds=new Set()
      lockedPages.forEach(pg=>(pg.items||[]).forEach(id=>{
        if(id.item?.type==='photo') lockedIds.add(id.item.asset_id)
      }))

      // Foto rimosse definitivamente dall'utente → non reinserire
      const permRemovedIds=new Set(layout.permanently_removed||[])

      // Foto escluse dall'algoritmo (qualità, duplicati) → non reinserire
      const excludedIds=new Set((layout.excluded_photos||[]).map(e=>e.asset_id))

      // Foto dalle pagine fotografiche del resto (non protette)
      const photoRestPages=restPages.filter(pg=>!isProtected(pg))
      const restPhotos=collectPhotos(photoRestPages,0)
      const seenInRest=new Set(restPhotos.map(p=>p.asset_id))

      // Foto dell'album non nelle pagine bloccate, non rimosse definitivamente,
      // non escluse dall'algoritmo, non già presenti nel resto
      const unusedPhotos=albumAssets
        .filter(a=>(a.type||'IMAGE').toUpperCase()!=='VIDEO')
        .filter(a=>!lockedIds.has(a.id)&&!permRemovedIds.has(a.id)&&!excludedIds.has(a.id)&&!seenInRest.has(a.id))
        .map(asset=>{
          const exif=asset.exifInfo||{}
          const desc=(exif.description||asset.description||'').trim()
          return{type:'photo',asset_id:asset.id,description:desc,
            originalFileName:asset.originalFileName||'',
            localDateTime:asset.localDateTime||'',exif,has_caption:!!desc,_updated_at:asset.updatedAt||''}
        })

      // Pool finale: foto dal resto + foto non usate; dedup
      const seenFinal=new Set()
      const photoItems=[...restPhotos,...unusedPhotos].filter(p=>{
        if(seenFinal.has(p.asset_id)) return false
        seenFinal.add(p.asset_id); return true
      })

      if(!photoItems.length){showToast(tp.recalcToasts.noPhotos,'info');return}

      const r=await axios.post('/api/layout/recalculate',{
        photo_items:photoItems,
        profile_id:layout.profile.id,
        gen_config:layout.gen_config||{},
      })

      // Interleave: mantieni le pagine protette nelle loro posizioni originali
      const newRecalcPages=keepBookStyle((r.data.pages||[]).map(pg=>({...pg,items:pg.items||[]})),layout.pages)
      let rIdx=0
      const newRestPages=[]
      for(const pg of restPages){
        if(isProtected(pg)){
          newRestPages.push(pg)
        } else {
          if(rIdx<newRecalcPages.length) newRestPages.push(newRecalcPages[rIdx++])
          // se il ricalcolo restituisce meno pagine, la pagina viene eliminata
        }
      }
      // Eventuali pagine ricalcolate in eccesso → append
      while(rIdx<newRecalcPages.length) newRestPages.push(newRecalcPages[rIdx++])

      setLayout(prev=> ({...prev,pages:[...lockedPages,...newRestPages],page_logs:null}))
      setHasChanges(false)
      showToast(tp.recalcToasts.fromNext(lockUntil+1),'success')
    }catch{showToast(tp.recalcToasts.recalcError,'error')}
    finally{setRecalculating(false)}
  }

  // ── 2. Ricalcola solo questa pagina ─────────────────────────────────────────
  const recalcThisPage=async()=>{
    if(currentPage<0) return
    setRecalculating(true)
    try{
      const photoItems=collectPhotos([layout.pages[currentPage]],0)
      if(!photoItems.length){showToast(tp.recalcToasts.noPhotos,'error');return}
      const r=await axios.post('/api/layout/recalculate',{photo_items:photoItems,profile_id:layout.profile.id})
      setLayout(prev=>{
        const pages=[...prev.pages]
        pages.splice(currentPage,1,...keepBookStyle(r.data.pages,prev.pages))
        return {...prev,pages}
      })
      showToast(tp.recalcToasts.thisPage,'success')
    }catch{showToast(tp.recalcToasts.recalcError,'error')}
    finally{setRecalculating(false)}
  }

  // ── 3. Comprimi pagine con slot vuoti ───────────────────────────────────────
  const recalcCompress=async()=>{
    const fromIdx=Math.max(0,currentPage)
    setRecalculating(true)
    try{
      const photoItems=collectPhotos(layout.pages,fromIdx)
      if(!photoItems.length){showToast(tp.recalcToasts.noPhotos,'error');return}
      const r=await axios.post('/api/layout/recalculate',{photo_items:photoItems,profile_id:layout.profile.id})
      setLayout(prev=>{
        const locked=prev.pages.slice(0,fromIdx)
        return {...prev,pages:[...locked,...keepBookStyle(r.data.pages,prev.pages)],page_logs:null}
      })
      showToast(tp.recalcToasts.compress,'success')
    }catch{showToast(tp.recalcToasts.recalcError,'error')}
    finally{setRecalculating(false)}
  }

  // ── 4. Ricomincia tutto da zero ──────────────────────────────────────────────
  const recalcAll=async()=>{
    if(!window.confirm(tp.recalcConfirmAll)) return
    setRecalculating(true)
    try{
      const photoItems=collectPhotos(layout.pages,0)
      const r=await axios.post('/api/layout/recalculate',{photo_items:photoItems,profile_id:layout.profile.id})
      setLayout(prev=> ({...prev,pages:keepBookStyle(r.data.pages,prev.pages),page_logs:null}))
      setHasChanges(false);setCurrentPage(0)
      showToast(tp.recalcToasts.all,'success')
    }catch{showToast(tp.recalcToasts.recalcError,'error')}
    finally{setRecalculating(false)}
  }

  // ── Salva layout custom nel profilo ─────────────────────────────────────────
  const saveCustomLayout = async (slots) => {
    if (!layout?.profile) return
    const ori = layout.profile.orientation || 'portrait'
    const newPT = {
      id: Math.random().toString(36).slice(2) + Date.now().toString(36),
      label: autoNameSlots(slots, ori),
      pref: 'any',
      slots: slots.map(s => ({...s})),
    }
    try {
      // Add only the layout. This book's own cover and style must not leak into the shared print format.
      const { data: saved } = await axios.get(`/api/profiles/${layout.profile.id}`)
      await axios.put(`/api/profiles/${layout.profile.id}`, { ...saved, page_types: [...(saved.page_types || []), newPT] })
      setLayout(prev => ({ ...prev, profile: { ...prev.profile, page_types: [...(prev.profile.page_types || []), newPT] } }))
      showToast(tp.layoutSaved(newPT.label), 'success')
    } catch {
      showToast(tp.layoutSaveError, 'error')
    }
  }

  // ── Dispatcher ───────────────────────────────────────────────────────────────
  const handleRecalcAction = (id) => {
    setRecalcMenuOpen(false)
    const map={
      from_next: recalcFromNext,
      this_page: recalcThisPage,
      compress:  recalcCompress,
      full:      recalcAll,
    }
    map[id]?.()
  }

  const exportBook=async(format='pdf', quality='hires', settingsOverride=null)=>{
    if(!layout) return; setExporting(true)
    try{
      const baseCover = layout.profile?.cover || {}
      const coverOverride = settingsOverride ? {
        ...baseCover,
        cover_paper_gsm:       settingsOverride.cover_paper_gsm,
        spine_width_mm:        settingsOverride.spine_width_mm,
        export_as_spread:      settingsOverride.export_as_spread,
        export_cover_separate: settingsOverride.export_cover_separate,
        export_print_package: settingsOverride.export_print_package,
      } : (baseCover || null)
      const profileOverride = settingsOverride ? {
        body_paper_gsm: settingsOverride.body_paper_gsm,
        export_dpi:     settingsOverride.export_dpi,
        color_profile:  settingsOverride.color_profile,
        crop_marks:     settingsOverride.crop_marks,
      } : null
      const isCoverSeparate = coverOverride?.export_cover_separate || coverOverride?.export_print_package
      const r=await axios.post('/api/export',{
        album_id:layout.album.id,
        profile_id:layout.profile.id,
        pages:layout.pages,
        locations:layout.locations||[],
        date_range:layout.album.dateRange||'',
        count_label:t.divider.defaultPhotoCount(layout.album.assetCount||0), album_name: layout.album?.albumName || '',
        photo_transforms:photoTransforms,
        cover_override:coverOverride,
        profile_override:profileOverride,
        format,
        quality,
      },{responseType:'blob'})
      const url=URL.createObjectURL(r.data)
      const a=document.createElement('a');a.href=url
      const ext = format==='svg' ? '_svg.zip' : isCoverSeparate ? '_export.zip' : '.pdf'
      a.download=`${layout.album.albumName||'photobook'}${ext}`
      a.click(); URL.revokeObjectURL(url)
      const printWarnings=Number(r.headers['x-print-warnings']||0)
      showToast((format==='svg'?tp.svgDownloaded:tp.pdfDownloaded)+(printWarnings?' · '+printWarnings+' '+t.printPreflight.warnings:''),
        printWarnings?'warning':'success')
    }catch(e){
      let detail=''
      try{detail=JSON.parse(await e.response.data.text()).detail}catch{}
      if(e?.response?.status !== 499) showToast(tp.exportError+(typeof detail==='string'?' · '+detail:''),'error')
    }
    finally{setExporting(false)}
  }

  const showToast=(msg,type)=>{setToast({msg,type});setTimeout(()=>setToast(null),4000)}

  // Load a project from the modal
  const handleProjectLoad = (projectData) => {
    resetDocument({
      album:     projectData.album,
      profile:   projectData.profile,
      pages:     projectData.pages,
      locations: projectData.locations || [],
    }, projectData.photo_transforms || {})
    setCurrentPage(projectData.current_page ?? 0)
    setHasChanges(false)
    // reload album assets for the picker
    if (projectData.album?.id)
      axios.get(`/api/albums/${projectData.album.id}`)
        .then(r=>setAlbumAssets([...(r.data.assets||[])].sort((a,b)=>(a.localDateTime||'').localeCompare(b.localDateTime||'')))).catch(()=>{})
  }

  if(!layout) return(
    <div className="empty-state" style={{padding:'80px 40px'}}>
      <Icon name="pages" size={32}/>
      <h1>{tp.noLayout}</h1>
      <p>{tp.noLayoutHint}</p>
      <button className="btn btn-primary mt-4" onClick={()=>navigate('/albums')}>{tp.goToAlbums}</button>
    </div>
  )

  const {album,profile,pages}=layout
  const allPageTypes=profile?.page_types||[]

  const [_pw,_ph]=getPageDims(profile)
  // Cover/quarta are always single-page even when spreadView=true
  const _isSpreadPage=spreadView&&currentPage>=0&&currentPage<pages.length
  const pageScale=Math.max(0.05,(_isSpreadPage?spreadScaleBase:pageScaleBase)*viewZoom)

  const onBody = currentPage>=0 && currentPage<pages.length
  const goPrev = () => {
    if (spreadView && onBody) {
      // Step back one pair. Page 0 stands alone opposite the inside cover.
      const left = currentPage%2===0 ? currentPage-1 : currentPage
      setCurrentPage(left===1 ? 0 : Math.max(-1,left-2))
    } else setCurrentPage(p=>Math.max(-1,p-1))
  }
  const goNext = () => {
    if (spreadView && onBody) {
      const left = currentPage%2===0 ? currentPage-1 : currentPage
      setCurrentPage(Math.min(pages.length,left+2))
    } else setCurrentPage(p=>Math.min(pages.length,p+1))
  }
  turnPage.current = turn => turn>0?goNext():goPrev()
  const openPage = idx => { setCurrentPage(idx); if (isPhone()) setLeftSidebarOpen(false) }
  const togglePages = () => setLeftSidebarOpen(o=>{ if(!o&&isPhone()) setPanelOpen(false); return !o })
  const togglePhotos = () => {
    if (isPhone()) { setLeftSidebarOpen(false); setPanelOpen(o=>!o); return }
    setPanelOpen(o=>{ localStorage.setItem('pb_panelOpen',!o); return !o })
  }
  const setSpread = on => { setSpreadView(on); localStorage.setItem('pb_spreadView',String(on)) }
  const showInPanel = aid => { setHighlightedAsset(aid); if (!panelOpen && !isPhone()) setPanelOpen(true) }
  const locked = onBody && !!pages[currentPage]._studio_design_locked
  const thumbScale = phone ? 96/_pw : 0.052
  const coverSwatch = side => {
    const thumbH = Math.round(_ph*thumbScale), thumbW = Math.round(_pw*thumbScale)
    const cover = migrateCoverConfig(profile?.cover,profile?.cover_style)
    return <span className="thumb"><DividerCanvas readOnly style={cover[side]} canvasW={thumbW} canvasH={thumbH}
      albumInfo={{albumName:layout.album.albumName,assetCount:layout.album.assetCount,dateRange:layout.album.dateRange}}/></span>
  }
  const bookmark = (idx,label,side) => (
    <div className={`page-thumb-item${currentPage===idx?' active':''}`} role="button" tabIndex={0}
      aria-current={currentPage===idx||undefined} onClick={()=>openPage(idx)}
      onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();openPage(idx)}}}>
      <span className="page-num"/>{coverSwatch(side)}<p>{label}</p>
    </div>
  )

  return(
    <div className="editor immersive">
      <header className="editor-bar">
        {phone&&<Link className="icon-btn" to="/" aria-label={t.mobile.home}><Icon name="left" size={22}/></Link>}
        <div className="editor-title">
          <h1>{album.albumName}</h1>
          <p>{tp.pages(pages.length)} · {tp.photoCount(Object.keys(usageMap).length)}{lastAutoSave&&
            ` · ${tp.autoSavedAt(lastAutoSave.toLocaleTimeString(t.albums.localeDateLocale,{hour:'2-digit',minute:'2-digit'}))}`}</p>
        </div>
        <FlowSteps current={exportModalOpen?'review':'edit'}
          onStep={{photos:()=>navigate('/albums'),review:()=>setExportModalOpen(true)}}/>
        <div className="editor-group" role="group" aria-label={tp.historyLabel}>
          <button className="icon-btn" title={tp.undoHint} aria-label={tp.undoHint} disabled={!canUndo||historyBusy} onClick={runUndo}><Icon name="undo"/></button>
          <button className="icon-btn" title={tp.redoHint} aria-label={tp.redoHint} disabled={!canRedo||historyBusy} onClick={runRedo}><Icon name="redo"/></button>
        </div>
        {!phone&&<>
        <button className="btn btn-ghost" disabled={historyBusy} title={t.studioDesigner.title} aria-label={t.studioDesigner.title} onClick={()=>setDesignerOpen(true)}>
          <Icon name="design"/><span className="label">{t.studioDesigner.title}</span></button>
        <button ref={recalcBtnRef} className="btn btn-ghost" aria-haspopup="menu" aria-expanded={recalcMenuOpen} title={tp.recalcBtn} aria-label={tp.recalcBtn}
          disabled={recalculating} onClick={()=>setRecalcMenuOpen(o=>!o)}>
          {recalculating?<span className="spinner"/>:<Icon name="refresh"/>}<span className="label">{recalculating?tp.recalcBusy:tp.recalcBtn}</span></button>
        </>}
        {recalcMenuOpen && !recalculating && (
          <RecalcMenu anchorRef={recalcBtnRef} currentPage={currentPage} totalPages={pages.length} busy={recalculating}
            onAction={handleRecalcAction} onClose={()=>setRecalcMenuOpen(false)}/>
        )}
        {!phone&&<>
        <button className="btn btn-ghost wide-only" title={tp.openProjectTitle2} aria-label={tp.openProjectTitle2} onClick={()=>setProjectModal('load')}>
          <Icon name="folder"/><span className="label">{tp.openBtn}</span></button>
        <button className="btn" title={tp.saveProjectTitle} aria-label={tp.saveProjectTitle} onClick={()=>setProjectModal('save')}>
          <Icon name="save"/><span className="label">{tp.saveBtn}</span></button>
        </>}
        <button className="btn btn-primary keep-label" disabled={exporting} aria-label={tp.reviewBtn} onClick={()=>setExportModalOpen(true)}>
          {exporting?<><span className="spinner"/>{tp.exporting}</>:<><span className="long">{tp.reviewBtn}</span><span className="short">{tp.exportBtn}</span></>}</button>
      </header>

      {profileMismatch && (
        <div className="notice" style={{flexWrap:'wrap',paddingBlock:8}}>
          <strong>{tp.mismatchTitle}</strong><span style={{flex:'1 1 220px'}}>{tp.mismatchText}</span>
          {[['margini',tp.mismatchMargins],['formato',tp.mismatchFormat]].filter(([k])=>profileMismatch.changes[k]).map(([k,label])=>(
            <label key={k} className="checkbox-label"><input type="checkbox" checked={profileApply[k]}
              onChange={e=>setProfileApply(p=>({...p,[k]:e.target.checked}))}/>{label}</label>
          ))}
          <button className="btn btn-sm btn-primary" disabled={!profileApply.margini&&!profileApply.formato} onClick={applyProfileChanges}>{tp.apply}</button>
          <button className="btn btn-sm" onClick={()=>setProfileMismatch(null)}>{tp.ignore}</button>
        </div>
      )}

      <div className="editor-body">
      {phone&&(leftSidebarOpen||panelOpen)&&<button className="side-scrim" aria-label={t.mobile.done} onClick={()=>{setLeftSidebarOpen(false);setPanelOpen(false)}}/>}
      {leftSidebarOpen && (
        <nav className="editor-side" aria-label={tp.pagesPanel}>
          {phone&&<div className="side-head"><h2>{tp.pagesPanel}</h2><button className="quiet strong" onClick={()=>setLeftSidebarOpen(false)}>{t.mobile.done}</button></div>}
          <div ref={sidebarListRef} className="editor-pages">
            {bookmark(-1,tp.panelFront,'front')}
            {pages.map((page,idx)=>{
              const items=page.items||[]
              const photos=items.filter(i=>i.item?.type==='photo').length
              const empty=items.filter(i=>!i.item).length
              return (
                <div key={idx} draggable={!phone} role="button" tabIndex={0} aria-current={currentPage===idx||undefined}
                  onDragStart={e=>{e.dataTransfer.setData('page-idx',String(idx));setSidebarDrag(idx)}}
                  onDragEnd={()=>setSidebarDrag(null)}
                  onDragOver={e=>{e.preventDefault();e.dataTransfer.dropEffect='move'}}
                  onDrop={e=>{
                    e.preventDefault()
                    const fromIdx=parseInt(e.dataTransfer.getData('page-idx'),10)
                    if(!isNaN(fromIdx)&&fromIdx!==idx) movePage(fromIdx,idx)
                    setSidebarDrag(null)
                  }}
                  className={`page-thumb-item${currentPage===idx?' active':''}`}
                  style={{opacity:sidebarDrag===idx?0.45:1}}
                  onClick={()=>openPage(idx)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();openPage(idx)}}}>
                  <span className="page-num">{idx+1}</span>
                  <span className="thumb">{page._album_divider
                    ?<DividerCanvas readOnly style={migrateDividerStyle(page._divider_style)} albumInfo={page._album_info} canvasW={Math.round(_pw*thumbScale)} canvasH={Math.round(_ph*thumbScale)}/>
                    :<MiniPage page={page} profile={profile} scale={thumbScale}/>}</span>
                  <div style={{flex:1,minWidth:0}}>
                    <p>{page._album_divider?page._album_info?.albumName||t.albums.multiAlbumCover:page._album_separator?t.albums.blankPage:tp.photoCount(photos)}</p>
                    {empty>0&&<p>{tp.emptySlots(empty)}</p>}
                    {page._studio_design_locked&&<p>{t.studioDesigner.locked}</p>}
                  </div>
                </div>
              )
            })}
            {bookmark(pages.length,tp.panelBack,'back')}
          </div>
          <div style={{padding:12,borderTop:'1px solid var(--border)'}}>
            <button className="btn w-full" onClick={()=>addPage(pages.length-1)}><Icon name="plus"/>{tp.addPageEnd}</button>
            {devTools && layout?.page_logs?.length > 0 && (
              <button className="btn btn-ghost w-full mt-2" onClick={()=>setLogViewerOpen(true)}>{tp.logBtn}</button>
            )}
          </div>
        </nav>
      )}

      {/* ── Main canvas ── */}
      <div ref={previewMainRef} className="editor-canvas">
        {designerOpen&&<StudioDesigner layout={layout} currentPage={currentPage} photoAspects={photoAspects} photoTransforms={photoTransforms}
          onClose={()=>setDesignerOpen(false)} onApply={(base,updated)=>{
            setLayout(prev=>prev===base?updated:prev);setHasChanges(true);setDesignerOpen(false)
          }}/>}
        {/* Canvas area: getBoundingClientRect (border-box) gives stable dims unaffected by scrollbars */}
        <div ref={canvasAreaRef} {...gestures} style={{flex:1,touchAction:viewZoom>1.01?'pan-x pan-y':'pan-y',overflow:'auto',display:'flex',alignItems:'flex-start',justifyContent:'flex-start',padding:'16px 8px',minHeight:0,minWidth:0}}>

        {(currentPage===-1||currentPage===pages.length)?(
          /* ── Copertina fronte (−1) or Quarta di copertina (pages.length) ── */
          (()=>{
            const [pw,ph] = getPageDims(layout.profile)
            const coverScale = pageScale * (phone ? .95 : 1)   // leaves room for the spine
            const coverW  = Math.round(pw * coverScale)
            const coverH  = Math.round(ph * coverScale)
            const cover   = migrateCoverConfig(layout.profile?.cover, layout.profile?.cover_style)
            const pw_mm   = pw / 2.835
            const spMm    = cover.spine_width_mm ?? calcSpineWidthMm(pages.length, layout.profile?.body_paper_gsm ?? 90)
            const spW     = Math.max(6, Math.round(coverW * spMm / pw_mm))
            const albumYear = album.dateRange ? album.dateRange.slice(-4) : String(new Date().getFullYear())
            const albumInfo = { albumName:album.albumName, assetCount:album.assetCount, dateRange:album.dateRange }
            const isFronte  = currentPage === -1
            const coverStyle = isFronte ? (cover.front || DEFAULT_COVER_FRONT) : (cover.back || DEFAULT_COVER_BACK)
            const spine     = cover.spine || DEFAULT_SPINE
            return (
              <div style={{margin:'auto',display:'flex',flexDirection:'column',alignItems:'center',gap:10}}>
                <div style={{display:'flex',flexDirection:'row',alignItems:'stretch',gap:0,
                  boxShadow:'var(--shadow-page)',borderRadius:2,overflow:'hidden',
                  cursor:'pointer'}}
                  onClick={()=>setCoverEditOpen(isFronte ? 0 : 3)}>
                  {/* Dorso a sinistra per fronte, a destra per quarta */}
                  {isFronte && (
                    <SpineStrip spine={spine} albumName={album.albumName} albumYear={albumYear}
                      widthPx={spW} heightPx={coverH}/>
                  )}
                  <DividerCanvas
                    style={coverStyle}
                    albumInfo={albumInfo}
                    canvasW={coverW} canvasH={coverH}
                    readOnly
                    dividerMapUrl={mapUrl}/>
                  {!isFronte && (
                    <SpineStrip spine={spine} albumName={album.albumName} albumYear={albumYear}
                      widthPx={spW} heightPx={coverH}/>
                  )}
                </div>
                <p className="text-xs text-muted">
                  {isFronte ? tp.coverFronte : tp.coverQuarta}
                  {' · '}{tp.coverSpineEstimated(spMm)}
                </p>
                <p className="text-xs text-muted">{tp.coverClickToEdit}</p>
              </div>
            )
          })()
        ) : spreadView ? (
          /* ── Spread view: 2 pages side by side, fill available space ── */
          (() => {
            const cover   = migrateCoverConfig(layout.profile?.cover, layout.profile?.cover_style)
            const leftIdx  = currentPage % 2 === 0 ? currentPage - 1 : currentPage
            const rightIdx = leftIdx + 1
            const leftPage  = leftIdx >= 0 ? pages[leftIdx]  : null
            const rightPage = rightIdx < pages.length ? pages[rightIdx] : null
            const isSeconda = leftIdx < 0
            const isTerza   = rightIdx >= pages.length
            const albumInfo = { albumName:album.albumName, assetCount:album.assetCount, dateRange:album.dateRange }
            return (
              <div style={{margin:'auto',display:'flex',gap:12,alignItems:'flex-end'}}>
                {/* Left page */}
                <div style={{display:'flex',flexDirection:'column',alignItems:'center'}}
                  onPointerDownCapture={()=>setCurrentPage(leftIdx)}>
                  {leftPage ? (
                    <EditablePage
                      page={leftPage} pageIdx={leftIdx}
                      profile={profile} allPageTypes={allPageTypes}
                      photoAspects={photoAspects} photoTransforms={photoTransforms}
                      originalTransforms={originalTransforms}
                      onTransformChange={onTransformChange}

                      onUpdatePage={p=>updatePage(leftIdx,p)}
                      onOpenPicker={openPicker} onAddCaption={addCaption}
                      onDrop={handleDropFromPanel}
                      onPhotoClick={showInPanel}
                      onAddMap={addMapToSlot}
                      isActive={currentPage===leftIdx} zoomFactor={viewZoom} fixedScale={pageScale}
                      dividerMapUrl={dividerMapUrls[leftIdx]}
                      assets={allAlbumAssets[leftPage?._album_idx??0]??albumAssets}
                      assetById={assetById}
                      onSaveCustomLayout={saveCustomLayout}
                      onRemovePermanently={(aid,si)=>removePermanently(leftIdx,si,aid)}/>
                  ) : (
                    <CoverSpreadPage
                      coverStyle={cover.inside_front||DEFAULT_COVER_INSIDE}
                      albumInfo={albumInfo}
                      profile={profile}
                      dividerMapUrl={mapUrl}
                      fixedScale={pageScale}
                      onClick={()=>setCoverEditOpen(1)}/>
                  )}
                  {leftPage
                    ? <p className="page-caption">{tp.pageFallback} {leftIdx+1}</p>
                    : <p className="page-caption">{tp.coverSeconda} · {tp.coverClickToEdit}</p>}
                </div>
                {/* Right page */}
                <div style={{display:'flex',flexDirection:'column',alignItems:'center'}}
                  onPointerDownCapture={()=>setCurrentPage(rightIdx)}>
                  {rightPage ? (
                    <EditablePage
                      page={rightPage} pageIdx={rightIdx}
                      profile={profile} allPageTypes={allPageTypes}
                      photoAspects={photoAspects} photoTransforms={photoTransforms}
                      originalTransforms={originalTransforms}
                      onTransformChange={onTransformChange}

                      onUpdatePage={p=>updatePage(rightIdx,p)}
                      onOpenPicker={openPicker} onAddCaption={addCaption}
                      onDrop={handleDropFromPanel}
                      onPhotoClick={showInPanel}
                      onAddMap={addMapToSlot}
                      isActive={currentPage===rightIdx} zoomFactor={viewZoom} fixedScale={pageScale}
                      dividerMapUrl={dividerMapUrls[rightIdx]}
                      assets={allAlbumAssets[rightPage?._album_idx??0]??albumAssets}
                      assetById={assetById}
                      onSaveCustomLayout={saveCustomLayout}
                      onRemovePermanently={(aid,si)=>removePermanently(rightIdx,si,aid)}/>
                  ) : (
                    <CoverSpreadPage
                      coverStyle={cover.inside_back||DEFAULT_COVER_INSIDE}
                      albumInfo={albumInfo}
                      profile={profile}
                      dividerMapUrl={mapUrl}
                      fixedScale={pageScale}
                      onClick={()=>setCoverEditOpen(2)}/>
                  )}
                  {rightPage
                    ? <p className="page-caption">{tp.pageFallback} {rightIdx+1}</p>
                    : <p className="page-caption">{tp.coverTerza} · {tp.coverClickToEdit}</p>}
                </div>
              </div>
            )
          })()
        ):(
          <div style={{margin:'auto',width:Math.round(_pw*pageScale)}}>
          <EditablePage
            page={pages[currentPage]}
            pageIdx={currentPage}
            profile={profile}
            allPageTypes={allPageTypes}
            photoAspects={photoAspects}
            photoTransforms={photoTransforms}
            originalTransforms={originalTransforms}
            onTransformChange={onTransformChange}

            onUpdatePage={p=>updatePage(currentPage,p)}
            onOpenPicker={openPicker}
            onAddCaption={addCaption}
            onDrop={handleDropFromPanel}
            onPhotoClick={showInPanel}
            onAddMap={addMapToSlot}
            isActive={true} zoomFactor={viewZoom} fixedScale={pageScale}
            dividerMapUrl={dividerMapUrls[currentPage]}
            assets={allAlbumAssets[pages[currentPage]?._album_idx??0]??albumAssets}
            assetById={assetById}
            onSaveCustomLayout={saveCustomLayout}
            onRemovePermanently={(aid,si)=>removePermanently(currentPage,si,aid)}
          />
          </div>
        )}
        </div>{/* end canvas area */}
      </div>

      {/* ── Right panel: album photos ── */}
      <AlbumPanel
        assets={albumAssets}
        presorted={allAlbumAssets.length > 1}
        usageMap={usageMap}
        usagePages={usagePages}
        open={panelOpen}
        onToggle={togglePhotos}
        onDragStart={setDraggedAsset}
        onNavigate={pi=>setCurrentPage(pi)}
        highlightedAsset={highlightedAsset}
        onClearHighlight={()=>setHighlightedAsset(null)}
        excludedPhotos={layout?.excluded_photos || []}
        permanentlyRemoved={layout?.permanently_removed || []}
      />

      </div>{/* end editor body */}

      {phone ? (
        <footer className="editor-dock">
          <button aria-pressed={leftSidebarOpen} onClick={togglePages}><Icon name="pages" size={20}/>{tp.pagesPanel}</button>
          <div className="editor-group">
            <button className="icon-btn" aria-label={tp.prevPage} disabled={currentPage<=-1} onClick={goPrev}><Icon name="left"/></button>
            <span className="page-label" aria-live="polite">{currentPage===-1?tp.coverFronte:currentPage===pages.length?tp.coverQuarta:`${currentPage+1} / ${pages.length}`}</span>
            <button className="icon-btn" aria-label={tp.nextPage} disabled={currentPage>=pages.length} onClick={goNext}><Icon name="right"/></button>
          </div>
          <button disabled={historyBusy} onClick={()=>setDesignerOpen(true)}><Icon name="look" size={20}/>{t.mobile.style}</button>
          <button aria-haspopup="dialog" disabled={historyBusy} onClick={()=>setMoreOpen(true)}><Icon name="settings" size={20}/>{t.mobile.more}</button>
        </footer>
      ) : (
      <footer className="editor-foot">
        <div className="editor-group">
          <button className="icon-btn" aria-pressed={leftSidebarOpen} title={tp.pagesPanel} aria-label={tp.pagesPanel} onClick={togglePages}><Icon name="pages"/></button>
          {onBody && <>
            {isDesignable(pages[currentPage]) && <button className="icon-btn wide-only" aria-pressed={locked} disabled={historyBusy}
              title={t.studioDesigner.lockHint} aria-label={locked?t.studioDesigner.unlock:t.studioDesigner.lock}
              onClick={()=>updatePage(currentPage,{...pages[currentPage],_studio_design_locked:!locked})}><Icon name={locked?'lock':'unlock'}/></button>}
            <button className="icon-btn" title={tp.addPageHint} aria-label={tp.addPageHint} onClick={()=>addPage(currentPage)}><Icon name="plus"/></button>
            {pages.length>1 && <button className="icon-btn" title={tp.removePageHint} aria-label={tp.removePageHint} onClick={()=>removePage(currentPage)}><Icon name="trash"/></button>}
          </>}
        </div>
        <div className="editor-group">
          <button className="icon-btn" title={tp.prevPage} aria-label={tp.prevPage} disabled={currentPage<=-1} onClick={goPrev}><Icon name="left"/></button>
          <span className="page-label" aria-live="polite">
            {currentPage===-1?tp.coverFronte:currentPage===pages.length?tp.coverQuarta:tp.pageOf(currentPage+1,pages.length)}</span>
          <button className="icon-btn" title={tp.nextPage} aria-label={tp.nextPage} disabled={currentPage>=pages.length} onClick={goNext}><Icon name="right"/></button>
        </div>
        <div className="editor-group">
          <span className="editor-group wide-only">
            <button className="icon-btn" aria-pressed={!spreadView} title={tp.singlePageTitle} aria-label={tp.singlePageTitle} onClick={()=>setSpread(false)}><Icon name="single"/></button>
            <button className="icon-btn" aria-pressed={spreadView} title={tp.spreadTitle} aria-label={tp.spreadTitle} onClick={()=>setSpread(true)}><Icon name="spread"/></button>
          </span>
          <button className="icon-btn" title={tp.zoomOut} aria-label={tp.zoomOut} onClick={()=>setViewZoom(z=>Math.max(zoomMin,+(z-zoomStep).toFixed(2)))}><Icon name="minus"/></button>
          <button className="zoom wide-only" title={tp.resetZoom} aria-label={tp.resetZoom} onClick={()=>{setViewZoom(1);computeScaleBases()}}>{Math.round(viewZoom*100)}%</button>
          <button className="icon-btn" title={tp.zoomIn} aria-label={tp.zoomIn} onClick={()=>setViewZoom(z=>Math.min(zoomMax,+(z+zoomStep).toFixed(2)))}><Icon name="plus"/></button>
          <button className="icon-btn" aria-pressed={panelOpen} title={tp.photosPanel} aria-label={tp.photosPanel} onClick={togglePhotos}><Icon name="photos"/></button>
        </div>
      </footer>
      )}
      {moreOpen && <ActionSheet title={t.mobile.more} onClose={()=>setMoreOpen(false)} groups={[
        onBody?[
          {label:t.mobile.addPage,icon:'plus',act:()=>addPage(currentPage)},
          {label:t.mobile.earlier,icon:'left',disabled:currentPage===0,act:()=>movePage(currentPage,currentPage-1)},
          {label:t.mobile.later,icon:'right',disabled:currentPage===pages.length-1,act:()=>movePage(currentPage,currentPage+1)},
          ...(isDesignable(pages[currentPage])?[{label:locked?t.mobile.unlock:t.mobile.lock,icon:locked?'lock':'unlock',act:()=>updatePage(currentPage,{...pages[currentPage],_studio_design_locked:!locked})}]:[]),
        ]:[],
        [
          {label:t.mobile.photos,icon:'photos',act:togglePhotos},
          {label:t.mobile.rearrange,icon:'refresh',disabled:recalculating,act:()=>setRecalcMenuOpen(true)},
          {label:t.mobile.saveCopy,icon:'save',act:()=>setProjectModal('save')},
          {label:t.mobile.open,icon:'folder',act:()=>setProjectModal('load')},
        ],
        onBody&&pages.length>1?[{label:t.mobile.removePage,icon:'trash',danger:true,act:()=>removePage(currentPage)}]:[],
      ]}/>}

      {exportModalOpen && (
        <ExportModal layout={layout} onExport={exportBook} exporting={exporting}
          onClose={()=>setExportModalOpen(false)}
          externalSettings={exportSettings} onSettingsChange={setExportSettings} photoTransforms={photoTransforms}/>
      )}

      {photoPicker&&(
        <PhotoPickerModal assets={albumAssets} usageMap={usageMap}
          allAlbumAssets={allAlbumAssets}
          albumIdx={photoPicker?.albumIdx ?? 0}
          albumNames={layout?._album_names}
          onSelect={onPhotoSelected} onClose={()=>setPhotoPicker(null)}/>
      )}

      {mapPickerSlot&&(
        <div style={{position:'fixed',inset:0,background:'var(--scrim)',zIndex:1000,
          display:'flex',alignItems:'center',justifyContent:'center'}}
          onClick={()=>setMapPickerSlot(null)}>
          <div style={{background:'var(--bg2)',border:'1px solid var(--border)',borderRadius:10,
            padding:24,minWidth:300,maxWidth:400,boxShadow:'var(--shadow-lg)'}}
            onClick={e=>e.stopPropagation()}>
            <h3 style={{margin:'0 0 16px',fontSize:15}}>{tp.mapTitle}</h3>
            <label style={{fontSize:12,color:'var(--text2)',display:'block',marginBottom:10}}>
              {tp.mapPages}
            </label>
            <div style={{display:'flex',flexDirection:'column',gap:8,marginBottom:16}}>
              <label style={{display:'flex',alignItems:'center',gap:8,fontSize:13,cursor:'pointer'}}>
                <input type="radio" name="mapNPages" checked={mapNPages==='all'}
                  onChange={()=>setMapNPages('all')}/>
                {tp.mapWhole}
              </label>
              <label style={{display:'flex',alignItems:'center',gap:8,fontSize:13,cursor:'pointer'}}>
                <input type="radio" name="mapNPages" checked={mapNPages!=='all'}
                  onChange={()=>setMapNPages(mapNPages==='all'?'10':mapNPages)}/>
                {tp.mapFirst}
                <input type="number" min={1} max={999} value={mapNPages==='all'?'':mapNPages}
                  disabled={mapNPages==='all'}
                  onChange={e=>setMapNPages(e.target.value||'1')}
                  onClick={()=>{ if(mapNPages==='all') setMapNPages('10') }}
                  style={{width:60,padding:'2px 6px',background:'var(--bg3)',
                    border:'1px solid var(--border)',color:'var(--text)',borderRadius:4,fontSize:13}}/>
                {tp.mapPagesUnit}
              </label>
            </div>
            <div style={{display:'flex',gap:8,justifyContent:'flex-end'}}>
              <button className="btn" onClick={()=>setMapPickerSlot(null)}>{tp.cancel}</button>
              <button className="btn btn-primary"
                onClick={()=>doAddMap(mapPickerSlot.pageIdx,mapPickerSlot.slotIdx,mapNPages)}>
                {tp.mapInsert}
              </button>
            </div>
          </div>
        </div>
      )}

      {projectModal && (
        <ProjectModal
          mode={projectModal}
          layout={layout}
          photoTransforms={photoTransforms}
          currentPage={currentPage}
          onClose={()=>setProjectModal(null)}
          onLoad={handleProjectLoad}
        />
      )}

      {toast&&<div className={`toast ${toast.type}`}>{toast.msg}</div>}
  {devTools && logViewerOpen && layout?.page_logs?.length > 0 && (
    <LogViewer
      pageLogs={layout.page_logs}
      excludedPhotos={layout.excluded_photos || []}
      currentPage={currentPage - 1}
      onNavigate={(idx)=>{ setCurrentPage(idx + 1) }}
      onClose={()=>setLogViewerOpen(false)}
    />
  )}
  {coverEditOpen !== false && (
    <CoverEditorModal
      cover={layout.profile?.cover}
      onChange={newCover=>{
        setLayout(prev=> ({...prev,profile:{...prev.profile,cover:newCover}}))
        setHasChanges(true)
      }}
      onClose={()=>setCoverEditOpen(false)}
      profile={layout.profile}
      albumInfo={{ albumName:album.albumName, assetCount:album.assetCount, dateRange:album.dateRange }}
      mapUrl={mapUrl}
      assets={albumAssets}
      numBodyPages={pages.length}
      initialTab={coverEditOpen}
    />
  )}
    </div>
  )
}


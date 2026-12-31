import { useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useT } from '../../i18n.jsx'
import Icon from '../Icon'

export default function AlbumPanel({ assets, presorted, usageMap, usagePages, open, onToggle, onDragStart, onNavigate, highlightedAsset, onClearHighlight, excludedPhotos = [], permanentlyRemoved = [] }) {
  const t = useT()
  const tp = t.preview
  const [filter, setFilter]         = useState('')
  const [view, setView]             = useState(()=>{try{const v=localStorage.getItem('pb_view');return v!==null?JSON.parse(v):2}catch{return 2}})
  const [statusFilter, setStatusFilter] = useState('all')
  const [previewAsset, setPreviewAsset] = useState(null)  // foto ingrandita
  const highlightRef = useRef(null)  // ref to highlighted photo item

  // Scroll highlighted asset into view when it changes
  useEffect(() => {
    if (highlightedAsset && highlightRef.current) {
      highlightRef.current.scrollIntoView({ behavior:'smooth', block:'nearest' })
    }
  }, [highlightedAsset])

  const sortedAssets = presorted
    ? assets.filter(a => (a.type||'IMAGE').toUpperCase() !== 'VIDEO')
    : [...assets].filter(a => (a.type||'IMAGE').toUpperCase() !== 'VIDEO')
        .sort((a,b)=>(a.localDateTime||'').localeCompare(b.localDateTime||''))

  const excludedMap = Object.fromEntries((excludedPhotos||[]).map(e => [e.asset_id, e]))
  const permRemovedSet = new Set(permanentlyRemoved)
  const filtered = sortedAssets.filter(a => {
    const uses = usageMap[a.id] || 0
    if (statusFilter === 'unused' && uses > 0)  return false
    if (statusFilter === 'multi'  && uses < 2)  return false
    if (filter && !(a.originalFileName || '').toLowerCase().includes(filter.toLowerCase())) return false
    return true
  })

  const used   = Object.values(usageMap).filter(v => v > 0).length
  const multi  = Object.values(usageMap).filter(v => v > 1).length
  const unused = sortedAssets.length - used  // sortedAssets already excludes videos

  const borderColor = (id) => {
    const u = usageMap[id] || 0
    if (u > 1)    return 'var(--warn)'
    return 'transparent'
  }

  const altText = (asset) => {
    const u = usageMap[asset.id] || 0
    const pages = usagePages[asset.id] || []
    const name  = asset.originalFileName || asset.id
    return tp.panelAlt(name, u, pages)
  }

  // Tracks which occurrence index was last shown per asset (for cycling)
  const occurrenceCursor = useRef({})

  // Click su foto: se non usata → preview ingrandita; se usata → cicla tra le occorrenze
  const handlePhotoClick = (asset) => {
    const pages_list = usagePages[asset.id] || []
    if (pages_list.length === 0) {
      setPreviewAsset(asset)
      return
    }
    const cur = occurrenceCursor.current[asset.id] || 0
    const targetPage = pages_list[cur % pages_list.length]
    occurrenceCursor.current[asset.id] = (cur + 1) % pages_list.length
    onNavigate(targetPage)
  }

  return (
    <>
    {/* Modal anteprima foto */}
    {previewAsset && createPortal(
      <>
        <div
          onClick={() => setPreviewAsset(null)}
          style={{
            position:'fixed', inset:0, zIndex:9990,
            background:'rgba(0,0,0,0.82)',
            display:'flex', alignItems:'center', justifyContent:'center',
          }}>
          <div
            onClick={e => e.stopPropagation()}
            style={{
              position:'relative', maxWidth:'90vw', maxHeight:'90vh',
              display:'flex', flexDirection:'column', alignItems:'center', gap:12,
            }}>
            {/* X button */}
            <button
              onClick={() => setPreviewAsset(null)}
              style={{
                position:'absolute', top:-14, right:-14, zIndex:1,
                width:32, height:32, borderRadius:'50%',
                background:'var(--bg2)', border:'1px solid var(--border)',
                color:'var(--text)', fontSize:18, cursor:'pointer',
                display:'flex', alignItems:'center', justifyContent:'center',
                lineHeight:1,
              }}>✕</button>
            {/* Immagine */}
            {(()=>{
              const uses  = usageMap[previewAsset.id] || 0
              const pages = usagePages[previewAsset.id] || []
              const excl  = excludedMap[previewAsset.id]
              const isPerm = permRemovedSet.has(previewAsset.id)
              const borderClr = uses > 0 ? 'var(--success)' : 'var(--danger)'
              let statusLabel, statusColor
              if (uses > 0) {
                statusLabel = tp.panelUsedInPages(pages)
                statusColor = 'var(--success)'
              } else if (isPerm) {
                statusLabel = tp.panelExcludedPermanent
                statusColor = 'var(--danger)'
              } else if (excl) {
                const r = excl.reason || ''
                if (r === 'quality')
                  statusLabel = tp.panelExcludedQuality(excl.detail || '')
                else if (r.startsWith('duplicate'))
                  statusLabel = tp.panelExcludedDuplicate(excl.detail || '')
                else
                  statusLabel = tp.panelExcludedUnknown(excl.detail || '')
                statusColor = 'var(--danger)'
              } else {
                statusLabel = tp.panelNotUsedNoReason
                statusColor = 'var(--warn)'
              }
              return (<>
                <img
                  src={`/api/thumb/${previewAsset.id}?size=preview`}
                  alt={previewAsset.originalFileName || previewAsset.id}
                  style={{
                    maxWidth:'85vw', maxHeight:'76vh',
                    objectFit:'contain', borderRadius:6,
                    boxShadow:'var(--shadow-lg)',
                    border:`2px solid ${borderClr}`,
                  }}
                />
                <div style={{ textAlign:'center', maxWidth:'80vw' }}>
                  <p style={{
                    fontSize:12, color:'rgba(255,255,255,0.75)',
                    fontFamily:'var(--font-body)',
                    overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap',
                    marginBottom:4,
                  }}>
                    {previewAsset.originalFileName || previewAsset.id}
                  </p>
                  <p style={{ fontSize:11, color: statusColor, fontFamily:'var(--font-body)' }}>
                    {statusLabel}
                  </p>
                </div>
              </>)
            })()}
          </div>
        </div>
      </>,
      document.body
    )}
    {open && (
      <aside className="editor-side right" aria-label={tp.photosPanel}>

          {/* Header */}
          <div style={{padding:'6px 8px 10px 14px',borderBottom:'1px solid var(--border)',flexShrink:0}}>
            <div className="flex items-center justify-between">
              <h2 style={{fontSize:15}}>{tp.panelPhotos(assets.length)}</h2>
              <button className="icon-btn" aria-label={tp.collapsePanel} title={tp.collapsePanel} onClick={onToggle}><Icon name="close" size={16}/></button>
            </div>

            {/* Status filter */}
            <div style={{display:'flex',gap:3,marginBottom:6}}>
              {[['all',tp.panelAll],['unused',tp.panelUnused(unused)],['multi',tp.panelMulti(multi)]].map(([k,l])=>(
                <button key={k}
                  onClick={()=>setStatusFilter(k)}
                  aria-pressed={statusFilter===k}
                  style={{
                    flex:'1 1 auto', fontSize:12, minHeight:32, padding:'3px 6px',
                    border:`1px solid ${statusFilter===k?'var(--accent)':'var(--border)'}`,
                    background: statusFilter===k?'var(--accent-soft)':'transparent',
                    color: statusFilter===k?'var(--accent)':'var(--text3)',
                    borderRadius:4, cursor:'pointer',
                  }}>{l}</button>
              ))}
            </div>

            {/* Search */}
            <input className="form-input" style={{fontSize:13,minHeight:34,padding:'4px 10px'}}
              aria-label={tp.panelSearch} placeholder={tp.panelSearch} value={filter} onChange={e=>setFilter(e.target.value)}/>

            {/* View mode */}
            <div style={{display:'flex',gap:3,marginTop:5}}>
              {[1,2,3].map(n=>(
                <button key={n} onClick={()=>{setView(n);localStorage.setItem('pb_view',n)}}
                  style={{
                    flex:1, fontSize:12, minHeight:28, padding:'2px 0',
                    border:`1px solid ${view===n?'var(--accent)':'var(--border)'}`,
                    background: view===n?'var(--accent-soft)':'transparent',
                    color: view===n?'var(--accent)':'var(--text3)',
                    borderRadius:4, cursor:'pointer',
                  }}>{n}×</button>
              ))}
            </div>
          </div>

          {/* Photo list — scroll container with minHeight:0 so flex shrink works */}
          <div style={{
            flex: 1, minHeight: 0,  /* CRITICAL: without this flex child never shrinks */
            overflowY: 'auto', overflowX: 'hidden',
            padding: '6px 6px 0',
          }}>
            {/* Inner grid/list wrapper — NOT the scroll container */}
            {view === 1 ? (
              <div style={{ display:'flex', flexDirection:'column', gap:5, paddingBottom:6 }}>
                {filtered.map(asset => {
                  const uses  = usageMap[asset.id] || 0
                  const pages = usagePages[asset.id] || []
                  const bc    = borderColor(asset.id)
                  const alt   = altText(asset)
                  const firstPage = pages[0]
                  return (
                    <div key={asset.id}
                      ref={highlightedAsset===asset.id ? highlightRef : null}
                      draggable
                      onDragStart={e=>{e.dataTransfer.setData('asset_id',asset.id);onDragStart(asset)}}
                      onClick={()=>{ handlePhotoClick(asset); onClearHighlight?.() }}
                      onDoubleClick={()=>setPreviewAsset(asset)}
                      title={alt}
                      style={{
                        display:'flex', gap:6, alignItems:'center', flexShrink:0,
                        cursor:firstPage!==undefined?'pointer':'grab',
                        borderRadius:4, padding:'3px 5px',
                        border: highlightedAsset===asset.id
                          ? '2px solid var(--accent)'
                          : `1.5px solid ${bc}`,
                        background: highlightedAsset===asset.id ? 'var(--accent-soft)' : 'transparent',
                        opacity:uses===0?1:0.6,
                        transition:'background 0.1s, border-color 0.1s',
                        boxShadow: highlightedAsset===asset.id ? '0 0 0 2px rgba(21,93,69,0.25)' : 'none',
                      }}
                      onMouseEnter={e=>{if(highlightedAsset!==asset.id)e.currentTarget.style.background='var(--bg3)'}}
                      onMouseLeave={e=>{if(highlightedAsset!==asset.id)e.currentTarget.style.background='transparent'}}>
                      <div style={{width:38,height:38,flexShrink:0,borderRadius:3,
                        overflow:'hidden',background:'var(--bg3)',position:'relative'}}>
                        <img src={`/api/thumb/${asset.id}`} alt={alt} loading="lazy"
                          style={{width:'100%',height:'100%',objectFit:'cover',display:'block'}}/>
                        {uses>1&&<div style={{position:'absolute',top:1,right:1,
                          background:'var(--warn)',color:'#fff',fontSize:11,
                          padding:'1px 3px',borderRadius:2,fontWeight:700}}>{uses}×</div>}
                      </div>
                      <div style={{flex:1,minWidth:0}}>
                        <p style={{fontSize:11,color:'var(--text2)',overflow:'hidden',
                          textOverflow:'ellipsis',whiteSpace:'nowrap',fontFamily:'var(--font-body)'}}>
                          {(asset.originalFileName||asset.id).replace(/\.[^.]+$/,'')}
                        </p>
                        <p style={{fontSize:11,color:'var(--text3)',marginTop:1}}>
                          {uses===0?tp.panelNotUsedLabel:pages.length?tp.panelPageHint(pages):`${uses}×`}
                        </p>
                      </div>
                    </div>
                  )
                })}
              </div>
            ) : (
              <div style={{
                display: 'grid',
                gridTemplateColumns: view===2 ? '1fr 1fr' : '1fr 1fr 1fr',
                gap: 4,
                paddingBottom: 6,
              }}>
                {filtered.map(asset => {
                  const uses  = usageMap[asset.id] || 0
                  const pages = usagePages[asset.id] || []
                  const bc    = borderColor(asset.id)
                  const alt   = altText(asset)
                  const firstPage = pages[0]
                  return (
                    <div key={asset.id}
                      ref={highlightedAsset===asset.id ? highlightRef : null}
                      draggable
                      onDragStart={e=>{e.dataTransfer.setData('asset_id',asset.id);onDragStart(asset)}}
                      onClick={()=>{ handlePhotoClick(asset); onClearHighlight?.() }}
                      onDoubleClick={()=>setPreviewAsset(asset)}
                      title={alt}
                      style={{
                        position:'relative', width:'100%', paddingTop:'100%',
                        cursor:(usageMap[asset.id]||0)===0?'zoom-in':firstPage!==undefined?'pointer':'grab',
                        borderRadius:4, overflow:'hidden',
                        border: highlightedAsset===asset.id
                          ? '2px solid var(--accent)'
                          : `2px solid ${bc}`,
                        opacity:uses===0?1:0.55,
                        transition:'box-shadow 0.12s, border-color 0.12s',
                        boxSizing:'border-box',
                        boxShadow: highlightedAsset===asset.id ? '0 0 0 3px rgba(21,93,69,0.4)' : 'none',
                      }}
                      onMouseEnter={e=>{
                        if(highlightedAsset!==asset.id){
                          e.currentTarget.style.boxShadow='0 0 0 2px var(--accent)'
                          e.currentTarget.style.borderColor='var(--accent)'
                        }
                      }}
                      onMouseLeave={e=>{
                        if(highlightedAsset!==asset.id){
                          e.currentTarget.style.boxShadow='none'
                          e.currentTarget.style.borderColor=bc
                        }
                      }}>
                      {/* Content inside the aspect-ratio box */}
                      <div style={{position:'absolute',inset:0}}>
                        <img src={`/api/thumb/${asset.id}`} alt={alt} loading="lazy"
                          style={{width:'100%',height:'100%',objectFit:'cover',display:'block'}}/>
                                        {uses>1&&<div style={{position:'absolute',top:2,right:2,
                          background:'var(--warn)',color:'#fff',fontSize:11,
                          padding:'1px 3px',borderRadius:2,fontWeight:700,lineHeight:1.3}}>{uses}×</div>}
                        {pages.length>0&&firstPage!==undefined&&(
                          <div style={{position:'absolute',bottom:0,left:0,right:0,textAlign:'center',
                            fontSize:11,color:'rgba(255,255,255,0.85)',fontFamily:'var(--font-body)',
                            background:'rgba(0,0,0,0.45)',lineHeight:1.6}}>p.{firstPage+1}</div>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
            {filtered.length===0&&(
              <p style={{textAlign:'center',color:'var(--text3)',fontSize:11,padding:'20px 0'}}>
                {filter||statusFilter!=='all'?tp.panelNoResults:tp.panelNoPhotos}
              </p>
            )}
          </div>

          <div style={{padding:'5px 8px',borderTop:'1px solid var(--border)',
            fontSize:11,color:'var(--text3)',fontFamily:'var(--font-body)',flexShrink:0}}>
            {tp.panelDragHint}
          </div>
      </aside>
    )}
    </>
  )
}

import { useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { isPhone } from '../utils/phone'
import { useT } from '../i18n.jsx'

export default function RecalcMenu({ anchorRef, currentPage, totalPages, busy, onAction, onClose }) {
  const t = useT(); const tp = t.preview
  const fromIdx = Math.max(0, currentPage)
  const atTitle = currentPage === -1 || currentPage >= totalPages
  const isFirst  = fromIdx === 0

  const [pos, setPos] = useState(isPhone() ? { top: 80, left: 8 } : null)
  const SECTIONS = tp.recalcSections(fromIdx, totalPages, atTitle, isFirst)

  useEffect(() => {
    if (!anchorRef?.current) return
    const update = () => {
      const r = anchorRef.current.getBoundingClientRect()
      setPos({ top: r.bottom + 6, left: r.left })
    }
    update()
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [anchorRef])


  if (!pos) return null

  const width    = Math.min(348, window.innerWidth - 16)
  const menuTop  = pos.top
  const menuLeft = Math.max(8, Math.min(pos.left, window.innerWidth - width - 8))
  const maxH     = window.innerHeight - menuTop - 60

  return createPortal(
    <>
      <div style={{position:'fixed',inset:0,zIndex:9998,background:isPhone()?'var(--scrim)':undefined}} onClick={onClose}/>

      <div style={{
        position:'fixed', ...(isPhone()?{bottom:0,left:0,right:0}:{top:menuTop,left:menuLeft,width}),
        background:'var(--bg2)', border:'1px solid var(--border)',
        borderRadius:isPhone()?'20px 20px 0 0':10, boxShadow:'var(--shadow-lg)',
        zIndex:9999, overflow:'hidden',
      }}>
        {/* Header */}
        <div style={{
          padding:'11px 16px 9px', borderBottom:'1px solid var(--border)',
          display:'flex', justifyContent:'space-between', alignItems:'center',
          background:'var(--bg3)',
        }}>
          <span style={{fontFamily:'var(--font-body)',fontSize:11,color:'var(--text3)',fontWeight:500}}>
            {tp.recalcTitle}
          </span>
          <div style={{display:'flex',alignItems:'center',gap:10}}>
            <span style={{fontSize:11,color:'var(--text3)',fontFamily:'var(--font-body)'}}>
              {atTitle ? tp.recalcCover : tp.pageOf(fromIdx + 1, totalPages)}
            </span>
            <button onClick={onClose}
              style={{background:'none',border:'none',color:'var(--text3)',
                fontSize:16,cursor:'pointer',lineHeight:1,padding:'0 2px',...(isPhone()?{width:44,height:44}:{}),
                display:'flex',alignItems:'center',justifyContent:'center'}}>✕</button>
          </div>
        </div>

        <div style={{maxHeight:maxH, overflowY:'auto'}}>
          {SECTIONS.map((section, si) => (
            <div key={si} style={{borderBottom: si < SECTIONS.length - 1 ? '1px solid var(--border)' : 'none'}}>
              <div style={{padding:'8px 16px 2px', fontSize:11, fontFamily:'var(--font-body)',
                color:'var(--text3)', }}>
                {section.title}
              </div>
              {section.items.map(opt => (
                <button key={opt.id}
                  disabled={busy || opt.disabled}
                  onClick={() => onAction(opt.id)}
                  style={{
                    width:'100%', display:'flex', gap:11, padding:'10px 16px',
                    alignItems:'flex-start', background:'transparent', border:'none',
                    
                    cursor: (busy || opt.disabled) ? 'not-allowed' : 'pointer',
                    textAlign:'left', opacity: opt.disabled ? 0.38 : 1,
                    transition:'background 0.12s',
                  }}
                  onMouseEnter={e => { if (!opt.disabled && !busy) e.currentTarget.style.background = 'var(--bg3)' }}
                  onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                  <div style={{flex:1,minWidth:0}}>
                    <div style={{
                      fontSize:14, fontWeight:600, marginBottom:3, lineHeight:1.2,
                      color: opt.danger ? 'var(--danger)' : opt.highlight ? 'var(--accent-hover)' : 'var(--text)',
                    }}>{opt.label}</div>
                    <div style={{fontSize:12,color:'var(--text3)',lineHeight:1.45}}>{opt.desc}</div>
                  </div>
                </button>
              ))}
            </div>
          ))}
        </div>

        {busy && (
          <div style={{padding:'10px 16px', borderTop:'1px solid var(--border)',
            display:'flex', alignItems:'center', gap:8, background:'var(--bg3)'}}>
            <span className="spinner" style={{width:14,height:14}}/>
            <span style={{fontSize:12,color:'var(--text2)'}}>{tp.working}</span>
          </div>
        )}
      </div>
    </>,
    document.body
  )
}

import { useState, useEffect, useRef } from 'react'
import { getPageDims } from '../../utils/pageGeometry'
import { DividerCanvas } from '../../components/DividerEditor'

// ── CoverSpreadPage: DividerCanvas in spread ──
export default function CoverSpreadPage({ coverStyle, albumInfo, profile, dividerMapUrl, onClick, fixedScale=null }) {
  const [pw, ph] = getPageDims(profile)
  const containerRef = useRef(null)
  const [containerW, setContainerW] = useState(570)

  useEffect(() => {
    if (fixedScale != null) return
    if (!containerRef.current) return
    const ro = new ResizeObserver(([e]) => setContainerW(e.contentRect.width || 570))
    ro.observe(containerRef.current)
    return () => ro.disconnect()
  }, [fixedScale])

  const maxH_px = typeof window !== 'undefined' ? window.innerHeight * 0.65 : 600
  const scale = fixedScale != null ? fixedScale : Math.min(containerW / pw, maxH_px / ph)
  const W = Math.round(pw * scale)
  const H = Math.round(ph * scale)

  return (
    <div ref={containerRef} style={{ width:'100%', display:'flex', flexDirection:'column', alignItems:'center' }}>
      <div style={{ borderRadius:2, overflow:'hidden', boxShadow:'var(--shadow-page)',
        cursor: onClick ? 'pointer' : 'default' }}
        onClick={onClick}>
        <DividerCanvas
          style={coverStyle}
          albumInfo={albumInfo}
          canvasW={W} canvasH={H}
          readOnly dividerMapUrl={dividerMapUrl}/>
      </div>
    </div>
  )
}

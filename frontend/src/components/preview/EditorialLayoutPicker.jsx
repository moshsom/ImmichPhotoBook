import { useMemo, useState } from 'react'
import { useT } from '../../i18n.jsx'
import { getPageDims, slotRect, photoStyle } from '../../utils/pageGeometry'
import { suggestEditorialLayouts, applyEditorialLayout } from '../../utils/editorialLayouts'

export default function EditorialLayoutPicker({page, pageIdx, profile, photoAspects, photoTransforms, onUpdatePage}) {
  const t = useT().preview
  const [open,setOpen] = useState(false)
  const options = useMemo(()=>suggestEditorialLayouts(page,photoAspects,profile,pageIdx+2),
    [page,photoAspects,profile,pageIdx])
  const [pw,ph] = getPageDims(profile)
  const scale = Math.min(116/pw,100/ph)
  if (!options.length) return null
  const labels = {rows:t.editorialRows,columns:t.editorialColumns,grid:t.editorialGrid,
    hero:t.editorialHero,gallery:t.editorialGallery,full:t.editorialFull}
  return <div style={{width:'100%',maxWidth:620,marginBottom:8,textAlign:'center'}}>
    <button className="btn btn-sm" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>
      {t.editorialLayouts} {open?'▴':'▾'}
    </button>
    {open && <div style={{marginTop:6,padding:8,border:'1px solid #8885',borderRadius:8}}>
      <div className="text-xs text-muted" style={{marginBottom:8}}>{t.editorialHint}</div>
      <div style={{display:'flex',justifyContent:'center',flexWrap:'wrap',gap:8}}>
        {options.map(option=><button key={option.style} className="btn btn-sm"
          type="button" style={{display:'flex',flexDirection:'column',alignItems:'center',gap:4,padding:6}}
          onClick={()=>{onUpdatePage(applyEditorialLayout(page,option));setOpen(false)}}>
          <div aria-hidden="true" style={{width:pw*scale,height:ph*scale,position:'relative',background:'#f0ece4',overflow:'hidden'}}>
            {option.slots.map((slot,i)=>{
              const r=slotRect(slot,pw,ph,profile,scale,pageIdx+2)
              const item=page.items[i].item
              const ar=photoAspects?.[item.asset_id]
              return <div key={i} style={{position:'absolute',left:r.x,top:r.y,width:r.w,height:r.h,overflow:'hidden',background:'#96918a'}}>
                <img alt="" loading="lazy" src={'/api/thumb/'+encodeURIComponent(item.asset_id)+'?size=preview&t='+encodeURIComponent(item._updated_at||'')}
                  style={photoStyle(ar,r.w,r.h,photoTransforms?.[pageIdx+'_'+i])}/>
              </div>
            })}
          </div>
          <span>{labels[option.style]}</span>
          {option.known===page.items.length && <span className="text-xs text-muted">
            {Math.round(option.fit*100)}% {t.editorialFit}
          </span>}
        </button>)}
      </div>
    </div>}
  </div>
}

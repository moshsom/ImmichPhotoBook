import { suggestEditorialLayouts, applyEditorialLayout } from './editorialLayouts.js'
import { migrateCoverConfig } from '../components/CoverConfig.js'
import { FONTS } from '../studio/fonts.js'

export const STUDIO_THEMES = [
  {name:'Editorial',paper:'#f7f4ed',ink:'#34312d',font:'serif',align:'left',italic:false,preferred_layout:'gallery'},
  {name:'Modern',paper:'#ffffff',ink:'#25282c',font:'sans',align:'left',italic:false,preferred_layout:'grid'},
  {name:'Cinematic',paper:'#1d2027',ink:'#f4eee3',font:'sans',align:'center',italic:false,preferred_layout:'hero'},
  {name:'Coastal',paper:'#e7eff0',ink:'#314851',font:'serif',align:'left',italic:true,preferred_layout:'rows'},
  {name:'Vintage',paper:'#f0dfc7',ink:'#4c362d',font:'serif',align:'center',italic:true,preferred_layout:'gallery'},
  {name:'Minimal',paper:'#f9f9f7',ink:'#30302e',font:'sans',align:'center',italic:false,preferred_layout:'adaptive'},
]
const STYLES = ['adaptive','rows','columns','grid','hero','gallery','full','keep']
const HEX=/^#[a-fA-F0-9]{6}$/
const luminance=hex=>{
  const channels=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255)
  return channels.map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4)
    .reduce((sum,v,i)=>sum+v*[0.2126,0.7152,0.0722][i],0)
}
export const contrast=(a,b)=>{
  const values=[luminance(a),luminance(b)].sort((x,y)=>x-y)
  return (values[1]+0.05)/(values[0]+0.05)
}
export function normalizeTheme(theme){
  if(!theme||!HEX.test(theme.paper)||!HEX.test(theme.ink)||typeof theme.name!=='string'||!theme.name.trim()||
      !['serif','sans','mono'].includes(theme.font)||!['left','center','right'].includes(theme.align)||
      typeof theme.italic!=='boolean'||!STYLES.includes(theme.preferred_layout))return null
  const ink=contrast(theme.paper,theme.ink)>=4.5?theme.ink:
    contrast(theme.paper,'#000000')>=contrast(theme.paper,'#ffffff')?'#000000':'#ffffff'
  const {display,...rest}=theme
  return {...rest,...(FONTS[display]?{display}:{}),name:theme.name.trim().slice(0,60),ink}
}
export function pagePaper(page,fallback='#f0ece4'){
  return HEX.test(page?._studio_theme?.paper||'')?page._studio_theme.paper:fallback
}
export function isDesignable(page){
  return Boolean(page?.items?.some(x=>x.item)&&!page._album_cover&&!page._album_divider&&!page._album_separator)
}
export function buildDesignContext(layout,currentPage,scope,photoAspects){
  const spreadStart=currentPage===0?0:currentPage%2===0?currentPage-1:currentPage
  return (layout.pages||[]).flatMap((page,page_id)=>{
    if(!isDesignable(page)||page._studio_design_locked||(scope==='page'&&currentPage!==page_id)||(scope==='spread'&&(currentPage<0||page_id<spreadStart||page_id>spreadStart+(currentPage===0?0:1))))return []
    const candidates=suggestEditorialLayouts(page,photoAspects,layout.profile,page_id+2)
    return [{page_id,photos:page.items.filter(x=>x.item?.type==='photo').length,
      captions:page.items.filter(x=>x.item?.type==='caption').length,candidates}]
  })
}
export function designRequest(context,prompt,currentTheme=null,priorBriefs=[]){
  // Large books get theme-driven fallback layouts for pages beyond this sample.
  const sampled=context.length<=80?context:Array.from({length:80},(_,i)=>context[Math.floor(i*context.length/80)])
  const theme=normalizeTheme(currentTheme)
  const current_theme=theme&&Object.fromEntries(['name','paper','ink','font','align','italic','preferred_layout'].map(k=>[k,theme[k]]))
  return {prompt,current_theme,prior_briefs:priorBriefs.slice(-4).map(p=>p.slice(0,1000)),pages:sampled.map(({page_id,photos,captions,candidates})=>({page_id,photos,captions,
    options:[{style:'keep',fit:0,known:false},...candidates.map(o=>({style:o.style,fit:o.fit,known:o.known===photos}))]}))}
}
export function themeCaptionStyle(theme){
  // Designed looks use the fonts that ship with the app, so screen and print match.
  if(theme.display)return {bg:'transparent',color:theme.ink,font:theme.display==='caveat'?'pb-caveat':'pb-body',align:theme.align,italic:false}
  return {bg:'transparent',color:theme.ink,font:{serif:'Georgia, serif',sans:'Arial, sans-serif',mono:'Courier, monospace'}[theme.font],
    align:theme.align,italic:theme.italic}
}
export function proposeDesign(layout,context,plan,{restyleCaptions=true,changeLayouts=true}={}){
  const theme=normalizeTheme(plan?.theme)
  if(!theme)return null
  const byPage=new Map(context.map(page=>[page.page_id,page]))
  const choices=new Map((plan.choices||[]).map(c=>[c.page_id,c.style]))
  let layoutChanges=0,captionChanges=0,affected=0
  const pages=layout.pages.map((page,index)=>{
    const entry=byPage.get(index)
    if(!entry||page._studio_design_locked||!isDesignable(page))return page
    let edited=page
    if(changeLayouts&&entry.candidates.length){
      const chosen=choices.get(index)||theme.preferred_layout
      const best=entry.candidates[0]
      const preferred=entry.candidates.find(o=>o.style===chosen)
      // Do not accept a model-preferred composition with an excessive crop penalty.
      const option=chosen==='keep'?null:preferred&&preferred.fit>=best.fit-0.20?preferred:best
      if(option){edited=applyEditorialLayout(page,option);layoutChanges++}
    }
    if(restyleCaptions){
      edited={...edited,items:edited.items.map(slot=>{
        if(slot.item?.type!=='caption')return slot
        captionChanges++
        return {...slot,item:{...slot.item,caption_style:{...(slot.item.caption_style||{}),...themeCaptionStyle(theme)}}}
      })}
    }
    affected++
    return {...edited,_studio_theme:theme}
  })
  return {layout:{...layout,pages},theme,affected,layoutChanges,captionChanges}
}

const recolor=(style,theme)=>style&&{...style,bg:theme.paper,
  elements:(style.elements||[]).map(el=>({...el,...(el.color?{color:theme.ink}:{}),...(el.type==='title'?{font:theme.font}:{})})),
  lines:(style.lines||[]).map(line=>({...line,color:theme.ink}))}

/** Give a freshly generated book one coherent look: pages, captions, cover, spine and
 *  section pages. The generated photo arrangement is left alone. */
export function applyBookStyle(layout,themeInput){
  const theme=normalizeTheme(themeInput)
  if(!theme)return layout
  const context=layout.pages.map((_,page_id)=>({page_id,candidates:[]}))
  const {layout:styled}=proposeDesign(layout,context,{theme},{changeLayouts:false})
  const pages=styled.pages.map(page=>({...page,_studio_theme:theme,
    ...(page._divider_style?{_divider_style:recolor(page._divider_style,theme)}:{})}))
  const cover=migrateCoverConfig(layout.profile?.cover,layout.profile?.cover_style)
  for(const side of ['front','inside_front','inside_back','back'])cover[side]=recolor(cover[side],theme)
  cover.spine={...cover.spine,bg:theme.paper,title_color:theme.ink,subtitle_color:theme.ink,year_color:theme.ink,custom_text_color:theme.ink}
  return {...styled,pages,profile:{...layout.profile,cover}}
}

/** Pages rebuilt by the server arrive unstyled. Give them the look of the pages they replace. */
export function keepBookStyle(pages,previous){
  const theme=normalizeTheme(previous.find(page=>page._studio_theme)?._studio_theme)
  if(!theme)return pages
  const context=pages.map((_,page_id)=>({page_id,candidates:[]}))
  return proposeDesign({pages},context,{theme},{changeLayouts:false}).layout.pages.map(page=>({...page,_studio_theme:page._studio_theme||theme}))
}

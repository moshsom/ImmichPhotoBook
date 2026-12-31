import test from 'node:test'
import assert from 'node:assert/strict'
import {STUDIO_THEMES,contrast,normalizeTheme,buildDesignContext,designRequest,proposeDesign} from '../src/utils/studioDesign.js'
import {newDocument,newHistory,historyReducer,updateDocumentLayout} from '../src/utils/documentHistory.js'

const photo=(id,x=0,w=100)=>({slot:{x,y:0,w,h:100},item:{type:'photo',asset_id:id}})
const caption={slot:{x:0,y:75,w:100,h:25,slot_type:'caption'},item:{type:'caption',text:'Family story',caption_style:{size:16,bold:true}}}
const pages=[
 {items:[photo('a',0,50),photo('b',50,50)],_photo_pool:[{asset_id:'c'}]},
 {items:[photo('d')],_studio_design_locked:true},
 {items:[photo('e'),caption]},
 {_album_divider:true,items:[]}
]
const layout={profile:{page_size:'20x30',orientation:'landscape'},pages}
const aspects={a:1.5,b:0.65,d:1,e:1}
test('theme enforces readable contrast and valid hex colors',()=>{
  const theme=normalizeTheme({...STUDIO_THEMES[0],paper:'#dddddd',ink:'#cccccc'})
  assert.ok(contrast(theme.paper,theme.ink)>=4.5)
  assert.equal(normalizeTheme({...theme,paper:'url(https://example.com)'}),null)
  assert.ok(STUDIO_THEMES.every(t=>contrast(t.paper,t.ink)>=4.5))
})
test('whole book proposal preserves locked pages, dividers, captions and photo references',()=>{
  const context=buildDesignContext(layout,0,'book',aspects)
  assert.deepEqual(context.map(p=>p.page_id),[0,2])
  const result=proposeDesign(layout,context,{theme:STUDIO_THEMES[2],choices:[]})
  assert.equal(result.affected,2)
  assert.equal(result.layoutChanges,1)
  assert.equal(result.captionChanges,1)
  assert.equal(result.layout.pages[1],layout.pages[1])
  assert.equal(result.layout.pages[3],layout.pages[3])
  assert.equal(result.layout.pages[0].items[0].item,layout.pages[0].items[0].item)
  assert.equal(result.layout.pages[0]._photo_pool,layout.pages[0]._photo_pool)
  assert.equal(result.layout.pages[2].items[1].item.text,'Family story')
  assert.equal(result.layout.pages[2].items[1].item.caption_style.size,16)
  assert.equal(result.layout.pages[2].items[1].item.caption_style.bg,'transparent')
  assert.equal(layout.pages[2].items[1].item.caption_style.bg,undefined)
})
test('theme-only mode leaves geometry and captions unchanged',()=>{
  const context=buildDesignContext(layout,0,'page',aspects)
  const result=proposeDesign(layout,context,{theme:STUDIO_THEMES[1],choices:[]},{changeLayouts:false,restyleCaptions:false})
  assert.equal(result.layout.pages[0].items,layout.pages[0].items)
  assert.equal(result.layout.pages[2],layout.pages[2])
  assert.equal(result.layoutChanges,0)
})
test('AI request includes only bounded layout summaries, no photos or metadata',()=>{
  const context=buildDesignContext(layout,0,'book',aspects)
  const request=designRequest(context,'coastal')
  assert.deepEqual(Object.keys(request.pages[0]).sort(),['captions','options','page_id','photos'])
  assert.ok(!JSON.stringify(request).includes('asset_id'))
  assert.deepEqual(request.pages[1].options,[{style:'keep',fit:0,known:false}])
  const large=designRequest(Array.from({length:250},(_,i)=>({...context[0],page_id:i})),'book')
  assert.equal(large.pages.length,80)
})
test('redesign is one undoable action and maintains manual crop transforms',()=>{
  const doc=newDocument(layout,{'0_0':{x:40,y:30,zoom:1.3}})
  const context=buildDesignContext(layout,0,'book',aspects)
  const result=proposeDesign(layout,context,{theme:STUDIO_THEMES[0],choices:[]})
  const history=historyReducer(newHistory(doc),{type:'edit',update:d=>updateDocumentLayout(d,result.layout),at:1})
  assert.deepEqual(history.present.transforms,doc.transforms)
  assert.equal(history.past.length,1)
  assert.equal(historyReducer(history,{type:'undo'}).present.layout,layout)
})
test('spread scope covers the facing pages only and keeps locked pages protected',()=>{
  const book={...layout,pages:[{items:[photo('a')]},{items:[photo('b')]},{items:[photo('c')]},{items:[photo('d')]}]}
  const context=buildDesignContext(book,2,'spread',{})
  assert.deepEqual(context.map(p=>p.page_id),[1,2])
  const request=designRequest(context,'Make it airy',STUDIO_THEMES[2],['old','new'])
  assert.equal(request.current_theme.name,'Cinematic')
  assert.deepEqual(request.prior_briefs,['old','new'])
})

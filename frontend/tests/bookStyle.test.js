import test from 'node:test'
import assert from 'node:assert/strict'
import {applyBookStyle,keepBookStyle,STUDIO_THEMES} from '../src/utils/studioDesign.js'
import {DEFAULT_COVER_FRONT} from '../src/components/CoverConfig.js'

test('a book style colors pages, captions, cover, spine and section pages without moving photos',()=>{
  const theme=STUDIO_THEMES.find(x=>x.name==='Coastal')
  const slot={x:0,y:0,w:100,h:50}
  const layout={profile:{},pages:[
    {_album_divider:true,items:[],_divider_style:{bg:'#000000',elements:[{type:'title',color:'#ffffff'},{type:'map'}],lines:[{color:'#ffffff'}]}},
    {items:[{slot,item:{type:'photo',asset_id:'a'}},{slot,item:{type:'caption',text:'Hi'}}]},
    {_album_separator:true,items:[]},
  ]}
  const before=JSON.stringify(layout)
  const styled=applyBookStyle(layout,theme)
  assert.equal(JSON.stringify(layout),before)
  assert.ok(styled.pages.every(p=>p._studio_theme.paper===theme.paper))
  assert.deepEqual(styled.pages[1].items.map(i=>i.slot),[slot,slot])
  assert.equal(styled.pages[1].items[1].item.caption_style.color,theme.ink)
  assert.equal(styled.pages[0]._divider_style.bg,theme.paper)
  assert.equal(styled.pages[0]._divider_style.elements[0].color,theme.ink)
  assert.equal('color' in styled.pages[0]._divider_style.elements[1],false)
  assert.equal(styled.profile.cover.front.bg,theme.paper)
  assert.equal(styled.profile.cover.spine.title_color,theme.ink)
  assert.equal(DEFAULT_COVER_FRONT.bg,'#0a0a0e')
})
test('an unusable theme leaves the book unchanged',()=>{
  const layout={profile:{},pages:[]}
  assert.equal(applyBookStyle(layout,null),layout)
})
test('recalculated pages take the style of the pages they replace',()=>{
  const theme=STUDIO_THEMES[3],slot={x:0,y:0,w:100,h:100}
  const fresh=[{items:[{slot,item:{type:'photo',asset_id:'a'}}]}]
  assert.equal(keepBookStyle(fresh,[{_studio_theme:theme}])[0]._studio_theme.paper,theme.paper)
  assert.equal(keepBookStyle(fresh,[{}]),fresh)
})

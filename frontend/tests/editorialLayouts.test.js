import test from 'node:test'
import assert from 'node:assert/strict'
import { canSuggestLayouts, suggestEditorialLayouts, applyEditorialLayout } from '../src/utils/editorialLayouts.js'
import { getPageDims, slotRect } from '../src/utils/pageGeometry.js'

const makePage = n => ({page_type_id:'old',items:Array.from({length:n},(_,i)=>({
  slot:{x:0,y:0,w:100,h:100},item:{type:'photo',asset_id:'p'+i}
})),_photo_pool:[{asset_id:'hidden'}]})
const profile = {page_size:'20x30',orientation:'landscape',margin_mm:5,gap_mm:3}
test('all layouts preserve count, sequence and overflow pool without mutating original',()=>{
  for(let n=1;n<=8;n++){
    const page=makePage(n)
    const before=JSON.stringify(page)
    const suggestions=suggestEditorialLayouts(page,{},profile,2)
    assert.ok(suggestions.length>=2)
    for(const option of suggestions){
      const edited=applyEditorialLayout(page,option)
      assert.equal(edited.page_type_id,'custom')
      assert.equal(edited.items.length,n)
      assert.deepEqual(edited.items.map(x=>x.item),page.items.map(x=>x.item))
      assert.equal(edited._photo_pool,page._photo_pool)
      assert.deepEqual(edited.page_type.slots,edited.items.map(x=>x.slot))
      assert.equal(JSON.stringify(page),before)
    }
  }
})
test('layouts are nonoverlapping, inside margins, and contain no tiny slots',()=>{
  for(const orientation of ['portrait','landscape']) for(let n=1;n<=8;n++){
    const settings={...profile,orientation,duplex:true,margin_right:15,gap_mm:5}
    const aspects=Object.fromEntries(Array.from({length:n},(_,i)=>['p'+i,[0.3,0.67,1,2,3.5][i%5]]))
    for(const pageNum of [2,3]){
      const [pw,ph]=getPageDims(settings)
      const options=suggestEditorialLayouts(makePage(n),aspects,settings,pageNum)
      assert.ok(options.length)
      for(const {slots,fit} of options){
        assert.ok(fit>0&&fit<=1)
        for(const [i,s] of slots.entries()){
          assert.ok(s.x>=0&&s.y>=0&&s.x+s.w<=100.000002&&s.y+s.h<=100.000002)
          const r=slotRect(s,pw,ph,settings,1,pageNum)
          assert.ok(r.w>=12&&r.h>=12)
          for(const o of slots.slice(i+1))
            assert.ok(s.x+s.w<=o.x+0.000002||o.x+o.w<=s.x+0.000002||
              s.y+s.h<=o.y+0.000002||o.y+o.h<=s.y+0.000002)
        }
      }
    }
  }
})
test('portrait and landscape photos receive aspect-specific suggestions',()=>{
  const p=makePage(3)
  const wide=suggestEditorialLayouts(p,{p0:2,p1:2,p2:2},profile,2)
  const tall=suggestEditorialLayouts(p,{p0:0.5,p1:0.5,p2:0.5},profile,2)
  assert.notDeepEqual(wide[0].slots,tall[0].slots)
  assert.ok(wide[0].fit>0.7)
  assert.ok(tall[0].fit>0.7)
  assert.deepEqual(wide,suggestEditorialLayouts(p,{p0:2,p1:2,p2:2},profile,2))
})
test('single image has a native-ratio gallery alternative',()=>{
  const options=suggestEditorialLayouts(makePage(1),{p0:0.6},profile,2)
  assert.ok(options.find(o=>o.style==='gallery').fit>0.9)
})
test('no suggestions for captions, maps, empty slots, dividers or invalid counts',()=>{
  const base=makePage(2)
  for(const item of [null,{type:'caption'},{type:'map'}]){
    const page={...base,items:[base.items[0],{...base.items[1],item}]}
    assert.equal(canSuggestLayouts(page),false)
    assert.deepEqual(suggestEditorialLayouts(page),[])
  }
  for(const page of [makePage(0),makePage(9),{...base,_album_divider:true},{...base,_album_cover:true}]){
    assert.deepEqual(suggestEditorialLayouts(page),[])
    assert.equal(applyEditorialLayout(page,{slots:[]}),page)
  }
})
test('unknown dimensions are explicitly distinguished from measured fit',()=>{
  const options=suggestEditorialLayouts(makePage(3),{p0:1.5,p1:NaN,p2:-1},profile,2)
  assert.ok(options.length)
  assert.ok(options.every(o=>o.known===1))
})

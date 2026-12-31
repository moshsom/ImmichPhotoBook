import test from 'node:test'
import assert from 'node:assert/strict'
import {frameGeometry,transformFrame,snapTargets,changeFrame,moveLayer} from '../src/utils/freeformFrames.js'
import {newDocument,updateDocumentLayout} from '../src/utils/documentHistory.js'
const original={x:10,y:20,w:30,h:40,slot_type:'photo'}
test('move and all resize handles obey page boundaries and minimum size',()=>{
 for(const handle of ['move','nw','n','ne','e','se','s','sw','w'])for(const dx of [-999,0,999])for(const dy of [-999,0,999]){
   const {slot}=transformFrame(original,handle,dx,dy,{minimum:{w:8,h:9}})
   assert.ok(slot.x>=0&&slot.y>=0&&slot.x+slot.w<=100.00001&&slot.y+slot.h<=100.00001)
   assert.ok(slot.w>=8&&slot.h>=9)
   assert.equal(slot.slot_type,'photo')
 }
})
test('moves snap edges and centers and support unsnapped dragging',()=>{
 const target=snapTargets([{slot:original},{slot:{x:50,y:40,w:40,h:20}}],0)
 const result=transformFrame(original,'move',9.4,0,{targets:target,tolerance:{x:1,y:1}})
 assert.equal(result.slot.x,20)
 assert.equal(result.guides.x,50)
 assert.equal(transformFrame(original,'move',9.4,0,{targets:target,snapping:false}).slot.x,19.4)
})
test('resize snaps and anchors the opposite edge',()=>{
 const result=transformFrame(original,'se',9.7,9.4,{targets:{xs:[50],ys:[70]}})
 assert.deepEqual(result.slot,{...original,w:40,h:50})
 assert.deepEqual(result.guides,{x:50,y:70})
})
test('layer reorder and geometry edits retain photo and crop identity',()=>{
 const a={slot:original,item:{type:'photo',asset_id:'a'}},b={slot:original,item:{type:'photo',asset_id:'b'}}
 const layout={pages:[{items:[a,b]}]}
 const doc=newDocument(layout,{'0_0':{zoom:1.5,x:20,y:30},'0_1':{zoom:2,x:50,y:50}})
 const reordered=moveLayer(layout.pages[0].items,0,1)
 const moved=changeFrame(reordered,1,{...original,x:40})
 const revised=updateDocumentLayout(doc,{pages:[{items:moved}]})
 assert.equal(moved[1].item,a.item)
 assert.equal(revised.transforms['0_1'].zoom,1.5)
 assert.equal(revised.transforms['0_0'].zoom,2)
 assert.deepEqual(layout.pages[0].items,[a,b])
})

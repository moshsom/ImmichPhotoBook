import test from 'node:test'
import assert from 'node:assert/strict'
import {startDraft,openSavedBook} from '../src/utils/bookSession.js'

const memory=()=>{
  const m=new Map()
  return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)}
}
test('a newly generated book never inherits the open project, so auto-save cannot overwrite it',()=>{
  const s=memory()
  openSavedBook('old',{name:'Tuscany',album:{},profile:{},pages:[1],photo_transforms:{'0_0':{x:1}}},s)
  assert.equal(s.getItem('photobook_project_id'),'old')
  assert.equal(s.getItem('photobook_project_name'),'Tuscany')
  assert.ok(s.getItem('photobook_transforms'))
  startDraft({pages:[2]},{},null,s)
  assert.equal(s.getItem('photobook_project_id'),null)
  assert.equal(s.getItem('photobook_project_name'),null)
  assert.equal(s.getItem('photobook_transforms'),null)
  assert.deepEqual(JSON.parse(s.getItem('photobook_layout')).pages,[2])
})

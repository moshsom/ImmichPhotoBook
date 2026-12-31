import test from 'node:test'
import assert from 'node:assert/strict'
import {newCalendar, monthGrid, eventKey, fillCalendar} from '../src/utils/calendarStudio.js'
test('leap year and week starts are correct',()=>{
  assert.equal(monthGrid(2028,1,'sunday').filter(Boolean).length,29)
  assert.equal(monthGrid(2027,1,'monday').filter(Boolean).length,28)
  assert.equal(monthGrid(2027,0,'sunday').indexOf(1),5)
  assert.equal(monthGrid(2027,0,'monday').indexOf(1),4)
  assert.equal(monthGrid(2020,7).length,42)
  assert.equal(eventKey(2028,1,29),'2028-02-29')
})
test('autofill only fills empty months, preserving manual selections and unique photos',()=>{
  const d=newCalendar(2027)
  d.photos[4]='p0'
  const assets=Array.from({length:20},(_,i)=>({id:'p'+i,type:'IMAGE',localDateTime:'2026-01-'+String(i+1).padStart(2,'0')}))
  const filled=fillCalendar(d.photos,[...assets,assets[4],{id:'video',type:'VIDEO'}])
  assert.equal(filled[4],'p0')
  assert.equal(new Set(filled).size,12)
  assert.equal(d.photos.filter(Boolean).length,1)
  assert.ok(!filled.includes('video'))
})
test('autofill leaves excess months empty rather than repeating images',()=>{
  const d=newCalendar(2027)
  const result=fillCalendar(d.photos,[{id:'a',type:'IMAGE'}])
  assert.equal(result.filter(Boolean).length,1)
})

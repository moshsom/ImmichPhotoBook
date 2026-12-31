import test from 'node:test'
import assert from 'node:assert/strict'
import {getPageDims} from '../src/utils/pageGeometry.js'

test('custom page sizes use the resolved trim size instead of the 20x30 default',()=>{
  const [w,h]=getPageDims({page_size:'uuid',page_size_mm:[210,210],orientation:'landscape'})
  assert.equal(w,h)
  assert.ok(Math.abs(w-595.28)<.01)
  assert.deepEqual(getPageDims({page_size:'A4',page_size_mm:[1,1]}),[595,842])
  assert.deepEqual(getPageDims({page_size:'uuid'}),[566,850])
})

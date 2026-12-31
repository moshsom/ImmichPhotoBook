import test from 'node:test'
import assert from 'node:assert/strict'
import en from '../src/locales/en.js'
import it from '../src/locales/it.js'

const keys=(o,p='')=>Object.entries(o).flatMap(([k,v])=>v&&typeof v==='object'&&!Array.isArray(v)?keys(v,p+k+'.'):[p+k])
test('English and Italian define the same labels',()=>{
  assert.deepEqual(keys(en).sort(),keys(it).sort())
})

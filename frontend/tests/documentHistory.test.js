import test from 'node:test';
import assert from 'node:assert/strict';
import { clearCrop, historyReducer, newDocument, newHistory, remapPhotoTransforms, setCrop, updateDocumentLayout, HISTORY_LIMIT } from '../src/utils/documentHistory.js';

const photo = id => ({ slot: {}, item: { type: 'photo', asset_id: id } });
const page = (...items) => ({ items });
const a = photo('a'), b = photo('b'), c = photo('c');
const p1 = page(a, b), p2 = page(c);
const t1 = { x: 10, y: 20, zoom: 1 }, t2 = { x: 40, y: 50, zoom: 2 };
const edit = (state, update, at = 0, group = null) => historyReducer(state, { type: 'edit', update, at, group });

test('reordering and inserting pages preserves crop with the correct photo', () => {
  assert.deepEqual(remapPhotoTransforms([p1, p2], [p2, page(), p1], {'0_1':t1, '1_0':t2}), {'2_1':t1, '0_0':t2});
});

test('deleting a page drops its crops and shifts surviving crops', () => {
  assert.deepEqual(remapPhotoTransforms([p1, p2], [p2], {'0_1':t1, '1_0':t2}), {'0_0':t2});
});

test('swapping or deleting slots keeps the individual photo crop', () => {
  assert.deepEqual(remapPhotoTransforms([p1], [page(b,a)], {'0_0':t1,'0_1':t2}), {'0_1':t1,'0_0':t2});
  assert.deepEqual(remapPhotoTransforms([p1], [page(b,c)], {'0_0':t1,'0_1':t2}), {'0_0':t2});
});

test('multiple placements of the same asset retain separate crops', () => {
  const duplicate = photo('a');
  assert.deepEqual(remapPhotoTransforms([page(a,duplicate)], [page(duplicate,a)], {'0_0':t1,'0_1':t2}), {'0_1':t1,'0_0':t2});
});

test('undo and redo restore layout, crop and original crop together', () => {
  const initial = newDocument({pages:[p1,p2]}, {'0_1':t1}, {'0_1':t2});
  let h = edit(newHistory(initial), d => updateDocumentLayout(d, {pages:[p2,p1]}));
  assert.deepEqual(h.present.transforms, {'1_1':t1});
  assert.deepEqual(h.present.originalTransforms, {'1_1':t2});
  const changed = h.present;
  h = historyReducer(h, {type:'undo'});
  assert.equal(h.present, initial);
  h = historyReducer(h, {type:'redo'});
  assert.equal(h.present, changed);
});

test('rapid edits of same crop coalesce, new crop or later edit does not', () => {
  let h = newHistory(newDocument({pages:[p1]}));
  h = edit(h, d=>setCrop(d,'0_0',t1),1000,'crop:0_0');
  h = edit(h, d=>setCrop(d,'0_0',t2),1100,'crop:0_0');
  assert.equal(h.past.length,1);
  h = edit(h, d=>setCrop(d,'0_1',t1),1200,'crop:0_1');
  h = edit(h, d=>setCrop(d,'0_1',t2),1800,'crop:0_1');
  assert.equal(h.past.length,3);
});

test('reset and edits after undo clear redo; history remains bounded', () => {
  let h = newHistory();
  for(let i=0;i<HISTORY_LIMIT+10;i++) h=edit(h,d=>({...d,layout:{i}}),i);
  assert.equal(h.past.length,HISTORY_LIMIT);
  h=historyReducer(h,{type:'undo'});
  assert.equal(h.future.length,1);
  h=edit(h,d=>({...d,layout:{i:99}}),99);
  assert.equal(h.future.length,0);
  h=historyReducer(h,{type:'reset',document:newDocument({pages:[p1]})});
  assert.equal(h.past.length,0);
  assert.deepEqual(h.present.transforms,{});
});

test('replacing a photo can clear current and algorithm crop', () => {
  const doc = newDocument({pages:[p1]}, {'0_0':t1}, {'0_0':t2});
  assert.deepEqual(clearCrop(doc,'0_0').transforms,{});
  assert.deepEqual(clearCrop(doc,'0_0').originalTransforms,{});
  assert.deepEqual(doc.transforms,{'0_0':t1});
});

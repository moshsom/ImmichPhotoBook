// The editor's document and all crop state travel together. Undo snapshots
// hold immutable references rather than expensive deep copies of image data.
export const HISTORY_LIMIT = 50;
export const COALESCE_MS = 450;

export function newDocument(layout = null, transforms = {}, originalTransforms = transforms) {
  return { layout, transforms, originalTransforms };
}

export function newHistory(document = newDocument()) {
  return { past: [], present: document, future: [], group: null, at: 0 };
}

export function historyReducer(state, action) {
  switch (action.type) {
    case 'reset':
      return newHistory(action.document);
    case 'edit': {
      const document = action.update(state.present);
      if (document === state.present) return state;
      const grouped = !!action.group && state.group === action.group &&
        action.at >= state.at && action.at - state.at <= COALESCE_MS &&
        state.future.length === 0;
      return {
        past: grouped ? state.past : [...state.past, state.present].slice(-HISTORY_LIMIT),
        present: document,
        future: [],
        group: action.group || null,
        at: action.at,
      };
    }
    case 'undo': {
      if (!state.past.length) return state;
      return {
        past: state.past.slice(0, -1), present: state.past.at(-1),
        future: [state.present, ...state.future], group: null, at: 0,
      };
    }
    case 'redo': {
      if (!state.future.length) return state;
      return {
        past: [...state.past, state.present].slice(-HISTORY_LIMIT),
        present: state.future[0], future: state.future.slice(1), group: null, at: 0,
      };
    }
    default:
      return state;
  }
}

const assetId = item => item?.item?.type === 'photo' ? item.item.asset_id : null;

// Preserve crops for existing page/slot photos. Reordering pages follows the
// page reference; changing an individual page follows the photo reference or
// ID. New or removed photographs never inherit unrelated crops.
export function remapPhotoTransforms(oldPages = [], newPages = [], transforms = {}) {
  if (oldPages === newPages) return transforms;
  const oldPageIndices = new Map();
  oldPages.forEach((page, index) => {
    const indices = oldPageIndices.get(page) || [];
    indices.push(index);
    oldPageIndices.set(page, indices);
  });
  const usedPages = new Set();
  const matches = newPages.map(page => {
    const indices = oldPageIndices.get(page);
    if (!indices?.length) return -1;
    const index = indices.shift();
    usedPages.add(index);
    return index;
  });
  newPages.forEach((_, index) => {
    if (matches[index] < 0 && index < oldPages.length && !usedPages.has(index)) {
      matches[index] = index;
      usedPages.add(index);
    }
  });

  const result = {};
  newPages.forEach((page, pageIndex) => {
    const oldIndex = matches[pageIndex];
    if (oldIndex < 0) return;
    const oldItems = oldPages[oldIndex]?.items || [];
    const newItems = page?.items || [];
    const usedSlots = new Set();
    // First match exact item references even when the same asset occurs twice.
    const slotMatches = newItems.map(slot => {
      if (!assetId(slot)) return -1;
      const match = oldItems.findIndex((old, index) =>
        !usedSlots.has(index) && old?.item === slot.item);
      if (match >= 0) usedSlots.add(match);
      return match;
    });
    newItems.forEach((slot, index) => {
      const id = assetId(slot);
      if (!id || slotMatches[index] >= 0) return;
      let match = !usedSlots.has(index) && assetId(oldItems[index]) === id ? index : -1;
      if (match < 0) match = oldItems.findIndex((old, i) => !usedSlots.has(i) && assetId(old) === id);
      if (match >= 0) { usedSlots.add(match); slotMatches[index] = match; }
    });
    slotMatches.forEach((slotIndex, newSlotIndex) => {
      const oldKey = oldIndex + '_' + slotIndex;
      if (slotIndex >= 0 && Object.hasOwn(transforms, oldKey)) {
        result[pageIndex + '_' + newSlotIndex] = transforms[oldKey];
      }
    });
  });
  return result;
}

export function updateDocumentLayout(document, update) {
  const layout = typeof update === 'function' ? update(document.layout) : update;
  if (layout === document.layout) return document;
  return {
    layout,
    transforms: remapPhotoTransforms(document.layout?.pages, layout?.pages, document.transforms),
    originalTransforms: remapPhotoTransforms(document.layout?.pages, layout?.pages, document.originalTransforms),
  };
}

export function setCrop(document, key, transform) {
  const old = document.transforms[key];
  if (old && old.x === transform.x && old.y === transform.y && old.zoom === transform.zoom) return document;
  return { ...document, transforms: { ...document.transforms, [key]: transform } };
}

export function clearCrop(document, key) {
  const transforms = { ...document.transforms };
  const originalTransforms = { ...document.originalTransforms };
  delete transforms[key];
  delete originalTransforms[key];
  return { ...document, transforms, originalTransforms };
}

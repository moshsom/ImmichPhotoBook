import { useCallback, useReducer } from 'react';
import { historyReducer, newDocument, newHistory, updateDocumentLayout } from './documentHistory.js';

export function useDocumentHistory() {
  const [history, dispatch] = useReducer(historyReducer, undefined, () => newHistory());
  const editDocument = useCallback((update, group = null) => {
    dispatch({ type: 'edit', update, group, at: Date.now() });
  }, []);
  const setLayout = useCallback(update => {
    editDocument(document => updateDocumentLayout(document, update));
  }, [editDocument]);
  const resetDocument = useCallback((layout, transforms = {}) => {
    dispatch({ type: 'reset', document: newDocument(layout, transforms) });
  }, []);
  const undo = useCallback(() => dispatch({ type: 'undo' }), []);
  const redo = useCallback(() => dispatch({ type: 'redo' }), []);
  return {
    ...history.present, setLayout, editDocument, resetDocument, undo, redo,
    canUndo: history.past.length > 0, canRedo: history.future.length > 0,
  };
}

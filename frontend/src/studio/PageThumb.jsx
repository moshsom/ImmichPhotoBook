import { memo, useMemo } from 'react'
import { buildScene } from './scene'
import { measure } from './fonts'
import SceneView from './SceneView'

function PageThumb({ draft, index }) {
  const scene = useMemo(() => buildScene(draft, index, measure), [draft, index])
  return <SceneView scene={scene}/>
}
// Redraw only when something this page shows has changed.
const same = (a, b) => a.index === b.index && a.draft.pages[a.index] === b.draft.pages[b.index] &&
  Object.keys(b.draft).every(key => ['pages', 'pool', 'name', 'palette'].includes(key) || a.draft[key] === b.draft[key])
export default memo(PageThumb, same)

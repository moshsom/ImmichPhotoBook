import { createPortal } from 'react-dom'
import { useT } from '../../i18n.jsx'

/** Phone controls for moving and zooming one photo or map: big, and out of the way of the picture. */
export default function CropBar({ zoom, min = 0.1, max = 4, onZoom, onReset, onDone }) {
  const t = useT(), m = t.mobile
  return createPortal(
    <div className="crop-bar" role="group" aria-label={m.move}>
      <p>{m.cropHint}</p>
      <input type="range" aria-label={t.studio.zoom} min={Math.max(min, .5)} max={max} step={.02} value={zoom} onChange={e => onZoom(Number(e.target.value))}/>
      <div><button className="btn" onClick={onReset}>{m.reset}</button><button className="btn btn-primary" onClick={onDone}>{m.done}</button></div>
    </div>, document.body)
}

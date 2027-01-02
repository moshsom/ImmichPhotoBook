import { useMemo, useRef } from 'react'
import { buildScene } from './scene'
import { measure } from './fonts'
import SceneView, { framePath, placePhoto } from './SceneView'

const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
const spin = rot => rot ? `rotate(${rot.join(' ')})` : undefined

/** The page being edited. Photos, days, text and stickers can be tapped, dragged and reached by keyboard. */
export default function StudioCanvas({ draft, index, selected, onSelect, onPhoto, onExtra, label, labels }) {
  const svg = useRef(null), drag = useRef(null), touch = useRef(false)
  const scene = useMemo(() => buildScene(draft, index, measure), [draft, index])
  const photos = scene.nodes.filter(n => n.t === 'photo' && n.ref !== undefined)
  const point = e => { const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.current.getScreenCTM().inverse()); return [p.x, p.y] }

  // With a mouse, pressing selects and drags at once. With a finger, a tap selects and only then does dragging
  // move the item, so a swipe across a photo still turns the page.
  const start = (e, target, move, on) => {
    if (e.button) return
    if (e.pointerType !== 'mouse' && (!on || !e.isPrimary)) { drag.current = null; return }
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { from: point(e), move, moved: false, group: 'drag' + e.timeStamp }
    onSelect(target)
  }
  const onMove = e => {
    const d = drag.current
    if (!d?.move) return
    const [x, y] = point(e), dx = x - d.from[0], dy = y - d.from[1]
    if (!d.moved && Math.hypot(dx, dy) < scene.w * .008) return
    d.moved = true
    d.move(dx, dy, d.group)
  }
  const end = () => { drag.current = null }
  const tap = (e, target) => { e.stopPropagation(); if (touch.current) onSelect(target) }
  const grip = on => on ? { 'data-drag': '' } : {}
  const dragPhoto = node => {
    const at = placePhoto(node), a = -(node.rot?.[0] || 0) * Math.PI / 180
    const cx = (node.x + node.w / 2 - at.x) / at.w, cy = (node.y + node.h / 2 - at.y) / at.h
    return (dx, dy, group) => {
      const rx = dx * Math.cos(a) - dy * Math.sin(a), ry = dx * Math.sin(a) + dy * Math.cos(a)
      onPhoto(node.ref, { fx: clamp(cx - rx / at.w, node.w / 2 / at.w, 1 - node.w / 2 / at.w), fy: clamp(cy - ry / at.h, node.h / 2 / at.h, 1 - node.h / 2 / at.h) }, group)
    }
  }
  const dragExtra = extra => (dx, dy, group) => {
    const snap = v => Math.abs(v - .5) < .012 ? .5 : v
    onExtra(extra.id, { x: snap(clamp(extra.x + dx / scene.w, 0, 1)), y: clamp(extra.y + dy / scene.h, 0, 1) }, group)
  }
  const nudge = (e, act) => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
    if (step) { e.preventDefault(); act(step[0] * scene.w * (e.shiftKey ? .04 : .01), step[1] * scene.h * (e.shiftKey ? .04 : .01), 'nudge') }
  }
  const press = (e, target) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(target) } }
  const isPhoto = i => selected?.type === 'photo' && selected.i === i
  const extras = draft.pages[index].extras || []

  return (
    <SceneView scene={scene} big svgRef={svg} label={label} className="scene-edit" onPointerDownCapture={e => { touch.current = e.pointerType !== 'mouse' }} onPointerDown={() => { if (!touch.current) onSelect(null) }} onClick={e => tap(e, null)} onPointerMove={onMove} onPointerUp={end} onPointerCancel={end}
      style={{ aspectRatio: `${scene.w} / ${scene.h}`, '--ratio': scene.w / scene.h }}>
      {photos.map(node => (
        <path key={'p' + node.ref} d={framePath(node)} transform={spin(node.rot)} className={`hit grab${isPhoto(node.ref) ? ' on' : ''}`} tabIndex={0} role="button" aria-label={labels.photo(node.ref + 1)} aria-pressed={isPhoto(node.ref)}
          {...grip(isPhoto(node.ref) && node.id)} onClick={e => tap(e, { type: 'photo', i: node.ref })}
          onPointerDown={e => start(e, { type: 'photo', i: node.ref }, node.id ? dragPhoto(node) : null, isPhoto(node.ref))}
          onKeyDown={e => { press(e, { type: 'photo', i: node.ref }); if (node.id && isPhoto(node.ref)) nudge(e, dragPhoto(node)) }}/>
      ))}
      {scene.days.map(d => (
        <rect key={d.date} x={d.x} y={d.y} width={d.w} height={d.h} className={`hit${selected?.date === d.date ? ' on' : ''}`} tabIndex={0} role="button" aria-label={labels.day(d.date)}
          onClick={e => tap(e, { type: 'day', date: d.date })} onPointerDown={e => start(e, { type: 'day', date: d.date }, null)} onKeyDown={e => press(e, { type: 'day', date: d.date })}/>
      ))}
      {scene.extras.map((box, i) => {
        const target = { type: 'extra', id: box.id }, on = selected?.type === 'extra' && selected.id === box.id
        return <rect key={box.id} x={box.x} y={box.y} width={box.w} height={box.h} className={`hit grab${on ? ' on' : ''}`} tabIndex={0} role="button" aria-label={labels.extra} aria-pressed={on}
          transform={box.deg ? `rotate(${box.deg} ${box.x + box.w / 2} ${box.y + box.h / 2})` : undefined}
          {...grip(on)} onClick={e => tap(e, target)} onPointerDown={e => start(e, target, dragExtra(extras[i]), on)} onKeyDown={e => { press(e, target); if (on) nudge(e, dragExtra(extras[i])) }}/>
      })}
    </SceneView>
  )
}

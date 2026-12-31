import { memo, useId } from 'react'
import { family } from './fonts'

const src = (id, big) => `/api/thumb/${encodeURIComponent(id)}${big ? '?size=preview' : ''}`
const n = v => Math.round(v * 100) / 100
const turn = rot => rot ? `rotate(${rot[0]} ${n(rot[1])} ${n(rot[2])})` : undefined

/** Position of the whole photo behind its frame. The same rule is used in scene_pdf.py. */
export function placePhoto(node) {
  const ar = node.ar || 1.5, scale = Math.max(node.w / ar, node.h) * (node.zoom || 1), w = scale * ar, h = scale
  const clamp = (v, max) => Math.min(max, Math.max(0, v))
  return { x: node.x - clamp((node.fx ?? .5) * w - node.w / 2, w - node.w), y: node.y - clamp((node.fy ?? .42) * h - node.h / 2, h - node.h), w, h }
}
export const framePath = ({ x, y, w, h, shape, r = 0 }) => {
  if (shape === 'arch') { const a = w / 2; return `M${n(x)} ${n(y + h)}V${n(y + a)}A${n(a)} ${n(a)} 0 0 1 ${n(x + w)} ${n(y + a)}V${n(y + h)}Z` }
  const q = Math.min(r, w / 2, h / 2)
  return q ? `M${n(x + q)} ${n(y)}H${n(x + w - q)}A${n(q)} ${n(q)} 0 0 1 ${n(x + w)} ${n(y + q)}V${n(y + h - q)}A${n(q)} ${n(q)} 0 0 1 ${n(x + w - q)} ${n(y + h)}H${n(x + q)}A${n(q)} ${n(q)} 0 0 1 ${n(x)} ${n(y + h - q)}V${n(y + q)}A${n(q)} ${n(q)} 0 0 1 ${n(x + q)} ${n(y)}Z`
    : `M${n(x)} ${n(y)}H${n(x + w)}V${n(y + h)}H${n(x)}Z`
}

function Node({ node, id, big }) {
  if (node.t === 'rect') return <rect x={n(node.x)} y={n(node.y)} width={n(node.w)} height={n(node.h)} rx={node.r || undefined} fill={node.fill} stroke={node.stroke} strokeWidth={node.sw} opacity={node.opacity} transform={turn(node.rot)}/>
  if (node.t === 'path') return <path d={node.d} transform={`translate(${n(node.x)} ${n(node.y)}) scale(${node.flip ? -node.s : node.s} ${node.s}) rotate(${n(node.deg)})`} fill={node.fill || 'none'} stroke={node.stroke} strokeWidth={node.sw} strokeLinecap="round" strokeLinejoin="round" opacity={node.opacity}/>
  if (node.t === 'text') return <text x={n(node.x)} y={n(node.y)} fontSize={n(node.size)} fontFamily={family(node.font)} fill={node.fill} opacity={node.opacity} letterSpacing={node.spacing} transform={turn(node.rot)}>{node.text}</text>
  const at = node.id && placePhoto(node)
  return (
    <g transform={turn(node.rot)}>
      <path d={framePath(node)} fill={node.fill}/>
      {at && <><clipPath id={id}><path d={framePath(node)}/></clipPath>
        <image clipPath={`url(#${id})`} href={src(node.id, big)} x={n(at.x)} y={n(at.y)} width={n(at.w)} height={n(at.h)} preserveAspectRatio="xMidYMid slice"/></>}
    </g>
  )
}

/** Draws a scene. Children are drawn on top in page units and carry any controls. */
export default memo(function SceneView({ scene, big = false, label, children, svgRef, className = '', ...rest }) {
  const base = useId().replace(/:/g, '')
  return (
    <svg ref={svgRef} className={`scene ${className}`} viewBox={`0 0 ${scene.w} ${scene.h}`} role="img" aria-label={label} aria-hidden={label ? undefined : true} {...rest}>
      {scene.nodes.map((node, i) => <Node key={i} node={node} id={`${base}-${i}`} big={big}/>)}
      {children}
    </svg>
  )
})

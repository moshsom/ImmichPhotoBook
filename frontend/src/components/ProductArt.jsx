// Small CSS mock-ups of each product, filled with the person's own photos when available.
const src = id => `/api/thumb/${encodeURIComponent(id)}?size=preview`
const Photo = ({ id, className = '' }) => (
  <span className={`art-photo ${className}`}>{id && <img src={src(id)} alt="" loading="lazy" onError={e => { e.currentTarget.hidden = true }}/>}</span>
)

export default function ProductArt({ kind, photos = [] }) {
  const p = i => photos.length ? photos[i % photos.length] : null
  if (kind === 'book') return (
    <div className="art art-book" aria-hidden="true">
      <div className="art-page"><Photo id={p(0)}/></div>
      <div className="art-page art-page-grid"><Photo id={p(1)}/><Photo id={p(2)}/><Photo id={p(3)}/></div>
    </div>
  )
  if (kind === 'calendar') return (
    <div className="art art-calendar" aria-hidden="true">
      <Photo id={p(1)}/>
      <div className="art-days">{Array.from({ length: 28 }, (_, i) => <i key={i}/>)}</div>
    </div>
  )
  if (kind === 'card') return (
    <div className="art art-card" aria-hidden="true"><span className="art-card-back"/><div className="art-card-front"><Photo id={p(2)}/><i/><i/></div></div>
  )
  return (
    <div className="art art-prints" aria-hidden="true"><Photo id={p(0)}/><Photo id={p(3)}/><Photo id={p(1)}/></div>
  )
}

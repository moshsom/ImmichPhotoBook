import { useEffect, useState } from 'react'
import axios from 'axios'
import { useT } from '../i18n.jsx'
import './fine.css'

/** Settings: photos put aside with "Never use this photo", and the way back. */
export default function NeverUsed() {
  const t = useT().source
  const [ids, setIds] = useState([])
  const [failed, setFailed] = useState(false)
  useEffect(() => { axios.get('/api/never-use').then(r => setIds(r.data.ids)).catch(() => {}) }, [])
  const back = id => axios.post('/api/never-use', { id, never: false }).then(() => { setIds(list => list.filter(x => x !== id)); setFailed(false) }).catch(() => setFailed(true))
  if (!ids.length) return null
  return (
    <div className="card">
      <div className="card-title">{t.neverTitle}</div>
      <p className="text-xs text-muted">{t.neverText}</p>
      {failed && <p role="alert" className="form-error">{t.neverFailed}</p>}
      <div className="never-grid">{ids.slice().reverse().map(id => <button key={id} type="button" onClick={() => back(id)}><img src={`/api/thumb/${encodeURIComponent(id)}`} alt="" loading="lazy"/>{t.useAgain}</button>)}</div>
    </div>
  )
}

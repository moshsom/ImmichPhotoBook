import { useId, useState } from 'react'
import axios from 'axios'
import { useT } from '../i18n.jsx'
import { lookFromWords, normalizeLook } from './looks'
import './studio.css'

/** Words in, a complete look out. Uses the local AI model when there is one, otherwise matches the words. */
export default function LookPrompt({ kind, palette = [], disabled, onLook }) {
  const s = useT().studio, id = useId()
  const [words, setWords] = useState(''), [busy, setBusy] = useState(false), [note, setNote] = useState('')
  const create = async e => {
    e.preventDefault()
    const text = words.trim()
    if (!text || busy) return
    setBusy(true); setNote('')
    let look = null, failed = false
    try {
      const { data } = await axios.get('/api/ai/status')
      if (data.configured) look = normalizeLook((await axios.post('/api/ai/look', { prompt: text, kind, photo_colors: palette })).data)
    } catch { failed = true }
    look ||= lookFromWords(text)
    setBusy(false)
    setNote(!look ? failed ? s.aiFailed : s.noIdea : failed ? s.aiFallback : '')
    if (look) onLook(look)
  }
  return (
    <form className="ask" onSubmit={create}>
      <label htmlFor={id}>{s.describeLook}</label>
      <textarea id={id} rows={2} maxLength={500} placeholder={s.describeHint} value={words} disabled={disabled} onChange={e => setWords(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) create(e) }}/>
      <button className="btn btn-primary" disabled={disabled || busy || !words.trim()}>{busy ? <><span className="spinner"/>{s.creating}</> : s.createLook}</button>
      {note && <p role="status">{note}</p>}
    </form>
  )
}

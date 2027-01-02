import { useEffect, useRef } from 'react'
import './fine.css'

/** A panel over the page: centered on a computer, sliding up from the bottom on a phone. */
export default function Sheet({ title, done, onClose, children }) {
  const ref = useRef(null)
  useEffect(() => { const d = ref.current; if (!d.open) d.showModal(); return () => d.close() }, [])
  return (
    <dialog ref={ref} className="sheet" aria-label={title} onCancel={e => { e.preventDefault(); onClose() }} onClick={e => e.target === ref.current && onClose()}>
      <form onSubmit={e => { e.preventDefault(); onClose() }}>
        <header><h2>{title}</h2><button className="quiet strong">{done}</button></header>
        <div className="sheet-body">{children}</div>
      </form>
    </dialog>
  )
}

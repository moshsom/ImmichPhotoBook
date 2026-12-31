/**
 * Password screen, shown only when the backend sets PHOTOBOOK_TOKEN.
 */
import { useState, useEffect } from 'react'
import axios from 'axios'
import { useT } from '../i18n.jsx'

export default function LoginGate({ children }) {
  const t = useT().login
  const [status, setStatus] = useState('checking') // checking | ok | login
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    axios.get('/api/auth/status')
      .then(r => {
        if (!r.data.enabled) { setStatus('ok'); return }
        // A lightweight call tells whether the saved session is still valid.
        axios.get('/api/profiles')
          .then(() => setStatus('ok'))
          .catch(e => setStatus(e.response?.status === 401 ? 'login' : 'ok'))
      })
      .catch(() => setStatus('ok'))
  }, [])

  const handleLogin = async e => {
    e.preventDefault()
    if (!password.trim()) return
    setLoading(true); setError('')
    try {
      const r = await axios.post('/api/auth/login', { password })
      axios.defaults.headers.common['Authorization'] = `Bearer ${r.data.token}`
      setStatus('ok')
    } catch (err) {
      const code = err.response?.status
      setError(code === 401 ? t.wrong : code === 429 ? t.wait : t.error)
    } finally {
      setLoading(false)
    }
  }

  if (status === 'ok') return children
  if (status === 'checking') return <div className="login"><span className="spinner"/></div>
  return (
    <main className="login">
      <form onSubmit={handleLogin}>
        <h1>{t.title}</h1>
        <p>{t.intro}</p>
        <label className="form-label" htmlFor="password">{t.password}</label>
        <input id="password" className="form-input" type="password" autoComplete="current-password" autoFocus
          value={password} onChange={e => setPassword(e.target.value)}
          aria-invalid={!!error} aria-describedby={error ? 'login-error' : undefined}/>
        {error && <p id="login-error" role="alert" className="error">{error}</p>}
        <button className="btn btn-primary btn-lg" disabled={loading || !password.trim()}>{loading ? t.busy : t.submit}</button>
      </form>
    </main>
  )
}

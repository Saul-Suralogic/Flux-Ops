import React, { useState, useEffect, useRef } from 'react'

export default function Login({ onSuccess }: { onSuccess: (user: any) => void }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const userRef = useRef<HTMLInputElement | null>(null)
  const passRef = useRef<HTMLInputElement | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    // focus username on mount
    try { userRef.current && userRef.current.focus() } catch (e) {}
  }, [])

  const submit = async (e?: React.FormEvent) => {
    e && e.preventDefault()
    if (!username || !password) {
      setError('Usuario y contraseña requeridos')
      return
    }
    setLoading(true)
    try {
      const res = await (window as any).api.login(username, password)
      if (res && res.success) {
        onSuccess(res.user)
        setError(null)
      } else {
        setError('Credenciales inválidas')
        // clear password and focus username for retry
        setPassword('')
        try { userRef.current && userRef.current.focus() } catch (e) {}
      }
    } catch (err) {
        console.error('login error', err)
        setError('Error al autenticarse')
        setPassword('')
        try { userRef.current && userRef.current.focus() } catch (e) {}
    } finally { setLoading(false) }
  }

  return (
    <div className="login-page">
      <div
        className="login-backdrop"
        aria-hidden
        style={{
          backgroundImage: `url('/brand/Logo.png')`,
          backgroundSize: 'cover',
          backgroundRepeat: 'no-repeat',
          backgroundPosition: 'center',
          opacity: 0.06,
        }}
      />
      <form onSubmit={submit} className="login-card">
        <h3 className="login-title">Iniciar sesión</h3>
        <div className="field">
          <input ref={userRef} className="form-input" placeholder="Usuario" value={username} onChange={(e) => setUsername(e.target.value)} />
        </div>
        <div className="field">
          <input ref={passRef} className="form-input" placeholder="Contraseña" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        {error && <div className="form-error">{error}</div>}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button type="submit" disabled={loading} className="btn primary">{loading ? 'Entrando...' : 'Entrar'}</button>
        </div>
      </form>
    </div>
  )
}

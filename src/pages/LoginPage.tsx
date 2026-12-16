import { useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router'
import { useAuth } from '../auth/AuthContext'
import { errorMessage } from '../api/errors'
import { validateLogin } from '../validation'
import { Alert, Field } from '../components/ui'

export function LoginPage() {
  const { token, login } = useAuth()
  const navigate = useNavigate()
  const [nickname, setNickname] = useState('')
  const [password, setPassword] = useState('')
  const [errors, setErrors] = useState<ReturnType<typeof validateLogin>>({})
  const [apiError, setApiError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  if (token) return <Navigate to="/documents" replace />

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setApiError(null)
    const v = validateLogin(nickname, password)
    setErrors(v)
    if (Object.keys(v).length > 0) return
    setBusy(true)
    try {
      await login(nickname, password)
      navigate('/documents', { replace: true })
    } catch (err) {
      setApiError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card card-narrow">
      <h1>Entrar</h1>
      <form onSubmit={onSubmit} noValidate>
        {apiError && <Alert>{apiError}</Alert>}
        <Field
          label="Apelido"
          autoComplete="username"
          value={nickname}
          onChange={(e) => setNickname(e.target.value)}
          error={errors.nickname}
        />
        <Field
          label="Senha"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={errors.password}
        />
        <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
          {busy ? 'Entrando…' : 'Entrar'}
        </button>
      </form>
      <p className="links">
        <Link to="/register">Criar conta</Link>
        <Link to="/recover">Esqueci minha senha</Link>
      </p>
    </section>
  )
}

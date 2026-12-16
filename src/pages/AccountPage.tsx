import { useState, type FormEvent } from 'react'
import { api } from '../api/endpoints'
import { errorMessage } from '../api/errors'
import { Alert, Field, SecretBox } from '../components/ui'

function ChangePassword() {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [fieldError, setFieldError] = useState<string | null>(null)
  const [ok, setOk] = useState(false)
  const [busy, setBusy] = useState(false)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setOk(false)
    if (next.length < 8 || next.length > 128) {
      setFieldError('A nova senha deve ter entre 8 e 128 caracteres.')
      return
    }
    setFieldError(null)
    setBusy(true)
    try {
      await api.changePassword({ current_password: current, new_password: next })
      setOk(true)
      setCurrent('')
      setNext('')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card">
      <h2>Alterar senha</h2>
      <form onSubmit={onSubmit} noValidate>
        {error && <Alert>{error}</Alert>}
        {ok && (
          <Alert kind="success">
            Senha alterada. Suas outras sessões foram encerradas.
          </Alert>
        )}
        <Field
          label="Senha atual"
          type="password"
          autoComplete="current-password"
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
        />
        <Field
          label="Nova senha"
          type="password"
          autoComplete="new-password"
          value={next}
          onChange={(e) => setNext(e.target.value)}
          error={fieldError}
          hint="Mínimo de 8 caracteres."
        />
        <button type="submit" className="btn btn-primary" disabled={busy || !current}>
          {busy ? 'Salvando…' : 'Alterar senha'}
        </button>
      </form>
    </section>
  )
}

function NewRecoveryKey() {
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [key, setKey] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setBusy(true)
    try {
      const res = await api.createRecoveryKey(password)
      setKey(res.recovery_key)
      setPassword('')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card">
      <h2>Chave de recuperação</h2>
      <p className="muted">
        Gerar uma nova chave invalida a anterior. Confirme sua senha para continuar.
      </p>
      <form onSubmit={onSubmit} noValidate>
        {error && <Alert>{error}</Alert>}
        <Field
          label="Senha"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <button type="submit" className="btn" disabled={busy || !password}>
          {busy ? 'Gerando…' : 'Gerar nova chave'}
        </button>
      </form>
      {key && (
        <>
          <Alert kind="warning">
            Guarde esta chave em local seguro. Ela é exibida apenas uma vez.
          </Alert>
          <SecretBox label="Nova chave de recuperação" value={key} />
        </>
      )}
    </section>
  )
}

export function AccountPage() {
  return (
    <>
      <h1>Conta</h1>
      <div className="grid-2">
        <ChangePassword />
        <NewRecoveryKey />
      </div>
    </>
  )
}

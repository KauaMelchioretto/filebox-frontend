import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { api } from '../api/endpoints'
import { errorMessage } from '../api/errors'
import { NICKNAME_PATTERN } from '../format'
import { Alert, Field, SecretBox } from '../components/ui'

export function RecoverPage() {
  const [nickname, setNickname] = useState('')
  const [key, setKey] = useState('')
  const [password, setPassword] = useState('')
  const [errors, setErrors] = useState<{
    nickname?: string
    key?: string
    password?: string
  }>({})
  const [apiError, setApiError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [newKey, setNewKey] = useState<string | null>(null)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setApiError(null)
    const v: typeof errors = {}
    if (!NICKNAME_PATTERN.test(nickname)) v.nickname = 'Apelido inválido.'
    if (!key.trim()) v.key = 'Informe a chave de recuperação.'
    if (password.length < 8 || password.length > 128) {
      v.password = 'A nova senha deve ter entre 8 e 128 caracteres.'
    }
    setErrors(v)
    if (Object.keys(v).length > 0) return
    setBusy(true)
    try {
      const res = await api.recover({
        nickname,
        recovery_key: key.trim(),
        new_password: password,
      })
      setNewKey(res.recovery_key)
      setPassword('')
    } catch (err) {
      setApiError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  if (newKey) {
    return (
      <section className="card card-narrow">
        <h1>Senha redefinida</h1>
        <Alert kind="warning">
          A chave de recuperação anterior deixou de funcionar. Guarde esta nova chave em
          local seguro: ela é exibida apenas uma vez.
        </Alert>
        <SecretBox label="Nova chave de recuperação" value={newKey} />
        <p className="muted">
          Se a verificação em duas etapas estiver ativa, ela continua valendo e o login
          pedirá o código.
        </p>
        <p>
          <Link className="btn btn-primary" to="/login">
            Ir para o login
          </Link>
        </p>
      </section>
    )
  }

  return (
    <section className="card card-narrow">
      <h1>Recuperar acesso</h1>
      <p className="muted">
        Use a chave que o Filebox mostrou no cadastro. Os códigos de reserva do
        autenticador não redefinem a senha.
      </p>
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
          label="Chave de recuperação"
          autoComplete="off"
          spellCheck={false}
          value={key}
          onChange={(e) => setKey(e.target.value)}
          error={errors.key}
          hint="Aceita maiúsculas ou minúsculas, com ou sem hífens"
        />
        <Field
          label="Nova senha"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={errors.password}
          hint="Mínimo de 8 caracteres"
        />
        <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
          {busy ? 'Redefinindo…' : 'Redefinir senha'}
        </button>
      </form>
      <p className="links">
        <Link to="/login">Voltar ao login</Link>
      </p>
    </section>
  )
}

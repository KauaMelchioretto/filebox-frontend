import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { useSession } from '../auth/AuthContext'
import type { LoginState } from '../auth/returnPath'
import { useMounted } from '../auth/useMounted'
import { api } from '../api/endpoints'
import { errorMessage } from '../api/errors'
import { NICKNAME_PATTERN } from '../format'
import { EnrollmentWizard } from '../mfa/EnrollmentWizard'
import { Alert, Field, SecretBox } from '../components/ui'

export function RegisterPage() {
  const navigate = useNavigate()
  const { completeLogin, lockNavigation } = useSession()
  const mounted = useMounted()
  const [nickname, setNickname] = useState('')
  const [password, setPassword] = useState('')
  const [invite, setInvite] = useState('')
  const [errors, setErrors] = useState<{ nickname?: string; password?: string }>({})
  const [apiError, setApiError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [recoveryKey, setRecoveryKey] = useState<string | null>(null)
  const [challenge, setChallenge] = useState<string | null>(null)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setApiError(null)
    const v: typeof errors = {}
    if (!NICKNAME_PATTERN.test(nickname)) {
      v.nickname =
        'Use de 3 a 32 caracteres: letras, números, ponto, hífen ou sublinhado.'
    }
    if (password.length < 8 || password.length > 128) {
      v.password = 'A senha deve ter entre 8 e 128 caracteres.'
    }
    setErrors(v)
    if (Object.keys(v).length > 0) return
    setBusy(true)
    try {
      const res = await api.register({
        nickname,
        password,
        invite_code: invite.trim() || undefined,
      })
      if (res.status === 'enrollment_required') setChallenge(res.challenge_token ?? null)
      setRecoveryKey(res.recovery_key)
      setPassword('')
    } catch (err) {
      setApiError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  if (recoveryKey) {
    return (
      <section className="card card-narrow">
        <h1>Conta criada</h1>
        <Alert kind="warning">
          Guarde esta chave de recuperação em um local seguro. Ela é exibida apenas uma
          vez e é a única forma de recuperar o acesso aos seus documentos se você esquecer
          a senha.
        </Alert>
        <SecretBox label="Chave de recuperação" value={recoveryKey} />
        {challenge ? (
          <>
            <p className="muted">
              Agora vincule um autenticador à conta. No fim, você receberá códigos de
              reserva. Eles substituem o autenticador e não redefinem a senha.
            </p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setRecoveryKey(null)}
            >
              Guardei a chave, continuar
            </button>
          </>
        ) : (
          <p>
            <Link className="btn btn-primary" to="/login">
              Ir para o login
            </Link>
          </p>
        )}
      </section>
    )
  }

  if (challenge) {
    return (
      <section className="card card-narrow">
        <h1>Configure a verificação em duas etapas</h1>
        <p className="muted">
          Falta este passo para entrar no Filebox. Se sair agora, continue depois com seu
          apelido e senha.
        </p>
        <EnrollmentWizard
          challengeToken={challenge}
          cancelLabel="Continuar depois"
          onActivated={completeLogin}
          onDone={() => navigate('/documents', { replace: true })}
          onCancel={() => navigate('/login', { replace: true })}
          onExpired={(notice) => {
            if (!mounted.current) return
            navigate('/login', { replace: true, state: { notice } satisfies LoginState })
          }}
          onLockChange={lockNavigation}
        />
      </section>
    )
  }

  return (
    <section className="card card-narrow">
      <h1>Criar conta</h1>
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
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={errors.password}
          hint="Mínimo de 8 caracteres"
        />
        <Field
          label="Código de convite"
          autoComplete="off"
          value={invite}
          onChange={(e) => setInvite(e.target.value)}
        />
        <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
          {busy ? 'Criando…' : 'Criar conta'}
        </button>
      </form>
      <p className="links">
        <Link to="/login">Já tenho conta</Link>
      </p>
    </section>
  )
}

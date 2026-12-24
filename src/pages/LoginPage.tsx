import { useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router'
import { useAuth, useSession } from '../auth/AuthContext'
import { useMounted } from '../auth/useMounted'
import { returnPath, type LoginNotice, type LoginState } from '../auth/returnPath'
import { errorMessage } from '../api/errors'
import type { LoginChallenge } from '../api/types'
import { EnrollmentWizard } from '../mfa/EnrollmentWizard'
import { VerifyStep } from '../mfa/VerifyStep'
import { validateLogin } from '../validation'
import { Alert, Field } from '../components/ui'

const NOTICES: Record<LoginNotice, string> = {
  interrupted: 'A segunda etapa foi interrompida. Entre de novo com sua senha.',
  expired: 'O tempo da segunda etapa acabou. Entre de novo com sua senha.',
  uncertain:
    'A ativação pode ter sido concluída. Entre com sua senha. Se pedirmos um código, use o do autenticador e depois gere novos códigos de reserva em Conta.',
}

/** O desafio fica só aqui, na memória. */
type Step =
  | { kind: 'password' }
  | { kind: 'verify' | 'enroll'; challenge: LoginChallenge }
  | { kind: 'backup-used'; remaining?: number }

function remainingText(remaining: number | undefined): string {
  if (remaining === undefined) return ''
  if (remaining === 0) return 'Não resta nenhum código de reserva.'
  if (remaining === 1) return 'Resta 1 código de reserva.'
  return `Restam ${remaining} códigos de reserva.`
}

export function LoginPage() {
  const { token, login } = useAuth()
  const { completeLogin, lockNavigation } = useSession()
  const mounted = useMounted()
  const navigate = useNavigate()
  const { state } = useLocation() as { state: LoginState | null }
  const destination = returnPath(state)
  const [step, setStep] = useState<Step>({ kind: 'password' })
  const [notice, setNotice] = useState<LoginNotice | undefined>(state?.notice)
  const [nickname, setNickname] = useState('')
  const [password, setPassword] = useState('')
  const [errors, setErrors] = useState<ReturnType<typeof validateLogin>>({})
  const [apiError, setApiError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  if (token && (step.kind === 'password' || step.kind === 'verify')) {
    return <Navigate to={destination} replace />
  }

  // Quem sai no aviso do código de reserva continua nesta mesma tela.
  if (!token && step.kind === 'backup-used') {
    setStep({ kind: 'password' })
    setNickname('')
  }

  /** Deixa no histórico só o motivo, para explicar uma recarga no meio da etapa. */
  function remember(pending?: LoginNotice) {
    // A resposta pode chegar depois de a pessoa ir para outra tela.
    if (!mounted.current) return
    navigate('/login', { replace: true, state: { from: state?.from, notice: pending } })
  }

  function backToPassword(reason?: LoginNotice) {
    setStep({ kind: 'password' })
    setNotice(reason)
    remember()
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setApiError(null)
    setNotice(undefined)
    const v = validateLogin(nickname, password)
    setErrors(v)
    if (Object.keys(v).length > 0) return
    setBusy(true)
    try {
      const outcome = await login(nickname, password)
      if (outcome.status !== 'authenticated') {
        setPassword('')
        setStep({
          kind: outcome.status === 'mfa_required' ? 'verify' : 'enroll',
          challenge: outcome,
        })
        remember('interrupted')
      }
    } catch (err) {
      setApiError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  if (step.kind === 'verify') {
    return (
      <section className="card card-narrow">
        <h1>Verificação em duas etapas</h1>
        <VerifyStep
          challenge={step.challenge}
          onVerified={(result) => {
            completeLogin(result.access_token)
            if (result.recovery_code_used) {
              setStep({ kind: 'backup-used', remaining: result.recovery_codes_remaining })
            }
          }}
          onExpired={() => backToPassword('expired')}
          onBack={() => backToPassword()}
        />
      </section>
    )
  }

  if (step.kind === 'enroll') {
    return (
      <section className="card card-narrow">
        <h1>Configure a verificação em duas etapas</h1>
        <p className="muted">
          Esta conta precisa de um autenticador para entrar no Filebox. Se sair agora,
          continue depois com seu apelido e senha.
        </p>
        <EnrollmentWizard
          challengeToken={step.challenge.challenge_token}
          cancelLabel="Continuar depois"
          onActivated={completeLogin}
          onDone={() => navigate(destination, { replace: true })}
          onCancel={() => backToPassword()}
          onExpired={backToPassword}
          onLockChange={lockNavigation}
        />
      </section>
    )
  }

  if (step.kind === 'backup-used') {
    return (
      <section className="card card-narrow">
        <h1>Você usou um código de reserva</h1>
        <Alert kind="warning">
          Esse código não funciona mais. {remainingText(step.remaining)}
        </Alert>
        <p className="muted">
          Se você perdeu o celular ou trocou de aparelho, troque o autenticador agora.
        </p>
        <div className="mfa-actions">
          <button
            type="button"
            className="btn btn-primary"
            autoFocus
            onClick={() => navigate('/account', { replace: true })}
          >
            Trocar autenticador
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => navigate(destination, { replace: true })}
          >
            Continuar
          </button>
        </div>
      </section>
    )
  }

  return (
    <section className="card card-narrow">
      <h1>Entrar</h1>
      <form onSubmit={onSubmit} noValidate>
        {notice && <Alert kind="warning">{NOTICES[notice]}</Alert>}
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
          autoFocus={notice !== undefined && nickname !== ''}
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

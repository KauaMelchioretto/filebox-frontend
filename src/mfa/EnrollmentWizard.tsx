import { useEffect, useRef, useState, type FormEvent } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { holdUnauthorized } from '../api/client'
import { api } from '../api/endpoints'
import { ApiError, errorMessage } from '../api/errors'
import type { MfaEnrollment } from '../api/types'
import { Alert, SecretBox } from '../components/ui'
import { BackupCodes } from './BackupCodes'
import { ConfirmForm } from './ConfirmForm'
import { hasCode } from './errors'
import { SecondFactorField } from './SecondFactorField'
import { useExpiry } from './useExpiry'
import { useSecondFactor } from './useSecondFactor'

const EXPIRED =
  'O tempo acabou ou houve erros demais. Gere outro QR code e apague a entrada anterior do autenticador.'

const UNCERTAIN =
  'A ativação pode ter sido concluída. Não apague a entrada do autenticador. ' +
  'Saia e entre de novo com sua senha. Se pedirmos um código, use o do autenticador ' +
  'e gere novos códigos de reserva em Conta.'

const LOST_RESPONSE =
  'Não recebemos a resposta do servidor. A ativação pode ter sido concluída. ' +
  'Espere o próximo código e tente de novo. Se voltar à tela de login, entre com a senha ' +
  'e o código do autenticador e gere novos códigos de reserva em Conta.'

/** `uncertain`: uma resposta se perdeu e o fator pode já estar ativo. */
export type ExpiryReason = 'expired' | 'uncertain'

interface Props {
  /** Desafio do login ou do cadastro. Sem ele, usa a sessão e confirma a senha. */
  challengeToken?: string
  /** Troca um autenticador já ativo. */
  replacing?: boolean
  cancelLabel?: string
  /** O fator está ativo e este é o token da nova sessão. Os códigos ainda serão exibidos. */
  onActivated: (token: string) => void
  /** Os códigos de reserva foram guardados. */
  onDone: () => void
  onCancel: () => void
  /** O desafio não vale mais: é preciso voltar à senha. */
  onExpired?: (reason: ExpiryReason) => void
  /** Enquanto `true`, sair perderia a resposta da ativação ou os códigos. */
  onLockChange?: (locked: boolean) => void
}

type Step =
  | { kind: 'start'; notice?: string }
  | { kind: 'scan'; enrollment: MfaEnrollment }
  | { kind: 'codes'; codes: string[]; account: string }

const HEADINGS: Record<Step['kind'], string> = {
  start: 'Prepare seu autenticador',
  scan: 'Vincule sua conta',
  codes: 'Guarde os códigos de reserva',
}

/** Vincula um autenticador. O segredo e os códigos vivem só no estado deste componente. */
export function EnrollmentWizard({
  challengeToken,
  replacing = false,
  cancelLabel = 'Cancelar',
  onActivated,
  onDone,
  onCancel,
  onExpired,
  onLockChange,
}: Props) {
  const [step, setStep] = useState<Step>({ kind: 'start' })
  const heading = useRef<HTMLHeadingElement>(null)
  // Dentro de um diálogo, o foco inicial é dele.
  const announced = useRef<Step['kind'] | null>(challengeToken ? null : 'start')
  const Heading = challengeToken ? 'h2' : 'h3'

  useEffect(() => {
    if (announced.current === step.kind) return
    announced.current = step.kind
    heading.current?.focus()
  }, [step.kind])

  useEffect(() => () => onLockChange?.(false), [onLockChange])

  async function start(password: string, code?: string) {
    try {
      const enrollment = await api.startMfaEnrollment(
        challengeToken ? { challenge_token: challengeToken } : { password, code },
      )
      setStep({ kind: 'scan', enrollment })
    } catch (err) {
      if (challengeToken && onExpired) {
        if (hasCode(err, 'challenge_expired')) return onExpired('expired')
        if (hasCode(err, 'mfa_already_enabled')) return onExpired('uncertain')
      }
      throw err
    }
  }

  return (
    <div className="mfa-wizard">
      <Heading ref={heading} tabIndex={-1} className="mfa-title">
        {HEADINGS[step.kind]}
      </Heading>
      {step.kind === 'start' && (
        <>
          {step.notice ? (
            <Alert kind="warning">{step.notice}</Alert>
          ) : (
            <p className="muted">
              Você vai precisar de um aplicativo autenticador no celular, como Google
              Authenticator, Microsoft Authenticator ou Senhas da Apple.
              {replacing &&
                ' O autenticador atual continua valendo até você confirmar o novo.'}
            </p>
          )}
          {challengeToken ? (
            <ChallengeStart
              label={step.notice ? 'Gerar outro QR code' : 'Mostrar QR code'}
              cancelLabel={cancelLabel}
              onStart={() => start('')}
              onCancel={onCancel}
            />
          ) : (
            <ConfirmForm
              needsCode={replacing}
              codeOptional
              dialogFocus
              submitLabel={step.notice ? 'Gerar outro QR code' : 'Continuar'}
              busyLabel="Gerando…"
              onSubmit={start}
              onCancel={onCancel}
            />
          )}
        </>
      )}
      {step.kind === 'scan' && (
        <ScanStep
          key={step.enrollment.enrollment_id}
          enrollment={step.enrollment}
          challengeToken={challengeToken}
          cancelLabel={cancelLabel}
          onCancel={onCancel}
          onLockChange={onLockChange}
          onActivated={(token, codes) => {
            onActivated(token)
            setStep({ kind: 'codes', codes, account: step.enrollment.account })
          }}
          onExpired={(reason) => {
            if (reason === 'expired') setStep({ kind: 'start', notice: EXPIRED })
            else if (onExpired) onExpired(reason)
            else setStep({ kind: 'start', notice: UNCERTAIN })
          }}
        />
      )}
      {step.kind === 'codes' && (
        <BackupCodes
          codes={step.codes}
          account={step.account}
          onDone={() => {
            onLockChange?.(false)
            onDone()
          }}
        />
      )}
    </div>
  )
}

function ChallengeStart({
  label,
  cancelLabel,
  onStart,
  onCancel,
}: {
  label: string
  cancelLabel: string
  onStart: () => Promise<void>
  onCancel: () => void
}) {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setBusy(true)
    try {
      await onStart()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit}>
      {error && <Alert>{error}</Alert>}
      <div className="mfa-actions">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? 'Gerando…' : label}
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          onClick={onCancel}
          disabled={busy}
        >
          {cancelLabel}
        </button>
      </div>
    </form>
  )
}

function ScanStep({
  enrollment,
  challengeToken,
  cancelLabel,
  onCancel,
  onActivated,
  onExpired,
  onLockChange,
}: {
  enrollment: MfaEnrollment
  challengeToken?: string
  cancelLabel: string
  onCancel: () => void
  onActivated: (token: string, codes: string[]) => void
  onExpired: (reason: ExpiryReason) => void
  onLockChange?: (locked: boolean) => void
}) {
  const factor = useSecondFactor()
  const [revealed, setRevealed] = useState(false)
  const [uncertain, setUncertain] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const expire = () => onExpired(uncertain ? 'uncertain' : 'expired')
  useExpiry(enrollment.expires_in, busy, expire)

  async function confirm(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (!factor.validate()) return
    setBusy(true)
    onLockChange?.(true)
    try {
      await holdUnauthorized(async () => {
        const result = await api.confirmMfaEnrollment({
          challenge_token: challengeToken,
          enrollment_id: enrollment.enrollment_id,
          code: factor.code,
        })
        onActivated(result.access_token, result.recovery_codes)
      })
    } catch (err) {
      setBusy(false)
      onLockChange?.(false)
      if (hasCode(err, 'mfa_already_enabled')) return onExpired('uncertain')
      if (hasCode(err, 'challenge_expired')) return expire()
      const lost =
        err instanceof ApiError && (err.status === 0 || err.code === 'internal')
      if (lost) setUncertain(true)
      setError(lost ? LOST_RESPONSE : errorMessage(err))
      factor.focus()
    }
  }

  return (
    <form onSubmit={confirm} noValidate>
      <p className="muted">
        No autenticador, adicione uma conta e leia o QR code. Depois digite o código de
        seis dígitos que aparecer.
      </p>
      <div className="mfa-qr">
        <QRCodeSVG
          value={enrollment.otpauth_uri}
          size={192}
          marginSize={4}
          title="QR code para o autenticador"
        />
        <dl className="mfa-facts">
          <div>
            <dt>Emissor</dt>
            <dd>{enrollment.issuer}</dd>
          </div>
          <div>
            <dt>Conta</dt>
            <dd>{enrollment.account}</dd>
          </div>
        </dl>
      </div>
      <button
        type="button"
        className="mfa-link mfa-reveal"
        aria-expanded={revealed}
        onClick={() => setRevealed(!revealed)}
      >
        {revealed ? 'Ocultar a chave' : 'Não consigo ler o QR code: mostrar a chave'}
      </button>
      {revealed && (
        <SecretBox label="Chave para digitar no autenticador" value={enrollment.secret} />
      )}
      {error && <Alert>{error}</Alert>}
      <SecondFactorField factor={factor} totpOnly />
      <div className="mfa-actions">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? 'Ativando…' : 'Ativar'}
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          onClick={onCancel}
          disabled={busy}
        >
          {cancelLabel}
        </button>
      </div>
    </form>
  )
}

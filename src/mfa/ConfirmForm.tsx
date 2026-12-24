import { useId, useState, type FormEvent } from 'react'
import { Alert, Field } from '../components/ui'
import { confirmationMessage, hasCode } from './errors'
import { SecondFactorField } from './SecondFactorField'
import { useSecondFactor } from './useSecondFactor'

interface Props {
  /** A conta tem fator ativo. */
  needsCode: boolean
  /** O servidor dispensa o código logo após um login com código de reserva. */
  codeOptional?: boolean
  submitLabel: string
  busyLabel: string
  submitClass?: string
  /** Foco inicial quando o formulário abre junto com um diálogo. */
  dialogFocus?: boolean
  onSubmit: (password: string, code?: string) => Promise<void>
  onCancel?: () => void
  /** Com um pedido em curso, fechar esconderia o resultado. */
  onBusyChange?: (busy: boolean) => void
}

/** Confirma a senha e, com o fator ativo, um código, antes de uma ação sensível. */
export function ConfirmForm({
  needsCode,
  codeOptional = false,
  submitLabel,
  busyLabel,
  submitClass = 'btn btn-primary',
  dialogFocus,
  onSubmit,
  onCancel,
  onBusyChange,
}: Props) {
  const passwordId = useId()
  const factor = useSecondFactor()
  const [password, setPassword] = useState('')
  const [codeAsked, setCodeAsked] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const withCode = needsCode || codeAsked
  const optional = codeOptional && !codeAsked

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (withCode && !factor.validate(optional)) return
    setBusy(true)
    onBusyChange?.(true)
    try {
      await onSubmit(password, (withCode && factor.code.trim()) || undefined)
      setPassword('')
      factor.reset()
    } catch (err) {
      setError(confirmationMessage(err))
      if (hasCode(err, 'mfa_code_required')) setCodeAsked(true)
      if (withCode && !hasCode(err, 'invalid_credentials')) factor.focus()
      else document.getElementById(passwordId)?.focus()
    } finally {
      setBusy(false)
      onBusyChange?.(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate>
      {error && <Alert>{error}</Alert>}
      <Field
        id={passwordId}
        label="Senha"
        type="password"
        autoComplete="current-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        data-autofocus={dialogFocus || undefined}
      />
      {withCode && (
        <SecondFactorField
          factor={factor}
          autoFocus={codeAsked}
          hint={
            optional
              ? 'Pode ficar vazio se você acabou de entrar com um código de reserva'
              : undefined
          }
        />
      )}
      <div className="mfa-actions">
        <button type="submit" className={submitClass} disabled={busy || !password}>
          {busy ? busyLabel : submitLabel}
        </button>
        {onCancel && (
          <button
            type="button"
            className="btn btn-ghost"
            onClick={onCancel}
            disabled={busy}
          >
            Cancelar
          </button>
        )}
      </div>
    </form>
  )
}

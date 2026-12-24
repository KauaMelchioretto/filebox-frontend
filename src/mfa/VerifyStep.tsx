import { useState, type FormEvent } from 'react'
import { api } from '../api/endpoints'
import { errorMessage } from '../api/errors'
import type { LoginChallenge, MfaVerified } from '../api/types'
import { Alert } from '../components/ui'
import { hasCode } from './errors'
import { SecondFactorField } from './SecondFactorField'
import { useExpiry } from './useExpiry'
import { useSecondFactor } from './useSecondFactor'

/** Segunda etapa do login. */
export function VerifyStep({
  challenge,
  onVerified,
  onExpired,
  onBack,
}: {
  challenge: LoginChallenge
  onVerified: (result: MfaVerified) => void
  onExpired: () => void
  onBack: () => void
}) {
  const [error, setError] = useState<string | null>(null)
  const factor = useSecondFactor(() => setError(null))
  const [busy, setBusy] = useState(false)
  useExpiry(challenge.expires_in, busy, onExpired)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (!factor.validate()) return
    setBusy(true)
    try {
      onVerified(
        await api.verifyMfa({
          challenge_token: challenge.challenge_token,
          code: factor.code.trim(),
        }),
      )
    } catch (err) {
      setBusy(false)
      if (hasCode(err, 'challenge_expired')) return onExpired()
      setError(
        hasCode(err, 'network')
          ? 'Não foi possível conectar ao servidor. Espere o próximo código e tente de novo.'
          : errorMessage(err),
      )
      factor.focus()
    }
  }

  return (
    <form onSubmit={submit} noValidate>
      <p className="muted">
        {factor.backup
          ? 'Digite um dos códigos que você guardou ao ativar a verificação. Não é a chave de recuperação do Filebox, que só redefine a senha.'
          : 'Digite o código de seis dígitos que aparece no seu autenticador.'}
      </p>
      {error && <Alert>{error}</Alert>}
      <SecondFactorField factor={factor} autoFocus />
      <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
        {busy ? 'Verificando…' : 'Verificar'}
      </button>
      <p className="links">
        <button type="button" className="mfa-link" onClick={onBack} disabled={busy}>
          Voltar para a senha
        </button>
      </p>
    </form>
  )
}

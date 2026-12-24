import { Field } from '../components/ui'
import type { SecondFactor } from './useSecondFactor'

export function SecondFactorField({
  factor,
  totpOnly = false,
  hint,
  autoFocus,
}: {
  factor: SecondFactor
  /** A ativação só aceita o código do próprio autenticador. */
  totpOnly?: boolean
  hint?: string
  autoFocus?: boolean
}) {
  const { backup } = factor
  return (
    <div className="mfa-code">
      <Field
        id={factor.id}
        type="text"
        label={backup ? 'Código de reserva' : 'Código do autenticador'}
        inputMode={backup ? 'text' : 'numeric'}
        autoComplete={backup ? 'off' : 'one-time-code'}
        autoCapitalize={backup ? 'characters' : 'off'}
        spellCheck={false}
        value={factor.code}
        onChange={(e) => factor.change(e.target.value)}
        error={factor.error}
        hint={backup ? 'Cada código de reserva vale uma vez' : hint}
        autoFocus={autoFocus}
      />
      {!totpOnly && (
        <button type="button" className="mfa-link" onClick={factor.toggle}>
          {backup ? 'Usar código do autenticador' : 'Usar código de reserva'}
        </button>
      )}
    </div>
  )
}

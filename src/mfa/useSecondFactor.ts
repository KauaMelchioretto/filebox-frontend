import { useId, useState } from 'react'

const TOTP_LENGTH = 6
const BACKUP_LENGTH = 16

/** Estado do campo de código: seis dígitos do autenticador ou um código de reserva. */
export function useSecondFactor(onToggle?: () => void) {
  const id = useId()
  const [code, setCode] = useState('')
  const [backup, setBackup] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function focus() {
    const input = document.getElementById(id)
    if (input instanceof HTMLInputElement) {
      input.focus()
      input.select()
    }
  }

  return {
    id,
    code,
    backup,
    error,
    focus,
    change(value: string) {
      setError(null)
      setCode(
        backup ? value.toUpperCase() : value.replace(/\D/g, '').slice(0, TOTP_LENGTH),
      )
    },
    toggle() {
      onToggle?.()
      setBackup(!backup)
      setCode('')
      setError(null)
      focus()
    },
    reset() {
      setBackup(false)
      setCode('')
      setError(null)
    },
    /** Confere o formato antes de gastar uma tentativa no servidor. */
    validate(optional = false): boolean {
      const length = code.replace(/[\s-]/g, '').length
      if (optional && length === 0) return true
      if (length === (backup ? BACKUP_LENGTH : TOTP_LENGTH)) return true
      setError(
        backup
          ? 'O código de reserva tem 16 letras e números.'
          : 'Digite os seis dígitos do código.',
      )
      focus()
      return false
    },
  }
}

export type SecondFactor = ReturnType<typeof useSecondFactor>

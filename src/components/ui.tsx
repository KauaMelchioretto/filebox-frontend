import { useId, useState, type InputHTMLAttributes, type ReactNode } from 'react'
import { Icon } from './icons'

export function Alert({
  kind = 'error',
  children,
  onClose,
}: {
  kind?: 'error' | 'warning' | 'success' | 'info'
  children: ReactNode
  /** Quando informado, mostra um botão para fechar o aviso. */
  onClose?: () => void
}) {
  return (
    <div
      className={`alert alert-${kind}${onClose ? ' alert-dismissible' : ''}`}
      role={kind === 'error' ? 'alert' : 'status'}
    >
      <div className="alert-body">{children}</div>
      {onClose && (
        <button
          type="button"
          className="alert-close"
          aria-label="Fechar aviso"
          title="Fechar"
          onClick={onClose}
        >
          <Icon name="x" />
        </button>
      )}
    </div>
  )
}

interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string
  error?: string | null
  hint?: string
}

export function Field({ label, error, hint, id, ...rest }: FieldProps) {
  const auto = useId()
  const inputId = id ?? auto
  const describedBy = [error ? `${inputId}-err` : null, hint ? `${inputId}-hint` : null]
    .filter(Boolean)
    .join(' ')
  return (
    <div className="field">
      <label htmlFor={inputId}>{label}</label>
      <input
        id={inputId}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy || undefined}
        {...rest}
      />
      {hint && (
        <p className="hint" id={`${inputId}-hint`}>
          {hint}
        </p>
      )}
      {error && (
        <p className="field-error" id={`${inputId}-err`}>
          {error}
        </p>
      )}
    </div>
  )
}

/** Mostra um segredo (chave de recuperação, código de convite) com botão de copiar. */
export function SecretBox({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }
  return (
    <div className="secret">
      <span className="secret-label">{label}</span>
      <div className="secret-row">
        <code className="secret-value">{value}</code>
        <button type="button" className="btn btn-sm" onClick={copy}>
          <Icon name={copied ? 'check' : 'copy'} />
          {copied ? 'Copiado' : 'Copiar'}
        </button>
      </div>
    </div>
  )
}

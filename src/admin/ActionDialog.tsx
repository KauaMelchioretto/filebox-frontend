import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { api } from '../api/endpoints'
import { ApiError, errorMessage } from '../api/errors'
import { Dialog } from '../components/Dialog'
import { Alert, Field } from '../components/ui'

interface Props {
  title: string
  confirmLabel: string
  busyLabel: string
  danger?: boolean
  /** Resumo do alvo e do efeito. */
  children: ReactNode
  /** Texto que precisa ser digitado para liberar a confirmação. */
  requireText?: string
  /** O administrador logado usa verificação em duas etapas. */
  needsCode: boolean
  /** A ação já foi confirmada antes: falta só a senha. */
  passwordFirst?: boolean
  /** Executa a ação; quem abriu o diálogo o fecha ao concluir. */
  run: () => Promise<void>
  onFailed?: () => void
  onClose: () => void
}

function hasCode(err: unknown, code: string): boolean {
  return err instanceof ApiError && err.code === code
}

/**
 * Confirma uma ação administrativa. Se o servidor pedir autenticação recente, confirma a
 * senha e repete a mesma ação uma única vez.
 */
export function ActionDialog({
  title,
  confirmLabel,
  busyLabel,
  danger,
  children,
  requireText,
  needsCode,
  passwordFirst = false,
  run,
  onFailed,
  onClose,
}: Props) {
  const [phase, setPhase] = useState<'confirm' | 'password'>(
    passwordFirst ? 'password' : 'confirm',
  )
  const [busy, setBusy] = useState<'checking' | 'sending' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [typed, setTyped] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [askCode, setAskCode] = useState(needsCode)
  const form = useRef<HTMLFormElement>(null)
  // O estado só muda no próximo desenho; a trava barra o segundo clique antes disso.
  const locked = useRef(false)
  const open = useRef(true)

  useEffect(() => {
    open.current = true
    return () => {
      open.current = false
    }
  }, [])

  useEffect(() => {
    if (error && !busy) {
      form.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus()
    }
  }, [error, busy])

  const matches = requireText === undefined || typed === requireText

  async function perform(reauthenticated: boolean) {
    setBusy('sending')
    try {
      await run()
    } catch (err) {
      if (!open.current) return
      if (!reauthenticated && hasCode(err, 'reauthentication_required')) {
        setPhase('password')
        return
      }
      if (!passwordFirst) setPhase('confirm')
      setError(errorMessage(err))
      onFailed?.()
    }
  }

  async function guarded(work: () => Promise<void>) {
    if (locked.current) return
    locked.current = true
    setError(null)
    try {
      await work()
    } finally {
      locked.current = false
      setBusy(null)
    }
  }

  function onConfirm(e: FormEvent) {
    e.preventDefault()
    if (matches) void guarded(() => perform(false))
  }

  function onPassword(e: FormEvent) {
    e.preventDefault()
    if (!password || (askCode && !code.trim())) return
    void guarded(async () => {
      setBusy('checking')
      try {
        await api.reauthenticate({
          password,
          code: askCode ? code.replace(/\s/g, '') : undefined,
        })
      } catch (err) {
        if (hasCode(err, 'mfa_code_required')) setAskCode(true)
        setCode('')
        if (hasCode(err, 'invalid_credentials')) {
          setPassword('')
          setError('Senha incorreta.')
        } else setError(errorMessage(err))
        return
      }
      setPassword('')
      setCode('')
      if (open.current) await perform(true)
    })
  }

  const sending = busy === 'sending'
  const actions = (submit: ReactNode) => (
    <div className="dialog-actions">
      <button
        type="button"
        className="btn"
        disabled={sending}
        data-autofocus={phase === 'confirm' ? true : undefined}
        onClick={onClose}
      >
        Cancelar
      </button>
      {submit}
    </div>
  )

  if (phase === 'password') {
    return (
      <Dialog
        key="password"
        title="Confirme que é você"
        description={
          askCode
            ? 'Esta ação exige uma confirmação recente. Informe sua senha e o código.'
            : 'Esta ação exige uma confirmação recente. Informe sua senha.'
        }
        onClose={sending ? undefined : onClose}
      >
        <form ref={form} onSubmit={onPassword} noValidate>
          {error && <Alert>{error}</Alert>}
          <Field
            label="Sua senha"
            type="password"
            autoComplete="current-password"
            data-autofocus
            value={password}
            disabled={busy !== null}
            onChange={(e) => setPassword(e.target.value)}
          />
          {askCode && (
            <Field
              label="Código de verificação"
              autoComplete="one-time-code"
              autoCapitalize="characters"
              spellCheck={false}
              value={code}
              disabled={busy !== null}
              onChange={(e) => setCode(e.target.value)}
              hint="Do autenticador ou um código de reserva"
            />
          )}
          {actions(
            <button
              type="submit"
              className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`}
              disabled={busy !== null || !password || (askCode && !code.trim())}
            >
              {busy ? 'Confirmando…' : `Confirmar e ${confirmLabel.toLowerCase()}`}
            </button>,
          )}
        </form>
      </Dialog>
    )
  }

  return (
    <Dialog
      key="confirm"
      title={title}
      description={children}
      onClose={sending ? undefined : onClose}
    >
      <form ref={form} onSubmit={onConfirm} noValidate>
        {error && <Alert>{error}</Alert>}
        {requireText !== undefined && (
          <Field
            label={`Digite ${requireText} para confirmar`}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            value={typed}
            disabled={busy !== null}
            onChange={(e) => setTyped(e.target.value)}
            error={typed && !matches ? 'O apelido não confere.' : null}
          />
        )}
        {actions(
          <button
            type="submit"
            className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`}
            disabled={busy !== null || !matches}
          >
            {busy ? busyLabel : confirmLabel}
          </button>,
        )}
      </form>
    </Dialog>
  )
}

import { useState, type FormEvent } from 'react'
import { api } from '../api/endpoints'
import { useAuth } from '../auth/AuthContext'
import { Alert, Field, SecretBox } from '../components/ui'
import { ConfirmForm } from '../mfa/ConfirmForm'
import { confirmationMessage, hasCode } from '../mfa/errors'
import { MfaSection } from '../mfa/MfaSection'
import { SecondFactorField } from '../mfa/SecondFactorField'
import { useSecondFactor } from '../mfa/useSecondFactor'

function ChangePassword({ needsCode }: { needsCode: boolean }) {
  const factor = useSecondFactor()
  const [codeAsked, setCodeAsked] = useState(false)
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [fieldError, setFieldError] = useState<string | null>(null)
  const [ok, setOk] = useState(false)
  const [busy, setBusy] = useState(false)
  const withCode = needsCode || codeAsked

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setOk(false)
    if (next.length < 8 || next.length > 128) {
      setFieldError('A nova senha deve ter entre 8 e 128 caracteres.')
      return
    }
    setFieldError(null)
    if (withCode && !factor.validate()) return
    setBusy(true)
    try {
      await api.changePassword({
        current_password: current,
        new_password: next,
        code: withCode ? factor.code.trim() : undefined,
      })
      setOk(true)
      setCurrent('')
      setNext('')
      factor.reset()
    } catch (err) {
      setError(confirmationMessage(err))
      if (hasCode(err, 'mfa_code_required')) setCodeAsked(true)
      if (hasCode(err, 'invalid_code')) factor.focus()
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card">
      <h2>Alterar senha</h2>
      <form onSubmit={onSubmit} noValidate>
        {error && <Alert>{error}</Alert>}
        {ok && (
          <Alert kind="success">
            Senha alterada. Suas outras sessões foram encerradas.
          </Alert>
        )}
        <Field
          label="Senha atual"
          type="password"
          autoComplete="current-password"
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
        />
        <Field
          label="Nova senha"
          type="password"
          autoComplete="new-password"
          value={next}
          onChange={(e) => setNext(e.target.value)}
          error={fieldError}
          hint="Mínimo de 8 caracteres"
        />
        {withCode && <SecondFactorField factor={factor} autoFocus={codeAsked} />}
        <button type="submit" className="btn btn-primary" disabled={busy || !current}>
          {busy ? 'Salvando…' : 'Alterar senha'}
        </button>
      </form>
    </section>
  )
}

function NewRecoveryKey({ needsCode }: { needsCode: boolean }) {
  const [key, setKey] = useState<string | null>(null)

  return (
    <section className="card">
      <h2>Chave de recuperação</h2>
      <p className="muted">
        Redefine sua senha se você a esquecer. Não substitui o código do autenticador.
        Gerar uma nova chave invalida a anterior.
      </p>
      <ConfirmForm
        needsCode={needsCode}
        submitLabel="Gerar nova chave"
        busyLabel="Gerando…"
        submitClass="btn"
        onSubmit={async (password, code) => {
          setKey((await api.createRecoveryKey(password, code)).recovery_key)
        }}
      />
      {key && (
        <div className="mfa-result">
          <Alert kind="warning">
            Guarde esta chave em local seguro. Ela é exibida apenas uma vez.
          </Alert>
          <SecretBox label="Nova chave de recuperação" value={key} />
        </div>
      )}
    </section>
  )
}

export function AccountPage() {
  const { me } = useAuth()
  const needsCode = me?.mfa?.enabled ?? false
  return (
    <>
      <h1>Conta</h1>
      {me?.mfa && <MfaSection mfa={me.mfa} userId={me.id} nickname={me.nickname} />}
      <div className="grid-2">
        <ChangePassword needsCode={needsCode} />
        <NewRecoveryKey needsCode={needsCode} />
      </div>
    </>
  )
}

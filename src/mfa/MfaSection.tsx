import { useState } from 'react'
import { api } from '../api/endpoints'
import type { MfaState } from '../api/types'
import { useAuth } from '../auth/AuthContext'
import { Dialog } from '../components/Dialog'
import { Alert } from '../components/ui'
import { formatDate } from '../format'
import { BackupCodes } from './BackupCodes'
import { announceActivation } from './channel'
import { ConfirmForm } from './ConfirmForm'
import { EnrollmentDialog } from './EnrollmentDialog'

const FEW_CODES = 3

type Open =
  | { kind: 'enroll'; replacing: boolean }
  | { kind: 'regenerate'; codes?: string[] }
  | { kind: 'disable' }

/** Verificação em duas etapas na tela Conta. */
export function MfaSection({
  mfa,
  userId,
  nickname,
}: {
  mfa: MfaState
  userId: string
  nickname: string
}) {
  const { refreshMe } = useAuth()
  const [open, setOpen] = useState<Open | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const remaining = mfa.recovery_codes_remaining

  function show(next: Open) {
    setNotice(null)
    setOpen(next)
  }

  function finish(message: string) {
    setOpen(null)
    setNotice(message)
  }

  function reload() {
    refreshMe().catch(() => {
      // O estado é atualizado na próxima carga do perfil.
    })
  }

  return (
    <section className="card" aria-labelledby="mfa-heading">
      <div className="card-head">
        <h2 id="mfa-heading">Verificação em duas etapas</h2>
        <span className={`status${mfa.enabled ? ' status-active' : ''}`}>
          {mfa.enabled ? 'Ativa' : 'Inativa'}
        </span>
      </div>
      {notice && (
        <Alert kind="success" onClose={() => setNotice(null)}>
          {notice}
        </Alert>
      )}
      {mfa.enabled ? (
        <>
          <dl className="mfa-facts">
            <div>
              <dt>Ativa desde</dt>
              <dd>{formatDate(mfa.confirmed_at)}</dd>
            </div>
            {remaining !== null && (
              <div>
                <dt>Códigos de reserva restantes</dt>
                <dd>{remaining}</dd>
              </div>
            )}
          </dl>
          {remaining !== null && remaining < FEW_CODES && (
            <Alert kind="warning">
              Restam poucos códigos de reserva. Gere novos para não perder o acesso sem o
              celular.
            </Alert>
          )}
        </>
      ) : (
        <p className="muted">
          Ao entrar, você usará sua senha e um código gerado no seu celular.
        </p>
      )}
      {mfa.enabled && mfa.required && (
        <p className="muted">
          Esta conta precisa manter a verificação ativa. Você pode trocar o autenticador.
        </p>
      )}
      {!mfa.available && (
        <p className="muted">
          A configuração de autenticadores está pausada no servidor. Tente mais tarde.
        </p>
      )}
      <div className="mfa-actions">
        {mfa.available && (
          <button
            type="button"
            className={mfa.enabled ? 'btn' : 'btn btn-primary'}
            onClick={() => show({ kind: 'enroll', replacing: mfa.enabled })}
          >
            {mfa.enabled ? 'Trocar autenticador' : 'Ativar'}
          </button>
        )}
        {mfa.enabled && (
          <button
            type="button"
            className="btn"
            onClick={() => show({ kind: 'regenerate' })}
          >
            Gerar códigos de reserva
          </button>
        )}
        {mfa.enabled && mfa.can_disable && (
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => show({ kind: 'disable' })}
          >
            Desativar
          </button>
        )}
      </div>

      {open?.kind === 'enroll' && (
        <EnrollmentDialog
          replacing={open.replacing}
          onActivated={() => announceActivation(userId)}
          onCancel={() => setOpen(null)}
          onDone={() =>
            finish(
              open.replacing
                ? 'Autenticador trocado. O anterior deixou de funcionar.'
                : 'Verificação em duas etapas ativada.',
            )
          }
        />
      )}
      {open?.kind === 'regenerate' &&
        (open.codes ? (
          <Dialog title="Novos códigos de reserva">
            <BackupCodes
              codes={open.codes}
              account={nickname}
              onDone={() =>
                finish(
                  'Códigos de reserva trocados. Os anteriores deixaram de funcionar.',
                )
              }
            />
          </Dialog>
        ) : (
          <Dialog
            key="confirm"
            title="Gerar códigos de reserva"
            description="Os códigos atuais deixam de funcionar. Os novos são exibidos apenas uma vez."
            onClose={busy ? undefined : () => setOpen(null)}
          >
            <ConfirmForm
              needsCode
              dialogFocus
              submitLabel="Gerar códigos"
              busyLabel="Gerando…"
              onCancel={() => setOpen(null)}
              onBusyChange={setBusy}
              onSubmit={async (password, code = '') => {
                const { recovery_codes } = await api.regenerateMfaRecoveryCodes({
                  password,
                  code,
                })
                setOpen({ kind: 'regenerate', codes: recovery_codes })
                reload()
              }}
            />
          </Dialog>
        ))}
      {open?.kind === 'disable' && (
        <Dialog
          title="Desativar verificação em duas etapas"
          description="Sua conta voltará a usar só a senha. O autenticador e os códigos de reserva deixam de funcionar."
          onClose={busy ? undefined : () => setOpen(null)}
        >
          <ConfirmForm
            needsCode
            dialogFocus
            submitLabel="Desativar"
            busyLabel="Desativando…"
            submitClass="btn btn-danger"
            onCancel={() => setOpen(null)}
            onBusyChange={setBusy}
            onSubmit={async (password, code = '') => {
              await api.disableMfa({ password, code })
              finish('Verificação em duas etapas desativada.')
              reload()
            }}
          />
        </Dialog>
      )}
    </section>
  )
}

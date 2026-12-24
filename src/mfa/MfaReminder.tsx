import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { api } from '../api/endpoints'
import { useAuth } from '../auth/AuthContext'
import { Dialog } from '../components/Dialog'
import { Alert } from '../components/ui'
import { openMfaChannel, type MfaEvent } from './channel'
import { EnrollmentDialog } from './EnrollmentDialog'
import { reminderSeen } from './reminderSeen'

/** Diálogo aberto ou segredo na tela: o lembrete espera. */
const BLOCKING = '[aria-modal="true"], .secret'
const RETRY_MS = 1000
/** Tempo para outra aba responder. A parte aleatória evita que duas abram juntas. */
const CHECK_MS = 100

export function MfaReminder() {
  const { me } = useAuth()
  if (!me?.mfa) return null
  const { available, enabled, reminder_due } = me.mfa
  return (
    <Reminder key={me.id} userId={me.id} due={reminder_due && available && !enabled} />
  )
}

function Reminder({ userId, due }: { userId: string; due: boolean }) {
  const { refreshMe } = useAuth()
  const [stage, setStage] = useState<'idle' | 'prompt' | 'wizard'>('idle')
  const [snoozeFailed, setSnoozeFailed] = useState(false)
  const channel = useRef<BroadcastChannel | null>(null)

  function send(event: MfaEvent) {
    channel.current?.postMessage(event)
  }

  function reload() {
    refreshMe().catch(() => {
      // O estado é atualizado na próxima carga do perfil.
    })
  }

  const onMessage = useEffectEvent((event: MfaEvent) => {
    if (event === 'check') {
      if (stage !== 'idle') send('seen')
      return
    }
    if (due) reminderSeen.mark(userId)
    if (event === 'activated') {
      setStage('idle')
      reload()
    } else if (event === 'dismissed') {
      setStage((current) => (current === 'prompt' ? 'idle' : current))
    }
  })

  useEffect(() => {
    const opened = openMfaChannel(userId)
    channel.current = opened
    if (opened) opened.onmessage = (e: MessageEvent<MfaEvent>) => onMessage(e.data)
    return () => {
      opened?.close()
      channel.current = null
    }
  }, [userId])

  useEffect(() => {
    if (!due || stage !== 'idle' || reminderSeen.has(userId)) return
    channel.current?.postMessage('check' satisfies MfaEvent)
    let timer = setTimeout(show, CHECK_MS * (1 + Math.random()))
    function show() {
      if (reminderSeen.has(userId)) return
      if (document.querySelector(BLOCKING)) {
        timer = setTimeout(show, RETRY_MS)
        return
      }
      reminderSeen.mark(userId)
      channel.current?.postMessage('seen' satisfies MfaEvent)
      setStage('prompt')
    }
    return () => clearTimeout(timer)
  }, [due, stage, userId])

  function snooze() {
    setStage('idle')
    send('dismissed')
    api.snoozeMfaReminder().then(reload, () => setSnoozeFailed(true))
  }

  if (stage === 'prompt') {
    return (
      <Dialog
        title="Proteja seus documentos com a verificação em duas etapas"
        description="Ao entrar no Filebox, você usará sua senha e um código gerado no seu celular. A configuração leva poucos passos."
        closeLabel="Lembrar depois"
        onClose={snooze}
      >
        <div className="mfa-actions">
          <button
            type="button"
            className="btn btn-primary"
            data-autofocus
            onClick={() => setStage('wizard')}
          >
            Ativar agora
          </button>
          <button type="button" className="btn" onClick={snooze}>
            Lembrar em 7 dias
          </button>
        </div>
      </Dialog>
    )
  }
  if (stage === 'wizard') {
    return (
      <EnrollmentDialog
        onActivated={() => send('activated')}
        onDone={() => setStage('idle')}
        onCancel={snooze}
      />
    )
  }
  if (snoozeFailed) {
    return (
      <Alert kind="warning" onClose={() => setSnoozeFailed(false)}>
        Não foi possível adiar o aviso. Ele pode voltar no próximo login.
      </Alert>
    )
  }
  return null
}

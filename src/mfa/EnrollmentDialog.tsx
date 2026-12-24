import { useState } from 'react'
import { useSession } from '../auth/AuthContext'
import { Dialog } from '../components/Dialog'
import { EnrollmentWizard } from './EnrollmentWizard'

/** Assistente para quem já entrou. Só fecha por X ou Esc quando nada se perde. */
export function EnrollmentDialog({
  replacing = false,
  onActivated,
  onDone,
  onCancel,
}: {
  replacing?: boolean
  onActivated: () => void
  onDone: () => void
  onCancel: () => void
}) {
  const { renewSession } = useSession()
  const [locked, setLocked] = useState(false)
  return (
    <Dialog
      title={replacing ? 'Trocar autenticador' : 'Ativar verificação em duas etapas'}
      closeLabel="Cancelar e fechar"
      onClose={locked ? undefined : onCancel}
    >
      <EnrollmentWizard
        replacing={replacing}
        onActivated={(token) => {
          renewSession(token)
          onActivated()
        }}
        onDone={onDone}
        onCancel={onCancel}
        onLockChange={setLocked}
      />
    </Dialog>
  )
}

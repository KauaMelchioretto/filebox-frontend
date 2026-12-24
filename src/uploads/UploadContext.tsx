import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { tokenStore } from '../api/client'
import { ApiError, errorMessage } from '../api/errors'
import {
  discardInterrupted,
  DocumentUpload,
  findInterrupted,
  type Compression,
  type InterruptedUpload,
  type Progress,
} from '../api/upload'
import { useAuth } from '../auth/AuthContext'

export interface UploadsValue {
  file: File | null
  progress: Progress
  paused: boolean
  error: string | null
  notice: string | null
  /** Envios que a recarga da página ou o fim do login interrompeu. */
  interrupted: InterruptedUpload[]
  /** Muda quando a lista de documentos precisa ser recarregada. */
  revision: number
  start: (file: File, compression: Compression, resumeKey?: string) => void
  pause: () => void
  resume: () => void
  cancel: () => void
  discard: (item: InterruptedUpload) => void
  dismiss: () => void
}

const UploadContext = createContext<UploadsValue | null>(null)

const initial: Progress = { phase: 'Preparando', processed: 0, sent: 0 }

/** Falhas em que a sessão de envio continua válida no servidor. */
function resumable(err: unknown): boolean {
  return (
    err instanceof ApiError &&
    (err.status === 0 ||
      // O envio pertence ao usuário e continua válido após um novo login.
      err.status === 401 ||
      // Sem vaga, nada foi criado. Os envios interrompidos voltam a aparecer
      // para que o usuário possa descartar um deles.
      (err.status === 429 && err.code !== 'too_many_uploads') ||
      (err.status >= 500 && err.status !== 507))
  )
}

/** Mantém o envio em andamento ao trocar de tela. */
export function UploadProvider({ children }: { children: ReactNode }) {
  const { token, me, refreshMe } = useAuth()
  const [upload, setUpload] = useState<DocumentUpload | null>(null)
  const [progress, setProgress] = useState(initial)
  const [paused, setPaused] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)
  const [interrupted, setInterrupted] = useState<InterruptedUpload[]>([])
  const controller = useRef<AbortController | null>(null)
  const current = useRef<DocumentUpload | null>(null)

  const changed = useCallback(() => {
    setRevision((n) => n + 1)
    refreshMe().catch(() => {
      // A lista mostra o próprio erro. O uso é atualizado na próxima ação.
    })
  }, [refreshMe])

  const dismiss = useCallback(() => {
    setError(null)
    setNotice(null)
  }, [])

  const userId = me?.id
  const signedIn = token !== null
  const leave = useCallback(() => {
    controller.current?.abort()
    current.current?.release()
    setUpload(null)
    dismiss()
  }, [dismiss])

  // Sem login não há envio. O ponto de retomada fica salvo por usuário. Um token
  // novo da mesma conta não encerra o envio, que no servidor pertence ao usuário.
  useEffect(() => (signedIn ? leave : undefined), [signedIn, leave])
  useEffect(() => (userId ? leave : undefined), [userId, leave])

  const send = useCallback(
    async (next: DocumentUpload) => {
      const active = new AbortController()
      controller.current = active
      current.current = next
      dismiss()
      setUpload(next)
      setPaused(false)
      setProgress(initial)
      try {
        const doc = await next.send(active.signal, (p) => {
          if (!active.signal.aborted) setProgress(p)
        })
        setNotice(
          doc.deduplicated
            ? `“${doc.name}” enviado (deduplicado: o conteúdo já existia e não ocupou espaço extra).`
            : `“${doc.name}” enviado com sucesso.`,
        )
        setUpload(null)
        changed()
      } catch (err) {
        if (active.signal.aborted) return
        setError(errorMessage(err))
        if (resumable(err)) {
          setPaused(true)
          return
        }
        setUpload(null)
        await next.cancel().catch(() => {})
        if (!active.signal.aborted) changed()
      }
    },
    [changed, dismiss],
  )

  const idle = !upload
  useEffect(() => {
    if (!userId || !idle) return
    const active = new AbortController()
    void findInterrupted(userId, active.signal).then((found) => {
      if (!active.signal.aborted) setInterrupted(found)
    })
    return () => {
      active.abort()
      setInterrupted([])
    }
  }, [userId, idle])

  const value = useMemo<UploadsValue>(() => {
    const finish = (removal: Promise<void> | undefined) => {
      // O resultado não interessa a quem entrar depois nesta aba.
      const same = () => tokenStore.get() === token
      removal
        ?.catch((err: unknown) => {
          if (!same()) return
          setError(
            err instanceof ApiError
              ? 'Envio interrompido. A sessão no servidor será descartada ao expirar.'
              : errorMessage(err),
          )
        })
        .finally(() => {
          if (same()) changed()
        })
    }
    return {
      file: upload?.file ?? null,
      progress,
      paused,
      error,
      notice,
      revision,
      interrupted,
      start: (file, compression, resumeKey) =>
        void send(new DocumentUpload(file, userId, compression, resumeKey)),
      pause: () => {
        controller.current?.abort()
        setPaused(true)
      },
      resume: () => {
        if (upload) void send(upload)
      },
      cancel: () => {
        controller.current?.abort()
        dismiss()
        setUpload(null)
        finish(upload?.cancel())
      },
      discard: (item) => {
        dismiss()
        setInterrupted((items) => items.filter((other) => other !== item))
        finish(discardInterrupted(item))
      },
      dismiss,
    }
  }, [
    upload,
    progress,
    paused,
    error,
    notice,
    revision,
    interrupted,
    userId,
    token,
    send,
    changed,
    dismiss,
  ])
  return <UploadContext.Provider value={value}>{children}</UploadContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useUploads(): UploadsValue {
  const ctx = useContext(UploadContext)
  if (!ctx) throw new Error('useUploads deve ser usado dentro de UploadProvider')
  return ctx
}

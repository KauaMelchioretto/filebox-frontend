import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react'
import { api, downloadDocument } from '../api/endpoints'
import { errorMessage } from '../api/errors'
import type { DocumentItem } from '../api/types'
import { useAuth } from '../auth/AuthContext'
import { Alert } from '../components/ui'
import { DocumentsTable } from '../components/DocumentsTable'
import { formatBytes } from '../format'

export function DocumentsPage() {
  const { me, refreshMe } = useAuth()
  const [items, setItems] = useState<DocumentItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [uploading, setUploading] = useState<{ name: string; progress: number } | null>(
    null,
  )
  const fileInput = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    try {
      const res = await api.listDocuments()
      setItems(res.items)
    } catch (err) {
      setError(errorMessage(err))
    }
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load])

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setError(null)
    setNotice(null)
    setUploading({ name: file.name, progress: 0 })
    try {
      const handle = api.uploadDocument(file, (p) =>
        setUploading({ name: file.name, progress: p }),
      )
      const doc = (await handle.promise) as DocumentItem
      setNotice(
        doc.deduplicated
          ? `“${doc.name}” enviado (deduplicado: o conteúdo já existia e não ocupou espaço extra).`
          : `“${doc.name}” enviado com sucesso.`,
      )
      await Promise.all([load(), refreshMe()])
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setUploading(null)
    }
  }

  async function onDownload(doc: DocumentItem) {
    setError(null)
    setBusyId(doc.id)
    try {
      await downloadDocument(doc.id)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusyId(null)
    }
  }

  async function onDelete(doc: DocumentItem) {
    setError(null)
    setNotice(null)
    setBusyId(doc.id)
    try {
      await api.deleteDocument(doc.id)
      setNotice(`“${doc.name}” excluído.`)
      await Promise.all([load(), refreshMe()])
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusyId(null)
    }
  }

  const usage = me?.usage
  const pct = uploading ? Math.round(uploading.progress * 100) : 0

  return (
    <>
      <h1>Documentos</h1>

      {usage && me && (
        <section className="stats" aria-label="Uso da conta">
          <div className="stat">
            <span className="stat-label">Documentos</span>
            <span className="stat-value">
              {usage.documents} /{' '}
              {me.max_documents === null ? 'ilimitado' : me.max_documents}
            </span>
          </div>
          <div className="stat">
            <span className="stat-label">Espaço usado</span>
            <span className="stat-value">
              {formatBytes(usage.stored_bytes)}
              {usage.quota_bytes > 0 ? ` / ${formatBytes(usage.quota_bytes)}` : ''}
            </span>
          </div>
          <div className="stat">
            <span className="stat-label">Tamanho original</span>
            <span className="stat-value">{formatBytes(usage.original_bytes)}</span>
          </div>
        </section>
      )}

      <section className="card">
        <h2>Enviar arquivo</h2>
        <input
          ref={fileInput}
          type="file"
          className="sr-only"
          id="file-upload"
          onChange={onFile}
          disabled={uploading !== null}
        />
        <label
          htmlFor="file-upload"
          className={`btn btn-primary${uploading ? ' is-disabled' : ''}`}
        >
          Escolher arquivo
        </label>
        {uploading && (
          <div className="progress-wrap">
            <p className="muted">
              Enviando {uploading.name}… {pct}%
            </p>
            <progress max={100} value={pct} aria-label="Progresso do envio" />
          </div>
        )}
      </section>

      {error && <Alert onClose={() => setError(null)}>{error}</Alert>}
      {notice && (
        <Alert kind="success" onClose={() => setNotice(null)}>
          {notice}
        </Alert>
      )}

      <section className="card">
        {items === null ? (
          error ? null : (
            <p className="muted">Carregando…</p>
          )
        ) : (
          <DocumentsTable
            items={items}
            busyId={busyId}
            onDownload={onDownload}
            onDelete={onDelete}
          />
        )}
      </section>
    </>
  )
}

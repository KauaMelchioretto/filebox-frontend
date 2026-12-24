import { useCallback, useEffect, useState, type ChangeEvent } from 'react'
import { api, downloadDocument } from '../api/endpoints'
import { ApiError, errorMessage } from '../api/errors'
import type { Conversion, ConversionTarget, DocumentItem } from '../api/types'
import type { Compression } from '../api/upload'
import { useAuth } from '../auth/AuthContext'
import { useUploads } from '../uploads/UploadContext'
import { Alert } from '../components/ui'
import { DocumentsTable } from '../components/DocumentsTable'
import { Icon } from '../components/icons'
import {
  conversionError,
  convertedName,
  failureMessage,
  targetLabel,
  warningMessages,
} from '../conversions'
import { compressionPercent, formatBytes } from '../format'

/** Intervalo entre consultas de conversões em andamento. */
export const CONVERSION_POLL_MS = 1500

interface ConversionEntry {
  job: Conversion
  sourceName: string
}

function isActive(job: Conversion): boolean {
  return job.status === 'queued' || job.status === 'running'
}

const STATUS_LABEL: Record<Conversion['status'], string> = {
  queued: 'Na fila',
  running: 'Convertendo',
  succeeded: 'Concluída',
  failed: 'Falhou',
}

export function DocumentsPage() {
  const { me, refreshMe } = useAuth()
  const [items, setItems] = useState<DocumentItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [compression, setCompression] = useState<Compression>('auto')
  const uploads = useUploads()
  const { file: uploading, progress, paused, revision, dismiss } = uploads
  const [conversions, setConversions] = useState<ConversionEntry[]>([])
  const [pollTick, setPollTick] = useState(0)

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
  }, [load, revision])

  const activeIds = conversions
    .filter((c) => isActive(c.job))
    .map((c) => c.job.id)
    .join(',')

  useEffect(() => {
    if (!activeIds) return
    let cancelled = false
    const timer = window.setTimeout(async () => {
      const results = await Promise.all(
        activeIds.split(',').map((id) =>
          api.getConversion(id).catch((err: unknown): Conversion | null => {
            // Trabalho expirado ou removido: encerra o acompanhamento.
            if (err instanceof ApiError && err.status === 404) {
              return {
                id,
                status: 'failed',
                error_code: 'conversion_failed',
              } as Conversion
            }
            return null
          }),
        ),
      )
      if (cancelled) return
      const byId = new Map(
        results.filter((r): r is Conversion => r !== null).map((r) => [r.id, r]),
      )
      setConversions((prev) =>
        prev.map((c) => {
          const next = byId.get(c.job.id)
          return next ? { ...c, job: { ...c.job, ...next } } : c
        }),
      )
      if ([...byId.values()].some((j) => j.status === 'succeeded')) {
        await Promise.all([load(), refreshMe()])
      }
      if (!cancelled) setPollTick((t) => t + 1)
    }, CONVERSION_POLL_MS)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [activeIds, pollTick, load, refreshMe])

  function clearMessages() {
    setError(null)
    setNotice(null)
    // O motivo de um envio pausado continua visível.
    if (!uploading) dismiss()
  }

  async function onConvert(doc: DocumentItem, target: ConversionTarget, sheet?: number) {
    clearMessages()
    try {
      const job =
        sheet === undefined
          ? await api.createConversion(doc.id, target)
          : await api.createConversion(doc.id, target, sheet)
      setConversions((prev) => [
        { job, sourceName: doc.name },
        ...prev.filter((c) => c.job.id !== job.id),
      ])
    } catch (err) {
      setError(conversionError(err))
    }
  }

  async function onDownloadConverted(entry: ConversionEntry) {
    const id = entry.job.output_document_id
    if (!id) return
    setError(null)
    try {
      await downloadDocument(id)
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  function onFile(e: ChangeEvent<HTMLInputElement>, resumeKey?: string) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    clearMessages()
    uploads.start(file, compression, resumeKey)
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
    clearMessages()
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

  /** Nome da cópia. O CSV leva o nome da aba, que só o servidor sabe montar. */
  function outputName({ job, sourceName }: ConversionEntry): string | null {
    const saved = items?.find((d) => d.id === job.output_document_id)
    if (saved) return saved.name
    return job.target_format === 'csv'
      ? null
      : convertedName(sourceName, job.target_format)
  }

  const usage = me?.usage
  const pct = uploading?.size
    ? Math.floor((100 * progress.processed) / uploading.size)
    : 0
  const usedPct =
    usage && usage.quota_bytes > 0
      ? Math.min(100, Math.round((usage.stored_bytes / usage.quota_bytes) * 100))
      : null
  const saved = usage ? Math.max(usage.original_bytes - usage.stored_bytes, 0) : 0

  return (
    <>
      <div className="page-head">
        <h1>Documentos</h1>
        <div className="upload-actions">
          <select
            aria-label="Compactação no navegador"
            value={compression}
            disabled={!!uploading}
            onChange={(e) => setCompression(e.target.value as Compression)}
          >
            <option value="auto">Compactação automática</option>
            <option value="zstd">Compactar com Zstd</option>
            <option value="identity">Sem compactação local</option>
          </select>
          <input
            type="file"
            className="sr-only"
            id="file-upload"
            onChange={(event) => onFile(event)}
            disabled={uploading !== null}
          />
          <label
            htmlFor="file-upload"
            className={`btn btn-primary${uploading ? ' is-disabled' : ''}`}
          >
            <Icon name="upload" />
            Enviar arquivo
          </label>
        </div>
      </div>

      {usage && me && (
        <section className="usage" aria-label="Uso da conta">
          <div className="stat stat-main">
            <span className="stat-label">Espaço usado</span>
            <span className="stat-value">
              {formatBytes(usage.stored_bytes)}
              {usage.quota_bytes > 0 && (
                <span className="stat-of"> de {formatBytes(usage.quota_bytes)}</span>
              )}
            </span>
            {usedPct !== null && (
              <div
                className="meter"
                role="progressbar"
                aria-label="Espaço usado da cota"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={usedPct}
              >
                <div
                  className={`meter-fill${usedPct >= 90 ? ' is-high' : ''}`}
                  style={{ width: `${usedPct}%` }}
                />
              </div>
            )}
            {usage.original_bytes > 0 && (
              <p className="usage-saving">
                Economia de{' '}
                <span className="saving">
                  {formatBytes(saved)} ·{' '}
                  {compressionPercent(usage.original_bytes, usage.stored_bytes)}
                </span>{' '}
                com compressão e deduplicação
              </p>
            )}
          </div>
          <div className="stat">
            <span className="stat-label">Documentos</span>
            <span className="stat-value">
              {usage.documents}
              <span className="stat-of">
                {me.max_documents === null ? ' sem limite' : ` de ${me.max_documents}`}
              </span>
            </span>
          </div>
          <div className="stat">
            <span className="stat-label">Tamanho original</span>
            <span className="stat-value">{formatBytes(usage.original_bytes)}</span>
          </div>
        </section>
      )}

      {uploading && (
        <section className="card upload" aria-label="Envio em andamento">
          <div className="upload-row">
            <span className="upload-name" role="status">
              {paused ? 'Pausado' : progress.phase} · {uploading.name}
            </span>
            <span className="upload-pct">{pct}%</span>
          </div>
          <progress max={100} value={pct} aria-label="Progresso do envio" />
          <div className="upload-actions">
            <span className="muted">
              {formatBytes(progress.sent)} enviados{' '}
              {progress.encoding === 'zstd' && 'com Zstd'} · Original{' '}
              {formatBytes(uploading.size)}
            </span>
            {paused ? (
              <button className="btn btn-sm" onClick={uploads.resume}>
                Retomar
              </button>
            ) : (
              progress.phase !== 'Finalizando' && (
                <button className="btn btn-sm" onClick={uploads.pause}>
                  Pausar
                </button>
              )
            )}
            {(paused || progress.phase !== 'Finalizando') && (
              <button className="btn btn-ghost btn-sm" onClick={uploads.cancel}>
                Cancelar
              </button>
            )}
          </div>
        </section>
      )}

      {uploads.interrupted.map((item) => (
        <section key={item.key} className="card upload" aria-label="Envio interrompido">
          <p className="upload-note" role="status">
            {item.uncertain ? (
              <>
                O envio de “{item.name}” foi interrompido na finalização. Confira a lista
                antes de reenviar.
              </>
            ) : (
              <>
                O envio de “{item.name}” foi interrompido. Selecione o mesmo arquivo para
                continuar.
              </>
            )}
          </p>
          <div className="upload-actions">
            <span className="muted">
              {item.received > 0 && `${formatBytes(item.received)} já enviados`}
            </span>
            {!item.uncertain && (
              <>
                <input
                  id={item.key}
                  className="sr-only"
                  type="file"
                  onChange={(event) => onFile(event, item.key)}
                />
                <label className="btn btn-sm" htmlFor={item.key}>
                  Selecionar arquivo
                </label>
              </>
            )}
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => uploads.discard(item)}
            >
              {item.uncertain ? 'Entendi' : 'Descartar'}
            </button>
          </div>
        </section>
      ))}

      {error && <Alert onClose={() => setError(null)}>{error}</Alert>}
      {uploads.error && <Alert onClose={dismiss}>{uploads.error}</Alert>}
      {uploads.notice && (
        <Alert kind="success" onClose={dismiss}>
          {uploads.notice}
        </Alert>
      )}
      {notice && (
        <Alert kind="success" onClose={() => setNotice(null)}>
          {notice}
        </Alert>
      )}

      {conversions.length > 0 && (
        <section className="card conversions" aria-label="Conversões">
          <div className="card-head">
            <h2>Conversões</h2>
            {conversions.some((c) => !isActive(c.job)) && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() =>
                  setConversions((prev) => prev.filter((c) => isActive(c.job)))
                }
              >
                Limpar concluídas
              </button>
            )}
          </div>
          <ul className="conversion-list">
            {conversions.map((c) => {
              const output = outputName(c)
              const warnings =
                c.job.status === 'succeeded' ? warningMessages(c.job.warnings) : []
              return (
                <li key={c.job.id} className="conversion-item">
                  <div className="conversion-text">
                    <span className="conversion-name" title={output ?? undefined}>
                      {c.sourceName} → {targetLabel(c.job.target_format)}
                    </span>
                    <span
                      className={`status conversion-status is-${c.job.status}`}
                      role="status"
                    >
                      {c.job.status === 'failed'
                        ? `${STATUS_LABEL.failed}: ${failureMessage(c.job.error_code)}`
                        : c.job.status === 'succeeded'
                          ? [STATUS_LABEL.succeeded, output].filter(Boolean).join(': ')
                          : STATUS_LABEL[c.job.status]}
                    </span>
                    {warnings.length > 0 && (
                      <ul
                        className="conversion-warnings"
                        aria-label="Avisos da conversão"
                      >
                        {warnings.map((w) => (
                          <li key={w}>{w}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                  {c.job.status === 'succeeded' && c.job.output_document_id && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      aria-label={`Baixar ${output ?? `CSV de ${c.sourceName}`}`}
                      onClick={() => void onDownloadConverted(c)}
                    >
                      <Icon name="download" />
                      Baixar
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      )}

      <section className="card">
        {items === null ? (
          error ? null : (
            <p className="muted">Carregando…</p>
          )
        ) : (
          <>
            {items.length > 0 && (
              <div className="card-head">
                <h2>Seus documentos</h2>
                <span className="count">{items.length}</span>
              </div>
            )}
            <DocumentsTable
              items={items}
              busyId={busyId}
              onDownload={onDownload}
              onDelete={onDelete}
              loadTargets={(doc) => api.conversionTargets(doc.id)}
              loadSheets={(doc) => api.documentSheets(doc.id)}
              onConvert={onConvert}
              convertingIds={
                new Set(
                  conversions
                    .filter((c) => isActive(c.job))
                    .map((c) => c.job.source_document_id),
                )
              }
            />
          </>
        )}
      </section>
    </>
  )
}

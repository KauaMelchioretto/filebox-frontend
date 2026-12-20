import { useState } from 'react'
import { converterNotConfiguredMessage, errorMessage } from '../api/errors'
import type { ConversionTarget, ConversionTargets, DocumentItem } from '../api/types'
import { isConvertible, targetLabel } from '../conversions'
import { compressionPercent, formatBytes, formatDate } from '../format'
import { Icon } from './icons'

interface Props {
  items: DocumentItem[]
  busyId?: string | null
  onDownload: (doc: DocumentItem) => void
  onDelete: (doc: DocumentItem) => void
  /** Destinos aceitos pelo backend; sem ele a ação Converter não aparece. */
  loadTargets?: (doc: DocumentItem) => Promise<ConversionTargets>
  onConvert?: (doc: DocumentItem, target: ConversionTarget) => void
  /** Documentos com conversão em andamento. */
  convertingIds?: ReadonlySet<string>
}

interface Picking {
  id: string
  targets: ConversionTarget[] | null
  error: string | null
}

export function DocumentsTable({
  items,
  busyId,
  onDownload,
  onDelete,
  loadTargets,
  onConvert,
  convertingIds,
}: Props) {
  const [confirming, setConfirming] = useState<string | null>(null)
  const [picking, setPicking] = useState<Picking | null>(null)
  const canConvert = Boolean(loadTargets && onConvert)

  async function startPicking(doc: DocumentItem) {
    if (!loadTargets) return
    setConfirming(null)
    setPicking({ id: doc.id, targets: null, error: null })
    try {
      const { targets, unavailable_reason } = await loadTargets(doc)
      let error = null
      if (unavailable_reason === 'converter_not_configured') {
        error = converterNotConfiguredMessage
      } else if (!targets.length) {
        error = 'Conversão indisponível para este arquivo.'
      }
      setPicking((p) => (p?.id === doc.id ? { id: doc.id, targets, error } : p))
    } catch (err) {
      setPicking((p) =>
        p?.id === doc.id ? { id: doc.id, targets: [], error: errorMessage(err) } : p,
      )
    }
  }

  if (items.length === 0) {
    return (
      <p className="empty">
        Nenhum documento ainda. Use Enviar arquivo para guardar o primeiro.
      </p>
    )
  }

  return (
    <div className="table-wrap">
      <table className="doc-table">
        <caption className="sr-only">Seus documentos</caption>
        <thead>
          <tr>
            <th scope="col">Nome</th>
            <th scope="col" className="num">
              Tamanho
            </th>
            <th scope="col" className="num">
              Armazenado
            </th>
            <th scope="col" className="num">
              Compressão
            </th>
            <th scope="col">Data</th>
            <th scope="col">
              <span className="sr-only">Ações</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((d) => (
            <tr key={d.id}>
              <th scope="row" className="name-cell">
                <span title={d.name}>{d.name}</span>
              </th>
              <td className="num" data-label="Tamanho">
                {formatBytes(d.size)}
              </td>
              <td className="num" data-label="Armazenado">
                {formatBytes(d.stored_size)}
              </td>
              <td className="num saving" data-label="Compressão">
                {compressionPercent(d.size, d.stored_size)}
              </td>
              <td data-label="Data">{formatDate(d.created_at)}</td>
              <td className="actions">
                {picking?.id === d.id ? (
                  <>
                    {picking.targets === null ? (
                      <span className="muted">Verificando formatos…</span>
                    ) : picking.error ? (
                      <span className="muted" role="status">
                        {picking.error}
                      </span>
                    ) : (
                      picking.targets.map((t) => (
                        <button
                          key={t}
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => {
                            setPicking(null)
                            onConvert?.(d, t)
                          }}
                        >
                          Converter para {targetLabel(t)}
                        </button>
                      ))
                    )}
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setPicking(null)}
                    >
                      Cancelar
                    </button>
                  </>
                ) : confirming === d.id ? (
                  <>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      disabled={busyId === d.id}
                      onClick={() => {
                        setConfirming(null)
                        onDelete(d)
                      }}
                    >
                      Confirmar exclusão
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setConfirming(null)}
                    >
                      Cancelar
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={busyId === d.id}
                      aria-label={`Baixar ${d.name}`}
                      onClick={() => onDownload(d)}
                    >
                      <Icon name="download" />
                      Baixar
                    </button>
                    {canConvert && isConvertible(d.name) && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={busyId === d.id || convertingIds?.has(d.id)}
                        aria-label={`Converter ${d.name}`}
                        onClick={() => void startPicking(d)}
                      >
                        <Icon name="convert" />
                        {convertingIds?.has(d.id) ? 'Convertendo…' : 'Converter'}
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      aria-label={`Excluir ${d.name}`}
                      onClick={() => {
                        setPicking(null)
                        setConfirming(d.id)
                      }}
                    >
                      <Icon name="trash" />
                      Excluir
                    </button>
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

import { useState } from 'react'
import type { DocumentItem } from '../api/types'
import { compressionPercent, formatBytes, formatDate } from '../format'
import { Icon } from './icons'

interface Props {
  items: DocumentItem[]
  busyId?: string | null
  onDownload: (doc: DocumentItem) => void
  onDelete: (doc: DocumentItem) => void
}

export function DocumentsTable({ items, busyId, onDownload, onDelete }: Props) {
  const [confirming, setConfirming] = useState<string | null>(null)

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
                {confirming === d.id ? (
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
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      aria-label={`Excluir ${d.name}`}
                      onClick={() => setConfirming(d.id)}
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

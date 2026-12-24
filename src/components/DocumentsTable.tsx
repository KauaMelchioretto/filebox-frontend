import { useState } from 'react'
import { converterNotConfiguredMessage } from '../api/errors'
import type {
  ConversionTarget,
  ConversionTargets,
  DocumentItem,
  SheetList,
} from '../api/types'
import {
  conversionError,
  failureMessage,
  isConvertible,
  sourceFormat,
  targetLabel,
} from '../conversions'
import { SheetField } from '../conversionsSheetField'
import { compressionPercent, formatBytes, formatDate } from '../format'
import { Icon } from './icons'

interface Props {
  items: DocumentItem[]
  busyId?: string | null
  onDownload: (doc: DocumentItem) => void
  onDelete: (doc: DocumentItem) => void
  /** Destinos aceitos pelo backend; sem ele a ação Converter não aparece. */
  loadTargets?: (doc: DocumentItem) => Promise<ConversionTargets>
  /** Abas de um XLSX, consultadas antes de converter para CSV. */
  loadSheets?: (doc: DocumentItem) => Promise<SheetList>
  onConvert?: (doc: DocumentItem, target: ConversionTarget, sheet?: number) => void
  /** Documentos com conversão em andamento. */
  convertingIds?: ReadonlySet<string>
}

interface Picking {
  id: string
  targets: ConversionTarget[] | null
  /** Só em XLSX → CSV. */
  sheets: SheetList | null
  sheet: number | null
  error: string | null
}

/** Id do documento com botão de copiar: o mesmo para o titular e para a administração. */
export function Reference({
  id,
  label,
  caption,
}: {
  id: string
  /** Nome acessível do botão. */
  label: string
  caption?: string
}) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(id)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }
  const button = (
    <button
      type="button"
      className="reference-copy"
      aria-label={copied ? 'Copiado' : label}
      title={copied ? 'Copiado' : 'Copiar'}
      onClick={copy}
    >
      <Icon name={copied ? 'check' : 'copy'} size={14} />
    </button>
  )
  return (
    <div className="reference">
      {caption && (
        <>
          <small>{caption}</small>
          {button}
        </>
      )}
      <code>{id}</code>
      {!caption && button}
    </div>
  )
}

function picksSheet(doc: DocumentItem, targets: ConversionTarget[]): boolean {
  return sourceFormat(doc.name) === 'xlsx' && targets.includes('csv')
}

export function DocumentsTable({
  items,
  busyId,
  onDownload,
  onDelete,
  loadTargets,
  loadSheets,
  onConvert,
  convertingIds,
}: Props) {
  const [confirming, setConfirming] = useState<string | null>(null)
  const [picking, setPicking] = useState<Picking | null>(null)
  const canConvert = Boolean(loadTargets && onConvert)

  async function startPicking(doc: DocumentItem) {
    if (!loadTargets) return
    setConfirming(null)
    const opened: Picking = {
      id: doc.id,
      targets: null,
      sheets: null,
      sheet: null,
      error: null,
    }
    const settle = (result: Partial<Picking>) =>
      setPicking((p) => (p === opened ? { ...opened, ...result } : p))
    setPicking(opened)
    try {
      const { targets, unavailable_reason } = await loadTargets(doc)
      let error = null
      if (unavailable_reason === 'converter_not_configured') {
        error = converterNotConfiguredMessage
      } else if (!targets.length) {
        error = 'Conversão indisponível para este arquivo.'
      }
      if (error || !loadSheets || !picksSheet(doc, targets)) {
        settle({ targets, error })
        return
      }
      const sheets = await loadSheets(doc)
      if (!sheets.sheets.length) {
        error = `Não foi possível converter: ${failureMessage('no_visible_sheet')}.`
      }
      const only = sheets.sheets.length === 1 ? sheets.sheets[0] : undefined
      settle({ targets, sheets, sheet: only?.index ?? null, error })
    } catch (err) {
      settle({ targets: [], error: conversionError(err) })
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
              <th scope="row" className="name-cell" aria-labelledby={`doc-${d.id}`}>
                <span id={`doc-${d.id}`} title={d.name}>
                  {d.name}
                </span>
                <Reference
                  id={d.id}
                  label={`Copiar referência de ${d.name}`}
                  caption="Referência"
                />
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
                      <span className="muted" role="status">
                        Verificando formatos…
                      </span>
                    ) : picking.error ? (
                      <span className="muted" role="status">
                        {picking.error}
                      </span>
                    ) : (
                      <>
                        {picking.sheets && (
                          <SheetField
                            list={picking.sheets}
                            value={picking.sheet}
                            onChange={(sheet) =>
                              setPicking((p) => (p ? { ...p, sheet } : p))
                            }
                          />
                        )}
                        {picking.targets.map((t) => {
                          const sheet =
                            t === 'csv' && picking.sheets ? picking.sheet : null
                          return (
                            <button
                              key={t}
                              type="button"
                              className="btn btn-primary btn-sm"
                              disabled={
                                t === 'csv' && picking.sheets !== null && sheet === null
                              }
                              onClick={() => {
                                setPicking(null)
                                if (sheet === null) onConvert?.(d, t)
                                else onConvert?.(d, t, sheet)
                              }}
                            >
                              Converter para {targetLabel(t)}
                            </button>
                          )
                        })}
                      </>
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

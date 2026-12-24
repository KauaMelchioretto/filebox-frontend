import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { Link } from 'react-router'
import type { ConvertHandle, ConvertPhase } from '../api/client'
import { api } from '../api/endpoints'
import { ApiError, converterNotConfiguredMessage, errorMessage } from '../api/errors'
import type { ConversionFormat, ConversionTarget, SheetList } from '../api/types'
import { Alert } from '../components/ui'
import { Icon } from '../components/icons'
import {
  CONVERTIBLE_ACCEPT,
  conversionError,
  convertedName,
  failureMessage,
  sourceFormat,
  targetLabel,
  warningMessages,
} from '../conversions'
import { SheetField } from '../conversionsSheetField'
import { formatBytes } from '../format'

const SOURCE_LABEL: Record<string, string> = { jpeg: 'JPG/JPEG', md: 'Markdown' }

function sourceLabel(source: string): string {
  return SOURCE_LABEL[source] ?? source.toUpperCase()
}

const PHASES: { key: ConvertPhase; label: string }[] = [
  { key: 'upload', label: 'Envio' },
  { key: 'convert', label: 'Conversão' },
  { key: 'download', label: 'Download' },
]

const PHASE_TEXT: Record<ConvertPhase, string> = {
  upload: 'Enviando o arquivo',
  convert: 'Convertendo no servidor',
  download: 'Recebendo o arquivo convertido',
}

interface Progress {
  phase: ConvertPhase
  fraction: number | null
}

interface Result {
  url: string
  name: string
  size: number
  warnings: string[]
}

/** Um arquivo salvo depois da escolha não pode mais ser lido e parece falha de rede. */
async function sourceError(err: unknown, source: File): Promise<string> {
  if (err instanceof ApiError && err.code === 'network') {
    try {
      await source.slice(0, 1).arrayBuffer()
    } catch (unreadable) {
      if (unreadable instanceof DOMException) {
        return 'O arquivo mudou no disco. Escolha-o de novo.'
      }
    }
  }
  return conversionError(err)
}

/** Destinos possíveis para o arquivo escolhido, ou o motivo de não haver nenhum. */
function optionsFor(
  file: File,
  formats: ConversionFormat[],
): { targets: ConversionTarget[]; problem: string | null } {
  const pairs = formats.filter((f) => f.source === sourceFormat(file.name))
  if (!pairs.length) {
    return {
      targets: [],
      problem:
        'Este tipo de arquivo não pode ser convertido. Veja a lista de formatos aceitos.',
    }
  }
  const available = pairs.filter((f) => f.available)
  if (!available.length) return { targets: [], problem: converterNotConfiguredMessage }
  const fits = available.filter((f) => file.size <= f.max_bytes)
  if (!fits.length) {
    const limit = Math.max(...available.map((f) => f.max_bytes))
    return {
      targets: [],
      problem: `O arquivo tem ${formatBytes(file.size)} e o limite para conversão é ${formatBytes(limit)}.`,
    }
  }
  if (file.size === 0) return { targets: [], problem: 'O arquivo está vazio.' }
  return { targets: fits.map((f) => f.target), problem: null }
}

function picksSheet(file: File, target: ConversionTarget | ''): boolean {
  return target === 'csv' && sourceFormat(file.name) === 'xlsx'
}

export function ConvertPage() {
  const [formats, setFormats] = useState<ConversionFormat[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [target, setTarget] = useState<ConversionTarget | ''>('')
  const [progress, setProgress] = useState<Progress | null>(null)
  const [result, setResult] = useState<Result | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sheets, setSheets] = useState<SheetList | null>(null)
  const [sheet, setSheet] = useState<number | null>(null)
  const [sheetsError, setSheetsError] = useState<string | null>(null)
  const sheetsRequest = useRef<AbortController | null>(null)
  const handle = useRef<ConvertHandle | null>(null)
  const resultUrl = useRef<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let alive = true
    api
      .conversionFormats()
      .then((res) => alive && setFormats(res.formats))
      .catch((err: unknown) => alive && setLoadError(errorMessage(err)))
    return () => {
      alive = false
      handle.current?.abort()
      sheetsRequest.current?.abort()
      if (resultUrl.current) URL.revokeObjectURL(resultUrl.current)
    }
  }, [])

  function clearResult() {
    if (resultUrl.current) URL.revokeObjectURL(resultUrl.current)
    resultUrl.current = null
    setResult(null)
  }

  const options = file && formats ? optionsFor(file, formats) : null
  const busy = progress !== null
  const needsSheet = file !== null && picksSheet(file, target)
  const readingSheets = needsSheet && !sheets && !sheetsError

  function clearSheets() {
    sheetsRequest.current?.abort()
    sheetsRequest.current = null
    setSheets(null)
    setSheet(null)
    setSheetsError(null)
  }

  async function readSheets(source: File) {
    clearSheets()
    const request = new AbortController()
    sheetsRequest.current = request
    try {
      const list = await api.fileSheets(source, request.signal)
      if (request.signal.aborted) return
      if (!list.sheets.length) {
        setSheetsError(
          `Não foi possível converter: ${failureMessage('no_visible_sheet')}.`,
        )
        return
      }
      setSheets(list)
      setSheet(list.sheets.length === 1 ? (list.sheets[0]?.index ?? null) : null)
    } catch (err) {
      const message = await sourceError(err, source)
      if (!request.signal.aborted) setSheetsError(message)
    }
  }

  function prepareSheets(source: File | null, to: ConversionTarget | undefined) {
    if (source && to && picksSheet(source, to)) void readSheets(source)
    else clearSheets()
  }

  function onFile(e: ChangeEvent<HTMLInputElement>) {
    const next = e.target.files?.[0] ?? null
    clearResult()
    setError(null)
    setFile(next)
    const first = next && formats ? optionsFor(next, formats).targets[0] : undefined
    setTarget(first ?? '')
    prepareSheets(next, first)
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (!file || !target || busy || (needsSheet && sheet === null)) return
    clearResult()
    setError(null)
    setProgress({ phase: 'upload', fraction: 0 })
    try {
      const report = (phase: ConvertPhase, fraction: number | null) =>
        setProgress({ phase, fraction })
      handle.current =
        needsSheet && sheet !== null
          ? api.convertFile(file, target, report, sheet)
          : api.convertFile(file, target, report)
      const { blob, name, warnings } = await handle.current.promise
      const url = URL.createObjectURL(blob)
      resultUrl.current = url
      setResult({
        url,
        name: name ?? convertedName(file.name, target),
        size: blob.size,
        warnings: warningMessages(warnings),
      })
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setError('Conversão cancelada.')
      } else {
        setError(await sourceError(err, file))
      }
    } finally {
      handle.current = null
      setProgress(null)
    }
  }

  function reset() {
    clearResult()
    clearSheets()
    setError(null)
    setFile(null)
    setTarget('')
    if (fileInput.current) fileInput.current.value = ''
  }

  const phaseIndex = progress ? PHASES.findIndex((p) => p.key === progress.phase) : -1
  const pct =
    progress?.fraction === null || progress === null
      ? null
      : Math.round(progress.fraction * 100)

  return (
    <>
      <div className="page-head">
        <h1>Converter arquivos</h1>
      </div>

      <div className="grid-2 convert-layout">
        <section className="card convert-help" aria-labelledby="convert-help-title">
          <h2 id="convert-help-title">Como converter</h2>
          <ol className="convert-steps">
            <li>
              Escolha o arquivo no campo <strong>Arquivo para converter</strong>.
            </li>
            <li>Selecione o formato de destino entre as opções disponíveis para ele.</li>
            <li>Se a planilha tiver várias abas, escolha qual vai para o CSV.</li>
            <li>
              Clique em <strong>Converter</strong> e acompanhe o progresso.
            </li>
            <li>Baixe o arquivo convertido quando a conversão terminar.</li>
          </ol>
          <p className="muted">
            O arquivo não fica guardado na sua conta e não usa a sua cota. Para converter
            um documento já guardado, use <strong>Converter</strong> na lista de{' '}
            <Link to="/documents">Documentos</Link>.
          </p>
          <h3 className="convert-formats-title">Formatos aceitos</h3>
          {formats ? (
            <ul className="convert-formats">
              {formats.map((f) => (
                <li
                  key={`${f.source}-${f.target}`}
                  className={f.available ? '' : 'is-off'}
                >
                  <span className="convert-pair">
                    {sourceLabel(f.source)} <span aria-hidden="true">→</span>
                    <span className="sr-only">para</span> {targetLabel(f.target)}
                  </span>
                  <span className="convert-limit">
                    {f.available ? `até ${formatBytes(f.max_bytes)}` : 'indisponível'}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            !loadError && <p className="muted">Carregando formatos…</p>
          )}
        </section>

        <section className="card convert-form" aria-labelledby="convert-form-title">
          <h2 id="convert-form-title">Arquivo</h2>
          {loadError && <Alert>{loadError}</Alert>}
          <form onSubmit={onSubmit} noValidate>
            <div className="field">
              <label htmlFor="convert-file">Arquivo para converter</label>
              <input
                ref={fileInput}
                id="convert-file"
                type="file"
                accept={CONVERTIBLE_ACCEPT}
                // Sem isto o navegador ignora a escolha do mesmo arquivo salvo de novo.
                onClick={(e) => {
                  e.currentTarget.value = ''
                }}
                onChange={onFile}
                disabled={busy || formats === null}
                aria-describedby={options?.problem ? 'convert-file-err' : undefined}
                aria-invalid={options?.problem ? true : undefined}
              />
              {file && (
                <p className="hint">
                  {file.name} · {formatBytes(file.size)}
                </p>
              )}
              {options?.problem && (
                <p className="field-error" id="convert-file-err">
                  {options.problem}
                </p>
              )}
            </div>

            {options && options.targets.length > 0 && (
              <div className="field">
                <label htmlFor="convert-target">Converter para</label>
                <select
                  id="convert-target"
                  value={target}
                  onChange={(e) => {
                    const next = e.target.value as ConversionTarget
                    setTarget(next)
                    prepareSheets(file, next)
                  }}
                  disabled={busy}
                >
                  {options.targets.length > 1 && (
                    <option value="" disabled>
                      Selecione o formato
                    </option>
                  )}
                  {options.targets.map((t) => (
                    <option key={t} value={t}>
                      {targetLabel(t)} (.{t})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {readingSheets && (
              <p className="hint" role="status">
                Lendo as abas da planilha…
              </p>
            )}
            {file && sheetsError && (
              <>
                <Alert>{sheetsError}</Alert>
                <button
                  type="button"
                  className="btn btn-sm sheet-retry"
                  onClick={() => void readSheets(file)}
                >
                  Ler as abas de novo
                </button>
              </>
            )}
            {sheets && (
              <SheetField
                list={sheets}
                value={sheet}
                disabled={busy}
                onChange={(index) => {
                  clearResult()
                  setSheet(index)
                }}
              />
            )}

            {!result && (
              <div className="convert-actions">
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={
                    !file ||
                    !target ||
                    busy ||
                    !!options?.problem ||
                    (needsSheet && sheet === null)
                  }
                >
                  <Icon name="convert" />
                  {busy ? 'Convertendo…' : 'Converter'}
                </button>
                {busy && (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => handle.current?.abort()}
                  >
                    Cancelar
                  </button>
                )}
              </div>
            )}
          </form>

          {progress && (
            <div className="convert-progress" aria-label="Progresso da conversão">
              <ol className="convert-phases">
                {PHASES.map((p, i) => (
                  <li
                    key={p.key}
                    className={
                      i < phaseIndex ? 'is-done' : i === phaseIndex ? 'is-current' : ''
                    }
                    aria-current={i === phaseIndex ? 'step' : undefined}
                  >
                    {p.label}
                  </li>
                ))}
              </ol>
              <div className="upload-row">
                <span role="status">{PHASE_TEXT[progress.phase]}…</span>
                {pct !== null && <span className="upload-pct">{pct}%</span>}
              </div>
              {pct === null ? (
                <progress aria-label="Progresso da conversão" />
              ) : (
                <progress max={100} value={pct} aria-label="Progresso da conversão" />
              )}
            </div>
          )}

          {error && <Alert onClose={() => setError(null)}>{error}</Alert>}

          {result && (
            <div className="convert-result">
              <Alert kind="success">
                Conversão concluída com sucesso. “{result.name}” (
                {formatBytes(result.size)}) está pronto para download.
              </Alert>
              {result.warnings.length > 0 && (
                <ul className="conversion-warnings" aria-label="Avisos da conversão">
                  {result.warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              )}
              <div className="convert-actions">
                <a className="btn btn-primary" href={result.url} download={result.name}>
                  <Icon name="download" />
                  Baixar {result.name}
                </a>
                <button type="button" className="btn btn-ghost" onClick={reset}>
                  Converter outro arquivo
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </>
  )
}

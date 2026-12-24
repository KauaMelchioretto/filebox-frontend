import { ApiError, errorMessage } from './api/errors'
import type { ConversionTarget } from './api/types'

/** Destino oferecido pelo backend para cada extensão de origem (ver issue #15 do backend). */
const SOURCE_TARGET: Record<string, ConversionTarget> = {
  jpg: 'png',
  jpeg: 'png',
  png: 'jpeg',
  csv: 'xlsx',
  xlsx: 'csv',
  docx: 'pdf',
  txt: 'md',
  md: 'html',
  html: 'md',
}

const TARGET_LABEL: Record<ConversionTarget, string> = {
  png: 'PNG',
  jpeg: 'JPEG',
  xlsx: 'XLSX',
  csv: 'CSV',
  pdf: 'PDF',
  md: 'Markdown',
  html: 'HTML',
}

const FAILURE_MESSAGE: Record<string, string> = {
  invalid_file: 'o arquivo está corrompido ou não corresponde à extensão',
  limit_exceeded: 'o arquivo excede os limites de conversão',
  authorization_expired: 'a sessão expirou antes do processamento; tente de novo',
  source_not_found: 'o documento original foi excluído',
  quota_exceeded: 'você atingiu o limite de documentos da conta',
  insufficient_storage: 'não há espaço suficiente no servidor',
  timeout: 'a conversão demorou demais e foi interrompida',
  converter_unavailable: 'o conversor para esse formato está indisponível no servidor',
  conversion_failed: 'não foi possível converter o arquivo',
  password_protected:
    'a planilha está protegida por senha; remova a senha, salve e envie de novo',
  formula_without_cache:
    'há fórmulas sem valor salvo; abra o arquivo na planilha, recalcule, salve e envie de novo',
  no_visible_sheet:
    'a planilha não tem aba visível; reexiba uma aba, salve e envie de novo',
  sheet_not_found: 'a aba escolhida não existe neste arquivo; escolha outra',
  sheet_hidden: 'a aba escolhida está oculta; reexiba a aba, salve e envie de novo',
  empty_sheet: 'a aba escolhida está vazia; escolha outra',
  sheet_required: 'a planilha tem mais de uma aba; escolha qual converter',
}

const WARNING_MESSAGE: Record<string, string> = {
  formatting_lost: 'Cores, larguras e outros formatos não vão para o CSV',
  formula_cached_values:
    'As fórmulas viraram o último valor salvo na planilha, que pode estar desatualizado',
  formula_text_escaped:
    'Textos que pareciam fórmulas ganharam um apóstrofo na frente, por segurança',
  hidden_rows_or_columns_included: 'Linhas ou colunas ocultas da aba foram incluídas',
}

export const CSV_NOTICE = 'O CSV leva só uma aba e perde a formatação.'

function extension(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot < 0 ? '' : name.slice(dot + 1).toLowerCase()
}

/** Indica se vale oferecer a ação; o backend confirma o destino e os limites. */
export function isConvertible(name: string): boolean {
  return extension(name) in SOURCE_TARGET
}

export function targetLabel(target: ConversionTarget): string {
  return TARGET_LABEL[target] ?? target.toUpperCase()
}

/** Nome que o backend dá à cópia convertida: mesmo nome com a nova extensão. */
export function convertedName(name: string, target: ConversionTarget): string {
  const dot = name.lastIndexOf('.')
  return `${dot < 0 ? name : name.slice(0, dot)}.${target}`
}

/** Extensões aceitas pelo seletor de arquivo da conversão avulsa. */
export const CONVERTIBLE_ACCEPT = Object.keys(SOURCE_TARGET)
  .map((ext) => `.${ext}`)
  .join(',')

/** Formato de origem que o backend associa ao nome (`.jpg` vira `jpeg`). */
export function sourceFormat(name: string): string {
  const ext = extension(name)
  return ext === 'jpg' ? 'jpeg' : ext
}

export function isConversionFailure(code: string): boolean {
  return code in FAILURE_MESSAGE
}

export function failureMessage(code: string | undefined): string {
  return (code && FAILURE_MESSAGE[code]) || 'não foi possível converter o arquivo'
}

/** Mensagem para um erro da API durante a conversão ou a leitura das abas. */
export function conversionError(err: unknown): string {
  if (err instanceof ApiError && isConversionFailure(err.code)) {
    return `Não foi possível converter: ${failureMessage(err.code)}.`
  }
  return errorMessage(err)
}

/** Avisos do servidor em português, sem repetição. */
export function warningMessages(codes: readonly string[] | undefined): string[] {
  const texts = (codes ?? []).map(
    (code) =>
      WARNING_MESSAGE[code] ??
      'O servidor fez ajustes nesta conversão; confira o arquivo',
  )
  return [...new Set(texts)]
}

export function hiddenSheetsNote(count: number): string | null {
  if (count <= 0) return null
  return count === 1
    ? 'Uma aba oculta fica de fora.'
    : `${count} abas ocultas ficam de fora.`
}

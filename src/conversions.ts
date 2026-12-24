import type { ConversionTarget } from './api/types'

/** Destino oferecido pelo backend para cada extensão de origem (ver issue #15 do backend). */
const SOURCE_TARGET: Record<string, ConversionTarget> = {
  jpg: 'png',
  jpeg: 'png',
  png: 'jpeg',
  csv: 'xlsx',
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
}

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

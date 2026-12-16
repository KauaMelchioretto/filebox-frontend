const UNITS = ['B', 'KB', 'MB', 'GB', 'TB']

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—'
  let v = bytes
  let i = 0
  while (v >= 1024 && i < UNITS.length - 1) {
    v /= 1024
    i++
  }
  const digits = i === 0 || v >= 100 ? 0 : v >= 10 ? 1 : 2
  return `${v.toLocaleString('pt-BR', { maximumFractionDigits: digits })} ${UNITS[i]}`
}

/** Percentual de economia: quanto o armazenado é menor que o original. */
export function compressionPercent(size: number, stored: number): string {
  if (size <= 0) return '—'
  const saved = Math.round((1 - stored / size) * 100)
  return `${Math.max(saved, 0)}%`
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
}

export const NICKNAME_PATTERN = /^[A-Za-z0-9_.-]{3,32}$/

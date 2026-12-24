import { ApiError, problemFrom } from './errors'
import type { ConversionWarning } from './types'

const TOKEN_KEY = 'filebox.token'
const ACTIVATION_PATH = '/v1/auth/mfa/enroll/confirm'

let renewed: { from: string | null; to: string } | null = null
let activation: Promise<unknown> | null = null

export function apiBase(): string {
  const raw = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8080'
  return raw.replace(/\/+$/, '')
}

export const tokenStore = {
  get: (): string | null => sessionStorage.getItem(TOKEN_KEY),
  set: (token: string) => sessionStorage.setItem(TOKEN_KEY, token),
  clear: () => sessionStorage.removeItem(TOKEN_KEY),
  /** Troca o token da mesma conta. As requisições do anterior passam a usar o novo. */
  renew: (token: string) => {
    renewed = { from: tokenStore.get(), to: token }
    tokenStore.set(token)
  },
}

type UnauthorizedHandler = () => void
let onUnauthorized: UnauthorizedHandler | null = null

export function setUnauthorizedHandler(handler: UnauthorizedHandler | null) {
  onUnauthorized = handler
}

/**
 * Ativar um autenticador encerra a sessão antes de a resposta trazer o token novo.
 * Os 401 que chegam nesse intervalo esperam `task`, que deve gravar o token recebido.
 */
export function holdUnauthorized(task: () => Promise<void>): Promise<void> {
  const running = task()
  activation = running.catch(() => {})
  return running
}

/** Encerra a sessão, ou devolve `true` se a requisição pode ser refeita com o token novo. */
async function handleUnauthorized(token: string | null, path?: string): Promise<boolean> {
  // A própria ativação não pode esperar por si mesma.
  if (path !== ACTIVATION_PATH) await activation
  const current = tokenStore.get()
  if (token !== current) return token === renewed?.from && current === renewed?.to
  tokenStore.clear()
  onUnauthorized?.()
  return false
}

export interface RequestOptions {
  method?: string
  body?: unknown
  /** Corpo binário, no lugar de `body`. */
  file?: Blob
  /** Envia o token Bearer e trata 401 como sessão expirada. Padrão: true. */
  auth?: boolean
  signal?: AbortSignal
}

function parseRetryAfter(res: Pick<Response, 'headers'>): number | undefined {
  const v = Number(res.headers.get('Retry-After'))
  return Number.isFinite(v) && v > 0 ? v : undefined
}

export async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, file, auth = true, signal } = opts
  const headers: Record<string, string> = {
    Accept: 'application/json, application/problem+json',
  }
  if (file) headers['Content-Type'] = 'application/octet-stream'
  else if (body !== undefined) headers['Content-Type'] = 'application/json'
  const token = auth ? tokenStore.get() : null
  if (token) headers.Authorization = `Bearer ${token}`

  let res: Response
  try {
    res = await fetch(`${apiBase()}${path}`, {
      method,
      headers,
      body: file ?? JSON.stringify(body),
      signal,
    })
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e
    throw new ApiError({ status: 0, code: 'network' })
  }

  if (!res.ok) {
    let payload: unknown
    try {
      payload = await res.json()
    } catch {
      payload = undefined
    }
    const err = problemFrom(payload, res.status, parseRetryAfter(res))
    // Senha errada numa confirmação também é 401, mas não encerra a sessão.
    if (res.status === 401 && auth && err.code !== 'invalid_credentials') {
      if (await handleUnauthorized(token, path)) return request<T>(path, opts)
    }
    throw err
  }

  if (res.status === 204) return undefined as T
  try {
    const text = await res.text()
    return (text ? JSON.parse(text) : undefined) as T
  } catch (err) {
    // A conexão também pode cair depois de receber os cabeçalhos de sucesso.
    if (signal?.aborted) throw err
    throw new ApiError({ status: 0, code: 'network' })
  }
}

/** Envia uma parte. Usa XMLHttpRequest para informar os bytes transmitidos. */
export function putChunk<T>(
  path: string,
  bytes: Uint8Array<ArrayBuffer>,
  sha256: string,
  signal: AbortSignal,
  onProgress: (loaded: number) => void,
): Promise<T> {
  const xhr = new XMLHttpRequest()
  return new Promise<T>((resolve, reject) => {
    const abort = () => xhr.abort()
    const network = () => reject(new ApiError({ status: 0, code: 'network' }))
    xhr.open('PUT', `${apiBase()}${path}`)
    const token = tokenStore.get()
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`)
    xhr.setRequestHeader('Content-Type', 'application/octet-stream')
    xhr.setRequestHeader('Accept', 'application/json, application/problem+json')
    xhr.setRequestHeader('X-Chunk-SHA256', sha256)
    xhr.upload.onprogress = (e) => onProgress(e.loaded)
    xhr.onerror = network
    xhr.onabort = () => reject(signal.reason)
    xhr.onloadend = () => signal.removeEventListener('abort', abort)
    xhr.onload = async () => {
      let payload: unknown
      try {
        payload = JSON.parse(xhr.responseText)
      } catch {
        payload = undefined
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        if (payload) resolve(payload as T)
        else network()
        return
      }
      const retry = Number(xhr.getResponseHeader('Retry-After'))
      if (xhr.status === 401 && (await handleUnauthorized(token))) {
        if (signal.aborted) reject(signal.reason)
        else resolve(putChunk<T>(path, bytes, sha256, signal, onProgress))
        return
      }
      reject(problemFrom(payload, xhr.status, retry > 0 ? retry : undefined))
    }
    signal.addEventListener('abort', abort, { once: true })
    xhr.send(bytes)
  })
}

export type ConvertPhase = 'upload' | 'convert' | 'download'

export interface ConvertedFile {
  blob: Blob
  name: string | null
  warnings?: ConversionWarning[]
}

export interface ConvertHandle {
  promise: Promise<ConvertedFile>
  abort: () => void
}

/** Nome do arquivo em `Content-Disposition` (prefere `filename*`). */
export function dispositionName(header: string | null): string | null {
  if (!header) return null
  const star = /filename\*=UTF-8''([^;]+)/i.exec(header)
  if (star?.[1]) {
    try {
      return decodeURIComponent(star[1])
    } catch {
      // cai no filename simples
    }
  }
  return /filename="([^"]*)"/i.exec(header)?.[1] ?? null
}

/**
 * Converte um arquivo sem guardá-lo na conta. Informa o progresso do envio,
 * a espera pela conversão e o recebimento do resultado.
 */
export function convertFile(
  file: File,
  target: string,
  onProgress: (phase: ConvertPhase, fraction: number | null) => void,
  sheet?: number,
): ConvertHandle {
  const xhr = new XMLHttpRequest()
  const promise = new Promise<ConvertedFile>((resolve, reject) => {
    let q = `name=${encodeURIComponent(file.name)}&target=${encodeURIComponent(target)}`
    if (sheet !== undefined) q += `&sheet=${sheet}`
    xhr.open('POST', `${apiBase()}/v1/convert?${q}`)
    xhr.responseType = 'blob'
    const token = tokenStore.get()
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`)
    xhr.setRequestHeader('Content-Type', 'application/octet-stream')
    xhr.setRequestHeader('Accept', 'application/octet-stream, application/problem+json')
    onProgress('upload', 0)
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) onProgress('upload', e.loaded / e.total)
    }
    xhr.upload.onload = () => onProgress('convert', null)
    xhr.onprogress = (e) => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(
          'download',
          e.lengthComputable && e.total > 0 ? e.loaded / e.total : null,
        )
      }
    }
    xhr.onerror = () => reject(new ApiError({ status: 0, code: 'network' }))
    xhr.onabort = () => reject(new DOMException('Conversão cancelada', 'AbortError'))
    xhr.onload = async () => {
      const body = xhr.response as Blob | null
      if (xhr.status >= 200 && xhr.status < 300 && body) {
        onProgress('download', 1)
        resolve({
          blob: body,
          name: dispositionName(xhr.getResponseHeader('Content-Disposition')),
          warnings: (xhr.getResponseHeader('X-Conversion-Warnings') ?? '')
            .split(',')
            .map((w) => w.trim())
            .filter(Boolean) as ConversionWarning[],
        })
        return
      }
      let payload: unknown
      try {
        payload = body ? JSON.parse(await body.text()) : undefined
      } catch {
        payload = undefined
      }
      const retry = Number(xhr.getResponseHeader('Retry-After'))
      if (xhr.status === 401) await handleUnauthorized(token)
      reject(
        problemFrom(
          payload,
          xhr.status,
          Number.isFinite(retry) && retry > 0 ? retry : undefined,
        ),
      )
    }
    xhr.send(file)
  })
  return { promise, abort: () => xhr.abort() }
}

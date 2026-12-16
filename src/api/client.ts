import { ApiError, problemFrom } from './errors'

const TOKEN_KEY = 'filebox.token'

export function apiBase(): string {
  const raw = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8080'
  return raw.replace(/\/+$/, '')
}

export const tokenStore = {
  get: (): string | null => sessionStorage.getItem(TOKEN_KEY),
  set: (token: string) => sessionStorage.setItem(TOKEN_KEY, token),
  clear: () => sessionStorage.removeItem(TOKEN_KEY),
}

type UnauthorizedHandler = () => void
let onUnauthorized: UnauthorizedHandler | null = null

export function setUnauthorizedHandler(handler: UnauthorizedHandler | null) {
  onUnauthorized = handler
}

function handleUnauthorized() {
  tokenStore.clear()
  onUnauthorized?.()
}

export interface RequestOptions {
  method?: string
  body?: unknown
  /** Envia o token Bearer e trata 401 como sessão expirada. Padrão: true. */
  auth?: boolean
  signal?: AbortSignal
}

function parseRetryAfter(res: Pick<Response, 'headers'>): number | undefined {
  const v = Number(res.headers.get('Retry-After'))
  return Number.isFinite(v) && v > 0 ? v : undefined
}

export async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, auth = true, signal } = opts
  const headers: Record<string, string> = {
    Accept: 'application/json, application/problem+json',
  }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (auth) {
    const token = tokenStore.get()
    if (token) headers.Authorization = `Bearer ${token}`
  }

  let res: Response
  try {
    res = await fetch(`${apiBase()}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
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
    if (res.status === 401 && auth) handleUnauthorized()
    throw err
  }

  if (res.status === 204) return undefined as T
  const text = await res.text()
  return (text ? JSON.parse(text) : undefined) as T
}

export interface UploadHandle {
  promise: Promise<unknown>
  abort: () => void
}

/** Envia o arquivo como corpo bruto (XMLHttpRequest, para expor o progresso). */
export function uploadFile<T>(
  file: File,
  onProgress: (fraction: number) => void,
): UploadHandle {
  const xhr = new XMLHttpRequest()
  const promise = new Promise<T>((resolve, reject) => {
    xhr.open('POST', `${apiBase()}/v1/documents?name=${encodeURIComponent(file.name)}`)
    const token = tokenStore.get()
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`)
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream')
    xhr.setRequestHeader('Accept', 'application/json, application/problem+json')
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) onProgress(e.loaded / e.total)
    }
    xhr.onerror = () => reject(new ApiError({ status: 0, code: 'network' }))
    xhr.onabort = () => reject(new DOMException('Envio cancelado', 'AbortError'))
    xhr.onload = () => {
      let payload: unknown
      try {
        payload = xhr.responseText ? JSON.parse(xhr.responseText) : undefined
      } catch {
        payload = undefined
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(1)
        resolve(payload as T)
        return
      }
      const retry = Number(xhr.getResponseHeader('Retry-After'))
      const err = problemFrom(
        payload,
        xhr.status,
        Number.isFinite(retry) && retry > 0 ? retry : undefined,
      )
      if (xhr.status === 401) handleUnauthorized()
      reject(err)
    }
    xhr.send(file)
  })
  return { promise, abort: () => xhr.abort() }
}

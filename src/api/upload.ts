import { createSHA256, sha256 } from 'hash-wasm'
import { apiBase, request, type RequestOptions } from './client'
import { Compressor } from './compression'
import { ApiError } from './errors'
import type { DocumentItem } from './types'

export type Compression = 'auto' | 'identity' | 'zstd'
type Encoding = Exclude<Compression, 'auto'>
export interface Progress {
  phase: 'Preparando' | 'Enviando' | 'Retomando' | 'Finalizando'
  processed: number
  sent: number
  encoding?: Encoding
}

interface Session {
  id: string
  chunk_size: number
  next_index: number
  received_bytes: number
}

interface Checkpoint {
  id: string
  encoding: Encoding
  completing?: boolean
}

const blockSize = 4 * 1024 * 1024

// Arquivos muito compressíveis podem atingir o limite de requisições da API.
// Só repetir quando o limitador recusou a requisição antes de processá-la.
async function sendRequest<T>(
  path: string,
  options: RequestOptions & { signal: AbortSignal },
) {
  const { signal } = options
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted()
    try {
      return await request<T>(path, options)
    } catch (err) {
      if (
        !(err instanceof ApiError) ||
        err.status !== 429 ||
        err.code !== 'too_many_requests' ||
        !err.retryAfter ||
        attempt >= 3
      )
        throw err
      signal.throwIfAborted()
      const delay = err.retryAfter * 1000
      await new Promise<void>((resolve, reject) => {
        const abort = () => {
          clearTimeout(timer)
          reject(signal.reason)
        }
        const timer = setTimeout(() => {
          signal.removeEventListener('abort', abort)
          resolve()
        }, delay)
        signal.addEventListener('abort', abort, { once: true })
      })
    }
  }
}

export class DocumentUpload {
  private key = ''
  private checkpoint?: Checkpoint

  constructor(
    readonly file: File,
    private user: string,
    private mode: Compression,
  ) {}

  private get path() {
    return '/v1/uploads/' + encodeURIComponent(this.checkpoint!.id)
  }

  private save(checkpoint: Checkpoint) {
    this.checkpoint = checkpoint
    sessionStorage.setItem(this.key, JSON.stringify(checkpoint))
  }

  private clear() {
    this.checkpoint = undefined
    sessionStorage.removeItem(this.key)
  }

  async cancel() {
    if (!this.checkpoint) return
    const path = this.path
    this.clear()
    try {
      await request(path, { method: 'DELETE' })
    } catch (err) {
      if (!(err instanceof ApiError && err.status === 404)) throw err
    }
  }

  async send(
    signal: AbortSignal,
    report: (progress: Progress) => void,
  ): Promise<DocumentItem> {
    const { file } = this
    const compressor = new Compressor()
    const original = await createSHA256()
    original.init()
    // Ao selecionar o arquivo novamente, recupera só a sessão deste usuário.
    const identity = [
      apiBase(),
      this.user,
      file.name,
      file.type,
      file.size,
      file.lastModified,
    ]
    this.key = 'filebox.upload.v1.' + (await sha256(JSON.stringify(identity)))
    signal.throwIfAborted()
    const saved = sessionStorage.getItem(this.key)
    if (saved) this.checkpoint = JSON.parse(saved)
    const read = async (offset: number) => {
      signal.throwIfAborted()
      const data = await file.slice(offset, offset + blockSize).arrayBuffer()
      signal.throwIfAborted()
      return new Uint8Array(data)
    }
    try {
      let session: Session
      let firstFrame: Uint8Array<ArrayBuffer> | undefined
      const first = await read(0)
      if (this.checkpoint) {
        session = await sendRequest<Session>(this.path, { signal })
      } else {
        let encoding: Encoding = this.mode === 'zstd' ? 'zstd' : 'identity'
        if (this.mode !== 'identity' && first.length) {
          try {
            firstFrame = await compressor.compress(first, signal)
            if (firstFrame.length < first.length * 0.98) encoding = 'zstd'
          } catch (err) {
            if (this.mode === 'zstd' || signal.aborted) throw err
          }
        }
        if (!file.size) encoding = 'identity'
        signal.throwIfAborted()
        session = await sendRequest<Session>('/v1/uploads', {
          method: 'POST',
          signal,
          body: {
            name: file.name,
            mime_type: file.type || 'application/octet-stream',
            size: file.size,
            encoding,
          },
        })
        this.save({ id: session.id, encoding })
      }
      const { encoding } = this.checkpoint!
      const { chunk_size, next_index, received_bytes } = session
      if (!Number.isSafeInteger(chunk_size) || chunk_size < 1)
        throw new Error('Tamanho de parte inválido.')
      let index = 0
      let sent = 0
      const mismatch = () =>
        new Error(
          'Os dados não correspondem ao envio anterior. Selecione o arquivo original.',
        )
      // next_index conta partes na rede, não blocos originais. Recriamos o fluxo
      // para validar o ponto de retomada e recalcular o SHA-256 do original.
      for (let offset = 0; offset < file.size; offset += blockSize) {
        report({
          phase: index < next_index ? 'Retomando' : 'Enviando',
          processed: offset,
          sent: Math.max(sent, received_bytes),
          encoding,
        })
        const bytes = offset === 0 ? first : await read(offset)
        original.update(bytes)
        const frame =
          encoding === 'identity'
            ? bytes
            : (firstFrame ?? (await compressor.compress(bytes, signal)))
        firstFrame = undefined
        for (let start = 0; start < frame.length; start += chunk_size) {
          signal.throwIfAborted()
          const part = frame.subarray(start, start + chunk_size)
          if (index === next_index && sent !== received_bytes) throw mismatch()
          if (index >= next_index) {
            const ack = await sendRequest<Session>(this.path + '/chunks/' + index, {
              method: 'PUT',
              signal,
              chunk: { bytes: part, sha256: await sha256(part) },
            })
            if (ack.next_index !== index + 1 || ack.received_bytes !== sent + part.length)
              throw mismatch()
          }
          sent += part.length
          index++
        }
      }
      if (index < next_index || (index === next_index && sent !== received_bytes))
        throw mismatch()
      signal.throwIfAborted()
      report({ phase: 'Finalizando', processed: file.size, sent, encoding })
      this.save({ ...this.checkpoint!, completing: true })
      const doc = await sendRequest<DocumentItem>(this.path + '/complete', {
        method: 'POST',
        signal,
        body: { sha256: original.digest('hex') },
      })
      this.clear()
      return doc
    } catch (err) {
      if (err instanceof ApiError && err.status === 404 && this.checkpoint) {
        const uncertain = this.checkpoint.completing
        this.clear()
        throw new Error(
          uncertain
            ? 'Não foi possível confirmar a conclusão. Confira a lista antes de reenviar.'
            : 'A sessão de envio expirou. Selecione o arquivo novamente.',
        )
      }
      throw err
    } finally {
      compressor.close()
    }
  }
}

import { createSHA256, sha256 } from 'hash-wasm'
import { apiBase, putChunk, request } from './client'
import { Compressor } from './compression'
import { ApiError } from './errors'
import type { DocumentItem, Me } from './types'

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
  // Identificam o envio no aviso exibido após recarregar a página.
  name?: string
  user?: string
  api?: string
}

/** Envio interrompido cujo arquivo precisa ser selecionado novamente. */
export interface InterruptedUpload {
  key: string
  id: string
  name: string
  received: number
  completing: boolean
  /** A sessão sumiu durante a finalização: o documento pode ter sido gravado. */
  uncertain: boolean
}

const keyPrefix = 'filebox.upload.v1.'

const blockSize = 4 * 1024 * 1024
const maxPartSize = 2 * blockSize
// Limita quanto do original cabe em uma parte, para o progresso não parar.
const maxPartBlocks = 16

// Arquivos muito compressíveis podem atingir o limite de requisições da API.
// Só repetir quando o limitador recusou a requisição antes de processá-la.
async function retryLimited<T>(signal: AbortSignal, send: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted()
    try {
      return await send()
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

// A cópia de uma aba leva o sessionStorage junto. A trava indica que o envio
// continua ativo ou pausado em outra aba.
const lockName = (id: string) => 'filebox.upload.' + id

async function lockedUploads(): Promise<Set<string | undefined>> {
  const state = await navigator.locks?.query()
  return new Set(state?.held?.map((lock) => lock.name))
}

// A consulta só serve para listar os avisos. Para operar na sessão é preciso
// receber a trava, sem aguardar outra aba terminar o envio.
function acquireUpload(id: string): Promise<(() => void) | null> {
  if (!navigator.locks) return Promise.resolve(() => {})
  return new Promise((resolve, reject) => {
    navigator.locks
      .request(lockName(id), { ifAvailable: true }, (lock) => {
        if (!lock) return resolve(null)
        return new Promise<void>((release) => resolve(release))
      })
      .catch(reject)
  })
}

function readCheckpoint(key: string): Checkpoint | undefined {
  const saved = sessionStorage.getItem(key)
  if (saved === null) return
  try {
    const value = JSON.parse(saved) as Checkpoint | null
    if (
      typeof value?.id === 'string' &&
      value.id &&
      (value.encoding === 'identity' || value.encoding === 'zstd') &&
      (value.name === undefined || typeof value.name === 'string') &&
      (value.completing === undefined || typeof value.completing === 'boolean')
    )
      return value
  } catch {
    // Um registro inválido não deve impedir a recuperação dos outros.
  }
  sessionStorage.removeItem(key)
}

function forget(key: string, id: string | undefined) {
  const saved = readCheckpoint(key)
  // Outro envio do mesmo arquivo pode já ter gravado a própria sessão.
  if (saved && saved.id === id) sessionStorage.removeItem(key)
}

/** Recupera os envios deste usuário que a recarga da página interrompeu. */
export async function findInterrupted(
  user: string,
  signal: AbortSignal,
): Promise<InterruptedUpload[]> {
  const saved = Object.keys(sessionStorage)
    .filter((key) => key.startsWith(keyPrefix))
    .flatMap((key) => {
      const checkpoint = readCheckpoint(key)
      if (!checkpoint?.name || checkpoint.user !== user || checkpoint.api !== apiBase())
        return []
      return [{ ...checkpoint, key, name: checkpoint.name }]
    })
  if (!saved.length) return []
  const locked = await lockedUploads()
  const found = await Promise.all(
    saved.map(async ({ key, id, name, completing = false }) => {
      if (locked.has(lockName(id))) return null
      const item = { key, id, name, received: 0, completing, uncertain: false }
      try {
        const path = '/v1/uploads/' + encodeURIComponent(id)
        const session = await request<Session>(path, { signal })
        return { ...item, received: session.received_bytes }
      } catch (err) {
        // Sem resposta do servidor, a retomada ainda pode ser possível.
        if (!(err instanceof ApiError && err.status === 404)) return item
        if (completing) return { ...item, uncertain: true }
        forget(key, id)
        return null
      }
    }),
  )
  return found.filter((item) => item !== null)
}

export async function discardInterrupted(item: InterruptedUpload) {
  forget(item.key, item.id)
  if (!item.uncertain) await deleteSession(item)
}

async function deleteSession(
  { id, completing }: Pick<Checkpoint, 'id' | 'completing'>,
  held?: () => void,
) {
  const release = held ?? (await acquireUpload(id))
  if (!release) return
  try {
    await request('/v1/uploads/' + encodeURIComponent(id), { method: 'DELETE' })
  } catch (err) {
    if (completing) throw new Error(uncertain)
    if (!(err instanceof ApiError && err.status === 404)) throw err
  } finally {
    release()
  }
}

const uncertain =
  'Não foi possível confirmar a conclusão. Confira a lista antes de reenviar.'

export class DocumentUpload {
  private key = ''
  private checkpoint?: Checkpoint
  private creating?: Promise<Session>
  private unlock?: () => void

  constructor(
    readonly file: File,
    /** Sem o perfil carregado, é consultado no início do envio. */
    private user: string | undefined,
    private mode: Compression,
    private resumeKey?: string,
  ) {}

  private get path() {
    return '/v1/uploads/' + encodeURIComponent(this.checkpoint!.id)
  }

  private save(checkpoint: Checkpoint) {
    this.checkpoint = checkpoint
    sessionStorage.setItem(this.key, JSON.stringify(checkpoint))
  }

  private async lock(id: string, signal?: AbortSignal) {
    if (this.unlock) return
    const release = await acquireUpload(id)
    if (signal?.aborted) {
      release?.()
      signal.throwIfAborted()
    }
    if (!release) {
      this.checkpoint = undefined
      throw new Error('Este envio já está em andamento em outra aba.')
    }
    this.unlock = release
  }

  /** Deixa outra aba, ou um novo login, continuar este envio. */
  async release() {
    if (this.creating) await this.creating.catch(() => {})
    this.unlock?.()
    this.unlock = undefined
  }

  private clear() {
    this.unlock?.()
    this.unlock = undefined
    forget(this.key, this.checkpoint?.id)
    this.checkpoint = undefined
  }

  // Interromper a criação perderia o identificador de uma sessão já aberta no
  // servidor, que contaria no limite por usuário até expirar.
  private async create(encoding: Encoding, signal: AbortSignal) {
    const { file } = this
    const body = {
      name: file.name,
      mime_type: file.type || 'application/octet-stream',
      size: file.size,
      encoding,
    }
    const session = await retryLimited(signal, () =>
      request<Session>('/v1/uploads', { method: 'POST', body }),
    )
    // Mesmo se o usuário pausou durante o POST, a sessão pertence a esta aba.
    await this.lock(session.id)
    const { user } = this
    this.save({ id: session.id, encoding, name: file.name, user, api: apiBase() })
    return session
  }

  async cancel() {
    // Sem criação pendente, apaga o ponto de retomada já nesta chamada, antes
    // que a tela o liste como envio interrompido.
    if (this.creating) await this.creating.catch(() => {})
    if (!this.checkpoint) return
    const { checkpoint, unlock } = this
    this.unlock = undefined
    this.clear()
    await deleteSession(checkpoint, unlock)
  }

  async send(
    signal: AbortSignal,
    report: (progress: Progress) => void,
  ): Promise<DocumentItem> {
    this.user ??= (await request<Me>('/v1/me', { signal })).id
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
    this.key = keyPrefix + (await sha256(JSON.stringify(identity)))
    if (this.resumeKey && this.key !== this.resumeKey)
      throw new Error('Selecione o arquivo original para continuar o envio.')
    await this.creating?.catch(() => {})
    signal.throwIfAborted()
    const checkpoint = this.checkpoint ?? readCheckpoint(this.key)
    if (checkpoint) {
      await this.lock(checkpoint.id, signal)
      signal.throwIfAborted()
      this.checkpoint = checkpoint
    }
    const read = async (offset: number) => {
      signal.throwIfAborted()
      const data = await file.slice(offset, offset + blockSize).arrayBuffer()
      signal.throwIfAborted()
      return new Uint8Array(data)
    }
    try {
      let session: Session | undefined
      let firstFrame: Uint8Array<ArrayBuffer> | undefined
      const first = await read(0)
      if (this.checkpoint) {
        try {
          session = await retryLimited(signal, () =>
            request<Session>(this.path, { signal }),
          )
        } catch (err) {
          const expired = err instanceof ApiError && err.status === 404
          if (!expired || this.checkpoint.completing) throw err
          // Nada foi gravado ainda, então recomeça em uma sessão nova.
          this.clear()
        }
      }
      if (!session) {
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
        this.creating = this.create(encoding, signal)
        try {
          session = await this.creating
        } finally {
          this.creating = undefined
        }
        signal.throwIfAborted()
      }
      const { encoding } = this.checkpoint!
      const { chunk_size, next_index, received_bytes } = session
      if (!Number.isSafeInteger(chunk_size) || chunk_size < 1)
        throw new Error('Tamanho de parte inválido.')
      const partSize = Math.min(chunk_size, maxPartSize)
      let part = new Uint8Array(partSize)
      let filled = 0
      let blocks = 0
      let index = 0
      let sent = 0
      // Trecho do original que a parte em montagem representa.
      let confirmed = 0
      let covered = 0
      const mismatch = () =>
        new Error(
          'Os dados não correspondem ao envio anterior. Selecione o arquivo original.',
        )
      const flush = async () => {
        signal.throwIfAborted()
        const bytes = part.subarray(0, filled)
        const advance = (loaded: number) =>
          report({
            phase: index < next_index ? 'Retomando' : 'Enviando',
            processed: confirmed + (covered - confirmed) * Math.min(1, loaded / filled),
            sent: Math.max(sent + Math.min(loaded, filled), received_bytes),
            encoding,
          })
        if (index === next_index && sent !== received_bytes) throw mismatch()
        advance(0)
        if (index >= next_index) {
          const hash = await sha256(bytes)
          const path = this.path + '/chunks/' + index
          const ack = await retryLimited(signal, () =>
            putChunk<Session>(path, bytes, hash, signal, advance),
          )
          if (ack.next_index !== index + 1 || ack.received_bytes !== sent + filled)
            throw mismatch()
        }
        advance(filled)
        sent += filled
        confirmed = covered
        index++
        blocks = 0
        filled = 0
        part = new Uint8Array(partSize)
      }
      // next_index conta partes na rede, não blocos originais. Recriamos o fluxo
      // para validar o ponto de retomada e recalcular o SHA-256 do original.
      for (let offset = 0; offset < file.size; offset += blockSize) {
        const bytes = offset === 0 ? first : await read(offset)
        original.update(bytes)
        const frame =
          encoding === 'identity'
            ? bytes
            : (firstFrame ?? (await compressor.compress(bytes, signal)))
        firstFrame = undefined
        // Quadros pequenos vão juntos na mesma parte. Uma parte por quadro
        // esgotaria o limite de requisições em arquivos muito compressíveis.
        for (let start = 0; start < frame.length;) {
          const piece = frame.subarray(start, start + partSize - filled)
          part.set(piece, filled)
          filled += piece.length
          start += piece.length
          covered = offset + bytes.length * (start / frame.length)
          if (filled === partSize) await flush()
        }
        if (++blocks >= maxPartBlocks && filled) await flush()
      }
      if (filled) await flush()
      if (index < next_index || (index === next_index && sent !== received_bytes))
        throw mismatch()
      signal.throwIfAborted()
      report({ phase: 'Finalizando', processed: file.size, sent, encoding })
      this.save({ ...this.checkpoint!, completing: true })
      const body = { sha256: original.digest('hex') }
      const doc = await retryLimited(signal, () =>
        request<DocumentItem>(this.path + '/complete', { method: 'POST', signal, body }),
      )
      this.clear()
      return doc
    } catch (err) {
      if (err instanceof ApiError && err.status === 404 && this.checkpoint) {
        const { completing } = this.checkpoint
        this.clear()
        throw new Error(
          completing
            ? uncertain
            : 'A sessão de envio expirou. Selecione o arquivo novamente.',
        )
      }
      throw err
    } finally {
      compressor.close()
    }
  }
}

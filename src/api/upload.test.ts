import { File as NodeFile } from 'node:buffer'
import { createHash } from 'node:crypto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { FetchXhr } from '../test/xhr'
import { Compressor } from './compression'
import { DocumentUpload } from './upload'

const file = new NodeFile(['x'.repeat(128)], 'dados.csv', {
  type: 'text/csv',
}) as unknown as File
const signal = new AbortController().signal
const session = { id: 'abc', chunk_size: 3, next_index: 0, received_bytes: 0 }
const hash = (bytes: string | Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex')
const json = (body: unknown) => Response.json(body)
const frame = new Uint8Array([1, 2, 3, 4, 5])

beforeEach(() => {
  vi.stubGlobal('XMLHttpRequest', FetchXhr)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

it('aguarda Retry-After e repete apenas a parte recusada pelo limitador', async () => {
  vi.useFakeTimers()
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(json({ ...session, chunk_size: 128 }))
    .mockResolvedValueOnce(
      Response.json(
        { code: 'too_many_requests' },
        { status: 429, headers: { 'Retry-After': '2' } },
      ),
    )
    .mockResolvedValueOnce(json({ ...session, next_index: 1, received_bytes: 128 }))
    .mockResolvedValueOnce(json({ name: file.name }))
  vi.stubGlobal('fetch', fetch)
  const pending = new DocumentUpload(file, 'user', 'identity').send(signal, vi.fn())
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
  await vi.advanceTimersByTimeAsync(2000)
  await pending
  expect(fetch.mock.calls[2]).toEqual(fetch.mock.calls[1])
  expect(fetch).toHaveBeenCalledTimes(4)
})

it('envia partes compactadas com seus hashes e confirma com o SHA-256 original', async () => {
  vi.spyOn(Compressor.prototype, 'compress').mockResolvedValue(frame)
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(json(session))
    .mockResolvedValueOnce(json({ ...session, next_index: 1, received_bytes: 3 }))
    .mockResolvedValueOnce(json({ ...session, next_index: 2, received_bytes: 5 }))
    .mockResolvedValueOnce(json({ name: file.name }))
  vi.stubGlobal('fetch', fetch)
  const report = vi.fn()
  const doc = await new DocumentUpload(file, 'user', 'auto').send(signal, report)
  expect(doc.name).toBe(file.name)
  expect(JSON.parse(fetch.mock.calls[0]![1].body)).toEqual({
    name: file.name,
    size: 128,
    mime_type: file.type,
    encoding: 'zstd',
  })
  for (const i of [0, 1]) {
    const [path, options] = fetch.mock.calls[i + 1]!
    const part = frame.slice(3 * i, 3 * i + 3)
    expect(path).toMatch('/v1/uploads/abc/chunks/' + i)
    expect(options.body).toEqual(part)
    expect(options.headers['X-Chunk-SHA256']).toEqual(hash(part))
  }
  expect(JSON.parse(fetch.mock.calls[3]![1].body)).toEqual({
    sha256: hash('x'.repeat(128)),
  })
  expect(report).toHaveBeenLastCalledWith({
    phase: 'Finalizando',
    encoding: 'zstd',
    processed: 128,
    sent: 5,
  })
  expect(sessionStorage.length).toBe(0)
})

it('reconsulta a sessão após perder a resposta e não repete a parte confirmada', async () => {
  vi.spyOn(Compressor.prototype, 'compress').mockResolvedValue(frame)
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(json(session))
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(json({ ...session, next_index: 1, received_bytes: 3 }))
    .mockResolvedValueOnce(json({ ...session, next_index: 2, received_bytes: 5 }))
    .mockResolvedValueOnce(json({ name: file.name }))
  vi.stubGlobal('fetch', fetch)
  await expect(
    new DocumentUpload(file, 'user', 'zstd').send(signal, vi.fn()),
  ).rejects.toMatchObject({ code: 'network' })
  await new DocumentUpload(file, 'user', 'auto').send(signal, vi.fn())
  expect(fetch.mock.calls[2]![0]).toMatch(/uploads\/abc$/)
  expect(fetch.mock.calls[3]![0]).toMatch(/chunks\/1$/)
  expect(fetch.mock.calls[3]![1].body).toEqual(frame.slice(3))
  expect(sessionStorage.length).toBe(0)
})

it('mantém o original se compactar não ajudar e descarta a sessão ao cancelar', async () => {
  vi.spyOn(Compressor.prototype, 'compress').mockResolvedValue(new Uint8Array(129))
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(json(session))
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', fetch)
  const upload = new DocumentUpload(file, 'user', 'auto')
  await expect(upload.send(signal, vi.fn())).rejects.toMatchObject({ code: 'network' })
  expect(JSON.parse(fetch.mock.calls[0]![1].body).encoding).toBe('identity')
  expect(hash(fetch.mock.calls[1]![1].body)).toBe(hash('xxx'))
  await upload.cancel()
  expect(fetch).toHaveBeenLastCalledWith(
    expect.stringMatching(/uploads\/abc$/),
    expect.objectContaining({ method: 'DELETE' }),
  )
  expect(sessionStorage.length).toBe(0)
})

it('não recria o documento se a confirmação se perder e a sessão desaparecer', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(json({ ...session, chunk_size: 128 }))
    .mockResolvedValueOnce(json({ ...session, next_index: 1, received_bytes: 128 }))
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(Response.json({ code: 'not_found' }, { status: 404 }))
  vi.stubGlobal('fetch', fetch)
  const upload = new DocumentUpload(file, 'user', 'identity')
  await expect(upload.send(signal, vi.fn())).rejects.toMatchObject({ code: 'network' })
  await expect(upload.send(signal, vi.fn())).rejects.toThrow('Confira a lista')
  expect(fetch).toHaveBeenCalledTimes(4)
  expect(sessionStorage.length).toBe(0)
})

it('junta quadros pequenos em uma única parte', async () => {
  vi.spyOn(Compressor.prototype, 'compress').mockResolvedValue(frame)
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(json({ ...session, chunk_size: 1024 }))
    .mockResolvedValueOnce(json({ ...session, next_index: 1, received_bytes: 15 }))
    .mockResolvedValueOnce(json({ name: file.name }))
  vi.stubGlobal('fetch', fetch)
  const large = new NodeFile([new Uint8Array(9 * 1024 * 1024)], 'grande.csv')
  await new DocumentUpload(large as unknown as File, 'user', 'zstd').send(signal, vi.fn())
  expect(fetch).toHaveBeenCalledTimes(3)
  expect(fetch.mock.calls[1]![1].body).toEqual(
    new Uint8Array([...frame, ...frame, ...frame]),
  )
})

it('descarta a sessão criada enquanto o envio era cancelado', async () => {
  let created: (res: Response) => void = () => {}
  const fetch = vi.fn((_: string, { method, signal }: RequestInit) =>
    method === 'POST'
      ? new Promise<Response>((resolve, reject) => {
          created = resolve
          signal?.addEventListener('abort', () => reject(signal.reason))
        })
      : Promise.resolve(new Response(null, { status: 204 })),
  )
  vi.stubGlobal('fetch', fetch)
  const active = new AbortController()
  const upload = new DocumentUpload(file, 'user', 'identity')
  const pending = upload.send(active.signal, vi.fn()).catch((err: unknown) => err)
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
  active.abort()
  const cancelled = upload.cancel()
  created(json(session))
  await Promise.all([pending, cancelled])
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(fetch).toHaveBeenLastCalledWith(
    expect.stringMatching(/uploads\/abc$/),
    expect.objectContaining({ method: 'DELETE' }),
  )
  expect(sessionStorage.length).toBe(0)
})

it('recomeça em uma sessão nova quando a anterior expirou', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(json({ ...session, chunk_size: 128 }))
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(Response.json({ code: 'not_found' }, { status: 404 }))
    .mockResolvedValueOnce(json({ ...session, id: 'nova', chunk_size: 128 }))
    .mockResolvedValueOnce(json({ ...session, next_index: 1, received_bytes: 128 }))
    .mockResolvedValueOnce(json({ name: file.name }))
  vi.stubGlobal('fetch', fetch)
  const upload = new DocumentUpload(file, 'user', 'identity')
  await expect(upload.send(signal, vi.fn())).rejects.toMatchObject({ code: 'network' })
  expect((await upload.send(signal, vi.fn())).name).toBe(file.name)
  expect(fetch.mock.calls[4]![0]).toMatch(/uploads\/nova\/chunks\/0$/)
  expect(sessionStorage.length).toBe(0)
})

it('informa o progresso durante a transmissão de um arquivo pequeno', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(json({ ...session, chunk_size: 128 }))
    .mockResolvedValueOnce(json({ ...session, next_index: 1, received_bytes: 128 }))
    .mockResolvedValueOnce(json({ name: file.name }))
  vi.stubGlobal('fetch', fetch)
  const report = vi.fn()
  await new DocumentUpload(file, 'user', 'identity').send(signal, report)
  const during = { phase: 'Enviando', processed: 64, sent: 64, encoding: 'identity' }
  expect(report).toHaveBeenCalledWith(during)
})

it('avisa ao cancelar se o documento pode ter sido salvo', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(json({ ...session, chunk_size: 128 }))
    .mockResolvedValueOnce(json({ ...session, next_index: 1, received_bytes: 128 }))
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(Response.json({ code: 'not_found' }, { status: 404 }))
  vi.stubGlobal('fetch', fetch)
  const upload = new DocumentUpload(file, 'user', 'identity')
  await expect(upload.send(signal, vi.fn())).rejects.toMatchObject({ code: 'network' })
  await expect(upload.cancel()).rejects.toThrow('Confira a lista')
})

it('avisa ao cancelar sem conexão após perder a confirmação', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(json({ ...session, chunk_size: 128 }))
    .mockResolvedValueOnce(json({ ...session, next_index: 1, received_bytes: 128 }))
    .mockRejectedValue(new Error('offline'))
  vi.stubGlobal('fetch', fetch)
  const upload = new DocumentUpload(file, 'user', 'identity')
  await expect(upload.send(signal, vi.fn())).rejects.toMatchObject({ code: 'network' })
  await expect(upload.cancel()).rejects.toThrow('Confira a lista')
})

it('mantém a trava se a pausa ocorrer durante a criação da sessão', async () => {
  let created!: (res: Response) => void
  const fetch = vi.fn(() => new Promise<Response>((resolve) => (created = resolve)))
  vi.stubGlobal('fetch', fetch)
  const held = new Set<string>()
  vi.stubGlobal('navigator', {
    locks: {
      async request(name: string, _: LockOptions, run: LockGrantedCallback<void>) {
        held.add(name)
        await run({ name, mode: 'exclusive' })
        held.delete(name)
      },
    },
  })
  const active = new AbortController()
  const upload = new DocumentUpload(file, 'user', 'identity')
  const pending = upload.send(active.signal, vi.fn()).catch((err: unknown) => err)
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce())
  active.abort()
  created(json(session))
  expect(await pending).toBe(active.signal.reason)
  expect([...held]).toEqual(['filebox.upload.abc'])
  await upload.release()
  expect(held.size).toBe(0)
})

it('não retoma nem cancela a sessão que outra aba está usando', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(json({ ...session, chunk_size: 128 }))
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(json({ ...session, chunk_size: 128 }))
    .mockRejectedValue(new Error('offline'))
  vi.stubGlobal('fetch', fetch)
  await expect(
    new DocumentUpload(file, 'user', 'identity').send(signal, vi.fn()),
  ).rejects.toMatchObject({ code: 'network' })
  vi.stubGlobal('navigator', {
    locks: {
      query: async () => ({ held: [{ name: 'filebox.upload.abc' }] }),
      request: async (_: string, options: LockOptions, run: LockGrantedCallback<void>) =>
        options.ifAvailable ? run(null) : new Promise(() => {}),
    },
  })
  const copy = new DocumentUpload(file, 'user', 'identity')
  await expect(copy.send(signal, vi.fn())).rejects.toThrow(/outra aba/)
  await copy.cancel()
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(sessionStorage.length).toBe(1)
})

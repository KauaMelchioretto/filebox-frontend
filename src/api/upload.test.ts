import { File as NodeFile } from 'node:buffer'
import { createHash } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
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

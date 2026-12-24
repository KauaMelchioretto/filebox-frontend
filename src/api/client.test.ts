import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  dispositionName,
  holdUnauthorized,
  request,
  setUnauthorizedHandler,
  tokenStore,
} from './client'
import { ApiError, errorMessage } from './errors'

function problem(status: number, body: object, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/problem+json', ...headers },
  })
}

describe('api client', () => {
  const fetchMock = vi.fn<typeof fetch>()

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => {
    fetchMock.mockReset()
    vi.unstubAllGlobals()
    setUnauthorizedHandler(null)
  })

  it('envia o token Bearer e usa a base da API', async () => {
    tokenStore.set('abc123')
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ ok: 1 }), { status: 200 }))
    await request('/v1/me')
    const [url, init] = fetchMock.mock.calls[0]!
    expect(String(url)).toMatch(/\/v1\/me$/)
    expect((init!.headers as Record<string, string>).Authorization).toBe('Bearer abc123')
  })

  it('não envia Authorization quando auth=false', async () => {
    tokenStore.set('abc123')
    fetchMock.mockResolvedValue(new Response('{}', { status: 200 }))
    await request('/v1/auth/login', { method: 'POST', body: { a: 1 }, auth: false })
    const init = fetchMock.mock.calls[0]![1]!
    expect((init.headers as Record<string, string>).Authorization).toBeUndefined()
    expect(init.body).toBe('{"a":1}')
  })

  it('interpreta problem+json em ApiError e mapeia a mensagem em pt-BR', async () => {
    fetchMock.mockResolvedValue(
      problem(409, {
        type: 'about:blank',
        title: 'Conflict',
        status: 409,
        code: 'nickname_taken',
      }),
    )
    const err = await request('/v1/auth/register', {
      method: 'POST',
      body: {},
      auth: false,
    }).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect((err as ApiError).code).toBe('nickname_taken')
    expect(errorMessage(err)).toBe('Este apelido já está em uso.')
  })

  it('usa o detail para códigos desconhecidos e inclui Retry-After', async () => {
    fetchMock.mockResolvedValue(
      problem(
        429,
        { title: 'x', status: 429, code: 'too_many_attempts', detail: 'd' },
        { 'Retry-After': '30' },
      ),
    )
    const err = await request('/v1/auth/login', { auth: false }).catch((e: unknown) => e)
    expect(errorMessage(err)).toContain('30s')
    expect(
      errorMessage(
        new ApiError({ status: 400, code: 'novo_codigo', detail: 'Detalhe X' }),
      ),
    ).toBe('Detalhe X')
  })

  it('401 autenticado limpa o token e aciona o handler', async () => {
    tokenStore.set('expirado')
    const handler = vi.fn()
    setUnauthorizedHandler(handler)
    fetchMock.mockResolvedValue(
      problem(401, { title: 'Unauthorized', status: 401, code: 'unauthorized' }),
    )
    await expect(request('/v1/me')).rejects.toBeInstanceOf(ApiError)
    expect(tokenStore.get()).toBeNull()
    expect(handler).toHaveBeenCalledOnce()
  })

  it('senha errada numa confirmação não encerra a sessão', async () => {
    tokenStore.set('valido')
    const handler = vi.fn()
    setUnauthorizedHandler(handler)
    fetchMock.mockResolvedValue(problem(401, { code: 'invalid_credentials' }))
    await expect(request('/v1/me/password', { method: 'POST' })).rejects.toMatchObject({
      code: 'invalid_credentials',
    })
    expect(tokenStore.get()).toBe('valido')
    expect(handler).not.toHaveBeenCalled()
  })

  it('ignora o 401 atrasado de um descarte após trocar de conta', async () => {
    const handler = vi.fn()
    setUnauthorizedHandler(handler)
    tokenStore.set('anterior')
    fetchMock.mockResolvedValue(problem(401, { code: 'unauthorized' }))
    const pending = request('/v1/uploads/abc', { method: 'DELETE' })
    tokenStore.set('atual')
    await expect(pending).rejects.toMatchObject({ status: 401 })
    expect(tokenStore.get()).toBe('atual')
    expect(handler).not.toHaveBeenCalled()
  })

  describe('durante a ativação do autenticador', () => {
    const CONFIRM = '/v1/auth/mfa/enroll/confirm'

    /** Uma consulta recebe 401 enquanto `confirm` espera a resposta. */
    function race(confirm: Promise<Response>) {
      const handler = vi.fn()
      setUnauthorizedHandler(handler)
      tokenStore.set('anterior')
      fetchMock.mockImplementation(async (url, init) => {
        if (String(url).endsWith(CONFIRM)) return confirm
        const { Authorization } = init!.headers as Record<string, string>
        return Authorization === 'Bearer novo'
          ? Response.json({ ok: 1 })
          : problem(401, { code: 'unauthorized' })
      })
      const activation = holdUnauthorized(async () => {
        await request(CONFIRM, { method: 'POST' })
        tokenStore.renew('novo')
      })
      return { handler, activation, other: request('/v1/documents') }
    }

    it('refaz com o token novo a requisição que recebeu 401', async () => {
      let answer: (res: Response) => void = () => {}
      const { handler, activation, other } = race(new Promise((r) => (answer = r)))
      await new Promise((r) => setTimeout(r, 20))
      expect(tokenStore.get()).toBe('anterior')
      answer(Response.json({}))
      await activation
      await expect(other).resolves.toEqual({ ok: 1 })
      expect(tokenStore.get()).toBe('novo')
      expect(handler).not.toHaveBeenCalled()
      expect(fetchMock).toHaveBeenCalledTimes(3)
    })

    it('encerra a sessão se a ativação não trouxe um token', async () => {
      const { handler, activation, other } = race(
        Promise.reject(new TypeError('offline')),
      )
      await expect(activation).rejects.toMatchObject({ code: 'network' })
      await expect(other).rejects.toMatchObject({ status: 401 })
      expect(tokenStore.get()).toBeNull()
      expect(handler).toHaveBeenCalledOnce()
    })

    it('o 401 da própria ativação encerra a sessão sem travar', async () => {
      const { handler, activation, other } = race(
        Promise.resolve(problem(401, { code: 'unauthorized' })),
      )
      await expect(activation).rejects.toMatchObject({ status: 401 })
      await expect(other).rejects.toMatchObject({ status: 401 })
      expect(tokenStore.get()).toBeNull()
      expect(handler).toHaveBeenCalledOnce()
    })
  })

  it('401 de login (auth=false) não dispara o handler', async () => {
    const handler = vi.fn()
    setUnauthorizedHandler(handler)
    fetchMock.mockResolvedValue(
      problem(401, { title: 'x', status: 401, code: 'invalid_credentials' }),
    )
    await expect(
      request('/v1/auth/login', { method: 'POST', body: {}, auth: false }),
    ).rejects.toMatchObject({
      code: 'invalid_credentials',
    })
    expect(handler).not.toHaveBeenCalled()
  })

  it('retorna undefined em 204', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }))
    await expect(
      request<void>('/v1/auth/logout', { method: 'POST' }),
    ).resolves.toBeUndefined()
  })
})

describe('dispositionName', () => {
  it('prefere filename* e cai no filename simples', () => {
    expect(
      dispositionName(
        `attachment; filename="r_latorio.pdf"; filename*=UTF-8''r%C3%A9latorio.pdf`,
      ),
    ).toBe('rélatorio.pdf')
    expect(dispositionName('attachment; filename="notas.html"')).toBe('notas.html')
    expect(dispositionName(null)).toBeNull()
  })
})

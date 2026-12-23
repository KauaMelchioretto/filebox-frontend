import { File as NodeFile } from 'node:buffer'
import { StrictMode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AuthContext, AuthProvider, useAuth, type AuthValue } from '../auth/AuthContext'
import { tokenStore } from '../api/client'
import { api } from '../api/endpoints'
import type { Conversion, DocumentItem } from '../api/types'
import { FetchXhr } from '../test/xhr'
import { UploadProvider } from '../uploads/UploadContext'
import { DocumentsPage } from './DocumentsPage'

const csv: DocumentItem = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'dados.csv',
  mime_type: 'text/csv',
  size: 2048,
  stored_size: 512,
  sha256: 'a'.repeat(64),
  created_at: '2026-01-15T10:30:00Z',
}

const queued: Conversion = {
  id: '33333333-3333-4333-8333-333333333333',
  source_document_id: csv.id,
  target_format: 'xlsx',
  status: 'queued',
  created_at: '2026-01-15T10:31:00Z',
}

function renderPage(
  refreshMe = vi.fn().mockResolvedValue(undefined),
  me: AuthValue['me'] = null,
) {
  vi.spyOn(tokenStore, 'get').mockReturnValue('t')
  const value: AuthValue = {
    token: 't',
    me,
    loading: false,
    login: vi.fn(),
    logout: vi.fn(),
    refreshMe,
  }
  const page = (visible: boolean) => (
    <AuthContext.Provider value={value}>
      <UploadProvider>{visible && <DocumentsPage />}</UploadProvider>
    </AuthContext.Provider>
  )
  const { rerender } = render(page(true))
  return { refreshMe, show: (visible: boolean) => rerender(page(visible)) }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('DocumentsPage › conversões', () => {
  it('avisa quando o conversor de DOCX para PDF não está parametrizado', async () => {
    const docx = { ...csv, name: 'relatorio.DOCX' }
    vi.spyOn(api, 'listDocuments').mockResolvedValue({ items: [docx] })
    vi.spyOn(api, 'conversionTargets').mockResolvedValue({
      targets: [],
      unavailable_reason: 'converter_not_configured',
    })
    renderPage()

    await userEvent.click(
      await screen.findByRole('button', { name: 'Converter relatorio.DOCX' }),
    )

    expect(
      await screen.findByText(
        'Conversão indisponível para este arquivo. Serviço não parametrizado',
      ),
    ).toBeInTheDocument()
  })

  it('enfileira, acompanha e oferece o download da cópia convertida', async () => {
    const list = vi.spyOn(api, 'listDocuments').mockResolvedValue({ items: [csv] })
    vi.spyOn(api, 'conversionTargets').mockResolvedValue({ targets: ['xlsx'] })
    const create = vi.spyOn(api, 'createConversion').mockResolvedValue(queued)
    const poll = vi
      .spyOn(api, 'getConversion')
      .mockResolvedValueOnce({ ...queued, status: 'running' })
      .mockResolvedValue({
        ...queued,
        status: 'succeeded',
        output_document_id: queued.id,
      })
    const { refreshMe } = renderPage()

    await userEvent.click(
      await screen.findByRole('button', { name: 'Converter dados.csv' }),
    )
    await userEvent.click(
      await screen.findByRole('button', { name: 'Converter para XLSX' }),
    )
    expect(create).toHaveBeenCalledWith(csv.id, 'xlsx')
    expect(screen.getByText('Na fila')).toBeInTheDocument()

    expect(
      await screen.findByText('Convertendo', {}, { timeout: 4000 }),
    ).toBeInTheDocument()
    expect(
      await screen.findByText('Concluída: dados.xlsx', {}, { timeout: 4000 }),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Baixar dados.xlsx' })).toBeInTheDocument()
    expect(poll).toHaveBeenCalledWith(queued.id)
    expect(list.mock.calls.length).toBeGreaterThanOrEqual(2)
    expect(refreshMe).toHaveBeenCalled()
  }, 10000)

  it('mostra o motivo quando a conversão falha', async () => {
    vi.spyOn(api, 'listDocuments').mockResolvedValue({ items: [csv] })
    vi.spyOn(api, 'conversionTargets').mockResolvedValue({ targets: ['xlsx'] })
    vi.spyOn(api, 'createConversion').mockResolvedValue(queued)
    vi.spyOn(api, 'getConversion').mockResolvedValue({
      ...queued,
      status: 'failed',
      error_code: 'invalid_file',
    })
    renderPage()

    await userEvent.click(
      await screen.findByRole('button', { name: 'Converter dados.csv' }),
    )
    await userEvent.click(
      await screen.findByRole('button', { name: 'Converter para XLSX' }),
    )
    expect(
      await screen.findByText(/Falhou: o arquivo está corrompido/, {}, { timeout: 4000 }),
    ).toBeInTheDocument()
  }, 10000)
})

describe('DocumentsPage › envio', () => {
  const me = { id: 'u1', nickname: 'alice', role: 'user' } as AuthValue['me']
  const session = { id: 'abc', chunk_size: 8, next_index: 0, received_bytes: 0 }
  const acked = { ...session, next_index: 1, received_bytes: 3 }
  type Reply = () => Response | Promise<Response>

  /** Responde por método e registra a sequência de chamadas. */
  function serve(replies: Record<string, Reply>) {
    const calls: string[] = []
    vi.stubGlobal('XMLHttpRequest', FetchXhr)
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      const call =
        init.method + ' ' + url.replace(/^.*(?=\/v1\/)/, '').replace('/v1/uploads', '')
      calls.push(call)
      return replies[call]!()
    })
    return calls
  }

  async function choose() {
    await userEvent.selectOptions(await screen.findByRole('combobox'), 'identity')
    fireEvent.change(screen.getByLabelText('Enviar arquivo'), {
      target: {
        files: [
          new NodeFile(['a,b'], 'dados.csv', { type: 'text/csv', lastModified: 1 }),
        ],
      },
    })
  }

  const click = (name: string) => userEvent.click(screen.getByRole('button', { name }))

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('preserva o envio para retomar quando o login expira', async () => {
    vi.spyOn(api, 'listDocuments').mockResolvedValue({ items: [] })
    const calls = serve({
      'POST ': () => Response.json(session),
      'PUT /abc/chunks/0': () => Response.json({ code: 'unauthorized' }, { status: 401 }),
    })
    renderPage(undefined, me)
    await choose()
    expect(
      await screen.findByText('Sessão expirada. Entre novamente.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retomar' })).toBeInTheDocument()
    expect(calls).toEqual(['POST ', 'PUT /abc/chunks/0'])
    expect(JSON.parse(Object.values(sessionStorage)[0] as string).id).toBe('abc')
  })

  it('pausa, retoma da mesma sessão e atualiza a lista ao terminar', async () => {
    const list = vi.spyOn(api, 'listDocuments').mockResolvedValue({ items: [] })
    const put = vi
      .fn<Reply>()
      .mockReturnValueOnce(new Promise(() => {}))
      .mockResolvedValue(Response.json(acked))
    const calls = serve({
      'POST ': () => Response.json(session),
      'PUT /abc/chunks/0': put,
      'GET /abc': () => Response.json(session),
      'POST /abc/complete': () => Response.json(csv),
      'GET /v1/me': () => Response.json(me),
    })
    // Sem o perfil carregado, o envio consulta o usuário antes de começar.
    renderPage()
    await choose()
    await waitFor(() => expect(put).toHaveBeenCalled())
    await click('Pausar')
    expect(screen.getByText(/^Pausado/)).toBeInTheDocument()
    await click('Retomar')
    expect(
      await screen.findByText('“dados.csv” enviado com sucesso.'),
    ).toBeInTheDocument()
    expect(calls).toEqual([
      'GET /v1/me',
      'POST ',
      'PUT /abc/chunks/0',
      'GET /abc',
      'PUT /abc/chunks/0',
      'POST /abc/complete',
    ])
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2))
  })

  it('cancela, descarta a sessão e atualiza a lista', async () => {
    const list = vi.spyOn(api, 'listDocuments').mockResolvedValue({ items: [] })
    const calls = serve({
      'POST ': () => Response.json(session),
      'PUT /abc/chunks/0': () => new Promise(() => {}),
      'DELETE /abc': () => new Response(null, { status: 204 }),
    })
    renderPage(undefined, me)
    await choose()
    await waitFor(() => expect(calls).toHaveLength(2))
    await click('Cancelar')
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2))
    expect(calls.at(-1)).toBe('DELETE /abc')
    expect(screen.queryByLabelText('Envio em andamento')).not.toBeInTheDocument()
    expect(sessionStorage.length).toBe(0)
  })

  it('continua o envio ao sair da tela e mostra o resultado na volta', async () => {
    vi.spyOn(api, 'listDocuments').mockResolvedValue({ items: [] })
    let finish: (res: Response) => void = () => {}
    const calls = serve({
      'POST ': () => Response.json(session),
      'PUT /abc/chunks/0': () => new Promise<Response>((resolve) => (finish = resolve)),
      'POST /abc/complete': () => Response.json(csv),
    })
    const { show } = renderPage(undefined, me)
    await choose()
    await waitFor(() => expect(calls).toHaveLength(2))
    show(false)
    expect(screen.queryByLabelText('Envio em andamento')).not.toBeInTheDocument()
    show(true)
    expect(screen.getByLabelText('Envio em andamento')).toBeInTheDocument()
    show(false)
    finish(Response.json(acked))
    await waitFor(() => expect(calls.at(-1)).toBe('POST /abc/complete'))
    show(true)
    expect(
      await screen.findByText('“dados.csv” enviado com sucesso.'),
    ).toBeInTheDocument()
  })

  /** Usa o login real: o 401 e o logout encerram a sessão da página. */
  function renderApp() {
    function Gate() {
      const { token, login, logout } = useAuth()
      if (!token) return <button onClick={() => void login('x', 'y')}>Entrar</button>
      return (
        <>
          <button onClick={() => void logout()}>Sair</button>
          <DocumentsPage />
        </>
      )
    }
    tokenStore.set('t1')
    render(
      <StrictMode>
        <AuthProvider>
          <UploadProvider>
            <Gate />
          </UploadProvider>
        </AuthProvider>
      </StrictMode>,
    )
  }
  const auth = (user: () => AuthValue['me']): Record<string, Reply> => ({
    'GET /v1/me': () =>
      tokenStore.get()
        ? Response.json(user())
        : Response.json({ code: 'unauthorized' }, { status: 401 }),
    'POST /v1/auth/login': () => Response.json({ access_token: 't2' }),
    'POST /v1/auth/logout': () => new Response(null, { status: 204 }),
  })

  it('retoma a mesma sessão depois de um novo login', async () => {
    vi.spyOn(api, 'listDocuments').mockResolvedValue({ items: [] })
    const put = vi
      .fn<Reply>()
      .mockResolvedValueOnce(Response.json({ code: 'unauthorized' }, { status: 401 }))
      .mockResolvedValue(Response.json(acked))
    const calls = serve({
      ...auth(() => me),
      'POST ': () => Response.json(session),
      'PUT /abc/chunks/0': put,
      'GET /abc': () => Response.json(session),
      'POST /abc/complete': () => Response.json(csv),
    })
    renderApp()
    await choose()
    await userEvent.click(await screen.findByRole('button', { name: 'Entrar' }))
    await choose()
    expect(
      await screen.findByText('“dados.csv” enviado com sucesso.'),
    ).toBeInTheDocument()
    expect(calls.filter((c) => c === 'POST ')).toHaveLength(1)
    expect(calls).toContain('GET /abc')
  })

  it('não mostra o envio nem o cancelamento de quem saiu para o próximo usuário', async () => {
    vi.spyOn(api, 'listDocuments').mockResolvedValue({ items: [] })
    let user = me
    let created: (res: Response) => void = () => {}
    const calls = serve({
      ...auth(() => user),
      'POST ': () => new Promise<Response>((resolve) => (created = resolve)),
      'DELETE /abc': () => Response.json({ code: 'unauthorized' }, { status: 401 }),
    })
    renderApp()
    await choose()
    await waitFor(() => expect(calls).toContain('POST '))
    await click('Cancelar')
    await click('Sair')
    await screen.findByRole('button', { name: 'Entrar' })
    created(Response.json(session))
    await waitFor(() => expect(calls).toContain('DELETE /abc'))
    user = { ...me!, id: 'u2', nickname: 'bob' }
    await click('Entrar')
    expect(await screen.findByRole('combobox')).toBeInTheDocument()
    await waitFor(() => expect(calls.at(-1)).toBe('GET /v1/me'))
    expect(screen.queryByText(/Envio interrompido/)).not.toBeInTheDocument()
  })

  it('remove o envio em andamento ao sair da conta', async () => {
    vi.spyOn(api, 'listDocuments').mockResolvedValue({ items: [] })
    const calls = serve({
      ...auth(() => me),
      'POST ': () => Response.json(session),
      'PUT /abc/chunks/0': () => new Promise(() => {}),
    })
    renderApp()
    await choose()
    await waitFor(() => expect(calls).toContain('PUT /abc/chunks/0'))
    expect(screen.getByLabelText('Envio em andamento')).toBeInTheDocument()
    await click('Sair')
    await userEvent.click(await screen.findByRole('button', { name: 'Entrar' }))
    expect(await screen.findByRole('combobox')).toBeInTheDocument()
    expect(screen.queryByLabelText('Envio em andamento')).not.toBeInTheDocument()
  })

  it('mantém o motivo da pausa ao trocar de tela', async () => {
    vi.spyOn(api, 'listDocuments').mockResolvedValue({ items: [] })
    serve({
      'POST ': () => Response.json(session),
      'PUT /abc/chunks/0': () => Promise.reject(new Error('offline')),
    })
    const { show } = renderPage(undefined, me)
    await choose()
    const reason = 'Não foi possível conectar ao servidor.'
    expect(await screen.findByText(reason)).toBeInTheDocument()
    show(false)
    show(true)
    expect(screen.getByText(reason)).toBeInTheDocument()
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import { tokenStore } from '../api/client'
import {
  backupCodes,
  enrollment,
  mfaState,
  problem,
  profile,
  renderApp,
  serve,
} from '../test/app'

const LOGIN = 'POST /v1/auth/login'
const VERIFY = 'POST /v1/auth/mfa/verify'
const START = 'POST /v1/auth/mfa/enroll/start'
const CONFIRM = 'POST /v1/auth/mfa/enroll/confirm'

const challenge = (status: 'mfa_required' | 'enrollment_required', expires_in = 300) =>
  Response.json({ status, challenge_token: 'desafio-1', expires_in })
const me = () => Response.json(profile(mfaState({ enabled: true })))
const activated = () =>
  Response.json({
    status: 'authenticated',
    access_token: 'final',
    token_type: 'Bearer',
    expires_at: '2026-01-01T00:00:00Z',
    recovery_codes: backupCodes,
  })
const verified = (over = {}) =>
  Response.json({ access_token: 'final', recovery_code_used: false, ...over })

let user: UserEvent
beforeEach(() => {
  user = userEvent.setup()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const click = async (name: string) =>
  user.click(await screen.findByRole('button', { name }))
const route = () => screen.getByTestId('rota').textContent
const codeField = () => screen.findByRole('textbox', { name: 'Código do autenticador' })

async function signIn() {
  await user.type(await screen.findByLabelText('Apelido'), 'maria')
  await user.type(screen.getByLabelText('Senha'), 'senha-segura')
  await user.click(screen.getByRole('button', { name: 'Entrar' }))
}

/** Com os códigos na tela, não há por onde sair sem guardá-los. */
function expectLocked() {
  expect(screen.getByRole('banner')).toHaveAttribute('inert')
  expect(screen.queryByRole('link', { name: 'Documentos' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Sair' })).not.toBeInTheDocument()
}

/** Nada além do token final pode sobrar no navegador. */
function expectNoSecretsStored() {
  const stored = JSON.stringify([{ ...sessionStorage }, { ...localStorage }])
  for (const secret of ['desafio-1', enrollment.secret, backupCodes[0], 'senha-segura']) {
    expect(stored).not.toContain(secret)
  }
  expect(document.cookie).toBe('')
  expect(window.location.href).not.toMatch(/desafio|otpauth/)
}

describe('login', () => {
  it('entra direto e volta à rota pedida, com servidor anterior ao 2FA (T14)', async () => {
    serve({
      [LOGIN]: () => Response.json({ access_token: 'antigo', token_type: 'Bearer' }),
      'GET /v1/me': () => Response.json(profile()),
      'GET /v1/convert/formats': () => Response.json({ formats: [] }),
    })
    renderApp('/convert?x=1')
    await signIn()
    await waitFor(() => expect(route()).toBe('/convert?x=1'))
    expect(tokenStore.get()).toBe('antigo')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('ignora destinos externos ao voltar do login', async () => {
    serve({
      [LOGIN]: () => Response.json({ status: 'authenticated', access_token: 't' }),
      'GET /v1/me': me,
    })
    renderApp('/login', { from: '//evil.example/x' })
    await signIn()
    await waitFor(() => expect(route()).toBe('/documents'))
  })

  it('pede o código, aceita colar com espaços e só então cria a sessão', async () => {
    const server = serve({
      [LOGIN]: () => challenge('mfa_required'),
      [VERIFY]: () => verified(),
      'GET /v1/me': me,
    })
    renderApp('/account')
    await signIn()
    const field = await codeField()
    expect(field).toHaveFocus()
    expect(field).toHaveAttribute('inputmode', 'numeric')
    expect(field).toHaveAttribute('autocomplete', 'one-time-code')
    expect(tokenStore.get()).toBeNull()
    expectNoSecretsStored()

    await user.paste(' 012 345 ')
    expect(field).toHaveValue('012345')
    await click('Verificar')
    await waitFor(() => expect(route()).toBe('/account'))
    expect(tokenStore.get()).toBe('final')
    expect(server.to(VERIFY)).toEqual([
      expect.objectContaining({
        body: { challenge_token: 'desafio-1', code: '012345' },
        authorization: undefined,
      }),
    ])
    expectNoSecretsStored()
  })

  it('explica erro, limite e falha de rede, sem reenviar sozinho', async () => {
    const replies = [
      () => problem(422, 'invalid_code'),
      () => problem(429, 'too_many_attempts', { 'Retry-After': '60' }),
      () => Promise.reject(new TypeError('offline')),
    ]
    const server = serve({
      [LOGIN]: () => challenge('mfa_required'),
      [VERIFY]: () => replies.shift()!(),
    })
    renderApp('/login')
    await signIn()
    await user.type(await codeField(), '123')
    await click('Verificar')
    expect(screen.getByText('Digite os seis dígitos do código.')).toBeInTheDocument()
    expect(server.to(VERIFY)).toHaveLength(0)

    for (const [i, text] of [
      /Código inválido/,
      /60s/,
      /Não foi possível conectar/,
    ].entries()) {
      await user.clear(await codeField())
      await user.type(await codeField(), '123456')
      await click('Verificar')
      expect(await screen.findByText(text)).toBeInTheDocument()
      expect(await codeField()).toHaveFocus()
      expect(server.to(VERIFY)).toHaveLength(i + 1)
    }
    await click('Usar código de reserva')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(tokenStore.get()).toBeNull()
  })

  it('volta à senha com explicação quando o desafio expira no servidor (T10)', async () => {
    serve({
      [LOGIN]: () => challenge('mfa_required'),
      [VERIFY]: () => problem(410, 'challenge_expired'),
    })
    renderApp('/login', { from: '/account' })
    await signIn()
    await user.type(await codeField(), '123456')
    await click('Verificar')
    expect(await screen.findByRole('status')).toHaveTextContent(/tempo da segunda etapa/)
    expect(route()).toBe('/login')
    expect(screen.getByLabelText('Apelido')).toHaveValue('maria')
    expect(screen.getByLabelText('Senha')).toHaveValue('')
    expect(screen.getByLabelText('Senha')).toHaveFocus()
  })

  it('volta à senha quando o prazo acaba na tela (T10)', async () => {
    serve({ [LOGIN]: () => challenge('mfa_required', 0.05) })
    renderApp('/login')
    await signIn()
    expect(await screen.findByRole('status')).toHaveTextContent(/tempo da segunda etapa/)
  })

  it('explica a recarga no meio da segunda etapa', async () => {
    serve({})
    renderApp('/login', { notice: 'interrupted' })
    expect(await screen.findByRole('status')).toHaveTextContent(/interrompida/)
    expect(screen.getByLabelText('Senha')).toBeInTheDocument()
  })

  it('aceita código de reserva, mostra quantos restam e sugere a troca', async () => {
    const server = serve({
      [LOGIN]: () => challenge('mfa_required'),
      [VERIFY]: () => verified({ recovery_code_used: true, recovery_codes_remaining: 4 }),
      'GET /v1/me': me,
    })
    renderApp('/login')
    await signIn()
    await click('Usar código de reserva')
    const field = screen.getByRole('textbox', { name: 'Código de reserva' })
    expect(field).toHaveFocus()
    await user.type(field, 'aaaa-bbbb-cccc-ddda')
    await click('Verificar')
    expect(await screen.findByText(/Restam 4 códigos de reserva/)).toBeInTheDocument()
    expect(server.to(VERIFY)[0]!.body).toMatchObject({ code: 'AAAA-BBBB-CCCC-DDDA' })
    expect(tokenStore.get()).toBe('final')
    await click('Trocar autenticador')
    await waitFor(() => expect(route()).toBe('/account'))
  })

  it('sair no aviso do código de reserva volta ao formulário de login', async () => {
    serve({
      [LOGIN]: () => challenge('mfa_required'),
      [VERIFY]: () => verified({ recovery_code_used: true, recovery_codes_remaining: 4 }),
      'GET /v1/me': me,
    })
    renderApp('/login')
    await signIn()
    await user.type(await codeField(), '123456')
    await click('Verificar')
    await screen.findByText(/Restam 4 códigos de reserva/)
    await click('Sair')
    expect(await screen.findByLabelText('Senha')).toBeInTheDocument()
    expect(screen.getByLabelText('Apelido')).toHaveValue('')
    expect(screen.queryByText(/Restam 4 códigos/)).not.toBeInTheDocument()
  })

  it.each(['mfa_required', 'enrollment_required'] as const)(
    'ignora a resposta %s que chega depois de sair da tela',
    async (status) => {
      let answer: (res: Response) => void = () => {}
      serve({ [LOGIN]: () => new Promise<Response>((resolve) => (answer = resolve)) })
      renderApp('/login')
      await signIn()
      await user.click(screen.getByRole('link', { name: 'Esqueci minha senha' }))
      await user.type(await screen.findByLabelText('Apelido'), 'maria')
      await act(async () => {
        answer(challenge(status))
        await new Promise((resolve) => setTimeout(resolve, 20))
      })
      expect(route()).toBe('/recover')
      expect(screen.getByLabelText('Apelido')).toHaveValue('maria')
    },
  )

  it('sair não manda o próximo login para a rota anterior', async () => {
    tokenStore.set('t')
    serve({ 'GET /v1/me': me, [LOGIN]: () => Response.json({ access_token: 't2' }) })
    renderApp('/account')
    await click('Sair')
    await signIn()
    await waitFor(() => expect(route()).toBe('/documents'))
  })
})

describe('configuração obrigatória', () => {
  async function reachScan() {
    await click('Mostrar QR code')
    return codeField()
  }

  it('configura no login e segue à rota pedida sem outro código', async () => {
    const server = serve({
      [LOGIN]: () => challenge('enrollment_required'),
      [START]: () => Response.json(enrollment),
      [CONFIRM]: activated,
      'GET /v1/me': me,
    })
    const writeText = vi.spyOn(navigator.clipboard, 'writeText')
    renderApp('/account')
    await signIn()
    const field = await reachScan()
    expect(screen.getByRole('img', { name: /QR code/ })).toBeInTheDocument()
    expect(screen.getByText('Filebox', { selector: 'dd' })).toBeInTheDocument()
    expect(screen.getByText('maria', { selector: 'dd' })).toBeInTheDocument()
    expect(screen.queryByText(enrollment.secret)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /mostrar a chave/ }))
    expect(screen.getByText(enrollment.secret)).toBeInTheDocument()
    expectNoSecretsStored()

    await user.type(field, '000123')
    await click('Ativar')
    const list = await screen.findByRole('list', { name: 'Códigos de reserva' })
    expect(within(list).getAllByRole('listitem')).toHaveLength(10)
    expect(route()).toBe('/login')
    expect(screen.queryByText(enrollment.secret)).not.toBeInTheDocument()
    expect(server.to(CONFIRM)[0]!.body).toEqual({
      challenge_token: 'desafio-1',
      enrollment_id: 'e1',
      code: '000123',
    })
    await click('Copiar tudo')
    expect(writeText).toHaveBeenCalledWith(backupCodes.join('\n'))
    expectNoSecretsStored()

    expect(screen.getByRole('button', { name: 'Concluir' })).toBeDisabled()
    await user.click(screen.getByRole('checkbox', { name: /Guardei os códigos/ }))
    await click('Concluir')
    await waitFor(() => expect(route()).toBe('/account'))
    expect(tokenStore.get()).toBe('final')
    expect(server.to(VERIFY)).toHaveLength(0)
  })

  it('trava o menu até os códigos serem guardados', async () => {
    let answer: (res: Response) => void = () => {}
    serve({
      [LOGIN]: () => challenge('enrollment_required'),
      [START]: () => Response.json(enrollment),
      [CONFIRM]: () => new Promise<Response>((resolve) => (answer = resolve)),
      'GET /v1/me': me,
    })
    renderApp('/login')
    await signIn()
    await user.type(await reachScan(), '123456')
    const header = screen.getByRole('banner')
    expect(header).not.toHaveAttribute('inert')
    await click('Ativar')
    expect(header).toHaveAttribute('inert')
    answer(activated())
    await screen.findByRole('list', { name: 'Códigos de reserva' })
    expectLocked()
    await user.click(screen.getByRole('checkbox'))
    await click('Concluir')
    expect(await screen.findByRole('link', { name: 'Documentos' })).toBeInTheDocument()
    expect(header).not.toHaveAttribute('inert')
  })

  it('destrava o menu quando a ativação falha', async () => {
    serve({
      [LOGIN]: () => challenge('enrollment_required'),
      [START]: () => Response.json(enrollment),
      [CONFIRM]: () => problem(422, 'invalid_code'),
    })
    renderApp('/login')
    await signIn()
    await user.type(await reachScan(), '123456')
    await click('Ativar')
    await screen.findByText(/Código inválido/)
    expect(screen.getByRole('banner')).not.toHaveAttribute('inert')
  })

  it('baixa os códigos em .txt', async () => {
    let blob: Blob | undefined
    let name = ''
    const createObjectURL = vi.fn((b: Blob) => {
      blob = b
      return 'blob:x'
    })
    vi.stubGlobal(
      'URL',
      Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }),
    )
    const press = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        name = this.download
      })
    serve({
      [LOGIN]: () => challenge('enrollment_required'),
      [START]: () => Response.json(enrollment),
      [CONFIRM]: activated,
      'GET /v1/me': me,
    })
    renderApp('/login')
    await signIn()
    await user.type(await reachScan(), '123456')
    await click('Ativar')
    await click('Baixar .txt')
    expect(name).toBe('filebox-codigos-de-reserva.txt')
    const text = await new Promise((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result)
      reader.readAsText(blob!)
    })
    for (const code of backupCodes) expect(text).toContain(code)
    press.mockRestore()
  })

  it('gera outro QR code quando o prazo acaba, sem sair da tela', async () => {
    let n = 0
    const server = serve({
      [LOGIN]: () => challenge('enrollment_required'),
      [START]: () =>
        Response.json({
          ...enrollment,
          enrollment_id: `e${++n}`,
          expires_in: n === 1 ? 0.05 : 600,
        }),
      [CONFIRM]: activated,
      'GET /v1/me': me,
    })
    renderApp('/login')
    await signIn()
    await click('Mostrar QR code')
    expect(await screen.findByText(/Gere outro QR code/)).toBeInTheDocument()
    await click('Gerar outro QR code')
    await user.type(await codeField(), '123456')
    await click('Ativar')
    await screen.findByRole('list', { name: 'Códigos de reserva' })
    expect(server.to(CONFIRM)[0]!.body).toMatchObject({ enrollment_id: 'e2' })
  })

  it('volta à senha se o próprio desafio expirou, sem laço (T10)', async () => {
    const server = serve({
      [LOGIN]: () => challenge('enrollment_required'),
      [START]: () => problem(410, 'challenge_expired'),
    })
    renderApp('/login')
    await signIn()
    await click('Mostrar QR code')
    expect(await screen.findByRole('status')).toHaveTextContent(/tempo da segunda etapa/)
    expect(route()).toBe('/login')
    expect(server.calls).toHaveLength(2)
  })

  it('não entra quando o servidor está sem a chave do fator (T13)', async () => {
    serve({
      [LOGIN]: () => challenge('enrollment_required'),
      [START]: () => problem(503, 'mfa_unavailable'),
    })
    renderApp('/login')
    await signIn()
    await click('Mostrar QR code')
    expect(await screen.findByRole('alert')).toHaveTextContent(/indisponível no servidor/)
    expect(tokenStore.get()).toBeNull()
  })

  it('retoma pela senha e pelo código quando a resposta da ativação se perde (T13)', async () => {
    let active = false
    const server = serve({
      [LOGIN]: () => challenge(active ? 'mfa_required' : 'enrollment_required'),
      [START]: () => Response.json(enrollment),
      [CONFIRM]: () => {
        if (active) return problem(410, 'challenge_expired')
        active = true
        return Promise.reject(new TypeError('offline'))
      },
      [VERIFY]: () => verified(),
      'GET /v1/me': me,
    })
    renderApp('/login')
    await signIn()
    await user.type(await reachScan(), '123456')
    await click('Ativar')
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /ativação pode ter sido concluída/,
    )
    expect(server.to(CONFIRM)).toHaveLength(1)
    expect(tokenStore.get()).toBeNull()

    await click('Ativar')
    expect(await screen.findByRole('status')).toHaveTextContent(
      /ativação pode ter sido concluída/,
    )
    await user.type(screen.getByLabelText('Senha'), 'senha-segura')
    await click('Entrar')
    await user.type(await codeField(), '654321')
    await click('Verificar')
    await waitFor(() => expect(route()).toBe('/documents'))
    expect(server.to(START)).toHaveLength(1)
  })
})

describe('cadastro', () => {
  async function register() {
    await user.type(await screen.findByLabelText('Apelido'), 'maria')
    await user.type(screen.getByLabelText('Senha'), 'senha-segura')
    await user.click(screen.getByRole('button', { name: 'Criar conta' }))
  }
  const registered = (over = {}) =>
    Response.json(
      { ...profile(), recovery_key: 'CHAVE-FILEBOX', ...over },
      { status: 201 },
    )

  it('mostra a chave, permite sair e retoma no login sem novo convite (T03)', async () => {
    const server = serve({
      'POST /v1/auth/register': () =>
        registered({
          status: 'enrollment_required',
          challenge_token: 'desafio-1',
          expires_in: 600,
        }),
      [LOGIN]: () => challenge('enrollment_required'),
      [START]: () => Response.json(enrollment),
      [CONFIRM]: activated,
      'GET /v1/me': me,
    })
    renderApp('/register')
    await register()
    expect(await screen.findByText('CHAVE-FILEBOX')).toBeInTheDocument()
    expect(screen.getByText(/não redefinem a senha/)).toBeInTheDocument()
    await click('Guardei a chave, continuar')
    await click('Mostrar QR code')
    await codeField()
    await click('Continuar depois')
    await waitFor(() => expect(route()).toBe('/login'))
    expect(tokenStore.get()).toBeNull()
    expect(screen.queryByText('maria', { selector: 'dd' })).not.toBeInTheDocument()

    await signIn()
    await click('Mostrar QR code')
    await user.type(await codeField(), '123456')
    await click('Ativar')
    await user.click(await screen.findByRole('checkbox'))
    await click('Concluir')
    await waitFor(() => expect(route()).toBe('/documents'))
    expect(server.to('POST /v1/auth/register')).toHaveLength(1)
  })

  const enrolling = () =>
    registered({
      status: 'enrollment_required',
      challenge_token: 'desafio-1',
      expires_in: 600,
    })

  it('trava o menu até os códigos serem guardados', async () => {
    serve({
      'POST /v1/auth/register': enrolling,
      [START]: () => Response.json(enrollment),
      [CONFIRM]: activated,
      'GET /v1/me': me,
    })
    renderApp('/register')
    await register()
    await click('Guardei a chave, continuar')
    await click('Mostrar QR code')
    await user.type(await codeField(), '123456')
    await click('Ativar')
    await screen.findByRole('list', { name: 'Códigos de reserva' })
    expectLocked()
  })

  it('ignora o desafio vencido que chega depois de sair da tela', async () => {
    let answer: (res: Response) => void = () => {}
    serve({
      'POST /v1/auth/register': enrolling,
      [START]: () => new Promise<Response>((resolve) => (answer = resolve)),
    })
    renderApp('/register')
    await register()
    await click('Guardei a chave, continuar')
    await click('Mostrar QR code')
    await user.click(screen.getByRole('link', { name: 'Entrar' }))
    await user.click(await screen.findByRole('link', { name: 'Esqueci minha senha' }))
    await act(async () => {
      answer(problem(410, 'challenge_expired'))
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    expect(route()).toBe('/recover')
  })

  it('mantém o fluxo anterior quando o 2FA não é exigido (T14)', async () => {
    serve({ 'POST /v1/auth/register': () => registered() })
    renderApp('/register')
    await register()
    expect(
      await screen.findByRole('link', { name: 'Ir para o login' }),
    ).toBeInTheDocument()
  })
})

it('não libera documentos por rota direta sem sessão (T03)', async () => {
  const server = serve({})
  renderApp('/documents')
  expect(await screen.findByRole('heading', { name: 'Entrar' })).toBeInTheDocument()
  expect(server.calls).toHaveLength(0)
  expect(route()).toBe('/login')
})

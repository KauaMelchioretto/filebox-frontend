import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import { tokenStore } from '../api/client'
import { api } from '../api/endpoints'
import type { Me } from '../api/types'
import {
  backupCodes,
  enrollment,
  mfaState,
  problem,
  profile,
  renderApp,
  serve,
} from '../test/app'

const SNOOZE = 'POST /v1/me/mfa/reminder/snooze'
const TITLE = 'Proteja seus documentos com a verificação em duas etapas'

/** Canal em memória: entrega às outras conexões de mesmo nome, como entre abas. */
class FakeChannel {
  static open = new Set<FakeChannel>()
  onmessage: ((e: { data: unknown }) => void) | null = null
  constructor(readonly name: string) {
    FakeChannel.open.add(this)
  }
  postMessage(data: unknown) {
    for (const other of FakeChannel.open) {
      if (other !== this && other.name === this.name) {
        queueMicrotask(() => act(() => other.onmessage?.({ data })))
      }
    }
  }
  close() {
    FakeChannel.open.delete(this)
  }
}

/** Outra aba com a conta `userId`. */
function otherTab(userId: string, reply?: (event: unknown) => string | undefined) {
  const channel = new FakeChannel(`filebox.mfa.${userId}`)
  const received: unknown[] = []
  channel.onmessage = ({ data }) => {
    received.push(data)
    const answer = reply?.(data)
    if (answer) channel.postMessage(answer)
  }
  return {
    received,
    send: (event: string) => act(async () => channel.postMessage(event)),
  }
}

let user: UserEvent
let current: Me
beforeEach(() => {
  user = userEvent.setup()
  vi.stubGlobal('BroadcastChannel', FakeChannel)
  current = profile(mfaState({ reminder_due: true }))
  tokenStore.set('t')
})
afterEach(() => {
  FakeChannel.open.clear()
  vi.unstubAllGlobals()
})

function setup(routes: Parameters<typeof serve>[0] = {}) {
  return serve({
    'GET /v1/me': () => Response.json(current),
    [SNOOZE]: () => {
      current = profile(mfaState())
      return Response.json({ remind_after: '2026-01-08T00:00:00Z' })
    },
    ...routes,
  })
}

const modal = () => screen.findByRole('dialog', { name: TITLE })
const noModal = () => expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
/** Mais que a espera pela resposta de outras abas. */
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 260)))
const click = async (name: string) =>
  user.click(await screen.findByRole('button', { name }))

describe('lembrete', () => {
  it.each([
    ['botão', () => click('Lembrar em 7 dias')],
    ['X', () => click('Lembrar depois')],
    ['Esc', () => user.keyboard('{Escape}')],
  ])('adia por %s sobre a rota direta e não repete (T04)', async (_, dismiss) => {
    const server = setup()
    const { unmount } = renderApp('/account')
    expect(await modal()).toHaveAccessibleDescription(/sua senha e um código/)
    expect(screen.getByTestId('rota')).toHaveTextContent('/account')
    expect(screen.getByRole('button', { name: 'Ativar agora' })).toHaveFocus()

    await dismiss()
    noModal()
    await waitFor(() => expect(server.to(SNOOZE)).toHaveLength(1))

    await user.click(screen.getByRole('link', { name: 'Documentos' }))
    await settle()
    noModal()
    unmount()
    renderApp('/documents')
    await settle()
    noModal()
    expect(server.to(SNOOZE)).toHaveLength(1)
  })

  it('não reaparece ao recarregar sem resposta', async () => {
    setup()
    const { unmount } = renderApp('/documents')
    await modal()
    unmount()
    renderApp('/documents')
    await settle()
    noModal()
  })

  it('volta uma vez no login seguinte se ainda estiver vencido (T04)', async () => {
    setup({
      [SNOOZE]: () => problem(500, 'internal'),
      'POST /v1/auth/login': () => Response.json({ access_token: 't2' }),
    })
    renderApp('/documents')
    await modal()
    await click('Lembrar em 7 dias')
    expect(await screen.findByText(/pode voltar no próximo login/)).toBeInTheDocument()
    await settle()
    noModal()

    await click('Sair')
    await user.type(await screen.findByLabelText('Apelido'), 'maria')
    await user.type(screen.getByLabelText('Senha'), 'senha-segura')
    await click('Entrar')
    await modal()
  })

  it('isola o lembrete por conta ao trocar de usuário (T05)', async () => {
    setup({ 'POST /v1/auth/login': () => Response.json({ access_token: 't2' }) })
    renderApp('/documents')
    await modal()
    await click('Lembrar em 7 dias')
    await click('Sair')
    current = profile(mfaState({ reminder_due: true }), { id: 'u2', nickname: 'bob' })
    const first = otherTab('u1')
    const second = otherTab('u2')
    await user.type(await screen.findByLabelText('Apelido'), 'bob')
    await user.type(screen.getByLabelText('Senha'), 'senha-segura')
    await click('Entrar')
    await modal()
    expect(first.received).toEqual([])
    expect(second.received).toEqual(['check', 'seen'])
  })

  it('não abre se outra aba da conta já mostra o aviso (T05)', async () => {
    setup()
    const other = otherTab('u1', (event) => (event === 'check' ? 'seen' : undefined))
    renderApp('/documents')
    await waitFor(() => expect(other.received).toEqual(['check']))
    await settle()
    noModal()
  })

  it('fecha quando outra aba dispensa e só troca eventos (T05)', async () => {
    const server = setup()
    const other = otherTab('u1')
    renderApp('/documents')
    await modal()
    await other.send('dismissed')
    await waitFor(noModal)
    expect(server.to(SNOOZE)).toHaveLength(0)
    expect(other.received).toEqual(['check', 'seen'])
  })

  it('some e atualiza o perfil quando outra aba ativa', async () => {
    const server = setup()
    const other = otherTab('u1')
    renderApp('/documents')
    await modal()
    current = profile(mfaState({ enabled: true }))
    await other.send('activated')
    await waitFor(noModal)
    expect(server.to('GET /v1/me')).toHaveLength(2)
  })

  it('espera a chave exibida na tela sair', async () => {
    setup()
    const secret = document.createElement('div')
    secret.className = 'secret'
    document.body.append(secret)
    renderApp('/documents')
    await settle()
    noModal()
    secret.remove()
    expect(
      await screen.findByRole('dialog', { name: TITLE }, { timeout: 2000 }),
    ).toBeInTheDocument()
  })

  it('não aparece com servidor antigo nem com a configuração pausada (T14)', async () => {
    current = profile()
    setup()
    const { unmount } = renderApp('/account')
    await settle()
    noModal()
    expect(
      screen.queryByRole('heading', { name: 'Verificação em duas etapas' }),
    ).not.toBeInTheDocument()
    unmount()
    current = profile(mfaState({ reminder_due: true, available: false }))
    renderApp('/account')
    await settle()
    noModal()
  })
})

describe('ativação pelo lembrete', () => {
  const START = 'POST /v1/auth/mfa/enroll/start'
  const CONFIRM = 'POST /v1/auth/mfa/enroll/confirm'

  async function openWizard() {
    await modal()
    await click('Ativar agora')
    const dialog = within(
      await screen.findByRole('dialog', { name: 'Ativar verificação em duas etapas' }),
    )
    expect(dialog.getByLabelText('Senha')).toHaveFocus()
    await user.type(dialog.getByLabelText('Senha'), 'senha-segura')
    await click('Continuar')
  }

  it('ativa sem perder a rota, troca o token e avisa as outras abas (T06)', async () => {
    const server = setup({
      [START]: () => Response.json(enrollment),
      [CONFIRM]: () => {
        current = profile(mfaState({ enabled: true, recovery_codes_remaining: 10 }))
        return Response.json({ access_token: 'novo', recovery_codes: backupCodes })
      },
    })
    const other = otherTab('u1')
    renderApp('/account')
    await openWizard()
    const field = await screen.findByRole('textbox', { name: 'Código do autenticador' })
    await user.type(field, '012345{Enter}')
    await screen.findByRole('list', { name: 'Códigos de reserva' })
    expect(tokenStore.get()).toBe('novo')
    expect(server.to(START)[0]).toMatchObject({
      body: { password: 'senha-segura' },
      authorization: 'Bearer t',
    })

    // Os códigos só saem da tela com a confirmação de leitura.
    await user.keyboard('{Escape}')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /fechar/i })).not.toBeInTheDocument()
    await user.click(screen.getByRole('checkbox'))
    await click('Concluir')
    noModal()
    expect(screen.getByTestId('rota')).toHaveTextContent('/account')
    expect(server.to(SNOOZE)).toHaveLength(0)
    expect(other.received).toEqual(['check', 'seen', 'activated'])
    expect(await screen.findByText('Ativa')).toBeInTheDocument()
    await waitFor(() =>
      expect(server.to('GET /v1/me').at(-1)?.authorization).toBe('Bearer novo'),
    )
  })

  it('cancelar o assistente descarta o segredo e adia', async () => {
    const server = setup({ [START]: () => Response.json(enrollment) })
    renderApp('/documents')
    await openWizard()
    await user.click(await screen.findByRole('button', { name: /mostrar a chave/ }))
    expect(screen.getByText(enrollment.secret)).toBeInTheDocument()
    await user.keyboard('{Escape}')
    noModal()
    expect(screen.queryByText(enrollment.secret)).not.toBeInTheDocument()
    await waitFor(() => expect(server.to(SNOOZE)).toHaveLength(1))
  })

  it('senha errada não encerra a sessão', async () => {
    setup({ [START]: () => problem(401, 'invalid_credentials') })
    renderApp('/documents')
    await openWizard()
    expect(await screen.findByRole('alert')).toHaveTextContent('Senha incorreta.')
    expect(screen.getByLabelText('Senha')).toHaveFocus()
    expect(tokenStore.get()).toBe('t')
  })

  it('mostra os códigos mesmo se outra requisição receber 401 antes da resposta', async () => {
    let answer: (res: Response) => void = () => {}
    setup({
      [START]: () => Response.json(enrollment),
      [CONFIRM]: () => new Promise<Response>((resolve) => (answer = resolve)),
      'GET /v1/conversions/c1': ({ authorization }) =>
        authorization === 'Bearer novo'
          ? Response.json({ id: 'c1' })
          : problem(401, 'unauthorized'),
    })
    renderApp('/documents')
    await openWizard()
    await user.type(
      await screen.findByRole('textbox', { name: 'Código do autenticador' }),
      '012345{Enter}',
    )
    await screen.findByRole('button', { name: 'Ativando…' })
    const other = api.getConversion('c1').catch(() => null)
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
    answer(Response.json({ access_token: 'novo', recovery_codes: backupCodes }))

    await screen.findByRole('list', { name: 'Códigos de reserva' })
    await expect(other).resolves.toEqual({ id: 'c1' })
    expect(screen.getByTestId('rota')).toHaveTextContent('/documents')
    expect(tokenStore.get()).toBe('novo')
  })

  it('não manda apagar a entrada se o prazo acabar depois de uma resposta perdida', async () => {
    setup({
      [START]: () => Response.json({ ...enrollment, expires_in: 1 }),
      [CONFIRM]: () => Promise.reject(new TypeError('offline')),
    })
    renderApp('/documents')
    await openWizard()
    await user.type(
      await screen.findByRole('textbox', { name: 'Código do autenticador' }),
      '012345{Enter}',
    )
    expect(await screen.findByRole('alert')).toHaveTextContent(/pode ter sido concluída/)
    await screen.findByRole('button', { name: 'Gerar outro QR code' }, { timeout: 3000 })
    const notice = within(screen.getByRole('dialog')).getByRole('status')
    expect(notice).toHaveTextContent(/Não apague a entrada do autenticador/)
    expect(notice).toHaveTextContent(/[Ee]ntre de novo com sua senha/)
    expect(screen.queryByText(/apague a entrada anterior/)).not.toBeInTheDocument()
  })

  it('leva ao login quando a ativação valeu mas a resposta se perdeu (T13)', async () => {
    let active = false
    setup({
      [START]: () => Response.json(enrollment),
      [CONFIRM]: () => {
        if (active) return problem(401, 'unauthorized')
        active = true
        return Promise.reject(new TypeError('offline'))
      },
    })
    renderApp('/documents')
    await openWizard()
    await user.type(
      await screen.findByRole('textbox', { name: 'Código do autenticador' }),
      '012345',
    )
    await click('Ativar')
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /Se voltar à tela de login/,
    )
    await click('Ativar')
    expect(await screen.findByRole('heading', { name: 'Entrar' })).toBeInTheDocument()
    noModal()
    expect(tokenStore.get()).toBeNull()
  })
})

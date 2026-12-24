import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import { tokenStore } from '../api/client'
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

const enabled = mfaState({
  enabled: true,
  can_disable: true,
  confirmed_at: '2026-01-15T10:30:00Z',
  recovery_codes_remaining: 2,
})

let user: UserEvent
let current: Me
beforeEach(() => {
  user = userEvent.setup()
  tokenStore.set('t')
})
afterEach(() => vi.unstubAllGlobals())

function open(routes: Parameters<typeof serve>[0] = {}) {
  const server = serve({ 'GET /v1/me': () => Response.json(current), ...routes })
  renderApp('/account')
  return server
}

const section = () => screen.findByRole('region', { name: 'Verificação em duas etapas' })
const button = (name: string) => screen.queryByRole('button', { name })
const press = async (name: string) =>
  user.click(await screen.findByRole('button', { name }))

async function confirmInDialog(submit: string, code = '123456') {
  const dialog = within(await screen.findByRole('dialog'))
  await user.type(dialog.getByLabelText('Senha'), 'senha-segura')
  await user.type(dialog.getByLabelText('Código do autenticador'), code)
  await user.click(dialog.getByRole('button', { name: submit }))
}

it('mostra estado, reservas e só as ações que a política permite', async () => {
  current = profile({ ...enabled, required: true, can_disable: false })
  open()
  const box = within(await section())
  expect(box.getByText('Ativa')).toBeInTheDocument()
  expect(box.getByText('2')).toBeInTheDocument()
  expect(box.getByText(/Restam poucos códigos/)).toBeInTheDocument()
  expect(box.getByText(/precisa manter a verificação ativa/)).toBeInTheDocument()
  expect(button('Trocar autenticador')).toBeInTheDocument()
  expect(button('Gerar códigos de reserva')).toBeInTheDocument()
  expect(button('Desativar')).not.toBeInTheDocument()
})

it('não oferece ativar quando o servidor pausou a configuração', async () => {
  current = profile(mfaState({ available: false }))
  open()
  expect(
    within(await section()).getByText(/está pausada no servidor/),
  ).toBeInTheDocument()
  expect(button('Ativar')).not.toBeInTheDocument()
})

it('desativa com senha e código', async () => {
  current = profile(enabled)
  const server = open({
    'POST /v1/me/mfa/disable': () => {
      current = profile(mfaState())
      return new Response(null, { status: 204 })
    },
  })
  await press('Desativar')
  expect(screen.getByLabelText('Senha', { selector: '[data-autofocus]' })).toHaveFocus()
  await confirmInDialog('Desativar')
  expect(
    await screen.findByText('Verificação em duas etapas desativada.'),
  ).toBeInTheDocument()
  expect(server.to('POST /v1/me/mfa/disable')[0]!.body).toEqual({
    password: 'senha-segura',
    code: '123456',
  })
  expect(await screen.findByText('Inativa')).toBeInTheDocument()
})

it('gera novas reservas e as exibe uma vez', async () => {
  current = profile(enabled)
  open({
    'POST /v1/me/mfa/recovery-codes/regenerate': () => {
      current = profile({ ...enabled, recovery_codes_remaining: 10 })
      return Response.json({ recovery_codes: backupCodes }, { status: 201 })
    },
  })
  await press('Gerar códigos de reserva')
  await confirmInDialog('Gerar códigos')
  expect(await screen.findByText(backupCodes[9]!)).toBeInTheDocument()
  await user.click(screen.getByRole('checkbox'))
  await press('Concluir')
  expect(screen.queryByText(backupCodes[9]!)).not.toBeInTheDocument()
  expect(within(await section()).getByText('10')).toBeInTheDocument()
})

it('troca o autenticador, com código opcional após entrar com reserva', async () => {
  current = profile(enabled)
  const server = open({
    'POST /v1/auth/mfa/enroll/start': ({ body }) =>
      (body as { code?: string }).code
        ? Response.json(enrollment)
        : problem(403, 'mfa_code_required'),
    'POST /v1/auth/mfa/enroll/confirm': () =>
      Response.json({ access_token: 'novo', recovery_codes: backupCodes }),
  })
  await press('Trocar autenticador')
  const dialog = within(await screen.findByRole('dialog'))
  await user.type(dialog.getByLabelText('Senha'), 'senha-segura')
  await press('Continuar')
  expect(await dialog.findByRole('alert')).toHaveTextContent(/Informe o código/)
  expect(dialog.getByLabelText('Código do autenticador')).toHaveFocus()
  await user.keyboard('123456')
  await press('Continuar')
  await dialog.findByRole('img', { name: /QR code/ })
  await user.type(dialog.getByLabelText('Código do autenticador'), '654321')
  await press('Ativar')
  await user.click(await screen.findByRole('checkbox'))
  await press('Concluir')
  expect(await screen.findByText(/Autenticador trocado/)).toBeInTheDocument()
  expect(tokenStore.get()).toBe('novo')
  expect(server.to('POST /v1/auth/mfa/enroll/confirm')[0]!.authorization).toBe('Bearer t')
})

it('troca de senha pede código e senha errada não encerra a sessão', async () => {
  current = profile(enabled)
  const replies = [
    () => problem(401, 'invalid_credentials'),
    () => new Response(null, { status: 204 }),
  ]
  const server = open({ 'POST /v1/me/password': () => replies.shift()!() })
  await section()
  const form = within(
    screen.getByRole('heading', { name: 'Alterar senha' }).parentElement!,
  )
  await user.type(form.getByLabelText('Senha atual'), 'senha-antiga')
  await user.type(form.getByLabelText('Nova senha'), 'senha-nova-1')
  await user.click(form.getByRole('button', { name: 'Alterar senha' }))
  expect(form.getByText('Digite os seis dígitos do código.')).toBeInTheDocument()
  await user.type(form.getByLabelText('Código do autenticador'), '123456')
  await user.click(form.getByRole('button', { name: 'Alterar senha' }))
  expect(await form.findByRole('alert')).toHaveTextContent('Senha incorreta.')
  expect(tokenStore.get()).toBe('t')
  await user.click(form.getByRole('button', { name: 'Alterar senha' }))
  expect(await form.findByText(/Senha alterada/)).toBeInTheDocument()
  expect(server.to('POST /v1/me/password')[0]!.body).toMatchObject({ code: '123456' })
})

it('nova chave pede código só com o fator ativo e funciona com servidor antigo (T14)', async () => {
  current = profile()
  const server = open({
    'POST /v1/me/recovery-key': () =>
      Response.json({ recovery_key: 'CHAVE-NOVA' }, { status: 201 }),
  })
  await user.type(await screen.findByLabelText('Senha'), 'senha-segura')
  await press('Gerar nova chave')
  expect(await screen.findByText('CHAVE-NOVA')).toBeInTheDocument()
  expect(server.to('POST /v1/me/recovery-key')[0]!.body).toEqual({
    password: 'senha-segura',
  })
  await waitFor(() => expect(screen.getByLabelText('Senha')).toHaveValue(''))
  expect(screen.queryByLabelText('Código do autenticador')).not.toBeInTheDocument()
})

it.each([
  ['Gerar códigos de reserva', 'Gerar códigos', 'recovery-codes/regenerate'],
  ['Desativar', 'Desativar', 'disable'],
])('"%s" não fecha com o pedido em curso', async (action, submit, path) => {
  current = profile(enabled)
  let answer: (res: Response) => void = () => {}
  open({
    [`POST /v1/me/mfa/${path}`]: () =>
      new Promise<Response>((resolve) => (answer = resolve)),
  })
  await press(action)
  expect(button('Fechar')).toBeInTheDocument()
  await confirmInDialog(submit)
  expect(button('Fechar')).not.toBeInTheDocument()
  await user.keyboard('{Escape}')
  expect(screen.getByRole('dialog')).toBeInTheDocument()

  answer(problem(422, 'invalid_code'))
  await user.click(await screen.findByRole('button', { name: 'Fechar' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

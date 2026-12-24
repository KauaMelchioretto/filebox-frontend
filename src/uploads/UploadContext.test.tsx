import { File as NodeFile } from 'node:buffer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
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
import { FetchXhr } from '../test/xhr'

const CREATE = 'POST /v1/uploads'
const STATE = 'GET /v1/uploads/abc'
const PUT = 'PUT /v1/uploads/abc/chunks/0'
const COMPLETE = 'POST /v1/uploads/abc/complete'
const CONFIRM = 'POST /v1/auth/mfa/enroll/confirm'

const session = { id: 'abc', chunk_size: 8, next_index: 0, received_bytes: 0 }
const acked = () => Response.json({ ...session, next_index: 1, received_bytes: 3 })
const stored = () => Response.json({ id: 'd1', name: 'dados.csv' })
const renewed = () => Response.json({ access_token: 'novo', recovery_codes: backupCodes })

/** Resposta que o teste libera quando quiser. */
function later() {
  let answer: (res: Response) => void = () => {}
  const reply = vi.fn(() => new Promise<Response>((resolve) => (answer = resolve)))
  return { reply, answer: (res: Response) => act(async () => answer(res)) }
}

let user: UserEvent
beforeEach(() => {
  user = userEvent.setup()
  tokenStore.set('t')
  vi.stubGlobal('XMLHttpRequest', FetchXhr)
})
afterEach(() => vi.unstubAllGlobals())

const click = async (name: string) =>
  user.click(await screen.findByRole('button', { name }))

/** Começa um envio em Documentos. */
function start(routes: Parameters<typeof serve>[0]) {
  const server = serve({
    'GET /v1/me': () => Response.json(profile(mfaState())),
    'POST /v1/auth/mfa/enroll/start': () => Response.json(enrollment),
    [CREATE]: () => Response.json(session),
    [STATE]: () => Response.json(session),
    [CONFIRM]: renewed,
    ...routes,
  })
  renderApp('/documents')
  return server
}

async function choose() {
  await user.selectOptions(await screen.findByRole('combobox'), 'identity')
  fireEvent.change(screen.getByLabelText('Enviar arquivo'), {
    target: {
      files: [new NodeFile(['a,b'], 'dados.csv', { type: 'text/csv', lastModified: 1 })],
    },
  })
}

/** Vai a Conta e pede a ativação do autenticador. */
async function activate() {
  await user.click(screen.getByRole('link', { name: 'Conta' }))
  await click('Ativar')
  const password = await screen.findByLabelText('Senha', {
    selector: '[data-autofocus]',
  })
  await user.type(password, 'senha-segura')
  await click('Continuar')
  await user.type(await screen.findByLabelText('Código do autenticador'), '123456{Enter}')
}

async function backToDocuments() {
  await user.click(await screen.findByRole('checkbox'))
  await click('Concluir')
  expect(tokenStore.get()).toBe('novo')
  await user.click(screen.getByRole('link', { name: 'Documentos' }))
}

const success = () => screen.findByText('“dados.csv” enviado com sucesso.')

describe('envio durante a ativação do autenticador', () => {
  it('continua a parte em trânsito e termina com o token novo', async () => {
    const put = later()
    const server = start({ [PUT]: put.reply, [COMPLETE]: stored })
    await choose()
    await waitFor(() => expect(put.reply).toHaveBeenCalled())
    await activate()
    await backToDocuments()
    expect(screen.getByLabelText('Envio em andamento')).toBeInTheDocument()

    const profiles = server.to('GET /v1/me').length
    await put.answer(acked())
    expect(await success()).toBeInTheDocument()
    expect(server.to(CREATE)).toHaveLength(1)
    expect(server.to(PUT)).toHaveLength(1)
    expect(server.to(COMPLETE)[0]!.authorization).toBe('Bearer novo')
    // O uso da conta também é atualizado depois da troca.
    await waitFor(() => expect(server.to('GET /v1/me').length).toBeGreaterThan(profiles))
  })

  it('reenvia a parte recusada antes de o token novo chegar', async () => {
    const put = later()
    const confirm = later()
    const server = start({
      [PUT]: (call) => (call.authorization === 'Bearer novo' ? acked() : put.reply()),
      [CONFIRM]: confirm.reply,
      [COMPLETE]: stored,
    })
    await choose()
    await waitFor(() => expect(put.reply).toHaveBeenCalled())
    await activate()
    await waitFor(() => expect(confirm.reply).toHaveBeenCalled())
    await put.answer(problem(401, 'unauthorized'))
    await confirm.answer(renewed())
    await backToDocuments()
    expect(await success()).toBeInTheDocument()
    expect(server.to(PUT).map((c) => c.authorization)).toEqual([
      'Bearer t',
      'Bearer novo',
    ])
    expect(server.to(CREATE)).toHaveLength(1)
  })

  it('não interrompe a finalização em curso', async () => {
    const complete = later()
    const server = start({ [PUT]: acked, [COMPLETE]: complete.reply })
    await choose()
    await waitFor(() => expect(complete.reply).toHaveBeenCalled())
    await activate()
    await waitFor(() => expect(tokenStore.get()).toBe('novo'))
    await complete.answer(stored())
    await backToDocuments()
    expect(await success()).toBeInTheDocument()
    expect(server.to(COMPLETE)).toHaveLength(1)
    expect(screen.queryByLabelText('Envio interrompido')).not.toBeInTheDocument()
  })

  it('mantém o envio pausado, pronto para retomar', async () => {
    const put = later()
    const server = start({
      [PUT]: (call) => (call.authorization === 'Bearer novo' ? acked() : put.reply()),
      [COMPLETE]: stored,
    })
    await choose()
    await waitFor(() => expect(put.reply).toHaveBeenCalled())
    await click('Pausar')
    await activate()
    await backToDocuments()
    expect(screen.getByText(/^Pausado · dados.csv/)).toBeInTheDocument()
    await click('Retomar')
    expect(await success()).toBeInTheDocument()
    expect(server.to(CREATE)).toHaveLength(1)
  })
})

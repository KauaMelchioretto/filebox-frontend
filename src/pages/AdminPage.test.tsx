import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AuthContext, type AuthValue } from '../auth/AuthContext'
import { api } from '../api/endpoints'
import { ApiError } from '../api/errors'
import type { AdminDocument, AdminUser, Me } from '../api/types'
import { DELETION_POLL_MS } from '../admin/UserDetail'
import { AdminPage } from './AdminPage'

const admin: AdminUser = {
  id: '00000000-0000-4000-8000-000000000001',
  nickname: 'chefe',
  role: 'admin',
  created_at: '2026-01-01T10:00:00Z',
  documents: 0,
  stored_bytes: 0,
  max_documents: null,
  status: 'active',
  mfa_enabled: true,
  managed_by_environment: false,
  pending_files: 0,
}
const maria: AdminUser = {
  ...admin,
  id: '00000000-0000-4000-8000-000000000002',
  nickname: 'maria',
  role: 'user',
  documents: 2,
  stored_bytes: 2048,
  mfa_enabled: false,
}
const docA: AdminDocument = {
  id: '11111111-1111-4111-8111-111111111111',
  owner_id: maria.id,
  size: 4096,
  stored_size: 1024,
  created_at: '2026-01-15T10:30:00Z',
  shared: true,
}
const docB: AdminDocument = {
  ...docA,
  id: '22222222-2222-4222-8222-222222222222',
  shared: false,
}

const reauthRequired = () =>
  new ApiError({ status: 403, code: 'reauthentication_required' })

function setup(users: AdminUser[] = [admin, maria], mfa = false) {
  vi.spyOn(api, 'listInvites').mockResolvedValue({ items: [] })
  vi.spyOn(api, 'listUsers').mockResolvedValue({ items: users })
  vi.spyOn(api, 'getUser').mockImplementation(async (id) =>
    users.find((u) => u.id === id)!,
  )
  vi.spyOn(api, 'listUserDocuments').mockResolvedValue({ items: [docA, docB] })
  const me = { id: admin.id, nickname: 'chefe', role: 'admin', mfa: { enabled: mfa } }
  const value = { token: 't', me: me as unknown as Me } as AuthValue
  return render(
    <AuthContext.Provider value={value}>
      <AdminPage />
    </AuthContext.Provider>,
  )
}

const click = async (name: string | RegExp) =>
  userEvent.click(await screen.findByRole('button', { name }))

/** Confirma no diálogo aberto; o botão tem o mesmo nome do que abriu. */
const confirm = (name: string) =>
  userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }))

async function openMaria() {
  await click('Gerenciar maria')
  await screen.findByRole('button', { name: `Excluir documento ${docA.id}` })
}

beforeEach(() => {
  vi.spyOn(api, 'reauthenticate').mockResolvedValue({
    valid_until: '2026-01-15T10:35:00Z',
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('AdminPage › lista e detalhe', () => {
  it('mostra situação e 2FA e mantém convites e cotas', async () => {
    const quota = vi
      .spyOn(api, 'updateUserQuota')
      .mockResolvedValue({ ...maria, max_documents: 5 })
    setup([admin, maria, { ...maria, id: 'x', nickname: 'joao', status: 'inactive' }])
    const row = await screen.findByRole('row', { name: /maria/ })
    expect(within(row).getByText('Ativa')).toBeInTheDocument()
    expect(within(row).getByText('Desligada')).toBeInTheDocument()
    expect(
      within(screen.getByRole('row', { name: /joao/ })).getByText('Inativa'),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Criar convite' })).toBeInTheDocument()

    await userEvent.type(screen.getByLabelText('Máximo de documentos de maria'), '5')
    await userEvent.click(within(row).getByRole('button', { name: 'Salvar' }))
    expect(quota).toHaveBeenCalledWith(maria.id, 5)
  })

  it('abre o detalhe com foco no título e volta à linha', async () => {
    setup()
    await click('Gerenciar maria')
    expect(screen.getByRole('heading', { name: 'maria' })).toHaveFocus()
    expect(await screen.findByText('Conteúdo compartilhado')).toBeInTheDocument()
    expect(screen.getByText(/O nome de cada arquivo é cifrado/)).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Copiar identificador de maria' }),
    ).toBeInTheDocument()
    await click('Voltar aos usuários')
    expect(screen.getByRole('button', { name: 'Gerenciar maria' })).toHaveFocus()
  })

  it('esconde a gestão quando o servidor não informa a situação', async () => {
    const legacy = (u: AdminUser): AdminUser => ({
      id: u.id,
      nickname: u.nickname,
      role: u.role,
      created_at: u.created_at,
      documents: u.documents,
      stored_bytes: u.stored_bytes,
      max_documents: u.max_documents,
    })
    setup([legacy(admin), legacy(maria)])
    expect(
      await screen.findByLabelText('Máximo de documentos de maria'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Gerenciar/ })).not.toBeInTheDocument()
    // A tabela de convites também tem uma coluna Situação.
    expect(screen.queryByRole('columnheader', { name: /2FA/ })).not.toBeInTheDocument()
  })

  it('explica por que a própria conta e a do ambiente não podem ser alteradas', async () => {
    setup([admin, { ...maria, role: 'admin', managed_by_environment: true }])
    await click('Gerenciar chefe')
    expect(screen.getAllByText(/Esta é a sua conta/)).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'Inativar conta' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Excluir conta' })).toBeDisabled()
    await click('Voltar aos usuários')
    await click('Gerenciar maria')
    expect(screen.getAllByText(/definido na configuração do servidor/)).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'Inativar conta' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Excluir conta' })).toBeDisabled()
  })
})

describe('AdminPage › ações', () => {
  it('cancelar não executa nada e o foco começa em Cancelar', async () => {
    const deactivate = vi.spyOn(api, 'deactivateUser')
    setup()
    await openMaria()
    await click('Inativar conta')
    const dialog = screen.getByRole('dialog', { name: 'Inativar a conta “maria”?' })
    expect(within(dialog).getByRole('button', { name: 'Cancelar' })).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Inativar conta' })).toHaveFocus()
    expect(deactivate).not.toHaveBeenCalled()
  })

  it('inativa uma única vez com clique duplo e depois permite ativar', async () => {
    let finish: (u: AdminUser) => void = () => {}
    const deactivate = vi
      .spyOn(api, 'deactivateUser')
      .mockImplementation(() => new Promise((resolve) => (finish = resolve)))
    setup()
    await openMaria()
    await click('Inativar conta')
    const button = within(screen.getByRole('dialog')).getByRole('button', {
      name: 'Inativar conta',
    })
    // Dois cliques antes de o React redesenhar o botão como bloqueado.
    act(() => {
      button.click()
      button.click()
    })
    expect(screen.getByRole('button', { name: 'Inativando…' })).toBeDisabled()
    expect(deactivate).toHaveBeenCalledTimes(1)
    await act(async () => finish({ ...maria, status: 'inactive' }))
    expect(screen.getByText(/Conta inativada/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ativar conta' })).toBeEnabled()
  })

  it('confirma a senha e o código e repete a ação uma única vez', async () => {
    const remove = vi
      .spyOn(api, 'deleteUserDocument')
      .mockRejectedValueOnce(reauthRequired())
      .mockResolvedValue(undefined)
    setup(undefined, true)
    await openMaria()
    await click(`Excluir documento ${docA.id}`)
    const dialog = screen.getByRole('dialog', { name: 'Excluir este documento?' })
    expect(dialog).toHaveTextContent(docA.id)
    expect(dialog).toHaveTextContent('maria')
    expect(dialog).toHaveTextContent(/usa o mesmo conteúdo e continua disponível/)
    await confirm('Excluir documento')

    const password = await screen.findByLabelText('Sua senha')
    expect(password).toHaveFocus()
    await userEvent.type(password, 'senha-de-teste')
    await userEvent.type(screen.getByLabelText('Código de verificação'), '123 456')
    vi.mocked(api.listUserDocuments).mockResolvedValue({ items: [docB] })
    await click('Confirmar e excluir documento')

    expect(await screen.findByText('Documento excluído.')).toBeInTheDocument()
    expect(api.reauthenticate).toHaveBeenCalledExactlyOnceWith({
      password: 'senha-de-teste',
      code: '123456',
    })
    expect(remove).toHaveBeenCalledTimes(2)
    expect(remove).toHaveBeenLastCalledWith(maria.id, docA.id)
    expect(screen.queryByText(docA.id)).not.toBeInTheDocument()
    expect(screen.getByText(docB.id)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Documentos' })).toHaveFocus()
  })

  it('não entra em ciclo se o servidor pedir a senha outra vez', async () => {
    const deactivate = vi
      .spyOn(api, 'deactivateUser')
      .mockImplementation(async () => Promise.reject(reauthRequired()))
    setup()
    await openMaria()
    await click('Inativar conta')
    await confirm('Inativar conta')
    await userEvent.type(await screen.findByLabelText('Sua senha'), 'senha-de-teste')
    expect(screen.queryByLabelText('Código de verificação')).not.toBeInTheDocument()
    await click('Confirmar e inativar conta')
    expect(await screen.findByRole('alert')).toHaveTextContent(/Confirme sua senha/)
    expect(deactivate).toHaveBeenCalledTimes(2)
  })

  it('cancelar a confirmação de senha não repete a ação, nem com resposta atrasada', async () => {
    const deactivate = vi.spyOn(api, 'deactivateUser').mockRejectedValue(reauthRequired())
    let accept: (v: { valid_until: string }) => void = () => {}
    vi.mocked(api.reauthenticate).mockImplementation(
      () => new Promise((resolve) => (accept = resolve)),
    )
    setup()
    await openMaria()
    await click('Inativar conta')
    await confirm('Inativar conta')
    await userEvent.type(await screen.findByLabelText('Sua senha'), 'senha-de-teste')
    await click('Confirmar e inativar conta')
    await click('Cancelar')
    await act(async () => accept({ valid_until: '' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(deactivate).toHaveBeenCalledTimes(1)
  })

  it('mantém o pedido de senha quando ela está errada', async () => {
    const deactivate = vi.spyOn(api, 'deactivateUser').mockRejectedValue(reauthRequired())
    vi.mocked(api.reauthenticate).mockRejectedValue(
      new ApiError({ status: 401, code: 'invalid_credentials' }),
    )
    setup()
    await openMaria()
    await click('Inativar conta')
    await confirm('Inativar conta')
    await userEvent.type(await screen.findByLabelText('Sua senha'), 'senha-errada')
    await click('Confirmar e inativar conta')
    expect(await screen.findByRole('alert')).toHaveTextContent('Senha incorreta.')
    expect(screen.getByLabelText('Sua senha')).toHaveValue('')
    expect(screen.getByLabelText('Sua senha')).toHaveFocus()
    expect(deactivate).toHaveBeenCalledTimes(1)
  })
})

describe('AdminPage › respostas atrasadas', () => {
  it('mostra os documentos mesmo se a conta for ativada antes de a carga terminar', async () => {
    const inactive: AdminUser = { ...maria, status: 'inactive' }
    vi.spyOn(api, 'activateUser').mockResolvedValue(maria)
    setup([admin, inactive])
    let finish: (list: { items: AdminDocument[] }) => void = () => {}
    vi.mocked(api.listUserDocuments).mockImplementation(
      () => new Promise((resolve) => (finish = resolve)),
    )
    await click('Gerenciar maria')
    await click('Ativar conta')
    await confirm('Ativar conta')
    expect(await screen.findByText(/Conta ativada/)).toBeInTheDocument()
    await act(async () => finish({ items: [docA] }))

    expect(screen.getByText(docA.id)).toBeInTheDocument()
    expect(screen.queryByText('Carregando…')).not.toBeInTheDocument()
    // A situação pedida antes da ativação não vale mais.
    expect(screen.getByRole('button', { name: 'Inativar conta' })).toBeInTheDocument()
  })

  it('não fecha o detalhe de outra conta quando a exclusão termina', async () => {
    let fail: (err: unknown) => void = () => {}
    vi.spyOn(api, 'deleteUser').mockImplementation(
      () => new Promise((_, reject) => (fail = reject)),
    )
    setup([
      admin,
      { ...maria, status: 'deleting' },
      { ...maria, id: 'x', nickname: 'joao' },
    ])
    await click('Gerenciar maria')
    await click('Tentar novamente')
    await click('Voltar aos usuários')
    await click('Gerenciar joao')
    await click('Inativar conta')
    await act(async () => fail(new ApiError({ status: 404, code: 'not_found' })))

    expect(
      screen.getByRole('dialog', { name: 'Inativar a conta “joao”?' }),
    ).toBeInTheDocument()
    await confirm('Cancelar')
    await click('Voltar aos usuários')
    expect(
      screen.getByText('Conta “maria” excluída definitivamente.'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('row', { name: /maria/ })).not.toBeInTheDocument()
  })
})

describe('AdminPage › exclusão de conta', () => {
  const deleting: AdminUser = {
    ...maria,
    status: 'deleting',
    documents: 0,
    stored_bytes: 0,
    pending_files: 2,
  }
  const tick = (ms = DELETION_POLL_MS) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms)
    })

  it('mostra o impacto e só libera com o apelido exato', async () => {
    const remove = vi.spyOn(api, 'deleteUser').mockResolvedValue(deleting)
    setup()
    await openMaria()
    await click('Excluir conta')
    const dialog = screen.getByRole('dialog', {
      name: 'Excluir a conta “maria” para sempre?',
    })
    expect(dialog).toHaveTextContent('2 documentos (2 KB armazenados)')
    expect(within(dialog).getByRole('button', { name: 'Cancelar' })).toHaveFocus()
    const button = within(dialog).getByRole('button', { name: 'Excluir conta' })
    const field = within(dialog).getByLabelText('Digite maria para confirmar')
    expect(button).toBeDisabled()
    await userEvent.type(field, 'Maria{Enter}')
    expect(within(dialog).getByText('O apelido não confere.')).toBeInTheDocument()
    expect(button).toBeDisabled()
    expect(remove).not.toHaveBeenCalled()

    await userEvent.clear(field)
    await userEvent.type(field, 'maria')
    await userEvent.click(button)
    expect(remove).toHaveBeenCalledExactlyOnceWith(maria.id, 'maria')
    expect(await screen.findByText('Falta remover 2 arquivos.')).toBeInTheDocument()
    expect(screen.queryByText(/excluída definitivamente/)).not.toBeInTheDocument()
  })

  it('acompanha até o 404, tolerando falha de rede e limite de requisições', async () => {
    setup([admin, deleting])
    await screen.findByRole('button', { name: 'Gerenciar maria' })
    vi.useFakeTimers()
    const poll = vi
      .mocked(api.getUser)
      .mockReset()
      .mockResolvedValueOnce(deleting)
      .mockRejectedValueOnce(new ApiError({ status: 0, code: 'network' }))
      .mockRejectedValueOnce(
        new ApiError({ status: 429, code: 'too_many_requests', retryAfter: 5 }),
      )
      .mockResolvedValueOnce({ ...deleting, pending_files: 1 })
      .mockRejectedValueOnce(new ApiError({ status: 404, code: 'not_found' }))
    fireEvent.click(screen.getByRole('button', { name: 'Gerenciar maria' }))
    await tick(0)
    expect(screen.getByText('Falta remover 2 arquivos.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Inativar conta' })).toBeNull()

    await tick()
    expect(screen.getByText(/Não foi possível conectar/)).toBeInTheDocument()
    await tick()
    expect(screen.getByText(/Muitas requisições/)).toBeInTheDocument()
    await tick()
    expect(poll).toHaveBeenCalledTimes(3)
    await tick(5000 - DELETION_POLL_MS)
    expect(screen.getByText('Falta remover 1 arquivo.')).toBeInTheDocument()
    expect(screen.queryByText(/Muitas requisições/)).not.toBeInTheDocument()
    expect(screen.queryByText(/excluída definitivamente/)).not.toBeInTheDocument()

    await tick()
    expect(
      screen.getByText('Conta “maria” excluída definitivamente.'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('row', { name: /maria/ })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Usuários' })).toHaveFocus()
    await tick(10 * DELETION_POLL_MS)
    expect(poll).toHaveBeenCalledTimes(5)
  })

  it('para de consultar ao desmontar', async () => {
    const { unmount } = setup([admin, deleting])
    await screen.findByRole('button', { name: 'Gerenciar maria' })
    vi.useFakeTimers()
    fireEvent.click(screen.getByRole('button', { name: 'Gerenciar maria' }))
    await tick()
    expect(api.getUser).toHaveBeenCalledTimes(2)
    unmount()
    await tick(5 * DELETION_POLL_MS)
    expect(api.getUser).toHaveBeenCalledTimes(2)
  })

  it('acompanha pela lista a exclusão que continua depois de sair do detalhe', async () => {
    setup([admin, deleting])
    await click('Gerenciar maria')
    vi.useFakeTimers()
    fireEvent.click(screen.getByRole('button', { name: 'Voltar aos usuários' }))
    const row = () => screen.queryByRole('row', { name: /maria/ })
    const list = vi
      .mocked(api.listUsers)
      .mockReset()
      .mockResolvedValueOnce({ items: [admin, deleting] })
      .mockRejectedValueOnce(
        new ApiError({ status: 429, code: 'too_many_requests', retryAfter: 5 }),
      )
      .mockResolvedValue({ items: [admin] })
    await tick()
    await tick()
    expect(row()).toHaveTextContent('Em exclusão')
    await tick()
    expect(list).toHaveBeenCalledTimes(2)
    await tick(5000 - DELETION_POLL_MS)

    expect(row()).not.toBeInTheDocument()
    expect(
      screen.getByText('Conta “maria” excluída definitivamente.'),
    ).toBeInTheDocument()
    await tick(10 * DELETION_POLL_MS)
    expect(list).toHaveBeenCalledTimes(3)
  })

  it('recarrega os convites quando a exclusão é aceita', async () => {
    vi.spyOn(api, 'deleteUser').mockResolvedValue(deleting)
    setup([admin, { ...maria, role: 'admin' }])
    const invite = {
      id: 'convite',
      created_at: '2026-01-15T10:30:00Z',
      expires_at: '2999-01-01T00:00:00Z',
    }
    vi.mocked(api.listInvites).mockResolvedValue({ items: [invite] })
    await openMaria()
    await click('Excluir conta')
    vi.mocked(api.listInvites).mockResolvedValue({
      items: [{ ...invite, revoked_at: '2026-01-16T10:30:00Z' }],
    })
    await userEvent.type(screen.getByLabelText('Digite maria para confirmar'), 'maria')
    await confirm('Excluir conta')

    expect(await screen.findByText('Revogado')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Revogar' })).not.toBeInTheDocument()
  })

  it('mostra como suspenso o convite de um administrador inativo', async () => {
    setup([admin])
    vi.mocked(api.listInvites).mockResolvedValue({
      items: [
        {
          id: 'convite',
          created_at: '2026-01-15T10:30:00Z',
          expires_at: '2999-01-01T00:00:00Z',
          suspended: true,
        },
      ],
    })
    vi.spyOn(api, 'createInvite').mockResolvedValue({
      id: 'novo',
      code: 'codigo',
      expires_at: '2999-01-01T00:00:00Z',
    })
    await click('Criar convite')
    expect(await screen.findByText('Suspenso')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Revogar' })).toBeInTheDocument()
  })

  it('tenta novamente e pede a senha quando preciso', async () => {
    const remove = vi
      .spyOn(api, 'deleteUser')
      .mockRejectedValueOnce(reauthRequired())
      .mockResolvedValue({ ...deleting, pending_files: 1 })
    setup([admin, deleting])
    await click('Gerenciar maria')
    await click('Tentar novamente')
    await userEvent.type(await screen.findByLabelText('Sua senha'), 'senha-de-teste')
    await click('Confirmar e excluir conta')
    expect(await screen.findByText('Falta remover 1 arquivo.')).toBeInTheDocument()
    expect(remove).toHaveBeenCalledTimes(2)
    expect(remove).toHaveBeenLastCalledWith(maria.id, 'maria')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

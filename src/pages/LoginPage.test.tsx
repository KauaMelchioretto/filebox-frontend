import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { AuthContext, type AuthValue } from '../auth/AuthContext'
import { ApiError } from '../api/errors'
import { LoginPage } from './LoginPage'
import { validateLogin } from '../validation'

function setup(
  login: AuthValue['login'] = vi.fn().mockResolvedValue({ status: 'authenticated' }),
) {
  const value: AuthValue = {
    token: null,
    me: null,
    loading: false,
    login,
    logout: vi.fn(),
    refreshMe: vi.fn(),
  }
  render(
    <AuthContext.Provider value={value}>
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>
    </AuthContext.Provider>,
  )
  return { login }
}

describe('LoginPage', () => {
  it('valida apelido e senha antes de chamar a API', async () => {
    const { login } = setup()
    await userEvent.type(screen.getByLabelText('Apelido'), 'a!')
    await userEvent.type(screen.getByLabelText('Senha'), 'curta')
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }))
    expect(screen.getByText(/de 3 a 32 caracteres/)).toBeInTheDocument()
    expect(screen.getByText(/ao menos 8 caracteres/)).toBeInTheDocument()
    expect(login).not.toHaveBeenCalled()
  })

  it('envia credenciais válidas', async () => {
    const { login } = setup()
    await userEvent.type(screen.getByLabelText('Apelido'), 'maria.silva')
    await userEvent.type(screen.getByLabelText('Senha'), 'senha-segura')
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }))
    expect(login).toHaveBeenCalledWith('maria.silva', 'senha-segura')
  })

  it('mostra a mensagem em pt-BR para erro da API', async () => {
    setup(
      vi
        .fn()
        .mockRejectedValue(new ApiError({ status: 401, code: 'invalid_credentials' })),
    )
    await userEvent.type(screen.getByLabelText('Apelido'), 'maria')
    await userEvent.type(screen.getByLabelText('Senha'), 'senha-errada')
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Apelido ou senha incorretos.',
    )
  })

  it('validateLogin aceita dados corretos', () => {
    expect(validateLogin('abc', '12345678')).toEqual({})
  })
})

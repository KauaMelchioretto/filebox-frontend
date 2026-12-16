import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { AuthContext, type AuthValue } from '../auth/AuthContext'
import type { Me } from '../api/types'
import { Layout } from './Layout'

function renderWith(role: 'user' | 'admin') {
  const me: Me = {
    id: 'u1',
    nickname: 'maria',
    role,
    created_at: '2026-01-01T00:00:00Z',
    usage: { documents: 0, original_bytes: 0, stored_bytes: 0, quota_bytes: 0 },
    max_documents: null,
  }
  const value: AuthValue = {
    token: 't',
    me,
    loading: false,
    login: vi.fn(),
    logout: vi.fn(),
    refreshMe: vi.fn(),
  }
  render(
    <AuthContext.Provider value={value}>
      <MemoryRouter initialEntries={['/documents']}>
        <Routes>
          <Route element={<Layout />}>
            <Route path="documents" element={<p>conteúdo</p>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  )
}

describe('Layout', () => {
  it('oculta o link de administração para usuários comuns', () => {
    renderWith('user')
    expect(screen.getByRole('link', { name: 'Documentos' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Administração' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sair' })).toBeInTheDocument()
  })

  it('mostra o link de administração para admins', () => {
    renderWith('admin')
    expect(screen.getByRole('link', { name: 'Administração' })).toBeInTheDocument()
  })
})

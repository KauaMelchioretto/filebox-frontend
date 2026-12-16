import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Alert } from './ui'

describe('Alert', () => {
  it('não mostra botão de fechar sem onClose', () => {
    render(<Alert kind="success">Arquivo enviado.</Alert>)
    expect(screen.getByRole('status')).toHaveTextContent('Arquivo enviado.')
    expect(screen.queryByRole('button', { name: 'Fechar aviso' })).not.toBeInTheDocument()
  })

  it('chama onClose ao clicar em fechar', async () => {
    const onClose = vi.fn()
    render(
      <Alert kind="success" onClose={onClose}>
        Arquivo enviado.
      </Alert>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Fechar aviso' }))
    expect(onClose).toHaveBeenCalledOnce()
  })
})

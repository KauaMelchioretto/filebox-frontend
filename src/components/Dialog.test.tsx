import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { expect, it, vi } from 'vitest'
import { Dialog } from './Dialog'

function Demo({ onClose }: { onClose?: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button onClick={() => setOpen(true)}>Abrir</button>
      {open && (
        <Dialog
          title="Título"
          description="Descrição"
          onClose={() => {
            onClose?.()
            setOpen(false)
          }}
        >
          <button data-autofocus>Primeira</button>
          <button>Última</button>
        </Dialog>
      )}
    </>
  )
}

it('prende o foco, isola o fundo e devolve o foco ao fechar com Esc', async () => {
  const user = userEvent.setup()
  const onClose = vi.fn()
  const { container } = render(<Demo onClose={onClose} />)
  await user.click(screen.getByRole('button', { name: 'Abrir' }))

  const dialog = screen.getByRole('dialog', { name: 'Título' })
  expect(dialog).toHaveAccessibleDescription('Descrição')
  expect(container.inert).toBe(true)
  expect(screen.getByRole('button', { name: 'Primeira' })).toHaveFocus()

  await user.tab()
  expect(screen.getByRole('button', { name: 'Última' })).toHaveFocus()
  await user.tab()
  expect(screen.getByRole('button', { name: 'Fechar' })).toHaveFocus()
  await user.tab({ shift: true })
  expect(screen.getByRole('button', { name: 'Última' })).toHaveFocus()

  await user.keyboard('{Escape}')
  expect(onClose).toHaveBeenCalledOnce()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(container.inert).toBe(false)
  expect(screen.getByRole('button', { name: 'Abrir' })).toHaveFocus()
})

it('fecha com Esc e recupera o foco depois de um clique no fundo', async () => {
  const user = userEvent.setup()
  const onClose = vi.fn()
  render(<Demo onClose={onClose} />)
  await user.click(screen.getByRole('button', { name: 'Abrir' }))
  const layer = screen.getByRole('dialog').parentElement!

  await user.click(layer)
  await user.tab()
  expect(screen.getByRole('button', { name: 'Fechar' })).toHaveFocus()

  await user.click(layer)
  await user.keyboard('{Escape}')
  expect(onClose).toHaveBeenCalledOnce()
})

it('com dois diálogos, Esc fecha só o de cima', async () => {
  const user = userEvent.setup()
  const below = vi.fn()
  const above = vi.fn()
  const dialogs = (both: boolean) => (
    <>
      <Dialog title="De baixo" onClose={below}>
        a
      </Dialog>
      {both && (
        <Dialog title="De cima" onClose={above}>
          b
        </Dialog>
      )}
    </>
  )
  const { rerender } = render(dialogs(false))
  rerender(dialogs(true))
  await user.keyboard('{Escape}')
  expect(above).toHaveBeenCalledOnce()
  expect(below).not.toHaveBeenCalled()
})

import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { DocumentItem } from '../api/types'
import { DocumentsTable } from './DocumentsTable'

const doc: DocumentItem = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'relatorio.pdf',
  mime_type: 'application/pdf',
  size: 1024 * 1024,
  stored_size: 262144,
  sha256: 'a'.repeat(64),
  created_at: '2026-01-15T10:30:00Z',
}

describe('DocumentsTable', () => {
  it('renderiza nome, tamanhos e percentual de compressão', () => {
    render(<DocumentsTable items={[doc]} onDownload={vi.fn()} onDelete={vi.fn()} />)
    const row = screen.getByRole('row', { name: /relatorio\.pdf/ })
    expect(within(row).getByText('1 MB')).toBeInTheDocument()
    expect(within(row).getByText('256 KB')).toBeInTheDocument()
    expect(within(row).getByText('75%')).toBeInTheDocument()
  })

  it('mostra estado vazio', () => {
    render(<DocumentsTable items={[]} onDownload={vi.fn()} onDelete={vi.fn()} />)
    expect(screen.getByText(/Nenhum documento/)).toBeInTheDocument()
  })

  it('exige confirmação antes de excluir', async () => {
    const onDelete = vi.fn()
    render(<DocumentsTable items={[doc]} onDownload={vi.fn()} onDelete={onDelete} />)
    await userEvent.click(screen.getByRole('button', { name: 'Excluir relatorio.pdf' }))
    expect(onDelete).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar exclusão' }))
    expect(onDelete).toHaveBeenCalledWith(doc)
  })
})

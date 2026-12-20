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

  it('consulta os formatos e converte o documento escolhido', async () => {
    const csv: DocumentItem = {
      ...doc,
      id: '22222222-2222-4222-8222-222222222222',
      name: 'dados.csv',
    }
    const loadTargets = vi.fn().mockResolvedValue({ targets: ['xlsx'] })
    const onConvert = vi.fn()
    render(
      <DocumentsTable
        items={[csv, doc]}
        onDownload={vi.fn()}
        onDelete={vi.fn()}
        loadTargets={loadTargets}
        onConvert={onConvert}
      />,
    )
    // PDF não é origem suportada: sem botão.
    expect(screen.queryByRole('button', { name: 'Converter relatorio.pdf' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Converter dados.csv' }))
    expect(loadTargets).toHaveBeenCalledWith(csv)
    await userEvent.click(
      await screen.findByRole('button', { name: 'Converter para XLSX' }),
    )
    expect(onConvert).toHaveBeenCalledWith(csv, 'xlsx')
  })

  it('avisa quando o backend não oferece destino', async () => {
    const md: DocumentItem = { ...doc, name: 'notas.md' }
    render(
      <DocumentsTable
        items={[md]}
        onDownload={vi.fn()}
        onDelete={vi.fn()}
        loadTargets={vi.fn().mockResolvedValue({ targets: [] })}
        onConvert={vi.fn()}
      />,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Converter notas.md' }))
    expect(
      await screen.findByText('Conversão indisponível para este arquivo.'),
    ).toBeInTheDocument()
  })

  it('desabilita a ação enquanto a conversão está em andamento', () => {
    const md: DocumentItem = { ...doc, name: 'notas.md' }
    render(
      <DocumentsTable
        items={[md]}
        onDownload={vi.fn()}
        onDelete={vi.fn()}
        loadTargets={vi.fn()}
        onConvert={vi.fn()}
        convertingIds={new Set([md.id])}
      />,
    )
    expect(screen.getByRole('button', { name: 'Converter notas.md' })).toBeDisabled()
  })
})

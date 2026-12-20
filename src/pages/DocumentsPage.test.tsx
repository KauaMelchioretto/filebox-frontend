import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AuthContext, type AuthValue } from '../auth/AuthContext'
import { api } from '../api/endpoints'
import type { Conversion, DocumentItem } from '../api/types'
import { DocumentsPage } from './DocumentsPage'

const csv: DocumentItem = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'dados.csv',
  mime_type: 'text/csv',
  size: 2048,
  stored_size: 512,
  sha256: 'a'.repeat(64),
  created_at: '2026-01-15T10:30:00Z',
}

const queued: Conversion = {
  id: '33333333-3333-4333-8333-333333333333',
  source_document_id: csv.id,
  target_format: 'xlsx',
  status: 'queued',
  created_at: '2026-01-15T10:31:00Z',
}

function renderPage(refreshMe = vi.fn().mockResolvedValue(undefined)) {
  const value: AuthValue = {
    token: 't',
    me: null,
    loading: false,
    login: vi.fn(),
    logout: vi.fn(),
    refreshMe,
  }
  render(
    <AuthContext.Provider value={value}>
      <DocumentsPage />
    </AuthContext.Provider>,
  )
  return { refreshMe }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('DocumentsPage › conversões', () => {
  it('avisa quando o conversor de DOCX para PDF não está parametrizado', async () => {
    const docx = { ...csv, name: 'relatorio.DOCX' }
    vi.spyOn(api, 'listDocuments').mockResolvedValue({ items: [docx] })
    vi.spyOn(api, 'conversionTargets').mockResolvedValue({
      targets: [],
      unavailable_reason: 'converter_not_configured',
    })
    renderPage()

    await userEvent.click(
      await screen.findByRole('button', { name: 'Converter relatorio.DOCX' }),
    )

    expect(
      await screen.findByText(
        'Conversão indisponível para este arquivo. Serviço não parametrizado',
      ),
    ).toBeInTheDocument()
  })

  it('enfileira, acompanha e oferece o download da cópia convertida', async () => {
    const list = vi.spyOn(api, 'listDocuments').mockResolvedValue({ items: [csv] })
    vi.spyOn(api, 'conversionTargets').mockResolvedValue({ targets: ['xlsx'] })
    const create = vi.spyOn(api, 'createConversion').mockResolvedValue(queued)
    const poll = vi
      .spyOn(api, 'getConversion')
      .mockResolvedValueOnce({ ...queued, status: 'running' })
      .mockResolvedValue({
        ...queued,
        status: 'succeeded',
        output_document_id: queued.id,
      })
    const { refreshMe } = renderPage()

    await userEvent.click(
      await screen.findByRole('button', { name: 'Converter dados.csv' }),
    )
    await userEvent.click(
      await screen.findByRole('button', { name: 'Converter para XLSX' }),
    )
    expect(create).toHaveBeenCalledWith(csv.id, 'xlsx')
    expect(screen.getByText('Na fila')).toBeInTheDocument()

    expect(
      await screen.findByText('Convertendo', {}, { timeout: 4000 }),
    ).toBeInTheDocument()
    expect(
      await screen.findByText('Concluída: dados.xlsx', {}, { timeout: 4000 }),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Baixar dados.xlsx' })).toBeInTheDocument()
    expect(poll).toHaveBeenCalledWith(queued.id)
    expect(list.mock.calls.length).toBeGreaterThanOrEqual(2)
    expect(refreshMe).toHaveBeenCalled()
  }, 10000)

  it('mostra o motivo quando a conversão falha', async () => {
    vi.spyOn(api, 'listDocuments').mockResolvedValue({ items: [csv] })
    vi.spyOn(api, 'conversionTargets').mockResolvedValue({ targets: ['xlsx'] })
    vi.spyOn(api, 'createConversion').mockResolvedValue(queued)
    vi.spyOn(api, 'getConversion').mockResolvedValue({
      ...queued,
      status: 'failed',
      error_code: 'invalid_file',
    })
    renderPage()

    await userEvent.click(
      await screen.findByRole('button', { name: 'Converter dados.csv' }),
    )
    await userEvent.click(
      await screen.findByRole('button', { name: 'Converter para XLSX' }),
    )
    expect(
      await screen.findByText(/Falhou: o arquivo está corrompido/, {}, { timeout: 4000 }),
    ).toBeInTheDocument()
  }, 10000)
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import type { ConvertPhase } from '../api/client'
import { api } from '../api/endpoints'
import { ApiError } from '../api/errors'
import type { ConversionFormat } from '../api/types'
import { ConvertPage } from './ConvertPage'

const formats: ConversionFormat[] = [
  { source: 'csv', target: 'xlsx', max_bytes: 2 << 20, available: true },
  { source: 'docx', target: 'pdf', max_bytes: 4 << 20, available: true },
  { source: 'md', target: 'html', max_bytes: 256 << 10, available: true },
]

function renderPage(list = formats) {
  vi.spyOn(api, 'conversionFormats').mockResolvedValue({ formats: list })
  render(
    <MemoryRouter>
      <ConvertPage />
    </MemoryRouter>,
  )
}

function file(name: string, content = 'conteúdo') {
  return new File([content], name)
}

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:convertido')
  URL.revokeObjectURL = vi.fn()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('ConvertPage', () => {
  it('explica o processo e lista os formatos aceitos', async () => {
    renderPage()
    expect(screen.getByRole('heading', { name: 'Como converter' })).toBeInTheDocument()
    expect(await screen.findByText(/DOCX/)).toBeInTheDocument()
    expect(screen.queryByLabelText('Converter para')).not.toBeInTheDocument()
  })

  it('mostra os destinos do arquivo, o progresso e o download ao concluir', async () => {
    let report: (phase: ConvertPhase, fraction: number | null) => void = () => {}
    let finish: (v: { blob: Blob; name: string | null }) => void = () => {}
    const convert = vi
      .spyOn(api, 'convertFile')
      .mockImplementation((_f, _t, onProgress) => {
        report = onProgress
        return {
          promise: new Promise((resolve) => {
            finish = resolve
          }),
          abort: vi.fn(),
        }
      })
    renderPage()
    const input = await screen.findByLabelText('Arquivo para converter')
    await vi.waitFor(() => expect(input).toBeEnabled())
    await userEvent.upload(input, file('relatorio.docx'))

    const select = screen.getByLabelText('Converter para')
    expect(select).toHaveValue('pdf')
    await userEvent.click(screen.getByRole('button', { name: 'Converter' }))
    expect(convert).toHaveBeenCalledWith(expect.any(File), 'pdf', expect.any(Function))

    act(() => report('upload', 0.5))
    expect(screen.getByText('50%')).toBeInTheDocument()
    expect(screen.getByText('Enviando o arquivo…')).toBeInTheDocument()
    act(() => report('convert', null))
    expect(screen.getByText('Convertendo no servidor…')).toBeInTheDocument()

    await act(async () => finish({ blob: new Blob(['%PDF']), name: 'relatorio.pdf' }))
    expect(await screen.findByText(/Conversão concluída com sucesso/)).toBeInTheDocument()
    const link = screen.getByRole('link', { name: 'Baixar relatorio.pdf' })
    expect(link).toHaveAttribute('href', 'blob:convertido')
    expect(link).toHaveAttribute('download', 'relatorio.pdf')
    expect(screen.queryByLabelText('Progresso da conversão')).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Converter outro arquivo' }))
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:convertido')
    expect(screen.queryByLabelText('Converter para')).not.toBeInTheDocument()
  })

  it('avisa quando o conversor do formato não está parametrizado', async () => {
    renderPage(formats.map((f) => (f.source === 'docx' ? { ...f, available: false } : f)))
    const input = await screen.findByLabelText('Arquivo para converter')
    await vi.waitFor(() => expect(input).toBeEnabled())
    await userEvent.upload(input, file('relatorio.DOCX'))
    expect(
      screen.getByText(
        'Conversão indisponível para este arquivo. Serviço não parametrizado',
      ),
    ).toBeInTheDocument()
    expect(screen.queryByLabelText('Converter para')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Converter' })).toBeDisabled()
  })

  it('recusa tipos não suportados e arquivos acima do limite', async () => {
    const user = userEvent.setup({ applyAccept: false })
    renderPage()
    const input = await screen.findByLabelText('Arquivo para converter')
    await vi.waitFor(() => expect(input).toBeEnabled())
    await user.upload(input, file('programa.exe'))
    expect(screen.getByText(/não pode ser convertido/)).toBeInTheDocument()
    await user.upload(input, file('notas.md', 'x'.repeat((256 << 10) + 1)))
    expect(screen.getByText(/limite para conversão é 256/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Converter' })).toBeDisabled()
  })

  it('traduz a falha da conversão', async () => {
    vi.spyOn(api, 'convertFile').mockImplementation(() => ({
      promise: Promise.reject(new ApiError({ status: 422, code: 'invalid_file' })),
      abort: vi.fn(),
    }))
    renderPage()
    const input = await screen.findByLabelText('Arquivo para converter')
    await vi.waitFor(() => expect(input).toBeEnabled())
    await userEvent.upload(input, file('dados.csv'))
    await userEvent.click(screen.getByRole('button', { name: 'Converter' }))
    expect(
      await screen.findByText(
        'Não foi possível converter: o arquivo está corrompido ou não corresponde à extensão.',
      ),
    ).toBeInTheDocument()
  })
})

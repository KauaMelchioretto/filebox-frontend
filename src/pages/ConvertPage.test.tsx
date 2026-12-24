import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import type { ConvertedFile, ConvertPhase } from '../api/client'
import { api } from '../api/endpoints'
import { ApiError } from '../api/errors'
import type { ConversionFormat, SheetList } from '../api/types'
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

  describe('XLSX para CSV', () => {
    const xlsxFormats: ConversionFormat[] = [
      ...formats,
      { source: 'xlsx', target: 'csv', max_bytes: 2 << 20, available: true },
    ]
    const one: SheetList = { sheets: [{ index: 0, name: 'Resumo' }], hidden_sheets: 1 }
    const several: SheetList = {
      sheets: [
        { index: 0, name: 'Janeiro' },
        { index: 3, name: 'Abril' },
      ],
      hidden_sheets: 0,
    }

    async function pick(...names: string[]) {
      renderPage(xlsxFormats)
      const input = await screen.findByLabelText('Arquivo para converter')
      await vi.waitFor(() => expect(input).toBeEnabled())
      for (const name of names) await userEvent.upload(input, file(name))
      return input
    }

    function convertsTo(result: ConvertedFile) {
      return vi
        .spyOn(api, 'convertFile')
        .mockReturnValue({ promise: Promise.resolve(result), abort: vi.fn() })
    }

    it('usa a única aba visível e mostra os avisos do resultado', async () => {
      vi.spyOn(api, 'fileSheets').mockResolvedValue(one)
      const convert = convertsTo({
        blob: new Blob(['a,b']),
        name: 'vendas.csv',
        warnings: ['formatting_lost', 'formula_text_escaped'],
      })
      await pick('vendas.xlsx')
      expect(await screen.findByText(/perde a formatação/)).toHaveTextContent(
        'Uma aba oculta fica de fora.',
      )
      expect(screen.queryByLabelText('Aba')).not.toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: 'Converter' }))
      expect(convert).toHaveBeenCalledWith(
        expect.any(File),
        'csv',
        expect.any(Function),
        0,
      )
      const warnings = await screen.findByRole('list', { name: 'Avisos da conversão' })
      expect(warnings).toHaveTextContent(/apóstrofo na frente/)
    })

    it('pede a aba quando há várias', async () => {
      vi.spyOn(api, 'fileSheets').mockResolvedValue(several)
      const convert = convertsTo({ blob: new Blob(['a']), name: null })
      await pick('vendas.xlsx')
      const select = await screen.findByLabelText('Aba')
      const button = screen.getByRole('button', { name: 'Converter' })
      expect(button).toBeDisabled()
      await userEvent.selectOptions(select, 'Abril')
      await userEvent.click(button)
      expect(convert.mock.lastCall?.[3]).toBe(3)
    })

    it('recusa quando só há abas ocultas', async () => {
      vi.spyOn(api, 'fileSheets').mockResolvedValue({ sheets: [], hidden_sheets: 2 })
      await pick('vendas.xlsx')
      expect(await screen.findByRole('alert')).toHaveTextContent(/não tem aba visível/)
      expect(screen.getByRole('button', { name: 'Converter' })).toBeDisabled()
    })

    it('permite ler as abas de novo depois de uma falha', async () => {
      vi.spyOn(api, 'fileSheets')
        .mockRejectedValueOnce(new ApiError({ status: 0, code: 'network' }))
        .mockResolvedValue(one)
      await pick('vendas.xlsx')
      await userEvent.click(
        await screen.findByRole('button', { name: 'Ler as abas de novo' }),
      )
      await vi.waitFor(() =>
        expect(screen.getByRole('button', { name: 'Converter' })).toBeEnabled(),
      )
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })

    it('lê de novo a planilha salva no mesmo arquivo', async () => {
      vi.spyOn(api, 'fileSheets')
        .mockRejectedValueOnce(new ApiError({ status: 422, code: 'password_protected' }))
        .mockResolvedValue(one)
      renderPage(xlsxFormats)
      const input = await screen.findByLabelText('Arquivo para converter')
      await vi.waitFor(() => expect(input).toBeEnabled())
      // Como o navegador, `upload` não dispara `change` se a seleção for a mesma.
      const same = file('vendas.xlsx')
      await userEvent.upload(input, same)
      expect(await screen.findByRole('alert')).toHaveTextContent(/protegida por senha/)
      await userEvent.upload(input, same)
      await vi.waitFor(() =>
        expect(screen.getByRole('button', { name: 'Converter' })).toBeEnabled(),
      )
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })

    /** O jsdom não implementa `Blob.arrayBuffer`. */
    function onDisk(name: string, arrayBuffer: () => Promise<ArrayBuffer>) {
      return Object.assign(file(name), { slice: () => ({ arrayBuffer }) as Blob })
    }

    it('pede para escolher de novo o arquivo que mudou no disco', async () => {
      const unreadable = (name: string) =>
        onDisk(name, () => Promise.reject(new DOMException('', 'NotReadableError')))
      const network = new ApiError({ status: 0, code: 'network' })
      const changed = 'O arquivo mudou no disco. Escolha-o de novo.'
      const read = vi.spyOn(api, 'fileSheets').mockResolvedValueOnce(one)
      vi.spyOn(api, 'convertFile').mockImplementation(() => ({
        promise: Promise.reject(network),
        abort: vi.fn(),
      }))
      const input = await pick()
      await userEvent.upload(input, unreadable('vendas.xlsx'))
      const button = screen.getByRole('button', { name: 'Converter' })
      await vi.waitFor(() => expect(button).toBeEnabled())
      await userEvent.click(button)
      expect(await screen.findByText(changed)).toBeInTheDocument()

      read.mockRejectedValue(network)
      await userEvent.upload(input, unreadable('outra.xlsx'))
      await userEvent.click(
        await screen.findByRole('button', { name: 'Ler as abas de novo' }),
      )
      expect(await screen.findByText(changed)).toBeInTheDocument()
    })

    it('mantém o aviso de conexão quando o arquivo continua legível', async () => {
      vi.spyOn(api, 'fileSheets').mockRejectedValue(
        new ApiError({ status: 0, code: 'network' }),
      )
      const input = await pick()
      await userEvent.upload(
        input,
        onDisk('vendas.xlsx', () => Promise.resolve(new ArrayBuffer(1))),
      )
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Não foi possível conectar ao servidor.',
      )
    })

    it('cancela a leitura anterior ao trocar o arquivo e ignora a resposta atrasada', async () => {
      const replies: ((list: SheetList) => void)[] = []
      const read = vi
        .spyOn(api, 'fileSheets')
        .mockImplementation(() => new Promise((resolve) => replies.push(resolve)))
      const input = await pick('primeira.xlsx', 'segunda.xlsx')
      expect(read.mock.calls[0]?.[1]?.aborted).toBe(true)
      expect(read.mock.calls[1]?.[1]?.aborted).toBe(false)
      await act(async () => replies[1]!(several))
      await act(async () => replies[0]!(one))
      expect(screen.getByLabelText('Aba')).toBeInTheDocument()

      await userEvent.upload(input, file('dados.csv'))
      expect(screen.queryByLabelText('Aba')).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Converter' })).toBeEnabled()
    })
  })
})

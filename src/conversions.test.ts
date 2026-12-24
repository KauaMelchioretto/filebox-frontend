import { describe, expect, it } from 'vitest'
import { ApiError } from './api/errors'
import {
  conversionError,
  convertedName,
  failureMessage,
  hiddenSheetsNote,
  isConvertible,
  targetLabel,
  warningMessages,
} from './conversions'

describe('conversions', () => {
  it('reconhece as extensões aceitas pelo backend', () => {
    for (const name of [
      'a.JPG',
      'b.jpeg',
      'c.png',
      'd.csv',
      'e.docx',
      'f.txt',
      'g.md',
      'h.html',
      'i.XLSX',
    ]) {
      expect(isConvertible(name)).toBe(true)
    }
    expect(isConvertible('relatorio.pdf')).toBe(false)
    expect(isConvertible('sem-extensao')).toBe(false)
  })

  it('monta o nome e o rótulo do destino', () => {
    expect(convertedName('planilha.final.csv', 'xlsx')).toBe('planilha.final.xlsx')
    expect(convertedName('LEIAME', 'md')).toBe('LEIAME.md')
    expect(targetLabel('md')).toBe('Markdown')
  })

  it('traduz códigos de falha, com mensagem genérica para desconhecidos', () => {
    expect(failureMessage('timeout')).toMatch(/demorou demais/)
    expect(failureMessage('novo_codigo')).toMatch(/não foi possível/)
    expect(failureMessage(undefined)).toMatch(/não foi possível/)
  })

  it('orienta o que fazer com as falhas de planilha', () => {
    expect(failureMessage('formula_without_cache')).toMatch(/recalcule, salve/)
    expect(
      conversionError(new ApiError({ status: 422, code: 'password_protected' })),
    ).toMatch(/^Não foi possível converter: .*remova a senha/)
    expect(conversionError(new ApiError({ status: 0, code: 'network' }))).toBe(
      'Não foi possível conectar ao servidor.',
    )
  })

  it('traduz os avisos sem repetir e conta as abas ocultas', () => {
    expect(warningMessages(undefined)).toEqual([])
    expect(warningMessages(['formula_cached_values'])[0]).toMatch(/último valor salvo/)
    expect(warningMessages(['novo_a', 'novo_b'])).toHaveLength(1)
    expect(hiddenSheetsNote(0)).toBeNull()
    expect(hiddenSheetsNote(1)).toBe('Uma aba oculta fica de fora.')
    expect(hiddenSheetsNote(3)).toBe('3 abas ocultas ficam de fora.')
  })
})

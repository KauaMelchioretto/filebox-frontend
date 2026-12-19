import { describe, expect, it } from 'vitest'
import { convertedName, failureMessage, isConvertible, targetLabel } from './conversions'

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
})

import { useState } from 'react'
import { Alert } from '../components/ui'
import { Icon } from '../components/icons'

function fileText(codes: string[], account?: string): string {
  return [
    'Filebox: códigos de reserva da verificação em duas etapas',
    ...(account ? [`Conta: ${account}`] : []),
    '',
    'Cada código funciona uma vez, no lugar do código do autenticador.',
    'Eles não redefinem a senha.',
    '',
    ...codes,
    '',
  ].join('\r\n')
}

/** Exibe os códigos de reserva uma única vez e pede a confirmação de que foram guardados. */
export function BackupCodes({
  codes,
  account,
  onDone,
}: {
  codes: string[]
  account?: string
  onDone: () => void
}) {
  const [copy, setCopy] = useState<'copied' | 'failed' | null>(null)
  const [saved, setSaved] = useState(false)

  async function copyAll() {
    try {
      await navigator.clipboard.writeText(codes.join('\n'))
      setCopy('copied')
    } catch {
      setCopy('failed')
    }
  }

  function download() {
    const url = URL.createObjectURL(
      new Blob([fileText(codes, account)], { type: 'text/plain;charset=utf-8' }),
    )
    const a = document.createElement('a')
    a.href = url
    a.download = 'filebox-codigos-de-reserva.txt'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return (
    <>
      <Alert kind="warning">
        Guarde estes códigos fora do celular. Eles são exibidos apenas uma vez. Sem o
        autenticador e sem eles, você perde o acesso à conta.
      </Alert>
      <p className="muted">
        Cada código funciona uma vez, no lugar do autenticador. Para redefinir a senha,
        use a chave de recuperação do Filebox.
      </p>
      <ol className="mfa-codes" aria-label="Códigos de reserva">
        {codes.map((code) => (
          <li key={code}>
            <code>{code}</code>
          </li>
        ))}
      </ol>
      <div className="mfa-actions">
        <button type="button" className="btn btn-sm" onClick={copyAll}>
          <Icon name={copy === 'copied' ? 'check' : 'copy'} />
          {copy === 'copied' ? 'Copiados' : 'Copiar tudo'}
        </button>
        <button type="button" className="btn btn-sm" onClick={download}>
          <Icon name="download" />
          Baixar .txt
        </button>
      </div>
      {copy === 'failed' && (
        <Alert>Não foi possível copiar. Baixe o arquivo ou anote os códigos.</Alert>
      )}
      <label className="mfa-check">
        <input
          type="checkbox"
          checked={saved}
          onChange={(e) => setSaved(e.target.checked)}
        />
        Guardei os códigos em um lugar seguro
      </label>
      <button
        type="button"
        className="btn btn-primary btn-block"
        disabled={!saved}
        onClick={onDone}
      >
        Concluir
      </button>
    </>
  )
}

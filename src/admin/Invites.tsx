import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { api } from '../api/endpoints'
import { errorMessage } from '../api/errors'
import type { Invite, InviteCreated } from '../api/types'
import { Alert, Field, SecretBox } from '../components/ui'
import { formatDate } from '../format'

function inviteStatus(i: Invite): string {
  if (i.revoked_at) return 'Revogado'
  if (i.used_at) return `Usado${i.used_by_nickname ? ` por ${i.used_by_nickname}` : ''}`
  if (new Date(i.expires_at).getTime() < Date.now()) return 'Expirado'
  if (i.suspended) return 'Suspenso'
  return 'Ativo'
}

interface Props {
  /** Muda quando a lista precisa ser relida: excluir uma conta revoga os convites dela. */
  revision: number
}

export function Invites({ revision }: Props) {
  const [items, setItems] = useState<Invite[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [created, setCreated] = useState<InviteCreated | null>(null)
  const [hours, setHours] = useState('72')
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState<string | null>(null)
  const round = useRef(0)

  const load = useCallback(async () => {
    round.current += 1
    const current = round.current
    try {
      const list = await api.listInvites()
      if (current === round.current) setItems(list.items)
    } catch (err) {
      if (current === round.current) setError(errorMessage(err))
    }
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load, revision])

  async function onCreate(e: FormEvent) {
    e.preventDefault()
    setError(null)
    const n = Number(hours)
    if (!Number.isInteger(n) || n < 1 || n > 720) {
      setError('A validade deve ser um número inteiro de 1 a 720 horas.')
      return
    }
    setBusy(true)
    try {
      setCreated(await api.createInvite(n))
      await load()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  async function onRevoke(id: string) {
    setError(null)
    setConfirming(null)
    try {
      await api.revokeInvite(id)
      await load()
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  return (
    <section className="card">
      <h2>Convites</h2>
      {error && <Alert>{error}</Alert>}
      <form onSubmit={onCreate} className="inline-form" noValidate>
        <Field
          label="Validade (horas)"
          type="number"
          min={1}
          max={720}
          value={hours}
          onChange={(e) => setHours(e.target.value)}
        />
        <button type="submit" className="btn btn-primary" disabled={busy}>
          Criar convite
        </button>
      </form>
      {created && (
        <>
          <Alert kind="warning">
            Copie o código agora: ele não será exibido novamente. Expira em{' '}
            {formatDate(created.expires_at)}.
          </Alert>
          <SecretBox label="Código de convite" value={created.code} />
        </>
      )}
      {items === null ? (
        <p className="muted">Carregando…</p>
      ) : items.length === 0 ? (
        <p className="empty">Nenhum convite emitido.</p>
      ) : (
        <div className="table-wrap">
          <table>
            <caption className="sr-only">Convites</caption>
            <thead>
              <tr>
                <th scope="col">Criado em</th>
                <th scope="col">Expira em</th>
                <th scope="col">Situação</th>
                <th scope="col">
                  <span className="sr-only">Ações</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((i) => {
                const status = inviteStatus(i)
                const active = status === 'Ativo'
                return (
                  <tr key={i.id}>
                    <td>{formatDate(i.created_at)}</td>
                    <td>{formatDate(i.expires_at)}</td>
                    <td>
                      <span className={`status${active ? ' status-active' : ''}`}>
                        {status}
                      </span>
                    </td>
                    <td className="actions">
                      {(active || status === 'Suspenso') &&
                        (confirming === i.id ? (
                          <>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              onClick={() => onRevoke(i.id)}
                            >
                              Confirmar revogação
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => setConfirming(null)}
                            >
                              Cancelar
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => setConfirming(i.id)}
                          >
                            Revogar
                          </button>
                        ))}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api } from '../api/endpoints'
import { errorMessage } from '../api/errors'
import type { AdminUser, Invite, InviteCreated } from '../api/types'
import { Alert, Field, SecretBox } from '../components/ui'
import { formatBytes, formatDate } from '../format'

function inviteStatus(i: Invite): string {
  if (i.revoked_at) return 'Revogado'
  if (i.used_at) return `Usado${i.used_by_nickname ? ` por ${i.used_by_nickname}` : ''}`
  if (new Date(i.expires_at).getTime() < Date.now()) return 'Expirado'
  return 'Ativo'
}

function Invites() {
  const [items, setItems] = useState<Invite[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [created, setCreated] = useState<InviteCreated | null>(null)
  const [hours, setHours] = useState('72')
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      setItems((await api.listInvites()).items)
    } catch (err) {
      setError(errorMessage(err))
    }
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load])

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
                const active = inviteStatus(i) === 'Ativo'
                return (
                  <tr key={i.id}>
                    <td>{formatDate(i.created_at)}</td>
                    <td>{formatDate(i.expires_at)}</td>
                    <td>
                      <span className={`status${active ? ' status-active' : ''}`}>
                        {inviteStatus(i)}
                      </span>
                    </td>
                    <td className="actions">
                      {active &&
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

function UserRow({
  user,
  onSaved,
}: {
  user: AdminUser
  onSaved: (u: AdminUser) => void
}) {
  const [value, setValue] = useState(
    user.max_documents === null ? '' : String(user.max_documents),
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save(e: FormEvent) {
    e.preventDefault()
    setError(null)
    let max: number | null = null
    if (value.trim() !== '') {
      max = Number(value)
      if (!Number.isInteger(max) || max < 0) {
        setError('Informe um inteiro maior ou igual a 0.')
        return
      }
    }
    setBusy(true)
    try {
      onSaved(await api.updateUserQuota(user.id, max))
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <tr>
      <th scope="row">{user.nickname}</th>
      <td>{user.role === 'admin' ? 'Administrador' : 'Usuário'}</td>
      <td className="num">{user.documents}</td>
      <td className="num">{formatBytes(user.stored_bytes)}</td>
      <td>
        <form onSubmit={save} className="quota-form">
          <input
            type="number"
            min={0}
            value={value}
            placeholder="padrão"
            aria-label={`Máximo de documentos de ${user.nickname}`}
            onChange={(e) => setValue(e.target.value)}
          />
          <button type="submit" className="btn btn-sm" disabled={busy}>
            Salvar
          </button>
        </form>
        {error && <p className="field-error">{error}</p>}
      </td>
    </tr>
  )
}

function Users() {
  const [items, setItems] = useState<AdminUser[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api
      .listUsers()
      .then((r) => setItems(r.items))
      .catch((err) => setError(errorMessage(err)))
  }, [])

  return (
    <section className="card">
      <h2>Usuários</h2>
      <p className="muted">Deixe o limite vazio para usar a cota padrão</p>
      {error && <Alert>{error}</Alert>}
      {items === null ? (
        error ? null : (
          <p className="muted">Carregando…</p>
        )
      ) : (
        <div className="table-wrap">
          <table>
            <caption className="sr-only">Usuários</caption>
            <thead>
              <tr>
                <th scope="col">Apelido</th>
                <th scope="col">Papel</th>
                <th scope="col" className="num">
                  Documentos
                </th>
                <th scope="col" className="num">
                  Armazenado
                </th>
                <th scope="col">Máx. documentos</th>
              </tr>
            </thead>
            <tbody>
              {items.map((u) => (
                <UserRow
                  key={`${u.id}:${u.max_documents}`}
                  user={u}
                  onSaved={(n) =>
                    setItems((cur) => cur?.map((x) => (x.id === n.id ? n : x)) ?? cur)
                  }
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

export function AdminPage() {
  return (
    <>
      <h1>Administração</h1>
      <Invites />
      <Users />
    </>
  )
}

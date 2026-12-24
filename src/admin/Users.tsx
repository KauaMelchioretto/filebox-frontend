import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { api } from '../api/endpoints'
import { ApiError, errorMessage } from '../api/errors'
import type { AdminUser } from '../api/types'
import { Alert } from '../components/ui'
import { formatBytes } from '../format'
import { DELETION_POLL_MS, UserDetail } from './UserDetail'
import { mfaLabel, roleLabel, STATUS_LABEL } from './labels'

function UserRow({
  user,
  managed,
  onSaved,
  onSelect,
}: {
  user: AdminUser
  managed: boolean
  onSaved: (u: AdminUser) => void
  onSelect: () => void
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
      <th scope="row" className="name-cell">
        <span title={user.nickname}>{user.nickname}</span>
      </th>
      <td data-label="Papel">{roleLabel(user)}</td>
      {managed && (
        <>
          <td data-label="Situação">
            {user.status && (
              <span className={`status status-${user.status}`}>
                {STATUS_LABEL[user.status]}
              </span>
            )}
          </td>
          <td data-label="2FA">{mfaLabel(user)}</td>
        </>
      )}
      <td className="num" data-label="Documentos">
        {user.documents}
      </td>
      <td className="num" data-label="Armazenado">
        {formatBytes(user.stored_bytes)}
      </td>
      <td data-label="Máx. documentos">
        <form onSubmit={save} className="quota-form">
          <input
            type="number"
            min={0}
            value={value}
            placeholder="padrão"
            aria-label={`Máximo de documentos de ${user.nickname}`}
            disabled={user.status === 'deleting'}
            onChange={(e) => setValue(e.target.value)}
          />
          <button
            type="submit"
            className="btn btn-sm"
            disabled={busy || user.status === 'deleting'}
          >
            Salvar
          </button>
        </form>
        {error && <p className="field-error">{error}</p>}
      </td>
      {managed && (
        <td className="actions">
          <button
            type="button"
            className="btn btn-sm"
            data-user={user.id}
            aria-label={`Gerenciar ${user.nickname}`}
            onClick={onSelect}
          >
            Gerenciar
          </button>
        </td>
      )}
    </tr>
  )
}

interface Props {
  /** Uma conta entrou em exclusão ou deixou de existir. */
  onDeletion: () => void
}

export function Users({ onDeletion }: Props) {
  const [items, setItems] = useState<AdminUser[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const section = useRef<HTMLElement>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const lastSelected = useRef<string | null>(null)
  const latest = useRef(items)
  useEffect(() => {
    latest.current = items
  })

  useEffect(() => {
    api
      .listUsers()
      .then((r) => setItems(r.items))
      .catch((err) => setError(errorMessage(err)))
  }, [])

  useEffect(() => {
    const last = lastSelected.current
    lastSelected.current = selected
    if (selected || !last) return
    const row = section.current?.querySelector<HTMLElement>(`[data-user="${last}"]`)
    ;(row ?? title.current)?.focus()
  }, [selected])

  const update = useCallback(
    (next: AdminUser) => {
      const before = latest.current?.find((x) => x.id === next.id)
      if (next.status === 'deleting' && before?.status !== 'deleting') onDeletion()
      setItems((cur) => cur?.map((x) => (x.id === next.id ? next : x)) ?? cur)
    },
    [onDeletion],
  )

  const remove = useCallback(
    (gone: AdminUser) => {
      if (gone.status !== 'deleting') onDeletion()
      setItems((cur) => cur?.filter((x) => x.id !== gone.id) ?? cur)
      setSelected((cur) => (cur === gone.id ? null : cur))
      setNotice(`Conta “${gone.nickname}” excluída definitivamente.`)
    },
    [onDeletion],
  )

  // Com o detalhe aberto, é ele que acompanha a exclusão.
  const watching =
    selected === null && (items?.some((u) => u.status === 'deleting') ?? false)

  useEffect(() => {
    if (!watching) return
    let stopped = false
    let timer = 0
    async function check() {
      let wait = DELETION_POLL_MS
      try {
        const fresh = (await api.listUsers()).items
        if (stopped) return
        // Só as contas em exclusão: o resto pode ter mudado aqui durante a consulta.
        for (const user of latest.current ?? []) {
          if (user.status !== 'deleting') continue
          const next = fresh.find((x) => x.id === user.id)
          if (next) update(next)
          else remove(user)
        }
      } catch (err) {
        if (stopped) return
        if (err instanceof ApiError && err.retryAfter) {
          wait = Math.max(wait, err.retryAfter * 1000)
        }
      }
      timer = window.setTimeout(check, wait)
    }
    timer = window.setTimeout(check, DELETION_POLL_MS)
    return () => {
      stopped = true
      window.clearTimeout(timer)
    }
  }, [watching, update, remove])

  const current = items?.find((u) => u.id === selected)
  if (current) {
    return (
      <UserDetail
        key={current.id}
        user={current}
        onChange={update}
        onGone={remove}
        onBack={() => setSelected(null)}
      />
    )
  }

  // Servidores anteriores à gestão de contas não enviam `status`.
  const managed = items?.some((u) => u.status !== undefined) ?? false

  return (
    <section className="card" ref={section} aria-labelledby="users-title">
      <h2 id="users-title" ref={title} tabIndex={-1}>
        Usuários
      </h2>
      <p className="muted">Deixe o limite vazio para usar a cota padrão</p>
      {error && <Alert>{error}</Alert>}
      {notice && (
        <Alert kind="success" onClose={() => setNotice(null)}>
          {notice}
        </Alert>
      )}
      {items === null ? (
        error ? null : (
          <p className="muted">Carregando…</p>
        )
      ) : (
        <div className="table-wrap">
          <table className="doc-table">
            <caption className="sr-only">Usuários</caption>
            <thead>
              <tr>
                <th scope="col">Apelido</th>
                <th scope="col">Papel</th>
                {managed && (
                  <>
                    <th scope="col">Situação</th>
                    <th scope="col">
                      <abbr title="Verificação em duas etapas">2FA</abbr>
                    </th>
                  </>
                )}
                <th scope="col" className="num">
                  Documentos
                </th>
                <th scope="col" className="num">
                  Armazenado
                </th>
                <th scope="col">Máx. documentos</th>
                {managed && (
                  <th scope="col">
                    <span className="sr-only">Ações</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {items.map((u) => (
                <UserRow
                  key={`${u.id}:${u.max_documents}`}
                  user={u}
                  managed={managed}
                  onSaved={update}
                  onSelect={() => {
                    setNotice(null)
                    setSelected(u.id)
                  }}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

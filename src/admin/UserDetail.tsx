import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../api/endpoints'
import { ApiError, errorMessage } from '../api/errors'
import type { AdminDocument, AdminUser } from '../api/types'
import { useAuth } from '../auth/AuthContext'
import { Reference } from '../components/DocumentsTable'
import { Icon } from '../components/icons'
import { Alert } from '../components/ui'
import { formatBytes, formatDate } from '../format'
import { ActionDialog } from './ActionDialog'
import { blockedReason, count, mfaLabel, roleLabel, STATUS_LABEL, volume } from './labels'

/** Intervalo entre consultas de uma exclusão em andamento. */
export const DELETION_POLL_MS = 2000

type Action =
  | { kind: 'deactivate' | 'activate' | 'delete' | 'retry' }
  | { kind: 'document'; doc: AdminDocument }

interface Props {
  user: AdminUser
  onChange: (user: AdminUser) => void
  /** O servidor respondeu que a conta não existe mais. */
  onGone: (user: AdminUser) => void
  onBack: () => void
}

function isStatus(err: unknown, status: number): boolean {
  return err instanceof ApiError && err.status === status
}

export function UserDetail({ user, onChange, onGone, onBack }: Props) {
  const { me } = useAuth()
  const { id, nickname, status } = user
  const [docs, setDocs] = useState<AdminDocument[] | null>(null)
  const [docsError, setDocsError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pollError, setPollError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [action, setAction] = useState<Action | null>(null)
  const [retrying, setRetrying] = useState(false)
  const [focusOn, setFocusOn] = useState<{ part: 'title' | 'docs' }>({ part: 'title' })
  const title = useRef<HTMLHeadingElement>(null)
  const docsTitle = useRef<HTMLHeadingElement>(null)
  /** Só vale a resposta da última carga, e nenhuma depois de sair da tela. */
  const round = useRef(0)
  /** Descarta os dados da conta pedidos antes da última alteração. */
  const version = useRef(0)
  const latest = useRef(user)
  useEffect(() => {
    latest.current = user
  })

  const deleting = status === 'deleting'

  const load = useCallback(async () => {
    round.current += 1
    const current = round.current
    const asked = version.current
    const [account, list] = await Promise.allSettled([
      api.getUser(id),
      api.listUserDocuments(id),
    ])
    if (current !== round.current) return
    if (asked === version.current) {
      if (account.status === 'fulfilled') onChange(account.value)
      else if (isStatus(account.reason, 404)) {
        onGone(latest.current)
        return
      } else setError(errorMessage(account.reason))
    }
    if (list.status === 'fulfilled') {
      setDocs(list.value.items)
      setDocsError(null)
    } else setDocsError(errorMessage(list.reason))
  }, [id, onChange, onGone])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
    return () => {
      round.current += 1
    }
  }, [load])

  useEffect(() => {
    const target = focusOn.part === 'docs' ? docsTitle : title
    target.current?.focus()
  }, [focusOn])

  useEffect(() => {
    if (!deleting) return
    let stopped = false
    let timer = 0
    async function check() {
      let wait = DELETION_POLL_MS
      try {
        const next = await api.getUser(id)
        if (stopped) return
        onChange(next)
        setPollError(null)
      } catch (err) {
        if (stopped) return
        if (isStatus(err, 404)) {
          onGone(latest.current)
          return
        }
        setPollError(errorMessage(err))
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
  }, [deleting, id, onChange, onGone])

  function commit(next: AdminUser) {
    version.current += 1
    onChange(next)
  }

  function open(next: Action) {
    setNotice(null)
    setError(null)
    setAction(next)
  }

  async function run(a: Action) {
    if (a.kind === 'document') {
      let text = 'Documento excluído.'
      try {
        await api.deleteUserDocument(id, a.doc.id)
      } catch (err) {
        if (!isStatus(err, 404)) throw err
        text = 'Este documento já não existia.'
      }
      setDocs((cur) => cur?.filter((d) => d.id !== a.doc.id) ?? cur)
      setNotice(text)
      setFocusOn({ part: 'docs' })
      void load()
    } else if (a.kind === 'delete' || a.kind === 'retry') {
      try {
        commit(await api.deleteUser(id, nickname))
        setFocusOn({ part: 'title' })
      } catch (err) {
        if (!isStatus(err, 404)) throw err
        onGone(latest.current)
      }
    } else if (a.kind === 'deactivate') {
      commit(await api.deactivateUser(id))
      setNotice('Conta inativada. O acesso foi encerrado e os dados foram mantidos.')
    } else {
      commit(await api.activateUser(id))
      setNotice('Conta ativada. A pessoa precisa entrar de novo.')
    }
    setAction(null)
  }

  async function retry() {
    setRetrying(true)
    setError(null)
    try {
      await run({ kind: 'retry' })
    } catch (err) {
      if (err instanceof ApiError && err.code === 'reauthentication_required') {
        setAction({ kind: 'retry' })
      } else setError(errorMessage(err))
    } finally {
      setRetrying(false)
    }
  }

  const reason = blockedReason(user, me)
  const own = id === me?.id
  const inactive = status === 'inactive'
  const dialog = {
    needsCode: me?.mfa?.enabled ?? false,
    onFailed: () => void load(),
    onClose: () => setAction(null),
  }

  return (
    <section className="card user-detail" aria-labelledby="user-title">
      <button type="button" className="btn btn-ghost btn-sm user-back" onClick={onBack}>
        <span aria-hidden="true">←</span>
        Voltar aos usuários
      </button>
      <h2 id="user-title" ref={title} tabIndex={-1}>
        {nickname}
      </h2>
      {error && <Alert onClose={() => setError(null)}>{error}</Alert>}
      {notice && (
        <Alert kind="success" onClose={() => setNotice(null)}>
          {notice}
        </Alert>
      )}

      <dl className="facts">
        <div className="facts-wide">
          <dt>Identificador</dt>
          <dd>
            <Reference id={id} label={`Copiar identificador de ${nickname}`} />
          </dd>
        </div>
        <div>
          <dt>Situação</dt>
          <dd>
            <span className={`status status-${status}`}>
              {status ? STATUS_LABEL[status] : '—'}
            </span>
          </dd>
        </div>
        <div>
          <dt>Papel</dt>
          <dd>{roleLabel(user)}</dd>
        </div>
        <div>
          <dt>Verificação em duas etapas</dt>
          <dd>{mfaLabel(user)}</dd>
        </div>
        <div>
          <dt>Criada em</dt>
          <dd>{formatDate(user.created_at)}</dd>
        </div>
        <div>
          <dt>Documentos</dt>
          <dd>
            {user.documents}
            {user.max_documents !== null && ` de ${user.max_documents}`}
          </dd>
        </div>
        <div>
          <dt>Armazenado</dt>
          <dd>{formatBytes(user.stored_bytes)}</dd>
        </div>
      </dl>

      {deleting ? (
        <div className="user-block deletion">
          <h3>Exclusão em andamento</h3>
          <p role="status">
            {user.pending_files
              ? `Falta remover ${count(user.pending_files, 'arquivo', 'arquivos')}.`
              : 'Finalizando a exclusão.'}
          </p>
          <p className="muted">
            O acesso já foi encerrado e não há como desfazer. O servidor continua a
            remoção mesmo se você sair desta tela. Nenhuma outra ação está disponível até
            o fim.
          </p>
          {pollError && (
            <Alert kind="warning">
              Não foi possível atualizar o andamento. {pollError}
            </Alert>
          )}
          <button
            type="button"
            className="btn"
            disabled={retrying}
            onClick={() => void retry()}
          >
            {retrying ? 'Tentando…' : 'Tentar novamente'}
          </button>
        </div>
      ) : (
        <>
          <div className="user-block">
            <h3>Acesso</h3>
            <p className="muted" id="user-access-hint">
              {inactive
                ? 'A conta está bloqueada. Ao ativar, a pessoa volta a entrar com a mesma senha.'
                : 'Inativar bloqueia o acesso na hora e mantém documentos, cota e 2FA. Dá para reverter.'}
            </p>
            {reason && !inactive && (
              <p className="blocked" id="user-blocked">
                {reason}
              </p>
            )}
            <button
              type="button"
              className="btn"
              disabled={!inactive && reason !== null}
              aria-describedby={
                reason && !inactive ? 'user-access-hint user-blocked' : 'user-access-hint'
              }
              onClick={() => open({ kind: inactive ? 'activate' : 'deactivate' })}
            >
              {inactive ? 'Ativar conta' : 'Inativar conta'}
            </button>
          </div>

          <div className="user-block">
            <h3 ref={docsTitle} tabIndex={-1}>
              Documentos
            </h3>
            <p className="muted">
              O nome de cada arquivo é cifrado e não aparece aqui. O titular vê a mesma
              referência na tela Documentos.
            </p>
            {own && (
              <p className="blocked">
                Para excluir os seus próprios documentos, use a tela Documentos.
              </p>
            )}
            {docsError && <Alert>{docsError}</Alert>}
            {docs === null ? (
              docsError ? null : (
                <p className="muted">Carregando…</p>
              )
            ) : docs.length === 0 ? (
              <p className="empty">Nenhum documento nesta conta.</p>
            ) : (
              <div className="table-wrap">
                <table className="doc-table">
                  <caption className="sr-only">Documentos de {nickname}</caption>
                  <thead>
                    <tr>
                      <th scope="col">Referência</th>
                      <th scope="col" className="num">
                        Tamanho
                      </th>
                      <th scope="col" className="num">
                        Armazenado
                      </th>
                      <th scope="col">Data</th>
                      <th scope="col">
                        <span className="sr-only">Ações</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {docs.map((d) => (
                      <tr key={d.id}>
                        <th scope="row" className="name-cell">
                          <Reference id={d.id} label={`Copiar referência ${d.id}`} />
                          {d.shared && <small>Conteúdo compartilhado</small>}
                        </th>
                        <td className="num" data-label="Tamanho">
                          {formatBytes(d.size)}
                        </td>
                        <td className="num" data-label="Armazenado">
                          {formatBytes(d.stored_size)}
                        </td>
                        <td data-label="Data">{formatDate(d.created_at)}</td>
                        <td className="actions">
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            disabled={own}
                            aria-label={`Excluir documento ${d.id}`}
                            onClick={() => open({ kind: 'document', doc: d })}
                          >
                            <Icon name="trash" />
                            Excluir
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="user-block danger-zone">
            <h3>Excluir conta</h3>
            <p id="user-delete-hint">
              Apaga a conta e {volume(user)}. Não dá para desfazer.
            </p>
            {reason && (
              <p className="blocked" id="user-delete-blocked">
                {reason}
              </p>
            )}
            <button
              type="button"
              className="btn btn-danger"
              disabled={reason !== null}
              aria-describedby={
                reason ? 'user-delete-hint user-delete-blocked' : 'user-delete-hint'
              }
              onClick={() => open({ kind: 'delete' })}
            >
              <Icon name="trash" />
              Excluir conta
            </button>
          </div>
        </>
      )}

      {action?.kind === 'deactivate' && (
        <ActionDialog
          {...dialog}
          title={`Inativar a conta “${nickname}”?`}
          confirmLabel="Inativar conta"
          busyLabel="Inativando…"
          run={() => run(action)}
        >
          <p>
            As sessões abertas, os links de download e os envios em andamento são
            encerrados agora.
          </p>
          <p>
            {volume(user)}, a cota e o 2FA ficam guardados. Você pode ativar a conta
            depois.
          </p>
        </ActionDialog>
      )}
      {action?.kind === 'activate' && (
        <ActionDialog
          {...dialog}
          title={`Ativar a conta “${nickname}”?`}
          confirmLabel="Ativar conta"
          busyLabel="Ativando…"
          run={() => run(action)}
        >
          <p>A pessoa volta a acessar os documentos, mas precisa entrar de novo.</p>
        </ActionDialog>
      )}
      {action?.kind === 'document' && (
        <ActionDialog
          {...dialog}
          danger
          title="Excluir este documento?"
          confirmLabel="Excluir documento"
          busyLabel="Excluindo…"
          run={() => run(action)}
        >
          <dl className="facts">
            <div className="facts-wide">
              <dt>Conta</dt>
              <dd>{nickname}</dd>
            </div>
            <div className="facts-wide">
              <dt>Referência</dt>
              <dd>
                <code>{action.doc.id}</code>
              </dd>
            </div>
            <div>
              <dt>Tamanho</dt>
              <dd>{formatBytes(action.doc.size)}</dd>
            </div>
            <div>
              <dt>Enviado em</dt>
              <dd>{formatDate(action.doc.created_at)}</dd>
            </div>
          </dl>
          <p>
            {action.doc.shared &&
              'Outro documento da conta usa o mesmo conteúdo e continua disponível. '}
            Não dá para desfazer.
          </p>
        </ActionDialog>
      )}
      {(action?.kind === 'delete' || action?.kind === 'retry') && (
        <ActionDialog
          {...dialog}
          danger
          passwordFirst={action.kind === 'retry'}
          title={`Excluir a conta “${nickname}” para sempre?`}
          confirmLabel="Excluir conta"
          busyLabel="Excluindo…"
          requireText={nickname}
          run={() => run(action)}
        >
          <p>
            Serão apagados a conta, o acesso e <strong>{volume(user)}</strong>. Os
            documentos não podem ser recuperados.
          </p>
          <p>Para só bloquear o acesso, cancele e use Inativar conta.</p>
        </ActionDialog>
      )}
    </section>
  )
}

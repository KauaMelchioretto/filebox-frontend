import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { api } from '../api/endpoints'
import { setUnauthorizedHandler, tokenStore } from '../api/client'
import type { LoginChallenge, Me } from '../api/types'
import { reminderSeen } from '../mfa/reminderSeen'

export type LoginOutcome = { status: 'authenticated' } | LoginChallenge

export interface AuthValue {
  token: string | null
  me: Me | null
  /** true enquanto o perfil é carregado após um token existir. */
  loading: boolean
  /** Inicia a sessão ou devolve o desafio da próxima etapa, que não é guardado aqui. */
  login: (nickname: string, password: string) => Promise<LoginOutcome>
  logout: () => Promise<void>
  refreshMe: () => Promise<void>
}

// eslint-disable-next-line react-refresh/only-export-components
export const AuthContext = createContext<AuthValue | null>(null)

export interface SessionValue {
  /** Inicia a sessão com o token final, depois da segunda etapa. */
  completeLogin: (token: string) => void
  /** Troca o token da mesma conta, pois mudar o fator encerra as sessões anteriores. */
  renewSession: (token: string) => void
  /** Sair da tela agora perderia a ativação do autenticador ou os códigos de reserva. */
  navigationLocked: boolean
  lockNavigation: (locked: boolean) => void
  /** A pessoa saiu por vontade própria: o próximo login não volta à rota dela. */
  signedOut: boolean
}

function outsideProvider(): never {
  throw new Error('useSession deve ser usado dentro de AuthProvider')
}

const SessionContext = createContext<SessionValue>({
  completeLogin: outsideProvider,
  renewSession: outsideProvider,
  navigationLocked: false,
  lockNavigation: outsideProvider,
  signedOut: false,
})

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(() => tokenStore.get())
  const [me, setMe] = useState<Me | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [signedOut, setSignedOut] = useState(false)
  const [navigationLocked, lockNavigation] = useState(false)
  const loading = token !== null && me === null && !loadFailed

  useEffect(() => {
    setUnauthorizedHandler(() => {
      reminderSeen.clear()
      setToken(null)
      setMe(null)
    })
    return () => setUnauthorizedHandler(null)
  }, [])

  useEffect(() => {
    if (!token) return
    let cancelled = false
    api
      .me()
      .then((m) => {
        if (!cancelled) setMe(m)
      })
      .catch(() => {
        // 401 já limpa a sessão via handler; outros erros mantêm o token.
        if (!cancelled) setLoadFailed(true)
      })
    return () => {
      cancelled = true
    }
  }, [token])

  const renewSession = useCallback((next: string) => {
    setLoadFailed(false)
    tokenStore.renew(next)
    setToken(next)
  }, [])

  const completeLogin = useCallback((next: string) => {
    reminderSeen.clear()
    setMe(null)
    setLoadFailed(false)
    setSignedOut(false)
    tokenStore.set(next)
    setToken(next)
  }, [])

  const login = useCallback(
    async (nickname: string, password: string): Promise<LoginOutcome> => {
      const result = await api.login({ nickname, password })
      if ('access_token' in result) {
        completeLogin(result.access_token)
        return { status: 'authenticated' }
      }
      if (result.status === 'mfa_required' || result.status === 'enrollment_required') {
        return result
      }
      throw new Error('O servidor pediu uma etapa desconhecida. Recarregue a página.')
    },
    [completeLogin],
  )

  const logout = useCallback(async () => {
    try {
      await api.logout()
    } catch {
      // Mesmo que a revogação falhe, encerra a sessão local.
    }
    tokenStore.clear()
    reminderSeen.clear()
    setSignedOut(true)
    setToken(null)
    setMe(null)
  }, [])

  const refreshMe = useCallback(async () => {
    // Um envio pode chamar isto depois de a sessão da mesma conta ser renovada.
    const current = tokenStore.get()
    const profile = await api.me()
    if (current && current === tokenStore.get()) setMe(profile)
  }, [])

  const value = useMemo<AuthValue>(
    () => ({ token, me, loading, login, logout, refreshMe }),
    [token, me, loading, login, logout, refreshMe],
  )
  const session = useMemo<SessionValue>(
    () => ({ completeLogin, renewSession, navigationLocked, lockNavigation, signedOut }),
    [completeLogin, renewSession, navigationLocked, signedOut],
  )
  return (
    <AuthContext.Provider value={value}>
      <SessionContext.Provider value={session}>{children}</SessionContext.Provider>
    </AuthContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth deve ser usado dentro de AuthProvider')
  return ctx
}

/** Separado de `useAuth`: só as telas de segunda etapa trocam o token. */
// eslint-disable-next-line react-refresh/only-export-components
export function useSession(): SessionValue {
  return useContext(SessionContext)
}

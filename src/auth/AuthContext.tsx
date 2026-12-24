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
import type { Me } from '../api/types'

export interface AuthValue {
  token: string | null
  me: Me | null
  /** true enquanto o perfil é carregado após um token existir. */
  loading: boolean
  login: (nickname: string, password: string) => Promise<void>
  logout: () => Promise<void>
  refreshMe: () => Promise<void>
}

// eslint-disable-next-line react-refresh/only-export-components
export const AuthContext = createContext<AuthValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(() => tokenStore.get())
  const [me, setMe] = useState<Me | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const loading = token !== null && me === null && !loadFailed

  useEffect(() => {
    setUnauthorizedHandler(() => {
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

  const login = useCallback(async (nickname: string, password: string) => {
    const t = await api.login({ nickname, password })
    if (!('access_token' in t)) throw new Error('Etapa de verificação pendente.')
    setLoadFailed(false)
    tokenStore.set(t.access_token)
    setToken(t.access_token)
  }, [])

  const logout = useCallback(async () => {
    try {
      await api.logout()
    } catch {
      // Mesmo que a revogação falhe, encerra a sessão local.
    }
    tokenStore.clear()
    setToken(null)
    setMe(null)
  }, [])

  const refreshMe = useCallback(async () => {
    const profile = await api.me()
    if (token && token === tokenStore.get()) setMe(profile)
  }, [token])

  const value = useMemo<AuthValue>(
    () => ({ token, me, loading, login, logout, refreshMe }),
    [token, me, loading, login, logout, refreshMe],
  )
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth deve ser usado dentro de AuthProvider')
  return ctx
}

import { Navigate, Outlet, useLocation } from 'react-router'
import { useAuth, useSession } from '../auth/AuthContext'
import type { LoginState } from '../auth/returnPath'
import { MfaReminder } from '../mfa/MfaReminder'

export function RequireAuth() {
  const { token } = useAuth()
  const { signedOut } = useSession()
  const { pathname, search, hash } = useLocation()
  if (!token) {
    const state: LoginState = signedOut ? {} : { from: pathname + search + hash }
    return <Navigate to="/login" replace state={state} />
  }
  return (
    <>
      <MfaReminder />
      <Outlet />
    </>
  )
}

export function RequireAdmin() {
  const { me, loading } = useAuth()
  if (loading) return <p className="muted">Carregando…</p>
  if (me?.role !== 'admin') return <Navigate to="/documents" replace />
  return <Outlet />
}

import { Navigate, Outlet } from 'react-router'
import { useAuth } from '../auth/AuthContext'

export function RequireAuth() {
  const { token } = useAuth()
  if (!token) return <Navigate to="/login" replace />
  return <Outlet />
}

export function RequireAdmin() {
  const { me, loading } = useAuth()
  if (loading) return <p className="muted">Carregando…</p>
  if (me?.role !== 'admin') return <Navigate to="/documents" replace />
  return <Outlet />
}

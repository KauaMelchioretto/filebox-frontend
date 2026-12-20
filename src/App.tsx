import { Navigate, Route, Routes } from 'react-router'
import { Layout } from './components/Layout'
import { RequireAdmin, RequireAuth } from './components/RequireAuth'
import { useAuth } from './auth/AuthContext'
import { LoginPage } from './pages/LoginPage'
import { RegisterPage } from './pages/RegisterPage'
import { RecoverPage } from './pages/RecoverPage'
import { DocumentsPage } from './pages/DocumentsPage'
import { ConvertPage } from './pages/ConvertPage'
import { AccountPage } from './pages/AccountPage'
import { AdminPage } from './pages/AdminPage'

function Home() {
  const { token } = useAuth()
  return <Navigate to={token ? '/documents' : '/login'} replace />
}

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="login" element={<LoginPage />} />
        <Route path="register" element={<RegisterPage />} />
        <Route path="recover" element={<RecoverPage />} />
        <Route element={<RequireAuth />}>
          <Route path="documents" element={<DocumentsPage />} />
          <Route path="convert" element={<ConvertPage />} />
          <Route path="account" element={<AccountPage />} />
          <Route element={<RequireAdmin />}>
            <Route path="admin" element={<AdminPage />} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}

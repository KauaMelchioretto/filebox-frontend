import { NavLink, Outlet, useNavigate } from 'react-router'
import { useAuth, useSession } from '../auth/AuthContext'
import { Icon } from './icons'

export function Layout() {
  const { token, me, logout } = useAuth()
  const { navigationLocked } = useSession()
  const navigate = useNavigate()

  async function handleLogout() {
    await logout()
    navigate('/login', { replace: true })
  }

  return (
    <>
      <a className="skip-link" href="#conteudo">
        Ir para o conteúdo
      </a>
      <header className="app-header" inert={navigationLocked}>
        <div className="container header-inner">
          <NavLink to="/" className="brand">
            <span className="brand-mark" aria-hidden="true" />
            Filebox
          </NavLink>
          {token ? (
            !navigationLocked && (
              <>
                <nav aria-label="Principal" className="nav">
                  <NavLink to="/documents">Documentos</NavLink>
                  <NavLink to="/convert">Converter</NavLink>
                  <NavLink to="/account">Conta</NavLink>
                  {me?.role === 'admin' && <NavLink to="/admin">Administração</NavLink>}
                </nav>
                <div className="header-user">
                  {me && <span className="header-nick">{me.nickname}</span>}
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={handleLogout}
                  >
                    <Icon name="logout" />
                    Sair
                  </button>
                </div>
              </>
            )
          ) : (
            <nav aria-label="Principal" className="nav">
              <NavLink to="/login">Entrar</NavLink>
              <NavLink to="/register">Criar conta</NavLink>
            </nav>
          )}
        </div>
      </header>
      <main id="conteudo" className="container main">
        <Outlet />
      </main>
    </>
  )
}

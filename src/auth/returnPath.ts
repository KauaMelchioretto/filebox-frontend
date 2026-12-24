export type LoginNotice = 'interrupted' | 'expired' | 'uncertain'

/** Estado de navegação de /login. Nunca leva desafio, código ou senha. */
export interface LoginState {
  from?: string
  notice?: LoginNotice
}

const HOME = '/documents'

/** Rota pedida antes do login. Só aceita caminhos internos. */
export function returnPath(state: unknown): string {
  const from = (state as LoginState | null)?.from
  if (typeof from !== 'string' || !from.startsWith('/')) return HOME
  let url: URL
  try {
    url = new URL(from, window.location.origin)
  } catch {
    return HOME
  }
  const internal = url.origin === window.location.origin && !url.pathname.startsWith('//')
  if (!internal || url.pathname === '/login') return HOME
  return url.pathname + url.search + url.hash
}

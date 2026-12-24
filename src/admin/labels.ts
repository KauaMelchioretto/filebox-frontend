import type { AdminUser, Me, UserStatus } from '../api/types'
import { formatBytes } from '../format'

export const STATUS_LABEL: Record<UserStatus, string> = {
  active: 'Ativa',
  inactive: 'Inativa',
  deleting: 'Em exclusão',
}

export function roleLabel(user: AdminUser): string {
  return user.role === 'admin' ? 'Administrador' : 'Usuário'
}

export function mfaLabel(user: AdminUser): string {
  if (user.mfa_enabled === undefined) return '—'
  return user.mfa_enabled ? 'Ligada' : 'Desligada'
}

export function count(n: number, one: string, many: string): string {
  return `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`
}

export function volume(user: AdminUser): string {
  return `${count(user.documents, 'documento', 'documentos')} (${formatBytes(user.stored_bytes)} armazenados)`
}

/** Por que a conta não pode ser inativada nem excluída; null quando pode. */
export function blockedReason(user: AdminUser, me: Me | null): string | null {
  if (user.id === me?.id) {
    return 'Esta é a sua conta. Outro administrador precisa inativá-la ou excluí-la.'
  }
  if (user.managed_by_environment) {
    return 'Este administrador é definido na configuração do servidor. Remova-o de lá e reinicie o serviço para poder inativar ou excluir a conta.'
  }
  return null
}

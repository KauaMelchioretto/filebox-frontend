import type { Problem } from './types'

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly detail?: string
  readonly retryAfter?: number

  constructor(init: {
    status: number
    code: string
    title?: string
    detail?: string
    retryAfter?: number
  }) {
    super(init.detail ?? init.title ?? init.code)
    this.name = 'ApiError'
    this.status = init.status
    this.code = init.code
    this.detail = init.detail
    this.retryAfter = init.retryAfter
  }
}

export const converterNotConfiguredMessage =
  'Conversão indisponível para este arquivo. Serviço não parametrizado'

const MESSAGES: Record<string, string> = {
  invalid_request: 'Dados inválidos. Revise os campos e tente novamente.',
  unauthorized: 'Sessão expirada. Entre novamente.',
  forbidden: 'Você não tem permissão para essa ação.',
  invalid_invite: 'Código de convite inválido, expirado ou já utilizado.',
  too_many_requests: 'Muitas requisições. Aguarde um instante e tente de novo.',
  nickname_taken: 'Este apelido já está em uso.',
  invalid_credentials: 'Apelido ou senha incorretos.',
  too_many_attempts: 'Muitas tentativas. Aguarde antes de tentar novamente.',
  not_found: 'Item não encontrado.',
  payload_too_large: 'O arquivo é grande demais.',
  unsupported_encoding: 'Codificação de conteúdo não suportada.',
  checksum_mismatch: 'Falha na verificação de integridade do arquivo.',
  out_of_order: 'Envio fora de ordem. Tente novamente.',
  insufficient_storage: 'Armazenamento insuficiente no servidor.',
  quota_exceeded: 'Você atingiu o limite de documentos da sua conta.',
  too_many_uploads: 'Há envios demais em andamento. Aguarde e tente de novo.',
  unsupported_conversion:
    'Este arquivo não pode ser convertido para o formato escolhido.',
  converter_not_configured: converterNotConfiguredMessage,
  conversion_queue_full: 'A fila de conversões está cheia. Aguarde e tente de novo.',
  account_inactive: 'Esta conta está inativa. Fale com o administrador.',
  account_deleting: 'Esta conta está sendo excluída.',
  invalid_code: 'Código inválido ou já utilizado. Confira e tente de novo.',
  mfa_code_required: 'Informe o código do autenticador ou um código de reserva.',
  challenge_expired: 'O tempo desta etapa acabou. Comece de novo.',
  mfa_unavailable:
    'A verificação em duas etapas está indisponível no servidor. Tente mais tarde.',
  enrollment_unavailable:
    'A configuração da verificação em duas etapas está pausada. Tente mais tarde.',
  mfa_already_enabled: 'A verificação em duas etapas já está ativa nesta conta.',
  mfa_not_enabled: 'A verificação em duas etapas não está ativa nesta conta.',
  mfa_required_by_policy:
    'Esta conta precisa manter a verificação em duas etapas. Você pode trocar o autenticador.',
  mfa_enrollment_required:
    'Configure a verificação em duas etapas para usar a administração.',
  reauthentication_required: 'Confirme sua senha para continuar.',
  self_operation: 'Você não pode fazer isso com a sua própria conta.',
  last_admin: 'É preciso manter pelo menos um administrador ativo.',
  admin_managed_by_environment:
    'Este administrador é definido na configuração do servidor. Remova-o de lá e reinicie o serviço antes de continuar.',
  confirmation_mismatch: 'O apelido digitado não confere com o da conta.',
  not_ready: 'Servidor indisponível no momento. Tente novamente em instantes.',
  internal: 'Erro interno do servidor. Tente novamente mais tarde.',
  network: 'Não foi possível conectar ao servidor.',
}

export function problemFrom(
  body: unknown,
  status: number,
  retryAfter?: number,
): ApiError {
  const p = (typeof body === 'object' && body !== null ? body : {}) as Partial<Problem>
  return new ApiError({
    status,
    code:
      typeof p.code === 'string' ? p.code : status === 401 ? 'unauthorized' : 'internal',
    title: p.title,
    detail: p.detail,
    retryAfter,
  })
}

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    const known = MESSAGES[err.code]
    if (known) {
      if (err.retryAfter && (err.code === 'too_many_attempts' || err.status === 429)) {
        return `${known} (tente novamente em ${err.retryAfter}s)`
      }
      return known
    }
    return err.detail ?? err.message
  }
  if (err instanceof Error) return err.message
  return 'Ocorreu um erro inesperado.'
}

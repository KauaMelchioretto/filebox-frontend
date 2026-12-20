export type Role = 'user' | 'admin'

export interface Problem {
  type?: string
  title: string
  status: number
  detail?: string
  code: string
}

export interface Token {
  access_token: string
  token_type: 'Bearer'
  expires_at: string
}

export interface Usage {
  documents: number
  original_bytes: number
  stored_bytes: number
  /** 0 = sem cota por usuário. */
  quota_bytes: number
}

export interface User {
  id: string
  nickname: string
  role?: Role
  created_at: string
}

export interface Me extends User {
  usage: Usage
  /** null = ilimitado. */
  max_documents: number | null
}

export interface RegisteredUser extends User {
  recovery_key: string
}

export interface RecoveryKey {
  recovery_key: string
}

export interface DocumentItem {
  id: string
  name: string
  mime_type: string
  size: number
  stored_size: number
  sha256: string
  created_at: string
  deduplicated?: boolean
}

export type ConversionTarget = 'png' | 'jpeg' | 'xlsx' | 'pdf' | 'md' | 'html'

export interface ConversionTargets {
  targets: ConversionTarget[]
  unavailable_reason?: 'converter_not_configured'
}

/** Par aceito pela conversão avulsa (`GET /v1/convert/formats`). */
export interface ConversionFormat {
  source: string
  target: ConversionTarget
  max_bytes: number
  /** Falso quando o conversor do par não está configurado no servidor. */
  available: boolean
}

export type ConversionStatus = 'queued' | 'running' | 'succeeded' | 'failed'

export interface Conversion {
  id: string
  source_document_id: string
  target_format: ConversionTarget
  status: ConversionStatus
  created_at: string
  started_at?: string
  finished_at?: string
  /** Presente quando status = succeeded. */
  output_document_id?: string
  /** Presente quando status = failed. */
  error_code?: string
}

export interface DownloadTicket {
  url: string
  expires_at: string
}

export interface InviteCreated {
  id: string
  code: string
  expires_at: string
}

export interface Invite {
  id: string
  created_at: string
  expires_at: string
  used_at?: string | null
  used_by_nickname?: string | null
  revoked_at?: string | null
}

export interface AdminUser {
  id: string
  nickname: string
  role: Role
  created_at: string
  documents: number
  stored_bytes: number
  /** null = cota padrão. */
  max_documents: number | null
}

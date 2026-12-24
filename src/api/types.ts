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

/** Resposta do login. Servidores anteriores ao 2FA não enviam `status`. */
export type LoginResult = (Token & { status?: 'authenticated' }) | LoginChallenge

export interface LoginChallenge {
  status: 'enrollment_required' | 'mfa_required'
  challenge_token: string
  /** Segundos. */
  expires_in: number
}

export interface MfaEnrollment {
  enrollment_id: string
  /** Chave em base32 para digitar no autenticador. */
  secret: string
  otpauth_uri: string
  issuer: string
  account: string
  expires_in: number
}

export interface MfaRecoveryCodes {
  recovery_codes: string[]
}

export type MfaActivated = Token & MfaRecoveryCodes

export type MfaVerified = Token & {
  recovery_code_used: boolean
  recovery_codes_remaining?: number
}

export interface MfaState {
  /** O servidor aceita novas configurações agora. */
  available: boolean
  enabled: boolean
  required: boolean
  can_disable: boolean
  reminder_due: boolean
  confirmed_at: string | null
  recovery_codes_remaining: number | null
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
  /** Ausente em servidores anteriores ao 2FA. */
  mfa?: MfaState
}

export interface RegisteredUser extends User {
  recovery_key: string
  status?: 'registered' | 'enrollment_required'
  challenge_token?: string
  expires_in?: number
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

export type ConversionTarget = 'png' | 'jpeg' | 'xlsx' | 'csv' | 'pdf' | 'md' | 'html'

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

export interface Sheet {
  /** Posição na pasta de trabalho. */
  index: number
  name: string
}

export interface SheetList {
  sheets: Sheet[]
  hidden_sheets: number
}

export type ConversionWarning =
  | 'formatting_lost'
  | 'formula_cached_values'
  | 'formula_text_escaped'
  | 'hidden_rows_or_columns_included'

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
  warnings?: ConversionWarning[]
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
  /** O administrador que o criou está inativo; volta a valer se ele for reativado. */
  suspended?: boolean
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
  /** Ausentes em servidores anteriores à gestão de contas. */
  status?: UserStatus
  mfa_enabled?: boolean
  managed_by_environment?: boolean
  /** Arquivos ainda por remover durante a exclusão. */
  pending_files?: number
}

export type UserStatus = 'active' | 'inactive' | 'deleting'

/** Documento visto pela administração: sem nome, tipo ou hash, que são cifrados. */
export interface AdminDocument {
  id: string
  owner_id: string
  size: number
  stored_size: number
  created_at: string
  /** Outro documento do titular usa o mesmo conteúdo. */
  shared: boolean
}

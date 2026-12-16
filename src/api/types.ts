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

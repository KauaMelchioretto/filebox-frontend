import {
  apiBase,
  convertFile,
  request,
  uploadFile,
  type ConvertHandle,
  type ConvertPhase,
  type UploadHandle,
} from './client'
import type {
  AdminUser,
  Conversion,
  ConversionFormat,
  ConversionTarget,
  ConversionTargets,
  DocumentItem,
  DownloadTicket,
  Invite,
  InviteCreated,
  Me,
  RecoveryKey,
  RegisteredUser,
  Token,
} from './types'

export const api = {
  register: (b: { nickname: string; password: string; invite_code?: string }) =>
    request<RegisteredUser>('/v1/auth/register', {
      method: 'POST',
      body: b,
      auth: false,
    }),
  login: (b: { nickname: string; password: string }) =>
    request<Token>('/v1/auth/login', { method: 'POST', body: b, auth: false }),
  recover: (b: { nickname: string; recovery_key: string; new_password: string }) =>
    request<RecoveryKey>('/v1/auth/recover', { method: 'POST', body: b, auth: false }),
  logout: () => request<void>('/v1/auth/logout', { method: 'POST' }),
  me: () => request<Me>('/v1/me'),
  changePassword: (b: { current_password: string; new_password: string }) =>
    request<void>('/v1/me/password', { method: 'POST', body: b }),
  createRecoveryKey: (password: string) =>
    request<RecoveryKey>('/v1/me/recovery-key', { method: 'POST', body: { password } }),

  listDocuments: () => request<{ items: DocumentItem[] }>('/v1/documents'),
  deleteDocument: (id: string) =>
    request<void>(`/v1/documents/${id}`, { method: 'DELETE' }),
  uploadDocument: (file: File, onProgress: (fraction: number) => void): UploadHandle =>
    uploadFile<DocumentItem>(file, onProgress),
  downloadTicket: (id: string) =>
    request<DownloadTicket>(`/v1/documents/${id}/download-ticket`, { method: 'POST' }),

  conversionTargets: (id: string) =>
    request<ConversionTargets>(`/v1/documents/${id}/conversions`),
  createConversion: (id: string, target: ConversionTarget) =>
    request<Conversion>(`/v1/documents/${id}/conversions`, {
      method: 'POST',
      body: { target_format: target },
    }),
  getConversion: (id: string) => request<Conversion>(`/v1/conversions/${id}`),
  conversionFormats: () =>
    request<{ formats: ConversionFormat[] }>('/v1/convert/formats'),
  /** Converte sem guardar o arquivo na conta. */
  convertFile: (
    file: File,
    target: ConversionTarget,
    onProgress: (phase: ConvertPhase, fraction: number | null) => void,
  ): ConvertHandle => convertFile(file, target, onProgress),

  createInvite: (expiresInHours?: number) =>
    request<InviteCreated>('/v1/admin/invites', {
      method: 'POST',
      body: expiresInHours ? { expires_in_hours: expiresInHours } : undefined,
    }),
  listInvites: () => request<{ items: Invite[] }>('/v1/admin/invites'),
  revokeInvite: (id: string) =>
    request<void>(`/v1/admin/invites/${id}`, { method: 'DELETE' }),
  listUsers: () => request<{ items: AdminUser[] }>('/v1/admin/users'),
  updateUserQuota: (id: string, maxDocuments: number | null) =>
    request<AdminUser>(`/v1/admin/users/${id}`, {
      method: 'PATCH',
      body: { max_documents: maxDocuments },
    }),
}

/** Dispara o download navegando um <a> oculto para a URL do ticket. */
export async function downloadDocument(id: string): Promise<void> {
  const ticket = await api.downloadTicket(id)
  const a = document.createElement('a')
  a.href = `${apiBase()}${ticket.url}`
  a.hidden = true
  document.body.appendChild(a)
  a.click()
  a.remove()
}

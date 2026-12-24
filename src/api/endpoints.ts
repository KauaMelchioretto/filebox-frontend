import {
  apiBase,
  convertFile,
  request,
  type ConvertHandle,
  type ConvertPhase,
} from './client'
import type {
  AdminDocument,
  AdminUser,
  Conversion,
  ConversionFormat,
  ConversionTarget,
  ConversionTargets,
  DocumentItem,
  DownloadTicket,
  Invite,
  InviteCreated,
  LoginResult,
  Me,
  MfaActivated,
  MfaEnrollment,
  MfaRecoveryCodes,
  MfaVerified,
  RecoveryKey,
  RegisteredUser,
  SheetList,
} from './types'

export const api = {
  register: (b: { nickname: string; password: string; invite_code?: string }) =>
    request<RegisteredUser>('/v1/auth/register', {
      method: 'POST',
      body: b,
      auth: false,
    }),
  login: (b: { nickname: string; password: string }) =>
    request<LoginResult>('/v1/auth/login', { method: 'POST', body: b, auth: false }),
  /** Com `challenge_token` não usa a sessão; sem ele, exige senha e, se houver fator, código. */
  startMfaEnrollment: (
    b: { challenge_token: string } | { password: string; code?: string },
  ) =>
    request<MfaEnrollment>('/v1/auth/mfa/enroll/start', {
      method: 'POST',
      body: b,
      auth: !('challenge_token' in b),
    }),
  confirmMfaEnrollment: (b: {
    challenge_token?: string
    enrollment_id: string
    code: string
  }) =>
    request<MfaActivated>('/v1/auth/mfa/enroll/confirm', {
      method: 'POST',
      body: b,
      auth: !b.challenge_token,
    }),
  verifyMfa: (b: { challenge_token: string; code: string }) =>
    request<MfaVerified>('/v1/auth/mfa/verify', { method: 'POST', body: b, auth: false }),
  reauthenticate: (b: { password: string; code?: string }) =>
    request<{ valid_until: string }>('/v1/auth/reauthenticate', {
      method: 'POST',
      body: b,
    }),
  snoozeMfaReminder: () =>
    request<{ remind_after: string }>('/v1/me/mfa/reminder/snooze', { method: 'POST' }),
  regenerateMfaRecoveryCodes: (b: { password: string; code: string }) =>
    request<MfaRecoveryCodes>('/v1/me/mfa/recovery-codes/regenerate', {
      method: 'POST',
      body: b,
    }),
  disableMfa: (b: { password: string; code: string }) =>
    request<void>('/v1/me/mfa/disable', { method: 'POST', body: b }),
  recover: (b: { nickname: string; recovery_key: string; new_password: string }) =>
    request<RecoveryKey>('/v1/auth/recover', { method: 'POST', body: b, auth: false }),
  logout: () => request<void>('/v1/auth/logout', { method: 'POST' }),
  me: () => request<Me>('/v1/me'),
  changePassword: (b: {
    current_password: string
    new_password: string
    code?: string
  }) => request<void>('/v1/me/password', { method: 'POST', body: b }),
  createRecoveryKey: (password: string, code?: string) =>
    request<RecoveryKey>('/v1/me/recovery-key', {
      method: 'POST',
      body: { password, code },
    }),

  listDocuments: () => request<{ items: DocumentItem[] }>('/v1/documents'),
  deleteDocument: (id: string) =>
    request<void>(`/v1/documents/${id}`, { method: 'DELETE' }),
  downloadTicket: (id: string) =>
    request<DownloadTicket>(`/v1/documents/${id}/download-ticket`, { method: 'POST' }),

  conversionTargets: (id: string) =>
    request<ConversionTargets>(`/v1/documents/${id}/conversions`),
  documentSheets: (id: string) => request<SheetList>(`/v1/documents/${id}/sheets`),
  createConversion: (id: string, target: ConversionTarget, sheet?: number) =>
    request<Conversion>(`/v1/documents/${id}/conversions`, {
      method: 'POST',
      body: { target_format: target, sheet },
    }),
  getConversion: (id: string) => request<Conversion>(`/v1/conversions/${id}`),
  conversionFormats: () =>
    request<{ formats: ConversionFormat[] }>('/v1/convert/formats'),
  /** Converte sem guardar o arquivo na conta. */
  convertFile: (
    file: File,
    target: ConversionTarget,
    onProgress: (phase: ConvertPhase, fraction: number | null) => void,
    sheet?: number,
  ): ConvertHandle => convertFile(file, target, onProgress, sheet),
  /** Abas de um XLSX local; o arquivo não é guardado. */
  fileSheets: (file: File, signal?: AbortSignal) =>
    request<SheetList>(`/v1/convert/sheets?name=${encodeURIComponent(file.name)}`, {
      method: 'POST',
      file,
      signal,
    }),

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
  getUser: (id: string) => request<AdminUser>(`/v1/admin/users/${id}`),
  deactivateUser: (id: string) =>
    request<AdminUser>(`/v1/admin/users/${id}/deactivate`, { method: 'POST' }),
  activateUser: (id: string) =>
    request<AdminUser>(`/v1/admin/users/${id}/activate`, { method: 'POST' }),
  /** Inicia (ou retoma) a exclusão; terminou quando `getUser` responde 404. */
  deleteUser: (id: string, confirmNickname: string) =>
    request<AdminUser>(`/v1/admin/users/${id}/deletion`, {
      method: 'POST',
      body: { confirm_nickname: confirmNickname },
    }),
  listUserDocuments: (id: string) =>
    request<{ items: AdminDocument[] }>(`/v1/admin/users/${id}/documents`),
  deleteUserDocument: (id: string, documentId: string) =>
    request<void>(`/v1/admin/users/${id}/documents/${documentId}`, { method: 'DELETE' }),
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

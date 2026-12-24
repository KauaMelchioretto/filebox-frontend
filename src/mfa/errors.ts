import { ApiError, errorMessage } from '../api/errors'

export function hasCode(err: unknown, ...codes: string[]): boolean {
  return err instanceof ApiError && codes.includes(err.code)
}

/** Mensagem para quem já entrou e só confirma a senha. */
export function confirmationMessage(err: unknown): string {
  return hasCode(err, 'invalid_credentials') ? 'Senha incorreta.' : errorMessage(err)
}

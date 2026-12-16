import { NICKNAME_PATTERN } from './format'

export function validateLogin(nickname: string, password: string) {
  const errors: { nickname?: string; password?: string } = {}
  if (!NICKNAME_PATTERN.test(nickname)) {
    errors.nickname =
      'Use de 3 a 32 caracteres: letras, números, ponto, hífen ou sublinhado.'
  }
  if (password.length < 8) errors.password = 'A senha deve ter ao menos 8 caracteres.'
  else if (password.length > 128)
    errors.password = 'A senha deve ter no máximo 128 caracteres.'
  return errors
}

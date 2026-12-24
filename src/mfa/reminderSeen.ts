const KEY = 'filebox.mfa-reminder'

/** Conta que já viu o lembrete nesta sessão. Guarda só o id, para resistir à recarga. */
export const reminderSeen = {
  has: (userId: string): boolean => sessionStorage.getItem(KEY) === userId,
  mark: (userId: string) => sessionStorage.setItem(KEY, userId),
  clear: () => sessionStorage.removeItem(KEY),
}

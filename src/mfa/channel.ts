/** Avisos entre abas da mesma conta. Só o evento circula, sem token, código ou segredo. */
export type MfaEvent = 'check' | 'seen' | 'dismissed' | 'activated'

export function openMfaChannel(userId: string): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null
  return new BroadcastChannel(`filebox.mfa.${userId}`)
}

export function announceActivation(userId: string) {
  const channel = openMfaChannel(userId)
  channel?.postMessage('activated' satisfies MfaEvent)
  channel?.close()
}

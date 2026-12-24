import { render } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router'
import { vi } from 'vitest'
import { App } from '../App'
import { apiBase } from '../api/client'
import type { Me, MfaEnrollment, MfaState } from '../api/types'
import { AuthProvider } from '../auth/AuthContext'

export const mfaState = (over: Partial<MfaState> = {}): MfaState => ({
  available: true,
  enabled: false,
  required: false,
  can_disable: false,
  reminder_due: false,
  confirmed_at: null,
  recovery_codes_remaining: null,
  ...over,
})

export const profile = (mfa?: MfaState, over: Partial<Me> = {}): Me => ({
  id: 'u1',
  nickname: 'maria',
  role: 'user',
  created_at: '2026-01-01T00:00:00Z',
  usage: { documents: 0, original_bytes: 0, stored_bytes: 0, quota_bytes: 0 },
  max_documents: null,
  mfa,
  ...over,
})

export const enrollment: MfaEnrollment = {
  enrollment_id: 'e1',
  secret: 'JBSWY3DPEHPK3PXP',
  otpauth_uri: 'otpauth://totp/Filebox:maria?secret=JBSWY3DPEHPK3PXP&issuer=Filebox',
  issuer: 'Filebox',
  account: 'maria',
  expires_in: 600,
}

export const backupCodes = Array.from(
  { length: 10 },
  (_, i) => `AAAA-BBBB-CCCC-DDD${'ABCDEFGHIJ'[i]}`,
)

export const problem = (status: number, code: string, headers?: Record<string, string>) =>
  Response.json({ status, code, title: code }, { status, headers })

export interface Call {
  route: string
  body: unknown
  authorization?: string
}

type Reply = (call: Call) => Response | Promise<Response>

/** API simulada: responde por rota e registra as chamadas. */
export function serve(routes: Record<string, Reply>) {
  const calls: Call[] = []
  const all: Record<string, Reply> = {
    'GET /v1/documents': () => Response.json({ items: [] }),
    'POST /v1/auth/logout': () => new Response(null, { status: 204 }),
    ...routes,
  }
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const headers = init.headers as Record<string, string>
    const call: Call = {
      route: `${init.method} ${url.replace(apiBase(), '')}`,
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
      authorization: headers.Authorization,
    }
    calls.push(call)
    const reply = all[call.route]
    if (!reply) throw new Error(`rota não simulada: ${call.route}`)
    const res = await reply(call)
    // Como no navegador, um pedido abortado não entrega a resposta.
    init.signal?.throwIfAborted()
    return res
  })
  return {
    calls,
    to: (route: string) => calls.filter((c) => c.route === route),
  }
}

export function renderApp(path: string, state?: unknown) {
  function Probe() {
    const { pathname, search } = useLocation()
    return <span data-testid="rota">{pathname + search}</span>
  }
  const [pathname, search = ''] = path.split('?')
  return render(
    <MemoryRouter initialEntries={[{ pathname, search: search && `?${search}`, state }]}>
      <AuthProvider>
        <App />
        <Probe />
      </AuthProvider>
    </MemoryRouter>,
  )
}

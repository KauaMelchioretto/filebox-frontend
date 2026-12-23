/** Encaminha o XMLHttpRequest das partes para o `fetch` simulado no teste. */
export class FetchXhr {
  upload: { onprogress?: (e: { loaded: number }) => void } = {}
  onload?: () => void
  onerror?: () => void
  onabort?: () => void
  onloadend?: () => void
  status = 0
  responseText = ''
  private init = { method: '', headers: {} as Record<string, string> }
  private url = ''
  private headers = new Headers()
  private aborted = false

  open(method: string, url: string) {
    this.init.method = method
    this.url = url
  }
  setRequestHeader(name: string, value: string) {
    this.init.headers[name] = value
  }
  getResponseHeader(name: string) {
    return this.headers.get(name)
  }
  abort() {
    this.aborted = true
    this.onabort?.()
    this.onloadend?.()
  }
  async send(body: Uint8Array<ArrayBuffer>) {
    try {
      const pending = fetch(this.url, { ...this.init, body })
      this.upload.onprogress?.({ loaded: body.length / 2 })
      const res = await pending
      this.responseText = await res.text()
      this.status = res.status
      this.headers = res.headers
      if (!this.aborted) this.onload?.()
    } catch {
      if (!this.aborted) this.onerror?.()
    }
    if (!this.aborted) this.onloadend?.()
  }
}

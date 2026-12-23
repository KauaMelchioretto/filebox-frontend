/** Um quadro Zstd independente por bloco. O servidor lê os quadros concatenados. */
export class Compressor {
  private worker?: Worker

  compress(bytes: Uint8Array, signal: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
    return new Promise((resolve, reject) => {
      signal.throwIfAborted()
      const worker = (this.worker ??= new Worker(
        new URL('./zstd.worker.ts', import.meta.url),
        { type: 'module' },
      ))
      const abort = () => reject(signal.reason)
      signal.addEventListener('abort', abort, { once: true })
      const finish = (result?: Uint8Array<ArrayBuffer>) => {
        signal.removeEventListener('abort', abort)
        if (result) resolve(result)
        else reject(new Error('Falha na compactação. Tente enviar sem compactar.'))
      }
      worker.onerror = () => finish()
      worker.onmessage = (event) => finish(event.data)
      worker.postMessage(bytes)
    })
  }

  close() {
    this.worker?.terminate()
  }
}

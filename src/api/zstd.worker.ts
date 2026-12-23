import { compress, init } from '@bokuweb/zstd-wasm'

let ready: Promise<void> | undefined
self.onmessage = async ({ data }: MessageEvent<Uint8Array>) => {
  try {
    ready ??= init()
    await ready
    const bytes = compress(data, 3)
    self.postMessage(bytes, { transfer: [bytes.buffer] })
  } catch {
    self.postMessage(null)
  }
}

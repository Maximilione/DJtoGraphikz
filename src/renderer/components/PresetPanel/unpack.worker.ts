/** Reads and unpacks a setlist export off the main thread: see readBundle. */
import { readBundle } from './sequences'

self.onmessage = async (e: MessageEvent<Blob>) => {
  try {
    self.postMessage({ ok: await readBundle(e.data) })
  } catch {
    self.postMessage({ ok: null })
  }
}

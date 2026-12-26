/** Decodes HAP frames off the thread that draws: see decodeFrame in hapContainer.ts. */
import { decodeHapFrame, type HapFourcc } from './hap'

self.onmessage = (e: MessageEvent<{ id: number; raw: Uint8Array; fourcc: HapFourcc; width: number; height: number }>) => {
  const { id, raw, fourcc, width, height } = e.data
  try {
    const frame = decodeHapFrame(raw, fourcc, width, height)
    // an uncompressed frame is a view on `raw`: moving the buffer keeps the view's offset
    self.postMessage({ id, frame }, { transfer: frame.alpha ? [frame.data.buffer, frame.alpha.buffer] : [frame.data.buffer] })
  } catch (err) {
    self.postMessage({ id, error: (err as Error).message })
  }
}

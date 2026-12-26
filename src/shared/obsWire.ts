/**
 * Wire format of the OBS / browser output feed (I2).
 *
 * The output window gets the show over IPC: `engine:state-update`,
 * `audio:data`, `overlay:*`, `output:slice`, `output:set-resolution`. A browser
 * on the LAN gets the very same channels and the very same arguments over SSE
 * (`GET /events`): one frame per IPC message, `event:` = channel, `data:` =
 * the args array as JSON. The only thing JSON cannot carry is the spectrum
 * (a Uint8Array), which travels as base64 under a marker key.
 *
 * Pure: no Electron, no DOM — shared by main (encode), the output page
 * (decode) and scripts/check-obs.mjs.
 *
 * ponytail: SSE, not WebSocket — nothing flows back from the browser, and
 * ~30 msg/s × ~3 kB (2048 spectrum bytes in base64) is nothing on a LAN.
 */

const U8 = '__u8'

// Main encodes 2048 spectrum bytes 30 times a second while OBS is connected:
// Buffer does it natively; in a browser, chunked fromCharCode instead of one
// string concatenation per byte.
function u8ToB64(bytes: Uint8Array): string {
  const B = (globalThis as any).Buffer
  if (B) return B.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64')
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x2000) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x2000) as unknown as number[])
  }
  return btoa(s)
}

function b64ToU8(b64: string): Uint8Array {
  const s = atob(b64)
  const out = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i)
  return out
}

/** One SSE frame for an IPC message: `event: <channel>\ndata: <json>\n\n`. */
export function encodeEvent(channel: string, args: unknown[]): string {
  if (/[\r\n]/.test(channel)) throw new Error('bad channel')
  const json = JSON.stringify(args, (_k, v) => (v instanceof Uint8Array ? { [U8]: u8ToB64(v) } : v))
  return `event: ${channel}\ndata: ${json}\n\n`
}

/** The args array back from an SSE frame's `data`. */
export function decodeEvent(data: string): unknown[] {
  const args = JSON.parse(data, (_k, v) =>
    v && typeof v === 'object' && typeof v[U8] === 'string' ? b64ToU8(v[U8]) : v)
  return Array.isArray(args) ? args : []
}

/**
 * The output token as a browser can hand it over: `?token=` on the page and
 * on the EventSource, the `djg-out` cookie for the module scripts the page
 * loads (a <script src> cannot carry a query string we control).
 */
export function tokenFromRequest(url: string, cookie = ''): string {
  const q = url.indexOf('?')
  if (q >= 0) {
    const t = new URLSearchParams(url.slice(q + 1)).get('token')
    if (t) return t
  }
  const m = /(?:^|;\s*)djg-out=([A-Za-z0-9]+)/.exec(cookie)
  return m ? m[1] : ''
}

// ---- feed back-pressure (main side) ----

/** A feed client that has taken no byte for this long, with data waiting, is gone */
export const FEED_STALL_MS = 5000
/**
 * Whatever the peer is doing, main never holds more than this for it. Audio
 * and plain state stop being queued long before (latest wins), so only the
 * frames that cannot be skipped (overlays, a state carrying the ISF images)
 * add up to it. The replay at connect does not: it is encoded one message at a
 * time, from what main holds anyway.
 */
export const FEED_HARD_BACKLOG = 32 << 20

/** `drained` at the last progress seen, and when */
export interface FeedMark { drained: number; at: number }

/**
 * True when the client must be dropped. The rule used to be "more than 1 MiB
 * waiting", checked 33 ms after the connect replay: one state with images in
 * it is more than that, so a browser on another machine was kicked while
 * still downloading its first frame, reconnected, got the replay again — a
 * loop, and a black OBS source. A backlog alone says nothing; a backlog that
 * does not move does.
 *
 * @param drained bytes handed to the feed minus bytes still waiting
 * @param backlog bytes still waiting
 */
export function feedStalled(mark: FeedMark, drained: number, backlog: number, now: number): boolean {
  if (backlog > FEED_HARD_BACKLOG) return true
  if (backlog === 0 || drained > mark.drained) { mark.drained = drained; mark.at = now; return false }
  return now - mark.at > FEED_STALL_MS
}

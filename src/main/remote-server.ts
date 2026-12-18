import { app, BrowserWindow, ipcMain } from 'electron'
import { createServer, type IncomingMessage, type ServerResponse } from 'http'
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'crypto'
import { networkInterfaces } from 'os'
import { readFile } from 'fs/promises'
import { readFileSync, writeFileSync } from 'fs'
import { basename, join } from 'path'
import { AUDIO_SOURCES } from '../engine/EffectParams'
import { encodeEvent, feedStalled, tokenFromRequest, type FeedMark } from '../shared/obsWire'

// Web remote: phone on the same wifi opens the QR, enters the pairing code,
// gets a session token and drives the engine over plain HTTP.
// ponytail: HTTP POST + 1.5s state polling, no WebSocket — on a LAN the
// latency is fine; switch to `ws` only if slider feel ever demands it.
//
// The page is fully data-driven: the renderer pushes catalogs (effects, posts,
// palettes, genres, ...) via 'remote:defs' and the look bank via 'remote:looks';
// the server only caches and serves them at /defs. No hardcoded lists here.

const BASE_PORT = 9666
// Pairing lockout, two budgets over the same window:
// - per address: PAIR_ADDR_MAX wrong codes, then that address waits a window.
//   One noisy host is stopped well before it can lock pairing for everyone.
// - global: PAIR_GLOBAL_MAX wrong codes from all addresses together, then
//   nobody pairs for a window and the code changes. This is the hard ceiling:
//   20 per 10 minutes is 2880 guesses a day against 10^6 codes, about 0.1% in
//   an 8 hour night and 240 days for an even chance, whatever the number of
//   source addresses.
export const PAIR_ADDR_MAX = 5
export const PAIR_GLOBAL_MAX = 20
export const PAIR_WINDOW_MS = 600_000
export const MAX_PAIR_CLIENTS = 64

type PairBucket = { fails: number; since: number; lockedUntil: number }
const emptyBucket = (): PairBucket => ({ fails: 0, since: 0, lockedUntil: 0 })
const bucketLive = (b: PairBucket, now: number) =>
  now < b.lockedUntil || (b.fails > 0 && now - b.since < PAIR_WINDOW_MS)
/** One wrong code against a bucket; true when it just locked */
function bucketHit(b: PairBucket, max: number, now: number): boolean {
  if (!bucketLive(b, now)) { b.fails = 0; b.since = now }
  if (++b.fails < max) return false
  b.fails = 0
  b.lockedUntil = now + PAIR_WINDOW_MS
  return true
}

/**
 * Pure (time comes in as an argument): scripts/check-pairing.mjs drives it.
 * A correct code resets nothing: it must not hand the budget back.
 */
export class PairGuard {
  private byAddr = new Map<string, PairBucket>()
  // Addresses that arrive while the map is full of live entries share this
  // one: evicting a live entry would give its address a fresh budget.
  private shared = emptyBucket()
  private global = emptyBucket()

  constructor(private onGlobalLock: () => void = () => {}) {}

  get size(): number { return this.byAddr.size }

  private bucket(client: string, now: number, create: boolean): PairBucket | undefined {
    const known = this.byAddr.get(client)
    if (known) return known
    if (this.byAddr.size >= MAX_PAIR_CLIENTS) {
      for (const [k, b] of this.byAddr) if (!bucketLive(b, now)) this.byAddr.delete(k)
    }
    if (this.byAddr.size >= MAX_PAIR_CLIENTS) return this.shared
    if (!create) return undefined
    const b = emptyBucket()
    this.byAddr.set(client, b)
    return b
  }

  /** Milliseconds before `client` may try a code; 0 = it may try now */
  blockedFor(client: string, now: number): number {
    const own = this.bucket(client, now, false)?.lockedUntil ?? 0
    return Math.max(0, own - now, this.global.lockedUntil - now)
  }

  /** Record one wrong code from `client` */
  fail(client: string, now: number): void {
    bucketHit(this.bucket(client, now, true)!, PAIR_ADDR_MAX, now)
    if (bucketHit(this.global, PAIR_GLOBAL_MAX, now)) this.onGlobalLock()
  }

  /**
   * The operator asked for a new code at the computer: everything starts
   * clean, the global count too. It used to stay, so after a guesser tripped
   * the global lock the one person at the computer could not let a phone in
   * for ten minutes. The code changes in the same move, and only someone at
   * the machine can ask for it.
   */
  forgive(): void {
    this.byAddr.clear()
    this.shared = emptyBucket()
    this.global = emptyBucket()
  }
}

export const MAX_SESSIONS = 4

// Two seconds of 16x16 black H.264, muted. A playing video keeps the phone's
// screen on; the Wake Lock API would be the clean way but needs HTTPS, and the
// remote is plain HTTP on the venue LAN. ponytail: NoSleep trick, drop it for
// navigator.wakeLock the day the remote is served over HTTPS.
const NOSLEEP_MP4 = Buffer.from('AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAMrbW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAB9AAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAlV0cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAB9AAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAABAAAAAQAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAAfQAAAAAAABAAAAAAHNbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAABAAAAAgABVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAABeG1pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAThzdGJsAAAAuHN0c2QAAAAAAAAAAQAAAKhhdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAABAAEABIAAAASAAAAAAAAAABFUxhdmM2Mi4yOC4xMDEgbGlieDI2NAAAAAAAAAAAAAAAGP//AAAALmF2Y0MBQsAK/+EAFmdCwArZHsBEAAADAAQAAAMACDxImSABAAVoy4PLIAAAABBwYXNwAAAAAQAAAAEAAAAUYnRydAAAAAAAAApAAAAAAAAAABhzdHRzAAAAAAAAAAEAAAACAABAAAAAABRzdHNzAAAAAAAAAAEAAAABAAAAHHN0c2MAAAAAAAAAAQAAAAEAAAACAAAAAQAAABxzdHN6AAAAAAAAAAAAAAACAAAChgAAAAoAAAAUc3RjbwAAAAAAAAABAAADWwAAAGJ1ZHRhAAAAWm1ldGEAAAAAAAAAIWhkbHIAAAAAAAAAAG1kaXJhcHBsAAAAAAAAAAAAAAAALWlsc3QAAAAlqXRvbwAAAB1kYXRhAAAAAQAAAABMYXZmNjIuMTIuMTAxAAAACGZyZWUAAAKYbWRhdAAAAnAGBf//bNxF6b3m2Ui3lizYINkj7u94MjY0IC0gY29yZSAxNjUgcjMyMjIgYjM1NjA1YSAtIEguMjY0L01QRUctNCBBVkMgY29kZWMgLSBDb3B5bGVmdCAyMDAzLTIwMjUgLSBodHRwOi8vd3d3LnZpZGVvbGFuLm9yZy94MjY0Lmh0bWwgLSBvcHRpb25zOiBjYWJhYz0wIHJlZj0zIGRlYmxvY2s9MTowOjAgYW5hbHlzZT0weDE6MHgxMTEgbWU9aGV4IHN1Ym1lPTcgcHN5PTEgcHN5X3JkPTEuMDA6MC4wMCBtaXhlZF9yZWY9MSBtZV9yYW5nZT0xNiBjaHJvbWFfbWU9MSB0cmVsbGlzPTEgOHg4ZGN0PTAgY3FtPTAgZGVhZHpvbmU9MjEsMTEgZmFzdF9wc2tpcD0xIGNocm9tYV9xcF9vZmZzZXQ9LTIgdGhyZWFkcz0xIGxvb2thaGVhZF90aHJlYWRzPTEgc2xpY2VkX3RocmVhZHM9MCBucj0wIGRlY2ltYXRlPTEgaW50ZXJsYWNlZD0wIGJsdXJheV9jb21wYXQ9MCBjb25zdHJhaW5lZF9pbnRyYT0wIGJmcmFtZXM9MCB3ZWlnaHRwPTAga2V5aW50PTI1MCBrZXlpbnRfbWluPTEgc2NlbmVjdXQ9NDAgaW50cmFfcmVmcmVzaD0wIHJjX2xvb2thaGVhZD00MCByYz1jcmYgbWJ0cmVlPTEgY3JmPTIzLjAgcWNvbXA9MC42MCBxcG1pbj0wIHFwbWF4PTY5IHFwc3RlcD00IGlwX3JhdGlvPTEuNDAgYXE9MToxLjAwAIAAAAAOZYiEBb///w9FAAFPf4AAAAAGQZo4CvqA', 'base64')

/**
 * Paired phones. A token is worth something only from the address that paired
 * it: it travels in clear over HTTP on the venue wifi, and a sniffed one used
 * to drive the wall from any other host. (A phone whose DHCP lease changes
 * pairs again.) Only a hash of each token is kept, so the list can sit on
 * disk and survive a restart (a crash mid-set used to send every phone back
 * to the code screen) without the file being a key. Pure: check-pairing.mjs.
 */
export type SavedSession = { hash: string; ip: string }
const tokenHash = (t: string) => createHash('sha256').update(t).digest('hex')
const HASH_RE = /^[0-9a-f]{64}$/

export class Sessions {
  private list: (SavedSession & { sid: string })[] = []
  private seq = 0
  // Why a token stopped working, so the phone can say it instead of dropping
  // to the code screen in silence mid-set. Bounded: a few pairings a night.
  private gone = new Map<string, 'replaced' | 'reset'>()

  /**
   * @param onPair the code that let this phone in is spent: the owner changes it
   * @param onChange the list changed: the owner saves `saved()`
   */
  constructor(private onPair: () => void = () => {}, private onChange: () => void = () => {}) {}

  /** A new token for `ip`; past MAX_SESSIONS the oldest phone is dropped */
  add(ip: string): string {
    const token = randomBytes(24).toString('hex')
    this.list.push({ hash: tokenHash(token), ip, sid: 's' + ++this.seq })
    if (this.list.length > MAX_SESSIONS) this.forget(this.list.shift()!.hash, 'replaced')
    this.onPair()
    this.onChange()
    return token
  }

  has(token: string, ip: string): boolean { return this.sid(token, ip) !== '' }

  /**
   * Short id of the phone holding `token` from `ip`, '' if none. App keys the
   * phone's momentary holds on it: two phones holding the same look were one key.
   */
  sid(token: string, ip: string): string {
    if (token === '') return ''
    const h = tokenHash(token)
    // ponytail: linear scan is fine at 4 tokens; each compare stays timing-safe
    let sid = ''
    for (const s of this.list) if (safeEqual(h, s.hash) && s.ip === ip) sid = s.sid
    return sid
  }

  /** Why `token` is no longer valid, if it once was */
  why(token: string): 'replaced' | 'reset' | undefined {
    const h = tokenHash(token)
    for (const [t, r] of this.gone) if (safeEqual(h, t)) return r
    return undefined
  }

  get count(): number { return this.list.length }

  clear(): void { for (const s of this.list) this.forget(s.hash, 'reset'); this.list = []; this.onChange() }

  /** What goes on disk: hashes and addresses, never a token */
  saved(): SavedSession[] { return this.list.map(s => ({ hash: s.hash, ip: s.ip })) }

  /** Back from disk; anything malformed is dropped, the newest MAX_SESSIONS kept */
  restore(raw: unknown): void {
    if (!Array.isArray(raw)) return
    this.list = raw
      .filter((s): s is SavedSession => !!s && typeof s.hash === 'string' && HASH_RE.test(s.hash) && typeof s.ip === 'string' && s.ip.length > 0 && s.ip.length < 64)
      .slice(-MAX_SESSIONS)
      .map(s => ({ hash: s.hash, ip: s.ip, sid: 's' + ++this.seq }))
  }

  private forget(hash: string, why: 'replaced' | 'reset'): void {
    this.gone.set(hash, why)
    if (this.gone.size > 32) this.gone.delete(this.gone.keys().next().value!)
  }
}

let pairingCode = ''
const newPairingCode = () => String(randomInt(0, 1000000)).padStart(6, '0')
// One code, one phone: whoever read the code off the screen (or over a
// shoulder) could pair again and again, each time pushing the oldest phone
// out. The Remote window re-reads the code while open.
// On disk under userData, so the phones stay paired across a restart; set in
// setupRemoteServer (app paths are not ready at import).
let sessionsFile = ''
const sessions = new Sessions(() => { pairingCode = newPairingCode() }, () => {
  if (!sessionsFile) return
  try { writeFileSync(sessionsFile, JSON.stringify(sessions.saved()), { mode: 0o600 }) }
  catch (e) { console.warn('[Remote] sessioni non salvate:', (e as Error).message) }
})
// The code changes at every global lock: a guesser never gets to cross codes
// off a list. The Remote window re-reads it while open.
const pairGuard = new PairGuard(() => {
  pairingCode = newPairingCode()
  console.warn('[Remote] too many wrong pairing codes: pairing paused, code changed')
})
let port = BASE_PORT
/**
 * The last engine snapshot as it arrived (30Hz while anything moves) and
 * the copy the phone gets, made on demand. Every paired phone polls /state
 * every 1.5s; the ISF image inputs (base64) and the keystone are the heaviest
 * part of the snapshot and the phone renders neither, so they never leave
 * this process — but stripping them on every update cost a full copy of the
 * snapshot at 30Hz even with no phone paired.
 */
let rawEngineState: unknown = null
let strippedEngineState: unknown = null
/**
 * What of the snapshot a paired phone may read. Besides the heavy parts, no
 * path of this computer leaves it: the page shows clip names and whether a
 * custom shader is on, nothing else of these fields. Pure: check-phone.mjs.
 */
export function phoneState(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return raw
  const { customImages, customImageInputs, customImagePaths, keystone, meshModel, imgbeatImages, ...rest } = raw as Record<string, unknown>
  void customImages; void customImageInputs; void customImagePaths; void keystone; void meshModel; void imgbeatImages
  if ('customShader' in rest) rest.customShader = !!rest.customShader
  // The page reads the params of the effect on the wall only. The engine keeps
  // a bucket for every effect touched, and after a night of Auto VJ that was
  // ~20 kB of a ~24 kB /state, every 1.5 s, to every phone. (No ETag: beat and
  // energy change the body at every poll anyway.)
  const ep = rest.effectParams as Record<string, unknown> | null | undefined
  if (ep && typeof ep === 'object') {
    const keep: Record<string, unknown> = {}
    for (const k of [rest.activeEffect, '__custom__']) if (typeof k === 'string' && Object.prototype.hasOwnProperty.call(ep, k)) keep[k] = ep[k]
    rest.effectParams = keep
  }
  const deck = rest.videoDeck as { clips?: unknown } | null | undefined
  if (deck && typeof deck === 'object') {
    rest.videoDeck = {
      ...deck,
      clips: Array.isArray(deck.clips) ? deck.clips.map(c => ({ name: String((c as { name?: unknown } | null)?.name ?? '') })) : [],
    }
  }
  return rest
}
function engineState(): unknown {
  if (strippedEngineState === null) strippedEngineState = phoneState(rawEngineState)
  return strippedEngineState
}
let lastAudio: { bpm: number; energy: number; beatPulse: number } | null = null
let lastVj: { enabled: boolean; genre: string } | null = null
let lastSeq: unknown = null
let lastExt: unknown = null
let remoteDefs: Record<string, unknown> | null = null
// Bumped on every catalog push (user palettes, plugins): the phone rebuilds its grids
let defsRev = 0
let remoteLooks: unknown[] = []
// Bumped on every looks push; the page re-fetches thumbs only when it changes
let looksRev = 0
// Effect thumbnails (id -> jpeg dataURL) for the phone's effect grid, same rev rule
let remoteThumbs: Record<string, string> = {}
let thumbsRev = 0
const THUMB_RE = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/

// osc-server reads the same caches — one source of truth for catalogs/state
export const getRemoteDefs = () => remoteDefs
export const getLastEngineState = () => engineState()

// ---- OBS / browser output (I2) ----
// `GET /output?token=…` serves the very same output.html the projector window
// runs, and `GET /events` streams it the same IPC messages over SSE. Open it as
// a Browser Source in OBS, or in a browser on another computer on the LAN.
// Honest limit: it is a second render — the GPU of whoever opens the page pays
// for it. For capturing on this machine, OBS window-capture stays free.
let outputToken = randomBytes(24).toString('hex')
/** Per client: bytes handed to it so far, and its last sign of reading (see feedStalled) */
const feedClients = new Map<ServerResponse, { queued: number; mark: FeedMark }>()
// Audio and state are "latest wins": a client this far behind gets the next
// frame instead of a backlog of stale ones it would then show late
const FEED_LAG_SKIP = 64 * 1024

/**
 * The one way a frame reaches a feed client — replay at connect, live frames
 * and heartbeat alike, so all of them count against the same limits.
 * False when the client was dropped instead.
 */
function feedWrite(res: ServerResponse, frame: string, droppable = false): boolean {
  const c = feedClients.get(res)
  if (!c) return false
  const backlog = res.writableLength
  if (feedStalled(c.mark, c.queued - backlog, backlog, Date.now())) {
    console.warn(`[Remote] feed OBS: client fermo con ${backlog >> 10} kB in coda, chiuso`)
    feedClients.delete(res)
    res.destroy()
    return false
  }
  if (droppable && backlog > FEED_LAG_SKIP) return true
  c.queued += Buffer.byteLength(frame)
  res.write(frame)   // overlays, slice, resolution: never skipped
  return true
}

/** Same signature as `broadcastOutputs` in index.ts: the browsers are outputs too. */
export function publishOutput(channel: string, ...args: unknown[]) {
  if (feedClients.size === 0) return
  const frame = encodeEvent(channel, args)
  // A state carrying the ISF images is never skipped: App sends them only when
  // they change, so the next frame would not bring them back
  const st = args[0] as Record<string, unknown> | null | undefined
  const droppable = channel === 'audio:data' ||
    (channel === 'engine:state-update' && !(st && typeof st === 'object' && 'customImages' in st))
  for (const res of feedClients.keys()) feedWrite(res, frame, droppable)
}

// ---- phone live state (T6) ----
// `GET /live?token=…` streams the phone what /state answers, as SSE, when it
// changes. EventSource cannot send an Authorization header, so the token rides
// the query string. No weaker than the header: both cross the same plain-HTTP
// wifi, and the token is worth something only from the address that paired it
// (Sessions.has, re-checked on every frame: a frame leaves at least every
// second, so a replaced or reset phone is cut off within one). A cookie set at
// /pair would ride every request, /cmd included, from any page the phone
// opens: CSRF for free.
const liveClients = new Map<ServerResponse, { token: string; ip: string }>()
const LIVE_MAX = MAX_SESSIONS * 2
// "Latest wins" like the OBS feed: a phone this far behind is cut, and falls back to polling
const LIVE_LAG_MAX = 64 * 1024
// ponytail: one 100 ms tick is the throttle (<= 10 frames/s per kind)
const LIVE_TICK_MS = 100
// The audio frame doubles as keepalive: the phone calls the stream dead after 3 s of silence
const LIVE_AUDIO_IDLE_MS = 1000
let liveDirty = true
let audioDirty = false
let audioSentAt = 0
// Beats counted at the source: a 10 Hz sample of the decaying beatPulse misses short ones
let beats = 0

function stateBody() {
  return { engine: engineState(), looksRev, thumbsRev, defsRev, audio: lastAudio, vj: lastVj, seq: lastSeq, ext: lastExt }
}
const audioFrame = () => `event: audio\ndata: ${JSON.stringify({ ...(lastAudio ?? { bpm: 0, energy: 0, beatPulse: 0 }), beats })}\n\n`

/** The one way a frame reaches a phone stream; false when the phone was cut instead */
function liveWrite(res: ServerResponse, frame: string): boolean {
  const c = liveClients.get(res)
  if (!c) return false
  if (!sessions.has(c.token, c.ip) || res.writableLength > LIVE_LAG_MAX) {
    liveClients.delete(res)
    res.destroy()
    return false
  }
  res.write(frame)
  return true
}

function liveTick(now: number) {
  if (liveClients.size === 0) return
  let frame = ''
  if (liveDirty) { liveDirty = false; frame += `event: state\ndata: ${JSON.stringify(stateBody())}\n\n` }
  if (audioDirty || now - audioSentAt >= LIVE_AUDIO_IDLE_MS) { audioDirty = false; audioSentAt = now; frame += audioFrame() }
  if (frame) for (const res of [...liveClients.keys()]) liveWrite(res, frame)
}

/** Renderer bundle served to OBS: hashed names, read once, then immutable */
const assetCache = new Map<string, Buffer>()

function outputAuthorized(req: IncomingMessage): boolean {
  const t = tokenFromRequest(req.url || '', req.headers.cookie)
  return t !== '' && safeEqual(t, outputToken)
}

const ASSET_TYPES: Record<string, string> = {
  '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html; charset=utf-8',
  '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml',
}

function lanIp(): string {
  // 169.254.x is the link-local of a Mac wired to the CDJs (Pro DJ Link): the
  // phone is not there. Only when nothing else is up.
  let linkLocal = ''
  for (const addrs of Object.values(networkInterfaces())) {
    for (const a of addrs ?? []) {
      if (a.family !== 'IPv4' || a.internal) continue
      if (a.address.startsWith('169.254.')) { linkLocal ||= a.address; continue }
      return a.address
    }
  }
  return linkLocal || '127.0.0.1'
}

/**
 * A browser POSTing /pair from another site (a page the DJ opened on the
 * laptop, or on a phone on the same wifi) carries its own Origin: only this
 * page may pair. No Origin at all (curl, an old WebView) passes, as before.
 * Pure: check-pairing.mjs.
 */
export function pairOriginOk(origin: string | undefined, host: string | undefined): boolean {
  if (!origin) return true
  try { return !!host && new URL(origin).host === host } catch { return false }
}

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a)
  const bb = Buffer.from(b)
  return ba.length === bb.length && timingSafeEqual(ba, bb)
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = ''
    req.on('data', c => {
      data += c
      if (data.length > 4096) { req.destroy(); reject(new Error('too large')) }
    })
    req.on('end', () => resolve(data))
    req.on('error', reject)
  })
}

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify(body))
}

function bearer(req: IncomingMessage): string {
  const header = req.headers.authorization || ''
  return header.startsWith('Bearer ') ? header.slice(7) : ''
}

function authorized(req: IncomingMessage): boolean {
  return sessions.has(bearer(req), req.socket.remoteAddress ?? '')
}

/** 401 with the reason the phone shows on its code screen */
function deny(req: IncomingMessage, res: ServerResponse) {
  json(res, 401, { error: 'unauthorized', reason: sessions.why(bearer(req)) })
}

/**
 * @param replayOutput what a freshly opened output window gets on
 *   did-finish-load (slice, resolution, last state, overlays) — a browser that
 *   connects mid-set needs exactly that, from the same function.
 */
export function setupRemoteServer(
  controlWindow: BrowserWindow,
  replayOutput: (send: (channel: string, ...args: unknown[]) => void) => void = () => {},
) {
  pairingCode = newPairingCode()
  sessionsFile = join(app.getPath('userData'), 'remote-sessions.json')
  try { sessions.restore(JSON.parse(readFileSync(sessionsFile, 'utf8'))) } catch { /* first run or unreadable: no phones */ }

  // The handler is async: a throw in it was an unhandledRejection in main and
  // a client (OBS) left hanging. One catch here closes the request instead.
  const server = createServer((req, res) => {
    handle(req, res).catch(err => {
      console.error('[Remote] handler:', (err as Error)?.message)
      try { if (!res.headersSent) res.writeHead(500) } catch { /* socket gone */ }
      res.end()
    })
  })

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = req.url || '/'
    const path = url.split('?')[0]

    if (req.method === 'GET' && url === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(REMOTE_PAGE)
      return
    }

    // The output page itself. The token rides the URL (that is what OBS gets
    // pasted) and is echoed as a cookie so the page's module scripts under
    // /assets can be served without exposing the renderer bundle to the LAN.
    if (req.method === 'GET' && path === '/output') {
      if (!outputAuthorized(req)) { res.writeHead(401); res.end('token mancante o errato'); return }
      const dev = process.env.ELECTRON_RENDERER_URL
      if (dev) {
        // In dev the page lives on the vite server: send the browser there and
        // tell it where the feed is (another origin, hence `feed=` + CORS).
        const feed = `http://${lanIp()}:${port}`
        res.writeHead(302, { Location: `${dev}/output.html?feed=${encodeURIComponent(feed)}&token=${outputToken}` })
        res.end()
        return
      }
      let page: Buffer
      try { page = await readFile(join(__dirname, '../renderer/output.html')) }
      catch { res.writeHead(404); res.end(); return }
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Set-Cookie': `djg-out=${outputToken}; Path=/; HttpOnly; SameSite=Lax`,
      })
      res.end(page)
      return
    }

    if (req.method === 'GET' && path.startsWith('/assets/')) {
      if (!outputAuthorized(req)) { res.writeHead(401); res.end(); return }
      // basename: whatever the URL says, only a file directly in assets/
      const name = basename(path)
      const ext = name.slice(name.lastIndexOf('.'))
      try {
        let body = assetCache.get(name)
        if (!body) {
          body = await readFile(join(__dirname, '../renderer/assets', name))
          assetCache.set(name, body)
        }
        // vite hashes the names: a reload in OBS is served by its own cache
        res.writeHead(200, { 'Content-Type': ASSET_TYPES[ext] || 'application/octet-stream', 'Cache-Control': 'private, max-age=31536000, immutable' })
        res.end(body)
      } catch { res.writeHead(404); res.end() }
      return
    }

    // The feed: every IPC message the output windows get, as SSE
    if (req.method === 'GET' && path === '/events') {
      if (!outputAuthorized(req)) { res.writeHead(401); res.end(); return }
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-store',
        'Connection': 'keep-alive',
        'Access-Control-Allow-Origin': '*',
      })
      feedClients.set(res, { queued: 0, mark: { drained: 0, at: Date.now() } })
      feedWrite(res, ': djtographikz output feed\n\n')
      replayOutput((channel, ...args) => { feedWrite(res, encodeEvent(channel, args)) })
      res.on('close', () => feedClients.delete(res))
      res.on('error', () => feedClients.delete(res))
      return
    }

    // Add to Home Screen: full screen, no browser bar (iOS reads the meta tags)
    if (req.method === 'GET' && url === '/manifest.webmanifest') {
      res.writeHead(200, { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'max-age=86400' })
      res.end(REMOTE_MANIFEST)
      return
    }

    // Phone live state (see liveClients for why the token is in the query)
    if (req.method === 'GET' && path === '/live') {
      const token = tokenFromRequest(url)
      const ip = req.socket.remoteAddress ?? ''
      if (!sessions.has(token, ip)) { json(res, 401, { error: 'unauthorized', reason: sessions.why(token) }); return }
      // A phone reconnecting after a wifi drop may leave its old stream half-open: oldest out
      if (liveClients.size >= LIVE_MAX) { const old = liveClients.keys().next().value!; liveClients.delete(old); old.destroy() }
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'Connection': 'keep-alive' })
      liveClients.set(res, { token, ip })
      liveWrite(res, `event: state\ndata: ${JSON.stringify(stateBody())}\n\n` + audioFrame())
      res.on('close', () => liveClients.delete(res))
      res.on('error', () => liveClients.delete(res))
      return
    }

    if (req.method === 'GET' && url === '/nosleep.mp4') {
      res.writeHead(200, { 'Content-Type': 'video/mp4', 'Cache-Control': 'max-age=86400' })
      res.end(NOSLEEP_MP4)
      return
    }

    if (req.method === 'POST' && url === '/pair') {
      if (!pairOriginOk(req.headers.origin, req.headers.host)) { json(res, 403, { error: 'Origine non ammessa' }); return }
      const client = req.socket.remoteAddress ?? ''
      const refused = (): boolean => {
        const wait = pairGuard.blockedFor(client, Date.now())
        if (wait <= 0) return false
        const s = Math.ceil(wait / 1000)
        json(res, 429, { error: `Troppi tentativi. Riprova tra ${s > 90 ? `${Math.ceil(s / 60)} min` : `${s}s`}` })
        return true
      }
      if (refused()) return
      try {
        const { code } = JSON.parse(await readBody(req))
        // Again after the await: requests sent in parallel all passed the
        // check above before any of them was counted. From here to the
        // count nothing yields.
        if (refused()) return
        if (typeof code === 'string' && safeEqual(code, pairingCode)) {
          json(res, 200, { token: sessions.add(client) })
        } else {
          pairGuard.fail(client, Date.now())
          json(res, 401, { error: 'Codice errato' })
        }
      } catch {
        json(res, 400, { error: 'bad request' })
      }
      return
    }

    if (req.method === 'GET' && url === '/state') {
      if (!authorized(req)) { deny(req, res); return }
      res.setHeader('Cache-Control', 'no-store')
      json(res, 200, stateBody())
      return
    }

    // Catalogs + looks: fetched at boot, re-fetched only when defsRev bumps
    if (req.method === 'GET' && url === '/defs') {
      if (!authorized(req)) { deny(req, res); return }
      res.setHeader('Cache-Control', 'no-store')
      json(res, 200, {
        effects: [], posts: [], palettes: [], genres: [], blendModes: [], transitionTypes: [],
        ...(remoteDefs || {}),
        version: app.getVersion(),
        paramSources: AUDIO_SOURCES,
        looks: remoteLooks,
        looksRev,
        defsRev,
      })
      return
    }

    // The look bank alone: a Look Bank change must not re-send every catalog
    if (req.method === 'GET' && url === '/looks') {
      if (!authorized(req)) { deny(req, res); return }
      res.setHeader('Cache-Control', 'no-store')
      json(res, 200, { looks: remoteLooks, looksRev })
      return
    }

    // Effect thumbnails: re-fetched only when thumbsRev bumps
    if (req.method === 'GET' && url === '/thumbs') {
      if (!authorized(req)) { deny(req, res); return }
      res.setHeader('Cache-Control', 'no-store')
      json(res, 200, { thumbs: remoteThumbs, thumbsRev })
      return
    }

    if (req.method === 'POST' && url === '/cmd') {
      if (!authorized(req)) { deny(req, res); return }
      try {
        const cmd = JSON.parse(await readBody(req))
        if (typeof cmd?.type !== 'string') { json(res, 400, { error: 'bad cmd' }); return }
        // session after the spread: a phone cannot speak for another one's holds
        const session = sessions.sid(bearer(req), req.socket.remoteAddress ?? '')
        controlWindow.webContents.send('remote:cmd', { ...cmd, source: 'telefono', session })
        json(res, 200, { ok: true })
      } catch {
        json(res, 400, { error: 'bad request' })
      }
      return
    }

    res.writeHead(404)
    res.end()
  }

  // Port may be taken (second instance, other apps) — walk forward a few.
  // One permanent 'error' listener: a `once` per attempt was consumed by the
  // first EADDRINUSE, and any error after that (a socket dying mid-set) had no
  // listener left, which in Node is an uncaught exception.
  let tryPort = BASE_PORT
  server.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE' && !server.listening && tryPort < BASE_PORT + 10) server.listen(++tryPort, '0.0.0.0')
    else console.error('[Remote] server error:', err.message)
  })
  server.on('listening', () => {
    port = tryPort
    // The pairing code stays out of the log: session logs get sent around for
    // diagnosis. It is shown in the Remote window, which is where it is needed.
    console.log(`[Remote] listening on http://${lanIp()}:${port}`)
  })
  server.listen(tryPort, '0.0.0.0')

  // A peer gone without a FIN (wifi drop, OBS killed) is only found out by
  // writing to it: a comment line every 15 s, which EventSource ignores, and
  // the dead ones close instead of staying in the set for the whole night.
  const heartbeat = setInterval(() => { for (const res of feedClients.keys()) feedWrite(res, ': ping\n\n') }, 15_000)
  heartbeat.unref()
  setInterval(() => liveTick(Date.now()), LIVE_TICK_MS).unref()

  // Engine state already flows through the main process for the output
  // window — keep the latest snapshot; the phone's copy is made on demand
  ipcMain.on('engine:state-update', (_e, state) => {
    rawEngineState = state
    strippedEngineState = null
    liveDirty = true
  })

  // Audio flows ~30Hz through main for the output window — cache the live
  // bits so /state stays fresh even when the user isn't touching anything
  ipcMain.on('audio:data', (_e, d) => {
    if (d && typeof d === 'object') {
      lastAudio = { bpm: d.bpm ?? 0, energy: d.energy ?? 0, beatPulse: d.beatPulse ?? 0 }
      if (d.beatDetected) beats++
      audioDirty = true
    }
  })

  // AutoVJ status pushed by the renderer (button, hotkeys, auto-disable)
  ipcMain.on('remote:vj', (_e, vj) => {
    if (vj && typeof vj.enabled === 'boolean') {
      lastVj = { enabled: vj.enabled, genre: typeof vj.genre === 'string' ? vj.genre : '' }
      liveDirty = true
    }
  })

  // Sequence status pushed by PresetPanel on every change
  ipcMain.on('remote:seq', (_e, seq) => { lastSeq = seq && typeof seq === 'object' ? seq : null; liveDirty = true })

  // BPM mode, scenes, overlays: what the phone shows beyond the engine snapshot
  ipcMain.on('remote:ext', (_e, ext) => { lastExt = ext && typeof ext === 'object' ? ext : null; liveDirty = true })

  // Catalogs pushed by the renderer at engine init and whenever palettes/plugins change
  ipcMain.on('remote:defs', (_e, defs) => { remoteDefs = defs; defsRev++; liveDirty = true })

  // Look bank pushed by LookBank on mount and on every change
  ipcMain.on('remote:looks', (_e, looks) => {
    remoteLooks = Array.isArray(looks) ? looks : []
    looksRev++
    liveDirty = true
  })

  // Effect thumbnails pushed by App on boot and after each capture. Only jpeg
  // dataURLs pass: the page puts them in a CSS url("...")
  ipcMain.on('remote:thumbs', (_e, thumbs) => {
    const next: Record<string, string> = {}
    if (thumbs && typeof thumbs === 'object') {
      for (const [id, url] of Object.entries(thumbs)) {
        if (/^[\w-]{1,48}$/.test(id) && typeof url === 'string' && url.length < 64 * 1024 && THUMB_RE.test(url)) next[id] = url
      }
    }
    remoteThumbs = next
    thumbsRev++
    liveDirty = true
  })

  ipcMain.handle('remote:info', () => ({
    url: `http://${lanIp()}:${port}/`,
    code: pairingCode,
    obsUrl: `http://${lanIp()}:${port}/output?token=${outputToken}`,
    phones: sessions.count,
  }))

  // Invalidate all sessions and rotate the pairing code and the output token
  ipcMain.handle('remote:reset', () => {
    sessions.clear()
    pairingCode = newPairingCode()
    pairGuard.forgive()
    outputToken = randomBytes(24).toString('hex')
    for (const res of feedClients.keys()) res.destroy()
    feedClients.clear()
    return { code: pairingCode, obsUrl: `http://${lanIp()}:${port}/output?token=${outputToken}` }
  })
}

// ponytail: no icons, the home screen draws a letter tile; add a PNG the day it matters
const REMOTE_MANIFEST = JSON.stringify({
  name: 'DJtoGraphikz Remote', short_name: 'DJG Remote', start_url: '/', display: 'standalone',
  orientation: 'any', background_color: '#08080c', theme_color: '#08080c',
})

// ---- Mobile control page (vanilla, no build step) ----
// NOTE: this is a TS template literal — the page must not contain backticks,
// "${" or backslash escapes. All catalogs are built at runtime from /defs.

const REMOTE_PAGE = `<!DOCTYPE html>
<html lang="it">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover">
<title>DJtoGraphikz Remote</title>
<meta name="theme-color" content="#08080c">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="DJG Remote">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1024 1024'><defs><clipPath id='r'><rect width='1024' height='1024' rx='220'/></clipPath></defs><g clip-path='url(%23r)'><rect width='1024' height='1024' fill='%230A0A0A'/><clipPath id='mk'><path clip-rule='evenodd' d='M0,0H1024V1024H0Z M0,431 h1024 v34 h-1024Z'/></clipPath><g clip-path='url(%23mk)'><g transform='translate(152,252)' fill='%23FFE600' fill-rule='evenodd'><path d='M0,0 H100 A100,100 0 0 1 200,100 V420 A100,100 0 0 1 100,520 H0 Z M72,72 V448 H100 A28,28 0 0 0 128,420 V100 A28,28 0 0 0 100,72 Z'/><path transform='translate(230,0)' d='M128,0 H200 V420 A100,100 0 0 1 0,420 V350 H72 V420 A28,28 0 0 0 128,420 Z'/><path transform='translate(460,0)' d='M260,170 H188 V100 A28,28 0 0 0 160,72 H100 A28,28 0 0 0 72,100 V420 A28,28 0 0 0 100,448 H160 A28,28 0 0 0 188,420 V332 H164 V372 L92,296 L164,220 V260 H260 V420 A100,100 0 0 1 160,520 H100 A100,100 0 0 1 0,420 V100 A100,100 0 0 1 100,0 H160 A100,100 0 0 1 260,100 Z'/></g></g></g></svg>">
<style>
  :root {
    --bg:#08080c; --panel:#1b1b25; --panel2:#272733; --line:#2c2c3a;
    --ink:#ecedf4; --mute:#adadc4; --acc:#00ff88; --danger:#ff4d5e; --frozen:#5cd0ff; --armed:#ffaa00;
    --s1:4px; --s2:8px; --s3:12px; --s4:16px;
  }
  * { margin:0; padding:0; box-sizing:border-box; -webkit-tap-highlight-color:transparent; }
  /* a long press on a look opened the image menu / text selection and cut the hold short */
  .look, button { -webkit-touch-callout:none; -webkit-user-select:none; user-select:none; }
  .look img { pointer-events:none; }
  [hidden] { display:none !important; }
  html { height:100%; }
  body {
    background:var(--bg); color:var(--ink); min-height:100%;
    font-family:-apple-system,system-ui,sans-serif;
    touch-action:manipulation; overscroll-behavior-y:none;
  }
  .mono { font-family:ui-monospace,SFMono-Regular,Menlo,monospace; font-variant-numeric:tabular-nums; }
  .micro { font-size:11px; letter-spacing:1.2px; text-transform:uppercase;
    color:var(--mute); font-family:ui-monospace,monospace; }
  .sect { font-size:11px; letter-spacing:1.2px; color:var(--mute); text-transform:uppercase;
    margin:20px 0 10px; font-family:ui-monospace,monospace; }
  .sect:first-child { margin-top:4px; }
  .hint { color:var(--mute); font-size:12px; padding:10px 2px; }
  button {
    font:inherit; color:var(--ink); background:var(--panel);
    border:1px solid var(--line); border-radius:10px; min-height:48px;
    touch-action:manipulation; transition:transform .12s;
  }
  button:active { transform:scale(.97); }
  /* 150 ms on every tap: iOS ignores vibrate, so the finger gets its answer from the glass */
  button.hit { background:var(--ink) !important; color:#000 !important; border-color:var(--ink) !important; transition:none; }
  button.on { border-color:var(--acc); color:var(--acc);
    background:rgba(0,255,136,.08); box-shadow:0 0 12px rgba(0,255,136,.18); }
  button:disabled { opacity:.35; }
  select {
    width:100%; min-height:48px; background:var(--panel); color:var(--ink);
    border:1px solid var(--line); border-radius:10px; padding:10px 12px; font-size:14px;
  }
  input[type=range] {
    width:100%; height:44px; accent-color:var(--acc); background:transparent;
    /* pan-y: a swipe that starts on a slider still scrolls the page (MIX is all sliders) */
    touch-action:pan-y;
  }
  /* the two performance faders move by drag only (relFader): their row takes the finger, never the page */
  #xfade, #master { pointer-events:none; }
  .xrow, #wall .srow2 { touch-action:none; }
  .row { display:flex; gap:var(--s2); align-items:center; }
  .row > * { flex:1; }

  /* ---- pairing ---- */
  #pair { position:fixed; inset:0; background:var(--bg); z-index:50;
    display:flex; flex-direction:column; align-items:center; justify-content:center;
    gap:var(--s4); padding:24px; }
  #pair h1 { font-size:15px; letter-spacing:3px; color:var(--ink); font-family:ui-monospace,monospace; }
  #pair p { color:var(--mute); font-size:13px; text-align:center; }
  #code { background:var(--panel); border:1px solid var(--line); color:var(--ink);
    border-radius:10px; font-size:34px; text-align:center; letter-spacing:12px;
    width:260px; padding:14px 0 14px 12px; font-family:ui-monospace,monospace; }
  #code:focus { outline:none; border-color:var(--acc); }
  #err { color:var(--danger); font-size:13px; min-height:18px; }
  #pairbtn { width:260px; background:var(--acc); color:#000; font-weight:700;
    font-size:15px; letter-spacing:2px; border:0; }

  /* ---- top strip ---- */
  #strip { position:sticky; top:0; z-index:20; background:var(--bg);
    border-bottom:1px solid var(--line);
    padding:calc(8px + env(safe-area-inset-top)) var(--s3) var(--s2); }
  /* a command that did not get through: iOS ignores vibrate, so the strip says it */
  #strip.fail { border-bottom:2px solid var(--danger); background:rgba(255,68,85,.18); }
  .srow { display:flex; gap:var(--s2); align-items:stretch; }
  .srow button { flex:1; font-weight:700; font-size:12px; letter-spacing:1px; min-height:48px; }
  #panic { border-color:var(--danger); color:var(--danger); }
  #panic:active { background:rgba(255,68,85,.25); }
  .bigrow button { min-height:56px; font-size:15px; font-weight:700; }
  .gap { margin-top:var(--s2); }
  /* filled when on: an 8-14% tint on black was not readable, and these two stop the wall */
  #blackout.on { border-color:var(--danger); color:#000; background:var(--danger); box-shadow:0 0 12px rgba(255,68,85,.25); }
  #freeze.on { color:#000; background:var(--acc); }
  .bpmbox { width:64px; flex:none; display:flex; flex-direction:column; align-items:center;
    justify-content:center; background:var(--panel); border:1px solid var(--line);
    border-radius:10px; gap:1px; }
  #bpm { font-size:16px; font-weight:700; color:var(--ink); }
  .srow2 { display:flex; gap:var(--s2); align-items:center; margin-top:var(--s1); }
  .srow2 input { flex:1; height:36px; }
  #ver { flex:none; opacity:.7; color:var(--acc); }

  /* ---- layout ---- */
  main { padding:var(--s3) var(--s3) calc(84px + env(safe-area-inset-bottom)); }
  #tabs { position:fixed; bottom:0; left:0; right:0; z-index:20; display:flex; gap:var(--s1);
    background:rgba(10,10,14,.96); border-top:1px solid var(--line);
    padding:6px var(--s2) calc(6px + env(safe-area-inset-bottom)); }
  #tabs button { flex:1; border:0; background:none; border-radius:10px; min-height:52px;
    display:flex; flex-direction:column; align-items:center; justify-content:center; gap:2px;
    color:var(--mute); font-size:11px; letter-spacing:1.2px; font-family:ui-monospace,monospace; }
  #tabs button .ti { font-size:17px; line-height:1; }
  #tabs button.on { color:var(--acc); background:rgba(0,255,136,.08); box-shadow:none; border:0; }

  /* ---- LIVE ---- */
  .seqstep { font-size:20px; font-weight:700; line-height:1.25; margin:4px 0 12px; word-break:break-word; }
  .seqnav { display:flex; gap:var(--s2); margin-bottom:var(--s2); }
  .seqnav button { flex:1; min-height:76px; font-size:17px; font-weight:700; letter-spacing:1px; }
  #seqnext { border-color:var(--acc); color:var(--acc); }
  #seqstop { width:100%; min-height:56px; font-weight:700; letter-spacing:1px; }
  button.armed { border:1px dashed var(--armed); color:var(--armed); background:rgba(255,170,0,.12); }
  #seqlist button { display:flex; width:100%; min-height:60px; align-items:center; justify-content:space-between;
    gap:var(--s3); padding:0 var(--s4); margin-bottom:var(--s2); font-size:15px; text-align:left; }
  .lookgrid { display:grid; grid-template-columns:repeat(4,1fr); gap:var(--s2); }
  .look { position:relative; aspect-ratio:16/11; border:1px solid var(--line);
    border-radius:10px; overflow:hidden; background:var(--panel);
    transition:transform .12s; }
  .look:active { transform:scale(.95); }
  .look img { width:100%; height:100%; object-fit:cover; display:block; }
  .look .n { position:absolute; top:3px; left:5px; font-size:11px; color:var(--ink);
    font-family:ui-monospace,monospace; font-variant-numeric:tabular-nums; text-shadow:0 0 4px #000; }
  .look .nm { position:absolute; bottom:0; left:0; right:0; font-size:11px; padding:2px 4px;
    background:rgba(0,0,0,.6); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  /* empty pads take a long press (save the wall there), so they keep the pointer */
  .look.empty { opacity:.4; border-style:dashed; display:flex; align-items:center;
    justify-content:center; color:var(--mute); font-size:12px; font-family:ui-monospace,monospace; }
  .look.empty.saving { opacity:1; border-color:var(--acc); color:var(--acc); }
  .look.flash { border-color:var(--acc); box-shadow:0 0 14px rgba(0,255,136,.45); }

  /* ---- FX ---- */
  .grid3 { display:grid; grid-template-columns:repeat(3,1fr); gap:var(--s2); }
  .grid3 button { padding:12px 4px; font-size:12px; }
  .grid3 button.thumb { min-height:56px; color:#fff; text-shadow:0 1px 3px #000; }
  #shaders button { overflow-wrap:anywhere; }
  .grid3 button.thumb.on { color:var(--acc); }
  .prow { display:flex; align-items:center; gap:var(--s3); }
  .plbl { width:78px; flex:none; font-size:11px; letter-spacing:1.2px; text-transform:uppercase;
    color:var(--mute); font-family:ui-monospace,monospace; }
  .prow input { flex:1; }
  .pval { width:48px; flex:none; text-align:right; font-size:12px;
    font-family:ui-monospace,monospace; font-variant-numeric:tabular-nums; }
  .maprow { display:flex; align-items:center; gap:var(--s3); margin:-6px 0 var(--s2) 0;
    padding-left:90px; }
  .maprow select { flex:none; width:96px; min-height:44px; padding:6px 8px; font-size:12px;
    border-radius:8px; }
  .maprow input { flex:1; height:44px; accent-color:var(--mute); }
  .maprow select.lforate { width:64px; }

  /* ---- MIX ---- */
  .xrow { display:flex; align-items:center; gap:var(--s3); }
  .xrow .xl { flex:none; width:20px; text-align:center; font-weight:800; font-size:15px;
    color:var(--mute); font-family:ui-monospace,monospace; }
  .xrow input { flex:1; height:56px; }
  .seg { display:flex; border:1px solid var(--line); border-radius:10px; overflow:hidden; }
  .seg button { flex:1; border:0; border-radius:0; min-height:46px; font-size:12px;
    font-family:ui-monospace,monospace; box-shadow:none; }
  .seg button.on { background:rgba(0,255,136,.14); box-shadow:none; }
  .seg button + button { border-left:1px solid var(--line); }
  /* 10 modes on one row overflowed a hidden box: luma and audio were unreachable in portrait */
  #blend { display:grid; grid-template-columns:repeat(5,minmax(0,1fr)); }
  #blend button { font-size:11px; }
  /* name and buttons on one line, the wet slider full width under them: it had ~56-110px */
  .chainrow { display:flex; flex-wrap:wrap; align-items:center; gap:var(--s2); background:var(--panel);
    border:1px solid var(--line); border-radius:10px; padding:4px var(--s2);
    margin-bottom:var(--s2); }
  .chainrow .nm { flex:1; min-width:0; font-size:12px; font-family:ui-monospace,monospace;
    overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .chainrow input { order:3; flex:1 0 100%; height:40px; }
  .chainrow button { flex:none; min-height:46px; min-width:46px; padding:0;
    background:var(--panel2); font-size:14px; border-radius:8px; }
  /* remove: a gap from the arrows, and two taps (arm) — next to a reorder it took a post off mid-set */
  .chainrow button.rm { margin-left:var(--s3); color:var(--danger); padding:0 8px; }
  .addgrid { display:grid; grid-template-columns:repeat(3,1fr); gap:var(--s2);
    margin-top:var(--s2); }
  .addgrid button { min-height:44px; font-size:12px; color:var(--mute); border-radius:8px; }

  /* ---- COLORI ---- */
  .palgrid { display:grid; grid-template-columns:repeat(2,1fr); gap:var(--s2); }
  .palbtn { display:flex; align-items:center; gap:var(--s2); padding:8px 10px; min-height:52px; }
  .palbtn .sw { display:flex; gap:3px; flex:none; }
  .palbtn .sw span { width:18px; height:18px; border-radius:4px; display:block; }
  .palbtn .plabel { font-size:12px; font-family:ui-monospace,monospace; color:var(--mute); }
  .palbtn.on .plabel { color:var(--acc); }

  /* ---- SETUP ---- */
  .setuprow { display:flex; justify-content:space-between; align-items:center;
    background:var(--panel); border:1px solid var(--line); border-radius:10px;
    padding:14px; margin-bottom:var(--s2); font-size:13px; }
  .dot { display:inline-block; width:9px; height:9px; border-radius:50%;
    background:var(--danger); margin-right:6px; }
  .dot.ok { background:var(--acc); }
  /* banner when the app stops answering (2+ failed polls): never over the
     buttons — /state can time out while /cmd still lands, and BLACK must stay reachable */
  #lost { position:fixed; inset:auto 0 calc(72px + env(safe-area-inset-bottom)) 0; z-index:99;
    pointer-events:none; display:flex; flex-direction:column;
    align-items:center; justify-content:center; gap:6px; text-align:center;
    background:#2a0a10; border-top:1px solid var(--danger); border-bottom:1px solid var(--danger); padding:12px; }
  #lost .big { font-size:20px; font-weight:800; color:var(--danger); letter-spacing:1px; }
  #lost .sub { font-size:13px; color:var(--mute); max-width:280px; line-height:1.5; }
  #lost .dot { animation: lostpulse 1.2s infinite; }
  @keyframes lostpulse { 50% { opacity:.2 } }
  #unpair { width:100%; margin-top:var(--s3); color:var(--danger);
    border-color:rgba(255,68,85,.4); font-weight:700; letter-spacing:1px; }

  /* ---- landscape phone: bottom tabs become a left rail ---- */
  @media (orientation: landscape) and (max-height: 500px) {
    #tabs { top:0; bottom:0; right:auto; left:0; width:auto; z-index:21;
      flex-direction:column; justify-content:center; border-top:0;
      border-right:1px solid var(--line);
      padding:6px 6px 6px calc(6px + env(safe-area-inset-left)); }
    #tabs button { flex:none; min-width:58px; }
    #strip { padding-left:calc(78px + env(safe-area-inset-left)); padding-right:calc(var(--s3) + env(safe-area-inset-right)); }
    #lost { left:78px; bottom:0; }
    main { padding:var(--s3) calc(var(--s3) + env(safe-area-inset-right)) var(--s4)
      calc(78px + env(safe-area-inset-left)); }
    .lookgrid { grid-template-columns:repeat(8,1fr); }
  }

  /* ==== REDESIGN "Banco del pollice" ==== */
  :root {
    --panel3:#272733; --r:8px;
    --dock:139px;                     /* #strip 64 + #tabs 48 + padding: pins sit on it */
    --docksafe:calc(var(--dock) + env(safe-area-inset-bottom));
  }
  button, select, .look, .seg, .setuprow, .chainrow { border-radius:var(--r); }
  button { font-weight:600; }
  /* on = outline and tint; a full green is only for what is on the wall */
  button.on { background:rgba(0,255,136,.10); border-color:var(--acc); color:var(--acc); box-shadow:none; }
  .sect { text-transform:none; letter-spacing:0; font-size:13px; font-weight:600; font-family:inherit; }
  .sect { color:var(--mute); margin:24px 0 10px; }
  .sect:first-child { margin-top:8px; }

  /* faders: a hardware cap, not a browser slider. --v is written by fill() */
  input[type=range] { -webkit-appearance:none; appearance:none; height:44px; border-radius:6px;
    background:linear-gradient(var(--mute),var(--mute)) 0 50% / var(--v,0%) 8px no-repeat,
               linear-gradient(var(--panel3),var(--panel3)) 0 50% / 100% 8px no-repeat; }
  input[type=range]::-webkit-slider-thumb { -webkit-appearance:none; width:20px; height:36px;
    border-radius:5px; background:var(--ink); border:0; box-shadow:0 0 0 2px var(--bg); }
  input[type=range]::-moz-range-thumb { width:20px; height:36px; border-radius:5px; background:var(--ink); border:0; }

  /* ---- #wall: what is on the projector right now, read-only, at a glance ---- */
  #wall { position:sticky; top:0; z-index:20; background:var(--panel);
    padding:calc(8px + env(safe-area-inset-top)) var(--s3) 2px; }
  /* the line under the header is the live palette */
  #wall::after { content:''; position:absolute; left:0; right:0; bottom:-3px; height:3px;
    background:var(--pal, var(--line)); }
  .wrow { display:flex; align-items:center; gap:var(--s2); min-height:44px; }
  #wtitle { flex:1; min-width:0; display:flex; flex-direction:column; gap:1px; }
  #wkick { color:var(--mute); }
  #wkick:empty { display:none; }
  #wname { font-size:20px; font-weight:700; line-height:1.15; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  #tb_setup { flex:none; min-height:44px; min-width:64px; font-size:11px; letter-spacing:1.2px;
    background:none; font-family:ui-monospace,monospace; color:var(--mute); display:flex; align-items:center; justify-content:center; gap:6px; }
  #tb_setup .dot { margin:0; }
  #tb_setup.on { background:var(--panel3); border-color:var(--line); color:var(--ink); }
  #wall .srow2 { margin:0; gap:var(--s3); }
  #wall .srow2 input { height:40px; }
  #wall .pval { width:40px; }
  /* the room's pulse, from the app's own beat detector and energy (live stream only) */
  #beat { flex:none; width:12px; height:12px; border-radius:50%; background:var(--line); transition:background .3s, transform .3s; }
  #beat.hit { background:var(--acc); transform:scale(1.4); transition:none; }
  #nrg { height:3px; margin:4px 0 2px; background:var(--line); border-radius:2px; overflow:hidden; }
  #nrg i { display:block; height:100%; background:var(--acc); transform-origin:left; transform:scaleX(0); transition:transform .1s linear; }
  #wall[data-s] #nrg i, #wall.lost #nrg i, #wall[data-s] #beat.hit, #wall.lost #beat.hit { background:#000; }
  /* the only full-surface colours on the page: nobody misses them with the phone at hip height */
  #wall[data-s=black] { background:var(--danger); color:#000; }
  #wall[data-s=freeze] { background:var(--frozen); color:#000; }
  #wall.lost { background:var(--danger); color:#000; }
  #wall.lost #wkick, #wall.lost .micro, #wall.lost #tb_setup { color:#000; }
  #wall[data-s] #wkick, #wall[data-s] .micro, #wall[data-s] .pval, #wall[data-s] #tb_setup { color:#000; }
  #wall[data-s] #tb_setup { border-color:rgba(0,0,0,.45); }
  #wall[data-s] input[type=range] { background:linear-gradient(#000,#000) 0 50% / var(--v,0%) 8px no-repeat,
    linear-gradient(rgba(0,0,0,.25),rgba(0,0,0,.25)) 0 50% / 100% 8px no-repeat; }
  #wall[data-s] input[type=range]::-webkit-slider-thumb { background:#000; box-shadow:none; }
  #lost { position:static; inset:auto; margin:6px calc(-1 * var(--s3)) 0; flex-direction:row; gap:8px; padding:8px var(--s3);
    border-bottom:0; }
  #lost .big { font-size:13px; }
  #lost .sub { display:none; }

  /* ---- #dock: safety row + tabs, in the thumb arc ---- */
  #dock { position:fixed; left:0; right:0; bottom:0; z-index:30; background:var(--panel);
    border-top:1px solid var(--line); padding:8px var(--s3) env(safe-area-inset-bottom); }
  #strip { position:static; background:none; border:0; padding:0; display:grid;
    grid-template-columns:1.5fr 1fr 1fr; gap:var(--s2); }
  #panic { margin-left:10px; }
  #panic.armed { font-size:11px; }
  #panic.undo { color:var(--acc); border-color:var(--acc); }
  #strip.fail { border:0; outline:2px solid var(--danger); outline-offset:3px; background:none; border-radius:var(--r); }
  #strip button { min-height:64px; padding:0 2px; font-family:ui-monospace,monospace; font-size:14px; font-weight:800;
    letter-spacing:.5px; background:var(--panel2); }
  #blackout { font-size:18px !important; background:#000; border-color:var(--mute); }
  #blackout.on { background:var(--danger); border-color:var(--danger); color:#000; }
  #freeze { color:var(--frozen); border-color:var(--frozen); background:rgba(92,208,255,.12); }
  #freeze.on { background:var(--frozen); border-color:var(--frozen); color:#000; }
  #panic { color:var(--danger); border:2px solid var(--danger); background:rgba(255,77,94,.10); }
  #panic.armed { border:1px dashed var(--armed); color:var(--armed); background:rgba(255,170,0,.12); }
  #tap { display:flex; flex-direction:column; align-items:center; justify-content:center; gap:0; }
  #tap .micro { font-size:12px; }
  #bpm { font-size:22px; line-height:1.1; }
  #tabs { position:static; background:none; border:0; padding:14px 0 4px; gap:0; }
  #tabs button { min-height:48px; flex-direction:row; font-size:12px; font-weight:700; border-radius:0; color:var(--mute); }
  #tabs button.on { background:none; color:var(--ink); box-shadow:inset 0 3px 0 var(--ink); }
  #tabs #tap { flex-direction:column; gap:0; color:var(--ink); border-left:1px solid var(--line); }

  main { padding:calc(var(--s3) + 3px) var(--s3) var(--docksafe); }

  /* ---- .pin: each tab's main gesture rests on the dock ---- */
  /* min-height + margin-top:auto: a filtered category must not lift the chips from under the thumb */
  main > section { display:flex; flex-direction:column; min-height:calc(100vh - var(--docksafe) - 109px); }
  main > section > .pin { margin-top:auto; }
  main > section > :nth-last-child(2) { margin-bottom:var(--s4); }
  .pin { position:sticky; bottom:var(--docksafe); z-index:10; margin-top:var(--s4);
    background:var(--panel2); border:1px solid var(--line); border-bottom:0; border-radius:12px 12px 0 0;
    padding:var(--s2); margin-left:calc(-1 * var(--s3)); margin-right:calc(-1 * var(--s3)); }

  /* LIVE */
  .lookgrid[data-d="2"] { grid-template-columns:repeat(2,1fr); }
  .lookgrid[data-d="3"] { grid-template-columns:repeat(3,1fr); }
  .lookgrid[data-d="4"] { grid-template-columns:repeat(4,1fr); }
  .look { aspect-ratio:16/10; border-radius:var(--r); }
  .lookgrid[data-d="2"] .look { aspect-ratio:16/9; }
  .look .n { top:5px; left:5px; padding:1px 6px; border-radius:4px; background:rgba(0,0,0,.72); text-shadow:none; font-size:12px; font-weight:700; }
  .look .nm { font-size:13px; padding:4px 7px; background:rgba(0,0,0,.72); }
  .lookgrid[data-d="4"] .look .nm { font-size:12px; padding:2px 4px; }
  .look.flash { border-color:var(--acc); box-shadow:inset 0 0 0 2px var(--acc); }
  .empty-note { border:1px dashed var(--line); border-radius:var(--r); padding:20px var(--s4); color:var(--mute); font-size:14px; line-height:1.5; }
  .empty-note { grid-column:1 / -1; }
  .empty-note b { display:block; color:var(--ink); margin-bottom:2px; }
  #rolls button, #vjhold, #inthit { font-family:ui-monospace,monospace; }
  #vjhold { flex:1; min-height:60px; font-size:12px; }
  #inthit { flex:none; min-width:72px; min-height:48px; font-size:12px; }
  #livepin .prow { margin-top:4px; }
  #livepin #seqnow { margin-bottom:var(--s2); }
  #autovj { flex:1.4; min-height:60px; font-size:15px; letter-spacing:1px; }
  details.fold { border:1px solid var(--line); border-radius:var(--r); margin-top:var(--s3); padding:0 var(--s3); background:var(--panel); }
  details.fold > summary { min-height:52px; display:flex; align-items:center; justify-content:space-between; cursor:pointer; list-style:none;
    font-size:12px; letter-spacing:1.2px; text-transform:uppercase; font-family:ui-monospace,monospace; color:var(--ink); }
  details.fold > summary::-webkit-details-marker { display:none; }
  details.fold > summary::after { content:'+'; color:var(--mute); font-size:18px; }
  details.fold[open] > summary::after { content:'−'; }
  details.fold[open] { padding-bottom:var(--s3); }
  #seqstep { font-size:18px; margin:2px 0 8px; }
  .seqnav { margin:0; }
  .seqnav button { min-height:68px; font-size:15px; }
  #seqstop { flex:.8; width:auto; min-height:68px; font-size:12px; color:var(--mute); }
  #seqprev { flex:.8; }
  #seqnext { flex:2; background:rgba(0,255,136,.10); color:var(--acc); border-color:var(--acc); font-size:20px; }

  /* FX */
  .grid3 { gap:6px; }
  .grid3 button { min-height:60px; font-size:13px; }
  .grid3 button.thumb.on, .grid3 button.on { box-shadow:inset 0 0 0 2px var(--acc); border-color:var(--acc); color:#fff; }
  #pwrap { margin-top:0; }
  #fxcats { display:flex; gap:6px; overflow-x:auto; padding:6px; scrollbar-width:none; }
  #fxcats::-webkit-scrollbar { display:none; }
  #fxcats button { flex:none; min-height:44px; padding:0 14px; font-size:12px; font-family:ui-monospace,monospace; background:var(--panel); }
  #fxcats button.on { background:var(--panel3); border-color:var(--ink); color:var(--ink); }

  /* MIX */
  .xnames { display:flex; justify-content:space-between; gap:var(--s3); font-size:13px; padding:2px 4px 0; }
  .xnames span { overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
  .xnames b { color:var(--mute); margin-right:6px; font-family:ui-monospace,monospace; }
  .xrow input { height:52px; }
  .seg button.on { background:var(--panel3); color:var(--ink); box-shadow:inset 0 -2px 0 var(--ink); }
  .seg button { font-weight:700; }

  /* COLORI */
  .palbtn.on { background:var(--panel3); border-color:var(--acc); box-shadow:inset 0 0 0 2px var(--acc); }
  .palbtn.on .plabel { color:var(--ink); }
  .palbtn .sw span { width:20px; height:20px; }
  .pin .bigrow button { min-height:60px; font-size:14px; }

  #pair { justify-content:flex-start; padding-top:16vh; }
  #pair h1 { color:var(--ink); font-size:20px; letter-spacing:1.5px; text-transform:none; }
  #pairbtn { background:rgba(0,255,136,.10); color:var(--acc); border:1px solid var(--acc); }

  @media (orientation: landscape) and (max-height: 500px) {
    :root { --dock:0px; }
    #dock { display:contents; }
    #tabs { position:fixed; background:var(--panel); padding:6px 4px 6px calc(4px + env(safe-area-inset-left)); justify-content:center; }
    #tabs button { flex:none; min-width:64px; box-shadow:none; }
    #tabs button.on { box-shadow:inset 3px 0 0 var(--ink); }
    #strip { position:fixed; top:0; bottom:0; right:0; z-index:21; width:calc(100px + env(safe-area-inset-right));
      padding:6px calc(6px + env(safe-area-inset-right)) 6px 6px; background:var(--panel);
      border-left:1px solid var(--line); grid-template-columns:1fr; grid-template-rows:1.4fr 1fr 1fr; }
    #strip button { min-height:0; }
    #wall { padding-left:calc(84px + env(safe-area-inset-left)); padding-right:calc(112px + env(safe-area-inset-right)); }
    #wall .wrow { min-height:36px; }
    main { padding:var(--s3) calc(112px + env(safe-area-inset-right)) var(--s4) calc(84px + env(safe-area-inset-left)); }
    .pin { bottom:0; margin-left:0; margin-right:0; }
    .lookgrid[data-d] { grid-template-columns:repeat(4,1fr); }
  }
  @media (max-height: 640px) and (orientation: portrait) {
    #strip button { min-height:56px; }
    :root { --dock:124px; }
    #tabs button { min-height:42px; }
    #wall .wrow { min-height:36px; }
    #wname { font-size:17px; }
  }
</style>
</head>
<body>

<div id="pair">
  <h1>DJTOGRAPHIKZ</h1>
  <p>Inserisci il codice: nell'app, icona telefono in alto</p>
  <input id="code" inputmode="numeric" pattern="[0-9]*" maxlength="6" placeholder="------" autocomplete="one-time-code" autofocus>
  <div id="err"></div>
  <button id="pairbtn">COLLEGA</button>
</div>

<div id="app" hidden>
  <header id="wall">
    <div class="wrow">
      <i id="beat" aria-hidden="true"></i>
      <div id="wtitle"><span id="wkick" class="micro"></span><span id="wname">&mdash;</span></div>
      <span id="ver" class="micro"></span>
      <button id="tb_setup" aria-label="Info e connessione"><i id="conn2" class="dot"></i>INFO</button>
    </div>
    <div class="srow2">
      <span class="micro">MASTER</span>
      <input type="range" id="master" min="0" max="1" step="0.01" value="1">
      <span id="master_v" class="pval"></span>
    </div>
    <div id="nrg" aria-hidden="true"><i></i></div>
    <div id="lost" hidden><i class="dot"></i><div class="big">COLLEGAMENTO PERSO</div><div class="sub">riprovo in automatico</div></div>
  </header>

  <main>
    <section id="tab-live">
      <div class="sect">Look</div>
      <div class="lookgrid" id="looks"></div>
      <div class="hint">Tieni premuto un riquadro vuoto per salvarci quello che c'&egrave; sul muro.</div>
      <div class="sect">Beat-roll</div>
      <div class="row bigrow" id="rolls"><button data-r="4">1/4</button><button data-r="8">1/8</button><button data-r="16">1/16</button></div>
      <div class="sect">Auto VJ</div>
      <div class="row">
        <button id="autovj">AUTO VJ</button>
        <button id="vjhold">TIENI SCENA</button>
      </div>
      <select id="genre" class="gap" aria-label="Genere"></select>
      <div class="hint" id="vjinfo"></div>
      <div class="sect" id="seqsect">Scalette</div>
      <div id="seqlist"></div>
      <div class="hint" id="seqhint" hidden></div>
      <details class="fold"><summary>Tempo</summary>
        <div class="seg" id="bpmmode"><button data-m="auto">AUTO</button><button data-m="tap">TAP</button><button data-m="manual">MANUALE</button></div>
        <div class="hint" id="bpmext" hidden></div>
        <div class="row bigrow gap"><button id="bpmhalf">&frac12;</button><button id="bpmminus">&minus;1</button><button id="bpmplus">+1</button><button id="bpmdouble">&times;2</button></div>
        <div class="prow gap"><span class="plbl">Sensibilit&agrave;</span><input type="range" id="sens" min="0" max="1" step="0.05" value="0.5"><span class="pval" id="sens_v">0.5</span></div>
      </details>
      <details class="fold"><summary>Scene Auto VJ</summary>
        <div class="row"><button id="scenesave">SALVA SCENA</button><button id="onlymine">SOLO MIE SCENE</button></div>
      </details>
      <div id="livepin" class="pin">
        <div id="seqnow" hidden>
          <div class="micro" id="seqname"></div>
          <div class="seqstep mono" id="seqstep"></div>
          <div class="seqnav">
            <button id="seqstop">STOP</button>
            <button id="seqprev">&laquo;</button>
            <button id="seqnext">AVANTI &raquo;</button>
          </div>
        </div>
        <!-- the I key: tap latches full/off, hold is momentary -->
        <div class="prow"><span class="plbl">Intensit&agrave;</span><input type="range" id="intens" min="0" max="1" step="0.01" value="0"><span class="pval" id="intens_v">0</span><button id="inthit">MAX</button></div>
      </div>
    </section>

    <section id="tab-fx" hidden>
      <details id="pwrap" class="fold"><summary id="pname">Parametri</summary><button id="magic" style="width:100%;margin-bottom:8px">MAGIC MAPPING</button><div id="params"></div></details>
      <div id="favwrap" hidden><div class="sect">&#9733; Preferiti</div><div class="grid3" id="favs"></div></div>
      <div id="shwrap" hidden><div class="sect">Shader ISF</div><div class="grid3" id="shaders"></div></div>
      <div id="fxgroups"></div>
      <div id="fxcats" class="pin"></div>
    </section>

    <section id="tab-mix" hidden>
            <div class="sect">Effetto Deck B</div>
      <select id="deckb"></select>
      <div class="sect">Blend / maschera</div>
      <div class="seg" id="blend"></div>
      <div class="prow" id="msoftrow" hidden><span class="plbl">Bordo</span><input type="range" id="msoft" min="0" max="1" step="0.01" value="0.25"><span class="pval" id="msoft_v">0.25</span></div>
      <div id="vdeck" hidden>
        <div class="sect">Deck B video</div>
        <div class="seg" id="vdmode"><button data-e="0">EFFETTO</button><button data-e="1">VIDEO</button></div>
        <div class="grid3 gap" id="vdclips"></div>
        <div class="prow gap"><span class="plbl">Barre/clip</span><select id="vdbars"></select></div>
      </div>
      <div id="ovwrap" hidden>
        <div class="sect">Overlay</div>
        <div id="ovlist"></div>
      </div>
      <div class="sect">Catena Post FX</div>
      <div id="chain"></div>
      <button class="gap" id="postclear" style="width:100%">Rimuovi tutti i post FX</button>
      <details class="fold"><summary>Aggiungi post FX</summary><div class="addgrid" id="postadd"></div></details>
      <details class="fold"><summary>Immagine</summary>
      <div class="sect">Spessore linee</div>
      <div class="prow"><input type="range" id="lboost" min="0" max="1" step="0.01" value="0.5"><span class="pval" id="lboost_v">0.5</span></div>
      <div class="sect">Presenza proiettore</div>
      <div class="prow"><input type="range" id="presence" min="0" max="1" step="0.01" value="0"><span class="pval" id="presence_v">0</span></div>
      <div class="sect">Motion Blur</div>
      <div class="prow"><input type="range" id="mblur" min="0" max="0.95" step="0.01" value="0"><span class="pval" id="mblur_v">0</span></div>
      </details>
      <details class="fold"><summary>Camera</summary>
      <div class="prow"><span class="plbl">Zoom</span><input type="range" id="camzoom" min="0.2" max="4" step="0.05" value="1"><span class="pval" id="camzoom_v">1</span></div>
      <div class="prow"><span class="plbl">Rotaz.</span><input type="range" id="camrot" min="-180" max="180" step="1" value="0"><span class="pval" id="camrot_v">0</span></div>
      <div class="prow"><span class="plbl">Mosaico</span><input type="range" id="camtile" min="1" max="8" step="1" value="1"><span class="pval" id="camtile_v">1</span></div>
      <div class="prow"><span class="plbl">Spinta</span><input type="range" id="campush" min="0" max="1" step="0.05" value="0"><span class="pval" id="campush_v">0</span></div>
      <div class="prow"><span class="plbl">Pan X</span><input type="range" id="campanx" min="-1" max="1" step="0.02" value="0"><span class="pval" id="campanx_v">0</span></div>
      <div class="prow"><span class="plbl">Pan Y</span><input type="range" id="campany" min="-1" max="1" step="0.02" value="0"><span class="pval" id="campany_v">0</span></div>
      <button class="gap" id="camreset" style="width:100%">Azzera inquadratura</button>
      </details>
      <details class="fold"><summary>Impatto</summary>
      <button id="impon" style="width:100%">ATTIVO</button>
      <div class="prow gap"><span class="plbl">Quanto</span><input type="range" id="impint" min="0" max="1" step="0.05" value="0.5"><span class="pval" id="impint_v">0.5</span></div>
      </details>
      <details class="fold"><summary>Transizione</summary>
      <select id="trtype"></select>
      <div class="prow" style="margin-top:8px"><span class="plbl">Durata</span><input type="range" id="trdur" min="0" max="3" step="0.1" value="0.8"><span class="pval" id="trdur_v">0.8</span></div>
      <button class="gap" id="trbeat" style="width:100%">ATTENDI IL BEAT</button>
      </details>
      <div class="pin">
        <div class="xnames"><span><b>A</b><span id="xa"></span></span><span><b>B</b><span id="xb"></span></span></div>
        <div class="xrow"><input type="range" id="xfade" min="0" max="1" step="0.01" value="0" aria-label="Crossfader"></div>
      </div>
    </section>

    <section id="tab-color" hidden>
      <div class="sect">Palette</div>
      <div class="palgrid" id="palgrid"></div>
      <div class="sect">Cicla palette</div>
      <div class="row bigrow"><button id="cycon">CICLA</button><button id="cycbeat">A TEMPO</button></div>
      <div class="prow gap"><span class="plbl" id="cyclbl">Ogni (s)</span><input type="range" id="cycval" min="1" max="60" step="1" value="10"><span class="pval" id="cycval_v">10</span></div>
      <div class="prow gap"><span class="plbl">Vel. cambio</span><input type="range" id="colspeed" min="0" max="1" step="0.05" value="0.5"><span class="pval" id="colspeed_v">0.5</span></div>
      <div class="sect">Regolazione colore</div>
      <div class="prow"><span class="plbl">Esposizione</span><input type="range" id="g_exposure" min="0.2" max="2" step="0.05" value="1.1"><span class="pval" id="gv_exposure"></span></div>
      <div class="prow"><span class="plbl">Contrasto</span><input type="range" id="g_contrast" min="0.5" max="2" step="0.05" value="1.05"><span class="pval" id="gv_contrast"></span></div>
      <div class="prow"><span class="plbl">Saturazione</span><input type="range" id="g_saturation" min="0" max="2" step="0.05" value="1.1"><span class="pval" id="gv_saturation"></span></div>
      <div class="prow"><span class="plbl">Neri</span><input type="range" id="g_lift" min="0" max="0.3" step="0.01" value="0"><span class="pval" id="gv_lift"></span></div>
      <div class="prow"><span class="plbl">Vignetta</span><input type="range" id="g_vignette" min="0" max="1.5" step="0.05" value="0.25"><span class="pval" id="gv_vignette"></span></div>
      <div class="pin"><div class="row bigrow"><button id="palprev">&laquo; PRECEDENTE</button><button id="palnext">SUCCESSIVA &raquo;</button></div></div>
    </section>

    <section id="tab-setup" hidden>
      <div class="sect">Info</div>
      <div class="setuprow"><span class="micro">Versione app</span><span id="sver" class="mono"></span></div>
      <div class="setuprow"><span class="micro">Stato</span><span><i id="conn" class="dot"></i><span id="connt">—</span></span></div>
      <div class="hint">Se in alto compare COLLEGAMENTO PERSO: DJtoGraphikz &egrave; chiusa o il wifi &egrave; caduto. Il telefono riprova da solo; riapri l'app o controlla la rete. Da quel momento BLACK dal telefono non arriva.</div>
      <div class="hint">Lo schermo resta acceso finch&eacute; la pagina &egrave; aperta. Se si spegne lo stesso, imposta il blocco automatico su Mai: lo schermo spento ferma il remote.</div>
      <button id="unpair">SCOLLEGA</button>
    </section>
  </main>

  <div id="dock">
    <div id="strip">
      <button id="blackout">BLACK</button>
      <button id="freeze">FREEZE</button>
      <button id="panic">PANIC</button>
    </div>
    <nav id="tabs">
      <button id="tb_live" class="on">LIVE</button>
      <button id="tb_fx">EFFETTI</button>
      <button id="tb_mix">MIX</button>
      <button id="tb_color">COLORI</button>
      <!-- TAP is struck 4-8 times running: in the safety row it sat between
           BLACK and FREEZE, one slipping thumb from a dark wall. A slip here
           only switches tab. -->
      <button id="tap"><span id="bpm" class="mono">--</span><span id="bpmlbl" class="micro">TAP</span></button>
    </nav>
  </div>
</div>

<script>
'use strict'
let token = localStorage.getItem('djg-token') || ''
let defs = null            // catalogs from /defs
let looksRev = -1, defsRev = -1
let thumbsRev = -1, thumbs = {}, srvThumbsRev = -1
const prev = {}            // dirty-check cache for structural updates
const dragging = {}        // range keys currently touched — poll must not move them
const dragPtr = {}         // pointerId -> range key
const timers = {}, pending = {}
const fxBtns = {}, blendBtns = {}
let favBtns = {}
let paramEls = {}, chainEls = {}
const GRADE_KEYS = ['exposure', 'contrast', 'saturation', 'lift', 'vignette']
const LFO_RATES = [0.25, 0.5, 1, 2, 4, 8, 16, 32]   // phoneCmd.ts LFO_RATES
const local = { autovj: false }

function $(id){ return document.getElementById(id) }
// Haptics: 10ms tick on any button, 25ms on look trigger / blackout.
// iOS Safari ignores navigator.vibrate silently — fine.
function buzz(ms){ try { navigator.vibrate && navigator.vibrate(ms) } catch (_) {} }
function auth(){ return { Authorization: 'Bearer ' + token } }
// r: the 401 response, whose reason the code screen shows after the reload
function logout(r){
  const go = function(){ localStorage.removeItem('djg-token'); location.reload() }
  if (!r || !r.json) return go()
  r.json().then(function(j){ if (j && j.reason) sessionStorage.setItem('djg-bye', j.reason) }).catch(function(){}).then(go)
}
function num(v, d){ return typeof v === 'number' ? v : d }
function fmtV(v){ return String(Math.abs(v) >= 10 ? Math.round(v) : Math.round(v * 100) / 100) }

function el(tag, cls, txt){
  const n = document.createElement(tag)
  if (cls) n.className = cls
  if (txt !== undefined) n.textContent = txt
  return n
}

// fetch with a deadline: a hung connection on club wifi must not look connected
function tfetch(url, opt, ms){
  const ac = new AbortController()
  const t = setTimeout(function(){ ac.abort() }, ms)
  opt.signal = ac.signal
  return fetch(url, opt).finally(function(){ clearTimeout(t) })
}

// No automatic retry: blackout and freeze are states, and a retry after a
// timeout of a command that did land would undo it. A failed send buzzes and
// lights the strip (iOS ignores vibrate) so the DJ knows to look at the wall
// and tap again. Returns false on failure; a 4xx is the app refusing, still reachable.
let failTimer = 0
function fail(net){
  buzz([60, 40, 60])
  $('strip').classList.add('fail')
  clearTimeout(failTimer)
  failTimer = setTimeout(function(){ $('strip').classList.remove('fail') }, 1500)
  if (net) conn(false)
}
async function send(c){
  try {
    const r = await tfetch('/cmd', { method: 'POST', headers: auth(), body: JSON.stringify(c) }, 4000)
    if (r.status === 401) { logout(r); return false }
    if (!r.ok) { fail(false); return false }
    return true
  } catch (_) { fail(true); return false }
}
// A click waited up to 1.5 s for the next poll to show anything: one poll
// ~120 ms after the command (the app applies state within 33 ms). Debounced,
// so a burst of taps is one poll; sliders use send() and do not trigger it.
let pollSoonTimer = 0, wantPoll = false
function pollSoon(){
  clearTimeout(pollSoonTimer)
  pollSoonTimer = setTimeout(function(){ if (polling) wantPoll = true; else poll() }, 120)
}
function cmd(c){ return send(c).then(function(ok){ pollSoon(); return ok }) }

// Throttled slider sends: at most one every 90ms while the finger moves (a
// trailing-only timer never fired during a drag: input events come every
// ~16ms and kept re-arming it), flush on release. One request in flight per
// slider: ~11 unawaited POSTs a second with a 4 s timeout filled the browser's
// connections on bad wifi and BLACK queued behind stale values.
function slide(k, c){
  pending[k] = c
  if (timers[k]) return
  const id = timers[k] = setTimeout(async function(){
    const v = pending[k]; pending[k] = null
    if (v) await send(v)
    if (timers[k] === id) { timers[k] = 0; if (pending[k]) slide(k, pending[k]) }
  }, 90)
}
function flush(k, c){ clearTimeout(timers[k]); timers[k] = 0; pending[k] = null; send(c) }

// Press-and-hold button (looks, post-FX). The old pointerdown fired at once,
// so a thumb scrolling over the grid put a look on the wall. Now: a tap sends
// the plain command on pointerup; a scroll (pointercancel) sends nothing; past
// HOLD_ARM_MS the hold press goes out and the release follows the finger, with
// the duration measured here (heldMs), immune to wifi jitter. holding keeps
// the poll from rebuilding the node under the finger.
const HOLD_ARM_MS = 120
const HOLD_MS = 250        // momentary.ts: a release under this leaves the press latched
let holding = 0
const activeHolds = new Set()
// onFail: the press did not get through (an optimistic look on the button goes back)
function holdBtn(node, makePress, relValue, onFire, onFail){
  let timer = 0, down = 0, armed = false, pressed = null
  const done = function(){ if (down) { down = 0; holding--; activeHolds.delete(cancel) } clearTimeout(timer); timer = 0 }
  // POSTs race on slow wifi: a release landing first finds nothing to undo
  // A lost release left the strobe or the look on the wall. A release is
  // idempotent (a second one finds nothing held), so unlike blackout it can
  // be retried; the app also lets go by itself after REMOTE_HOLD_MAX_MS.
  const release = function(ms){
    const p = pressed; pressed = null
    const c = { type: 'release', value: relValue, heldMs: ms }
    const go = function(n){ cmd(c).then(function(ok){ if (ok === false && n > 0) setTimeout(function(){ go(n - 1) }, 300) }) }
    Promise.resolve(p).then(function(){ go(3) })
  }
  node.addEventListener('pointerdown', function(ev){
    if (down) return
    ev.preventDefault()
    down = performance.now(); holding++; activeHolds.add(cancel)
    armed = false
    timer = setTimeout(function(){
      timer = 0; armed = true
      if (onFire) onFire()
      pressed = cmd(makePress(true))
      pressed.then(function(ok){ if (ok === false && onFail) onFail() })
    }, HOLD_ARM_MS)
  })
  node.addEventListener('pointerup', function(){
    if (!down) return
    if (armed) { const ms = Math.round(performance.now() - down); done(); release(ms); return }
    done()
    if (onFire) onFire()
    cmd(makePress(false)).then(function(ok){ if (ok === false && onFail) onFail() })
  })
  const cancel = function(){
    if (!down) return
    // a cancel is never a tap: past the threshold, or a slow scroll latches
    if (armed) { const ms = Math.round(performance.now() - down); done(); release(Math.max(ms, HOLD_MS)); return }
    done()   // a scroll: nothing was sent
  }
  node.addEventListener('pointercancel', cancel)
  node.addEventListener('pointerleave', cancel)
}
// Two taps for a destructive button: the first arms it for 2.5 s
function arm(btn, armedText, fn){
  const label = btn.textContent
  let at = 0
  btn.addEventListener('click', function(){
    if (Date.now() - at < 2500) { at = 0; btn.classList.remove('armed'); btn.textContent = label; fn(); return }
    at = Date.now(); btn.classList.add('armed'); btn.textContent = armedText
    // at = 0 once fired: the label may be someone else's by now (PANIC's ANNULLA)
    setTimeout(function(){ if (at && Date.now() - at >= 2400) { btn.classList.remove('armed'); btn.textContent = label } }, 2600)
  })
}

// Wire a range input: throttle + drag-key + optional live value readout
function wireRange(inp, key, make, valEl){
  inp.dataset.dk = key
  inp.addEventListener('input', function(){
    const v = parseFloat(inp.value)
    if (valEl) valEl.textContent = fmtV(v)
    fill(inp)
    slide(key, make(v))
  }, { passive: true })
  inp.addEventListener('change', function(){ flush(key, make(parseFloat(inp.value))) })
  fill(inp)
}
// Master and crossfader follow how far the finger moves, never where it
// lands: a touch on the track jumped the master to 10% or cut the crossfade
// dead. The input takes no pointer (CSS); its row does, and feeds the input
// the same input/change events wireRange already listens to.
function relFader(inp){
  const row = inp.parentNode
  let id = null, x0 = 0, v0 = 0, w = 1, moved = false
  row.addEventListener('pointerdown', function(ev){
    if (id !== null) return
    id = ev.pointerId; x0 = ev.clientX; v0 = parseFloat(inp.value); moved = false
    w = inp.getBoundingClientRect().width || 1
    dragging[inp.dataset.dk] = true; dragPtr[id] = inp.dataset.dk
    try { row.setPointerCapture(id) } catch (_) {}
  })
  row.addEventListener('pointermove', function(ev){
    if (ev.pointerId !== id) return
    const lo = parseFloat(inp.min), hi = parseFloat(inp.max)
    const v = Math.max(lo, Math.min(hi, v0 + (ev.clientX - x0) / w * (hi - lo)))
    const before = inp.value
    inp.value = v
    if (inp.value === before) return
    moved = true
    inp.dispatchEvent(new Event('input'))
  })
  const end = function(ev){
    if (ev.pointerId !== id) return
    id = null
    if (moved) inp.dispatchEvent(new Event('change'))
  }
  row.addEventListener('pointerup', end)
  row.addEventListener('pointercancel', end)
}
// Poll-side updates: never touch a slider the user is dragging
function setRange(inp, v){
  if (!inp || dragging[inp.dataset.dk]) return
  if (Math.abs(parseFloat(inp.value) - v) > 1e-9) inp.value = v
  fill(inp)
}
function fill(inp){ inp.style.setProperty('--v', (inp.value - inp.min) / (inp.max - inp.min) * 100 + '%') }
function setText(node, t){ if (node && node.textContent !== t) node.textContent = t }
function setOn(node, on){ if (node) node.classList.toggle('on', on) }

document.addEventListener('pointerdown', function(e){
  const t = e.target
  if (t && t.type === 'range' && t.dataset.dk) { dragging[t.dataset.dk] = true; dragPtr[e.pointerId] = t.dataset.dk }
  if (t && t.closest && t.closest('button')) buzz(10)
}, { passive: true })
// on click, not pointerdown: a thumb scrolling over the grid must not flash every button it crosses
document.addEventListener('click', function(e){
  const b = e.target && e.target.closest && e.target.closest('button')
  if (!b || b.disabled) return
  b.classList.add('hit')
  setTimeout(function(){ b.classList.remove('hit') }, 150)
}, true)
// 800 ms later, not at once: a poll in flight carried the old value and the
// slider jumped back for a moment; and lifting another finger (BLACK during a
// crossfader drag) must not drop the shield on the fader either
function endDrag(e){
  const k = dragPtr[e.pointerId]
  if (!k) return
  delete dragPtr[e.pointerId]
  setTimeout(function(){ if (!Object.values(dragPtr).includes(k)) delete dragging[k] }, 800)
}
document.addEventListener('pointerup', endDrag, { passive: true })
document.addEventListener('pointercancel', endDrag, { passive: true })
// a locked screen may never deliver pointerup: end the holds, or a strobe stays on
document.addEventListener('visibilitychange', function(){ if (document.hidden) [...activeHolds].forEach(function(c){ c() }) })

// ---- pairing ----
async function pair(){
  const code = $('code').value
  if (code.length < 6) return
  try {
    const r = await tfetch('/pair', { method: 'POST', body: JSON.stringify({ code: code }) }, 4000)
    const j = await r.json()
    if (j.token) { token = j.token; localStorage.setItem('djg-token', token); enter() }
    else { $('err').textContent = j.error || 'Errore'; $('code').value = '' }
  } catch (_) { $('err').textContent = 'Connessione fallita' }
}

function enter(){
  $('pair').hidden = true
  $('app').hidden = false
  boot()
}

async function boot(){
  try {
    // 8 s: /defs carries the look thumbnails. A hung wifi used to leave an empty page for ever.
    const r = await tfetch('/defs', { headers: auth() }, 8000)
    if (r.status === 401) return logout(r)
    defs = await r.json()
  } catch (_) { conn(false); setTimeout(boot, 1200); return }
  conn(true)
  buildStatic()
  renderLooks(defs.looks || [])
  looksRev = defs.looksRev || 0
  defsRev = defs.defsRev || 0
  setText($('sver'), 'v' + (defs.version || '?'))
  poll()
  live()
  setInterval(poll, 1500)
}

// ---- one-time DOM build from /defs (never rebuilt during polling) ----
// Runs again when defsRev changes (a palette or plugin added on the computer):
// containers are emptied first, listeners are properties so they are not doubled
function buildStatic(){
  ;['fxgroups', 'fxcats', 'deckb', 'blend', 'trtype', 'genre', 'palgrid'].forEach(function(id){ $(id).textContent = '' })
  for (const k in fxBtns) delete fxBtns[k]
  for (const k in blendBtns) delete blendBtns[k]
  // effects grouped by category
  const wrap = $('fxgroups')
  const cats = [], byCat = {}
  ;(defs.effects || []).forEach(function(e){
    if (!byCat[e.category]) { byCat[e.category] = []; cats.push(e.category) }
    byCat[e.category].push(e)
  })
  const chips = $('fxcats')
  const pick = function(c, chip){
    wrap.querySelectorAll('[data-c]').forEach(function(n){ n.hidden = c !== null && n.dataset.c !== c })
    chips.querySelectorAll('button').forEach(function(b){ b.classList.toggle('on', b === chip) })
    window.scrollTo(0, 0)
  }
  ;[null].concat(cats).forEach(function(c){
    const b = el('button', c === null ? 'on' : '', c === null ? 'Tutti' : c)
    b.addEventListener('click', function(){ pick(c, b) })
    chips.appendChild(b)
  })
  cats.forEach(function(c){
    const box = el('div')
    box.dataset.c = c
    wrap.appendChild(box)
    box.appendChild(el('div', 'sect', c))
    const g = el('div', 'grid3')
    byCat[c].forEach(function(e){
      const b = el('button', '', e.label)
      b.addEventListener('click', function(){ cmd({ type: 'effect', value: e.id }) })
      fxBtns[e.id] = b
      g.appendChild(b)
    })
    box.appendChild(g)
  })

  const db = $('deckb')
  ;(defs.effects || []).forEach(function(e){ db.appendChild(new Option(e.label, e.id)) })
  db.onchange = function(){ cmd({ type: 'deckB', value: db.value }) }

  const seg = $('blend')
  const bl = defs.blendLabels || {}
  ;(defs.blendModes || []).forEach(function(m){
    const b = el('button', '', bl[m] || m)
    b.addEventListener('click', function(){ cmd({ type: 'blendMode', value: m }) })
    blendBtns[m] = b
    seg.appendChild(b)
  })

  const tt = $('trtype')
  ;(defs.transitionTypes || []).forEach(function(t){ tt.appendChild(typeof t === 'string' ? new Option(t, t) : new Option(t.label, t.id)) })
  tt.onchange = function(){ cmd({ type: 'transitionType', value: tt.value }) }

  const gs = $('genre')
  ;(defs.genres || []).forEach(function(g){ gs.appendChild(new Option(g.label, g.id)) })
  gs.onchange = function(){ cmd({ type: 'genre', value: gs.value }) }

  const pg = $('palgrid')
  ;(defs.palettes || []).forEach(function(p){
    const b = el('button', 'palbtn')
    b.dataset.c = p.colors.join(',')
    const sw = el('span', 'sw')
    p.colors.forEach(function(c){ const s = el('span'); s.style.background = c; sw.appendChild(s) })
    b.appendChild(sw)
    b.appendChild(el('span', 'plabel', p.label))
    b.addEventListener('click', function(){ cmd({ type: 'palette', value: p.colors }) })
    pg.appendChild(b)
  })
}

// ---- look bank (rebuilt only when looksRev changes) ----
function renderLooks(looks){
  const grid = $('looks')
  grid.textContent = ''
  const byIdx = {}
  ;(looks || []).forEach(function(l){ byIdx[l.index] = l })
  // only the slots after the last saved one are dropped: a hole in the bank
  // stays a hole, so look 9 is always the ninth pad
  const last = (looks || []).reduce(function(m, l){ return Math.max(m, l.index + 1) }, 0)
  // one empty pad after the last look: somewhere to save the next one
  const n = Math.min(LOOK_SLOTS, last + 1)
  grid.dataset.d = n <= 6 ? 2 : n <= 12 ? 3 : 4
  if (!last) {
    const note = el('div', 'empty-note', 'Tieni premuto il riquadro qui sotto per salvare quello che c’è sul muro, o salvali dal computer nel pannello Look Bank.')
    note.prepend(el('b', '', 'Nessun look salvato'))
    grid.appendChild(note)
  }
  for (let i = 0; i < n; i++){
    const l = byIdx[i]
    if (!l) { grid.appendChild(emptyLook(i)); continue }
    const d = el('div', 'look')
    if (l.thumb) { const img = el('img'); img.src = l.thumb; img.alt = ''; d.appendChild(img) }
    d.appendChild(el('span', 'n', String(i + 1)))
    d.appendChild(el('span', 'nm', l.name))
    // Tap latches, hold is momentary — the same rule as the keyboard and the
    // MIDI pads. A phone in your hand is the most natural momentary controller
    // in the room, so it sends a press and a release, not a click.
    holdBtn(d, function(hold){ return hold ? { type: 'look', value: i, hold: 'look:' + i } : { type: 'look', value: i } }, 'look:' + i, function(){
      buzz(25)
      d.classList.add('flash')
      setTimeout(function(){ d.classList.remove('flash') }, 350)
    })
    grid.appendChild(d)
  }
}

// An empty pad: a long press saves the wall into it (the computer makes the
// thumbnail and never overwrites a look from here). Long, not a hold: a thumb
// resting on the grid while scrolling must not fill the bank.
const LOOK_SLOTS = 16
const SAVE_HOLD_MS = 700
function emptyLook(i){
  const label = '+ ' + (i + 1)
  const d = el('div', 'look empty', label)
  let t = 0
  const stop = function(){ if (t) { clearTimeout(t); t = 0; d.classList.remove('saving') } }
  d.addEventListener('pointerdown', function(ev){
    ev.preventDefault()
    stop()
    d.classList.add('saving')
    t = setTimeout(function(){
      t = 0
      buzz(40)
      d.textContent = 'SALVO'
      cmd({ type: 'lookSave', value: i })
      // the bank comes back with the look in it; if it does not, the pad says so by going back
      setTimeout(function(){ d.classList.remove('saving'); d.textContent = label }, 3000)
    }, SAVE_HOLD_MS)
  })
  d.addEventListener('pointerup', stop)
  d.addEventListener('pointercancel', stop)
  d.addEventListener('pointerleave', stop)
  return d
}

// looksRev is taken only once the bank really arrived: a failed fetch used to
// leave the old thumbs on screen until the revision changed again
let looksFetching = false
async function refreshLooks(rev){
  if (looksFetching) return
  looksFetching = true
  try {
    const r = await tfetch('/looks', { headers: auth() }, 4000)
    if (r.status === 401) return logout(r)
    const d = await r.json()
    if (holding) return   // rebuilding the grid would orphan the node under the finger; the poll retries
    renderLooks(d.looks || [])
    looksRev = rev
  } catch (_) {}
  finally { looksFetching = false }
}

// Catalogs changed on the computer (a palette made from a picture, a plugin
// switched on): rebuild the grids. Same rule as the looks: rev taken on success.
let defsFetching = false
async function refreshDefs(rev){
  if (defsFetching) return
  defsFetching = true
  try {
    const r = await tfetch('/defs', { headers: auth() }, 8000)
    if (r.status === 401) return logout(r)
    const d = await r.json()
    if (holding) return
    defs = d
    buildStatic()
    // the highlights live on the buttons just replaced: the next state paints them again
    delete prev.fx; delete prev.blend; delete prev.pal; delete prev.favs
    paintThumbs()
    defsRev = rev
  } catch (_) {}
  finally { defsFetching = false }
}

// ---- effect thumbnails behind the effect buttons (like the desktop grid) ----
function paintThumbs(){
  ;[fxBtns, favBtns].forEach(function(m){
    for (const id in m) {
      const t = thumbs[id]
      m[id].style.background = t ? 'linear-gradient(rgba(0,0,0,.55),rgba(0,0,0,.55)), url("' + t + '") center / cover' : ''
      m[id].classList.toggle('thumb', !!t)
    }
  })
}
// favourites set on the desktop (right-click on an effect), rebuilt only when the list changes
function renderFavs(ids){
  const sig = ids.join(',')
  if (prev.favs === sig || !defs) return
  prev.favs = sig
  const grid = $('favs')
  grid.textContent = ''
  favBtns = {}
  const byId = {}
  ;(defs.effects || []).forEach(function(e){ byId[e.id] = e })
  ids.forEach(function(id){
    const e = byId[id]
    if (!e) return
    const b = el('button', '', e.label)
    b.addEventListener('click', function(){ cmd({ type: 'effect', value: e.id }) })
    b.classList.toggle('on', id === prev.fx)
    favBtns[id] = b
    grid.appendChild(b)
  })
  $('favwrap').hidden = !Object.keys(favBtns).length
  paintThumbs()
}
// the ISF library of the computer (~/.djtographikz/isf), by file name; rebuilt only when the list changes
let shBtns = {}
function renderShaders(names, active){
  local.shader = active
  const sig = names.join('|')
  if (prev.shaders !== sig) {
    prev.shaders = sig
    const grid = $('shaders')
    grid.textContent = ''
    shBtns = {}
    names.forEach(function(n){
      const b = el('button', '', n)
      b.addEventListener('click', function(){ cmd({ type: 'shader', value: n }) })
      shBtns[n] = b
      grid.appendChild(b)
    })
    $('shwrap').hidden = !names.length
  }
  for (const n in shBtns) shBtns[n].classList.toggle('on', n === active)
}
let thumbsFetching = false
async function refreshThumbs(rev){
  if (thumbsFetching) return
  thumbsFetching = true
  try {
    const r = await tfetch('/thumbs', { headers: auth() }, 6000)
    if (r.status === 401) return logout(r)
    const d = await r.json()
    thumbs = d.thumbs || {}
    paintThumbs()
    thumbsRev = rev
  } catch (_) {}
  finally { thumbsFetching = false }
}

// ---- active-effect params (rebuilt only when the def set changes) ----
function rebuildParams(e){
  const wrap = $('params')
  wrap.textContent = ''
  paramEls = {}
  const ds = e.paramDefs || []
  if (!ds.length) { wrap.appendChild(el('div', 'hint', 'Nessun parametro')); return }
  ds.forEach(function(d){
    const row = el('div', 'prow')
    row.appendChild(el('span', 'plbl', d.label))
    const r = document.createElement('input')
    r.type = 'range'; r.min = d.min; r.max = d.max; r.step = (d.max - d.min) / 100
    const val = el('span', 'pval', '')
    wireRange(r, 'p_' + d.key, function(v){ return { type: 'param', value: { key: d.key, value: v } } }, val)
    row.appendChild(r)
    row.appendChild(val)
    wrap.appendChild(row)

    // audio mapping: source select + depth slider
    const map = el('div', 'maprow')
    const sel = document.createElement('select')
    sel.setAttribute('aria-label', 'Sorgente audio di ' + d.label)
    const labels = defs.paramSourceLabels || {}
    ;(defs.paramSources || []).forEach(function(s){ sel.appendChild(new Option(labels[s] || s, s)) })
    const dep = document.createElement('input')
    dep.type = 'range'; dep.min = -1; dep.max = 1; dep.step = 0.05
    dep.setAttribute('aria-label', 'Profondita di ' + d.label)
    dep.hidden = true   // shown only with a source, as on the desktop
    // an LFO turns once every N beats: the desktop's choices, shown with an lfo-* source only
    const rate = document.createElement('select')
    rate.className = 'lforate'
    rate.setAttribute('aria-label', 'Giro LFO di ' + d.label + ', in beat')
    LFO_RATES.forEach(function(x){ rate.appendChild(new Option(x < 1 ? '1/' + (1 / x) : String(x), String(x))) })
    rate.value = '4'
    const isLfo = function(){ return sel.value.indexOf('lfo-') === 0 }
    rate.hidden = true
    const mapCmd = function(){
      const v = { key: d.key, source: sel.value, depth: parseFloat(dep.value) }
      if (isLfo()) v.lfoRate = parseFloat(rate.value)
      return { type: 'paramMap', value: v }
    }
    sel.addEventListener('change', function(){ dep.hidden = sel.value === 'none'; rate.hidden = !isLfo(); cmd(mapCmd()) })
    rate.addEventListener('change', function(){ cmd(mapCmd()) })
    wireRange(dep, 'pd_' + d.key, mapCmd)
    map.appendChild(sel)
    map.appendChild(dep)
    map.appendChild(rate)
    wrap.appendChild(map)

    paramEls[d.key] = { range: r, val: val, src: sel, dep: dep, rate: rate }
  })
}

// ---- post chain (rebuilt only when membership/order changes) ----
function rebuildPostUI(e){
  const chain = $('chain')
  chain.textContent = ''
  chainEls = {}
  const active = e.activePost || []
  active.forEach(function(id, idx){
    const row = el('div', 'chainrow')
    row.appendChild(el('span', 'nm', postLabel(id)))
    const r = document.createElement('input')
    r.type = 'range'; r.min = 0; r.max = 1; r.step = 0.01
    r.value = (e.postAmounts && e.postAmounts[id] != null) ? e.postAmounts[id] : 1
    wireRange(r, 'pa_' + id, function(v){ return { type: 'postAmount', value: { id: id, value: v } } })
    row.appendChild(r)
    const up = el('button', '', String.fromCharCode(8593))
    up.disabled = idx === 0
    up.addEventListener('click', function(){ cmd({ type: 'postMove', value: { id: id, delta: -1 } }) })
    const dn = el('button', '', String.fromCharCode(8595))
    dn.disabled = idx === active.length - 1
    dn.addEventListener('click', function(){ cmd({ type: 'postMove', value: { id: id, delta: 1 } }) })
    const rm = el('button', 'rm', String.fromCharCode(10005))
    rm.setAttribute('aria-label', 'Rimuovi ' + postLabel(id))
    arm(rm, 'RIMUOVI', function(){ cmd({ type: 'post', value: id }) })
    row.appendChild(up); row.appendChild(dn); row.appendChild(rm)
    chain.appendChild(row)
    chainEls[id] = r
  })
  if (!active.length) chain.appendChild(el('div', 'hint', 'Nessun post attivo'))
  $('postclear').disabled = !active.length

  const add = $('postadd')
  add.textContent = ''
  ;(defs.posts || []).forEach(function(p){
    if (active.indexOf(p.id) !== -1) return
    const b = el('button', '', '+ ' + p.label)
    holdBtn(b, function(hold){ return hold ? { type: 'post', value: p.id, hold: 'post:' + p.id } : { type: 'post', value: p.id } }, 'post:' + p.id)
    add.appendChild(b)
  })
}

function postLabel(id){
  const list = defs.posts || []
  for (let i = 0; i < list.length; i++) if (list[i].id === id) return list[i].label
  return id
}
function postLabelFx(id){ const f = (defs.effects || []).find(function(x){ return x.id === id }); return f ? f.label : '' }
function fxLabel(e){
  if (e.customShader) return local.shader || 'Shader'
  const list = defs.effects || []
  for (let i = 0; i < list.length; i++) if (list[i].id === e.activeEffect) return list[i].label
  return e.activeEffect || '—'
}

// ---- scalette: the app is the source of truth, the phone only mirrors it ----
let seqBusy = false, seqArm = 0
// One command at a time: a double tap must not skip two steps or start twice
function seqSend(c){
  if (seqBusy) return
  seqBusy = true
  setTimeout(function(){ seqBusy = false }, 350)
  cmd(c).then(poll)
}
function renderSeq(s){
  const hint = $('seqhint'), now = $('seqnow'), list = $('seqlist')
  if (!s || !s.available) {
    now.hidden = true; $('seqsect').hidden = false; list.textContent = ''; prev.seqsig = ''
    hint.hidden = false
    hint.textContent = s ? 'Scalette non ancora pronte: riprovo tra un attimo.' : 'Nessuna informazione dalle scalette.'
    return
  }
  const playing = !!s.playing
  now.hidden = !playing
  $('seqsect').hidden = playing   // AVANTI sits at the top of LIVE while it runs; the empty list title would be orphaned
  if (playing) {
    setText($('seqname'), s.name)
    setText($('seqstep'), (s.index + 1) + '/' + s.total + '  ' + s.stepName)
  } else { seqArm = 0; $('seqstop').classList.remove('armed') }
  const sig = JSON.stringify(s.list) + (playing ? '|p' : '')
  if (prev.seqsig !== sig) {
    prev.seqsig = sig
    list.textContent = ''
    // while one runs the list is hidden: starting another needs a deliberate Stop first
    if (!playing) s.list.forEach(function(q, i){
      const b = el('button', '')
      b.appendChild(el('span', '', q.name || ('Scaletta ' + (i + 1))))
      b.appendChild(el('span', 'micro', q.steps + ' passi'))
      b.disabled = q.steps === 0
      b.addEventListener('click', function(){ seqSend({ type: 'seqStart', value: i }) })
      list.appendChild(b)
    })
  }
  hint.hidden = playing || s.list.length > 0
  if (!hint.hidden) hint.textContent = 'Nessuna scaletta salvata.'
}
function wireSeq(){
  $('seqnext').addEventListener('click', function(){ seqSend({ type: 'seqNext' }) })
  $('seqprev').addEventListener('click', function(){ seqSend({ type: 'seqPrev' }) })
  // Stop mid-show is expensive: first tap arms it, second within 2.5s fires it
  $('seqstop').addEventListener('click', function(){
    const b = $('seqstop')
    if (Date.now() - seqArm < 2500) { seqArm = 0; b.classList.remove('armed'); b.textContent = 'STOP'; seqSend({ type: 'seqStop' }); return }
    seqArm = Date.now(); b.classList.add('armed'); b.textContent = 'CONFERMA'
    setTimeout(function(){ if (Date.now() - seqArm >= 2400) { b.classList.remove('armed'); b.textContent = 'STOP' } }, 2600)
  })
}
wireSeq()

// ---- BPM mode, Auto VJ scenes, video deck, cycle, overlays ----
function renderExt(x, e, bpm){
  if (x) {
    document.querySelectorAll('#bpmmode button').forEach(function(b){ setOn(b, b.dataset.m === x.bpmMode) })
    local.bpm = x.bpmMode === 'manual' ? x.manualBpm : bpm
    setOn($('onlymine'), !!x.onlyMine)
    document.querySelectorAll('#rolls button').forEach(function(b){ setOn(b, Number(b.dataset.r) === x.roll) })
    setOn($('vjhold'), !!x.vjHeld)
    $('vjhold').disabled = !local.autovj
    if (typeof x.sens === 'number' && !dragging['sens']) { setRange($('sens'), x.sens); setText($('sens_v'), fmtV(x.sens)) }
    setText($('vjinfo'), (local.autovj ? 'Fase ' + x.phase + ' · ' : '') + x.scenes + ' scene salvate per questo genere')
    renderOverlays(x.overlays || [])
    renderFavs(x.favs || [])
    renderShaders(x.shaders || [], x.shader || '')
    // AUTO in the strip: a tap on an effect or a look switches the Auto VJ off with no sign outside LIVE
    setText($('ver'), local.autovj ? 'AUTO' : '')
    // the desktop shows 'Audio perso' only while it retries; 'stopped' is a choice
    const lostAudio = x.audio === 'reconnecting'
    $('bpm').style.color = lostAudio ? 'var(--danger)' : ''
    setText($('bpmlbl'), lostAudio ? 'AUDIO' : 'TAP')
    const ext = $('bpmext')
    ext.hidden = !(x.bpmMode === 'midi' || x.bpmMode === 'prodjlink')
    if (!ext.hidden) setText(ext, (x.bpmMode === 'midi' ? 'Tempo da MIDI clock' : 'Tempo da Pro DJ Link') + ': TAP e ±1 lo sostituiscono, si riattiva solo dal desktop')
  }
  const c = e.cycle
  if (c) {
    setOn($('cycon'), !!c.enabled)
    setOn($('cycbeat'), !!c.beatSync)
    setText($('cyclbl'), c.beatSync ? 'Ogni (battiti)' : 'Ogni (s)')
    const val = c.beatSync ? c.beatsPerSwitch : Math.round(c.intervalMs / 1000)
    if (!dragging['cycval']) { setRange($('cycval'), val); setText($('cycval_v'), String(val)) }
  }
  const d = e.videoDeck
  const wrap = $('vdeck')
  if (!d || !d.clips || !d.clips.length) { wrap.hidden = true; return }
  wrap.hidden = false
  document.querySelectorAll('#vdmode button').forEach(function(b){ setOn(b, (b.dataset.e === '1') === !!d.enabled) })
  const sig = d.clips.map(function(k){ return k.name }).join('|')
  const box = $('vdclips')
  if (prev.vdsig !== sig) {
    prev.vdsig = sig
    box.textContent = ''
    d.clips.forEach(function(k, i){
      const b = el('button', '', k.name)
      b.addEventListener('click', function(){ cmd({ type: 'videoDeck', value: { clip: i, enabled: true } }) })
      box.appendChild(b)
    })
  }
  for (let i = 0; i < box.children.length; i++) setOn(box.children[i], !!d.enabled && i === d.clip)
  const bs = $('vdbars')
  if (document.activeElement !== bs && bs.value !== String(d.barsPerClip)) bs.value = String(d.barsPerClip)
}

const ovEls = {}
function renderOverlays(list){
  const wrap = $('ovwrap'), box = $('ovlist')
  wrap.hidden = list.length === 0
  const sig = list.map(function(o){ return o.id }).join('|')
  if (prev.ovsig !== sig) {
    prev.ovsig = sig
    box.textContent = ''
    for (const k in ovEls) delete ovEls[k]
    list.forEach(function(o){
      const row = el('div', 'chainrow')
      row.appendChild(el('span', 'nm', o.name))
      const r = document.createElement('input')
      r.type = 'range'; r.min = 0; r.max = 1; r.step = 0.01
      wireRange(r, 'ov_' + o.id, function(v){ return { type: 'overlay', value: { id: o.id, opacity: v } } })
      row.appendChild(r)
      const t = el('button', '', 'ON')
      t.addEventListener('click', function(){ cmd({ type: 'overlay', value: { id: o.id, visible: !t.classList.contains('on') } }).then(poll) })
      row.appendChild(t)
      box.appendChild(row)
      ovEls[o.id] = { range: r, tog: t }
    })
  }
  list.forEach(function(o){
    const x = ovEls[o.id]
    if (!x) return
    setRange(x.range, o.opacity)
    setOn(x.tog, !!o.visible)
    setText(x.tog, o.visible ? 'ON' : 'OFF')
  })
}

// ---- polling: surgical DOM updates, structural rebuilds only on change ----
// One request in flight at a time: on degraded wifi the 1.5s interval used
// to stack fetches until the browser's per-host connections were all taken
// and the /cmd POSTs (BLACKOUT, PANIC) queued behind them. A phone in a
// pocket (page hidden) does not poll at all; it catches up when it comes back.
let polling = false
async function poll(){
  if (polling || document.hidden) return
  if (liveOk()) return
  if (es && Date.now() - esAt >= 3000) { dropLive(); live() }   // silent: the wifi took it without a word
  polling = true
  try { await pollOnce() } finally { polling = false; if (wantPoll) { wantPoll = false; poll() } }
}
document.addEventListener('visibilitychange', function(){
  if (document.hidden) { dropLive(); return }
  live()
  poll()
})

// ---- live stream: the app pushes the state on change (at most 10 a second) ----
// The poll above is the fallback and runs only while this is down. It is also
// what reads a 401: EventSource cannot, so on error the poll asks, and logs out
// with the reason. The app sends an audio frame at least every second.
let es = null, esAt = 0, esRetry = 0
function liveOk(){ return !!es && es.readyState === 1 && Date.now() - esAt < 3000 }
function dropLive(){ if (es) { es.close(); es = null } }
function live(){
  if (es || document.hidden || !token || !window.EventSource) return
  clearTimeout(esRetry)
  esAt = Date.now()
  es = new EventSource('/live?token=' + encodeURIComponent(token))
  es.addEventListener('state', function(ev){
    esAt = Date.now()
    let j
    try { j = JSON.parse(ev.data) } catch (_) { return }
    conn(true)
    applyState(j)
  })
  es.addEventListener('audio', function(ev){
    esAt = Date.now()
    try { renderAudio(JSON.parse(ev.data)) } catch (_) {}
  })
  es.onerror = function(){
    dropLive()
    poll()
    esRetry = setTimeout(live, 3000)
  }
}

let beatsSeen = -1, beatTimer = 0
function renderAudio(a){
  if (!a) return
  const en = Math.min(1, Math.max(0, num(a.energy, 0)))
  $('nrg').firstChild.style.transform = 'scaleX(' + en + ')'
  if (typeof a.beats === 'number') {
    if (beatsSeen >= 0 && a.beats !== beatsSeen) {
      $('beat').classList.add('hit')
      clearTimeout(beatTimer)
      beatTimer = setTimeout(function(){ $('beat').classList.remove('hit') }, 90)
    }
    beatsSeen = a.beats
  }
}

async function pollOnce(){
  let j
  try {
    const r = await tfetch('/state', { headers: auth() }, 2500)
    if (r.status === 401) return logout(r)
    j = await r.json()
  } catch (_) { conn(false); return }
  conn(true)
  applyState(j)
}

function applyState(j){
  if (typeof j.defsRev === 'number' && j.defsRev !== defsRev && !holding) refreshDefs(j.defsRev)
  try { renderAudio(j.audio) } catch (_) {}
  // not under a held look: the rebuild would destroy the node carrying the release listeners
  if (typeof j.looksRev === 'number' && j.looksRev !== looksRev && !holding) refreshLooks(j.looksRev)
  // thumbs serve the FX tab only: every capture made each phone fetch the whole map, on the network BLACK uses
  if (typeof j.thumbsRev === 'number') srvThumbsRev = j.thumbsRev
  if (typeof j.thumbsRev === 'number' && j.thumbsRev !== thumbsRev && !$('tab-fx').hidden) refreshThumbs(j.thumbsRev)

  const e = j.engine
  if (!e || !defs) return

  // top strip — BPM comes from the live audio cache, not the engine snapshot
  setOn($('blackout'), !!e.blackout)
  setOn($('freeze'), !!e.frozen)
  const bpm = (j.audio && j.audio.bpm) || e.bpm
  setText($('bpm'), bpm ? String(Math.round(bpm)) : '--')
  setRange($('master'), num(e.brightness, 1))
  if (!dragging.master) setText($('master_v'), Math.round(num(e.brightness, 1) * 100) + '%')
  const wall = $('wall')
  if (e.blackout) wall.dataset.s = 'black'; else if (e.frozen) wall.dataset.s = 'freeze'; else delete wall.dataset.s
  setText($('wkick'), e.blackout ? 'BLACK' : e.frozen ? 'FREEZE' : '')

  // AutoVJ: desktop is the source of truth; optimistic tap corrected here
  if (j.vj) {
    local.autovj = !!j.vj.enabled
    setOn($('autovj'), local.autovj)
    const gsel = $('genre')
    if (j.vj.genre && document.activeElement !== gsel && gsel.value !== j.vj.genre) gsel.value = j.vj.genre
  }

  // a partial payload in one section must not stop the rest of the page
  try { renderSeq(j.seq) } catch (_) {}
  try { renderExt(j.ext, e, bpm) } catch (_) {}
  setText($('wname'), fxLabel(e))   // after renderExt: it names the ISF on the wall

  // FX: active effect highlight + params
  // an ISF on the wall lights its own button: the stock effect under it is not on air
  const onFx = e.customShader ? '' : e.activeEffect
  if (prev.fx !== onFx) {
    prev.fx = onFx
    for (const k in fxBtns) fxBtns[k].classList.toggle('on', k === onFx)
    for (const k in favBtns) favBtns[k].classList.toggle('on', k === onFx)
  }
  const psig = (e.paramDefs || []).map(function(d){ return d.key }).join(',') + '|' + e.activeEffect + '|' + (e.customShader ? 's' : '')
  if (prev.psig !== psig) { prev.psig = psig; rebuildParams(e) }
  setText($('pname'), 'Parametri · ' + fxLabel(e))
  // Engine buckets params under the effect id ('__custom__' for custom shaders)
  // — when a custom shader is live, its bucket wins over the stale stock one
  const ep = e.effectParams || {}
  const bucket = (e.customShader ? ep['__custom__'] : ep[e.activeEffect]) || ep['__custom__'] || {}
  ;(e.paramDefs || []).forEach(function(d){
    const els = paramEls[d.key]
    if (!els) return
    const st = bucket[d.key] || { value: d.default, source: 'none', depth: 0.5 }
    if (!dragging['p_' + d.key]) {
      setRange(els.range, st.value)
      setText(els.val, fmtV(st.value))
    }
    if (document.activeElement !== els.src && els.src.value !== st.source) els.src.value = st.source
    els.dep.hidden = st.source === 'none'
    setRange(els.dep, st.depth)
    els.rate.hidden = String(st.source).indexOf('lfo-') !== 0
    const rv = String(st.lfoRate || 4)
    if (document.activeElement !== els.rate && els.rate.value !== rv) els.rate.value = rv
  })

  // MIX
  setRange($('xfade'), num(e.crossfade, 0))
  setText($('xa'), fxLabel(e))
  setText($('xb'), postLabelFx(e.deckBEffect))
  const db = $('deckb')
  if (e.deckBEffect && document.activeElement !== db && db.value !== e.deckBEffect) db.value = e.deckBEffect
  if (prev.blend !== e.blendMode) {
    prev.blend = e.blendMode
    for (const m in blendBtns) blendBtns[m].classList.toggle('on', m === e.blendMode)
    // Bordo matters for a mask only, as on the desktop
    const modes = defs.blendModes || []
    $('msoftrow').hidden = modes.indexOf(e.blendMode) < modes.indexOf('split-v')
  }
  const csig = (e.activePost || []).join(',')
  // not under a held post: the rebuild drops the button that carries the release, and the strobe stays on
  if (prev.chain !== csig && !holding) { prev.chain = csig; rebuildPostUI(e) }
  // transition: the select showed the first type and 0.8 whatever the desktop or a look had set
  const tt = $('trtype')
  if (e.transitionType && document.activeElement !== tt && tt.value !== e.transitionType) tt.value = e.transitionType
  const td = num(e.transitionDuration, 0.8)
  if (!dragging['trdur']) { setRange($('trdur'), td); setText($('trdur_v'), fmtV(td)) }
  if (e.postAmounts) {
    for (const id in chainEls) {
      if (e.postAmounts[id] != null) setRange(chainEls[id], e.postAmounts[id])
    }
  }
  setOn($('trbeat'), !!e.transitionBeatSync)
  const im = e.impact
  if (im) {
    setOn($('impon'), !!im.on)
    setText($('impon'), im.on ? 'ATTIVO' : 'SPENTO')
    if (!dragging['impint']) { setRange($('impint'), num(im.intensity, 0.5)); setText($('impint_v'), fmtV(num(im.intensity, 0.5))) }
  }
  const cs = num(e.colorSpeed, 0.5)
  if (!dragging['colspeed']) { setRange($('colspeed'), cs); setText($('colspeed_v'), fmtV(cs)) }
  const mb = num(e.motionBlur, 0)
  if (!dragging['mblur']) { setRange($('mblur'), mb); setText($('mblur_v'), fmtV(mb)) }
  const ms = num(e.maskSoft, 0.25)
  if (!dragging['msoft']) { setRange($('msoft'), ms); setText($('msoft_v'), fmtV(ms)) }
  const ints = num(e.intensity, 0)
  if (!dragging['intens']) { setRange($('intens'), ints); setText($('intens_v'), fmtV(ints)) }
  const lb = num(e.lineBoost, 0.5)
  if (!dragging['lboost']) { setRange($('lboost'), lb); setText($('lboost_v'), fmtV(lb)) }
  const pr = num(e.presence, 0)
  if (!dragging['presence']) { setRange($('presence'), pr); setText($('presence_v'), fmtV(pr)) }
  const cam = e.camera
  if (cam) {
    if (!dragging['camzoom']) { setRange($('camzoom'), cam.zoom); setText($('camzoom_v'), fmtV(cam.zoom)) }
    if (!dragging['camrot']) { setRange($('camrot'), cam.rotation); setText($('camrot_v'), String(Math.round(cam.rotation))) }
    if (!dragging['camtile']) { setRange($('camtile'), cam.tile); setText($('camtile_v'), String(cam.tile)) }
    if (!dragging['campush']) { setRange($('campush'), cam.push); setText($('campush_v'), fmtV(cam.push)) }
    if (!dragging['campanx']) { setRange($('campanx'), num(cam.panX, 0)); setText($('campanx_v'), fmtV(num(cam.panX, 0))) }
    if (!dragging['campany']) { setRange($('campany'), num(cam.panY, 0)); setText($('campany_v'), fmtV(num(cam.panY, 0))) }
  }

  // COLORI
  const g = e.grade
  if (g) {
    GRADE_KEYS.forEach(function(k){
      if (typeof g[k] !== 'number' || dragging['g_' + k]) return
      setRange($('g_' + k), g[k])
      setText($('gv_' + k), fmtV(g[k]))
    })
  }
  const pal = (e.colors || []).join(',')
  if (prev.pal !== pal) {
    prev.pal = pal
    $('wall').style.setProperty('--pal', 'linear-gradient(90deg,' + pal + ')')
    document.querySelectorAll('.palbtn').forEach(function(b){
      b.classList.toggle('on', b.dataset.c === pal)
    })
  }
}

let connFails = 0
function conn(ok){
  $('conn').classList.toggle('ok', ok)
  $('conn2').classList.toggle('ok', ok)
  setText($('connt'), ok ? 'Connesso' : 'Offline')
  connFails = ok ? 0 : connFails + 1
  // one missed poll can be wifi hiccup; two means the app is gone
  $('lost').hidden = connFails < 2
  $('wall').classList.toggle('lost', connFails >= 2)
}

// ---- static wiring ----
function wireStatic(){
  const bye = sessionStorage.getItem('djg-bye')
  sessionStorage.removeItem('djg-bye')
  if (bye) $('err').textContent = bye === 'replaced'
    ? 'Scollegato: si è collegato un altro telefono (al massimo 4). Leggi il nuovo codice nell’app.'
    : 'Scollegato dal computer: hanno generato un codice nuovo.'
  // the screen must not sleep mid-set: a playing muted video keeps it on
  // (see NOSLEEP_MP4); play() needs a gesture, so the first touch starts it
  const ns = el('video')
  ns.muted = true; ns.loop = true; ns.playsInline = true
  ns.setAttribute('playsinline', ''); ns.setAttribute('muted', '')
  ns.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;left:0;top:0'
  ns.src = '/nosleep.mp4'
  document.body.appendChild(ns)
  const wake = function(){ if (ns.paused) ns.play().catch(function(){}) }
  document.addEventListener('pointerdown', wake, true)
  document.addEventListener('visibilitychange', function(){ if (!document.hidden) wake() })

  $('pairbtn').addEventListener('click', pair)
  $('code').addEventListener('input', function(){
    this.value = this.value.replace(/[^0-9]/g, '')
    if (this.value.length === 6) pair()   // auto-submit at 6 digits
  })

  // blackout/freeze: optimistic toggle, next poll confirms. Tap latches,
  // hold is momentary, as the B and F keys (let go and the wall comes back).
  // An optimistic ON that did not get through must come back: a retap then
  // sends the intent again instead of cancelling it
  ;['blackout', 'freeze'].forEach(function(type){
    const btn = $(type)
    let on = false
    holdBtn(btn, function(hold){ return hold ? { type: type, value: on, hold: type } : { type: type, value: on } }, type,
      function(){ if (type === 'blackout') buzz(25); on = !btn.classList.contains('on'); btn.classList.toggle('on', on) },
      function(){ btn.classList.toggle('on', !on) })
  })
  // beat-roll pads and the intensity kick: the , . / and I keys, same rule
  document.querySelectorAll('#rolls button').forEach(function(b){
    const r = Number(b.dataset.r)
    holdBtn(b, function(hold){ return hold ? { type: 'beatRoll', value: r, hold: 'roll:' + r } : { type: 'beatRoll', value: r } }, 'roll:' + r)
  })
  holdBtn($('inthit'), function(hold){ return hold ? { type: 'intensityHit', hold: 'int' } : { type: 'intensityHit' } }, 'int')
  $('vjhold').addEventListener('click', function(){ cmd({ type: 'vjHold', value: !this.classList.contains('on') }) })
  $('magic').addEventListener('click', function(){ buzz(25); cmd({ type: 'magicMap' }) })
  $('trbeat').addEventListener('click', function(){ cmd({ type: 'transitionBeatSync', value: !this.classList.contains('on') }) })
  $('impon').addEventListener('click', function(){ cmd({ type: 'impact', value: { on: !this.classList.contains('on') } }) })
  $('tap').addEventListener('click', function(){ cmd({ type: 'tap' }) })
  // two taps: the phone has no Annulla, and PANIC now sits in the thumb arc
  // PANIC turns into ANNULLA for 5 s, like the desktop toast: whoever pressed
  // it is away from the computer. The capture listener runs before arm()'s.
  const pb = $('panic')
  let undoUntil = 0, undoT = 0
  const endUndo = function(){ undoUntil = 0; clearTimeout(undoT); pb.classList.remove('undo'); pb.textContent = 'PANIC' }
  pb.addEventListener('click', function(ev){
    if (Date.now() >= undoUntil) return
    ev.stopImmediatePropagation()
    endUndo(); buzz(25)
    cmd({ type: 'panicUndo' }).then(poll)
  }, true)
  arm(pb, 'CONFERMA', function(){
    buzz(40)
    cmd({ type: 'panic' }).then(function(ok){
      poll()
      if (ok === false) return
      undoUntil = Date.now() + 5000; pb.classList.add('undo'); pb.textContent = 'ANNULLA'
      clearTimeout(undoT); undoT = setTimeout(endUndo, 5000)
    })
  })

  document.querySelectorAll('#bpmmode button').forEach(function(b){
    b.addEventListener('click', function(){ cmd({ type: 'bpmMode', value: b.dataset.m }).then(poll) })
  })
  $('bpmhalf').addEventListener('click', function(){ cmd({ type: 'bpmScale', value: 0.5 }).then(poll) })
  $('bpmdouble').addEventListener('click', function(){ cmd({ type: 'bpmScale', value: 2 }).then(poll) })
  // local.bpm moves at once: three fast taps were three sends of the same +1
  // (the poll that updates it comes back ~120 ms later)
  const nudge = function(d){
    if (!local.bpm) return
    local.bpm = Math.max(60, Math.min(300, Math.round(local.bpm) + d))
    setText($('bpm'), String(local.bpm))
    cmd({ type: 'bpmSet', value: local.bpm }).then(poll)
  }
  $('bpmminus').addEventListener('click', function(){ nudge(-1) })
  $('bpmplus').addEventListener('click', function(){ nudge(1) })

  $('scenesave').addEventListener('click', function(){ buzz(25); cmd({ type: 'saveScene' }).then(poll) })
  $('onlymine').addEventListener('click', function(){ cmd({ type: 'onlyMine', value: !this.classList.contains('on') }).then(poll) })

  $('palprev').addEventListener('click', function(){ cmd({ type: 'paletteStep', value: -1 }) })
  $('palnext').addEventListener('click', function(){ cmd({ type: 'paletteStep', value: 1 }) })
  $('cycon').addEventListener('click', function(){ cmd({ type: 'cycle', value: { enabled: !this.classList.contains('on') } }).then(poll) })
  $('cycbeat').addEventListener('click', function(){ cmd({ type: 'cycle', value: { beatSync: !this.classList.contains('on') } }).then(poll) })
  wireRange($('cycval'), 'cycval', function(v){
    return { type: 'cycle', value: $('cycbeat').classList.contains('on') ? { beatsPerSwitch: v } : { intervalMs: v * 1000 } }
  }, $('cycval_v'))

  document.querySelectorAll('#vdmode button').forEach(function(b){
    b.addEventListener('click', function(){ cmd({ type: 'videoDeck', value: { enabled: b.dataset.e === '1' } }).then(poll) })
  })
  const vb = $('vdbars')
  ;[1, 2, 4, 8, 16].forEach(function(n){ vb.appendChild(new Option(String(n), String(n))) })
  vb.addEventListener('change', function(){ cmd({ type: 'videoDeck', value: { barsPerClip: parseInt(vb.value, 10) } }) })

  // autovj: optimistic toggle, next poll confirms from state.vj
  $('autovj').addEventListener('click', function(){
    local.autovj = !local.autovj
    this.classList.toggle('on', local.autovj)
    cmd({ type: 'autovj', value: local.autovj })
  })

  arm($('unpair'), 'TOCCA ANCORA PER SCOLLEGARE', logout)
  arm($('postclear'), 'TOCCA ANCORA PER RIMUOVERE', function(){ cmd({ type: 'postClear' }) })

  wireRange($('master'), 'master', function(v){ return { type: 'brightness', value: v } })
  $('master').addEventListener('input', function(){ $('master_v').textContent = Math.round(this.value * 100) + '%' })
  wireRange($('xfade'), 'xfade', function(v){ return { type: 'crossfade', value: v } })
  relFader($('master'))
  relFader($('xfade'))
  wireRange($('mblur'), 'mblur', function(v){ return { type: 'motionBlur', value: v } }, $('mblur_v'))
  wireRange($('msoft'), 'msoft', function(v){ return { type: 'maskSoft', value: v } }, $('msoft_v'))
  wireRange($('intens'), 'intens', function(v){ return { type: 'intensity', value: v } }, $('intens_v'))
  wireRange($('presence'), 'presence', function(v){ return { type: 'presence', value: v } }, $('presence_v'))
  wireRange($('lboost'), 'lboost', function(v){ return { type: 'lineBoost', value: v } }, $('lboost_v'))
  wireRange($('camzoom'), 'camzoom', function(v){ return { type: 'camera', value: { zoom: v } } }, $('camzoom_v'))
  wireRange($('camrot'), 'camrot', function(v){ return { type: 'camera', value: { rotation: v } } }, $('camrot_v'))
  wireRange($('camtile'), 'camtile', function(v){ return { type: 'camera', value: { tile: v } } }, $('camtile_v'))
  wireRange($('campush'), 'campush', function(v){ return { type: 'camera', value: { push: v } } }, $('campush_v'))
  wireRange($('campanx'), 'campanx', function(v){ return { type: 'camera', value: { panX: v } } }, $('campanx_v'))
  wireRange($('campany'), 'campany', function(v){ return { type: 'camera', value: { panY: v } } }, $('campany_v'))
  $('camreset').addEventListener('click', function(){ cmd({ type: 'cameraReset' }) })
  wireRange($('impint'), 'impint', function(v){ return { type: 'impact', value: { intensity: v } } }, $('impint_v'))
  wireRange($('colspeed'), 'colspeed', function(v){ return { type: 'colorSpeed', value: v } }, $('colspeed_v'))
  wireRange($('sens'), 'sens', function(v){ return { type: 'sensitivity', value: v } }, $('sens_v'))
  wireRange($('trdur'), 'trdur', function(v){ return { type: 'transitionDuration', value: v } }, $('trdur_v'))
  GRADE_KEYS.forEach(function(k){
    wireRange($('g_' + k), 'g_' + k, function(v){ return { type: 'grade', value: { key: k, value: v } } }, $('gv_' + k))
  })

  // bottom tab bar — hidden tabs are display:none, no offscreen work
  // one document scroll for all tabs: from the bottom of LIVE, MIX opened mid-page
  const tabs = ['live', 'fx', 'mix', 'color', 'setup']
  const scrolls = {}
  let cur = 'live'
  tabs.forEach(function(t){
    $('tb_' + t).addEventListener('click', function(){
      scrolls[cur] = window.scrollY
      tabs.forEach(function(o){
        $('tab-' + o).hidden = o !== t
        $('tb_' + o).classList.toggle('on', o === t)
      })
      cur = t
      window.scrollTo(0, scrolls[t] || 0)
      // the FX tab fetches its thumbnails once visible; on the live stream no poll may come
      if (t === 'fx' && srvThumbsRev !== thumbsRev) refreshThumbs(srvThumbsRev)
      pollSoon()
    })
  })
}

wireStatic()
if (token) {
  // token may be stale from a previous session — boot() logs out on 401
  enter()
}
</script>
</body>
</html>`

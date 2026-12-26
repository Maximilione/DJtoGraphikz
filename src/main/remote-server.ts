import { app, BrowserWindow, ipcMain } from 'electron'
import { createServer, type IncomingMessage, type ServerResponse } from 'http'
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'crypto'
import { networkInterfaces } from 'os'
import { readFile } from 'fs/promises'
import { readFileSync, unlinkSync, writeFileSync } from 'fs'
import { basename, join } from 'path'
import { AUDIO_SOURCES } from '../engine/EffectParams'
import { encodeEvent, feedStalled, tokenFromRequest, type FeedMark } from '../shared/obsWire'
import { rateGate } from '../shared/rateGate'
// The phone's page (vanilla, no build step): one file, served as is. Catalogs are built at runtime from /defs.
import REMOTE_PAGE from './remote-page.html?raw'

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
// Anyone on the wifi can send requests without a code, and this process also
// carries audio, state and BLACK to the walls: a pipelined burst stopped it
// for seconds. Wide of real use (a phone on a fader, OBS loading the page) and
// per address, so nobody can shut the DJ's own phone out.
export const HTTP_MAX_REQUESTS_PER_S = 200
export const HTTP_MAX_CONNECTIONS = 32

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
export type SavedSession = { hash: string; ip: string; at: number }
/** A saved pairing covers a crash or a restart during the night, not the next gig in the same place */
export const SESSION_TTL_MS = 24 * 3600_000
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

  /** A new token for `ip`; past MAX_SESSIONS the oldest is dropped, a stale pairing of the same phone first */
  add(ip: string): string {
    const token = randomBytes(24).toString('hex')
    this.list.push({ hash: tokenHash(token), ip, at: Date.now(), sid: 's' + ++this.seq })
    if (this.list.length > MAX_SESSIONS) {
      // the new one is last: finding only that means no older pairing from this address
      const same = this.list.findIndex(s => s.ip === ip)
      const [old] = this.list.splice(same < this.list.length - 1 ? same : 0, 1)
      this.forget(old.hash, 'replaced')
    }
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

  /** Why `token` is no longer valid, if it once was; 'address': still paired, but not from `ip` */
  why(token: string, ip?: string): 'replaced' | 'reset' | 'address' | undefined {
    const h = tokenHash(token)
    for (const [t, r] of this.gone) if (safeEqual(h, t)) return r
    if (ip !== undefined && this.list.some(s => safeEqual(h, s.hash) && s.ip !== ip)) return 'address'
    return undefined
  }

  get count(): number { return this.list.length }

  clear(): void { for (const s of this.list) this.forget(s.hash, 'reset'); this.list = []; this.onChange() }

  /** What goes on disk: hashes, addresses and the time of the pairing, never a token */
  saved(): SavedSession[] { return this.list.map(s => ({ hash: s.hash, ip: s.ip, at: s.at })) }

  /**
   * Back from disk; anything malformed, expired or without a date (written
   * before pairings expired) is dropped, the newest MAX_SESSIONS kept
   */
  restore(raw: unknown, now = Date.now()): void {
    if (!Array.isArray(raw)) return
    this.list = raw
      .filter((s): s is SavedSession => !!s && typeof s.hash === 'string' && HASH_RE.test(s.hash) && typeof s.ip === 'string' && s.ip.length > 0 && s.ip.length < 64
        && typeof s.at === 'number' && Math.abs(now - s.at) < SESSION_TTL_MS)
      .slice(-MAX_SESSIONS)
      .map(s => ({ hash: s.hash, ip: s.ip, at: s.at, sid: 's' + ++this.seq }))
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
// The engine sends audio:data ~30 times a second whatever is on, black and
// freeze included: silence means the control window is hung or gone, the walls
// hold their last state and commands reach nobody. The phone says so, and
// nothing is refused: BLACK is still handed over. 5 s clears a heavy shader compile.
const CONSOLE_STOPPED_MS = 5000
let lastAudioAt = 0
const consoleStopped = () => Date.now() - lastAudioAt > CONSOLE_STOPPED_MS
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
// On disk in clear (0600), unlike the phones' hashes: the Remote window has to
// show it. It only reads the show (no file path, see outputArgs), and a new one at every start left the OBS
// source on a 401 after each restart. Never in the log.
let outputToken = randomBytes(24).toString('hex')
let outputTokenFile = ''
function saveOutputToken() {
  try { writeFileSync(outputTokenFile, outputToken, { mode: 0o600 }) }
  catch (e) {
    console.warn('[Remote] indirizzo OBS non salvato:', (e as Error).message)
    // a revoked token left on disk would be valid again at the next start
    try { unlinkSync(outputTokenFile) } catch { /* not there, or a read-only disk */ }
  }
}
/**
 * Per client: one queue, sent a slice at a time. A single write counts as
 * waiting until its last byte is out, so a large overlay on slow wifi looked
 * like a client that had stopped reading; slices show it moving.
 */
interface FeedClient {
  /** The show at connect: encoded one message at a time when its turn comes, out of the memory limit */
  replay: (() => Buffer)[]
  /** Messages that came after, in order, and their bytes */
  live: Buffer[]
  waiting: number
  /** What is left of the message going out, and the size of the slice the socket has */
  head: Buffer
  sending: number
  /** Bytes the socket took so far, and the last sign of reading (see feedStalled) */
  drained: number
  mark: FeedMark
  /** The last state skipped for lag: states leave only on a change, so nothing else would bring it back */
  pendingState: Buffer | null
}
const feedClients = new Map<ServerResponse, FeedClient>()
const FEED_SLICE = 64 * 1024
// Audio and state are "latest wins": a client this far behind gets the next
// frame instead of a backlog of stale ones it would then show late
const FEED_LAG_SKIP = 64 * 1024

/**
 * What a browser output may read of a message: the show without the paths of
 * this computer, which it cannot open anyway and which would cross the venue
 * wifi in clear. Always a copy: the Electron windows get the original. The
 * emptied fields keep their shape, the engine reads them.
 */
function outputArgs(channel: string, args: unknown[]): unknown[] {
  const msg = args[0]
  if (!msg || typeof msg !== 'object') return args
  if (channel === 'overlay:add') {
    const source = (msg as { source?: { path?: string; paths?: string[] } }).source
    if (!source?.path && !source?.paths) return args
    return [{ ...msg, source: { ...source, ...(source.path && { path: '' }), ...(source.paths && { paths: [] }) } }]
  }
  if (channel !== 'engine:state-update') return args
  const { customImagePaths, ...st } = msg as Record<string, unknown>
  void customImagePaths
  if (st.imgbeatImages) st.imgbeatImages = []
  if (st.meshModel) st.meshModel = { ...st.meshModel, path: '' }
  const deck = st.videoDeck as { clips?: Record<string, unknown>[] } | null | undefined
  if (Array.isArray(deck?.clips)) st.videoDeck = { ...deck, clips: deck.clips.map(({ frames, ...clip }) => { void frames; return { ...clip, path: clip.name } }) }
  return [st]
}

function feedPush(c: FeedClient, frame: Buffer) {
  c.live.push(frame)
  c.waiting += frame.length
}

/** Hands the socket the next slice; the one after leaves when this is out */
function feedPump(res: ServerResponse, c: FeedClient) {
  if (c.sending > 0 || feedClients.get(res) !== c) return   // busy, or the client was dropped meanwhile
  if (c.head.length === 0) {
    const replay = c.replay.shift()
    if (replay) c.head = replay()
    else {
      if (c.pendingState && c.waiting <= FEED_LAG_SKIP) { feedPush(c, c.pendingState); c.pendingState = null }
      const next = c.live.shift()
      if (!next) return
      c.waiting -= next.length
      c.head = next
    }
  }
  const slice = c.head.subarray(0, FEED_SLICE)
  c.head = c.head.subarray(slice.length)
  c.sending = slice.length
  res.write(slice, err => {
    if (err) return   // 'close' takes the client out
    c.drained += slice.length
    c.sending = 0
    feedPump(res, c)
  })
}

/**
 * The one way a frame reaches a feed client after the replay — live frames
 * and heartbeat alike, so all of them count against the same limits.
 * @param state the frame is an engine state: it replaces the one skipped before it
 */
function feedWrite(res: ServerResponse, frame: Buffer, droppable = false, state = false): void {
  const c = feedClients.get(res)
  if (!c) return
  const backlog = c.waiting + c.sending
  if (feedStalled(c.mark, c.drained, backlog, Date.now())) {
    console.warn(`[Remote] feed OBS: client fermo con ${(backlog + c.head.length) >> 10} kB in coda, chiuso`)
    feedClients.delete(res)
    res.destroy()
    return
  }
  const lagging = c.replay.length > 0 || backlog + c.head.length > FEED_LAG_SKIP
  if (state) c.pendingState = droppable && lagging ? frame : null
  if (droppable && lagging) return
  feedPush(c, frame)   // overlays, slice, resolution: never skipped
  feedPump(res, c)
}

/** Same signature as `broadcastOutputs` in index.ts: the browsers are outputs too. */
export function publishOutput(channel: string, ...args: unknown[]) {
  if (feedClients.size === 0) return
  const frame = Buffer.from(encodeEvent(channel, outputArgs(channel, args)))
  // A state carrying the ISF images is never skipped: App sends them only when
  // they change, so the next frame would not bring them back
  const state = channel === 'engine:state-update'
  const droppable = channel === 'audio:data' || (state && !(args[0] as { customImages?: unknown } | null | undefined)?.customImages)
  for (const res of feedClients.keys()) feedWrite(res, frame, droppable, state)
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
  return { engine: engineState(), looksRev, thumbsRev, defsRev, audio: lastAudio, vj: lastVj, seq: lastSeq, ext: lastExt, stopped: consoleStopped() }
}
const audioFrame = () => `event: audio\ndata: ${JSON.stringify({ ...(lastAudio ?? { bpm: 0, energy: 0, beatPulse: 0 }), beats, stopped: consoleStopped() })}\n\n`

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

// Virtual adapters go last, never away: bridge100 is the Mac's Internet Sharing, and the phone may be on it
const VIRTUAL_IF = /^(vEthernet|VirtualBox|VMware|vmnet|vboxnet|docker|veth|br-|virbr|bridge|utun|tun|tap|wg|tailscale|zt|awdl|llw)/i
/**
 * This computer's IPv4 addresses, the likeliest for a phone on the wifi first.
 * 169.254.x is the link-local of a Mac wired to the CDJs (Pro DJ Link): the
 * phone is not there, so it closes the list. Pure: check-pairing.mjs.
 */
export function lanIps(ifs: ReturnType<typeof networkInterfaces>): string[] {
  const found: { ip: string; rank: number }[] = []
  for (const [name, addrs] of Object.entries(ifs)) {
    for (const a of addrs ?? []) {
      if (a.family !== 'IPv4' || a.internal) continue
      found.push({ ip: a.address, rank: a.address.startsWith('169.254.') ? 2 : VIRTUAL_IF.test(name) ? 1 : 0 })
    }
  }
  return found.length ? found.sort((x, y) => x.rank - y.rank).map(f => f.ip) : ['127.0.0.1']
}
const lanIp = () => lanIps(networkInterfaces())[0]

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
  json(res, 401, { error: 'unauthorized', reason: sessions.why(bearer(req), req.socket.remoteAddress ?? '') })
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
  lastAudioAt = Date.now()
  sessionsFile = join(app.getPath('userData'), 'remote-sessions.json')
  try { sessions.restore(JSON.parse(readFileSync(sessionsFile, 'utf8'))) } catch { /* first run or unreadable: no phones */ }
  outputTokenFile = join(app.getPath('userData'), 'obs-token')
  let saved = ''
  try { saved = readFileSync(outputTokenFile, 'utf8').trim() } catch { /* first run or unreadable: the new one is written */ }
  if (/^[0-9a-f]{48}$/.test(saved)) outputToken = saved
  else saveOutputToken()

  // The handler is async: a throw in it was an unhandledRejection in main and
  // a client (OBS) left hanging. One catch here closes the request instead.
  const server = createServer((req, res) => {
    handle(req, res).catch(err => {
      console.error('[Remote] handler:', (err as Error)?.message)
      try { if (!res.headersSent) res.writeHead(500) } catch { /* socket gone */ }
      res.end()
    })
  })
  // An idle connection goes after 30 s; /live writes every second and /events every 15
  server.timeout = 30_000
  const peers = new Map<string, { open: number; gate: (now: number) => boolean }>()
  server.on('connection', socket => {
    const addr = socket.remoteAddress ?? ''
    // Kept after the last connection closes, or reconnecting would reset the count
    if (peers.size >= MAX_PAIR_CLIENTS) for (const [a, p] of peers) if (p.open === 0) peers.delete(a)
    let peer = peers.get(addr)
    if (!peer) peers.set(addr, peer = { open: 0, gate: rateGate(HTTP_MAX_REQUESTS_PER_S) })
    if (peer.open >= HTTP_MAX_CONNECTIONS) { socket.destroy(); return }
    peer.open++
    socket.on('close', () => { peer.open-- })
  })

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    // The rest of a pipelined block is still parsed after its socket is destroyed
    if (req.socket.destroyed) return
    if (peers.get(req.socket.remoteAddress ?? '')?.gate(performance.now()) === false) { req.socket.destroy(); return }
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
      const c: FeedClient = {
        replay: [], live: [], waiting: 0, sending: 0, drained: 0, pendingState: null,
        head: Buffer.from(': djtographikz output feed\n\n'), mark: { drained: 0, at: Date.now() },
      }
      replayOutput((channel, ...args) => { c.replay.push(() => Buffer.from(encodeEvent(channel, outputArgs(channel, args)))) })
      res.on('close', () => feedClients.delete(res))
      res.on('error', () => feedClients.delete(res))
      feedClients.set(res, c)
      feedPump(res, c)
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
      if (!sessions.has(token, ip)) { json(res, 401, { error: 'unauthorized', reason: sessions.why(token, ip) }); return }
      // A phone reconnecting after a wifi drop may leave its old stream half-open: oldest out,
      // its own first, or one phone on bad wifi cut the healthy stream of another
      if (liveClients.size >= LIVE_MAX) {
        const old = [...liveClients].find(([, c]) => c.token === token)?.[0] ?? liveClients.keys().next().value!
        liveClients.delete(old); old.destroy()
      }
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

  // Port may be taken (second instance, other apps) or reserved by Windows
  // (Hyper-V, WSL, Docker: EACCES) — walk forward a few.
  // One permanent 'error' listener: a `once` per attempt was consumed by the
  // first EADDRINUSE, and any error after that (a socket dying mid-set) had no
  // listener left, which in Node is an uncaught exception.
  let tryPort = BASE_PORT
  server.on('error', (err: NodeJS.ErrnoException) => {
    if ((err.code === 'EADDRINUSE' || err.code === 'EACCES') && !server.listening && tryPort < BASE_PORT + 10) server.listen(++tryPort, '0.0.0.0')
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
  const heartbeat = setInterval(() => { for (const res of feedClients.keys()) feedWrite(res, Buffer.from(': ping\n\n')) }, 15_000)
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
      lastAudioAt = Date.now()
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

  ipcMain.handle('remote:info', () => {
    // A QR towards a server that never started sent the operator looking at the wifi
    if (!server.listening) throw new Error(`server non avviato, nessuna porta libera tra ${BASE_PORT} e ${BASE_PORT + 10}`)
    const urls = lanIps(networkInterfaces()).map(ip => `http://${ip}:${port}/`)
    return {
      url: urls[0],
      urls,
      code: pairingCode,
      obsUrl: `${urls[0]}output?token=${outputToken}`,
      phones: sessions.count,
    }
  })

  // Invalidate all sessions and rotate the pairing code and the output token
  ipcMain.handle('remote:reset', () => {
    sessions.clear()
    pairingCode = newPairingCode()
    pairGuard.forgive()
    outputToken = randomBytes(24).toString('hex')
    saveOutputToken()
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


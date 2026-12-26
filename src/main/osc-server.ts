import { app, ipcMain, type BrowserWindow } from 'electron'
import { createSocket, type Socket } from 'dgram'
import { mkdirSync, readFileSync, writeFileSync } from 'fs'
import { homedir } from 'os'
import { isIPv4 } from 'net'
import { join } from 'path'
import { getRemoteDefs, getLastEngineState } from './remote-server'

// OSC input: TouchOSC (or any OSC controller) on the LAN drives the engine.
// Zero deps — Node dgram + a minimal OSC 1.0 parser. Commands ride the same
// 'remote:cmd' channel as the phone remote, so App.tsx needs no changes.
//
// Plain OSC over UDP has no auth: one packet from any host on the LAN drives
// the wall, pairing code or not. So the listener is OFF until the user turns
// it on in the Remote window, and the setting can carry a list of the only
// sender addresses to accept. The setting lives in main (~/.djtographikz/osc.json):
// a network listener must not depend on what a renderer has in localStorage.

const BASE_PORT = 9700
const THROTTLE_MS = 33 // faders flood 100+/s — per-address throttle, latest wins
/**
 * Commands a second to the renderer, all addresses together. The per-address
 * throttle alone was walked around by spreading a flood over many addresses.
 * Ten faders moving at once are 300/s; what does not fit waits, latest value
 * per address, and goes out in the next second.
 */
export const OSC_MAX_EMITS_PER_S = 300
/** Datagrams a second before parsing, and messages in one bundle: a flood must not keep main busy decoding */
export const OSC_MAX_PACKETS_PER_S = 2000
const MAX_BUNDLE_MESSAGES = 256
/** The look bank has 16 slots, a sequence bank well under 64: /djg/look/123456 is nobody's button */
const MAX_LOOK = 16
const MAX_SEQ = 64

type OscArg = number | string

// ---- minimal OSC 1.0 parser ----

// Null-terminated ASCII string padded to a 4-byte boundary. Returns [value, nextOffset].
function readOscString(buf: Buffer, off: number): [string, number] | null {
  if (off >= buf.length) return null
  const end = buf.indexOf(0, off)
  if (end === -1) return null
  return [buf.toString('ascii', off, end), (end + 4) & ~3]
}

function parseMessage(buf: Buffer): { addr: string; args: OscArg[] } | null {
  const a = readOscString(buf, 0)
  if (!a || !a[0].startsWith('/')) return null
  const addr = a[0]
  const t = readOscString(buf, a[1])
  if (!t || !t[0].startsWith(',')) return { addr, args: [] } // tagless (legacy senders)
  let off = t[1]
  const args: OscArg[] = []
  for (const tag of t[0].slice(1)) {
    if (tag === 'f') {
      if (off + 4 > buf.length) return null
      args.push(buf.readFloatBE(off)); off += 4
    } else if (tag === 'i') {
      if (off + 4 > buf.length) return null
      args.push(buf.readInt32BE(off)); off += 4
    } else if (tag === 's') {
      const s = readOscString(buf, off)
      if (!s) return null
      args.push(s[0]); off = s[1]
    } else if (tag === 'T') { args.push(1) }
    else if (tag === 'F') { args.push(0) }
    else if (tag === 'd') {   // double: Max, Open Stage Control
      if (off + 8 > buf.length) return null
      args.push(buf.readDoubleBE(off)); off += 8
    } else if (tag === 'h') {   // int64
      if (off + 8 > buf.length) return null
      args.push(Number(buf.readBigInt64BE(off))); off += 8
    } else if (tag === 'N' || tag === 'I') { args.push(0) }   // nil / impulse: no payload
    else return null // unknown tag — can't skip its payload safely, drop
  }
  return { addr, args }
}

// #bundle unpacking is trivial (timetag ignored — we act immediately)
function unpackPackets(buf: Buffer, out: Buffer[], depth = 0): void {
  if (depth > 4 || out.length >= MAX_BUNDLE_MESSAGES) return
  if (buf.length >= 16 && buf.toString('ascii', 0, 8) === '#bundle\0') {
    let off = 16 // 8 name + 8 timetag
    while (off + 4 <= buf.length) {
      const size = buf.readInt32BE(off); off += 4
      if (size <= 0 || off + size > buf.length) return
      unpackPackets(buf.subarray(off, off + size), out, depth + 1)
      off += size
    }
  } else {
    out.push(buf)
  }
}

// ---- address → remote:cmd mapping ----

// remote-server caches the catalogs/state the renderer pushes — reuse them
function effectIdByIndex(n: number): string | null {
  const defs = getRemoteDefs() as { effects?: { id?: unknown }[] } | null
  const id = defs?.effects?.[n - 1]?.id
  return typeof id === 'string' ? id : null
}

// A finite set of ids: they are throttle keys too, see onMessage
function isPostId(id: string): boolean {
  const defs = getRemoteDefs() as { posts?: { id?: unknown }[] } | null
  return !!defs?.posts?.some(p => p.id === id)
}

function paramDefByKey(key: string): { key: string; min: number; max: number } | null {
  const st = getLastEngineState() as { paramDefs?: { key?: unknown; min?: unknown; max?: unknown }[] } | null
  // ISF bool and long inputs live under `NAME_f` (IsfLoader): the controller may know them by NAME
  const d = st?.paramDefs?.find(p => p.key === key) ?? st?.paramDefs?.find(p => p.key === `${key}_f`)
  return d && typeof d.key === 'string' && typeof d.min === 'number' && typeof d.max === 'number'
    ? { key: d.key, min: d.min, max: d.max }
    : null
}

// Grade sliders arrive 0..1 — scale to each key's engine range
const GRADE_SCALE: Record<string, (v: number) => number> = {
  exposure: v => v * 2,       // 0..2
  contrast: v => v * 2,       // 0..2
  saturation: v => v * 2,     // 0..2
  lift: v => v - 0.5,         // -0.5..0.5
  vignette: v => v,           // 0..1
}

export function toCmd(addr: string, args: OscArg[]): Record<string, unknown> | null {
  const f = typeof args[0] === 'number' ? args[0] : null
  const s = typeof args[0] === 'string' ? args[0] : null
  const on = f !== null && f > 0.5 // TouchOSC buttons send 1/0 floats
  // Momentary: a TouchOSC button sends 1 on press and 0 on release, and two
  // taps per press made the tap tempo nonsense. A bare message (no args, a
  // Companion button or a cue) counts as one press.
  const press = args.length === 0 || on

  switch (addr) {
    case '/djg/brightness': return f === null ? null : { type: 'brightness', value: f }
    case '/djg/crossfade': return f === null ? null : { type: 'crossfade', value: f }
    case '/djg/motionblur': return f === null ? null : { type: 'motionBlur', value: f }
    case '/djg/intensity': return f === null ? null : { type: 'intensity', value: f }
    case '/djg/presence': return f === null ? null : { type: 'presence', value: f }
    case '/djg/lineboost': return f === null ? null : { type: 'lineBoost', value: f }
    case '/djg/cam/zoom': return f === null ? null : { type: 'camera', value: { zoom: f } }
    case '/djg/cam/rotation': return f === null ? null : { type: 'camera', value: { rotation: f } }
    case '/djg/cam/panx': return f === null ? null : { type: 'camera', value: { panX: f } }
    case '/djg/cam/pany': return f === null ? null : { type: 'camera', value: { panY: f } }
    case '/djg/cam/tile': return f === null ? null : { type: 'camera', value: { tile: f } }
    case '/djg/cam/push': return f === null ? null : { type: 'camera', value: { push: f } }
    case '/djg/cam/reset': return press ? { type: 'cameraReset' } : null
    case '/djg/blackout': return f === null ? null : { type: 'blackout', value: on }
    case '/djg/freeze': return f === null ? null : { type: 'freeze', value: on }
    case '/djg/autovj': return f === null ? null : { type: 'autovj', value: on }
    case '/djg/seq/next': return press ? { type: 'seqNext' } : null
    case '/djg/seq/prev': return press ? { type: 'seqPrev' } : null
    case '/djg/seq/stop': return press ? { type: 'seqStop' } : null
    case '/djg/tap': return press ? { type: 'tap' } : null
    case '/djg/panic': return press ? { type: 'panic' } : null
    case '/djg/bpm/half': return press ? { type: 'bpmScale', value: 0.5 } : null
    case '/djg/bpm/double': return press ? { type: 'bpmScale', value: 2 } : null
    case '/djg/bpm/set': return f === null ? null : { type: 'bpmSet', value: f }
    case '/djg/palette/next': return press ? { type: 'paletteStep', value: 1 } : null
    case '/djg/palette/prev': return press ? { type: 'paletteStep', value: -1 } : null
    case '/djg/cycle': return f === null ? null : { type: 'cycle', value: { enabled: on } }
    case '/djg/effect': return s === null ? null : { type: 'effect', value: s }
    case '/djg/post': return s === null || !isPostId(s) ? null : { type: 'post', value: s }
  }

  let m = addr.match(/^\/djg\/effect\/([1-9]\d*)$/)
  if (m) {
    if (!press) return null // momentary: act on press, ignore release
    const id = effectIdByIndex(parseInt(m[1], 10))
    return id === null ? null : { type: 'effect', value: id }
  }

  m = addr.match(/^\/djg\/seq\/start\/([1-9]\d*)$/)
  if (m) return press && +m[1] <= MAX_SEQ ? { type: 'seqStart', value: parseInt(m[1], 10) - 1 } : null

  m = addr.match(/^\/djg\/look\/([1-9]\d*)$/)
  if (m) return press && +m[1] <= MAX_LOOK ? { type: 'look', value: parseInt(m[1], 10) - 1 } : null

  m = addr.match(/^\/djg\/grade\/(exposure|contrast|saturation|lift|vignette)$/)
  if (m) return f === null ? null : { type: 'grade', value: { key: m[1], value: GRADE_SCALE[m[1]](f) } }

  m = addr.match(/^\/djg\/param\/([\w-]+)$/)
  if (m) {
    if (f === null) return null
    const d = paramDefByKey(m[1])
    // engine expects the def's min..max — OSC sends 0..1; drop if def unknown
    return d === null ? null : { type: 'param', value: { key: d.key, value: d.min + f * (d.max - d.min) } }
  }

  return null
}

// ---- setting ----

const SETTINGS_DIR = join(homedir(), '.djtographikz')
const SETTINGS_FILE = join(SETTINGS_DIR, 'osc.json')

/** What 'osc:get' / 'osc:set' return. `port` is 0 while not listening. */
export type OscInfo = { enabled: boolean; allow: string; port: number }

/**
 * IPv4 addresses separated by commas, semicolons or spaces. '' = any sender,
 * so a list with even one entry that is not an address throws: dropping it
 * used to turn a typo into an open door.
 */
function cleanAllow(v: string): string {
  const list = v.split(/[\s,;]+/).filter(Boolean)
  const bad = list.find(a => !isIPv4(a))
  if (bad !== undefined) throw new Error(`"${bad}" non è un indirizzo IPv4`)
  return list.slice(0, 32).join(', ')
}

function loadSetting(): { enabled: boolean; allow: string } {
  try {
    const j = JSON.parse(readFileSync(SETTINGS_FILE, 'utf-8'))
    return { allow: cleanAllow(j?.allow ?? ''), enabled: j?.enabled === true }
  } catch { return { enabled: false, allow: '' } }   // no file yet, unreadable, or a list edited by hand into something else: off
}

// ---- throttle ----

/** True for the first `max` calls of each second, false for the rest */
export function rateGate(max: number): (now: number) => boolean {
  let winStart = -Infinity
  let n = 0
  return now => {
    if (now - winStart >= 1000) { winStart = now; n = 0 }
    return ++n <= max
  }
}

/**
 * Per-address throttle: at most one command every THROTTLE_MS, and a trailing
 * flush keeps the final fader value (the release position must never be
 * dropped). Over that, OSC_MAX_EMITS_PER_S for all addresses together: a
 * command past the budget is held like a throttled one, not lost.
 * Pure but for the clock: scripts/check-net.mjs drives it. Monotonic, not
 * Date.now(): the system time set back an hour held every command for that hour.
 */
export function createThrottle(emit: (cmd: unknown) => void) {
  const lastSent = new Map<string, number>()
  const trailing = new Map<string, { cmd: unknown }>()
  let winStart = -Infinity
  let winCount = 0
  /** Takes a slot of this second's budget and returns 0, or the ms until the next second */
  const slot = (now: number): number => {
    if (now - winStart >= 1000) { winStart = now; winCount = 0 }
    if (winCount < OSC_MAX_EMITS_PER_S) { winCount++; return 0 }
    return winStart + 1000 - now
  }
  const flush = (addr: string, entry: { cmd: unknown }) => {
    const now = performance.now()
    const wait = slot(now)
    if (wait > 0) { setTimeout(flush, wait, addr, entry); return }
    trailing.delete(addr)
    lastSent.set(addr, now)
    emit(entry.cmd)
  }
  const send = (addr: string, cmd: unknown) => {
    const pending = trailing.get(addr)
    if (pending) { pending.cmd = cmd; return } // flush already scheduled — latest wins
    const now = performance.now()
    let wait = THROTTLE_MS - (now - (lastSent.get(addr) ?? -Infinity))
    if (wait <= 0) wait = slot(now)
    if (wait <= 0) {
      // an entry older than the throttle says nothing any more: keep the map small
      if (lastSent.size > 256) for (const [k, t] of lastSent) if (now - t > THROTTLE_MS) lastSent.delete(k)
      lastSent.set(addr, now)
      emit(cmd)
    } else {
      const entry = { cmd }
      trailing.set(addr, entry)
      setTimeout(flush, wait, addr, entry)
    }
  }
  return Object.assign(send, { size: () => lastSent.size + trailing.size })
}

// ---- server ----

export function setupOscServer(controlWindow: BrowserWindow): void {
  const setting = loadSetting()
  let allowed = new Set(setting.allow ? setting.allow.split(', ') : [])
  // also called from the trailing-flush timer: a renderer mid-reload must not
  // turn into an uncaughtException
  const emit = (cmd: unknown) => {
    if (controlWindow.isDestroyed() || controlWindow.webContents.isDestroyed()) return
    try { controlWindow.webContents.send('remote:cmd', { ...(cmd as Record<string, unknown>), source: 'osc' }) }
    catch { /* reload: the next message gets through */ }
  }

  const send = createThrottle(emit)

  const gate = rateGate(OSC_MAX_PACKETS_PER_S)
  const onMessage = (msg: Buffer, rinfo: { address: string }) => {
    if (allowed.size > 0 && !allowed.has(rinfo.address)) return
    if (!gate(performance.now())) return
    const packets: Buffer[] = []
    unpackPackets(msg, packets)
    for (const b of packets) {
      try {
        const parsed = parseMessage(b)
        if (!parsed) continue // malformed → drop silently
        const cmd = toCmd(parsed.addr, parsed.args)
        // a post is a toggle and its id is in the argument: keyed on the address
        // alone, the ones in the middle of a cue were overwritten and lost
        if (cmd) send(cmd.type === 'post' ? `${parsed.addr}/${cmd.value}` : parsed.addr, cmd)
      } catch { /* malformed → drop silently */ }
    }
  }

  let socket: Socket | null = null
  let boundPort = 0
  // Bumped by every start and stop: a bind still walking the ports when the
  // switch goes off (or off and on again) must not leave a socket behind.
  let run = 0

  // Port may be taken — walk forward like remote-server does. dgram sockets
  // aren't reusable after a bind error, so each attempt gets a fresh one.
  // Resolves once listening, or once it is clear it will not.
  const start = (): Promise<void> => new Promise(resolve => {
    const mine = ++run
    const tryBind = (p: number) => {
      const s = createSocket('udp4')
      s.on('message', onMessage)
      s.once('error', (err: NodeJS.ErrnoException) => {
        try { s.close() } catch { /* already closed */ }
        if (mine !== run) { resolve(); return }
        if (err.code === 'EADDRINUSE' && p < BASE_PORT + 10) tryBind(p + 1)
        else { console.error('[OSC] server failed:', err.message); resolve() }
      })
      s.bind(p, '0.0.0.0', () => {
        if (mine !== run) { try { s.close() } catch { /* already closed */ } resolve(); return }
        socket = s
        boundPort = p
        // bound: the bind-time handler above would close the socket and walk
        // to the next port on any later error; from here errors are only logged
        s.removeAllListeners('error')
        s.on('error', (err: Error) => console.error('[OSC] socket error:', err.message))
        console.log(`[OSC] listening on :${p} (UDP, unauthenticated, ${allowed.size ? `${allowed.size} allowed sender(s)` : 'any sender on the LAN'})`)
        resolve()
      })
    }
    tryBind(BASE_PORT)
  })

  const stop = () => {
    run++
    if (!socket) return
    try { socket.close() } catch { /* already closed */ }
    socket = null
    boundPort = 0
    console.log('[OSC] stopped')
  }

  const info = (): OscInfo => ({ ...setting, port: boundPort })

  ipcMain.handle('osc:get', info)
  ipcMain.handle('osc:set', async (_e, next: { enabled?: unknown; allow?: unknown }) => {
    if (typeof next?.allow === 'string') {
      setting.allow = cleanAllow(next.allow)
      allowed = new Set(setting.allow ? setting.allow.split(', ') : [])
    }
    if (typeof next?.enabled === 'boolean' && next.enabled !== setting.enabled) {
      setting.enabled = next.enabled
      if (setting.enabled) await start(); else stop()
    }
    try {
      mkdirSync(SETTINGS_DIR, { recursive: true })
      writeFileSync(SETTINGS_FILE, JSON.stringify(setting))
    } catch (err) { console.error('[OSC] setting not saved:', (err as Error).message) }
    return info()
  })

  if (setting.enabled) void start()

  // will-quit: a quit the user cancels from the control window's close dialog must keep OSC alive
  app.on('will-quit', stop)
}

import { app, ipcMain } from 'electron'
import { createSocket, type Socket } from 'dgram'
import { isIP } from 'net'
import { lookup } from 'dns'
import { networkInterfaces } from 'os'
import { SACN_PORT, sacnMulticast, sacnPacket } from './sacn'

// ArtNet output: plain UDP on :6454, no native addon needed. The renderer
// builds the channel values (audio-reactive) and sends them over IPC at
// ~30Hz; here we just wrap them in ArtDMX packets.

const ARTNET_PORT = 6454
const HEADER = Buffer.from('Art-Net\0', 'ascii')
const OP_DMX = 0x5000
const OP_POLL = 0x2000
const PROT_VER = 14

let socket: Socket | null = null

/**
 * One sequence per universe, as both protocols ask: a receiver orders the
 * packets of each universe by it. With one counter for everything, universe 5
 * of a 59-universe panel saw 5, 64, 123: the jumps it is told to read as loss
 * or reordering. ArtNet runs 1..255 (0 means "no sequence"), sACN 0..255.
 */
const artSeq = new Map<number, number>()
const sacnSeq = new Map<number, number>()
export function nextSeq(seqs: Map<number, number>, universe: number, artnet: boolean): number {
  const prev = seqs.get(universe)
  const n = artnet ? (prev ?? 0) % 255 + 1 : ((prev ?? -1) + 1) & 255
  seqs.set(universe, n)
  return n
}

function ensureSocket(): Socket {
  if (socket) return socket
  const s = socket = createSocket('udp4')
  s.on('error', (e: NodeJS.ErrnoException) => {
    console.error('[ArtNet] socket error:', e.message)
    // A failed bind leaves a socket that can never send: close it, the next
    // frame makes a new one. Send errors are not that — a UDP send failing
    // says nothing about the socket, and recreating it per error would thrash.
    if (e.syscall === 'bind') { try { s.close() } catch { /* already closed */ } }
  })
  // Closed by anyone (the bind above, an interface gone after sleep): forget
  // it, so the next frame at 30 Hz recreates it instead of every send failing
  // until the app is restarted, with the lights and the LED wall dark.
  s.on('close', () => { if (socket === s) { socket = null; mcastOn = '' } })
  s.bind(() => s.setBroadcast(true))
  return s
}

/**
 * The interface the operator picked for the lights, by name ('en7'): its
 * address (for multicast) and its directed broadcast. 255.255.255.255 and a
 * multicast group both leave from the default route only — on a laptop with
 * the venue wifi up, that is the wifi, and the node on the ethernet dongle
 * hears nothing. '' or a name that is not there (dongle unplugged, a venue
 * profile from another machine) → null: everything goes out as it always did.
 */
type IfTable = ReturnType<typeof networkInterfaces>
export function ifaceOut(name: unknown, all: IfTable = networkInterfaces()): { address: string; broadcast: string } | null {
  if (typeof name !== 'string' || !name || !Object.hasOwn(all, name)) return null
  const a = all[name]?.find(i => i.family === 'IPv4' && !i.internal)
  if (!a) return null
  const ip = a.address.split('.').map(Number)
  const mask = a.netmask.split('.').map(Number)
  return { address: a.address, broadcast: ip.map((o, i) => (o | (~mask[i] & 255))).join('.') }
}
// getifaddrs 60 times a second for an answer that changes when a cable does
let ifaceCache: { name: unknown; at: number; out: ReturnType<typeof ifaceOut> } = { name: '', at: 0, out: null }
function ifaceOutCached(name: unknown): ReturnType<typeof ifaceOut> {
  const now = performance.now()   // monotonic: the system time can be set back
  if (ifaceCache.name !== name || now - ifaceCache.at > 2000) ifaceCache = { name, at: now, out: ifaceOut(name) }
  return ifaceCache.out
}

/** Which interface multicast leaves from; '' = the system's choice. Set only when it changes. */
let mcastOn = ''
function useMulticastIface(sock: Socket, address: string): void {
  if (address === mcastOn) return
  // throws until the socket is bound (first frames): not recorded, so the next frame tries again
  try { sock.setMulticastInterface(address || '0.0.0.0'); mcastOn = address } catch { /* next frame */ }
}

/**
 * The host field is free text: with a name ('nodo.local') every sock.send
 * ran getaddrinfo in the libuv threadpool — hundreds of lookups a second at
 * 30-60fps × N universes, jitter included. Resolve once, refresh every 30s;
 * until the first answer the frame is skipped. A literal IP passes through.
 *
 * The entry is written before the lookup starts, answer or not: a name that
 * does not resolve (typo, node off, no DNS in the venue) used to have no entry
 * and so a new lookup at every frame, which is the flood this cache is for.
 * A failed name is tried again every few seconds.
 */
type Lookup = (host: string, opts: { family: 4 }, cb: (err: Error | null, ip?: string) => void) => void
const resolved = new Map<string, { ip: string | null; at: number }>()
export const RESOLVE_TTL_MS = 30_000
export const RESOLVE_RETRY_MS = 3_000
export function hostIp(h: string, now = performance.now(), look: Lookup = lookup as Lookup): string | null {
  if (!h || isIP(h)) return h
  let r = resolved.get(h)
  if (!r || now - r.at > (r.ip === null ? RESOLVE_RETRY_MS : RESOLVE_TTL_MS)) {
    if (!r) {
      if (resolved.size >= 64) resolved.clear()   // a field retyped all night: start over
      resolved.set(h, r = { ip: null, at: now })
    }
    r.at = now   // one lookup in flight, not one per frame
    const entry = r
    look(h, { family: 4 }, (err, ip) => { if (!err && ip) entry.ip = ip })   // a failed refresh keeps the last good address
  }
  return r.ip
}

/** values from IPC: a Uint8Array (pixel map) or a number[] (DMX panel), both to bytes */
function toBytes(values: Uint8Array | number[]): Uint8Array {
  return values instanceof Uint8Array ? values : Uint8Array.from(values, v => Math.max(0, Math.min(255, v | 0)))
}

/** ArtDMX packet: header + opcode + protver + seq + physical + universe + length + data */
function artDmxPacket(universe: number, data: Uint8Array): Buffer {
  universe &= 0x7fff
  const len = Math.min(512, Math.max(2, data.length + (data.length % 2))) // even, 2..512
  const buf = Buffer.alloc(18 + len)
  HEADER.copy(buf, 0)
  buf.writeUInt16LE(OP_DMX, 8)
  buf.writeUInt16BE(PROT_VER, 10)
  buf.writeUInt8(nextSeq(artSeq, universe, true), 12)
  buf.writeUInt8(0, 13)                      // physical
  buf.writeUInt16LE(universe, 14)            // SubUni + Net
  buf.writeUInt16BE(len, 16)
  buf.set(data.subarray(0, Math.min(len, data.length)), 18)
  return buf
}

/** ArtPoll: a legal packet that moves no channel, for the soundcheck probe */
function artPollPacket(): Buffer {
  const buf = Buffer.alloc(14)
  HEADER.copy(buf, 0)
  buf.writeUInt16LE(OP_POLL, 8)
  buf.writeUInt16BE(PROT_VER, 10)
  return buf
}

/**
 * Where frames went and when, so that closing the app can leave it dark: a node
 * holds the last packet it got, and the PARs stayed lit after the show.
 */
const lastSent = new Map<string, { artnet: boolean; universe: number; to: string; length: number; at: number }>()
const QUIT_RECENT_MS = 3000
const QUIT_CAP_MS = 200

function sendUniverse(artnet: boolean, universe: number, data: Uint8Array, to: string, done?: () => void): void {
  const pkt = artnet ? artDmxPacket(universe, data) : sacnPacket(universe, data, nextSeq(sacnSeq, universe & 0xffff, false))
  const port = artnet ? ARTNET_PORT : SACN_PORT
  if (done) ensureSocket().send(pkt, port, to, done)
  else ensureSocket().send(pkt, port, to)
  lastSent.set(`${port} ${to} ${universe}`, { artnet, universe, to, length: data.length, at: performance.now() })
}

/**
 * One zero frame to every universe fed in the last seconds, then `done`: when
 * they have all left, or after a short cap. One silent for longer is not ours
 * any more, another console may have taken it. False = nothing to turn off.
 */
function blackoutOnQuit(done: () => void): boolean {
  const live = [...lastSent.values()].filter(d => performance.now() - d.at < QUIT_RECENT_MS)
  lastSent.clear()
  if (!live.length) return false
  let left = live.length
  const cap = setTimeout(done, QUIT_CAP_MS)
  const one = () => { if (--left === 0) { clearTimeout(cap); done() } }
  for (const d of live) {
    try { sendUniverse(d.artnet, d.universe, new Uint8Array(d.length), d.to, one) } catch { one() }
  }
  return true
}

export function setupArtnet() {
  // will-quit, not before-quit: that one can still be cancelled. By now the
  // windows are gone, so no lit frame can follow the zeros.
  let quitAsked = false
  app.on('will-quit', e => {
    if (quitAsked) return
    quitAsked = true
    // setImmediate: never from inside this very event, where the quit would be lost
    if (blackoutOnQuit(() => setImmediate(() => app.quit()))) e.preventDefault()
  })

  // Pixel map (I6): several universes a frame, ArtNet or sACN.
  // {host, protocol, iface, frames: [{universe, values}]}
  ipcMain.on('pixelmap:frame', (_e, msg: { host?: string; protocol?: 'artnet' | 'sacn'; iface?: string; frames?: { universe: number; values: number[] | Uint8Array }[] }) => {
    const frames = msg?.frames
    if (!Array.isArray(frames) || frames.length === 0) return
    const sock = ensureSocket()
    const host = hostIp(typeof msg.host === 'string' && msg.host.trim() ? msg.host.trim() : '')
    if (host === null) return   // name not resolved yet: this frame is skipped
    const out = host ? null : ifaceOutCached(msg.iface)   // a unicast host is routed by the system
    if (!host && msg.protocol !== 'artnet') useMulticastIface(sock, out?.address ?? '')
    for (const f of frames) {
      const v = f?.values
      if (!(v instanceof Uint8Array || Array.isArray(v)) || !v.length) continue
      const data = toBytes(v)
      try {
        if (msg.protocol === 'artnet') sendUniverse(true, f.universe, data, host || out?.broadcast || '255.255.255.255')
        // sACN has no universe 0: 239.255.0.0 is nobody's group
        else if (f.universe >= 1) sendUniverse(false, f.universe, data, host || sacnMulticast(f.universe))
      } catch (e: any) {
        console.error('[PixelMap] send failed:', e.message)
      }
    }
  })

  // {host, universe, values: number[]} — values already 0..255, ch 1 = index 0
  ipcMain.on('dmx:frame', (_e, msg: { host?: string; universe?: number; iface?: string; values?: number[] | Uint8Array }) => {
    const values = msg?.values
    if (!(values instanceof Uint8Array || Array.isArray(values)) || values.length === 0) return
    const host = typeof msg.host === 'string' && msg.host.trim()
      ? hostIp(msg.host.trim())
      : ifaceOutCached(msg.iface)?.broadcast ?? '255.255.255.255'
    if (host === null) return
    try {
      sendUniverse(true, msg.universe ?? 0, toBytes(values), host)
    } catch (e: any) {
      console.error('[ArtNet] send failed:', e.message)
    }
  })

  // The interfaces the DMX panel offers: name and current IPv4 address
  ipcMain.handle('dmx:ifaces', () => Object.entries(networkInterfaces()).flatMap(([name, addrs]) => {
    const a = addrs?.find(i => i.family === 'IPv4' && !i.internal)
    return a ? [{ name, address: a.address }] : []
  }))

  // Soundcheck (P3): does a packet leave on the same socket the frames use?
  // ArtPoll instead of ArtDMX so the probe never blinks a fixture. With no host
  // it leaves where the frames do: the chosen interface, which must be there.
  ipcMain.handle('dmx:probe', (_e, host?: string, iface?: string) => new Promise<{ ok: boolean; error?: string }>(resolve => {
    const node = typeof host === 'string' ? host.trim() : ''
    const out = node ? null : ifaceOut(iface)
    if (!node && iface && !out) return resolve({ ok: false, error: `interfaccia ${iface} non collegata` })
    const name = node || out?.broadcast || '255.255.255.255'
    // one-off: by name if not cached yet (one lookup, and it warms the cache)
    const to = hostIp(name) ?? name
    try {
      ensureSocket().send(artPollPacket(), ARTNET_PORT, to, err => resolve(err ? { ok: false, error: err.message } : { ok: true }))
    } catch (e: any) {
      resolve({ ok: false, error: e.message })
    }
  }))
}

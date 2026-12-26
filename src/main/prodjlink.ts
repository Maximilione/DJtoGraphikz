import { app, ipcMain, type BrowserWindow } from 'electron'
import { createSocket, type Socket } from 'dgram'
import { networkInterfaces } from 'os'
import {
  PORT_ANNOUNCE, PORT_BEAT, PORT_STATUS,
  buildKeepAlive, parseBeat, parseKeepAlive, parseStatus,
} from './prodjlink-packets'

// Pro DJ Link input: the tempo the CDJs agree on, straight off the booth
// switch. Off by default — the renderer turns it on with 'prolink:enable'
// when the user picks the mode, and nothing listens on the network before.
//
// We pose as a virtual player so the decks unicast us their status (that is
// where "who is master" lives); beats themselves are broadcast. Protocol
// notes and offsets: ./prodjlink-packets.ts.
//
// ponytail: no dbserver (TCP) session, so no track title — the id is there in
// the status packet, the name is not. Add Beat Link's dbserver dance if a
// title on the projector ever earns it.

/**
 * Real players take 1–4 (up to 6 on CDJ-3000 setups). Like Beat Link's
 * virtual CDJ we start above that and step up if someone announces the same
 * number: this app must never knock a real deck off the network.
 */
const LAST_DECK = 6
const FIRST_DEVICE = 7
const LAST_DEVICE = 15
/** Mixers announce themselves from #33 up. */
const FIRST_MIXER = 33
const KEEP_ALIVE_MS = 1500
/** A deck that has not announced for this long is gone (Beat Link: 10 s). */
const DEVICE_TIMEOUT_MS = 10000
const OUR_NAME = 'DJtoGraphikz'

export interface Iface { address: string; netmask: string; mac: string }

let sockets: Socket[] = []
let timer: ReturnType<typeof setInterval> | null = null
let deviceNumber = FIRST_DEVICE
let iface: Iface | null = null
const devices = new Map<number, { name: string; ip: string; seen: number }>()
const masters = new Map<number, boolean>()
/** rekordbox id playing on each deck, from its last status (0 = stopped or empty: a track only loaded is not a new song). */
const tracks = new Map<number, number>()
/** last beat heard from each deck — the stand-in for "master" when no deck claims it. */
const beatAt = new Map<number, number>()
let followed = 0
let sentTrackId = 0
/** Like the renderer's clock (ProDjLinkClock): the master if any, else the first deck heard beating, kept until it falls silent. */
const BEAT_SILENCE_MS = 2500

const ipNum = (ip: string) => ip.split('.').reduce((n, o) => ((n << 8) | +o) >>> 0, 0)
const ipBytes = (ip: string) => ip.split('.').map(Number)
export const sameSubnet = (a: Iface, ip: string) =>
  ((ipNum(a.address) & ipNum(a.netmask)) >>> 0) === ((ipNum(ip) & ipNum(a.netmask)) >>> 0)

const isLinkLocal = (ip: string) => ip.startsWith('169.254.')

const localIfaces = (): Iface[] => Object.values(networkInterfaces()).flat()
  .filter((i): i is NonNullable<typeof i> => !!i && i.family === 'IPv4' && !i.internal && i.mac !== '00:00:00:00:00:00')

/**
 * Which interface a keep-alive from `from` (declaring `declaredIp`) puts us
 * on, or null when it is not a deck we listen to. The protocol has no
 * authentication, so the fence is the wire:
 * - the packet comes from the address it declares;
 * - that address is on a subnet this machine is on (a broadcast never crosses
 *   a router, so a real deck always is);
 * - once decks are alive on one subnet, a keep-alive from another does not
 *   move us off it (it used to flip the interface, and with it where our own
 *   keep-alive went, at every packet from the other side);
 * - except a deck (`isDeck`: a player number, not another virtual one) on a
 *   self-assigned 169.254.x address while we are elsewhere: that is the cable
 *   to the CDJs, and one packet from the venue wifi used to lock it out.
 * Pure: scripts/check-prodjlink.mjs drives it.
 */
export function ifaceForAnnounce(cur: Iface | null, all: Iface[], declaredIp: string, from: string, liveDecks: number, isDeck = true): Iface | null {
  if (declaredIp !== from) return null
  if (cur && sameSubnet(cur, from)) return cur
  const cable = isDeck && !!cur && isLinkLocal(from) && !isLinkLocal(cur.address)
  if (liveDecks > 0 && !cable) return null
  return all.find(i => sameSubnet(i, from)) ?? null
}

/**
 * The interface to announce from, re-read every keep-alive: after a DHCP
 * renewal the old address was still in our packets and the decks answered to
 * nobody. Same subnet → the fresh entry; subnet gone → the old one while decks
 * are still listed (they time out by themselves), else the first real one.
 */
export function refreshIface(cur: Iface | null, all: Iface[], liveDecks: number): Iface | null {
  if (!cur) return all[0] ?? null
  return all.find(i => sameSubnet(i, cur.address)) ?? (liveDecks > 0 ? cur : all[0] ?? null)
}

/**
 * Beats and status count only from a deck that announced itself, and from
 * that deck's address: three UDP packets from any host used to be enough to
 * become the master and take the tempo.
 */
export const fromAnnounced = (devices: Map<number, { ip: string }>, device: number, from: string): boolean =>
  devices.get(device)?.ip === from

function broadcastOf(i: Iface): string {
  const n = (ipNum(i.address) | ~ipNum(i.netmask)) >>> 0
  return `${n >>> 24}.${(n >>> 16) & 255}.${(n >>> 8) & 255}.${n & 255}`
}

function followedDevice(now: number): number {
  for (const [n, m] of masters) if (m) return n
  if (followed && now - (beatAt.get(followed) ?? 0) < BEAT_SILENCE_MS) return followed
  let best = 0, bestAt = 0
  for (const [n, t] of beatAt) if (t > bestAt) { best = n; bestAt = t }
  return best
}

export function setupProDjLink(controlWindow: BrowserWindow): void {
  ipcMain.on('prolink:enable', (_e, on: boolean) => { if (on) start(controlWindow); else stop() })
  app.on('will-quit', stop)   // not before-quit: a cancelled quit must keep the link
}

function start(win: BrowserWindow): void {
  if (sockets.length) return
  // from a timer: a reload of the control renderer must not become an uncaught
  const send = (channel: string, payload: unknown) => {
    if (win.isDestroyed() || win.webContents.isDestroyed()) return
    try { win.webContents.send(channel, payload) } catch { /* reload: the next event catches up */ }
  }
  const deviceList = () => [...devices].map(([device, d]) => ({ device, name: d.name }))
  // Only real players hold the interface: a second copy of this app, rekordbox
  // or the mixer on the wifi must not keep us off the CDJs' network.
  const liveDecks = () => [...devices.keys()].filter(n => n <= LAST_DECK).length
  // 'prolink:track' once per new track on the followed deck: a status packet
  // comes several times a second, the renderer only wants the change.
  const checkTrack = () => {
    followed = followedDevice(Date.now())
    const trackId = tracks.get(followed) ?? 0
    if (!trackId || trackId === sentTrackId) return
    sentTrackId = trackId
    console.log(`[ProDJLink] nuova traccia sul lettore #${followed}: rekordbox id ${trackId}`)
    send('prolink:track', { device: followed, trackId, master: masters.get(followed) === true })
  }

  // A port that does not bind is a link that will never hear a deck: say so
  // and stop, instead of a mode that looks on and stays silent all night.
  const bind = (port: number, onMessage: (msg: Buffer, from: string) => void) => bindUdp(port, onMessage, err => {
    if (!sockets.length) return   // the other two ports fail too: one notice
    stop()
    send('prolink:error', `porta UDP ${port}: ${err.message}`)
  })

  const announce = bind(PORT_ANNOUNCE, (msg, from) => {
    const d = parseKeepAlive(msg)
    if (!d) return
    const on = ifaceForAnnounce(iface, localIfaces(), d.ip, from, liveDecks(), d.device <= LAST_DECK)
    if (!on) return
    iface = on
    // Our own keep-alive comes back on the broadcast: not a deck, and it would
    // never expire because it renews itself every 1.5s.
    if (d.device === deviceNumber && iface && d.ip === iface.address) return
    if (d.device === deviceNumber && iface && d.ip !== iface.address) {
      // Someone real holds our number: step aside, never argue.
      if (deviceNumber < LAST_DEVICE) deviceNumber++
      console.log(`[ProDJLink] il numero ${d.device} e' di "${d.name}": divento il lettore virtuale #${deviceNumber}`)
    }
    const known = devices.get(d.device)
    // A number already held by a live deck at another address stays with it:
    // the newcomer would otherwise take the real deck's beats away with one packet.
    if (known && known.ip !== d.ip) return
    devices.set(d.device, { name: d.name, ip: d.ip, seen: Date.now() })
    if (!known) console.log(`[ProDJLink] lettore in rete: "${d.name}" #${d.device} (${d.ip})`)
    // a deck renamed on the same number is a change the list must show too
    if (!known || known.name !== d.name) send('prolink:devices', deviceList())
  })
  const beats = bind(PORT_BEAT, (msg, from) => {
    const b = parseBeat(msg)
    // The mixer beats all the time, decks stopped included, and its place in
    // the bar means nothing: followed, every "one" fell on the wrong beat.
    if (!b || b.device >= FIRST_MIXER || !fromAnnounced(devices, b.device, from)) return
    send('prolink:beat', { ...b, master: masters.get(b.device) })
    beatAt.set(b.device, Date.now())
    checkTrack()
  })
  const status = bind(PORT_STATUS, (msg, from) => {
    const s = parseStatus(msg)
    if (!s || !fromAnnounced(devices, s.device, from)) return
    masters.set(s.device, s.master)
    tracks.set(s.device, s.playing ? s.trackId : 0)
    checkTrack()
  })
  sockets = [announce, beats, status]
  iface = refreshIface(null, localIfaces(), 0)

  timer = setInterval(() => {
    iface = refreshIface(iface, localIfaces(), liveDecks())
    // Keep-alive: without it the decks never send us status, and without
    // status we cannot tell which deck is master.
    if (iface && announce) {
      const pkt = buildKeepAlive({
        device: deviceNumber, name: OUR_NAME,
        mac: iface.mac.split(':').map(h => parseInt(h, 16)), ip: ipBytes(iface.address),
      })
      announce.send(pkt, PORT_ANNOUNCE, broadcastOf(iface), () => { /* best effort */ })
    }
    const cutoff = Date.now() - DEVICE_TIMEOUT_MS
    let changed = false
    for (const [n, d] of devices) {
      if (d.seen < cutoff) { devices.delete(n); masters.delete(n); tracks.delete(n); beatAt.delete(n); changed = true; console.log(`[ProDJLink] lettore sparito: "${d.name}" #${n}`) }
    }
    if (changed) send('prolink:devices', deviceList())
  }, KEEP_ALIVE_MS)

  console.log(`[ProDJLink] avviato: ascolto UDP ${PORT_ANNOUNCE}/${PORT_BEAT}/${PORT_STATUS}, mi annuncio come "${OUR_NAME}" #${deviceNumber}`
    + (iface ? ` da ${iface.address}` : ' (nessuna interfaccia di rete: solo ascolto)'))
}

function stop(): void {
  if (!sockets.length) return
  if (timer) clearInterval(timer)
  timer = null
  for (const s of sockets) { try { s.close() } catch { /* already closed */ } }
  sockets = []
  devices.clear()
  masters.clear()
  tracks.clear()
  beatAt.clear()
  followed = 0
  sentTrackId = 0
  console.log('[ProDJLink] fermato: nessun ascolto UDP')
}

function bindUdp(port: number, onMessage: (msg: Buffer, from: string) => void, onBindError: (err: Error) => void): Socket {
  // reuseAddr: rekordbox or a second tool on the same machine may hold these
  // ports too; broadcast traffic reaches every binder.
  const s = createSocket({ type: 'udp4', reuseAddr: true })
  s.on('message', (msg, rinfo) => { try { onMessage(msg, rinfo.address) } catch { /* malformed: drop */ } })
  s.on('error', (err: NodeJS.ErrnoException) => {
    console.error(`[ProDJLink] porta ${port}: ${err.message}`)
    if (err.syscall === 'bind') onBindError(err)
  })
  s.bind(port, '0.0.0.0', () => { try { s.setBroadcast(true) } catch { /* not fatal: we still hear */ } })
  return s
}

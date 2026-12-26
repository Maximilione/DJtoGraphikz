import { app, ipcMain, type BrowserWindow } from 'electron'
import { createHash, randomBytes } from 'crypto'
import type { Socket } from 'dgram'
import { bindUdp, broadcastOf, followedDevice, localIfaces, openTcp, sameSubnet, sender } from './prodjlink'
import { cleanText } from './prodjlink-packets'
import {
  BEAT_START, EXIT, HOWDY, NETWORK_MASTER, PORT_DISCOVERY, STATES,
  buildDiscovery, buildServiceHello, buildServicesRequest, buildSubscribe,
  parseBeatInfo, parseDiscovery, parseFrame, parseMain, parseState, type DeckBeat,
} from './stagelinq-packets'

// StagelinQ input: tempo, beat and title from Denon players (Engine OS), the
// twin of prodjlink.ts. Same events to the renderer ('prolink:*'), same clock
// there. Off by default: nothing listens until 'stagelinq:enable'.
//
// A player announces itself on UDP; we connect to it, ask for its services and
// open StateMap and BeatInfo. Whatever breaks, the whole player is dropped and
// taken up again at one of its next announcements.

const OUR_NAME = 'DJtoGraphikz'
const ANNOUNCE_MS = 1000
/** A player that has neither announced nor said anything for this long is gone. */
const PLAYER_TIMEOUT_MS = 10000
const CONNECT_TIMEOUT_MS = 5000
const RETRY_MS = 3000
/** Four players of up to four decks: device number = slot * 4 + deck. */
const MAX_PLAYERS = 4
/** On the same network but not players (the list chrisle/StageLinq ignores; JM08 is the X1800/X1850 mixer). */
const NOT_PLAYERS = /^(OfflineAnalyzer|SoundSwitch|Resolume|SSS0$|JM08$)/i

interface Player { ip: string; port: number; slot: number; name: string; seen: number; networkMaster: boolean; abort: AbortController }
interface Deck { player: Player; beat?: number; playing?: boolean; master?: boolean; title: string; artist: string; path: string }

// Not a constant: some players ignore a token with the top bit set (PyStageLinQ, Token.py)
const token = randomBytes(16)
token[0] &= 0x7f
token[8] &= 0x3f

let socket: Socket | null = null
let timer: ReturnType<typeof setInterval> | null = null
/** By address: one player each. */
const players = new Map<string, Player>()
const retryAt = new Map<string, number>()
/** By device number. */
const decks = new Map<number, Deck>()
const masters = new Map<number, boolean>()
const beatAt = new Map<number, number>()
let followed = 0
let sentTrack = ''

export function setupStagelinq(controlWindow: BrowserWindow): void {
  ipcMain.on('stagelinq:enable', (_e, on: boolean) => { if (on) start(controlWindow); else stop() })
  app.on('will-quit', stop)
}

function announce(s: Socket, action: string, done?: () => void): void {
  const pkt = buildDiscovery(token, OUR_NAME, app.getVersion(), action)
  const to = localIfaces().map(broadcastOf)
  let left = to.length
  if (!left) done?.()
  for (const ip of to) s.send(pkt, PORT_DISCOVERY, ip, () => { if (--left === 0) done?.() })
}

function start(win: BrowserWindow): void {
  if (socket) return
  const send = sender(win)
  const deviceList = () => send('prolink:devices', [...players.values()].map(p => ({ device: p.slot * 4 + 1, name: p.name })))

  const drop = (p: Player) => {
    if (players.get(p.ip) !== p) return
    players.delete(p.ip)
    p.abort.abort()
    for (const [n, d] of decks) if (d.player === p) { decks.delete(n); beatAt.delete(n) }
    updateMasters()
    deviceList()
    console.log(`[StagelinQ] lettore scollegato: "${p.name}" (${p.ip})`)
  }

  const deckOf = (player: Player, n: number): Deck => {
    const device = player.slot * 4 + n
    let d = decks.get(device)
    if (!d) decks.set(device, d = { player, title: '', artist: '', path: '' })
    return d
  }

  // 'prolink:track' at a new track on the followed deck, and again when its
  // title or artist turns up later: the id is the same, only the name is new.
  const checkTrack = () => {
    followed = followedDevice(masters, beatAt, followed, Date.now())
    const d = decks.get(followed)
    if (!d?.playing || !d.path) return
    const track = {
      device: followed, master: masters.get(followed) === true, title: d.title, artist: d.artist,
      trackId: createHash('md5').update(d.path).digest().readUInt32BE(0) || 1,
    }
    const key = JSON.stringify([track.trackId, d.title, d.artist])
    if (key === sentTrack) return
    sentTrack = key
    send('prolink:track', track)
  }

  const onState = (p: Player, body: Buffer) => {
    const s = parseState(body)
    if (!s) return
    if (s.name === NETWORK_MASTER) p.networkMaster = s.state === true
    const m = /^\/(?:Engine|Client)\/Deck([1-4])\/(.+)$/.exec(s.name)
    if (m) {
      const d = deckOf(p, +m[1])
      if (m[2] === 'PlayState') d.playing = s.state
      else if (m[2] === 'DeckIsMaster') d.master = s.state
      else if (m[2] === 'Track/SongName') d.title = cleanText(s.string ?? '')
      else if (m[2] === 'Track/ArtistName') d.artist = cleanText(s.string ?? '')
      else if (m[2] === 'Track/TrackNetworkPath') d.path = s.string ?? ''
    }
    updateMasters()
    checkTrack()
  }

  // Positions come many times per beat: the clock wants one message per beat,
  // and how late it is.
  const onBeats = (p: Player, list: DeckBeat[]) => list.forEach(({ beat, bpm }, i) => {
    const device = p.slot * 4 + i + 1, d = deckOf(p, i + 1)
    const n = Math.floor(beat), first = d.beat === undefined
    if (n === d.beat) return
    d.beat = n
    if (first || d.playing === false || !(bpm > 0)) return
    beatAt.set(device, Date.now())
    send('prolink:beat', {
      device, name: p.name, bpm, beatInBar: ((n % 4) + 4) % 4 + 1, master: masters.get(device),
      lateMs: (beat - n) * 60000 / bpm,
    })
    checkTrack()
  })

  const connectTo = (p: Player) => {
    const open = (port: number, hello: (localPort: number) => Buffer[]) => {
      const c = openTcp(p.ip, port, p.abort.signal)
      c.sock.setTimeout(CONNECT_TIMEOUT_MS, () => c.sock.destroy(new Error('nessuna risposta')))
      c.sock.once('connect', () => c.sock.write(Buffer.concat(hello(c.sock.localPort ?? 0))))
      return c
    }
    const failed = (e: Error) => {
      if (players.get(p.ip) !== p) return   // dropped by us
      console.log(`[StagelinQ] "${p.name}" (${p.ip}): ${e.message}, riprovo`)
      retryAt.set(p.ip, Date.now() + RETRY_MS)
      drop(p)
    }
    const service = async (port: number, hello: (localPort: number) => Buffer[], onBody: (body: Buffer) => void) => {
      const c = open(port, hello)
      c.sock.once('connect', () => c.sock.setTimeout(0))   // decks at rest say nothing
      for (;;) { const { body } = await c.read(parseFrame); p.seen = Date.now(); onBody(body) }
    }
    const main = async () => {
      const c = open(p.port, () => [buildServicesRequest(token)])
      const opened = new Set<string>()
      for (;;) {
        const m = await c.read(parseMain)
        p.seen = Date.now()
        if (!m.service || !m.port || opened.has(m.service)) continue
        const name = m.service
        const hello = (localPort: number) => buildServiceHello(token, name, localPort)
        if (name === 'StateMap') service(m.port, l => [hello(l), ...STATES.map(buildSubscribe)], b => onState(p, b)).catch(failed)
        else if (name === 'BeatInfo') service(m.port, l => [hello(l), BEAT_START], b => { const d = parseBeatInfo(b); if (d) onBeats(p, d) }).catch(failed)
        else continue
        opened.add(name)
        c.sock.setTimeout(0)
      }
    }
    main().catch(failed)
  }

  const s = bindUdp(PORT_DISCOVERY, (msg, from) => {
    const d = parseDiscovery(msg)
    if (!d || d.token === token.toString('hex') || NOT_PLAYERS.test(d.software)) return
    // no authentication in the protocol: like for the CDJs, only who is on our own wire
    if (!localIfaces().some(i => sameSubnet(i, from))) return
    const known = players.get(from)
    // it left, or it restarted and listens elsewhere now
    if (known && (d.action === EXIT || d.port !== known.port)) drop(known)
    else if (known) { known.seen = Date.now(); return }
    if (d.action !== HOWDY || !d.port || Date.now() < (retryAt.get(from) ?? 0)) return
    const taken = [...players.values()].map(p => p.slot)
    const slot = Array.from({ length: MAX_PLAYERS }, (_, i) => i).find(i => !taken.includes(i))
    if (slot === undefined) return
    const p: Player = { ip: from, port: d.port, slot, name: d.name || d.software, seen: Date.now(), networkMaster: false, abort: new AbortController() }
    players.set(from, p)
    console.log(`[StagelinQ] lettore in rete: "${p.name}" (${from}:${d.port})`)
    deviceList()
    connectTo(p)
  }, err => {
    if (!socket) return
    stop()
    send('prolink:error', `StagelinQ non parte (porta UDP ${PORT_DISCOVERY}: ${err.message}). Chiudi l'altro programma che usa la rete dei lettori Denon e riseleziona il modo.`)
  }, 'StagelinQ')
  socket = s

  timer = setInterval(() => {
    announce(s, HOWDY)
    const now = Date.now()
    for (const p of players.values()) if (now - p.seen > PLAYER_TIMEOUT_MS) drop(p)
    for (const [ip, t] of retryAt) if (now > t) retryAt.delete(ip)
  }, ANNOUNCE_MS)
  announce(s, HOWDY)
  console.log(`[StagelinQ] avviato: ascolto UDP ${PORT_DISCOVERY}`)
}

/**
 * One master at most: each player flags one of its own decks, so with two of
 * them the network master decides. Still undecided → nobody, and the clock
 * stays with the first deck it hears.
 */
function updateMasters(): void {
  const flagged = [...decks].filter(([, d]) => d.master)
  const net = flagged.filter(([, d]) => d.player.networkMaster)
  const one = flagged.length === 1 ? flagged[0][0] : net.length === 1 ? net[0][0] : 0
  masters.clear()
  for (const [n, d] of decks) if (d.master !== undefined) masters.set(n, n === one)
}

function stop(): void {
  if (!socket) return
  const s = socket
  socket = null
  if (timer) clearInterval(timer)
  timer = null
  for (const p of players.values()) p.abort.abort()
  players.clear()
  retryAt.clear()
  decks.clear()
  masters.clear()
  beatAt.clear()
  followed = 0
  sentTrack = ''
  const close = () => { try { s.close() } catch { /* already closed */ } }
  try { announce(s, EXIT, close) } catch { close() }
  console.log('[StagelinQ] fermato: nessun ascolto in rete')
}

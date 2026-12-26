/**
 * StagelinQ (Denon DJ / Engine OS): the bytes, and nothing else.
 *
 * inMusic never published this protocol. Formats from the reverse engineering
 * in https://github.com/icedream/go-stagelinq, https://github.com/chrisle/StageLinq
 * and https://github.com/Jaxc/PyStageLinQ (all MIT), read as documentation.
 *
 * Pure like prodjlink-packets.ts: `scripts/check-stagelinq.mjs` feeds it bytes.
 *
 *   UDP 51337  discovery, broadcast every second by players and listeners alike
 *   TCP        the port a player announces: asked, it lists its services
 *   TCP        one port per service: StateMap (titles, master), BeatInfo (beats)
 *
 * All numbers big-endian; text is UTF-16BE after its length in bytes.
 */
import { MAX_FIELD, cleanText, cursor, whole } from './prodjlink-packets'

export const PORT_DISCOVERY = 51337
const MAGIC = Buffer.from('airD', 'latin1')
export const HOWDY = 'DISCOVERER_HOWDY_'
export const EXIT = 'DISCOVERER_EXIT_'

const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b }
const u16 = (n: number) => { const b = Buffer.alloc(2); b.writeUInt16BE(n); return b }
const text = (s: string) => { const b = Buffer.from(s, 'utf16le').swap16(); return Buffer.concat([u32(b.length), b]) }
const frame = (...parts: Buffer[]) => { const b = Buffer.concat(parts); return Buffer.concat([u32(b.length), b]) }

export interface Discovery { token: string; name: string; action: string; software: string; port: number }

export function parseDiscovery(b: Buffer): Discovery | null {
  if (!b.subarray(0, 4).equals(MAGIC)) return null
  const c = cursor(b)
  c.skip(4)
  try {
    const token = c.bytes(16).toString('hex')
    const [name, action, software] = [0, 1, 2, 3].map(() => c.utf16(c.u32()))   // the fourth is the version
    return { token, name: cleanText(name, 40), action, software, port: c.u16() }
  } catch { return null }
}

/** Port 0: we announce ourselves, or a player would not talk to us, and offer no service. */
export const buildDiscovery = (token: Buffer, name: string, version: string, action: string): Buffer =>
  Buffer.concat([MAGIC, token, text(name.toLowerCase()), text(action), text(name), text(version), u16(0)])

export const buildServicesRequest = (token: Buffer): Buffer => Buffer.concat([u32(2), token])
/** Opens the talk on a service's own port. `localPort`: the one we are calling from. */
export const buildServiceHello = (token: Buffer, service: string, localPort: number): Buffer =>
  Buffer.concat([u32(0), token, text(service), u16(localPort)])

/** Next message of the main connection; `service` only when it announces one. null = not all here yet. */
export function parseMain(b: Buffer): { size: number; service?: string; port?: number } | null {
  const c = cursor(b)
  return whole(() => {
    const id = c.u32()
    c.skip(16)
    if (id === 0) {
      const service = c.utf16(c.u32()), port = c.u16()
      return { size: c.size(), service, port }
    }
    if (id === 1) c.skip(24)   // uptime: second token and an int64
    else if (id !== 2) throw new Error(`messaggio StagelinQ ${id}`)
    return { size: c.size() }
  })
}

/** Next length-prefixed message of a service connection. */
export function parseFrame(b: Buffer): { size: number; body: Buffer } | null {
  const c = cursor(b)
  return whole(() => { const body = c.bytes(c.u32()); return { size: c.size(), body } })
}

// ---- StateMap ----

/** What we subscribe to, per deck. The two libraries disagree on where DeckIsMaster lives: we ask for both, a path the firmware lacks just never answers. */
const DECK_STATES = ['PlayState', 'DeckIsMaster', 'Track/SongName', 'Track/ArtistName', 'Track/TrackNetworkPath']
export const NETWORK_MASTER = '/Engine/Sync/Network/MasterStatus'
export const STATES = [
  NETWORK_MASTER,
  ...[1, 2, 3, 4].flatMap(n => [...DECK_STATES.map(s => `/Engine/Deck${n}/${s}`), `/Client/Deck${n}/DeckIsMaster`]),
]

const SMAA = Buffer.from('smaa', 'latin1')
/** 0 = tell us on change, not at an interval. */
export const buildSubscribe = (state: string): Buffer => frame(SMAA, u32(0x7d2), text(state), u32(0))

/** A state value. Booleans travel in `state`, text in `string`. null for acknowledgements and for anything we cannot read. */
export function parseState(body: Buffer): { name: string; state?: boolean; string?: string } | null {
  try {
    const c = cursor(body)
    if (!c.bytes(4).equals(SMAA) || c.u32() !== 0) return null
    const name = c.utf16(c.u32())
    const v = JSON.parse(c.utf16(c.u32()))
    return {
      name,
      state: typeof v?.state === 'boolean' ? v.state : undefined,
      string: typeof v?.string === 'string' ? v.string : undefined,
    }
  } catch { return null }
}

// ---- BeatInfo ----

export const BEAT_START = frame(u32(0))

export interface DeckBeat {
  /** Position in beats from the start of the track, with its fraction. */
  beat: number
  bpm: number
}

/** One entry per deck, in order. null when it is not a beat message. */
export function parseBeatInfo(body: Buffer): DeckBeat[] | null {
  try {
    const c = cursor(body)
    if (c.u32() !== 2) return null
    c.skip(8)   // the player's clock
    const count = c.u32()
    if (count * 24 > MAX_FIELD) return null
    const decks = Array.from({ length: count }, () => { const beat = c.f64(); c.skip(8); return { beat, bpm: c.f64() } })
    return decks.every(d => Number.isFinite(d.beat) && Number.isFinite(d.bpm)) ? decks.slice(0, 4) : null
  } catch { return null }
}

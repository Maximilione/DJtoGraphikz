/**
 * Pro DJ Link: the bytes, and nothing else.
 *
 * Pioneer never published this protocol. Everything below comes from the
 * reverse engineering of Deep Symmetry's *dysentery* analysis and its Java
 * implementation *Beat Link* (https://djl-analysis.deepsymmetry.org/), which
 * this file cites by section. Offsets are hexadecimal, exactly as in those
 * documents, so a reader can check them side by side.
 *
 * This module is pure — `Buffer` in, plain objects out, no sockets, no
 * Electron — so `scripts/check-prodjlink.mjs` can feed it packets as hex.
 *
 * Three UDP ports, all on the booth LAN:
 *   50000  device announcements (keep-alive), broadcast every ~1.5 s
 *   50001  beat packets, broadcast by every playing deck on each beat
 *   50002  status packets, sent **unicast** to every device that announced
 *          itself on 50000 — hence we must announce to learn who is master
 *
 * Plus the players' database server ("dbserver", TCP) for title and artist:
 * https://djl-analysis.deepsymmetry.org/djl-analysis/track_metadata.html
 */

/** Every packet opens with these ten bytes: "Qspt1WmJOL". */
export const MAGIC = Buffer.from([0x51, 0x73, 0x70, 0x74, 0x31, 0x57, 0x6d, 0x4a, 0x4f, 0x4c])

export const PORT_ANNOUNCE = 50000
export const PORT_BEAT = 50001
export const PORT_STATUS = 50002

/** Packet type byte at 0x0a. */
const TYPE_KEEP_ALIVE = 0x06
const TYPE_CDJ_STATUS = 0x0a
const TYPE_BEAT = 0x28

/** Pitch is a 20.12-ish fixed point: 0x100000 means +0 %. (Beat Link `Util.pitchToMultiplier`) */
const PITCH_UNITY = 0x100000

export interface LinkBeat {
  device: number
  name: string
  /** Track BPM × pitch — the tempo you actually hear. */
  bpm: number
  /** BPM written in the track's grid, unpitched. */
  trackBpm: number
  /** Pitch fader, in percent: +3.125 means 3.125 % faster. */
  pitch: number
  /** 1..4 inside the bar. */
  beatInBar: number
  /** Milliseconds until the next beat, as the deck predicts it. */
  nextBeatMs: number
}

export interface LinkDevice {
  device: number
  name: string
  ip: string
}

export interface LinkStatus {
  device: number
  name: string
  playing: boolean
  master: boolean
  onAir: boolean
  /** rekordbox id of the loaded track, 0 when none. */
  trackId: number
  /** Where the track was loaded from: device number, slot and track type, as the dbserver wants them back. */
  source: number
  slot: number
  trackType: number
  beatInBar: number
}

function hasMagic(b: Buffer): boolean {
  return b.length > 0x0a && b.subarray(0, MAGIC.length).equals(MAGIC)
}

/** 20-byte device name, NUL padded. Cut at the first control byte, like Beat Link's `trim()`. */
function readName(b: Buffer, off: number): string {
  const raw = b.toString('latin1', off, off + 20)
  const cut = raw.search(/[\x00-\x1f]/)
  return (cut >= 0 ? raw.slice(0, cut) : raw).trim()
}

/**
 * Beat packet, 96 (0x60) bytes, port 50001. dysentery "Beat packets";
 * Beat Link `Beat`: bpm at 0x5a (2 bytes, ×100), beat-within-bar at 0x5c,
 * pitch at 0x55 (3 bytes — read as 4 from 0x54, the top byte is zero),
 * nextBeat at 0x24, device number at 0x21 (and again at 0x5f).
 */
export function parseBeat(b: Buffer): LinkBeat | null {
  if (!hasMagic(b) || b[0x0a] !== TYPE_BEAT || b.length < 0x60) return null
  const raw = b.readUInt16BE(0x5a)
  if (raw === 0 || raw === 0xffff) return null          // no beat grid
  const beatInBar = b[0x5c]
  if (beatInBar < 1 || beatInBar > 4) return null
  const mult = b.readUInt32BE(0x54) / PITCH_UNITY
  const trackBpm = raw / 100
  return {
    device: b[0x21],
    name: readName(b, 0x0b),
    bpm: trackBpm * mult,
    trackBpm,
    pitch: (mult - 1) * 100,
    beatInBar,
    nextBeatMs: b.readUInt32BE(0x24),
  }
}

/**
 * Keep-alive, 54 (0x36) bytes, port 50000. dysentery "Device keep-alive";
 * Beat Link `DeviceAnnouncement`: name at 0x0c (note: one byte later than in
 * beat/status packets), device number at 0x24, MAC at 0x26, IP at 0x2c.
 */
export function parseKeepAlive(b: Buffer): LinkDevice | null {
  if (!hasMagic(b) || b[0x0a] !== TYPE_KEEP_ALIVE || b.length < 0x36) return null
  return {
    device: b[0x24],
    name: readName(b, 0x0c),
    ip: `${b[0x2c]}.${b[0x2d]}.${b[0x2e]}.${b[0x2f]}`,
  }
}

/**
 * CDJ status, port 50002, 0xd4 bytes on a CDJ-2000 and longer on newer decks.
 * Beat Link `CdjStatus`: flags at 0x89 (0x40 playing, 0x20 tempo master,
 * 0x10 synced, 0x08 on air), rekordbox id at 0x2c, beat-within-bar at 0xa6,
 * track source device, slot and type at 0x28, 0x29, 0x2a.
 * Players older than the nexus send shorter packets without the playing bit:
 * there the play state at 0x7b says it (3 playing, 4 looping), as Beat Link does.
 * Mixers send type 0x0a too but far shorter: the length check skips them.
 */
export function parseStatus(b: Buffer): LinkStatus | null {
  if (!hasMagic(b) || b[0x0a] !== TYPE_CDJ_STATUS || b.length < 0xa7) return null
  const flags = b[0x89]
  return {
    device: b[0x21],
    name: readName(b, 0x0b),
    playing: b.length >= 0xd4 ? (flags & 0x40) !== 0 : b[0x7b] === 3 || b[0x7b] === 4,
    master: (flags & 0x20) !== 0,
    onAir: (flags & 0x08) !== 0,
    trackId: b.readUInt32BE(0x2c),
    source: b[0x28],
    slot: b[0x29],
    trackType: b[0x2a],
    beatInBar: b[0xa6],
  }
}

/**
 * Our own keep-alive, so the decks unicast us their status. Layout as parsed
 * above plus the constants Beat Link's `VirtualCdj` sends: 0x20 = 0x01,
 * 0x21 = 0x02, length 0x0036 at 0x22, device type 0x01 (player) at 0x25 and
 * 0x34, 0x01 at 0x30, 0x64 at 0x35. That last one is what a CDJ-3000 sends:
 * with another value there, CDJ-3000s set to player 5 or 6 can repeatedly kick
 * themselves off the network (dysentery, "Startup with CDJ-3000s").
 */
export function buildKeepAlive(opts: { device: number; name: string; mac: number[]; ip: number[] }): Buffer {
  const b = Buffer.alloc(0x36)
  MAGIC.copy(b, 0)
  b[0x0a] = TYPE_KEEP_ALIVE
  b.write(opts.name.slice(0, 20), 0x0c, 20, 'latin1')
  b[0x20] = 0x01
  b[0x21] = 0x02
  b.writeUInt16BE(0x36, 0x22)
  b[0x24] = opts.device
  b[0x25] = 0x01
  Buffer.from(opts.mac).copy(b, 0x26, 0, 6)
  Buffer.from(opts.ip).copy(b, 0x2c, 0, 4)
  b[0x30] = 0x01
  b[0x34] = 0x01
  b[0x35] = 0x64
  return b
}

// ---- TCP streams: a read may hold half a message or three of them ----

/** Largest string, blob or frame we accept: past this the stream is not what we think it is. */
export const MAX_FIELD = 64 * 1024

const SHORT = new Error('messaggio incompleto')

/** Bounds-checked big-endian reads. Running off the end throws `SHORT`: `whole` turns it into "wait for more". */
export function cursor(b: Buffer) {
  let at = 0
  const take = (n: number) => {
    if (n > MAX_FIELD) throw new Error(`campo di ${n} byte`)
    if (at + n > b.length) throw SHORT
    at += n
    return at - n
  }
  return {
    size: () => at,
    skip: (n: number) => { take(n) },
    u8: () => b.readUInt8(take(1)),
    u16: () => b.readUInt16BE(take(2)),
    u32: () => b.readUInt32BE(take(4)),
    f64: () => b.readDoubleBE(take(8)),
    bytes: (n: number) => { const from = take(n); return b.subarray(from, from + n) },
    utf16: (n: number) => {
      if (n % 2) throw new Error('testo UTF-16 di lunghezza dispari')
      const from = take(n)
      return Buffer.from(b.subarray(from, from + n)).swap16().toString('utf16le')
    },
  }
}

/** Run a stream parser: null when the message is not all here yet. A malformed one still throws. */
export function whole<T>(parse: () => T): T | null {
  try { return parse() } catch (e) { if (e === SHORT) return null; throw e }
}

/** Text off the network, fit for one line of UI. */
export const cleanText = (s: string, max = 200): string => s.replace(/[\x00-\x1f\x7f-\x9f]+/g, ' ').trim().slice(0, max)

// ---- dbserver ----

/** Asked here, a player answers with the two-byte port of its dbserver. */
export const PORT_DB_QUERY = 12523
export const DB_PORT_QUERY = Buffer.from('\0\0\0\x0fRemoteDBServer\0', 'latin1')
/** First thing on the dbserver connection, echoed back as is. */
export const DB_GREETING = Buffer.from([0x11, 0, 0, 0, 1])

const DB_MAGIC = 0x872349ae
export const DB_SETUP_TXID = 0xfffffffe
export const DB = {
  setup: 0x0000, teardown: 0x0100, trackInfo: 0x2002, plainTrackInfo: 0x2202, render: 0x3000,
  available: 0x4000, header: 0x4001, item: 0x4101, footer: 0x4201,
} as const
/** Menu item types (argument 7). CDJ-3000s put something else in the two high bytes. */
export const DB_ITEM_TITLE = 0x04
export const DB_ITEM_ARTIST = 0x07
/** Second argument of `available` when the track is not there. */
export const DB_NO_RESULTS = 0xffffffff

/** A dbserver message: our requests only ever carry 4-byte numbers (argument tag 06). */
export function buildDbMessage(txid: number, type: number, ...args: number[]): Buffer {
  const b = Buffer.alloc(32 + args.length * 5)
  b[0] = 0x11; b.writeUInt32BE(DB_MAGIC, 1)
  b[5] = 0x11; b.writeUInt32BE(txid, 6)
  b[10] = 0x10; b.writeUInt16BE(type, 11)
  b[13] = 0x0f; b[14] = args.length
  b[15] = 0x14; b.writeUInt32BE(12, 16)
  args.forEach((v, i) => {
    b[20 + i] = 0x06
    b[32 + i * 5] = 0x11
    b.writeUInt32BE(v, 33 + i * 5)
  })
  return b
}

export interface DbMessage { size: number; txid: number; type: number; args: (number | string)[] }

/** The message at the head of `b`, null when it is not complete. Throws on anything else. */
export function parseDbMessage(b: Buffer): DbMessage | null {
  const c = cursor(b)
  const field = (): number | string => {
    const tag = c.u8()
    switch (tag) {
      case 0x0f: return c.u8()
      case 0x10: return c.u16()
      case 0x11: return c.u32()
      case 0x14: c.skip(c.u32()); return ''
      case 0x26: return c.utf16(c.u32() * 2)
      default: throw new Error(`campo dbserver di tipo ${tag}`)
    }
  }
  return whole(() => {
    if (field() !== DB_MAGIC) throw new Error('non e\' un messaggio del dbserver')
    const txid = Number(field()), type = Number(field()), count = Number(field())
    if (!(count <= 12)) throw new Error(`messaggio dbserver con ${count} argomenti`)
    field()   // argument tags: each field says its own type again
    const args = Array.from({ length: count }, field)
    return { size: c.size(), txid, type, args }
  })
}

/** Players that answer a dbserver query from any number (Beat Link `METADATA_FLEXIBLE_DEVICES`). */
const DB_ANY_NUMBER = ['CDJ-3000', 'CDJ-3000X', 'XDJ-AZ']

/**
 * The player number to ask with, 0 when there is none. Older players only
 * answer numbers 1–4 that are really on the network, are not the player being
 * asked and have not loaded a track from it (track_metadata, "Query context
 * setup"). We sit above that range on purpose, so like Beat Link we borrow the
 * number of another deck: with a single older CDJ there is no title.
 */
export function askingNumber(target: LinkDevice, decks: Iterable<Pick<LinkStatus, 'device' | 'source'>>): number {
  if (target.device > 6 || DB_ANY_NUMBER.includes(target.name)) return target.device
  for (const d of decks) if (d.device >= 1 && d.device <= 4 && d.device !== target.device && d.source !== target.device) return d.device
  return 0
}

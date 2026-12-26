/**
 * Duration and index for the WebM that MediaRecorder writes. It streams: the header
 * leaves before anyone knows how long the file will be, so players show no length and
 * seek badly. Room is left in the header as it goes by (Void elements, which players
 * skip: a file cut by a crash is still a good one); at the end the index goes after
 * the last cluster and the room is filled in. Nothing is moved, a file of hours costs the same.
 *
 * A stream not as expected goes through untouched. Used by main for the recording, by the renderer for the reel.
 */

const ID = {
  EBML: 0x1a45dfa3, SEGMENT: 0x18538067, SEEKHEAD: 0x114d9b74, INFO: 0x1549a966, TRACKS: 0x1654ae6b, CLUSTER: 0x1f43b675, CUES: 0x1c53bb6b,
  VOID: 0xec, DURATION: 0x4489, TRACK: 0xae, TRACK_NUMBER: 0xd7, TRACK_TYPE: 0x83,
  TIMECODE: 0xe7, SIMPLE_BLOCK: 0xa3, BLOCK_GROUP: 0xa0, BLOCK: 0xa1,
}
/** A SeekHead of three entries is 68 bytes, and what is left has to hold a Void */
const SEEK_ROOM = 72
const DURATION_ROOM = 11
/** No header is this long: give up instead of holding the recording in RAM */
const HEADER_MAX = 1 << 20

export interface WebmPatch { at: number; bytes: Uint8Array }
interface El { id: number; size: number; body: number; unknown: boolean }

const join = (...parts: ArrayLike<number>[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length }
  return out
}
const idBytes = (id: number): number[] => {
  const b: number[] = []
  for (let v = id; v > 0; v = Math.floor(v / 256)) b.unshift(v % 256)
  return b
}
const uint = (v: number, len = 8): number[] => Array.from({ length: len }, (_, i) => Math.floor(v / 256 ** (len - 1 - i)) % 256)
/** Sizes always on 8 bytes, except where the room is counted */
const el = (id: number, body: ArrayLike<number>, short = false) => join(idBytes(id), short ? [0x80 | body.length] : [1, ...uint(body.length, 7)], body)
const hole = (total: number) => el(ID.VOID, new Uint8Array(total - 2), true)

/** The element at `at`, or null if its header is not all there. Throws on what is not EBML. */
function header(b: Uint8Array, at: number): El | null {
  if (at >= b.length) return null
  const idLen = Math.clz32(b[at]) - 23
  if (idLen > 4) throw new Error('not EBML')
  if (at + idLen >= b.length) return null
  let id = 0
  for (let i = 0; i < idLen; i++) id = id * 256 + b[at + i]
  const p = at + idLen, len = Math.clz32(b[p]) - 23
  if (len > 8) throw new Error('not EBML')
  if (p + len > b.length) return null
  let size = b[p] & (0xff >> len), unknown = size === 0xff >> len
  for (let i = 1; i < len; i++) { size = size * 256 + b[p + i]; unknown &&= b[p + i] === 0xff }
  return { id, size, body: p + len, unknown }
}
const readUint = (b: Uint8Array, at: number, len: number) => { let v = 0; for (let i = 0; i < len; i++) v = v * 256 + b[at + i]; return v }

function* children(b: Uint8Array, from: number, to: number): Generator<El> {
  for (let at = from; at < to;) {
    const e = header(b, at)
    if (!e || e.unknown || e.body + e.size > to) throw new Error('broken element')
    yield e
    at = e.body + e.size
  }
}

export class WebmIndexer {
  private buf: Uint8Array = new Uint8Array(0)
  private inHeader = true
  private off = false
  /** bytes given out so far: where `buf` will land in the file */
  private out = 0
  private skip = 0
  private segment = 0
  private seekAt = 0
  private durationAt = 0
  private infoAt = 0
  private tracksAt = 0
  private video = -1
  private clusterAt = 0
  private clusterTime = 0
  private cued = false
  private end = 0
  private cues: { time: number; at: number }[] = []

  /** The bytes to write in place of `chunk`: empty while the header is still coming in. */
  push(chunk: Uint8Array): Uint8Array {
    if (this.off) return chunk
    this.buf = join(this.buf, chunk)
    let ready: Uint8Array | null = null
    try {
      if (this.inHeader) {
        ready = this.head()
        if (!ready) {
          if (this.buf.length > HEADER_MAX) throw new Error('no cluster')
          return new Uint8Array(0)
        }
      }
      const body = this.scan()
      return ready ? join(ready, body) : body
    } catch {
      this.off = true
      return ready ? join(ready, this.buf) : this.buf
    }
  }

  /** After the last `push`: what to add at the end, then what to write over, in this order. Null: nothing to do. */
  finish(): { tail: Uint8Array; patches: WebmPatch[] } | null {
    // half a block at the end: the index would be read as its picture
    if (this.off || this.inHeader || this.buf.length || this.skip || !this.end) return null
    const at = this.out - this.segment
    const seek = (id: number, pos: number) => el(0x4dbb, join(el(0x53ab, idBytes(id), true), el(0x53ac, uint(pos), true)), true)
    const list = [seek(ID.INFO, this.infoAt), seek(ID.TRACKS, this.tracksAt)]
    if (this.cues.length) list.push(seek(ID.CUES, at))
    const head = el(ID.SEEKHEAD, join(...list), true)
    const secs = new Uint8Array(8)
    new DataView(secs.buffer).setFloat64(0, this.end)
    return {
      tail: this.cues.length ? el(ID.CUES, join(...this.cues.map(c => el(0xbb, join(
        el(0xb3, uint(c.time), true),
        el(0xb7, join(el(0xf7, uint(this.video), true), el(0xf1, uint(c.at), true)), true)), true)))) : new Uint8Array(0),
      patches: [
        { at: this.seekAt, bytes: join(head, hole(SEEK_ROOM - head.length)) },
        { at: this.durationAt, bytes: el(ID.DURATION, secs, true) },
      ],
    }
  }

  /** All that comes before the first cluster, with the room added; null if it is not all here. */
  private head(): Uint8Array | null {
    const b = this.buf
    const ebml = header(b, 0)
    if (!ebml) return null
    if (ebml.id !== ID.EBML) throw new Error('not WebM')
    const seg = header(b, ebml.body + ebml.size)
    if (!seg) return null
    // a Segment that knows its size has been finished by someone else
    if (seg.id !== ID.SEGMENT || !seg.unknown) throw new Error('not a live WebM')
    const parts = [b.subarray(0, seg.body), hole(SEEK_ROOM)]
    let len = seg.body + SEEK_ROOM
    for (let at = seg.body; ;) {
      const e = header(b, at)
      if (!e) return null
      if (e.id === ID.CLUSTER) {
        if (!this.durationAt || !this.tracksAt) throw new Error('no Info or Tracks')
        this.segment = seg.body
        this.seekAt = seg.body
        this.inHeader = false
        this.buf = b.slice(at)
        this.out = len
        return join(...parts)
      }
      const next = e.body + e.size
      if (e.unknown || e.id === ID.SEEKHEAD || e.id === ID.CUES) throw new Error('not a live WebM')
      if (next > b.length) return null
      let part: Uint8Array = b.subarray(at, next)
      if (e.id === ID.INFO) {
        for (const c of children(b, e.body, next)) if (c.id === ID.DURATION) throw new Error('has a duration')
        part = el(ID.INFO, join(b.subarray(e.body, next), hole(DURATION_ROOM)))
        this.infoAt = len - seg.body
        this.durationAt = len + part.length - DURATION_ROOM
      } else if (e.id === ID.TRACKS) {
        this.tracksAt = len - seg.body
        for (const t of children(b, e.body, next)) {
          if (t.id !== ID.TRACK) continue
          let num = 0, type = 0
          for (const c of children(b, t.body, t.body + t.size)) {
            if (c.id === ID.TRACK_NUMBER) num = readUint(b, c.body, c.size)
            if (c.id === ID.TRACK_TYPE) type = readUint(b, c.body, c.size)
          }
          if (type === 1) this.video = num
        }
      }
      parts.push(part)
      len += part.length
      at = next
    }
  }

  /** Reads block headers and steps over the pictures; an element header cut by the end of the chunk waits for the next one. */
  private scan(): Uint8Array {
    const b = this.buf
    let at = 0
    for (;;) {
      const n = Math.min(this.skip, b.length - at)
      at += n; this.skip -= n
      if (this.skip) break
      const e = header(b, at)
      if (!e) break
      if (e.id === ID.CLUSTER) { this.clusterAt = this.out + at - this.segment; this.cued = false; at = e.body; continue }
      if (e.id === ID.BLOCK_GROUP) { at = e.body; continue }
      if (e.unknown || e.id === ID.CUES) throw new Error('unexpected element')
      if (e.id === ID.TIMECODE) {
        if (e.body + e.size > b.length) break
        this.clusterTime = readUint(b, e.body, e.size)
      } else if (e.id === ID.SIMPLE_BLOCK || e.id === ID.BLOCK) {
        if (e.body + 4 > b.length) break
        const time = this.clusterTime + (((b[e.body + 1] << 8 | b[e.body + 2]) << 16) >> 16)   // track number on one byte: there are two tracks
        this.end = Math.max(this.end, time)
        if (e.id === ID.SIMPLE_BLOCK && !this.cued && b[e.body + 3] & 0x80 && b[e.body] === (0x80 | this.video)) {
          this.cues.push({ time, at: this.clusterAt })
          this.cued = true
        }
      }
      at = e.body
      this.skip = e.size
    }
    this.out += at
    this.buf = b.slice(at)
    return b.subarray(0, at)
  }
}

/** The whole file from its chunks, all in RAM. */
export function finishWebm(chunks: Uint8Array[]): Uint8Array {
  const w = new WebmIndexer()
  const body = join(...chunks.map(c => w.push(c)))
  const end = w.finish()
  if (!end) return join(...chunks)
  const all = join(body, end.tail)
  for (const p of end.patches) all.set(p.bytes, p.at)
  return all
}

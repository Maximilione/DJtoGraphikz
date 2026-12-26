/**
 * HAP container glue: the only file that touches mp4box, fetch and byte
 * ranges. `hap.ts` decodes an already-read frame; this demuxes just enough
 * of a QuickTime/.mov to know whether its video track is HAP and, if so,
 * fetches one frame's raw bytes at a time off disk (over djg-media, whose
 * handler answers Range requests itself — see src/main/mediaRange.ts).
 *
 * The moov box is found by walking the top-level box headers (16 bytes
 * each, so a non-fast-start file never streams its media) and handed to
 * mp4box alone; that gives the full sample table (offset/size/cts per
 * frame): it comes entirely from the stbl boxes (stsz/stco/stts), which are
 * codec-agnostic. A file whose first box is not QuickTime/MP4 (webm, mkv)
 * is never read past its first 16 bytes. The frame bytes
 * themselves are fetched on demand, one Range request per frame, never all
 * held in memory at once — a multi-GB clip stays cheap.
 *
 * ponytail: width/height for an unrecognized fourcc (which every HAP one is, as
 * far as mp4box is concerned — it falls back to a generic SampleEntry with
 * no VisualSampleEntry fields parsed) are read by hand from the sample
 * entry's fixed byte layout, the same for every codec — see the comment at
 * the fetch below.
 */
import { createFile } from 'mp4box'
import { decodeHapFrame, HAP_FOURCCS, HAP_MAX_DIMENSION, type HapFourcc, type HapFrame } from './hap'

/** First box of a QuickTime/MP4 file. Anything else (webm, mkv, ogg) is never hunted for a moov. */
const CONTAINER_MAGIC = new Set(['ftyp', 'moov', 'mdat', 'wide', 'free'])
/** Top-level boxes walked while looking for the moov: a real file has a handful. */
const MAX_TOP_BOXES = 64
/** The whole moov is read in one piece: a few MB even for an hour-long clip. */
const MAX_MOOV_BYTES = 64 * 1024 * 1024
/** 2h20 at 60 fps. mp4box builds one object per declared sample. */
export const MAX_SAMPLES = 500_000

/** A clip that IS HAP and cannot play: <video> would fail on it too, so it is an error and not a fallback. */
export class HapClipError extends Error {}

function mediaUrl(path: string): string { return `djg-media://f/?p=${encodeURIComponent(path)}` }

/**
 * Only a 206 is a range: a 200 is the whole file, and reading that as "these
 * are the bytes I asked for" would pull a multi-GB clip into memory.
 */
async function fetchRangeRes(path: string, start: number, endInclusive: number): Promise<Response> {
  const res = await fetch(mediaUrl(path), { headers: { Range: `bytes=${start}-${endInclusive}` } })
  if (res.status !== 206) {
    void res.body?.cancel().catch(() => {})
    throw new Error(`HAP: lettura file fallita (HTTP ${res.status}, atteso 206): ${path}`)
  }
  return res
}

async function fetchRange(path: string, start: number, endInclusive: number): Promise<Uint8Array> {
  return new Uint8Array(await (await fetchRangeRes(path, start, endInclusive)).arrayBuffer())
}

const u32 = (b: Uint8Array, o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0
const fourccAt = (b: Uint8Array, o: number) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3])

/**
 * The largest sample count an stsz box in this moov declares. A 20-byte stsz
 * with a constant sample size and a count of 2^32-1 makes mp4box loop four
 * billion times with nothing left to read: found by its fourcc wherever it
 * sits, because mp4box parses a known box at any depth.
 */
export function declaredSamples(moov: Uint8Array): number {
  let max = 0
  for (let i = 4; i + 16 <= moov.length; i++) {
    // 's','t','s','z' then version 0 — the only version mp4box loops on
    if (moov[i] === 0x73 && moov[i + 1] === 0x74 && moov[i + 2] === 0x73 && moov[i + 3] === 0x7a && moov[i + 4] === 0) {
      max = Math.max(max, u32(moov, i + 12))
    }
  }
  return max
}

/**
 * Blanks, in place, every track of the moov that says it is not video: a PCM
 * track declares one sample per audio instant, 48000 a second, and past ten
 * seconds a sound clip was refused by MAX_SAMPLES. Lengths stay as they are
 * (offsets into the moov are used later); a track with no readable handler
 * is left alone, so the limit still holds on it.
 */
function dropOtherTracks(moov: Uint8Array) {
  const boxes = (from: number, to: number) => {
    const out: { type: string; start: number; end: number }[] = []
    for (let p = from; p + 8 <= to;) {
      const size = u32(moov, p)
      if (size < 8 || p + size > to) break
      out.push({ type: fourccAt(moov, p + 4), start: p, end: p + size })
      p += size
    }
    return out
  }
  for (const trak of boxes(8, moov.length)) {
    if (trak.type !== 'trak') continue
    const mdia = boxes(trak.start + 8, trak.end).find(b => b.type === 'mdia')
    const hdlr = mdia && boxes(mdia.start + 8, mdia.end).find(b => b.type === 'hdlr')
    // header 8, version and flags 4, pre_defined (component type) 4, then the handler
    if (!hdlr || hdlr.start + 20 > hdlr.end || fourccAt(moov, hdlr.start + 16) === 'vide') continue
    moov.fill(0, trak.start + 8, trak.end)
    moov.set([0x66, 0x72, 0x65, 0x65], trak.start + 4)   // 'free'
  }
}

/**
 * Walks the top-level boxes by their headers alone (16 bytes each) and
 * returns the moov, whole. null when this is not a QuickTime/MP4 file, or
 * when it is one nobody should feed to a parser. Throws when the file cannot
 * be read: that says nothing about what it is.
 */
async function readMoov(path: string): Promise<Uint8Array | null> {
  const res = await fetchRangeRes(path, 0, 15)
  const size = Number((res.headers.get('content-range') ?? '').split('/')[1])
  let head: Uint8Array = new Uint8Array(await res.arrayBuffer())
  if (!(size >= 16) || head.length < 16 || !CONTAINER_MAGIC.has(fourccAt(head, 4))) return null

  let pos = 0
  for (let i = 0; i < MAX_TOP_BOXES; i++) {
    let boxSize = u32(head, 0)
    if (boxSize === 1) boxSize = u32(head, 8) * 0x100000000 + u32(head, 12)   // 64-bit largesize
    else if (boxSize === 0) boxSize = size - pos                               // "to the end of the file"
    if (boxSize < 8 || pos + boxSize > size) return null
    if (fourccAt(head, 4) === 'moov') {
      return boxSize > MAX_MOOV_BYTES ? null : fetchRange(path, pos, pos + boxSize - 1)
    }
    pos += boxSize
    if (pos + 16 > size) return null
    head = await fetchRange(path, pos, pos + 15)
    if (head.length < 16) return null
  }
  return null
}

interface HapSample { offset: number; size: number; cts: number }

export interface HapTrack {
  fourcc: HapFourcc
  width: number
  height: number
  durationSec: number
  /** Index of the sample nearest-below `timeSec` — what frameAt would fetch, without fetching it. */
  indexAt(timeSec: number): number
  /** Decoded block buffers for the sample nearest-below `timeSec`. */
  frameAt(timeSec: number): Promise<HapFrame>
}

/**
 * One decoder worker per window, shared by every clip: Snappy on a 4K HapY
 * frame takes 20 ms and more, longer than a 60 fps frame. undefined = not
 * started yet, null = not available (node, or it failed to start): decoded here.
 */
let worker: Worker | null | undefined
let lastJob = 0
const jobs = new Map<number, { resolve: (f: HapFrame) => void; reject: (e: Error) => void }>()

function startWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null
  try {
    const w = new Worker(new URL('./hap.worker.ts', import.meta.url), { type: 'module' })
    w.onmessage = (e: MessageEvent<{ id: number; frame?: HapFrame; error?: string }>) => {
      const { id, frame, error } = e.data
      const job = jobs.get(id)
      jobs.delete(id)
      if (frame) job?.resolve(frame)
      else job?.reject(new Error(error))
    }
    // nobody waits for ever: the frames in flight fail, the next ones are decoded here
    const fail = (e: Event) => {
      e.preventDefault()
      w.terminate()
      worker = null
      for (const job of jobs.values()) job.reject(new Error('HAP: decodificatore in background non disponibile'))
      jobs.clear()
    }
    w.onerror = fail
    w.onmessageerror = fail
    return w
  } catch { return null }
}

/** `raw` must own its buffer: it is moved to the worker, not copied. */
async function decodeFrame(raw: Uint8Array, fourcc: HapFourcc, width: number, height: number): Promise<HapFrame> {
  if (worker === undefined) worker = startWorker()
  const w = worker
  if (!w) return decodeHapFrame(raw, fourcc, width, height)
  return new Promise((resolve, reject) => {
    const id = ++lastJob
    jobs.set(id, { resolve, reject })
    w.postMessage({ id, raw, fourcc, width, height }, [raw.buffer])
  })
}

/** Rightmost sample whose cts is <= target — frames are all-intra, so any one is a valid seek target. */
function sampleIndexAt(samples: HapSample[], cts: number): number {
  let lo = 0, hi = samples.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (samples[mid].cts <= cts) lo = mid; else hi = mid - 1
  }
  return lo
}

/**
 * Opens `path` as a QuickTime container and inspects its first video track.
 * - Not HAP at all (or no usable moov: not a QuickTime file, moov missing or
 *   oversized, an absurd sample count) → null: caller falls back to the
 *   plain <video> path.
 * - A HAP clip whose size can't be read or is too big, or that has no
 *   samples → throws HapClipError: a <video> fallback would also fail, just
 *   silently.
 * - Anything else that throws (unreadable file, a moov mp4box chokes on) is
 *   not known to be HAP: HapPlayer sends it to <video> as well.
 */
export async function probeHapTrack(path: string): Promise<HapTrack | null> {
  const moov = await readMoov(path)
  if (!moov) return null
  dropOtherTracks(moov)
  if (declaredSamples(moov) > MAX_SAMPLES) return null

  // mp4box gets the moov and nothing else, as if the file started there: the
  // sample table holds absolute file offsets, so they come out right anyway,
  // and no other top-level box ever reaches the parser.
  const mp4box = createFile() as ReturnType<typeof createFile> & { moov?: any }
  const ab = moov.buffer.slice(moov.byteOffset, moov.byteOffset + moov.byteLength) as ArrayBuffer & { fileStart: number }
  ab.fileStart = 0
  mp4box.appendBuffer(ab as Parameters<typeof mp4box.appendBuffer>[0])

  const trak = mp4box.moov?.traks?.find((t: any) => t.mdia?.hdlr?.handler === 'vide')
  if (!trak) return null
  const entry = trak.mdia.minf.stbl.stsd.entries[0]
  const fourcc: string = entry.type

  if (!(HAP_FOURCCS as readonly string[]).includes(fourcc)) return null // some other codec entirely — plain <video> path

  // mp4box only parses width/height for codecs it recognizes as a
  // VisualSampleEntry subclass; HAP fourccs fall back to a generic SampleEntry
  // with none of that. The fixed layout is the same for every codec though:
  // 8 bytes of SampleEntry header (reserved + data_reference_index), then
  // VisualSampleEntry's pre_defined/reserved/pre_defined (16 bytes), then
  // width (uint16 BE) and height (uint16 BE) — 24 and 26 bytes into the box
  // body, 32 and 34 from the box start (8 bytes of size + fourcc).
  // Counted from entry.start alone: mp4box's hdr_size for a sample entry is
  // 16, not 8 (it includes reserved + data_reference_index), so adding it
  // read the horizontal resolution (72 dpi) as the width and 0 as the height
  // — every HAP clip was refused here even with the protocol working.
  // entry.start counts from the start of the moov, which is what mp4box was given.
  const at = entry.start + 32
  const width = at + 4 <= moov.length ? (moov[at] << 8) | moov[at + 1] : 0
  const height = at + 4 <= moov.length ? (moov[at + 2] << 8) | moov[at + 3] : 0
  if (!width || !height) throw new HapClipError(`HAP: impossibile leggere larghezza/altezza della clip: ${path}`)
  if (width > HAP_MAX_DIMENSION || height > HAP_MAX_DIMENSION) throw new HapClipError(`HAP: clip ${width}x${height}, il massimo è ${HAP_MAX_DIMENSION} per lato: ${path}`)

  const timescale: number = trak.mdia.mdhd.timescale
  const samples: HapSample[] = trak.samples.map((s: any) => ({ offset: s.offset, size: s.size, cts: s.cts }))
  if (samples.length === 0) throw new HapClipError(`HAP: nessun campione nella track video: ${path}`)
  const durationSec = trak.mdia.mdhd.duration / timescale

  return {
    fourcc: fourcc as HapFourcc,
    width, height, durationSec,
    indexAt(timeSec: number) { return sampleIndexAt(samples, Math.max(0, timeSec) * timescale) },
    async frameAt(timeSec: number) {
      const cts = Math.max(0, timeSec) * timescale
      const s = samples[sampleIndexAt(samples, cts)]
      const raw = await fetchRange(path, s.offset, s.offset + s.size - 1)
      return decodeFrame(raw, fourcc as HapFourcc, width, height)
    },
  }
}

/**
 * Lifecycle wrapper around probeHapTrack, mirroring SequencePlayer's
 * ready()/show() shape so Engine.ts's deck-video tick reads the same way for
 * both. `ready()` resolves with status 'not-hap' for a file that isn't HAP,
 * and for any probe failure on a file not known to be HAP (caller falls back
 * to <video>, which reports its own error if it cannot play it either: the
 * deck is never left black by the probe). It rejects only for a clip that IS
 * HAP and cannot be decoded (HapClipError).
 */
const MAX_FRAME_FAILURES = 30

export class HapPlayer {
  width = 0
  height = 0
  durationSec = 0
  fourcc: HapFourcc | null = null
  /** Latest decoded frame, and the clip time it was decoded for. */
  frame: HapFrame | null = null
  bufferTime = -1
  /** 'pending' while the probe is in flight; the caller shows nothing meanwhile, same as a sequence's first frame. */
  status: 'pending' | 'hap' | 'not-hap' | 'error' = 'pending'
  /** 'not-hap' only because the probe could not read or parse the file: worth asking again later. */
  probeFailed = false
  private track: HapTrack | null = null
  private pending = false
  private lastRequested = -1
  private dead = false
  private failures = 0
  /** Set by the owner: called once, when the clip is given up on after MAX_FRAME_FAILURES unreadable frames in a row. */
  onError: ((err: unknown) => void) | null = null

  constructor(readonly path: string) {}

  async ready(): Promise<void> {
    try {
      this.track = await probeHapTrack(this.path)
      if (this.track) { this.width = this.track.width; this.height = this.track.height; this.fourcc = this.track.fourcc; this.durationSec = this.track.durationSec }
      if (!this.dead) this.status = this.track ? 'hap' : 'not-hap'
    } catch (err) {
      if (err instanceof HapClipError) {
        if (!this.dead) this.status = 'error'
        throw err
      }
      // the probe is a detour for HAP, never a gate in front of <video>
      console.warn('[HAP] probe fallito, si prova con <video>:', this.path, err)
      this.probeFailed = true
      if (!this.dead) this.status = 'not-hap'
    }
  }

  /**
   * Per frame: request the frame for this clip time. Drops overlapping requests instead of queuing — a slow fetch skips frames, it never backs up.
   * Keyed on the sample index, not the time: a 25 fps clip on a 60 fps output asks for the same sample 2-3 ticks in a row, and each repeat
   * would be a fetch, a snappy decode, a fresh buffer and (since bufferTime moved) a texture re-upload of identical pixels.
   */
  show(timeSec: number) {
    if (this.dead || !this.track || this.pending) return
    const idx = this.track.indexAt(timeSec)
    if (idx === this.lastRequested) return
    this.lastRequested = idx
    this.pending = true
    this.track.frameAt(timeSec).then(buf => {
      this.pending = false
      this.failures = 0
      if (!this.dead) { this.frame = buf; this.bufferTime = timeSec }
    }).catch(err => {
      if (this.dead) return
      this.pending = false
      this.lastRequested = -1   // retry on the next tick: a still or a paused clip would stay blank
      // ...but not forever: a file gone or corrupt used to be fetched and logged 60 times a second
      if (++this.failures === 1) console.error('[HAP] frame illeggibile:', this.path, err)
      if (this.failures < MAX_FRAME_FAILURES) return
      if (this.dead || this.status === 'error') return
      this.status = 'error'
      this.onError?.(err)
    })
  }

  dispose() { this.dead = true }
}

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
 * ponytail: width/height for an unrecognized fourcc (which Hap1/Hap5 are, as
 * far as mp4box is concerned — it falls back to a generic SampleEntry with
 * no VisualSampleEntry fields parsed) are read by hand from the sample
 * entry's fixed byte layout, the same for every codec — see the comment at
 * the fetch below.
 */
import { createFile } from 'mp4box'
import { decodeHapFrame, HAP_FOURCC_FORMAT, HAP_MAX_DIMENSION, HAP_UNSUPPORTED_FOURCCS, type HapFormat } from './hap'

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
 * Walks the top-level boxes by their headers alone (16 bytes each) and
 * returns the moov, whole. null when this is not a QuickTime/MP4 file, or
 * when it is one nobody should feed to a parser.
 */
async function readMoov(path: string): Promise<Uint8Array | null> {
  let res: Response
  try { res = await fetchRangeRes(path, 0, 15) } catch { return null }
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
  fourcc: 'Hap1' | 'Hap5'
  format: HapFormat
  width: number
  height: number
  durationSec: number
  /** Index of the sample nearest-below `timeSec` — what frameAt would fetch, without fetching it. */
  indexAt(timeSec: number): number
  /** Decoded DXT1/DXT5 block buffer for the sample nearest-below `timeSec`. */
  frameAt(timeSec: number): Promise<Uint8Array>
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
 * - A real HAP fourcc this batch doesn't decode (HapY/HapM/HapA/Hap7/HapH) →
 *   throws HapClipError, with the exact codec name: a <video> fallback would
 *   also fail, just silently, which is the whole bug this batch fixes.
 * - Anything else that throws (unreadable file, a moov mp4box chokes on) is
 *   not known to be HAP: HapPlayer sends it to <video> as well.
 */
export async function probeHapTrack(path: string): Promise<HapTrack | null> {
  const moov = await readMoov(path)
  if (!moov || declaredSamples(moov) > MAX_SAMPLES) return null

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

  if (!(fourcc in HAP_FOURCC_FORMAT)) {
    if (fourcc in HAP_UNSUPPORTED_FOURCCS) {
      throw new HapClipError(`HAP: ${HAP_UNSUPPORTED_FOURCCS[fourcc]} non è decodificato in questo batch — converti la clip in Hap1/Hap5 o in H.264.`)
    }
    return null // some other codec entirely — plain <video> path
  }
  const format = HAP_FOURCC_FORMAT[fourcc]

  // mp4box only parses width/height for codecs it recognizes as a
  // VisualSampleEntry subclass; Hap1/Hap5 fall back to a generic SampleEntry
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
    fourcc: fourcc as 'Hap1' | 'Hap5',
    format, width, height, durationSec,
    indexAt(timeSec: number) { return sampleIndexAt(samples, Math.max(0, timeSec) * timescale) },
    async frameAt(timeSec: number) {
      const cts = Math.max(0, timeSec) * timescale
      const s = samples[sampleIndexAt(samples, cts)]
      const raw = await fetchRange(path, s.offset, s.offset + s.size - 1)
      return decodeHapFrame(raw, fourcc as 'Hap1' | 'Hap5', width, height)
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
  format: HapFormat | null = null
  durationSec = 0
  /** Latest decoded DXT buffer, and the clip time it was decoded for. */
  buffer: Uint8Array | null = null
  bufferTime = -1
  /** 'pending' while the probe is in flight; the caller shows nothing meanwhile, same as a sequence's first frame. */
  status: 'pending' | 'hap' | 'not-hap' | 'error' = 'pending'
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
      if (this.track) { this.width = this.track.width; this.height = this.track.height; this.format = this.track.format; this.durationSec = this.track.durationSec }
      if (!this.dead) this.status = this.track ? 'hap' : 'not-hap'
    } catch (err) {
      if (err instanceof HapClipError) {
        if (!this.dead) this.status = 'error'
        throw err
      }
      // the probe is a detour for HAP, never a gate in front of <video>
      console.warn('[HAP] probe fallito, si prova con <video>:', this.path, err)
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
      if (!this.dead) { this.buffer = buf; this.bufferTime = timeSec }
    }).catch(err => {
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

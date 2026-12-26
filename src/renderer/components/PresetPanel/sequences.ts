/**
 * Sequences: an ordered list of saved looks, each held for its own time.
 *
 * This replaces the old playlist, which kept one interval for the whole list —
 * you could not say "this one for 16 beats, the next for 64" — and could only
 * ever be built, never reopened. Old playlists still load: migrate() turns them
 * into sequences whose steps all inherit the list-wide interval.
 */
import type { Preset, TransitionType, GifSyncMode, OverlayBlend } from '@engine/Engine'
import { presetShapeOk } from '@engine/EffectParams'
import { imageMime, IMAGE_RE } from '../../../shared/mediaFormats'
import { OVERLAY_DEFAULTS } from './sequencePlayer'

export const STORAGE_KEY_PLAYLISTS = 'djtographikz-playlists'

/**
 * A graphic that comes up with a step: image, GIF (an image with gifSync) or
 * text. Images point at the media library (`path`) so the sequence stays small
 * in storage; `dataUrl` is honoured too for sequences imported from elsewhere.
 */
export interface StepOverlay {
  kind: 'image' | 'gif' | 'text'
  name: string
  dataUrl?: string
  path?: string
  /** Only inside an exported file: the key of this picture in the bundle's `media` */
  media?: string
  text?: string
  color?: string
  opacity: number
  scale: number
  offsetX: number
  offsetY: number
  gifSync?: GifSyncMode
  /** Absent = mix, in the scene, gone with BLACK: see OverlayItem */
  blend?: OverlayBlend
  clean?: boolean
  overBlack?: boolean
}

export interface SequenceStep {
  name: string
  preset: Preset
  thumb?: string
  /** Held for this many seconds (mode 'timer') or beats (mode 'beats') */
  hold: number
  /** Transition INTO this step; undefined = leave whatever is set globally */
  transition?: TransitionType
  /** Graphics shown for this step only; absent = no sequence graphics */
  overlays?: StepOverlay[]
}

/**
 * timer/beats advance on their own; 'track' waits for the next song, 'manual'
 * only moves with Avanti/Indietro. The last two ignore `hold`.
 */
export type SequenceMode = 'timer' | 'beats' | 'track' | 'manual'

export interface Sequence {
  name: string
  steps: SequenceStep[]
  loop: boolean
  mode: SequenceMode
  /** Hold given to newly added steps */
  defaultHold: number
}

/** Anything that has ever been written to storage, old shapes included */
type StoredSequence = Partial<Sequence> & {
  presets?: Preset[]
  advanceMode?: 'timer' | 'beats'
  advanceInterval?: number
}

const TIMER_LIMITS = { min: 1, max: 120, unit: 's' } as const
export const HOLD_LIMITS: Record<SequenceMode, { min: number; max: number; unit: string }> = {
  timer: TIMER_LIMITS,
  beats: { min: 1, max: 128, unit: 'b' },
  // hold is ignored in these modes but is kept (clamped as seconds) so
  // switching back to Secondi does not lose what the user typed
  track: TIMER_LIMITS,
  manual: TIMER_LIMITS,
}

export const MODE_LABELS: Record<SequenceMode, string> = {
  timer: 'Secondi', beats: 'Beat', track: 'Canzone', manual: 'Manuale',
}

const MODES = new Set<string>(Object.keys(MODE_LABELS))
// a Record so a TransitionType added to the engine fails to compile here until it is listed
const TRANSITION_TYPES: Record<TransitionType, true> = { crossfade: true, 'wipe-left': true, 'wipe-down': true, radial: true, dissolve: true }
/** A name out of somebody's file: rendered, trimmed and compared as a string everywhere */
const nameOf = (...candidates: unknown[]): string => candidates.find((c): c is string => typeof c === 'string') ?? 'Senza nome'

/** Does this mode advance by itself after `hold`? */
export function usesHold(mode: SequenceMode): boolean {
  return mode === 'timer' || mode === 'beats'
}

export function clampHold(hold: number, mode: SequenceMode): number {
  const { min, max } = HOLD_LIMITS[mode]
  if (!Number.isFinite(hold)) return min
  return Math.min(max, Math.max(min, Math.round(hold)))
}

/**
 * A preset applyPreset can take: it reads `post` and `colors` as arrays. A
 * step without one used to reach the engine from a useEffect, and a throw
 * there unmounted the whole control window mid-show.
 */
const okPreset = (p: unknown): p is Preset => {
  const x = p as Preset
  return !!x && typeof x === 'object' && Array.isArray(x.post) && presetShapeOk(x)
}

const KINDS = new Set(['image', 'gif', 'text'])
const DATA_IMAGE_HEAD = /^data:image\/[\w.+-]+;base64,/
const B64_TAIL = /^[A-Za-z0-9+/]*={0,2}$/

/**
 * A base64 picture, judged by its two ends only. The whole-string regex this
 * replaces took 734 ms on one export and froze the window that runs the audio
 * analysis; main decodes leniently anyway, so the middle needs no reading.
 */
export function isImageDataUrl(v: unknown): v is string {
  if (typeof v !== 'string') return false
  const head = DATA_IMAGE_HEAD.exec(v.slice(0, 96))
  if (!head) return false
  const from = head[0].length
  return v.length > from && B64_TAIL.test(v.slice(from, from + 64).replace(/=+$/, ''))
    && B64_TAIL.test(v.slice(Math.max(from, v.length - 64)))
}

const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined)
const num = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d)

/**
 * One stored graphic → a StepOverlay, or null. A setlist file is somebody
 * else's data: a `null` in the list threw on export, and a `dataUrl` that was
 * really an http address made the step fetch it.
 */
function cleanOverlay(o: unknown): StepOverlay | null {
  const x = o as Partial<StepOverlay> | null
  if (!x || typeof x !== 'object' || !KINDS.has(x.kind as string) || typeof x.name !== 'string') return null
  const ov: StepOverlay = {
    kind: x.kind!, name: x.name,
    opacity: num(x.opacity, OVERLAY_DEFAULTS.opacity), scale: num(x.scale, OVERLAY_DEFAULTS.scale),
    offsetX: num(x.offsetX, OVERLAY_DEFAULTS.offsetX), offsetY: num(x.offsetY, OVERLAY_DEFAULTS.offsetY),
  }
  if (x.blend === 'add' || x.blend === 'screen') ov.blend = x.blend
  if (x.clean === true) ov.clean = true
  if (x.overBlack === true) ov.overBlack = true
  if (x.kind === 'text') {
    if (str(x.text)) ov.text = x.text
    if (str(x.color)) ov.color = x.color
  } else {
    if (isImageDataUrl(x.dataUrl)) ov.dataUrl = x.dataUrl
    if (str(x.path)) ov.path = x.path
    if (str(x.media)) ov.media = x.media
    if (str(x.gifSync)) ov.gifSync = x.gifSync as GifSyncMode
  }
  return ov
}

/** A name → string map out of somebody's file, or undefined; own keys only, so `__proto__` stays a plain key.
 *  `empty`: '' stays, in a look's paths it means no picture for that input */
function strMap(v: unknown, empty = false): Record<string, string> | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined
  const entries = Object.entries(v).filter(([, x]) => typeof x === 'string' && (x || empty))
  return entries.length ? Object.fromEntries(entries) : undefined
}

/** A step's look with its shader pictures (N7) reduced to plain strings */
function cleanPreset(p: Preset): Preset {
  const { customImagePaths, customImageMedia, ...rest } = p
  const paths = strMap(customImagePaths, true), media = strMap(customImageMedia)
  return { ...rest, ...(paths ? { customImagePaths: paths } : {}), ...(media ? { customImageMedia: media } : {}) }
}

/** One stored entry → a sequence, whatever version wrote it */
export function migrate(raw: StoredSequence): Sequence {
  const stored = raw.mode ?? raw.advanceMode
  const mode: SequenceMode = stored && MODES.has(stored) ? stored : 'timer'
  const defaultHold = clampHold(raw.defaultHold ?? raw.advanceInterval ?? 8, mode)
  const steps: SequenceStep[] = Array.isArray(raw.steps) && raw.steps.length
    ? raw.steps
      .filter((s): s is SequenceStep => !!s && typeof s === 'object' && okPreset(s.preset))
      .map(s => ({
        ...s,
        preset: cleanPreset(s.preset),
        name: nameOf(s.name, s.preset.name),
        // the engine indexes its shader table with this: an unknown one stays the user's own transition
        transition: typeof s.transition === 'string' && Object.hasOwn(TRANSITION_TYPES, s.transition) ? s.transition : undefined,
        // rendered as <img src>: anything but an inline picture would be a request to somebody's server
        thumb: typeof s.thumb === 'string' && s.thumb.startsWith('data:image/') ? s.thumb : undefined,
        overlays: Array.isArray(s.overlays) ? s.overlays.map(cleanOverlay).filter((o): o is StepOverlay => !!o) : undefined,
        hold: clampHold(s.hold ?? defaultHold, mode),
      }))
    // legacy playlist: every preset held for the one list-wide interval
    : (Array.isArray(raw.presets) ? raw.presets : []).filter(okPreset).map(p => ({ name: nameOf(p.name), preset: p, hold: defaultHold }))
  return {
    name: nameOf(raw.name),
    steps,
    loop: raw.loop ?? true,
    mode,
    defaultHold,
  }
}

export function migrateAll(raw: unknown): Sequence[] {
  return Array.isArray(raw) ? raw.filter(r => r && typeof r === 'object').map(migrate) : []
}

/**
 * Index of the step after `i`. Returns -1 when a non-looping sequence is over,
 * which is what tells the player to stop.
 */
export function nextIndex(i: number, length: number, loop: boolean): number {
  if (length === 0) return -1
  const next = i + 1
  if (next < length) return next
  return loop ? 0 : -1
}

/** Index of the step before `i`; a non-looping sequence stays on the first */
export function prevIndex(i: number, length: number, loop: boolean): number {
  if (length === 0) return -1
  const prev = i - 1
  if (prev >= 0) return prev
  return loop ? length - 1 : 0
}

/**
 * Index a remote surface (phone, OSC) asked for, or -1. Anything that is not a
 * whole number inside the list is refused: the phone must not be able to start
 * "sequence 7" of 3, or "NaN", or "1.5".
 */
export function validSeqIndex(v: unknown, length: number): number {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < length ? n : -1
}

/**
 * Manual step (N / Shift+N, phone): next always wraps, prev wraps only on a
 * looping sequence. Returns the same index when there is nowhere to go.
 */
export function manualStep(i: number, length: number, loop: boolean, dir: 1 | -1): number {
  const n = dir > 0 ? nextIndex(i, length, true) : prevIndex(i, length, loop)
  return n < 0 ? i : n
}

/** Move a step, returning a new array — used by the drag&drop reorder */
export function moveStep(steps: SequenceStep[], from: number, to: number): SequenceStep[] {
  if (from === to || from < 0 || to < 0 || from >= steps.length || to >= steps.length) return steps
  const next = [...steps]
  const [moved] = next.splice(from, 1)
  next.splice(to, 0, moved)
  return next
}

/**
 * Where the sequence being edited ends up after another one is deleted.
 * Deleting an entry BEFORE it shifts every later index down by one: keeping the
 * old index would make the next save overwrite somebody else's sequence.
 * -1 means "the edited one is the one that just went away".
 */
export function indexAfterRemoval(editing: number, removed: number): number {
  if (editing < 0 || editing === removed) return -1
  return editing > removed ? editing - 1 : editing
}

/**
 * The way back of indexAfterRemoval: a sequence put in at `at` (the undo of a
 * deletion) shifts every later index up by one. -1, nothing open, stays -1.
 */
export function indexAfterInsert(editing: number, at: number): number {
  return editing >= at ? editing + 1 : editing
}

/** How many sequences use this library file, as a step graphic or as a shader picture of a step's look */
export function sequencesUsing(list: Sequence[], path: string): number {
  return list.filter(s => s.steps.some(st =>
    st.overlays?.some(o => o.path === path) || Object.values(st.preset.customImagePaths ?? {}).includes(path))).length
}

/** Total run time, in seconds for 'timer' or beats for 'beats' */
export function totalHold(seq: Sequence): number {
  return seq.steps.reduce((n, s) => n + s.hold, 0)
}

// ---------------------------------------------------------------------------
// Portable export (S12). A step graphic is a path into THIS computer's media
// library: a plain export loses every image on another machine. The exported
// file therefore carries the images and GIFs once each next to the sequences,
// and every step graphic names its picture with `media` instead of a path.
// A file from before this (a bare array of sequences) still imports.
//
// The rule for paths: a step graphic is read only out of the app's library.
// Export embeds library files and nothing else; import trusts no path in the
// file — a graphic ends up pointing at a picture saved from the file, at a
// file already in this library, or it is dropped. An imported `/etc/hosts`
// used to be embedded by the next export, and `/dev/zero` never stopped reading.
// ---------------------------------------------------------------------------

export const BUNDLE_FORMAT = 'djtographikz-scalette'
/** One image/GIF above this stays out of the file (base64 makes it a third bigger again) */
export const MEDIA_CAP_BYTES = 8 * 1024 * 1024
/** All media together: past this the file is too big to be parsed back reliably */
export const MEDIA_TOTAL_CAP_BYTES = 96 * 1024 * 1024
/** A file to import above this is refused unread: the media cap in base64, plus room for the sequences */
export const BUNDLE_FILE_CAP_BYTES = Math.ceil(MEDIA_TOTAL_CAP_BYTES * 4 / 3) + 16 * 1024 * 1024

export interface SequenceBundle {
  format: typeof BUNDLE_FORMAT
  version: 2
  sequences: Sequence[]
  /** media key → data URL */
  media: Record<string, string>
}

/** Last part of a path, either separator: the name a library file is exported under */
const fileName = (path: string): string => path.split(/[\\/]/).pop() || path

/** What export and import need to know of a library file */
export interface LibraryFile { name?: string; path: string; size?: number }

/** Bytes turned to base64 between two yields: 3-aligned, so the pieces join into one valid string */
const B64_SLICE = 3 * 0x10000

/** Lets the window paint, analyse audio and run the Auto VJ between two pieces of work */
export const nextTask = (): Promise<void> => new Promise(r => setTimeout(r))

/** Decoded size of a base64 data URL, without decoding it */
export function dataUrlBytes(dataUrl: string): number {
  const b64 = dataUrl.length - dataUrl.indexOf(',') - 1
  const pad = dataUrl.endsWith('==') ? 2 : dataUrl.endsWith('=') ? 1 : 0
  return Math.floor(b64 * 3 / 4) - pad
}

/** `logo.png` → `logo-2.png`, `logo-3.png`… the first one not in `taken`, whatever the case */
export function freeName(name: string, taken: string[]): string {
  const dot = name.lastIndexOf('.')
  const stem = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : ''
  const low = new Set(taken.map(t => t.toLowerCase()))
  for (let n = 2; ; n++) {
    const candidate = `${stem}-${n}${ext}`
    if (!low.has(candidate.toLowerCase())) return candidate
  }
}

export interface PackOptions {
  /** This computer's library: only these paths are ever read; `size` spares reading a file that is over the cap */
  library: LibraryFile[]
  cap?: number
  totalCap?: number
  tick?: () => Promise<void>
  onProgress?: (done: number, total: number) => void
}

/**
 * Sequences → the pieces of the file to write (`new Blob(parts)`). `read`
 * returns the bytes of a library file. A file that is unreadable, over `cap`,
 * or that would take the total past `totalCap` is left out and named in
 * `skipped`; a graphic whose path is not in the library is never read at all
 * and is counted in `outside`. Both keep their path in the file, which only
 * means something on this computer.
 *
 * The work is cut in slices with a yield after each: twelve 8 MB GIFs used to
 * hold the control window for 280 ms each and then 0.5 s in JSON.stringify.
 */
export async function packSequences(
  seqs: Sequence[],
  read: (path: string) => Promise<ArrayBuffer | Uint8Array>,
  { library, cap = MEDIA_CAP_BYTES, totalCap = MEDIA_TOTAL_CAP_BYTES, tick = nextTask, onProgress }: PackOptions,
): Promise<{ parts: BlobPart[]; embedded: number; skipped: string[]; outside: number }> {
  const sizes = new Map(library.map(f => [f.path, f.size]))
  const wanted: { path: string; name: string }[] = []
  const seen = new Set<string>()
  let outside = 0
  const want = (path: string, name: string) => {
    if (!sizes.has(path)) { outside++; return }
    if (!seen.has(path)) { seen.add(path); wanted.push({ path, name }) }
  }
  for (const seq of seqs) for (const step of seq.steps) {
    for (const ov of step.overlays ?? []) if (ov.kind !== 'text' && ov.path && !ov.dataUrl) want(ov.path, ov.name)
    // the custom shader's pictures (N7): same library files, same media table
    for (const path of Object.values(step.preset.customImagePaths ?? {})) if (path) want(path, fileName(path))
  }

  // keyed by path, not by name: two different files called logo.png used to
  // collapse into one picture, and a file called `toString` was "already there"
  const keyOf = new Map<string, string>()
  const skipped: string[] = []
  const media: BlobPart[] = []
  let total = 0
  for (let i = 0; i < wanted.length; i++) {
    const { path, name } = wanted[i]
    onProgress?.(i + 1, wanted.length)
    const known = sizes.get(path)
    try {
      if (known !== undefined && (known > cap || total + known > totalCap)) throw new Error('over the cap')
      const buf = await read(path)
      const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf)
      if (bytes.length > cap || total + bytes.length > totalCap) throw new Error('over the cap')
      const key = [...keyOf.values()].some(k => k.toLowerCase() === name.toLowerCase()) ? freeName(name, [...keyOf.values()]) : name
      const pieces: string[] = [`${keyOf.size ? ',' : ''}${JSON.stringify(key)}:"data:${imageMime(name)};base64,`]
      for (let at = 0; at < bytes.length; at += B64_SLICE) {
        let bin = ''
        // in slices: one fromCharCode(...bytes) on megabytes overflows the stack
        for (let j = at, end = Math.min(bytes.length, at + B64_SLICE); j < end; j += 0x8000) bin += String.fromCharCode(...bytes.subarray(j, Math.min(end, j + 0x8000)))
        pieces.push(btoa(bin))
        await tick()
      }
      pieces.push('"')
      // a Blob per file: the final Blob then joins Blobs by reference instead of encoding 130 MB of text in one go
      media.push(new Blob(pieces))
      total += bytes.length
      keyOf.set(path, key)
    } catch {
      skipped.push(name)
    }
    await tick()
  }

  const packPreset = (p: Preset): Preset => {
    if (!p.customImagePaths) return p
    const all = Object.entries(p.customImagePaths)
    const paths = all.filter(([, path]) => !keyOf.has(path))
    const media = all.filter(([, path]) => keyOf.has(path)).map(([input, path]) => [input, keyOf.get(path)!])
    const { customImagePaths: _local, ...rest } = p
    return { ...rest, ...(paths.length ? { customImagePaths: Object.fromEntries(paths) } : {}), ...(media.length ? { customImageMedia: Object.fromEntries(media) } : {}) }
  }
  const out = seqs.map(seq => ({
    ...seq,
    steps: seq.steps.map(step => ({
      ...step,
      preset: packPreset(step.preset),
      ...(step.overlays ? {
        overlays: step.overlays.map(ov => {
          const key = ov.kind !== 'text' && !ov.dataUrl && ov.path ? keyOf.get(ov.path) : undefined
          if (key === undefined) return ov
          const { path: _local, ...rest } = ov
          return { ...rest, media: key }
        }),
      } : {}),
    })),
  }))
  return {
    parts: [`{"format":${JSON.stringify(BUNDLE_FORMAT)},"version":2,"sequences":${JSON.stringify(out)},"media":{`, ...media, '}}'],
    embedded: keyOf.size, skipped, outside,
  }
}

/**
 * A parsed export file, new or old → sequences plus the pictures it carries
 * (none in an old file). `refused` names what will not go near the library:
 * not a base64 image, not an image file name, over `cap`, or past `totalCap`.
 * Sizes are read off the string length: nothing is decoded here.
 * `badSteps`: steps whose look is not valid, left out.
 */
export function unpackSequences(
  raw: unknown, cap = MEDIA_CAP_BYTES, totalCap = MEDIA_TOTAL_CAP_BYTES,
): { sequences: Sequence[]; media: Map<string, string>; refused: string[]; badSteps: number } {
  const media = new Map<string, string>()
  const refused: string[] = []
  const b = (Array.isArray(raw) ? { sequences: raw } : raw) as Partial<SequenceBundle> | null
  if (!b || typeof b !== 'object') return { sequences: [], media, refused, badSteps: 0 }
  if (b.media && typeof b.media === 'object') {
    let total = 0
    for (const [key, url] of Object.entries(b.media)) {
      const size = isImageDataUrl(url) && IMAGE_RE.test(key) ? dataUrlBytes(url) : Infinity
      if (size > cap || total + size > totalCap) { refused.push(key); continue }
      total += size
      media.set(key, url)
    }
  }
  let badSteps = 0
  const sequences = (Array.isArray(b.sequences) ? b.sequences : []).flatMap((s: StoredSequence) => {
    const [seq] = migrateAll([s])
    if (!seq) return []
    const stored = Array.isArray(s.steps) && s.steps.length ? s.steps : s.presets
    if (Array.isArray(stored)) badSteps += stored.length - seq.steps.length
    return seq.steps.length ? [seq] : []   // the editor never saves an empty one: this is another file, e.g. the presets export
  })
  // The first bundles (0.85) named the picture by the graphic's own name. Only
  // when nothing in the file uses `media`: otherwise a graphic left out of the
  // file would take the picture of another one with the same name.
  if (media.size && !usedMedia(sequences).size) {
    for (const seq of sequences) for (const step of seq.steps) {
      for (const ov of step.overlays ?? []) if (ov.kind !== 'text' && !ov.dataUrl) ov.media = ov.name
    }
  }
  return { sequences, media, refused, badSteps }
}

/**
 * An export file as picked by the user → unpacked. Runs in unpack.worker.ts:
 * a 128 MB file held the window for ~84 ms in JSON.parse alone, a visible
 * stall on the projector. Throws on a file that is not JSON.
 */
export async function readBundle(file: Blob): Promise<ReturnType<typeof unpackSequences>> {
  return unpackSequences(JSON.parse(await file.text()))
}

/** How many presets use a shader picture that is not in `library`: their export carries paths, not pictures */
export function missingImages(presets: Preset[], library: Set<string>): number {
  return presets.filter(p => Object.values(strMap(p.customImagePaths) ?? {}).some(path => !library.has(path))).length
}

/** The media keys the steps actually use: a picture no step shows is not worth a place in the library */
export function usedMedia(seqs: Sequence[]): Set<string> {
  const used = new Set<string>()
  for (const seq of seqs) for (const step of seq.steps) {
    for (const ov of step.overlays ?? []) if (ov.kind !== 'text' && !ov.dataUrl && ov.media) used.add(ov.media)
    for (const key of Object.values(step.preset.customImageMedia ?? {})) used.add(key)
  }
  return used
}

/**
 * Imported sequences → sequences that only point into this computer's library.
 * `saved`: media key → where main wrote it; `library`: every path the library
 * lists. Per graphic, in this order: an inline picture within `cap` stays
 * inline; a picture saved from the file is `repointed`; a path that is one of
 * this library's own files is `kept`; anything else is `dropped` — the graphic
 * goes, the step stays. No path from the file survives on its own word.
 */
export function localizeSequences(
  seqs: Sequence[], saved: Map<string, string>, library: Set<string>, cap = MEDIA_CAP_BYTES,
): { sequences: Sequence[]; repointed: number; kept: number; dropped: number } {
  let repointed = 0, kept = 0, dropped = 0
  const local = (ov: StepOverlay): StepOverlay | null => {
    const { path, media, dataUrl, ...rest } = ov
    if (ov.kind === 'text') return rest
    if (dataUrl && dataUrlBytes(dataUrl) <= cap) return { ...rest, dataUrl }
    const here = media && saved.get(media)
    if (here) { repointed++; return { ...rest, path: here } }
    if (path && library.has(path)) { kept++; return { ...rest, path } }
    dropped++
    return null
  }
  // the shader's pictures by the same rules: from the file, or this library's own file, or gone
  const localPreset = (p: Preset): Preset => {
    const { customImagePaths, customImageMedia, ...rest } = p
    if (!customImagePaths && !customImageMedia) return p
    const paths = new Map<string, string>()
    for (const [input, key] of Object.entries(customImageMedia ?? {})) {
      const here = saved.get(key)
      if (here) { paths.set(input, here); repointed++ }
    }
    for (const [input, path] of Object.entries(customImagePaths ?? {})) {
      if (paths.has(input)) continue
      if (!path) paths.set(input, '')
      else if (library.has(path)) { paths.set(input, path); kept++ }
    }
    dropped += new Set([...Object.keys(customImageMedia ?? {}), ...Object.keys(customImagePaths ?? {})]).size - paths.size
    return paths.size ? { ...rest, customImagePaths: Object.fromEntries(paths) } : rest
  }
  const sequences = seqs.map(seq => ({
    ...seq,
    steps: seq.steps.map(step => ({
      ...step,
      preset: localPreset(step.preset),
      ...(step.overlays ? { overlays: step.overlays.map(local).filter((o): o is StepOverlay => !!o) } : {}),
    })),
  }))
  return { sequences, repointed, kept, dropped }
}

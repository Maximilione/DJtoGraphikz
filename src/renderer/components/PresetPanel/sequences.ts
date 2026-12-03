/**
 * Sequences: an ordered list of saved looks, each held for its own time.
 *
 * This replaces the old playlist, which kept one interval for the whole list —
 * you could not say "this one for 16 beats, the next for 64" — and could only
 * ever be built, never reopened. Old playlists still load: migrate() turns them
 * into sequences whose steps all inherit the list-wide interval.
 */
import type { Preset, TransitionType, GifSyncMode } from '@engine/Engine'
import { imageMime } from '../../../shared/mediaFormats'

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
  text?: string
  color?: string
  opacity: number
  scale: number
  offsetX: number
  offsetY: number
  gifSync?: GifSyncMode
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
  return !!x && typeof x === 'object' && Array.isArray(x.post) && Array.isArray(x.colors) && x.colors.length >= 3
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
        name: typeof s.name === 'string' ? s.name : (s.preset.name ?? 'Senza nome'),
        overlays: Array.isArray(s.overlays) ? s.overlays : undefined,
        hold: clampHold(s.hold ?? defaultHold, mode),
      }))
    // legacy playlist: every preset held for the one list-wide interval
    : (Array.isArray(raw.presets) ? raw.presets : []).filter(okPreset).map(p => ({ name: p.name, preset: p, hold: defaultHold }))
  return {
    name: raw.name ?? 'Senza nome',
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

/** Total run time, in seconds for 'timer' or beats for 'beats' */
export function totalHold(seq: Sequence): number {
  return seq.steps.reduce((n, s) => n + s.hold, 0)
}

// ---------------------------------------------------------------------------
// Portable export (S12). A step graphic is a path into THIS computer's media
// library: a plain export loses every image on another machine. The exported
// file therefore carries the images and GIFs once each, keyed by name, next to
// the sequences; the steps themselves are written exactly as they are stored.
// A file from before this (a bare array of sequences) still imports.
// ---------------------------------------------------------------------------

export const BUNDLE_FORMAT = 'djtographikz-scalette'
/** One image/GIF above this stays out of the file (base64 makes it a third bigger again) */
export const MEDIA_CAP_BYTES = 8 * 1024 * 1024
/** All media together: past this the file is too big to be parsed back reliably */
export const MEDIA_TOTAL_CAP_BYTES = 96 * 1024 * 1024

export interface SequenceBundle {
  format: typeof BUNDLE_FORMAT
  version: 2
  sequences: Sequence[]
  /** file name in the library → data URL */
  media: Record<string, string>
}

const DATA_IMAGE_RE = /^data:image\/[\w.+-]+;base64,[A-Za-z0-9+/]*={0,2}$/

function toDataUrl(bytes: Uint8Array, name: string): string {
  let bin = ''
  // in slices: one fromCharCode(...bytes) on megabytes overflows the stack
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return `data:${imageMime(name)};base64,${btoa(bin)}`
}

/** Decoded size of a base64 data URL, without decoding it */
export function dataUrlBytes(dataUrl: string): number {
  const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1)
  const pad = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0
  return Math.floor(b64.length * 3 / 4) - pad
}

/**
 * Sequences → the object to write to disk. `read` returns the bytes of a
 * library file. A file that is unreadable, over `cap`, or that would take the
 * total past `totalCap` is left out and named in `skipped`: its steps keep
 * the path, as before.
 */
export async function packSequences(
  seqs: Sequence[],
  read: (path: string) => Promise<ArrayBuffer | Uint8Array>,
  cap = MEDIA_CAP_BYTES,
  totalCap = MEDIA_TOTAL_CAP_BYTES,
): Promise<{ bundle: SequenceBundle; skipped: string[] }> {
  const media: Record<string, string> = {}
  const skipped = new Set<string>()
  let total = 0
  for (const seq of seqs) for (const step of seq.steps) for (const ov of step.overlays ?? []) {
    if (ov.kind === 'text' || !ov.path || ov.dataUrl || ov.name in media || skipped.has(ov.name)) continue
    try {
      const bytes = new Uint8Array(await read(ov.path))
      if (bytes.length > cap || total + bytes.length > totalCap) { skipped.add(ov.name); continue }
      total += bytes.length
      media[ov.name] = toDataUrl(bytes, ov.name)
    } catch {
      skipped.add(ov.name)
    }
  }
  return { bundle: { format: BUNDLE_FORMAT, version: 2, sequences: seqs, media }, skipped: [...skipped] }
}

/** A parsed export file, new or old → sequences plus the media it carries (none in an old file) */
export function unpackSequences(raw: unknown): { sequences: Sequence[]; media: Record<string, string> } {
  if (Array.isArray(raw)) return { sequences: migrateAll(raw), media: {} }
  const b = raw as Partial<SequenceBundle> | null
  if (!b || typeof b !== 'object') return { sequences: [], media: {} }
  const media: Record<string, string> = {}
  if (b.media && typeof b.media === 'object') {
    for (const [name, url] of Object.entries(b.media)) {
      if (typeof url === 'string' && DATA_IMAGE_RE.test(url)) media[name] = url
    }
  }
  return { sequences: migrateAll(b.sequences), media }
}

/** `logo.png` → `logo-2.png`, `logo-3.png`… the first one not in `taken` */
export function freeName(name: string, taken: string[]): string {
  const dot = name.lastIndexOf('.')
  const stem = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : ''
  for (let n = 2; ; n++) {
    const candidate = `${stem}-${n}${ext}`
    if (!taken.includes(candidate)) return candidate
  }
}

/** Point the imported steps at where their media now lives (`saved`: name → local path) */
export function repointMedia(seqs: Sequence[], saved: Record<string, string>): Sequence[] {
  return seqs.map(seq => ({
    ...seq,
    steps: seq.steps.map(step => step.overlays ? {
      ...step,
      overlays: step.overlays.map(ov => (ov.kind !== 'text' && !ov.dataUrl && Object.hasOwn(saved, ov.name) ? { ...ov, path: saved[ov.name] } : ov)),
    } : step),
  }))
}

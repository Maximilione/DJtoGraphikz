import type { EngineState } from '@engine/Engine'
import { isVjPace, type VjPace } from './phoneCmd'

/**
 * What the session snapshot leaves out or must not carry whole. Pure, so
 * check-phoneseq.mjs can walk it.
 */

/** Shader pictures of the restored session, still being read back from the library */
export interface PendingImages { shader: string; paths: Record<string, string> }

type ImageState = Pick<EngineState, 'customShader' | 'customImages' | 'customImageInputs' | 'customImagePaths'>

/** The look the idle on silence faded away from: what is needed to bring it back, and to save it meanwhile */
export type LookBefore = ImageState & Pick<EngineState, 'activeEffect' | 'customParams'>

export function lookOf({ activeEffect, customShader, customParams, customImageInputs, customImages, customImagePaths }: LookBefore): LookBefore {
  return { activeEffect, customShader, customParams, customImageInputs, customImages, customImagePaths }
}

/**
 * The shader pictures as the snapshot keeps them: by path when they are in the
 * library, in base64 only when they are nowhere else, and only for the inputs
 * the shader on the wall has. A 3 MB photo used to take most of the storage
 * quota, and every other save then failed. A path still being read back stays:
 * a write in that moment must not forget the picture.
 */
export function sessionImages(s: ImageState, pending: PendingImages | null): Pick<ImageState, 'customImages' | 'customImagePaths'> {
  const inputs = s.customImageInputs ?? [], images = s.customImages ?? {}
  const paths: Record<string, string> = { ...s.customImagePaths }
  if (pending && pending.shader === s.customShader) {
    for (const [n, p] of Object.entries(pending.paths)) if (inputs.includes(n) && !images[n]) paths[n] = p
  }
  const inline = Object.entries(images).filter(([n]) => inputs.includes(n) && !paths[n])
  return {
    customImages: inline.length ? Object.fromEntries(inline) : undefined,
    customImagePaths: Object.keys(paths).length ? paths : undefined,
  }
}

/** The pictures a snapshot names by path without carrying them; null when there is nothing to read */
export function missingImages(saved: Partial<ImageState>): PendingImages | null {
  if (!saved.customShader || !saved.customImagePaths || typeof saved.customImagePaths !== 'object') return null
  const missing = Object.entries(saved.customImagePaths).filter(([n, p]) => typeof p === 'string' && p && !saved.customImages?.[n])
  return missing.length ? { shader: saved.customShader, paths: Object.fromEntries(missing) } : null
}

/** With the Auto VJ on, Intensity and push are its own: the snapshot keeps the user's (`pre`), as switching it off does */
export function sessionDrive(state: Pick<EngineState, 'camera'>, pre: { intensity: number; push: number } | null): Partial<EngineState> {
  return pre ? { intensity: pre.intensity, ...(state.camera && { camera: { ...state.camera, push: pre.push } }) } : {}
}

// ---- the console reloaded after a crash ----
// The look comes back from the settings; who was driving the wall did not. The
// record lives in sessionStorage, which survives a crash and its reload and is
// empty at a normal start: finding one IS the crash.
const RESUME_KEY = 'djtographikz-resume'

export interface Resume {
  /** picked: the genre was chosen, so the tempo search follows it; pre: the user's Intensity and camera push from before the Auto VJ took over */
  vj: {
    genre: string; picked: boolean; held: boolean; pre: { intensity: number; push: number } | null
    /** the Auto VJ preferences that live as long as the session */
    keepColors?: boolean; pace?: VjPace
  } | null
  /** the setlist in progress: its place in the list, its name as a check, its step */
  seq: { index: number; name: string; step: number } | null
  blackout: boolean
  /** names of the overlays that were up: main takes them off the walls with the crash, the console can only say so */
  overlays: string[]
}

const whole = (x: unknown): x is number => Number.isInteger(x) && (x as number) >= 0

/** Anything malformed is dropped, field by field; null when nothing is left to resume */
export function parseResume(raw: string | null, genres: ReadonlySet<string>, sequences: readonly { name: string; steps: readonly unknown[] }[]): Resume | null {
  let r: any
  try { r = JSON.parse(raw ?? 'null') } catch { return null }
  if (!r || typeof r !== 'object') return null
  const list = whole(r.seq?.index) ? sequences[r.seq.index] : undefined
  const seq = list && list.name === r.seq.name && whole(r.seq.step) && r.seq.step < list.steps.length
    ? { index: r.seq.index, name: list.name, step: r.seq.step } : null
  // never both: the setlist wins, as it does when it starts
  const pre = r.vj?.pre
  const vj = !seq && genres.has(r.vj?.genre) ? {
    genre: r.vj.genre as string, picked: r.vj.picked === true, held: r.vj.held === true,
    pre: Number.isFinite(pre?.intensity) && Number.isFinite(pre?.push) ? { intensity: pre.intensity, push: pre.push } : null,
    ...(typeof r.vj.keepColors === 'boolean' && { keepColors: r.vj.keepColors }),
    ...(isVjPace(r.vj.pace) && { pace: r.vj.pace }),
  } : null
  const blackout = r.blackout === true
  const overlays = Array.isArray(r.overlays) ? r.overlays.filter((n: unknown): n is string => typeof n === 'string') : []
  return seq || vj || blackout || overlays.length ? { vj, seq, blackout, overlays } : null
}

/** Read once and gone: a second crash right after starts clean instead of looping */
export function takeResume(): string | null {
  try {
    const raw = sessionStorage.getItem(RESUME_KEY)
    sessionStorage.removeItem(RESUME_KEY)
    return raw
  } catch { return null }
}

let closed = false
/** For the reload that follows a restored copy: it is not a crash, and the 1 s tick must not write the record again before it */
export function clearResume(): void {
  closed = true
  takeResume()
}

export function saveResume(r: Resume): void {
  if (closed) return
  try { sessionStorage.setItem(RESUME_KEY, JSON.stringify(r)) } catch { /* storage blocked: no resume */ }
}

// Validation of remote commands (phone, OSC, MIDI). A phone can send anything:
// NaN would reach the engine as a master of NaN (black projector), an unknown id
// would land in the post chain. Pure — no engine, no DOM — so check-phone.mjs
// can walk it with hostile input.

export interface Known {
  effects: ReadonlySet<string>
  posts: ReadonlySet<string>
  transitions: ReadonlySet<string>
  blendModes: ReadonlySet<string>
  genres: ReadonlySet<string>
  sources: ReadonlySet<string>
}

export interface RemoteCmd { type: string; value?: unknown; source?: string; hold?: string; heldMs?: number; session?: string }

/**
 * Name of a phone hold in the momentary table. Per session: two phones holding
 * the same look shared one key, and the first to let go released the other's
 * hold. OSC/MIDI carry no session and keep the plain name.
 */
export const remoteHoldKey = (hold: string, session?: string): string =>
  session ? `remote:${session}:${hold}` : `remote:${hold}`

const fin = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x))
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
const str = (x: unknown, max = 64): x is string => typeof x === 'string' && x.length > 0 && x.length <= max
// `in` also finds inherited keys: {type:'constructor'} passed and `...RANGES[t]`
// spread a function — a TypeError reachable from any paired phone
const own = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k)
// what a sign cannot carry: control characters, and those that turn the writing direction round
const UNSEEN = /[\p{Cc}\p{Bidi_Control}]/gu
const SIGN_MAX = 60
/** A sign as it can go on the wall, or null: empty, or too long */
const signText = (x: unknown): string | null => {
  if (typeof x !== 'string') return null
  const t = x.replace(UNSEEN, c => /\s/.test(c) ? ' ' : '').replace(/\s+/g, ' ').trim()
  return t.length <= SIGN_MAX && /[^\p{C}\p{Z}]/u.test(t) ? t : null
}
const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i

/** [min, max] of the single-number commands */
const RANGES: Record<string, [number, number]> = {
  crossfade: [0, 1], brightness: [0, 1], intensity: [0, 1], lineBoost: [0, 1], presence: [0, 1], maskSoft: [0, 1],
  motionBlur: [0, 0.95], transitionDuration: [0, 10], bpmSet: [60, 300], colorSpeed: [0, 1], sensitivity: [0, 1],
}
const GRADE: Record<string, [number, number]> = {
  exposure: [0, 2], contrast: [0, 2], saturation: [0, 2], lift: [-0.5, 0.5], vignette: [0, 1.5],
}
const CAMERA: Record<string, [number, number]> = {
  zoom: [0.2, 4], rotation: [-180, 180], panX: [-1, 1], panY: [-1, 1], tile: [1, 8], push: [0, 1],
}
export const BARS_CHOICES = [1, 2, 4, 8, 16]
const BPM_MODES = ['auto', 'tap', 'manual']
/** Beats per LFO turn, the desktop's choices (ParamControls) */
export const LFO_RATES = [0.25, 0.5, 1, 2, 4, 8, 16, 32, 64]
const ROLLS = [4, 8, 16]
/** How long the Auto VJ's scenes last: Veloce, Normale, Calmo */
export const VJ_PACES = [0.5, 1, 2] as const
export type VjPace = (typeof VJ_PACES)[number]
export const isVjPace = (x: unknown): x is VjPace => VJ_PACES.includes(x as VjPace)

/** Booleans arrive as true/false, 1/0 (OSC floats are already thresholded upstream) */
const bool = (x: unknown): boolean | null => (typeof x === 'boolean' ? x : x === 1 ? true : x === 0 ? false : null)

/** The command with a safe value, or null when it must be dropped. */
export function sanitizeCmd(cmd: unknown, k: Known): RemoteCmd | null {
  if (!isObj(cmd) || typeof cmd.type !== 'string') return null
  const t = cmd.type
  const v = cmd.value
  const ok = (value?: unknown): RemoteCmd => {
    const out: RemoteCmd = { type: t }
    if (value !== undefined) out.value = value
    if (typeof cmd.source === 'string') out.source = cmd.source.slice(0, 32)
    if (str(cmd.hold)) out.hold = cmd.hold
    if (str(cmd.session, 16)) out.session = cmd.session   // set by the server, see remote-server /cmd
    return out
  }

  if (own(RANGES, t)) return fin(v) ? ok(clamp(v, ...RANGES[t])) : null

  switch (t) {
    case 'panic': case 'panicUndo': case 'cameraReset': case 'saveScene': case 'postClear': return ok()
    case 'magicMap': case 'intensityHit': case 'vjNext': case 'reelSave': return ok()
    case 'tap': return ok(fin(v) ? v : undefined)           // when the finger hit, on the phone's clock
    case 'beatRoll': return typeof v === 'number' && ROLLS.includes(v) ? ok(v) : null
    case 'seqNext': case 'seqPrev': case 'seqStop': return ok()
    case 'seqStart': return ok(v)                           // validSeqIndex in the player
    case 'holdAlive': return str(v) ? ok(v) : null          // the finger is still down
    case 'release': {
      if (!str(v)) return null
      const out = ok(v)
      // the phone's own measure of the hold, see momentary.release
      if (fin(cmd.heldMs) && cmd.heldMs >= 0) out.heldMs = cmd.heldMs
      return out
    }
    case 'effect': case 'deckB': case 'vjExclude': case 'vjInclude': return str(v) && k.effects.has(v) ? ok(v) : null
    case 'post': return str(v) && k.posts.has(v) ? ok(v) : null
    case 'postAmount':
      return isObj(v) && str(v.id) && k.posts.has(v.id) && fin(v.value) ? ok({ id: v.id, value: clamp(v.value, 0, 1) }) : null
    case 'postMove':
      return isObj(v) && str(v.id) && k.posts.has(v.id) && fin(v.delta) ? ok({ id: v.id, delta: v.delta < 0 ? -1 : 1 }) : null
    case 'palette':
      return Array.isArray(v) && v.length === 3 && v.every(c => typeof c === 'string' && HEX.test(c)) ? ok([v[0], v[1], v[2]]) : null
    case 'blackout': case 'freeze': case 'onlyMine': case 'keepColors': case 'transitionBeatSync': { const b = bool(v); return b === null ? null : ok(b) }
    case 'autovj': case 'vjHold': { if (v === '__toggle__') return ok(v); const b = bool(v); return b === null ? null : ok(b) }
    case 'vjPace': return isVjPace(v) ? ok(v) : null
    case 'genre': return str(v) && k.genres.has(v) ? ok(v) : null
    case 'blendMode': return str(v) && k.blendModes.has(v) ? ok(v) : null
    case 'transitionType': return str(v) && k.transitions.has(v) ? ok(v) : null
    case 'grade':
      return isObj(v) && str(v.key) && own(GRADE, v.key) && fin(v.value) ? ok({ key: v.key, value: clamp(v.value, ...GRADE[v.key]) }) : null
    case 'camera': {
      if (!isObj(v)) return null
      const out: Record<string, number> = {}
      for (const key in CAMERA) if (fin(v[key])) out[key] = clamp(v[key] as number, ...CAMERA[key])
      return Object.keys(out).length ? ok(out) : null
    }
    case 'param': return isObj(v) && str(v.key) && fin(v.value) ? ok({ key: v.key, value: v.value }) : null  // the engine clamps to the def
    case 'paramMap': {
      if (!(isObj(v) && str(v.key) && str(v.source) && k.sources.has(v.source) && fin(v.depth))) return null
      const out: Record<string, unknown> = { key: v.key, source: v.source, depth: clamp(v.depth, -1, 1) }
      if (typeof v.lfoRate === 'number' && LFO_RATES.includes(v.lfoRate)) out.lfoRate = v.lfoRate
      return ok(out)
    }
    case 'impact': {
      if (!isObj(v)) return null
      const out: Record<string, unknown> = {}
      const on = bool(v.on)
      if (on !== null) out.on = on
      if (fin(v.intensity)) out.intensity = clamp(v.intensity, 0, 1)
      return Object.keys(out).length ? ok(out) : null
    }
    case 'look': case 'lookSave': return fin(v) && Number.isInteger(v) && v >= 0 && v < 16 ? ok(v) : null
    case 'bpmMode': return typeof v === 'string' && BPM_MODES.includes(v) ? ok(v) : null
    case 'paletteStep': return v === 1 || v === -1 ? ok(v) : null
    case 'bpmScale': return v === 0.5 || v === 2 ? ok(v) : null
    case 'videoDeck': {
      if (!isObj(v)) return null
      const out: Record<string, unknown> = {}
      const en = bool(v.enabled)
      if (en !== null) out.enabled = en
      if (fin(v.clip) && Number.isInteger(v.clip) && v.clip >= 0) out.clip = v.clip   // range vs the clip count: App
      if (fin(v.barsPerClip) && BARS_CHOICES.includes(v.barsPerClip)) out.barsPerClip = v.barsPerClip
      return Object.keys(out).length ? ok(out) : null
    }
    case 'cycle': {
      if (!isObj(v)) return null
      const out: Record<string, unknown> = {}
      const en = bool(v.enabled), bs = bool(v.beatSync)
      if (en !== null) out.enabled = en
      if (bs !== null) out.beatSync = bs
      if (fin(v.intervalMs)) out.intervalMs = clamp(Math.round(v.intervalMs), 1000, 120000)
      if (fin(v.beatsPerSwitch)) out.beatsPerSwitch = clamp(Math.round(v.beatsPerSwitch), 1, 64)
      return Object.keys(out).length ? ok(out) : null
    }
    // ISF from ~/.djtographikz/isf, by file name: App checks it is in the loaded library
    case 'shader': return str(v, 128) ? ok(v) : null
    case 'overlay': {
      if (!isObj(v) || !str(v.id, 128)) return null
      const out: Record<string, unknown> = { id: v.id }
      const vis = bool(v.visible)
      if (vis !== null) out.visible = vis
      if (fin(v.opacity)) out.opacity = clamp(v.opacity, 0, 1)
      return Object.keys(out).length > 1 ? ok(out) : null
    }
    case 'overlayText': { const text = isObj(v) ? signText(v.text) : null; return text ? ok({ text }) : null }
    // a file name of the library and an overlay's id: App checks they exist
    case 'overlayLibrary': case 'overlayRemove': return str(v, 128) ? ok(v) : null
  }
  return null   // unknown type: nothing to do
}

/** Next/previous palette from the one on screen; an unknown current starts at the edge. */
export function stepPalette<T extends { colors: string[] }>(list: T[], colors: string[] | undefined, delta: number): T | null {
  if (!list.length) return null
  const cur = (colors ?? []).join(',').toLowerCase()
  const i = list.findIndex(p => p.colors.join(',').toLowerCase() === cur)
  const n = i < 0 ? (delta < 0 ? list.length - 1 : 0) : (i + (delta < 0 ? -1 : 1) + list.length) % list.length
  return list[n]
}

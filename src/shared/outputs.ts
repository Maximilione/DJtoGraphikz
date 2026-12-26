/**
 * The outputs of the show — one window per wall.
 *
 * One declaration for both sides: the renderer owns the list and hands it over
 * whole as plain JSON, main checks it again with the same sanitizer (a list
 * that skipped the renderer's check used to reach the windows as it came) and
 * makes the windows match it.
 *
 * Free of React, of localStorage and of Electron, like `venues.ts`, so the
 * rules that protect a projector are testable on their own (`yarn check:outputs`).
 *
 * What an output is *not*: part of the engine state. The state snapshot is the
 * show and reaches every window unchanged — the crop, the screen and the trim
 * are about the room.
 */
export interface OutputCfg {
  displayId: number | null
  width: number
  height: number
  /** x,y,w,h in 0..1 of the composition, y from the bottom (uv) */
  src: [number, number, number, number]
  /** LED walls crush blacks: 1 = untouched */
  gamma: number
  /** ceiling for this wall, 0..1 — a LED panel at full white is unwatchable */
  brightness: number
  /**
   * Projection mapping of this wall: TL,TR,BR,BL as x,y in 0..1 of the window.
   * Per output since two skewed projectors are skewed differently.
   */
  keystone: number[]
}

export const OUTPUTS_KEY = 'djtographikz-uscite'

/** No warp: the quad is the window. */
export const DEFAULT_KEYSTONE = [0, 0, 1, 0, 1, 1, 0, 1]

export const DEFAULT_OUTPUT: OutputCfg = {
  displayId: null, width: 1920, height: 1080, src: [0, 0, 1, 1], gamma: 1, brightness: 1,
  keystone: DEFAULT_KEYSTONE,
}

export function keystoneActive(k: number[]): boolean {
  return k.some((v, i) => Math.abs(v - DEFAULT_KEYSTONE[i]) > 0.0005)
}

/** Swaps corners by index: TL, TR, BR, BL */
const reorder = (k: number[], order: number[]) => order.flatMap(i => [k[i * 2], k[i * 2 + 1]])

/** Projector behind the screen: left and right change places. Twice = as it was. */
export const mirrorKeystone = (k: number[]): number[] => reorder(k, [1, 0, 3, 2])

/**
 * Projector hung upside down: half a turn, not a vertical flip, which would
 * leave the lettering mirrored. Twice = as it was.
 */
export const rotateKeystone = (k: number[]): number[] => reorder(k, [2, 3, 0, 1])

/** Read back off the corners, so nothing else is saved: a skewed quad still tells */
export function keystoneOrientation(k: number[]): { mirrored: boolean; flipped: boolean } {
  let area = 0
  for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; area += k[i * 2] * k[j * 2 + 1] - k[j * 2] * k[i * 2 + 1] }
  return { mirrored: area < 0, flipped: k[1] + k[3] > k[5] + k[7] }
}

/** Size of the whole scene for a wall that shows `src` of it at width × height. */
export function compositionSize(o: OutputCfg): { width: number; height: number } {
  return { width: Math.round(o.width / o.src[2]), height: Math.round(o.height / o.src[3]) }
}

/** Rough pixel budget: every output is a full second render on the same GPU. */
export const PIXEL_BUDGET = 1920 * 1080 * 2.2

/** An output draws the whole scene, also when it shows a part of it. */
export function totalPixels(list: OutputCfg[]): number {
  return list.reduce((n, o) => { const c = compositionSize(o); return n + c.width * c.height }, 0)
}

/** Smallest side of an output: a LED ribbon is 128 px high, a totem 192 wide. */
export const MIN_SIDE = 64

const num = (v: unknown, lo: number, hi: number, fallback: number) =>
  typeof v === 'number' && isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fallback

/**
 * Eight finite numbers or nothing: a short array used to silently do nothing,
 * a NaN corner is a degenerate homography and a black wall. Corners may sit a
 * little outside the window for pincushion correction, same range as the engine.
 */
export function sanitizeKeystone(raw: unknown): number[] {
  if (!Array.isArray(raw) || raw.length !== 8 || !raw.every(v => typeof v === 'number' && isFinite(v)))
    return [...DEFAULT_KEYSTONE]
  return raw.map(v => Math.max(-0.5, Math.min(1.5, v)))
}

/**
 * Anything that reaches here drives a projector, so it is checked before it
 * does: a zero-width crop is a black wall that reads exactly like a dead
 * output, and a 32000-pixel resolution is a renderer that never comes back.
 */
export function sanitizeOutput(raw: any): OutputCfg {
  const src = Array.isArray(raw?.src) && raw.src.length === 4 ? raw.src : DEFAULT_OUTPUT.src
  const x = num(src[0], 0, 1, 0), y = num(src[1], 0, 1, 0)
  return {
    displayId: typeof raw?.displayId === 'number' ? raw.displayId : null,
    width: Math.round(num(raw?.width, MIN_SIDE, 7680, DEFAULT_OUTPUT.width)),
    height: Math.round(num(raw?.height, MIN_SIDE, 4320, DEFAULT_OUTPUT.height)),
    src: [x, y, num(src[2], 0.01, 1 - x, 1 - x), num(src[3], 0.01, 1 - y, 1 - y)],
    gamma: num(raw?.gamma, 0.2, 4, 1),
    brightness: num(raw?.brightness, 0, 1, 1),
    keystone: sanitizeKeystone(raw?.keystone),
  }
}

/**
 * Before I7 the keystone was one for the whole show and lived in the session
 * snapshot. A list saved by that app has outputs without the field: the old
 * global corners become output 1's, so nobody loses last night's alignment.
 * Once by construction — after the first save every output carries the field,
 * and a list that has it is returned untouched.
 */
export function migrateKeystone(rawOutputs: unknown, legacy: unknown): OutputCfg[] {
  const list = sanitizeOutputs(rawOutputs)
  const first = Array.isArray(rawOutputs) ? rawOutputs[0] : null
  const hasField = !!first && typeof first === 'object' && 'keystone' in first
  if (!hasField && Array.isArray(legacy)) list[0] = { ...list[0], keystone: sanitizeKeystone(legacy) }
  return list
}

/** Always at least one: the projector cannot be removed, only reconfigured. */
export function sanitizeOutputs(raw: unknown): OutputCfg[] {
  const list = Array.isArray(raw) ? raw.slice(0, 8).map(sanitizeOutput) : []
  return list.length ? list : [{ ...DEFAULT_OUTPUT }]
}

/**
 * How long an output may leave a ping unanswered before it counts as hung.
 * Linking a heavy shader on ANGLE with an integrated GPU, or parsing a 3D
 * model, blocks the renderer for 8-12 s: at 8 s that was a kill.
 */
export const HANG_GRACE_MS = 30_000

/**
 * What to do with an output that has not answered for `stuckMs`.
 *
 * A killed renderer comes back and is handed the same show (`showRev`: bumped
 * whenever the state or the overlays an output is replayed change). If that
 * show is what blocks it, killing again is a loop — one crash every grace,
 * too slow for the crash limit to ever stop it, the wall black in between. So
 * an output is killed for hanging once per show: after that it is reported
 * (`warn`) and left alone until the operator changes something or reopens it.
 */
export function hangVerdict(stuckMs: number, showRev: number, killedAtRev: number | undefined): 'wait' | 'kill' | 'warn' {
  if (stuckMs < HANG_GRACE_MS) return 'wait'
  return killedAtRev === showRev ? 'warn' : 'kill'
}

/** Pings in a row (one every 4 s) with the GPU context lost: Chromium gives it back in about 1 s when it can. */
export const LOST_PINGS = 2
export const LOST_KILL_MAX = 3
/** An output still painting this long after its last kill starts from zero */
export const LOST_KILL_FORGET_MS = 10 * 60_000

/**
 * Same question for an output that answers but has lost its GPU context for
 * good. Once per show like a hang, plus a ceiling on the `kills` so far: the show
 * changes on its own under the Auto VJ, so with a shader that brings the GPU
 * down "once per show" alone would restart the wall every few seconds.
 */
export function lostVerdict(
  lostPings: number, showRev: number, killedAtRev: number | undefined, kills: number,
): 'wait' | 'kill' | 'warn' {
  if (lostPings < LOST_PINGS) return 'wait'
  return killedAtRev === showRev || kills >= LOST_KILL_MAX ? 'warn' : 'kill'
}

/** What `pickDisplay` needs to know about a screen (an Electron `Display`, flattened). */
export interface DisplayInfo { id: number; internal: boolean; x: number; y: number }

/**
 * The display an output goes on, or null when there is none for it.
 *
 * Two outputs on one display is one wall showing the wrong crop and one wall
 * dark, so a display another live output is on (`owned`) is never an answer.
 * A configured display (`wanted`, in order of preference) that is there and
 * free wins. Otherwise an output is placed on its own only when nothing was
 * configured for it, or when it is the projector (`fallback`): a second wall
 * whose screen is unplugged waits for it instead of landing on the first.
 *
 * Placed on its own means an external display, never one in `avoid` (the
 * console's, or the one another output is configured for). `internal` is false
 * for every screen on some platforms; the old "not at the origin" test stays
 * as the second choice for a built-in panel that is not the main display.
 */
export function pickDisplay(
  displays: DisplayInfo[],
  wanted: (number | null | undefined)[],
  owned: (number | null | undefined)[],
  avoid: (number | null | undefined)[],
  fallback: boolean,
): number | null {
  let configured = false
  for (const id of wanted) {
    if (id == null) continue
    configured = true
    if (displays.some(d => d.id === id) && !owned.includes(id)) return id
  }
  if (configured && !fallback) return null
  const free = displays.filter(d => !owned.includes(d.id) && !avoid.includes(d.id))
  return (free.find(d => !d.internal) ?? free.find(d => d.x !== 0 || d.y !== 0))?.id ?? null
}

/**
 * Which outputs go to the screen the list asks for, all in one move.
 *
 * Decided together because a screen is free also when the output on it is
 * leaving: one at a time, two swapped walls each waited for the other for good.
 * An output whose window was moved by hand (`draggedFrom`: the screen the list
 * still says) stays where it is until another screen is chosen for it.
 */
export function movesTogether(
  displays: DisplayInfo[],
  list: { id: number; displayId: number | null; wanted: number | null; draggedFrom?: number | null }[],
): Map<number, number> {
  let moving = list.filter(o => o.wanted !== null && o.wanted !== o.displayId && o.wanted !== o.draggedFrom &&
    displays.some(d => d.id === o.wanted))
  // who stays put blocks whoever wants its screen, who then stays put too
  for (let before = -1; before !== moving.length;) {
    before = moving.length
    moving = moving.filter((o, i) => !list.some(x => x.displayId === o.wanted && !moving.includes(x)) &&
      !moving.slice(0, i).some(x => x.wanted === o.wanted))
  }
  return new Map(moving.map(o => [o.id, o.wanted!]))
}

/**
 * Whether the projector should take the screen `added` that was just plugged
 * in: same cable, another port or adapter, and the id is a new one.
 *
 * Only a projector without a wall of its own: its screen was unplugged and is
 * still missing (`lostDisplayId`), or it never had one. A window the operator
 * took out of full screen keeps its display id and is not touched. Only the
 * screen that just arrived, never one that was already there unused.
 */
export function adoptsPlugged(
  added: number,
  displays: DisplayInfo[],
  projector: { displayId: number | null; lostDisplayId?: number; fullscreen: boolean },
  owned: (number | null | undefined)[],
  avoid: (number | null | undefined)[],
): boolean {
  const { displayId, lostDisplayId, fullscreen } = projector
  if (fullscreen || (displayId !== null && lostDisplayId === undefined)) return false
  if (displays.some(d => d.id === lostDisplayId)) return false
  return displays.some(d => d.id === added && !d.internal) && !owned.includes(added) && !avoid.includes(added)
}

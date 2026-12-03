import { COLOR_PRESETS } from './catalog'
import { readJson, writeJson } from './storage'
import { activePluginPalettes, onPlugins } from './plugins'

/**
 * The palettes the user can pick: the factory sixteen, then the ones they
 * made from a picture (Q2). One list, one index space, so the grid, the
 * cycle and the phone all agree on what "palette 18" is.
 */
export interface UserPalette { label: string; colors: [string, string, string] }

export const USER_PALETTES_KEY = 'djtographikz-user-palettes'
export const MAX_USER = 16

// `order` is the user's palettes plus the removed ones that "Annulla" can
// still bring back (`ghosts`), in grid order: undo puts each one back exactly
// where it was, whatever else was removed, restored or added in between.
// shortcut: a ghost stays until reload (a few bytes each), prune if it ever matters
let order: UserPalette[] = sanitize(readJson<unknown>(USER_PALETTES_KEY, []))
const ghosts = new Set<UserPalette>()
let user: UserPalette[] = order
const listeners = new Set<() => void>()
// allPalettes() runs on every render of every grid: a fresh array each time
// was garbage plus an unstable identity for anything comparing it
let cache: ReturnType<typeof allPalettes> | null = null
const notify = () => { cache = null; for (const fn of listeners) fn() }
const commit = () => {
  user = order.filter(p => !ghosts.has(p))
  writeJson(USER_PALETTES_KEY, user)
  notify()
}

function sanitize(raw: unknown): UserPalette[] {
  if (!Array.isArray(raw)) return []
  return raw.filter((p): p is UserPalette =>
    !!p && typeof p.label === 'string' && Array.isArray(p.colors) && p.colors.length === 3
    && p.colors.every((c: unknown) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c))).slice(0, MAX_USER)
}

/** Le palette di fabbrica, le tue, poi quelle dei plugin attivi (`plugin: true`, sola lettura). */
export function allPalettes(): { label: string; colors: [string, string, string]; plugin?: true }[] {
  return cache ??= [...COLOR_PRESETS, ...user, ...activePluginPalettes()]
}

export function userPalettes(): UserPalette[] { return user }

export function addUserPalette(p: UserPalette): number {
  const live = [...user, p]
  const dropped = new Set(live.slice(0, Math.max(0, live.length - MAX_USER)))
  order = [...order, p].filter(x => !dropped.has(x))
  commit()
  return COLOR_PRESETS.length + user.length - 1
}

/**
 * Removes a palette of the user's and returns its undo, or null when `index`
 * is not one. The undo puts the same object back at its old place and returns
 * its index, or -1 when it cannot (already back, or the list is full again).
 */
export function removeUserPalette(index: number): (() => number) | null {
  const p = user[index - COLOR_PRESETS.length]
  if (!p) return null
  ghosts.add(p)
  commit()
  return () => {
    if (!ghosts.has(p) || !order.includes(p) || user.length >= MAX_USER) return -1
    ghosts.delete(p)
    commit()
    return COLOR_PRESETS.length + user.indexOf(p)
  }
}

export function isUserPalette(index: number): boolean { return index >= COLOR_PRESETS.length && index < COLOR_PRESETS.length + user.length }

export function onPalettes(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

onPlugins(notify)

type Colors = [string, string, string]
type Pal = { colors: Colors }

/**
 * Where these colours sit in the list, -1 when they are nobody's (the Auto
 * VJ's own, the custom ones, a fade half way). The one comparison for every
 * panel: the engine answers in lowercase, a stored palette may not be.
 */
export function paletteIndexOf(colors: Colors, list: Pal[] = allPalettes()): number {
  return list.findIndex(p => p.colors.every((c, i) => c.toLowerCase() === colors[i].toLowerCase()))
}

/**
 * An index into `old` → the same palette's index in `now`. By identity first
 * (two palettes may share their colours), then by colours (a plugin's palettes
 * are new objects at every change). A palette that is gone gives the index of
 * `wall`, the colours on screen, when given: -1 if they are nobody's, and the
 * way back to the tile when "Annulla" restores the palette that was active.
 */
export function paletteMover(old: Pal[], now: Pal[]): (i: number, wall?: Colors) => number {
  return (i, wall) => {
    const p = old[i]
    const same = p ? now.indexOf(p) : -1
    if (same >= 0) return same
    const twin = p ? paletteIndexOf(p.colors, now) : -1
    return twin >= 0 || !wall ? twin : paletteIndexOf(wall, now)
  }
}

/**
 * A set of indices (the cycle chooser's ticks) across list changes: each
 * follows its palette, one that is removed drops out, and one that "Annulla"
 * brings back is ticked again if it was when it left. Call it once per change.
 */
export function selectionFollower(list: () => Pal[] = allPalettes): (sel: Set<number>) => Set<number> {
  let prev = list()
  const left = new WeakSet<Pal>()
  return sel => {
    const old = prev, now = prev = list()
    const moved = paletteMover(old, now)
    const next = new Set<number>()
    old.forEach((p, i) => {
      const j = moved(i)
      if (sel.has(i)) { if (j >= 0) next.add(j); else left.add(p) }
    })
    // `left` only holds removed objects: one that is in the list again was restored
    for (const p of now) if (left.delete(p)) next.add(now.indexOf(p))
    return next
  }
}

/**
 * The engine's cycle list across list changes, for the one place that owns it
 * (App): `cycleWithout`, plus the way back — a palette that left the cycle by
 * being removed rejoins it, at its place in grid order, when "Annulla" restores
 * it. Only undo restores the same object, so a plugin switched on again or a
 * new palette with the same colours does not rejoin by itself. Returns the
 * SAME array when the cycle does not change. Call it once per change.
 */
export function cycleFollower(list: () => Pal[] = allPalettes): (cycle: Colors[]) => Colors[] {
  let prev = list()
  const left = new WeakSet<Pal>()
  return cycle => {
    const old = prev, now = prev = list()
    let next = cycleWithout(cycle, old, now)
    for (const p of old) {
      if (now.includes(p)) continue
      // left while in the cycle and took its colours with it: remembered. Removed again while out: forgotten
      if (cycle.some(c => c.join() === p.colors.join()) && paletteIndexOf(p.colors, now) < 0) left.add(p)
      else left.delete(p)
    }
    for (const p of now) {
      if (!left.delete(p)) continue   // only removed objects are in `left`: this one was restored
      if (paletteIndexOf(p.colors, next.map(colors => ({ colors }))) >= 0) continue
      const at = now.indexOf(p)
      const pos = next.findIndex(c => paletteIndexOf(c, now) > at)
      next = [...next]
      next.splice(pos < 0 ? next.length : pos, 0, p.colors)
    }
    return next
  }
}
/**
 * The running colour cycle after the palette list changed: whatever was in
 * `old` and is no longer in `now` leaves the cycle. Returns the SAME array when
 * nothing went away, so the caller can tell and leave the engine alone (setting
 * the list restarts the cycle from its first palette).
 */
export function cycleWithout(cycle: Colors[], old: { colors: Colors }[], now: { colors: Colors }[]): Colors[] {
  const still = new Set(now.map(p => p.colors.join()))
  const gone = new Set(old.map(p => p.colors.join()).filter(k => !still.has(k)))
  if (!gone.size) return cycle
  const next = cycle.filter(c => !gone.has(c.join()))
  return next.length === cycle.length ? cycle : next
}

/** A File (drop or picker) → a 64x64 thumbnail's pixels, via the browser. */
export async function pixelsFromImageFile(file: File): Promise<Uint8ClampedArray> {
  const size = 64
  // decode straight to 64x64: a 6000x6000 flyer at full size is ~144 MB of
  // RGBA for a palette that only ever looks at the thumbnail. The aspect is
  // stretched exactly as the old drawImage(…, 64, 64) did.
  const bmp = await createImageBitmap(file, { resizeWidth: size, resizeHeight: size, resizeQuality: 'medium' })
  try {
    const canvas = document.createElement('canvas')
    canvas.width = size; canvas.height = size
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('canvas 2d non disponibile')
    ctx.drawImage(bmp, 0, 0, size, size)
    return ctx.getImageData(0, 0, size, size).data
  } finally {
    bmp.close()
  }
}

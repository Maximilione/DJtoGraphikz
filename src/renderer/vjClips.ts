import type { Phase } from '@engine/AutoVJ'

/**
 * When the Auto VJ shows the user's own clips (deck B). Pure: it hears the
 * phases, the scenes and the hand on the deck, and says what to do. App carries
 * it out with Engine.setClipShow.
 */
export type ClipMode = 'off' | 'break' | 'scenes'
export const CLIP_MODES: { mode: ClipMode; label: string }[] = [
  { mode: 'off', label: 'Mai' }, { mode: 'break', label: 'Nelle pause' }, { mode: 'scenes', label: 'Ogni 4 scene' },
]

/** The clips of the deck when the rule may use it, else null (Auto VJ off or held, deck B in the user's hands) */
export type ClipDeck = { paths: string[]; clip: number } | null
export type ClipMove = { on: true; clip: number; seconds: number } | { on: false; seconds: number }

const SLOW = 2.5   // the Auto VJ's own fade into a pause
const SOFT = 1
const EVERY = 4
const isRest = (p: Phase) => p === 'break' || p === 'build'

export class VjClips {
  private mode: ClipMode = 'off'
  private prev: Phase = 'groove'
  /** path of the clip on the wall */
  private lit: string | null = null
  /** the user took the deck: quiet until the next phase */
  private muted = false
  private scenes = 0
  private started = false
  private bad = new Set<string>()

  setMode(mode: ClipMode): ClipMove | null {
    if (mode === this.mode) return null
    this.mode = mode
    return this.stop()
  }

  phase(phase: Phase, deck: ClipDeck): ClipMove | null {
    const from = this.prev
    this.prev = phase
    this.muted = false
    if (isRest(from) && phase === 'peak') return this.off(0)   // the drop
    if (this.mode === 'break') {
      // one clip from the way in, kept while the pause and the build take turns; scene() changes it when it is long
      if (phase === 'break' && !isRest(from)) { this.scenes = 0; return this.light(deck, SLOW) }
      return isRest(phase) ? null : this.off(SLOW)
    }
    return phase === 'build' ? this.off(SOFT) : null
  }

  /** A scene has just gone on air */
  scene(phase: Phase, seconds: number, deck: ClipDeck): ClipMove | null {
    if (this.mode === 'break') {
      if (phase !== 'break' || this.muted) return null
      if (this.lit === null) { this.scenes = 1; return this.light(deck, SLOW) }
      // a pause can last the whole night (Ambient): one scene without, then the next clip. The only one there is stays
      if (++this.scenes < EVERY || !deck?.paths.some(p => p !== this.lit && !this.bad.has(p))) return null
      return this.off(SLOW)
    }
    if (this.mode !== 'scenes') return null
    const off = this.off(seconds)
    this.scenes++
    // the build and the drop wait: the clip comes with the scene after
    if (this.scenes < EVERY || this.muted || phase === 'build' || seconds === 0) return off
    const on = this.light(deck, seconds)
    if (on) this.scenes = 0
    return on ?? off
  }

  /** Crossfader, blend, deck B or a look moved by hand: the engine has already taken the clip off */
  hand(): void {
    this.lit = null
    this.muted = true
  }

  /** Auto VJ off or held */
  stop(seconds = SOFT): ClipMove | null {
    this.scenes = 0
    return this.off(seconds)
  }

  /** Cannot be read: never again in this session */
  failed(path: string): ClipMove | null {
    this.bad.add(path)
    return path === this.lit ? this.off(0) : null
  }

  private off(seconds: number): ClipMove | null {
    if (this.lit === null) return null
    this.lit = null
    return { on: false, seconds }
  }

  private light(deck: ClipDeck, seconds: number): ClipMove | null {
    const n = deck?.paths.length ?? 0
    for (let i = 0; i < n; i++) {
      const clip = (deck!.clip + (this.started ? 1 : 0) + i) % n
      if (this.bad.has(deck!.paths[clip])) continue
      this.started = true
      this.lit = deck!.paths[clip]
      return { on: true, clip, seconds }
    }
    return null
  }
}

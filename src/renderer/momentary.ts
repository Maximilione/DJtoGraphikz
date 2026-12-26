/**
 * Tap to latch, hold to be momentary — on the same key.
 *
 * "Ho acceso lo strobe e me lo sono dimenticato" is the classic way to ruin a
 * room, and the usual fix is a second set of controls: one bank that toggles,
 * one that only holds. That is twice the surface to remember in the dark.
 *
 * So the key decides by how long it is held. Under {@link HOLD_MS} it is a
 * tap and the change stays — the behaviour every key had before this existed.
 * Held longer, the change is undone on release. Nothing to configure, nothing
 * to switch, and a nervous quick press cannot leave anything hanging.
 *
 * It stores *how to undo*, captured at press time, and not "the opposite of
 * what I did": a look recall is undone by re-applying the look that was on
 * screen, which is not the same thing as recalling another one.
 */

import type { Engine, PostId } from '@engine/Engine'

/**
 * Longer than a deliberate tap, shorter than a musical gesture. 250 ms is
 * about four tenths of a beat at 128 BPM: you cannot hold one accidentally,
 * and you cannot miss one you meant.
 */
export const HOLD_MS = 250

interface Press {
  at: number
  revert: () => void
  group?: string
  /** press order */
  n: number
  /** ways back of presses already let go, to run after this one's: latest press first */
  after: Press[]
}

/** A look and an effect are the same thing on the wall; only a look's way back also restores the posts. */
const thing = (p: Press): string | undefined => p.group === 'look' ? 'scene' : p.group
const isPost = (p: Press): boolean => !!p.group?.startsWith('post:')

/**
 * One instance for the whole app. Two handlers own hotkeys — this file's
 * caller for the transport keys, `LookBank` for Shift+digit — and a key is
 * pressed in one and released in the other only if they agree on its name, so
 * the names are namespaced: `b`, `q`, `1`, `look:3`.
 */
export class Momentary {
  private held = new Map<string, Press>()
  private count = 0

  /** Is this key down already? Keyboard auto-repeat must not re-press. */
  isDown(key: string): boolean { return this.held.has(key) }

  /** Is anything held right now? What is on the wall may be about to go back. */
  anyDown(): boolean { return this.held.size > 0 }

  /**
   * Record a press. `revert` is called on release only if the key was held —
   * so callers apply their change first, then hand over the way back.
   * `group` names what the press changes (`look`, `scene`, `post:<id>`, `roll`, `blackout`...):
   * presses that overlap on the same thing are undone together, see release().
   */
  press(key: string, revert: () => void, group?: string): void {
    // A second press with no release in between (double note-on, a release
    // the phone never sent) must keep the FIRST way back: the new `revert`
    // was captured on a state the press itself had already changed, and
    // undoing to that would leave the strobe or the look on.
    const old = this.held.get(key)
    this.held.set(key, { ...(old ?? { revert, group, n: this.count++, after: [] }), at: performance.now() })
  }

  /**
   * Release. Returns true when the press counted as a hold and was undone,
   * so the caller can tell the user which of the two things happened.
   */
  release(key: string, heldMs?: number): boolean {
    const p = this.held.get(key)
    if (!p) return false
    this.held.delete(key)
    // The phone measures the hold itself: press and release are two HTTP
    // posts and club wifi jitter is of the order of HOLD_MS.
    if ((heldMs ?? performance.now() - p.at) < HOLD_MS) return false
    // A later press on the same thing is still down: what is on air is its own,
    // and its way back leads to what THIS press had put on. Hand ours over, to
    // run after it. Added and not swapped: an effect's way back does not
    // restore the posts and colours a look changed on top of it.
    // A look pressed over a held post puts back a picture that has the post as
    // held: the post goes back now, and once more after the look.
    const later = p.group ? [...this.held.values()].filter(q => q.n > p.n) : []
    const covered = later.some(q => thing(q) === thing(p))
    const undo = [p, ...p.after]
    const next = later.find(q => thing(q) === thing(p) || isPost(p) && [q, ...q.after].some(x => x.group === 'look' && x.n > p.n))
    if (next) next.after = [...next.after, ...undo].sort((a, b) => b.n - a.n)
    if (covered) return false
    let ok = true
    for (const u of undo) {
      // the revert runs inside a MIDI/gamepad/IPC handler: a throw there must
      // not take the caller's loop down with it
      try { u.revert() } catch (e) { console.error('[momentary] revert', e); ok = false }
      // a post held over this look was on a picture that is gone: its way back too
      if (u.group === 'look') for (const [k, q] of [...this.held]) if (isPost(q) && q.n > u.n) this.held.delete(k)
    }
    return ok
  }

  /** Release every key under a namespace, undoing the held ones — for a controller that just went away. */
  releaseWhere(prefix: string): void {
    for (const k of [...this.held.keys()]) if (k.startsWith(prefix)) this.release(k)
  }

  /**
   * A playlist step has just taken the wall: the presses that would put back
   * the previous step's picture (looks, effects, posts) are forgotten, not
   * undone. Blackout, freeze, Intensity and beat-roll still go back.
   */
  forgetLooks(): void {
    for (const [k, p] of [...this.held]) if (thing(p) === 'scene' || isPost(p)) this.held.delete(k)
  }

  /**
   * Release everything without undoing anything. For the window losing focus:
   * a keyup that never arrives would otherwise leave a key logically stuck
   * down, and the next press would be ignored as auto-repeat.
   * The filter exists because only keyboard keys can miss their keyup on blur.
   */
  clear(which: (key: string) => boolean = () => true): void { for (const k of [...this.held.keys()]) if (which(k)) this.held.delete(k) }
}

/** The I key and the phone's MAX: full, or off if already full. The Auto VJ never leaves Intensity at 0. */
export const intensityHit = (now: number): number => now >= 1 ? 0 : 1

/**
 * What letting go of a held hit leaves. A hit only writes 0 or 1: any other
 * value came later (the Auto VJ on the drop, a fader) and stays.
 */
export const intensityRelease = (now: number, before: number): number => now === 0 || now === 1 ? before : now

/**
 * Call it before the toggle: the way back for a held post. togglePost brings a
 * post back at 100% and last in the chain, so its amount and its place are put
 * back here — before the neighbour it had, not at an index: another post may
 * be held off too.
 * shortcut: two neighbours held off, the lower one first, and let go in that
 * order come back swapped if a third post follows them; remember the full
 * chain across presses if that ever shows.
 */
export function postUndo(engine: Engine, id: PostId): () => void {
  const chain = engine.getPostChain()
  const i = chain.findIndex(p => p.id === id)
  return () => {
    if (engine.isPostActive(id) === i >= 0) return
    engine.batch(() => {
      engine.togglePost(id)
      if (i < 0) return
      engine.setPostAmount(id, chain[i].amount)
      const now = engine.getPostChain().map(p => p.id)
      const next = chain.slice(i + 1).find(p => now.includes(p.id))
      if (next) engine.movePost(id, now.indexOf(next.id) - (now.length - 1))
    })
  }
}

/** The shared instance. A press and its release must find the same map. */
export const momentary = new Momentary()

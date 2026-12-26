/**
 * Flash limiter: more than 3 flashes a second and only some go through at full
 * light, the others are dimmed. It lowers the risk, it does not remove it.
 *
 * The rule works on the light BEFORE the limiter, one value 0..1 (linear) per
 * cell of the frame. Every window measures its own frame, after crop and
 * keystone: two walls can dim different kicks, and that is accepted.
 *
 * Grey zone: between about 178 and 186 BPM (wider at 30 fps) one flash per beat
 * may or may not trip it, as the frames fall. Before it trips, up to four
 * flashes go through. With flashes at uneven gaps and a measure 2-3 frames late,
 * now and then a fourth slips into a second.
 *
 * shortcut: checkerboards that swap (as many cells up as down) and changes of
 * hue alone are not counted, nor is the stricter rule on long runs under 3 Hz
 * (it would hit every kick); count them when a measuring tool asks for it.
 */

const STEP = 0.10      // a cell changed when it leaves its last extreme by this much...
const DARK = 0.80      // ...and the darker end of the pair is under this
const AREA = 0.25      // net share of the frame that makes a change global
const WINDOW = 100     // ms: how old a cell's change can be and still count
// three starts in 650 ms or four in 980, less 1: three at 3 Hz one frame short are 650 on the dot
const THREE_IN = 649
const FOUR_IN = 979
const SECOND = 1000
const MIN_GAP = 280

/** Light allowed where it is held down: `dt` in seconds */
export function stepCeiling(prev: number, s: number, dt: number): number {
  return Math.min(s, Math.max(0.05, prev + 0.15 * dt))
}

export class FlashGate {
  closed = false
  /** more than 3 flashes a second, now or within the last one. False: nothing is held down */
  hot = false
  /** the gate is open again but no flash went through since: what was held down stays held */
  holding = false
  /** the gate is closed, or was within the last second (for the label) */
  limiting = false
  private readonly ref: Float32Array     // last extreme of each cell
  private readonly dir: Int8Array        // last change of each cell, 1 up, -1 down
  private readonly at: Float64Array      // ...and when
  private seeded = false
  private up = false                     // last global change
  private readonly starts = new Float64Array(4).fill(-Infinity)   // last four flashes, oldest first
  private readonly passed = new Float64Array(4).fill(-Infinity)   // ...and the last four that went through
  private through = false                // the flash now on, or the last one, went through
  private hotUntil = -Infinity
  private closedAt = -Infinity
  private leak = 0

  constructor(n: number) {
    this.ref = new Float32Array(n)
    this.dir = new Int8Array(n).fill(-1)
    this.at = new Float64Array(n).fill(-Infinity)
  }

  /**
   * One frame. Measures come back from the GPU 1-3 frames late, so:
   * `shownOpen` is the gate that frame was drawn with, and a flash that went
   * out before the gate could close is still a flash the room saw; `late` is
   * how many ms after `tMs` this decision reaches the screen.
   */
  step(signal: Float32Array, tMs: number, shownOpen = !this.closed, late = 0): void {
    const { ref, dir, at } = this
    const n = ref.length
    if (!this.seeded) { ref.set(signal); this.seeded = true }
    // the net of ups and downs: stripes that scroll light as many cells as they
    // darken. Only the last change of a cell counts, or a flash of one frame
    // would cancel its own dark.
    let net = 0
    for (let i = 0; i < n; i++) {
      const s = signal[i]
      if (dir[i] > 0 ? s > ref[i] : s < ref[i]) ref[i] = s
      else if (Math.abs(s - ref[i]) >= STEP && Math.min(s, ref[i]) < DARK) {
        dir[i] = -dir[i]; ref[i] = s; at[i] = tMs
      }
      if (tMs - at[i] <= WINDOW) net += dir[i]
    }
    const fall = this.up && net < -AREA * n
    if (!this.up && net > AREA * n) {
      this.up = true
      this.through = shownOpen
      push(this.starts, tMs)
      if (shownOpen) push(this.passed, tMs)
      // it slipped out while the closing was on its way: one less is let in from here on
      if (shownOpen && this.closed) this.leak = 1
      if (tMs - this.starts[1] < THREE_IN || tMs - this.starts[0] < FOUR_IN) this.hotUntil = tMs + SECOND
    } else if (fall) this.up = false

    this.hot = tMs < this.hotUntil
    if (!this.hot) {
      // a light still on comes back to full here: the room sees it as a flash
      if (this.closed && this.up && !this.through) { this.through = true; push(this.passed, tMs) }
      this.closed = false
      this.leak = 0
    } else {
      // on the way down, never on the way up: that would cut a soft attack
      if (fall && this.through) this.closed = true
      const shown = tMs + late
      if (this.closed && !this.up && shown - this.passed[1 + this.leak] >= SECOND && shown - this.passed[3] >= MIN_GAP) this.closed = false
    }
    if (this.closed) this.closedAt = tMs
    this.holding = this.hot && !this.closed && !(this.up && this.through)
    this.limiting = tMs - this.closedAt <= SECOND
  }

  /**
   * Light to show for a cell at `s`, that was at `was` and shown at `shown`.
   * A cell being held down when the gate opens stays held until it is dark
   * again, or the rest of a dimmed flash would jump to full halfway through.
   * The next flash let through frees it anyway: a light that came on and stays
   * on goes back to full along with that flash, not as one more.
   */
  allow(shown: number, was: number, s: number, dt: number): number {
    return this.closed || (this.holding && shown < was) ? stepCeiling(shown, s, dt) : s
  }
}

/** Drops the oldest, adds the newest: no allocation */
function push(list: Float64Array, t: number): void {
  list.copyWithin(0, 1)
  list[3] = t
}

import type { Phase } from '@engine/AutoVJ'
import { barWrapped } from '@engine/videoDeck'

/**
 * When a graphic shows itself. The rule moves `fade` and nothing else: on/off
 * and opacity stay the user's. Pure, with the clock from outside: see
 * check-overlayrules.mjs.
 */
export const WHEN = [
  { id: 'sempre', label: 'Sempre' },
  { id: 'pausa', label: 'Nelle pause' },
  { id: 'drop', label: 'Sul drop (8 battute)' },
  { id: 'ogni5', label: 'Ogni 5 minuti' },
  { id: 'ogni10', label: 'Ogni 10 minuti' },
  { id: 'ogni20', label: 'Ogni 20 minuti' },
] as const
export type When = typeof WHEN[number]['id']
export const isWhen = (x: unknown): x is When => WHEN.some(w => w.id === x)

const EVERY_MS: Partial<Record<When, number>> = { ogni5: 300_000, ogni10: 600_000, ogni20: 1_200_000 }
const SHOW_MS = 20_000
const FIRST_MS = 10_000     // soon after the choice, so it is seen working
const APART_MS = 25_000     // logos with the same interval take turns
const DROP_BARS = 8
const NO_BARS_MS = 15_000   // the drop ends here if the bars do not turn
const FADE_MS = 1000
const DROP_IN_MS = 150

interface Rule { when: When; fade: number; sent: number; start: number }

export class OverlayRules {
  private rules = new Map<string, Rule>()
  private last = -1
  private phase: Phase | null = null
  private barPhase = 0
  private dropping = false
  private bars = 0
  private barAt = 0

  whenOf(id: string): When { return this.rules.get(id)?.when ?? 'sempre' }

  /** `shown`: the fade the overlay has now, 0 for one born hidden */
  set(id: string, when: When, t: number, shown = 1): void {
    const old = this.rules.get(id)
    if (!old && when === 'sempre') return
    const r = old ?? { when, fade: shown, sent: shown, start: 0 }
    r.when = when
    r.start = this.turn(r, t + FIRST_MS)
    this.rules.set(id, r)
  }

  /** The first moment from `start` on that keeps clear of the other logos with the same interval */
  private turn(self: Rule, start: number): number {
    const every = EVERY_MS[self.when]
    if (!every) return start
    // bounded: past a dozen logos every five minutes there is no free turn left
    for (let n = 0, moved = true; moved && n < 24; n++) {
      moved = false
      for (const r of this.rules.values()) {
        if (r === self || r.when !== self.when) continue
        const gap = ((start - r.start) % every + every) % every
        const move = gap < APART_MS ? APART_MS - gap : gap > every - APART_MS ? every - gap + APART_MS : 0
        if (move) { start += move; moved = true }
      }
    }
    return start
  }

  /** Once per frame. `apply` hears only of the changes worth sending; a rule whose overlay is gone goes too. */
  step(t: number, phase: Phase, barPhase: number, overlays: readonly { id: string }[], apply: (id: string, fade: number) => void): void {
    const dt = this.last < 0 ? 0 : t - this.last
    this.last = t
    // followed with no rule too: «Sul drop» picked during a drop shows at once
    if (barWrapped(this.barPhase, barPhase)) { this.bars++; this.barAt = t }
    this.barPhase = barPhase
    if (phase === 'peak' && (this.phase === 'break' || this.phase === 'build')) { this.dropping = true; this.bars = 0; this.barAt = t }
    else if (this.bars >= DROP_BARS || t - this.barAt >= NO_BARS_MS) this.dropping = false
    this.phase = phase
    if (!this.rules.size) return

    let seen = 0
    for (const { id } of overlays) {
      const r = this.rules.get(id)
      if (!r) continue
      seen++
      const up = this.shows(r, t)
      r.fade = up ? Math.min(1, r.fade + dt / (r.when === 'drop' ? DROP_IN_MS : FADE_MS)) : Math.max(0, r.fade - dt / FADE_MS)
      if (r.fade !== r.sent && (r.fade === 0 || r.fade === 1 || Math.abs(r.fade - r.sent) >= 0.02)) apply(id, r.sent = r.fade)
    }
    if (seen < this.rules.size) for (const id of this.rules.keys()) if (!overlays.some(o => o.id === id)) this.rules.delete(id)
  }

  private shows(r: Rule, t: number): boolean {
    if (r.when === 'pausa') return this.phase === 'break' || this.phase === 'build'
    if (r.when === 'drop') return this.dropping
    const every = EVERY_MS[r.when]
    return !every || (t >= r.start && (t - r.start) % every < SHOW_MS)
  }
}

export const overlayRules = new OverlayRules()

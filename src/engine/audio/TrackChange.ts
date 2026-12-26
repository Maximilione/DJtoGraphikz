/**
 * Track change: when did the DJ move to the next song?
 *
 * Two sources, one event stream, so the playlist can turn the page on it:
 *
 * - **Pro DJ Link** (`feedProLink`): the rekordbox id of the track on the
 *   master deck, from the status packets. Exact; a new id is a new track.
 * - **Audio heuristics** (`update`), for rooms with no CDJ on the network.
 *   Three signals, each a thing a mix does and a track does not:
 *   (a) a tempo that had settled for 30 s, moves by more than 1.5 % and
 *       stays there 20 s;
 *   (b) a confident key that changes and holds 20 s;
 *   (c) a break of 20 s or more ending in a drop — the classic blend.
 *   One audio detection per minute at most: a mix changes track every 2–6
 *   minutes, and a second hit inside the minute is the same change heard
 *   twice.
 *
 *   The page should turn on the drop, not at an arbitrary point of the blend:
 *   a tempo or key detection that matures inside a break is held, and comes
 *   out on the frame that break ends (the drop, when there is one) or 45 s
 *   later if the break goes on. One event either way, and the minute starts
 *   from it. Outside a break tempo and key report at once.
 *
 *   A pause of more than two minutes is not a breakdown, it is the silence
 *   between two sets: the music that comes back is not a drop, and the
 *   detector starts clean (`reset()`), so the new set's tempo and key are a
 *   first lock and not a change.
 *
 *   While Pro DJ Link is talking the audio side stays quiet: 30 s after each
 *   new track id, and for as long as the frames say the link is alive
 *   (`proLinkAlive`) plus 30 s. It would only echo what the deck already said.
 *   A link that has never named a track (beats get through, status does not;
 *   tracks without a rekordbox id) has said nothing: the audio side works.
 *
 * Pure, clock in milliseconds (`performance.now()` in the app, the frame
 * clock in `scripts/check-phases.mjs`), so `scripts/check-trackchange.mjs`
 * can drive it with synthetic frames. The phase comes from the Auto VJ,
 * which tracks it with the Auto VJ on or off (`src/renderer/App.tsx` passes
 * it to the Engine every frame).
 */
import { keyName, type Key } from './KeyDetector'
import type { Phase } from '../AutoVJ'

export interface TrackChangeEvent {
  /** ms on the same clock as the frames fed in */
  at: number
  source: 'prolink' | 'audio'
  /** 'Pro DJ Link' | 'StagelinQ' | 'BPM 128 → 132' | 'tonalità Am → F#m' | 'drop dopo 24 s di pausa' */
  reason: string
  trackId?: number
}

export interface TrackChangeFrame {
  t: number
  bpm: number
  /** 0..1 — frames under 0.5 do not count for the tempo signal */
  bpmConfidence: number
  key: Key | null
  phase: Phase
  /** Pro DJ Link beats are arriving: once it has named a track, the audio side keeps quiet */
  proLinkAlive?: boolean
}

// The thresholds, in one table so `scripts/check-phases.mjs --keyHoldMs 20000
// mix.mp3` can replay a recording with other values. On a hard tekno mix at a
// steady 136 the tempo and key estimates wobble by about these amounts (the
// ACF hunts between two neighbouring lags, the key between F and C), so the
// break → drop signal is the one to trust there; see the replay's output.
export const TRACK_CHANGE = {
  /** tempo must move by this fraction of the old one */
  bpmShift: 0.015,
  // 20 s, not 8: on a 15-minute hard tekno mix 8 s gave three tempo events
  // that were the estimator hunting, 20 s gave none and kept every drop
  bpmHoldMs: 20000,
  /** ...and the old one must have held this long first: an estimator hunting between two peaks is not news */
  bpmStableMs: 30000,
  /** frames whose tempo estimate is less sure than this do not count */
  bpmConfidence: 0.5,
  /** the key analyser must stand this far above the runner-up */
  keyConfidence: 0.5,
  keyHoldMs: 20000,
  /** a candidate nobody confirmed for this long starts its hold over (tempo: the BPM library's confidence drops to zero every 10 s) */
  bpmGapMs: 12000,
  keyGapMs: 5000,
  /** a break shorter than this followed by a drop is the same track's drop */
  breakMinMs: 20000,
  // The header's own figure: a mix changes track every 2–6 minutes. A pause as
  // long as the shortest track is no part of one; a long breakdown is 32–64
  // bars, 60–120 s at 130 BPM.
  /** a pause longer than this is silence between sets: no drop when it ends, clean start */
  breakMaxMs: 120000,
  /** a tempo/key change held for the drop comes out after this long anyway */
  holdMaxMs: 45000,
  /** this much music must have played first: the silence before the first track is no breakdown (its fake groove lasts ~3 s) */
  musicMinMs: 10000,
  audioCooldownMs: 60000,
  prolinkQuietMs: 30000,
}

const near = (a: number, b: number) => Math.abs(a - b) <= b * TRACK_CHANGE.bpmShift
const sameKey = (a: Key | null, b: Key | null) => !!a && !!b && a.tonic === b.tonic && a.mode === b.mode

export class TrackChangeDetector {
  private refBpm = 0
  private refBpmSince = 0
  private candBpm = 0
  private candBpmSince = 0
  private candBpmSeen = 0
  private refKey: Key | null = null
  private candKey: Key | null = null
  private candKeySince = 0
  private candKeySeen = 0
  private lastPhase: Phase = 'groove'
  private pauseSince = -1
  /** ms outside a break since the last reset */
  private musicMs = 0
  private lastT = 0
  private quietUntil = -Infinity
  /** a tempo/key change that matured inside a break, waiting for the break to end */
  private held: string | null = null
  private heldAt = 0
  private lastTrackId = 0
  /** the most recent event, for the panel */
  last: TrackChangeEvent | null = null

  /**
   * Forget the audio side: references, the running pause, the cooldown, a held
   * change. For audio start/stop, a new source, a playlist starting. The last
   * Pro DJ Link id stays, or the deck re-announcing the track it is still
   * playing would turn a page; `last` stays for the panel.
   */
  reset(): void {
    this.refBpm = 0
    this.candBpm = 0
    this.refKey = null
    this.candKey = null
    this.lastPhase = 'groove'
    this.pauseSince = -1
    this.musicMs = 0
    this.quietUntil = -Infinity
    this.held = null
  }

  /** The tempo now comes from elsewhere (another mode, a clock that woke up): the next one is a first lock, not a change. */
  resetTempo(): void {
    this.refBpm = 0
    this.candBpm = 0
  }

  /** Call every frame. Returns the event the frame produced, or null. */
  update(f: TrackChangeFrame): TrackChangeEvent | null {
    const paused = f.phase === 'break' || f.phase === 'build'
    // silence between sets is over (a held change is 45 s old at most: it goes out below instead)
    if (!paused && !this.held && this.pauseSince >= 0 && f.t - this.pauseSince > TRACK_CHANGE.breakMaxMs) this.reset()
    // all three run every frame: each keeps its own reference up to date
    const bpm = this.trackBpm(f)
    const key = this.trackKey(f)
    const drop = this.trackDrop(f)
    if (f.proLinkAlive && this.lastTrackId) {
      this.quietUntil = Math.max(this.quietUntil, f.t + TRACK_CHANGE.prolinkQuietMs)
      this.held = null
    }
    let reason = drop ?? bpm ?? key
    if (this.held) {
      // the break goes on: whatever else matures meanwhile is the same change
      if (paused && f.t - this.heldAt < TRACK_CHANGE.holdMaxMs) return null
      reason = drop ?? this.held
      this.held = null
    } else {
      // a change that matured while quiet is absorbed: the reference moved, nobody is told
      if (!reason || f.t < this.quietUntil) return null
      if (!drop && paused) { this.held = reason; this.heldAt = f.t; return null }
    }
    this.quietUntil = f.t + TRACK_CHANGE.audioCooldownMs
    return (this.last = { at: f.t, source: 'audio', reason })
  }

  /** A status packet named this rekordbox id on the followed deck. 0 = nothing loaded. */
  feedProLink(trackId: number, t: number, reason = 'Pro DJ Link'): TrackChangeEvent | null {
    if (!trackId || trackId === this.lastTrackId) return null
    // The link joined with music already playing: this names the song on air, it does not change it.
    // refBpm alone misses it: picking Pro DJ Link as the tempo source has just zeroed it (resetTempo).
    const joined = !this.lastTrackId && (this.refBpm > 0 || this.musicMs >= TRACK_CHANGE.musicMinMs)
    this.lastTrackId = trackId
    this.quietUntil = Math.max(this.quietUntil, t + TRACK_CHANGE.prolinkQuietMs)
    this.held = null
    // The deck said it: the audio references belong to the old track. Kept,
    // a candidate maturing after the quiet window reported the same change a
    // second time and the playlist turned two pages.
    this.refBpm = 0
    this.candBpm = 0
    this.refKey = null
    this.candKey = null
    if (joined) return null
    return (this.last = { at: t, source: 'prolink', reason, trackId })
  }

  private trackBpm(f: TrackChangeFrame): string | null {
    if (!(f.bpm > 0) || f.bpmConfidence < TRACK_CHANGE.bpmConfidence) return null
    if (!this.refBpm) { this.refBpm = f.bpm; this.refBpmSince = f.t; return null }
    if (near(f.bpm, this.refBpm)) { this.candBpm = 0; return null }
    // ponytail: an octave flip (128 → 64) is the tracker misreading the same
    // tempo, not a new track; a real halftime switch is lost with it
    if (near(f.bpm, this.refBpm * 2) || near(f.bpm, this.refBpm / 2)) return null
    const stale = f.t - this.candBpmSeen > TRACK_CHANGE.bpmGapMs
    this.candBpmSeen = f.t
    if (!this.candBpm || stale || !near(f.bpm, this.candBpm)) { this.candBpm = f.bpm; this.candBpmSince = f.t; return null }
    if (f.t - this.candBpmSince < TRACK_CHANGE.bpmHoldMs) return null
    // the new tempo has held: it is the reference now. It is a track change
    // only if the old one had settled; an estimator still hunting is not news.
    const settled = this.candBpmSince - this.refBpmSince >= TRACK_CHANGE.bpmStableMs
    const reason = settled ? `BPM ${Math.round(this.refBpm)} → ${Math.round(f.bpm)}` : null
    this.refBpm = f.bpm
    this.refBpmSince = this.candBpmSince
    this.candBpm = 0
    return reason
  }

  private trackKey(f: TrackChangeFrame): string | null {
    const k = f.key && f.key.confidence >= TRACK_CHANGE.keyConfidence ? f.key : null
    if (!k) return null
    if (!this.refKey) { this.refKey = k; return null }
    if (sameKey(k, this.refKey)) { this.candKey = null; return null }
    const stale = f.t - this.candKeySeen > TRACK_CHANGE.keyGapMs
    this.candKeySeen = f.t
    if (stale || !sameKey(k, this.candKey)) { this.candKey = k; this.candKeySince = f.t; return null }
    if (f.t - this.candKeySince < TRACK_CHANGE.keyHoldMs) return null
    const reason = `tonalità ${keyName(this.refKey)} → ${keyName(k)}`
    this.refKey = k
    this.candKey = null
    return reason
  }

  private trackDrop(f: TrackChangeFrame): string | null {
    const paused = f.phase === 'break' || f.phase === 'build'
    const wasPaused = this.lastPhase === 'break' || this.lastPhase === 'build'
    this.lastPhase = f.phase
    if (!paused) this.musicMs += Math.min(100, Math.max(0, f.t - this.lastT))   // capped: a stalled frame is not music
    this.lastT = f.t
    if (paused && !wasPaused) { this.pauseSince = f.t; return null }
    if (paused || !wasPaused) return null
    const held = this.pauseSince >= 0 ? f.t - this.pauseSince : 0
    this.pauseSince = -1
    return f.phase === 'peak' && held >= TRACK_CHANGE.breakMinMs && this.musicMs >= TRACK_CHANGE.musicMinMs ? `drop dopo ${Math.round(held / 1000)} s di pausa` : null
  }
}

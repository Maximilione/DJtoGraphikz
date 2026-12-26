/**
 * MIDI clock: the tempo the mixer already knows.
 *
 * Everything else in this app guesses the tempo from the air — spectral flux,
 * autocorrelation, a PLL that nudges itself onto onsets. It works, and it is
 * still a guess. A CDJ, a mixer or Traktor sends the real thing down a cable
 * that has been open since v0.11: **24 ticks per quarter note**, plus start,
 * stop and a song-position pointer that says where in the bar we are.
 *
 * This is a pure parser — bytes and timestamps in, tempo and phase out, no
 * Web MIDI, no AudioContext, no DOM — so `scripts/check-midiclock.mjs` can
 * feed it a synthetic 128 BPM clock and assert on what comes back.
 *
 * It deliberately does **not** feed the PLL in `BeatTracker`. A clock that is
 * exact must not be pulled 35% towards whatever the hats did; when the clock
 * is running it owns phase outright and the tracker keeps doing the job only
 * it can do — per-band onsets.
 */

/** MIDI System Realtime status bytes. */
export const MIDI_CLOCK = 0xf8
export const MIDI_START = 0xfa
export const MIDI_CONTINUE = 0xfb
export const MIDI_STOP = 0xfc
/** System Common: song position pointer, 14 bits in units of a sixteenth note. */
export const MIDI_SONG_POSITION = 0xf2

const TICKS_PER_BEAT = 24
const TICKS_PER_SIXTEENTH = 6
const BEATS_PER_BAR = 4

/** No tick for this long and the transport is gone, whatever it last said. */
const SILENCE_MS = 1500

/** Two beats of intervals: one was not enough for software that sends its ticks in audio blocks (11.6 or 23.2 ms apart). */
const WINDOW = TICKS_PER_BEAT * 2

export interface ClockState {
  /** The clock is ticking and its tempo is usable. */
  running: boolean
  bpm: number
  /** 0..1 inside the current beat, interpolated between ticks. */
  beatPhase: number
  /** 0..1 inside the current 4-beat bar. */
  barPhase: number
  /** True on the first read after a beat boundary went past. */
  beatDetected: boolean
  /**
   * False when the tempo is good but the ticks are not counted from a known
   * point: no Start was heard, or some were lost. Phase and beats are then a
   * guess. Absent (Pro DJ Link) means positioned.
   */
  positioned?: boolean
}

export class MidiClock {
  /**
   * Ticks received since the last Start, or since the position the pointer
   * gave us — so the next tick to arrive has index `ticks`, and the first one
   * after Start is index 0, the downbeat itself.
   */
  private ticks = 0
  private lastTickAt = 0
  private intervals: number[] = []
  /** Tempo from the window of intervals, recomputed only when they change: read() is called several times a frame. */
  private bpmCache = 0
  /** Consecutive implausible intervals: one is a burst or a GC pause, a run is a real stall. */
  private badRun = 0
  private transportRunning = false
  private everStarted = false
  /** Beat boundaries crossed but not yet reported to a caller. */
  private pendingBeat = false
  /** `ticks` counts from a Start or a song position, with none missing since. */
  private positioned = false
  /** Between Stop and the next Start/Continue: ticks still come, but the song is not moving. */
  private stopped = false
  /** Where the song stands while stopped (`ticks` and `positioned` at Stop, or from the pointer since): Continue resumes here. */
  private songTicks = 0
  private songPositioned = false

  /**
   * One MIDI status byte. `data1`/`data2` only matter for the song-position
   * pointer. `nowMs` is the event timestamp — pass the MIDI event's own
   * timestamp where the port provides one, since it is measured closer to the
   * wire than the moment JavaScript got round to the callback.
   */
  onByte(status: number, nowMs: number, data1 = 0, data2 = 0): void {
    switch (status) {
      case MIDI_CLOCK:
        if (!this.transportRunning) {
          // Many devices tick continuously and only send Start when the deck
          // rolls. A tick is enough to know the tempo, so take it.
          this.transportRunning = true
          this.everStarted = true
        }
        if (this.lastTickAt > 0) {
          const dt = nowMs - this.lastTickAt
          // ticks went missing: how many, nobody knows
          if (dt >= 62) this.positioned = false
          // Slower than 40 BPM is a dropped message or a stall: one is
          // skipped, a run of them means the clock really stopped, and the
          // window starts over. Faster than 300 BPM is ticks delivered
          // together: they stay in, the long interval beside them makes up
          // for it, unless they never spread out again.
          const together = dt >= 0 && dt <= 8
          if (dt > 8 && dt < 62) this.badRun = 0
          else this.badRun++
          if (this.badRun <= (together ? 6 : 3)) {
            if (dt >= 0 && dt < 62) {
              this.intervals.push(dt)
              if (this.intervals.length > WINDOW) this.intervals.shift()
              this.bpmCache = this.computeTempo()
            }
          } else {
            this.intervals.length = 0
            this.badRun = 0
            this.bpmCache = 0
          }
        }
        if (this.stopped) this.positioned = false
        this.lastTickAt = nowMs
        // This tick is index `ticks`: the 25th one (index 24) opens beat 2.
        // Index 0 is the beat Start already announced.
        if (this.ticks > 0 && this.ticks % TICKS_PER_BEAT === 0) this.pendingBeat = true
        this.ticks++
        break

      case MIDI_START:
        this.ticks = 0
        this.positioned = true
        this.stopped = false
        this.pendingBeat = true      // Start *is* a downbeat
        this.transportRunning = true
        this.everStarted = true
        this.lastTickAt = 0
        this.badRun = 0
        break

      case MIDI_CONTINUE:
        if (this.stopped) {
          // the ticks heard meanwhile only told the tempo
          this.ticks = this.songTicks
          this.positioned = this.songPositioned
          this.pendingBeat = false
        }
        this.stopped = false
        this.transportRunning = true
        this.everStarted = true
        this.lastTickAt = 0
        this.badRun = 0
        break

      case MIDI_STOP:
        this.transportRunning = false
        if (!this.stopped) {
          this.songTicks = this.ticks
          this.songPositioned = this.positioned
        }
        this.stopped = true
        // a beat crossed just before Stop must not fire on Continue
        this.pendingBeat = false
        break

      case MIDI_SONG_POSITION: {
        // 14-bit little-endian, in sixteenth notes from the top of the song.
        const sixteenths = (data2 << 7) | data1
        this.ticks = sixteenths * TICKS_PER_SIXTEENTH
        this.positioned = true
        this.songTicks = this.ticks
        this.songPositioned = true
        this.lastTickAt = 0
        break
      }
    }
  }

  /** Forget everything — a port closed, or the user switched away from MIDI. */
  reset(): void {
    this.ticks = 0
    this.lastTickAt = 0
    this.intervals = []
    this.bpmCache = 0
    this.badRun = 0
    this.transportRunning = false
    this.everStarted = false
    this.pendingBeat = false
    this.positioned = false
    this.stopped = false
    this.songTicks = 0
    this.songPositioned = false
  }

  /** Has this clock ever seen a tick? Used to offer the mode, not to trust it. */
  get seen(): boolean { return this.everStarted }

  /**
   * Pure: reading never changes the clock, so the tempo can be asked for from
   * anywhere. `beatDetected` stays true until someone calls `clearBeat()` —
   * exactly one caller per frame should, and that caller is the one driving
   * the visuals.
   */
  read(nowMs: number): ClockState {
    const bpm = this.bpmCache
    const alive = this.transportRunning
      && bpm > 0
      && this.lastTickAt > 0
      && nowMs - this.lastTickAt < SILENCE_MS

    if (!alive) {
      return { running: false, bpm, beatPhase: 0, barPhase: 0, beatDetected: false, positioned: this.positioned }
    }

    const tickMs = 60000 / (bpm * TICKS_PER_BEAT)
    // Interpolate inside the tick we are in, so phase moves every frame at
    // 60 fps instead of stepping 24 times a beat. The tick we are in is the
    // last one received, index ticks - 1. Never a full tick: with the next one
    // late, phase would wrap while the beat in the bar has not moved yet.
    const within = Math.min(0.999, Math.max(0, (nowMs - this.lastTickAt) / tickMs))
    const idx = Math.max(0, this.ticks - 1)
    const tickPos = (idx % TICKS_PER_BEAT) + within
    const beatPhase = (tickPos / TICKS_PER_BEAT) % 1
    const beatInBar = Math.floor(idx / TICKS_PER_BEAT) % BEATS_PER_BAR

    return {
      running: true,
      bpm,
      beatPhase,
      barPhase: (beatInBar + beatPhase) / BEATS_PER_BAR,
      beatDetected: this.pendingBeat,
      positioned: this.positioned,
    }
  }

  /** Mark the reported beat as consumed, so it fires once and not every frame. */
  clearBeat(): void { this.pendingBeat = false }

  /**
   * Tempo from the span of the window, not from its median interval. Web MIDI
   * timestamps come whole or nearly (1 ms steps on some ports): at 128 BPM a
   * tick is 19.53 ms, every interval reads 19 or 20, and the median said 125 or
   * 131.6 and hopped between them. Over the window the rounding cancels out —
   * a late tick makes the next one early. Ticks sent in audio blocks cancel
   * out the same way, as long as short and long intervals both stay in. Only
   * a lone outlier, with no opposite to balance it, is left out: a dropped
   * tick, or one extra in a USB burst.
   * shortcut: two ticks lost inside two beats read ~4% slow until they leave
   * the window; they look exactly like block-quantised ticks.
   */
  private computeTempo(): number {
    if (this.intervals.length < 6) return 0
    let span = this.intervals.reduce((a, b) => a + b, 0), n = this.intervals.length
    const mean = span / n
    const odd = this.intervals.filter(dt => dt < mean * 0.4 || dt > mean * 1.6)
    if (odd.length === 1) { span -= odd[0]; n-- }
    const bpm = 60000 / ((span / n) * TICKS_PER_BEAT)
    return bpm >= 40 && bpm <= 300 ? bpm : 0
  }
}

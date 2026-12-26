// Pure-DSP beat tracking: onset detection, tempo estimation, phase locking.
// No Web Audio here — it eats spectrum frames, so it can be unit-tested with
// synthetic patterns. AudioAnalyzer owns the plumbing and delegates to this.

export interface BeatFrame {
  /** onset strength this frame (already log-compressed spectral flux) */
  flux: number
  /** true on the frame a beat is confirmed (one frame after its peak) */
  beat: boolean
  /** 0..1 position in the current beat (phase-locked, never hard-snapped when locked) */
  beatPhase: number
  /** 0..1 position in the current 4-beat bar (downbeat auto-estimated) */
  barPhase: number
  /** own tempo estimate from autocorrelation, 0 until confident */
  acfBpm: number
  /** 0..1 confidence of acfBpm */
  acfConfidence: number
}

const HISTORY = 80              // ~1.3s of flux history for the threshold
const GRID_MS = 10              // onset envelope on a FIXED 100Hz grid: frame
                                // jitter and dynamic-res rate changes stop
                                // biasing the lag→BPM conversion
const ENV_SIZE = 1024           // ~10.2s of envelope
const BPM_MIN = 70
// gabber and frenchcore sit at 190-220; the octave check in estimateTempo keeps
// the wider range from turning a slow track into its double
const BPM_MAX = 225
/** Most estimates with no real peak the tempo is held through: 40 s, a long break */
const HOLD_MAX = 80

function acfAt(acf: Float32Array, i: number, max: number): number {
  return i >= 0 && i <= max ? acf[i] : 0
}

/**
 * Median of a small array, into a caller-owned scratch buffer. Called twice per
 * frame: allocating a copy each time (plus the map() feeding the second call)
 * meant three arrays and two sorts every frame, forever.
 */
function medianInto(scratch: Float32Array, n: number): number {
  const s = scratch.subarray(0, n)
  s.sort()
  const m = n >> 1
  return n % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

export class BeatTracker {
  // flux history as a ring: the median does not care about order, and a
  // push/shift pair per frame was garbage for nothing
  private hist = new Float64Array(HISTORY)
  private histN = 0
  private histHead = 0
  private medianScratch = new Float32Array(HISTORY)
  private f1 = 0                       // flux one frame ago (peak-picking)
  private f2 = 0                       // flux two frames ago
  private prevLogSpec: Float32Array = new Float32Array(0)
  private currLogSpec: Float32Array = new Float32Array(0)

  // Onset envelopes on the 100Hz grid: kick band (tempo anchor) + full band
  // (voting — covers breakdowns where the kick disappears)
  private env = new Float32Array(ENV_SIZE)
  private envFull = new Float32Array(ENV_SIZE)
  private gridPos = 0
  private gridStartMs = 0
  /** the ACF (~0.7M MAC) runs on the clock, twice a second, not every 30 frames: 144 Hz is not 5 Hz */
  private nextAcfMs = 0

  private lastLowFlux = 0
  private lastFullFlux = 0

  /** genre hint: Rayleigh prior center for the tempo search (AutoVJ sets it) */
  tempoPrior = 126

  acfBpm = 0
  acfConfidence = 0
  private heldBpm = 0
  private tempoCandidates: number[] = []
  /** estimates with no real peak still to be ignored; every one with a real peak earns eight */
  private hold = 0

  // Phase-locked loop
  private phase = 0
  private beatIndex = 0
  private lastBeatAt = 0
  private lastTime = 0

  // Downbeat: onset strength accumulated per beat slot; strongest slot = 1
  private slotStrength = [0, 0, 0, 0]
  private beatsSinceRotate = 0

  // Anti-phase evidence: if the strong onsets keep landing at phase 0.5 the
  // PLL locked on the offbeat (hats) — flip half a period
  private gridEvidence = 0
  private antiEvidence = 0
  private antiRun = 0

  // Where the kick-band onsets fall in the beat cycle, in eighths of a beat.
  // The anti-phase flip only knows about half a beat; a grid anchored on a
  // stab a quarter of a beat off the kick never saw a kick within its
  // acceptance window again. Every 16 onsets the grid moves to the bin the
  // kicks actually recur in.
  private phaseBins = new Float32Array(8)
  private onsetsSinceRecentre = 0
  private l1 = 0                       // kick-band flux one frame ago

  /** external tempo (library/manual) the PLL free-runs on; 0 = unknown */
  externalBpm = 0
  /** externalBpm is another estimate (the BPM library), not the operator's number: a confident ACF may overrule it */
  externalIsGuess = false
  /** why each beat was accepted — the replay tool reads it; nothing in the app does */
  readonly accepted = { anchor: 0, grid: 0, flip: 0, resync: 0, free: 0, recentre: 0 }
  /** last adaptive threshold — the replay tool reads it */
  lastThreshold = 0
  sensitivity = 1.4

  /** `keepBpm`: a tempo to go on with until the estimate is back (see `heldBpm` in bpm()) */
  reset(keepBpm = 0) {
    this.histN = this.histHead = 0
    this.f1 = this.f2 = 0
    this.prevLogSpec = new Float32Array(0)
    this.currLogSpec = new Float32Array(0)
    this.env.fill(0)
    this.envFull.fill(0)
    this.gridPos = 0
    this.gridStartMs = 0
    this.nextAcfMs = 0
    this.lastLowFlux = this.lastFullFlux = 0
    this.lastTime = 0
    this.lastThreshold = 0
    this.beatsSinceRotate = 0
    this.acfBpm = 0
    this.acfConfidence = 0
    this.heldBpm = keepBpm
    this.tempoCandidates = []
    this.hold = 0
    this.phase = 0
    this.beatIndex = 0
    this.lastBeatAt = 0
    this.gridEvidence = 0
    this.antiEvidence = 0
    this.antiRun = 0
    this.phaseBins.fill(0)
    this.onsetsSinceRecentre = 0
    this.l1 = 0
    this.slotStrength = [0, 0, 0, 0]
  }

  /** The operator hit the beat: the grid goes to the nearest one (a hair before it when early, so it still fires) */
  snapToBeat(): void { this.phase = this.phase >= 0.5 ? 1 - 1e-6 : 0 }

  /** Best tempo this tracker knows: caller's external BPM wins when the ACF agrees or is unsure */
  bpm(): number {
    if (this.externalBpm > 0) {
      if (!this.externalIsGuess || this.acfConfidence <= 0.5) return this.externalBpm
      // The library folds every tempo into 90-180 (200 is reported as 100, 75 as
      // 150) and holds a stale value across a mix. Our own estimate, when sure,
      // names the octave; the library's number is kept where the two agree within
      // 3% (it is the steadier one), and dropped when they are simply apart.
      for (const k of [1, 2, 0.5]) {
        if (Math.abs(this.acfBpm - this.externalBpm * k) <= this.externalBpm * k * 0.03) return this.externalBpm * k
      }
    }
    if (this.acfConfidence > 0.5) return this.acfBpm
    // a breakdown takes the confidence away, not the tempo: the PLL keeps the
    // last tempo it trusted instead of falling back to free onset detection,
    // which fires on every hat (23% of beats at half a period on a tekno mix)
    return this.heldBpm
  }

  /**
   * Feed one spectrum frame (0..1 magnitudes). Returns the beat state.
   * `nowMs` is the caller's clock; frames are assumed roughly regular.
   */
  update(spectrum: ArrayLike<number>, binHz: number, nowMs: number, bandFluxOut?: number[], active = true): BeatFrame {
    const n = spectrum.length
    if (this.prevLogSpec.length !== n) {
      this.prevLogSpec = new Float32Array(n)
      this.currLogSpec = new Float32Array(n)
      // seed with this frame: against zeros every bin would read as an onset
      // and the first frame after a reset put one huge impulse into the ACF
      for (let i = 0; i < n; i++) this.prevLogSpec[i] = Math.log1p((spectrum[i] as number) * 8)
    }

    // --- onset strength: positive log-magnitude flux, kick-weighted ---
    // log compression makes the flux level-independent: a quiet club feed and
    // a hot line-in produce comparable onset curves
    let flux = 0
    let lowFlux = 0
    for (let i = 0; i < n; i++) {
      const curr = Math.log1p((spectrum[i] as number) * 8)
      // SuperFlux: compare against the MAX of the previous frame's neighborhood
      // (±2 bins) — vibrato and tonal movement stop counting as onsets
      let prevMax = this.prevLogSpec[i]
      if (i > 1 && this.prevLogSpec[i - 2] > prevMax) prevMax = this.prevLogSpec[i - 2]
      if (i > 0 && this.prevLogSpec[i - 1] > prevMax) prevMax = this.prevLogSpec[i - 1]
      if (i < n - 1 && this.prevLogSpec[i + 1] > prevMax) prevMax = this.prevLogSpec[i + 1]
      if (i < n - 2 && this.prevLogSpec[i + 2] > prevMax) prevMax = this.prevLogSpec[i + 2]
      const diff = curr - prevMax
      if (diff > 0) {
        const w = i < n / 8 ? 3.0 : i < n / 4 ? 2.0 : i < n / 2 ? 1.0 : 0.5
        flux += diff * w
        const hz = i * binHz
        if (hz < 250) lowFlux += diff
        if (bandFluxOut) {
          if (hz >= 500 && hz < 2000) bandFluxOut[1] += diff
          else if (hz >= 4000 && hz < 12000) bandFluxOut[2] += diff
          else if (hz < 250) bandFluxOut[0] += diff
        }
      }
      this.currLogSpec[i] = curr
    }
    // swap buffers: neighbors of the PREVIOUS frame must stay intact all loop
    const swap = this.prevLogSpec
    this.prevLogSpec = this.currLogSpec
    this.currLogSpec = swap
    flux /= n
    lowFlux /= n

    // --- timing ---
    const dt = this.lastTime ? Math.min(nowMs - this.lastTime, 500) : 16.7
    this.lastTime = nowMs

    // silence: keep the spectra fresh but detect nothing and learn no tempo
    if (!active) {
      this.f2 = this.f1
      this.f1 = flux
      // the operator's tempo (or a clock's) needs no signal: the grid keeps turning.
      // lastBeatAt stays put, so the first strong onset back can still re-anchor it.
      let beat = false
      if (this.externalBpm > 0 && !this.externalIsGuess) {
        this.phase += (dt / 1000) * (this.externalBpm / 60)
        while (this.phase >= 1) {
          this.phase -= 1
          this.beatIndex = (this.beatIndex + 1) % 4
          beat = true
        }
      }
      return { flux, beat, beatPhase: this.phase, barPhase: (this.beatIndex + this.phase) / 4, acfBpm: this.acfBpm, acfConfidence: this.acfConfidence }
    }

    // --- onset envelopes on the fixed grid (timestamp-accurate) ---
    if (!this.gridStartMs) this.gridStartMs = nowMs
    const slot = Math.floor((nowMs - this.gridStartMs) / GRID_MS)
    // sample-and-hold across the slots this frame spans: zeros between frames
    // would put a comb artifact in the ACF and bias the tempo peak
    while (this.gridPos < slot) {
      this.gridPos++
      const zi = this.gridPos % ENV_SIZE
      this.env[zi] = this.lastLowFlux
      this.envFull[zi] = this.lastFullFlux
    }
    const gi = this.gridPos % ENV_SIZE
    this.env[gi] = Math.max(this.env[gi], lowFlux)
    this.envFull[gi] = Math.max(this.envFull[gi], flux)
    this.lastLowFlux = lowFlux
    this.lastFullFlux = flux
    if (nowMs >= this.nextAcfMs) {
      this.nextAcfMs = nowMs + 500
      this.estimateTempo()
    }

    // --- adaptive threshold: median + MAD (robust to build-ups and outliers) ---
    this.hist[this.histHead] = flux
    this.histHead = (this.histHead + 1) % HISTORY
    if (this.histN < HISTORY) this.histN++
    let beat = false
    if (this.histN >= 16) {
      const hn = this.histN
      const hist = this.hist
      for (let i = 0; i < hn; i++) this.medianScratch[i] = hist[i]
      const med = medianInto(this.medianScratch, hn)
      for (let i = 0; i < hn; i++) this.medianScratch[i] = Math.abs(hist[i] - med)
      const mad = medianInto(this.medianScratch, hn)
      const threshold = med + (mad * 1.4826) * (1.5 * this.sensitivity)
      this.lastThreshold = threshold

      // peak picking one frame late: f1 must be a local max above threshold
      const isPeak = this.f1 > threshold && this.f1 >= this.f2 && this.f1 >= flux && this.f1 > 0.002

      if (isPeak) {
        const bpm = this.bpm()
        const period = bpm > 0 ? 60000 / bpm : 0
        const since = nowMs - this.lastBeatAt
        if (period > 0) {
          this.recordOnsetPhase()
          // first-ever onset anchors the grid — with an external BPM the PLL
          // otherwise free-runs from an arbitrary phase and never locks
          if (this.lastBeatAt === 0) {
            this.phase = 0
            beat = true
            this.accepted.anchor++
          }
          // acceptance is anchored to the PLL phase, not to the last accepted
          // beat — a wrong anchor would lock the grid onto the hats forever
          const d = Math.min(this.phase, 1 - this.phase)
          const refractoryOk = since > period * 0.4
          if (beat) { /* anchored above */ }
          // (never narrower than two frames: at 30 fps and 200 BPM a frame is
          // a ninth of a beat, and an onset one frame late fell outside a fixed window)
          else if (refractoryOk && d < Math.min(0.25, Math.max(0.15, 2 * dt / period))) {
            beat = true
            this.accepted.grid++
            // kick-band strength, not full flux: the grid belongs to the kick,
            // and a stab louder than the kick in the full band flipped it
            this.gridEvidence = this.gridEvidence * 0.9 + this.l1
            // the other side forgets at the same rate: a stab every fourth
            // beat must not pile up against a kick on every beat
            this.antiEvidence *= 0.9
            this.antiRun = 0
          } else if (refractoryOk && d > 0.35) {
            // strong onsets consistently on the offbeat → we are anti-phase
            this.antiEvidence = this.antiEvidence * 0.9 + this.l1
            this.gridEvidence *= 0.9
            this.antiRun++
            // flip only on a run of offbeat hits with nothing on the grid in
            // between: one loud stab must not turn the grid around
            if (this.antiEvidence > this.gridEvidence * 1.3 && this.antiRun >= 3) {
              this.antiRun = 0
              this.phase = (this.phase + 0.5) % 1
              const t = this.gridEvidence
              this.gridEvidence = this.antiEvidence
              this.antiEvidence = t
              beat = true
              this.accepted.flip++
            }
          } else if (since > period * 4 && this.f1 > threshold * 2) {
            // the grid is lost — nothing accepted for four beats (a break, a
            // track change) — so the next strong onset becomes the new
            // anchor. That is the drop, and it lands on it.
            // It used to be "any onset above 3x the median, any time": on a
            // house track with a dotted-eighth stab that fired on every stab,
            // 341 times in 443 beats, and ran the grid at 4/3 of the tempo.
            this.phase = 0
            beat = true
            this.accepted.resync++
          }
        } else if (since > 200 || this.lastBeatAt === 0) {
          beat = true // no tempo yet — free detection with a hard 200ms floor
          this.accepted.free++
        }
      }
    }
    this.f2 = this.f1
    this.f1 = flux
    this.l1 = lowFlux

    // --- phase: free-runs on tempo, gently pulled onto detected beats (PLL) ---
    const bpm = this.bpm()
    if (bpm > 0) this.phase += (dt / 1000) * (bpm / 60)
    while (this.phase >= 1) {
      this.phase -= 1
      this.beatIndex = (this.beatIndex + 1) % 4
      this.beatsSinceRotate++
    }
    if (beat) {
      this.lastBeatAt = nowMs
      if (bpm > 0) {
        // soft correction: pull 35% of the phase error, never a hard snap
        const err = this.phase < 0.5 ? -this.phase : 1 - this.phase
        this.phase = (this.phase + err * 0.35 + 1) % 1
      } else {
        this.phase = 0
        this.beatIndex = (this.beatIndex + 1) % 4
      }
      // downbeat histogram: the strongest recurring slot is beat 1
      // (a beat heard just before the phase wraps belongs to the slot about to start)
      const slot = bpm > 0 && this.phase >= 0.5 ? (this.beatIndex + 1) % 4 : this.beatIndex
      this.slotStrength[slot] = this.slotStrength[slot] * 0.9 + this.f1
      for (let i = 0; i < 4; i++) if (i !== slot) this.slotStrength[i] *= 0.98
      this.maybeRotateDownbeat()
    }

    return {
      flux,
      beat,
      beatPhase: this.phase,
      barPhase: (this.beatIndex + this.phase) / 4,
      acfBpm: this.acfBpm,
      acfConfidence: this.acfConfidence,
    }
  }

  /** kick-band onset strength per eighth of the beat cycle; every 16 onsets the
      grid is moved onto the bin the kicks recur in, if it is clearly not bin 0 */
  private recordOnsetPhase() {
    // the peak was one frame ago: its phase is the current one minus a frame,
    // close enough at an eighth of a beat
    const bin = Math.round(this.phase * 8) % 8
    for (let i = 0; i < 8; i++) this.phaseBins[i] *= 0.97
    this.phaseBins[bin] += this.l1
    if (++this.onsetsSinceRecentre < 16) return
    this.onsetsSinceRecentre = 0
    let best = 0
    for (let i = 1; i < 8; i++) if (this.phaseBins[i] > this.phaseBins[best]) best = i
    // bins 7 and 1 are the acceptance window itself, the PLL handles those
    if (best >= 2 && best <= 6 && this.phaseBins[best] > this.phaseBins[0] * 1.5) {
      this.phase = (this.phase - best / 8 + 1) % 1
      const rotated = Array.from(this.phaseBins)
      for (let i = 0; i < 8; i++) this.phaseBins[i] = rotated[(i + best) % 8]
      this.gridEvidence = this.antiEvidence = 0
      this.accepted.recentre++
    }
  }

  /** rotate beatIndex so the strongest slot becomes the downbeat — only on clear evidence */
  private maybeRotateDownbeat() {
    if (this.beatsSinceRotate < 16) return
    let best = 0
    for (let i = 1; i < 4; i++) if (this.slotStrength[i] > this.slotStrength[best]) best = i
    if (best !== 0 && this.slotStrength[best] > this.slotStrength[0] * 1.3) {
      this.beatIndex = (this.beatIndex - best + 4) % 4
      const rotated = [...this.slotStrength]
      for (let i = 0; i < 4; i++) this.slotStrength[i] = rotated[(i + best) % 4]
    }
    this.beatsSinceRotate = 0
  }

  /** autocorrelation on the fixed 100Hz grid, kick + full band voting,
      comb filterbank with a genre-tunable Rayleigh prior */
  private estimateTempo() {
    const N = Math.min(this.gridPos + 1, ENV_SIZE)
    if (N < 380) return // ~3.8s before guessing

    // unroll both rings chronologically, mean-removed
    const eK = new Float32Array(N)
    const eF = new Float32Array(N)
    for (let i = 0; i < N; i++) {
      const src = (this.gridPos - N + 1 + i + ENV_SIZE * 4) % ENV_SIZE
      eK[i] = this.env[src]
      eF[i] = this.envFull[src]
    }
    let mK = 0, mF = 0
    for (let i = 0; i < N; i++) { mK += eK[i]; mF += eF[i] }
    mK /= N; mF /= N
    let nK = 0, nF = 0
    for (let i = 0; i < N; i++) {
      eK[i] -= mK; nK += eK[i] * eK[i]
      eF[i] -= mF; nF += eF[i] * eF[i]
    }
    if (nK < 1e-9) return

    const lagMin = Math.max(2, Math.floor(60000 / BPM_MAX / GRID_MS))
    const lagMax = Math.min(N - 1, Math.ceil(60000 / BPM_MIN / GRID_MS))
    const lagTop = Math.min(N - 1, lagMax * 4 + 1)
    const acfK = new Float32Array(lagTop + 1)
    const acfF = new Float32Array(lagTop + 1)
    for (let lag = lagMin; lag <= lagTop; lag++) {
      let sK = 0, sF = 0
      for (let i = lag; i < N; i++) { sK += eK[i] * eK[i - lag]; sF += eF[i] * eF[i - lag] }
      acfK[lag] = sK / nK
      acfF[lag] = nF > 1e-9 ? sF / nF : 0
    }

    const comb = (acf: Float32Array, lag: number) => {
      let score = 0
      for (let k = 1; k <= 4; k++) {
        const kl = k * lag
        if (kl >= N) break
        const a = Math.max(acfAt(acf, kl - 1, lagTop), acfAt(acf, kl, lagTop), acfAt(acf, kl + 1, lagTop))
        score += a / k
      }
      return score
    }

    // Rayleigh prior centered on the genre hint (AutoVJ) — octave errors
    // resolve toward what is actually playing tonight
    const rp = 60000 / Math.max(this.tempoPrior, 60) / GRID_MS
    let bestLag = 0, bestScore = 0
    for (let lag = lagMin; lag <= lagMax; lag++) {
      let score = comb(acfK, lag) + 0.45 * comb(acfF, lag)
      const r = lag / (rp * rp) * Math.exp(-(lag * lag) / (2.0 * rp * rp))
      score *= r * rp * 1.65
      if (score > bestScore) { bestScore = score; bestLag = lag }
    }
    if (!bestLag) return

    // A break with no kick: the window holds pads and noise, the best lag is whatever
    // the noise made, and a few that landed close made it a sure tempo — the drop came
    // back on the wrong grid for 3 s. The tempo found on real peaks is kept instead,
    // for a while only: a kick buried under the bass never peaks higher than this, and
    // with no strong tempo before it (or once the hold is over) it locks as always.
    // The hold is earned estimate by estimate: one lucky peak is not a tempo to defend,
    // and neither is one still looking for its confidence.
    const top = Math.max(acfAt(acfK, bestLag - 1, lagTop), acfK[bestLag], acfAt(acfK, bestLag + 1, lagTop))
    if (top >= 0.2) this.hold = Math.min(HOLD_MAX, this.hold + 8)
    else if (this.hold > 0 && this.acfConfidence > 0.5) { this.hold--; return }

    // Octave check. The comb sums the ACF at multiples of the lag, so twice the
    // period always scores as well as the period: a kick every 300 ms (200 BPM)
    // read as 100, and the prior alone cannot tell them apart. The kick band can:
    // a kick on every half period puts a peak there as high as the one at the lag;
    // a kick on the beat with hats in between does not.
    // Only when a hard genre was chosen (prior from 150 up), and only for a half
    // period nearly as strong as the period: at the neutral prior, and at 0.75,
    // a 90-110 BPM track with a bass note on the off-beat a third as loud as the
    // kick read double — far more music than the 185+ this is for.
    // shortcut: with no hard genre chosen, a kick train from ~174 BPM up reads at
    // half its tempo, as it always did. Telling it from a slow track with a loud
    // off-beat needs the snare (2 and 4), which nothing here looks for yet.
    // (summed over three lags: an onset is one or two slots wide, and a period that
    // falls between two slots splits its peak across them)
    const peakAt = (lag: number) => acfAt(acfK, lag - 1, lagTop) + acfAt(acfK, lag, lagTop) + acfAt(acfK, lag + 1, lagTop)
    const half = bestLag >> 1
    if (half > lagMin && this.tempoPrior >= 150) {
      // an odd lag halves between two slots: the window is centred there
      const h = peakAt(half) + (bestLag & 1 ? acfAt(acfK, half + 2, lagTop) : 0)
      if (h > 0.3 && h > 0.9 * peakAt(bestLag)) {
        bestLag = half
        if (acfK[half + 1] > acfK[bestLag]) bestLag = half + 1
        if (acfK[half - 1] > acfK[bestLag]) bestLag = half - 1
      }
    }

    // parabolic interpolation → sub-slot BPM precision
    const interp = (i: number) => {
      if (i <= lagMin || i >= lagTop) return i
      const y0 = acfK[i - 1], y1 = acfK[i], y2 = acfK[i + 1]
      const denom = y0 - 2 * y1 + y2
      if (Math.abs(denom) < 1e-9) return i
      return i + Math.max(-0.6, Math.min(0.6, 0.5 * (y0 - y2) / denom))
    }
    let lagF = interp(bestLag)
    // Refine on the furthest multiple of the lag the window holds: the same peak
    // k periods out is k times as precise. At 30 fps the onsets are quantised to
    // 33 ms frames and the first peak alone read 174 BPM as 168.
    for (let k = 2; k <= 4; k++) {
      const c = Math.round(lagF * k)
      if (c + k >= lagTop) break
      let m = c
      for (let i = c - k; i <= c + k; i++) if (acfK[i] > acfK[m]) m = i
      if (acfK[m] < 0.3) break
      lagF = interp(m) / k
    }
    const bpm = 60000 / (lagF * GRID_MS)

    // median of the recent raw candidates: one bad window can't yank the tempo
    this.tempoCandidates.push(bpm)
    if (this.tempoCandidates.length > 5) this.tempoCandidates.shift()
    if (this.tempoCandidates.length < 3) return
    const sorted = [...this.tempoCandidates].sort((a, b) => a - b)
    const medBpm = sorted[sorted.length >> 1]
    const spread = sorted[sorted.length - 1] - sorted[0]

    if (this.acfBpm > 0 && Math.abs(medBpm - this.acfBpm) < 3) {
      this.acfBpm = this.acfBpm * 0.8 + medBpm * 0.2
      this.acfConfidence = Math.min(1, this.acfConfidence + (spread < 2 ? 0.2 : 0.05))
    } else {
      this.acfBpm = medBpm
      this.acfConfidence = spread < 2 ? 0.4 : 0.2
    }
    if (this.acfConfidence > 0.5) this.heldBpm = this.acfBpm
  }

}

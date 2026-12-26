/**
 * Per-band hit pulses: for each of three bands (bass, mid, high) a flux value
 * per frame goes into a short history, and a frame whose flux stands above
 * mean + k·std fires a pulse of 1 that decays by 0.85 per 60 fps frame
 * (scaled by the real frame time: the same tail at 30 Hz and at 144).
 *
 * It used to live inline in AudioAnalyzer. It is its own class because the
 * phase replay tool (`scripts/check-phases.mjs`) must detect kicks exactly the
 * way the app does — a second copy of this arithmetic would drift.
 *
 * The histories are ring buffers and the result is one reused array: this
 * runs every frame all night, and three shift()s plus a fresh tuple a frame
 * is garbage for nothing. The sums run in arrival order, so the numbers are
 * the ones the array version produced.
 */
export class BandHits {
  /** ~1.3s at 60fps */
  readonly historySize = 80
  private buf = [new Float64Array(this.historySize), new Float64Array(this.historySize), new Float64Array(this.historySize)]
  /** values held per band, and the slot the next one goes in */
  private n = [0, 0, 0]
  private head = [0, 0, 0]
  private pulse = [0, 0, 0]
  private out: [number, number, number] = [0, 0, 0]
  sensitivity = 1.4
  /**
   * Flux under which a band fires nothing. Lower for the bass: divided by all the
   * bins with a dozen of its own, a kick over a held bassline peaks at 0.0004-0.0008.
   * Not lower still: at 0.0003 loud noise with no kick in it fires once a second.
   */
  private readonly floor = [0.0004, 0.0008, 0.0008]

  reset() {
    this.n[0] = this.n[1] = this.n[2] = 0
    this.head[0] = this.head[1] = this.head[2] = 0
    this.pulse[0] = this.pulse[1] = this.pulse[2] = 0
  }

  /**
   * `flux` per band, already divided by the bin count (the bass by the bin width too); `frames` = time since the
   * last call in 60 fps frames. Returns the three pulses (one array, reused).
   */
  update(flux: ArrayLike<number>, gated: number, frames = 1): [number, number, number] {
    const size = this.historySize
    const decay = frames === 1 ? 0.85 : Math.pow(0.85, frames)
    for (let b = 0; b < 3; b++) {
      const f = flux[b]
      const hist = this.buf[b]
      hist[this.head[b]] = f
      this.head[b] = (this.head[b] + 1) % size
      if (this.n[b] < size) this.n[b]++
      const n = this.n[b]
      if (n >= 10) {
        // oldest first: index 0 until the ring fills, then the slot after the newest
        const start = n < size ? 0 : this.head[b]
        let sum = 0
        for (let k = 0; k < n; k++) sum += hist[(start + k) % size]
        const mean = sum / n
        let sq = 0
        for (let k = 0; k < n; k++) sq += (hist[(start + k) % size] - mean) ** 2
        const std = Math.sqrt(sq / n)
        if (f > mean + std * this.sensitivity && f > this.floor[b]) this.pulse[b] = 1
      }
      this.pulse[b] *= decay
    }
    const out = this.out
    out[0] = gated * this.pulse[0]; out[1] = gated * this.pulse[1]; out[2] = gated * this.pulse[2]
    return out
  }
}

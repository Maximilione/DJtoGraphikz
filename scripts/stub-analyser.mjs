// AnalyserNode in node, for the suites that need the analysis to hear real samples:
// Blackman window, FFT, smoothing, -90..-10 dB bytes as the Web Audio spec prescribes.
// Plus the synthetic mix they feed it (seeded: a regression guard, not a dice roll).

const tables = {}
/** Windowed FFT in place, any power of two */
export function fft(re, im) {
  const N = re.length
  const { win, cos, sin } = tables[N] ??= {
    win: Float64Array.from({ length: N }, (_, i) => 0.42 - 0.5 * Math.cos(2 * Math.PI * i / N) + 0.08 * Math.cos(4 * Math.PI * i / N)),
    cos: Float64Array.from({ length: N / 2 }, (_, i) => Math.cos(2 * Math.PI * i / N)),
    sin: Float64Array.from({ length: N / 2 }, (_, i) => -Math.sin(2 * Math.PI * i / N)),
  }
  for (let i = 0; i < N; i++) re[i] *= win[i]
  for (let i = 1, j = 0; i < N; i++) {
    let b = N >> 1
    for (; j & b; b >>= 1) j ^= b
    j ^= b
    if (i < j) { const t = re[i]; re[i] = re[j]; re[j] = t }
  }
  for (let len = 2; len <= N; len <<= 1) for (let i = 0, step = N / len; i < N; i += len) for (let k = 0; k < len / 2; k++) {
    const p = i + k, q = p + len / 2, c = cos[k * step], s = sin[k * step]
    const tr = re[q] * c - im[q] * s, ti = re[q] * s + im[q] * c
    re[q] = re[p] - tr; im[q] = im[p] - ti; re[p] += tr; im[p] += ti
  }
}

/** An AudioContext class whose analysers read `pcm` up to `st.pos`, times `st.gain` */
export function audioContextOn(pcm, sampleRate, st) {
  const node = () => ({ connect() {}, disconnect() {}, gain: {} })
  const at = i => (i >= 0 ? pcm[i] : 0) * st.gain
  return class {
    state = 'running'
    sampleRate = sampleRate
    resume() { return Promise.resolve() }
    close() { this.state = 'closed'; return Promise.resolve() }
    createGain() { return node() }
    createMediaStreamSource() { return node() }
    createAnalyser() {
      return {
        ...node(), fftSize: 2048, smoothingTimeConstant: 0.8,
        get frequencyBinCount() { return this.fftSize / 2 },
        getFloatTimeDomainData(b) { for (let i = 0; i < b.length; i++) b[i] = at(st.pos - b.length + i) },
        getByteTimeDomainData() {},
        getByteFrequencyData(b) {
          const N = this.fftSize, k = this.smoothingTimeConstant
          const re = Float64Array.from({ length: N }, (_, i) => at(st.pos - N + i)), im = new Float64Array(N)
          fft(re, im)
          this.mag ??= new Float64Array(N / 2)
          for (let i = 0; i < N / 2; i++) {
            this.mag[i] = k * this.mag[i] + (1 - k) * Math.hypot(re[i], im[i]) / N
            b[i] = Math.max(0, Math.min(255, Math.floor(255 * (20 * Math.log10(this.mag[i] || 1e-12) + 90) / 80)))
          }
        },
      }
    }
  }
}

/** Pink-ish noise (Paul Kellet's economy filter) */
export function noise(n, seed = 7) {
  let b0 = 0, b1 = 0, b2 = 0
  return Float64Array.from({ length: n }, () => {
    seed = (seed + 0x6D2B79F5) | 0
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed)
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t
    const w = ((t ^ t >>> 14) >>> 0) / 2147483648 - 1
    b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913
    return b0 + b1 + b2 + w * 0.1848
  })
}

/** Scaled to an RMS in dBFS */
export function setLevel(x, dbfs) {
  let sq = 0
  for (const v of x) sq += v * v
  const k = 10 ** (dbfs / 20) / Math.sqrt(sq / x.length)
  return x.map(v => v * k)
}

/** Four on the floor over a held 55 Hz saw and a bed of noise */
export function track(sr, seconds, bpm, { kick = 0.8, bass = 0.25 } = {}) {
  const x = noise(sr * seconds, 1), period = 60 / bpm
  for (let i = 0; i < x.length; i++) {
    const t = i / sr, s = t % period
    x[i] = x[i] * 0.05 + kick * Math.exp(-s / 0.12) * Math.sin(2 * Math.PI * (50 * s + 5 * (1 - Math.exp(-30 * s))))
    for (let h = 1; h <= 20; h++) x[i] += bass / h * Math.sin(2 * Math.PI * 55 * h * t)
  }
  return x
}

/** 24 dB/oct Butterworth: the mixer's filter knob */
export function lowpass(x, sr, hz) {
  for (const q of [0.5412, 1.3066]) {
    const w = 2 * Math.PI * hz / sr, al = Math.sin(w) / (2 * q), c = Math.cos(w), a0 = 1 + al
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0
    x = x.map(v => {
      const y = ((1 - c) / 2 * (v + 2 * x1 + x2) + 2 * c * y1 - (1 - al) * y2) / a0
      x2 = x1; x1 = v; y2 = y1; y1 = y
      return y
    })
  }
  return x
}

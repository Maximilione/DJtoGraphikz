import { nextTask } from './components/PresetPanel/sequences'

/**
 * The demo track: 48 seconds of techno computed sample by sample, so whoever
 * opens the app with no mixer and no music sees the Auto VJ follow a groove, a
 * break, a build and a drop. No audio file ships with the app. Pure, no Web
 * Audio: scripts/check-demotrack.mjs plays it to the real phase detector.
 */
export const DEMO_NAME = 'Brano dimostrativo.wav'
export const DEMO_BPM = 150
/** In bars. The Auto VJ calls a break after 3.2 s and takes a drop 4 s later: break + build stay over 8.5 s */
export const DEMO_BARS = { groove: 8, break: 3, build: 3, peak: 16, fade: 2 }

const BEAT = 60 / DEMO_BPM
const BAR = 4 * BEAT
const AT_BREAK = DEMO_BARS.groove * BAR
const AT_BUILD = AT_BREAK + DEMO_BARS.break * BAR
const AT_DROP = AT_BUILD + DEMO_BARS.build * BAR
/** Seconds from the start: where each part begins, and the length */
export const DEMO_CUES = { break: AT_BREAK, build: AT_BUILD, drop: AT_DROP, end: AT_DROP + DEMO_BARS.peak * BAR }

const PEAK = 10 ** (-3 / 20)
const TAU = 2 * Math.PI
const CHORD = [220, 261.63, 329.63, 440]              // A minor
const RIFF = [440, 0, 523.25, 440, 0, 659.25, 0, 587.33]   // one note per sixteenth, 0 = rest

/** `n` samples in pieces of a few ms: the window keeps painting and analysing in between */
async function inPieces(n: number, fn: (from: number, to: number) => void): Promise<void> {
  for (let i = 0, t0 = performance.now(); i < n; i += 1024) {
    fn(i, Math.min(n, i + 1024))
    if (performance.now() - t0 > 4) { await nextTask(); t0 = performance.now() }
  }
}

export async function renderDemo(sampleRate: number): Promise<Float32Array> {
  const n = Math.round(DEMO_CUES.end * sampleRate)
  const out = new Float32Array(n)
  let seed = 0x2f6e2b1, low = 0, last = 0, top = 0
  await inPieces(n, (from, to) => {
    for (let i = from; i < to; i++) {
      const t = i / sampleRate
      const groove = t < AT_BREAK, peak = t >= AT_DROP
      const beat = t % BEAT, six = t % (BEAT / 4), step = Math.floor(t / (BEAT / 4))
      // xorshift: the same noise every time
      seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5
      const noise = seed / 0x80000000
      const hiss = noise - last   // high-passed: hats and claps stay out of the kick's band
      last = noise
      let v = 0
      if (groove || peak) {
        const kick = Math.sin(TAU * (50 * beat + 170 / 30 * (1 - Math.exp(-30 * beat)))) * Math.exp(-9 * beat)
        v += 0.9 * Math.tanh(3 * kick)
        const off = beat - BEAT / 2
        if (off > 0) v += (peak ? 0.3 : 0.2) * (Math.sin(TAU * 55 * t) + 0.5 * Math.sin(TAU * 110 * t)) * Math.min(1, off * 200) * Math.exp(-14 * off)
        if (off > 0) v += (peak ? 0.2 : 0.09) * hiss * Math.exp(-35 * off)
        v += (peak ? 0.08 : 0.03) * hiss * Math.exp(-70 * six)
        if (Math.floor(t / BEAT) % 2) v += (peak ? 0.2 : 0.12) * hiss * Math.exp(-20 * beat)
        const note = peak ? RIFF[step % RIFF.length] : 0
        if (note) v += 0.3 * (Math.sin(TAU * note * t) + 0.5 * Math.sin(TAU * 2 * note * t) + 0.3 * Math.sin(TAU * 3 * note * t)) * Math.min(1, six * 400) * Math.exp(-16 * six)
      } else {
        // one long chord, then the noise that climbs over it
        const swell = Math.min(1, (t - AT_BREAK) / BAR)
        const climb = Math.max(0, (t - AT_BUILD) / (AT_DROP - AT_BUILD))
        for (const f of CHORD) v += (0.05 + 0.06 * climb) * swell * (Math.sin(TAU * f * t) + 0.4 * Math.sin(TAU * 2.003 * f * t))
        low += (hiss - low) * (0.05 + 0.9 * climb)
        v += 0.5 * climb * low
        // claps closing in: every beat, then every half, then every quarter
        const every = climb < 1 / 3 ? BEAT : climb < 2 / 3 ? BEAT / 2 : BEAT / 4
        if (climb > 0) v += 0.2 * hiss * Math.exp(-25 * (t % every))
      }
      v *= Math.min(1, (DEMO_CUES.end - t) / (DEMO_BARS.fade * BAR))
      out[i] = v
      top = Math.max(top, Math.abs(v))
    }
  })
  await inPieces(n, (from, to) => { for (let i = from; i < to; i++) out[i] *= PEAK / top })
  return out
}

/** Mono 16-bit PCM */
export async function toWav(pcm: Float32Array, sampleRate: number): Promise<Uint8Array<ArrayBuffer>> {
  const bytes = new Uint8Array(44 + pcm.length * 2), h = new DataView(bytes.buffer)
  const tag = (at: number, s: string) => { for (let i = 0; i < 4; i++) bytes[at + i] = s.charCodeAt(i) }
  tag(0, 'RIFF'); h.setUint32(4, 36 + pcm.length * 2, true); tag(8, 'WAVE')
  tag(12, 'fmt '); h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, 1, true)
  h.setUint32(24, sampleRate, true); h.setUint32(28, sampleRate * 2, true); h.setUint16(32, 2, true); h.setUint16(34, 16, true)
  tag(36, 'data'); h.setUint32(40, pcm.length * 2, true)
  await inPieces(pcm.length, (from, to) => { for (let i = from; i < to; i++) h.setInt16(44 + i * 2, Math.round(pcm[i] * 32767), true) })
  return bytes
}

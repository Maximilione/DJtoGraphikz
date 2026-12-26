/**
 * Deck B as a playlist of video clips (Q4) — the pure part.
 *
 * Which clip plays, when it changes and how fast it runs are decided here
 * with no DOM and no three.js, so `scripts/check-videodeck.mjs` can assert on
 * them. The Engine owns the <video> (or, for HAP clips, the compressed
 * texture — see hap.ts/hapContainer.ts) and the blit into the deck B target;
 * the output window runs the same Engine in remote mode off the same state
 * snapshot, so there is only ever one deck-video pipeline, never two.
 *
 * Honest limit: Chromium decodes H.264 mp4, webm (VP8/VP9/AV1) and mov only
 * when it carries H.264 — not ProRes, which has no GPU-friendly path in a
 * browser at all. HAP (every variant: Hap1, Hap5, HapY, HapA, HapM, Hap7,
 * HapH) bypasses <video> entirely: Engine decodes the compressed blocks itself
 * and uploads them straight to the GPU, zero CPU decode. Hap7/HapH need the
 * GPU's BPTC extension; without it the clip gets a clear error instead of a
 * black frame. Anything else needs a conversion upstream (ffmpeg -c:v libx264,
 * or re-export as HAP).
 *
 * Which path a .mov file takes is NOT decided by its extension — acceptsVideo
 * below only gates the file picker. Engine sniffs the actual fourcc off the
 * first bytes of the chosen file (see hapContainer.ts's probeHapTrack) before
 * ever touching a <video> element.
 */

export interface VideoClip {
  path: string
  name: string
  /** BPM the clip was cut at: playbackRate = live BPM / this. */
  bpm: number
  /** Image sequence instead of a file: ordered frame paths (`path` is then the folder). */
  frames?: string[]
  /** Frames per second of the sequence (default 30); with `bpm` it sets the loop length. */
  fps?: number
}

export interface VideoDeck {
  /** false = deck B is the GLSL effect, as before */
  enabled: boolean
  clips: VideoClip[]
  /** change clip every N bars (barPhase wraps 1 → 0) */
  barsPerClip: number
  /** index into clips */
  clip: number
  /** beatClock when the current clip started — the output seeks from this */
  clipStartBeat: number
  /** bars elapsed on the current clip (control window only; harmless in the snapshot) */
  bars: number
}

export const VIDEO_DECK_DEFAULT: VideoDeck = { enabled: false, clips: [], barsPerClip: 4, clip: 0, clipStartBeat: 0, bars: 0 }
export const BARS_PER_CLIP_CHOICES = [1, 2, 4, 8, 16]

/** File-picker filter only, by extension — .mov covers both plain H.264 and HAP; see the header for which path a file actually takes. */
export function acceptsVideo(name: string): boolean {
  return /\.(mp4|m4v|webm|mov)$/i.test(name)
}

/** Chromium throws outside 0.0625..16; a silent clip at 128 over a 64 BPM edit is 2x. */
export function playbackRate(bpm: number, nativeBpm: number): number {
  const r = (bpm || 128) / (nativeBpm || 128)
  return Math.min(16, Math.max(0.0625, r))
}

/** barPhase is a sawtooth 0..1: a drop of more than half a bar is the wrap. */
export function barWrapped(prevPhase: number, phase: number): boolean {
  return prevPhase - phase > 0.5
}

/**
 * One bar has just closed. Advances to the next clip (wrapping to 0) on the
 * Nth bar, otherwise just counts. Pure: returns the new deck, never mutates.
 */
export function onBar(deck: VideoDeck, beatClock: number): VideoDeck {
  if (!deck.enabled || deck.clips.length === 0) return deck
  const bars = deck.bars + 1
  if (bars < Math.max(1, deck.barsPerClip)) return { ...deck, bars }
  return { ...deck, bars: 0, clip: (deck.clip + 1) % deck.clips.length, clipStartBeat: beatClock }
}

/**
 * Where the clip should be, in media seconds, given the beat grid.
 * elapsedBeats × 60/bpm wall seconds × (bpm/nativeBpm) rate = elapsedBeats × 60/nativeBpm:
 * the live BPM cancels out, so both windows agree even if they read it a frame apart.
 */
export function clipTime(beatClock: number, clipStartBeat: number, nativeBpm: number, duration: number): number {
  if (!(duration > 0)) return 0
  const t = Math.max(0, beatClock - clipStartBeat) * 60 / (nativeBpm || 128)
  return t % duration
}

/** Seconds from `current` to `want` on a looping clip, negative when the clip is ahead (the wrap is not a drift). */
export function loopDrift(current: number, want: number, duration: number): number {
  const d = want - current
  if (!(duration > 0)) return d
  return d > duration / 2 ? d - duration : d < -duration / 2 ? d + duration : d
}

/**
 * One frame of a playing <video>: hold it on `want` by its speed, and seek only
 * when told to or when it is more than a quarter second off. The beat clock does
 * not run at exactly the shown BPM (stepBeatClock pulls it onto the kick), so a
 * rate pinned to the BPM alone piles up drift and ends in a visible jump.
 */
export function followClip(v: { currentTime: number; playbackRate: number; duration: number }, want: number, bpm: number, nativeBpm: number, seek: boolean): void {
  let drift = loopDrift(v.currentTime, want, v.duration)
  if (seek || Math.abs(drift) > 0.25) { v.currentTime = want; drift = 0 }
  // up to 10%: more than the 8% the clock itself can be pulled by
  const rate = playbackRate((bpm || 128) * (1 + Math.max(-0.1, Math.min(0.1, drift * 0.4))), nativeBpm)
  if (Math.abs(v.playbackRate - rate) > 0.01) v.playbackRate = rate
}

/**
 * The frame lists of the image sequences (thousands of paths) travel only when
 * they change. `sent` is what went last: same arrays in the same places means
 * the other side has them, and an empty list says so (a clip never has one).
 */
export function withoutSentFrames(deck: VideoDeck, sent: (string[] | undefined)[] | undefined): VideoDeck {
  if (!sent || sent.length !== deck.clips.length || !deck.clips.every((c, i) => c.frames === sent[i])) return deck
  return { ...deck, clips: deck.clips.map(c => c.frames ? { ...c, frames: [] } : c) }
}

/** The other end of withoutSentFrames: puts back the lists already received. */
export function restoreFrames(deck: VideoDeck, prev: VideoDeck | null | undefined): VideoDeck {
  if (!deck.clips.some(c => c.frames?.length === 0)) return deck
  return { ...deck, clips: deck.clips.map((c, i) => c.frames?.length === 0 ? { ...c, frames: prev?.clips[i]?.frames ?? [] } : c) }
}

/** UV scale around the centre for a w x h clip covering an outW x outH output: proportions kept, the excess cropped. */
export function coverScale(w: number, h: number, outW: number, outH: number): [number, number] {
  const a = (w / h) / (outW / outH)
  if (!(a > 0 && a < Infinity)) return [1, 1]
  return a > 1 ? [1 / a, 1] : [1, a]
}

/** Keep `clip` meaningful after the list changes (removals, clears). */
export function clampClip(deck: VideoDeck): VideoDeck {
  const clip = deck.clips.length === 0 ? 0 : Math.min(deck.clip, deck.clips.length - 1)
  return clip === deck.clip ? deck : { ...deck, clip }
}

import * as THREE from 'three'
import { keepWindow, cacheCap, SEQ_MAX_CACHED } from '../shared/imageSequence'

const CONCURRENT_LOADS = 4
/** A disk unplugged and back: the frames missed meanwhile are asked for again. */
const RETRY_MS = 3000
/** Same count as HapPlayer's. */
const MAX_FRAME_FAILURES = 30

/**
 * Plays a list of image files on a canvas texture. Frames are fetched over
 * djg-media and decoded to ImageBitmap inside a sliding window (see
 * keepWindow/cacheCap) so a 4K sequence never holds more than the RAM budget;
 * a frame that has not arrived yet leaves the previous one on screen.
 * Alpha survives: the canvas is cleared before every draw.
 */
export class SequencePlayer {
  canvas = document.createElement('canvas')
  /** Created with the first frame, so its size is final (WebGL textures are immutable-sized). */
  texture: THREE.CanvasTexture | null = null
  private ctx = this.canvas.getContext('2d')!
  private cache = new Map<number, ImageBitmap>()
  private pending = new Set<number>()
  private keep: number[] = []
  private keepSet = new Set<number>()
  private cap = SEQ_MAX_CACHED
  private want = -1
  private shown = -1
  private dead = false
  private bad = new Map<number, number>()   // unreadable frame → when: skipped, asked again after RETRY_MS
  private failures = 0
  /** Set by the owner: called once per outage, after MAX_FRAME_FAILURES unreadable frames in a row. */
  onError: ((err: unknown) => void) | null = null

  constructor(readonly paths: string[]) {}

  get hasFrame(): boolean { return this.texture !== null }
  get count(): number { return this.paths.length }

  /** Resolves once frame 0 is decoded and the texture exists; rejects if it cannot be read. */
  async ready(): Promise<void> {
    const first = await this.decode(0)
    // disposed while frame 0 was decoding (a quick clip change): building the
    // texture now would leak it and the bitmap, since dispose() already ran
    if (this.dead) { first.close(); return }
    this.cap = cacheCap(first.width, first.height)
    this.canvas.width = first.width
    this.canvas.height = first.height
    this.cache.set(0, first)
    this.texture = new THREE.CanvasTexture(this.canvas)
    this.texture.minFilter = THREE.LinearFilter
    this.texture.magFilter = THREE.LinearFilter
    this.draw(0, first)
  }

  /** Per frame: point the player at frame `idx`. Cheap when nothing changed. */
  show(idx: number) {
    if (this.dead || !this.texture) return
    if (idx !== this.want) {
      this.want = idx
      this.keep = keepWindow(idx, this.paths.length, this.cap)
      this.keepSet = new Set(this.keep)
      for (const [i, bmp] of this.cache) if (!this.keepSet.has(i)) { bmp.close(); this.cache.delete(i) }
      this.pump()
    }
    const bmp = this.cache.get(idx)
    if (bmp && this.shown !== idx) this.draw(idx, bmp)
  }

  /** After a GPU crash the canvas is blank and stays so whatever is drawn on it: go on with a new one. */
  restore() {
    if (!this.texture) return
    const { width, height } = this.canvas
    this.canvas = document.createElement('canvas')
    this.canvas.width = width
    this.canvas.height = height
    this.ctx = this.canvas.getContext('2d')!
    this.texture.image = this.canvas
    this.shown = -1
  }

  /** `i` is newer than the picture on screen and not past the one due, around the loop. */
  private isProgress(i: number): boolean {
    const n = this.paths.length
    const ahead = (i - this.shown + n) % n
    return ahead > 0 && ahead <= (this.want - this.shown + n) % n
  }

  private draw(idx: number, bmp: ImageBitmap) {
    if (!this.texture) return
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height)
    this.ctx.drawImage(bmp, 0, 0, this.canvas.width, this.canvas.height)
    this.texture.needsUpdate = true
    this.shown = idx
  }

  private decode(i: number): Promise<ImageBitmap> {
    return fetch(`djg-media://f/?p=${encodeURIComponent(this.paths[i])}`)
      .then(r => { if (!r.ok) throw new Error(`frame illeggibile: ${this.paths[i]}`); return r.blob() })
      .then(b => createImageBitmap(b))
  }

  /** Start loads for the window, nearest first, a few at a time. */
  private pump() {
    if (this.dead) return   // a frame landing after dispose() restarted the loads, forever
    for (const i of this.keep) {
      if (this.pending.size >= CONCURRENT_LOADS) return
      if (this.cache.has(i) || this.pending.has(i) || performance.now() - (this.bad.get(i) ?? -Infinity) < RETRY_MS) continue
      this.pending.add(i)
      this.decode(i).then(bmp => {
        this.pending.delete(i)
        this.bad.delete(i)
        this.failures = 0
        // decoding slower than the fps: every frame lands late, and dropping
        // them all froze the picture. A late frame still beats the one on screen.
        if (!this.dead && this.isProgress(i)) this.draw(i, bmp)
        if (this.dead || !this.keepSet.has(i)) bmp.close()
        else this.cache.set(i, bmp)
        this.pump()
      }).catch(err => {
        this.pending.delete(i)
        if (this.dead) return
        // a missing frame is skipped; the picture holds on the previous one
        if (++this.failures === 1) console.error('[Sequence]', err)
        this.bad.set(i, performance.now())
        if (this.failures === MAX_FRAME_FAILURES) this.onError?.(err)
        this.pump()
      })
    }
  }

  dispose() {
    this.dead = true
    for (const bmp of this.cache.values()) bmp.close()
    this.cache.clear()
    this.texture?.dispose()
    this.texture = null
  }
}

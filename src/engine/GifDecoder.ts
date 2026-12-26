import { parseGIF, decompressFrame } from 'gifuct-js'
import { yieldNow } from './yieldNow'

export interface GifFrame {
  imageData: ImageData
  delay: number // ms
}

// Memory caps: a 500-frame 800x600 GIF is ~1GB of RGBA, decoded in BOTH windows.
const MAX_DIMENSION = 720 // longest side; overlay texture, VJ res doesn't need more
const MAX_FRAMES = 240
// What the file may DECLARE, before a single pixel is decompressed. The
// compositing canvas is the logical screen at native size and every frame
// patch is width*height*4 bytes: a 98-byte GIF declaring 65535x65535 frames
// asked for 1.25 GB and took the renderer down.
export const GIF_MAX_NATIVE = 4096
const NO_FRAMES = 'GIF senza frame leggibili'

/**
 * The image frames worth decoding (at most MAX_FRAMES), after checking what
 * the headers declare. Throws on a logical screen or a frame descriptor
 * outside 1..GIF_MAX_NATIVE, and on a file with no image at all (a download cut
 * after the header: a 0x0 overlay is a black rectangle on the wall). No DOM, no decompression: checked by check-media.
 */
export function gifFramesToDecode(gif: ReturnType<typeof parseGIF>): any[] {
  const ok = (n: unknown) => typeof n === 'number' && n >= 1 && n <= GIF_MAX_NATIVE
  if (!ok(gif.lsd?.width) || !ok(gif.lsd?.height)) {
    throw new Error(`GIF: schermo logico ${gif.lsd?.width}x${gif.lsd?.height} fuori dai limiti (massimo ${GIF_MAX_NATIVE} per lato)`)
  }
  const images = (gif.frames as any[]).filter(f => f?.image)
  if (!images.length) throw new Error(NO_FRAMES)
  if (images.length > MAX_FRAMES) {
    console.warn(`GifDecoder: frame cap hit — keeping ${MAX_FRAMES} of ${images.length} frames`)
    images.length = MAX_FRAMES
  }
  for (const f of images) {
    const d = f.image.descriptor
    if (!ok(d?.width) || !ok(d?.height)) {
      throw new Error(`GIF: frame ${d?.width}x${d?.height} fuori dai limiti (massimo ${GIF_MAX_NATIVE} per lato)`)
    }
  }
  return images
}

export class GifDecoder {
  frames: GifFrame[] = []
  width = 0
  height = 0

  async decode(dataUrl: string): Promise<void> {
    // Convert data URL to ArrayBuffer
    const base64 = dataUrl.split(',')[1]
    const binary = atob(base64)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)

    const gif = parseGIF(bytes.buffer as ArrayBuffer)
    // decompressFrames() inflated every frame up front, whatever its size and
    // however many: frames are now vetted first and decompressed one at a
    // time inside the loop, so only one patch is alive at once
    const rawFrames = gifFramesToDecode(gif)

    // Native size — compositing must happen here (patch offsets/disposal use it)
    const nativeW = gif.lsd.width
    const nativeH = gif.lsd.height
    const scale = Math.min(1, MAX_DIMENSION / Math.max(nativeW, nativeH))
    this.width = Math.max(1, Math.round(nativeW * scale))
    this.height = Math.max(1, Math.round(nativeH * scale))
    this.frames = []

    // Composite canvas — GIF frames can be partial patches
    const canvas = document.createElement('canvas')
    canvas.width = nativeW
    canvas.height = nativeH
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!

    // Downscale pass: composite at native size, capture at capped size
    let outCtx = ctx
    if (scale < 1) {
      const outCanvas = document.createElement('canvas')
      outCanvas.width = this.width
      outCanvas.height = this.height
      outCtx = outCanvas.getContext('2d', { willReadFrequently: true })!
    }

    // One patch canvas for the whole decode, resized only when the patch size changes
    const patchCanvas = document.createElement('canvas')
    const pctx = patchCanvas.getContext('2d')!
    // A frame's disposalType says what happens AFTER it was shown, within its
    // own rect: 2 clears that rect to background, 3 restores what was there
    // before the frame. Both apply before the NEXT frame is drawn.
    let prevDisposal = 0
    let prevDims: { left: number; top: number; width: number; height: number } | null = null
    let saved: ImageData | null = null

    // The whole decode in one go held the thread, projector included, for up to
    // two seconds: give it back whenever a slice has taken about half a frame
    let sliceStart = performance.now()
    for (const raw of rawFrames) {
      if (performance.now() - sliceStart > 8) { await yieldNow(); sliceStart = performance.now() }
      const frame = decompressFrame(raw, gif.gct, true)
      if (!frame) continue
      if (prevDisposal === 2 && prevDims) ctx.clearRect(prevDims.left, prevDims.top, prevDims.width, prevDims.height)
      else if (prevDisposal === 3 && saved) ctx.putImageData(saved, 0, 0)
      saved = frame.disposalType === 3 ? ctx.getImageData(0, 0, nativeW, nativeH) : null

      // Draw patch onto composite: putImageData overwrites the whole patch rect
      // (transparent texels included), drawImage then composites it with alpha
      if (patchCanvas.width !== frame.dims.width || patchCanvas.height !== frame.dims.height) {
        patchCanvas.width = frame.dims.width
        patchCanvas.height = frame.dims.height
      }
      // gifuct-js builds the patch over a plain ArrayBuffer; the cast only narrows the lib's ArrayBufferLike typing
      pctx.putImageData(new ImageData(frame.patch as Uint8ClampedArray<ArrayBuffer>, frame.dims.width, frame.dims.height), 0, 0)
      ctx.drawImage(patchCanvas, frame.dims.left, frame.dims.top)

      // Capture full composited frame (downscaled when over the dimension cap).
      // getImageData already hands back a fresh buffer — no second copy.
      if (scale < 1) {
        outCtx.clearRect(0, 0, this.width, this.height)
        outCtx.drawImage(canvas, 0, 0, this.width, this.height)
      }
      this.frames.push({
        imageData: outCtx.getImageData(0, 0, this.width, this.height),
        delay: frame.delay > 10 ? frame.delay : 100,   // up to 10 ms counts as undeclared, as in every browser
      })
      prevDisposal = frame.disposalType
      prevDims = frame.dims
    }
    patchCanvas.width = patchCanvas.height = 0
    if (!this.frames.length) throw new Error(NO_FRAMES)

    const estBytes = this.frames.length * this.width * this.height * 4
    if (estBytes > 100 * 1024 * 1024) {
      console.warn(
        `GifDecoder: decoded GIF uses ~${Math.round(estBytes / (1024 * 1024))}MB ` +
          `(${this.frames.length} frames @ ${this.width}x${this.height}) even after caps`
      )
    }
  }
}

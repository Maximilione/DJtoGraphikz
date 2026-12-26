/**
 * HAP frame decoder — the pure part (no I/O, no mp4box, no network, no GPU).
 *
 * HAP (github.com/Vidvox/hap) stores GPU block-compressed textures — already
 * in the shape the GPU wants — inside a QuickTime .mov, with Snappy as an
 * optional second compression pass. This file turns one already-read frame
 * payload (the raw bytes `hapContainer.ts` pulled from disk for one sample)
 * into block buffers ready for `compressedTexImage2D`. Nothing here touches
 * the container: `hapContainer.ts` is the only thing that knows about files,
 * mp4box or fetch.
 *
 * Every HAP video fourcc is decoded:
 * - Hap1 DXT1/BC1, Hap5 DXT5/BC3, HapY scaled YCoCg in DXT5 (the blit shader
 *   turns it back into RGB) — need WEBGL_compressed_texture_s3tc;
 * - HapA alpha only (BC4) and HapM (YCoCg DXT5 + BC4 alpha, two images in one
 *   frame) — the BC4 blocks are repacked as the alpha half of DXT5 blocks
 *   (the two block layouts are identical), so they too need only S3TC and
 *   not EXT_texture_compression_rgtc (which three r170 maps wrongly anyway);
 * - Hap7 BC7 and HapH BC6H (unsigned or signed float) — need
 *   EXT_texture_compression_bptc, checked at runtime by the Engine.
 * ProRes is a separate codec entirely and has no GPU-friendly browser path —
 * not handled here at all.
 *
 * Spec values below are taken from documentation/HapVideoDRAFT.md at
 * github.com/Vidvox/hap — not re-derived from any other source.
 */
import { uncompress as snappyUncompress } from 'snappyjs'

/**
 * What the GPU gets: 'alpha' is a BC4 plane repacked as DXT5 (alpha in .a),
 * 'ycocg' is a DXT5 texture whose channels hold scaled CoCg/Y, not RGB.
 */
export type HapFormat = 'dxt1' | 'dxt5' | 'ycocg' | 'alpha' | 'bc7' | 'bc6u' | 'bc6s'

/** One decoded frame. `alpha` (HapM only) is the BC4 alpha plane, repacked as DXT5. */
export interface HapFrame { format: HapFormat; data: Uint8Array; alpha?: Uint8Array }

export const HAP_FOURCCS = ['Hap1', 'Hap5', 'HapY', 'HapA', 'HapM', 'Hap7', 'HapH'] as const
export type HapFourcc = typeof HAP_FOURCCS[number]

// Section "type" byte (byte 3 of the section header): high nibble = second-
// stage compressor, low nibble = texture format; 0x0D = multiple images.
const COMP_NONE = 0xa, COMP_SNAPPY = 0xb, COMP_COMPLEX = 0xc
type Tex = 'dxt1' | 'dxt5' | 'ycocg' | 'rgtc1' | 'bc7' | 'bc6u' | 'bc6s'
const TEX_FORMAT: Record<number, Tex> = { 0xb: 'dxt1', 0xe: 'dxt5', 0xf: 'ycocg', 0x1: 'rgtc1', 0xc: 'bc7', 0x2: 'bc6u', 0x3: 'bc6s' }
/** Texture formats each fourcc may carry (HapH: unsigned or signed BC6H; HapM: both its images). */
const FOURCC_TEX: Record<HapFourcc, Tex[]> = {
  Hap1: ['dxt1'], Hap5: ['dxt5'], HapY: ['ycocg'], HapA: ['rgtc1'], HapM: ['ycocg', 'rgtc1'], Hap7: ['bc7'], HapH: ['bc6u', 'bc6s'],
}
const TYPE_MULTIPLE_IMAGES = 0x0d
const TYPE_DECODE_INSTRUCTIONS_CONTAINER = 0x01
const SUBTYPE_COMPRESSOR_TABLE = 0x02
const SUBTYPE_CHUNK_SIZE_TABLE = 0x03
const SUBTYPE_CHUNK_OFFSET_TABLE = 0x04
const COMPRESSOR_NONE = 0x0a
const COMPRESSOR_SNAPPY = 0x0b

/**
 * Longest side a clip may declare. The container gives 16 bits each way:
 * 65535x65535 DXT5 is a 4 GB allocation per frame, asked for by a 40-byte
 * header. 16384 is the largest texture any GPU this runs on will take.
 */
export const HAP_MAX_DIMENSION = 16384
/** Largest area: 8K (8192x8192) is 64 MiB of DXT5 per frame, HapM twice that; per side alone allowed 16K² = 256 MiB. */
export const HAP_MAX_PIXELS = 8192 * 8192

function hex(n: number): string { return n.toString(16).padStart(2, '0') }

/** A frame WxH compresses into ceil(W/4)*ceil(H/4) blocks, 8 (DXT1, BC4) or 16 (everything else) byte each. */
export function dxtBufferSize(format: HapFormat | Tex, width: number, height: number): number {
  const blocks = Math.ceil(width / 4) * Math.ceil(height / 4)
  return blocks * (format === 'dxt1' || format === 'rgtc1' ? 8 : 16)
}

/**
 * BC4 block = DXT5's alpha block, byte for byte (two 8-bit endpoints + 16
 * 3-bit indices, same interpolation rules): each one becomes a DXT5 block
 * with an opaque white colour half. One copy per frame, no decoding.
 */
export function bc4ToDxt5(bc4: Uint8Array): Uint8Array {
  const n = bc4.length >> 3
  // 32-bit words: a subarray per block was 130k objects per Full HD frame, 12 ms
  // on the render thread. An uncompressed section starts anywhere in the file: align it.
  const src = bc4.byteOffset % 4 ? bc4.slice() : bc4
  const s = new Uint32Array(src.buffer, src.byteOffset, n * 2)
  const out = new Uint32Array(n * 4)
  for (let i = 0; i < n; i++) {
    out[i * 4] = s[i * 2]
    out[i * 4 + 1] = s[i * 2 + 1]
    out[i * 4 + 2] = 0xffffffff   // color0 = color1 = white, indices 0
  }
  return new Uint8Array(out.buffer)
}

function uncompressSnappy(data: Uint8Array, maxLength: number): Uint8Array {
  return snappyUncompress(data, maxLength)
}

interface Section { type: number; payload: Uint8Array; end: number }

/**
 * One section header: short (4 byte: 24-bit LE size + type) or long (8 byte:
 * three zero bytes + type + 32-bit LE size) — a section uses the long form
 * exactly when the short form's 24-bit size field would be zero.
 */
function readSection(buf: Uint8Array, offset: number): Section {
  if (offset + 4 > buf.length) throw new Error('HAP: sezione header troncato')
  const b0 = buf[offset], b1 = buf[offset + 1], b2 = buf[offset + 2], b3 = buf[offset + 3]
  const size24 = b0 | (b1 << 8) | (b2 << 16)
  if (size24 === 0) {
    if (offset + 8 > buf.length) throw new Error('HAP: sezione header lungo troncato')
    const type = b3
    // >>> 0: `|` yields a signed 32-bit, and a size with the top bit set came
    // out negative — 0xFFFFFFF8 was -8, the section "ended" where it began
    // and the sub-section loop below never advanced (the tab hung for good)
    const size = (buf[offset + 4] | (buf[offset + 5] << 8) | (buf[offset + 6] << 16) | (buf[offset + 7] << 24)) >>> 0
    const start = offset + 8
    if (start + size > buf.length || start + size <= offset) throw new Error('HAP: sezione (header lungo) oltre la fine del buffer')
    return { type, payload: buf.subarray(start, start + size), end: start + size }
  }
  const type = b3
  const start = offset + 4
  if (start + size24 > buf.length) throw new Error('HAP: sezione oltre la fine del buffer')
  return { type, payload: buf.subarray(start, start + size24), end: start + size24 }
}

function readUint32ArrayLE(buf: Uint8Array): number[] {
  if (buf.length % 4 !== 0) throw new Error('HAP: tabella con dimensione non multipla di 4 byte')
  const out = new Array(buf.length / 4)
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  for (let i = 0; i < out.length; i++) out[i] = view.getUint32(i * 4, true)
  return out
}

/**
 * Decode Instructions (multi-chunk) payload: a Decode Instructions Container
 * (section type 0x01) with a Compressor Table + Size Table (+ optional Offset
 * Table) as sub-sections, followed by the chunks themselves back to back in
 * the Size Table's (compressed) sizes.
 */
function decodeInstructions(outerPayload: Uint8Array, expectedSize: number): Uint8Array {
  const container = readSection(outerPayload, 0)
  if (container.type !== TYPE_DECODE_INSTRUCTIONS_CONTAINER) {
    throw new Error(`HAP: Decode Instructions container atteso (0x01), trovato 0x${hex(container.type)}`)
  }
  let compressorTable: Uint8Array | null = null
  let sizeTable: number[] | null = null
  let offsetTable: number[] | null = null
  let off = 0
  while (off < container.payload.length) {
    const sub = readSection(container.payload, off)
    if (sub.type === SUBTYPE_COMPRESSOR_TABLE) compressorTable = sub.payload
    else if (sub.type === SUBTYPE_CHUNK_SIZE_TABLE) sizeTable = readUint32ArrayLE(sub.payload)
    else if (sub.type === SUBTYPE_CHUNK_OFFSET_TABLE) offsetTable = readUint32ArrayLE(sub.payload)
    off = sub.end
  }
  if (!compressorTable || !sizeTable) throw new Error('HAP: Decode Instructions incompleto (manca compressor table o size table)')
  const n = compressorTable.length
  if (sizeTable.length !== n) throw new Error('HAP: Decode Instructions, compressor table e size table di lunghezza diversa')
  if (offsetTable && offsetTable.length !== n) throw new Error('HAP: Decode Instructions, offset table di lunghezza diversa dalle altre')

  const out = new Uint8Array(expectedSize)
  let chunkCursor = container.end
  let writeCursor = 0
  for (let i = 0; i < n; i++) {
    const compSize = sizeTable[i]
    if (chunkCursor + compSize > outerPayload.length) throw new Error(`HAP: chunk ${i} oltre la fine del payload`)
    const chunkBytes = outerPayload.subarray(chunkCursor, chunkCursor + compSize)
    chunkCursor += compSize
    const compressor = compressorTable[i]
    let decoded: Uint8Array
    if (compressor === COMPRESSOR_NONE) decoded = chunkBytes
    else if (compressor === COMPRESSOR_SNAPPY) decoded = uncompressSnappy(chunkBytes, expectedSize)
    else throw new Error(`HAP: byte compressore sconosciuto 0x${hex(compressor)} nel chunk ${i}`)
    const dest = offsetTable ? offsetTable[i] : writeCursor
    if (dest + decoded.length > out.length) throw new Error(`HAP: chunk ${i} scrive oltre il buffer DXT atteso`)
    // stops at the first overlap: thousands of chunks on the same spot froze the window before the final check
    if (writeCursor + decoded.length > expectedSize) throw new Error(`HAP: Decode Instructions oltre i ${expectedSize} byte attesi, chunk ${i}`)
    out.set(decoded, dest)
    writeCursor += decoded.length
  }
  // chunks partition the frame: fewer bytes would leave zeroed (black) blocks
  if (writeCursor !== expectedSize) throw new Error(`HAP: Decode Instructions copre ${writeCursor} byte, attesi ${expectedSize}`)
  return out
}

/** One texture section (any compressor, any texture format) → its raw block buffer, size-checked. */
function decodeTexture(sec: Section, width: number, height: number): { tex: Tex; data: Uint8Array } {
  const comp = sec.type >> 4
  const tex = TEX_FORMAT[sec.type & 0xf]
  if (!tex || comp < COMP_NONE || comp > COMP_COMPLEX) throw new Error(`HAP: section type byte 0x${hex(sec.type)} sconosciuto o frame corrotto`)
  const expectedSize = dxtBufferSize(tex, width, height)
  const data = comp === COMP_NONE ? sec.payload
    : comp === COMP_SNAPPY ? uncompressSnappy(sec.payload, expectedSize)
    : decodeInstructions(sec.payload, expectedSize)
  if (data.length !== expectedSize) {
    throw new Error(`HAP: buffer decodificato di ${data.length} byte, attesi ${expectedSize} per ${width}x${height} ${tex}`)
  }
  return { tex, data }
}

/**
 * Decodes one HAP frame (the bytes of a single sample) into GPU-ready block
 * buffers. `fourcc` comes from the container (see hapContainer.ts); the
 * frame's own type bytes must agree with it. width/height size the output.
 */
export function decodeHapFrame(frame: Uint8Array, fourcc: HapFourcc, width: number, height: number): HapFrame {
  if (!(width >= 1 && width <= HAP_MAX_DIMENSION && height >= 1 && height <= HAP_MAX_DIMENSION)) {
    throw new Error(`HAP: dimensioni ${width}x${height} fuori dai limiti (massimo ${HAP_MAX_DIMENSION} per lato)`)
  }
  if (width * height > HAP_MAX_PIXELS) throw new Error(`HAP: ${width}x${height} oltre il limite di 8192x8192 pixel`)
  const top = readSection(frame, 0)
  const mismatch = (type: number) => new Error(`HAP: il type byte 0x${hex(type)} non combacia col fourcc dichiarato (${fourcc})`)

  if (fourcc === 'HapM') {
    if (top.type !== TYPE_MULTIPLE_IMAGES) throw mismatch(top.type)
    let color: Uint8Array | undefined, alpha: Uint8Array | undefined
    for (let off = 0; off < top.payload.length;) {
      const sec = readSection(top.payload, off)
      const img = decodeTexture(sec, width, height)
      if (img.tex === 'ycocg' && !color) color = img.data
      else if (img.tex === 'rgtc1' && !alpha) alpha = img.data
      else throw mismatch(sec.type)
      off = sec.end
    }
    if (!color || !alpha) throw new Error('HAP: frame HapM senza immagine colore (YCoCg) o senza alpha (BC4)')
    return { format: 'ycocg', data: color, alpha: bc4ToDxt5(alpha) }
  }

  if (top.type === TYPE_MULTIPLE_IMAGES) throw mismatch(top.type)
  const { tex, data } = decodeTexture(top, width, height)
  if (!FOURCC_TEX[fourcc]?.includes(tex)) throw mismatch(top.type)
  return tex === 'rgtc1' ? { format: 'alpha', data: bc4ToDxt5(data) } : { format: tex, data }
}

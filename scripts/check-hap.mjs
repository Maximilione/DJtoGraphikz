#!/usr/bin/env node
/**
 * HAP frame decoder (src/engine/hap.ts): does every variant actually decode,
 * or does a HAP clip just turn into a silently black/corrupt texture?
 *
 * 1. Offline, always: valid HAP section buffers built BY HAND per the spec
 *    (Vidvox/hap documentation/HapVideoDRAFT.md) for Hap1, Hap5, HapY, HapA,
 *    HapM, Hap7, HapH — raw, Snappy, Decode Instructions, multi-image (HapM),
 *    long headers — asserting the exact block buffers, formats and errors.
 * 2. If ffmpeg is installed (its hap DEcoder: Homebrew's build has no hap
 *    encoder): the same frames wrapped in a real .mov, read back through
 *    hapContainer.ts's probe AND decoded by ffmpeg — an independent decoder
 *    must see the colour our fixtures claim (ffmpeg decodes Hap1/5/Y/A/M; it
 *    has no Hap7/HapH).
 * 3. If Google Chrome is installed (headless, no window, not the app): one
 *    decoded frame per variant uploaded with compressedTexImage2D and drawn
 *    through the shipped shaders/hapblit.frag, pixels read back — solid red
 *    must come out red. Skipped per variant when the GPU lacks the extension.
 *    DJG_HAP_NO_GPU=1 skips this step.
 *
 *   node scripts/check-hap.mjs      # exit 0 = all green
 */
import { build } from 'esbuild'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import * as SnappyJS from 'snappyjs'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))

async function load(file) {
  const out = await build({
    entryPoints: [join(REPO, 'src/engine', file)],
    bundle: true, format: 'esm', write: false, platform: 'node',
  })
  return import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))
}

const { decodeHapFrame, dxtBufferSize, bc4ToDxt5 } = await load('hap.ts')
const { probeHapTrack } = await load('hapContainer.ts')

let checks = 0
const check = async (name, fn) => { await fn(); checks++; console.log('  ok', name) }
const cat = (...parts) => Uint8Array.from(parts.flatMap(p => [...p]))
const tile = (block, n) => cat(...Array(n).fill(block))

// ---- fixtures: one solid block per texture format ----
// DXT1 red: color0 = 0xF800 (RGB565 red), color1 = 0, all indices 0 (= color0).
const DXT1_RED = Uint8Array.from([0x00, 0xf8, 0x00, 0x00, 0, 0, 0, 0])
// DXT5 opaque red: alpha block (a0 = a1 = 255, indices 0) + the DXT1 colour block.
const DXT5_RED = cat([0xff, 0xff, 0, 0, 0, 0, 0, 0], DXT1_RED)
// Scaled YCoCg in DXT5, solid red (scale 1): Co -> R5, Cg -> G6, scale -> B5, Y -> alpha.
// R = Y + Co - Cg, G = Y + Cg, B = Y - Co - Cg with Y = 0.25, Co = 0.5, Cg = -0.25.
const YC = { r5: 31, g6: 16, b5: 0, a8: 64 }
const YCOCG_RED = cat([YC.a8, YC.a8, 0, 0, 0, 0, 0, 0], (() => { const c = (YC.r5 << 11) | (YC.g6 << 5) | YC.b5; return [c & 255, c >> 8, 0, 0, 0, 0, 0, 0] })())
/** What hapblit.frag computes for YCOCG_RED, from the spec formula, on the GPU's own 5/6-bit expansion. */
const ycocgExpected = (() => {
  const ex = (v, bits) => ((v << (8 - bits)) | (v >> (2 * bits - 8))) / 255
  const scale = ex(YC.b5, 5) * (255 / 8) + 1
  const co = (ex(YC.r5, 5) - 0.50196078431373) / scale, cg = (ex(YC.g6, 6) - 0.50196078431373) / scale, y = YC.a8 / 255
  return [y + co - cg, y + cg, y - co - cg].map(v => Math.round(Math.min(1, Math.max(0, v)) * 255))
})()
// BC4: r0 = r1 = 200, all indices 0.
const BC4_200 = Uint8Array.from([200, 200, 0, 0, 0, 0, 0, 0])

/** 128-bit block, fields written LSB first (the BC6H/BC7 bit order). */
function bits128(fields) {
  const out = new Uint8Array(16)
  let pos = 0
  for (const [value, n] of fields) {
    for (let i = 0; i < n; i++, pos++) if ((value >> i) & 1) out[pos >> 3] |= 1 << (pos & 7)
  }
  assert.ok(pos <= 128)
  return out
}
// BC7 mode 6 (bit 6 set), endpoints R=127 G=0 B=0 A=127 (7 bit) with p-bits 1 -> RGBA8 (255,1,1,255); indices 0.
const BC7_RED = bits128([[1 << 6, 7], [127, 7], [127, 7], [0, 7], [0, 7], [0, 7], [0, 7], [127, 7], [127, 7], [1, 1], [1, 1]])
// BC6H mode 11 (5 mode bits 00011), 10-bit endpoints, unsigned: 495 unquantizes to half 0x3C00 = 1.0.
// Both endpoints equal, so the w/x field order can't matter; indices 0 = endpoint 0.
const BC6U_RED = bits128([[0b00011, 5], [495, 10], [0, 10], [0, 10], [495, 10], [0, 10], [0, 10]])

const BLOCK = { dxt1: DXT1_RED, dxt5: DXT5_RED, ycocg: YCOCG_RED, rgtc1: BC4_200, bc7: BC7_RED, bc6u: BC6U_RED }
const TEX_NIBBLE = { dxt1: 0xb, dxt5: 0xe, ycocg: 0xf, rgtc1: 0x1, bc7: 0xc, bc6u: 0x2, bc6s: 0x3 }

/** Section header: short (24-bit LE size + type) or, with `long`, the 8-byte form (zero size + type + 32-bit LE size). */
function section(type, payload, long = false) {
  const n = payload.length
  const head = long ? [0, 0, 0, type, n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255] : [n & 255, (n >> 8) & 255, (n >> 16) & 255, type]
  assert.ok(long || (n > 0 && n < 0x1000000))
  return cat(head, payload)
}
const le32s = values => { const b = new Uint8Array(values.length * 4); const v = new DataView(b.buffer); values.forEach((x, i) => v.setUint32(i * 4, x, true)); return b }
/** Decode Instructions payload: chunk i is plain when i is even, Snappy when odd. */
function complexPayload(data, chunks) {
  const step = data.length / chunks
  const parts = Array.from({ length: chunks }, (_, i) => data.subarray(i * step, (i + 1) * step))
  const encoded = parts.map((p, i) => (i % 2 ? SnappyJS.compress(p) : p))
  const container = section(0x01, cat(section(0x02, encoded.map((_, i) => (i % 2 ? 0x0b : 0x0a))), section(0x03, le32s(encoded.map(e => e.length)))))
  return cat(container, ...encoded)
}
/** One texture section: compressor 'raw' | 'snappy' | 'complex'. */
function texSection(tex, data, comp, long = false) {
  const hi = { raw: 0xa, snappy: 0xb, complex: 0xc }[comp]
  const payload = comp === 'raw' ? data : comp === 'snappy' ? SnappyJS.compress(data) : complexPayload(data, 2)
  return section((hi << 4) | TEX_NIBBLE[tex], payload, long)
}

// 8x8 frame = 4 blocks per image.
const W = 8, H = 8, NB = 4
const VARIANTS = [
  { fourcc: 'Hap1', tex: 'dxt1', format: 'dxt1' },
  { fourcc: 'Hap5', tex: 'dxt5', format: 'dxt5' },
  { fourcc: 'HapY', tex: 'ycocg', format: 'ycocg' },
  { fourcc: 'HapA', tex: 'rgtc1', format: 'alpha' },
  { fourcc: 'Hap7', tex: 'bc7', format: 'bc7' },
  { fourcc: 'HapH', tex: 'bc6u', format: 'bc6u' },
]
/** One frame per fourcc, as an encoder would write it (HapM: YCoCg + raw BC4 in one multi-image section). */
function frameFor(fourcc, comp = 'snappy') {
  if (fourcc === 'HapM') return section(0x0d, cat(texSection('ycocg', tile(YCOCG_RED, NB), comp), texSection('rgtc1', tile(BC4_200, NB), 'raw')))
  const v = VARIANTS.find(x => x.fourcc === fourcc)
  return texSection(v.tex, tile(BLOCK[v.tex], NB), comp)
}

// ======================================================= 1. offline decode
console.log('[check-hap] decodifica offline')

for (const v of VARIANTS) {
  for (const comp of ['raw', 'snappy', 'complex']) {
    await check(`${v.fourcc} ${comp}: formato ${v.format}, blocchi esatti`, () => {
      const out = decodeHapFrame(frameFor(v.fourcc, comp), v.fourcc, W, H)
      assert.equal(out.format, v.format)
      assert.equal(out.alpha, undefined)
      const want = v.tex === 'rgtc1' ? bc4ToDxt5(tile(BC4_200, NB)) : tile(BLOCK[v.tex], NB)
      assert.deepEqual(Buffer.from(out.data), Buffer.from(want))
      assert.equal(out.data.length, dxtBufferSize(out.format, W, H))
    })
  }
}

await check('HapH accetta anche BC6H signed (0x?3)', () => {
  const out = decodeHapFrame(section(0xa3, tile(BC6U_RED, NB)), 'HapH', W, H)
  assert.equal(out.format, 'bc6s')
})

await check('HapM: due immagini (YCoCg + BC4, header corti e lunghi) -> colore + alpha DXT5', () => {
  for (const comp of ['raw', 'snappy', 'complex']) {
    const out = decodeHapFrame(frameFor('HapM', comp), 'HapM', W, H)
    assert.equal(out.format, 'ycocg')
    assert.deepEqual(Buffer.from(out.data), Buffer.from(tile(YCOCG_RED, NB)))
    assert.deepEqual(Buffer.from(out.alpha), Buffer.from(bc4ToDxt5(tile(BC4_200, NB))))
  }
  // long (8-byte) headers, outer and inner: valid per spec at any size (ffmpeg 7 chokes on the outer one, we don't)
  const long = section(0x0d, cat(texSection('ycocg', tile(YCOCG_RED, NB), 'snappy', true), texSection('rgtc1', tile(BC4_200, NB), 'raw', true)), true)
  assert.deepEqual(decodeHapFrame(long, 'HapM', W, H), decodeHapFrame(frameFor('HapM'), 'HapM', W, H))
  // order inside the multi-image section doesn't matter
  const swapped = section(0x0d, cat(texSection('rgtc1', tile(BC4_200, NB), 'raw'), texSection('ycocg', tile(YCOCG_RED, NB), 'raw')))
  assert.equal(decodeHapFrame(swapped, 'HapM', W, H).alpha.length, NB * 16)
})

await check('HapM senza alpha, o con una sezione estranea, è un errore', () => {
  assert.throws(() => decodeHapFrame(section(0x0d, texSection('ycocg', tile(YCOCG_RED, NB), 'raw')), 'HapM', W, H), /senza/)
  assert.throws(() => decodeHapFrame(section(0x0d, cat(texSection('ycocg', tile(YCOCG_RED, NB), 'raw'), texSection('dxt1', tile(DXT1_RED, NB), 'raw'))), 'HapM', W, H), /non combacia/)
  assert.throws(() => decodeHapFrame(frameFor('HapY'), 'HapM', W, H), /non combacia/)
  assert.throws(() => decodeHapFrame(frameFor('HapM'), 'HapY', W, H), /non combacia/)
})

await check('bc4ToDxt5: blocco BC4 nella metà alpha, colore bianco opaco', () => {
  const out = bc4ToDxt5(cat(BC4_200, [1, 2, 3, 4, 5, 6, 7, 8]))
  assert.equal(out.length, 32)
  assert.deepEqual([...out.subarray(0, 16)], [200, 200, 0, 0, 0, 0, 0, 0, 0xff, 0xff, 0xff, 0xff, 0, 0, 0, 0])
  assert.deepEqual([...out.subarray(16, 24)], [1, 2, 3, 4, 5, 6, 7, 8])
})

await check('type byte di un\'altra variante: errore, non decodifica sbagliata', () => {
  for (const [fourcc, frame] of [['Hap1', frameFor('Hap5')], ['Hap7', frameFor('Hap1')], ['HapA', frameFor('HapY')], ['HapH', frameFor('Hap7')]]) {
    assert.throws(() => decodeHapFrame(frame, fourcc, W, H), /non combacia/, fourcc)
  }
})

await check('type byte sconosciuto / compressore sconosciuto: errore', () => {
  assert.throws(() => decodeHapFrame(section(0x42, tile(DXT1_RED, NB)), 'Hap1', W, H), /sconosciuto/)
  assert.throws(() => decodeHapFrame(section(0xdb, tile(DXT1_RED, NB)), 'Hap1', W, H), /sconosciuto/)
  assert.throws(() => decodeHapFrame(section(0xa4, tile(DXT1_RED, NB)), 'Hap1', W, H), /sconosciuto/)
})

await check('buffer della taglia sbagliata: errore (BC4 8 byte/blocco, BC7 16)', () => {
  assert.throws(() => decodeHapFrame(section(0xa1, tile(BC4_200, NB + 1)), 'HapA', W, H), /attesi 32/)
  assert.throws(() => decodeHapFrame(section(0xac, tile(BC7_RED, NB - 1)), 'Hap7', W, H), /attesi 64/)
})

await check('Decode Instructions che non coprono il frame, frame oltre 8K: errore', () => {
  // half the blocks in the chunks: the rest would stay zeroed (black)
  assert.throws(() => decodeHapFrame(section(0xcb, complexPayload(tile(DXT1_RED, NB / 2), 2)), 'Hap1', W, H), /copre 16 byte, attesi 32/)
  assert.throws(() => decodeHapFrame(section(0xab, new Uint8Array(8)), 'Hap5', 16384, 16384), /8192x8192/)
})

await check('Decode Instructions con chunk sovrapposti: errore al secondo, non dopo averli scritti tutti', () => {
  const n = 100, chunk = SnappyJS.compress(tile(DXT1_RED, NB))
  const container = section(0x01, cat(section(0x02, Array(n).fill(0x0b)), section(0x03, le32s(Array(n).fill(chunk.length))), section(0x04, le32s(Array(n).fill(0)))))
  assert.throws(() => decodeHapFrame(section(0xcb, cat(container, ...Array(n).fill(chunk))), 'Hap1', W, H), /chunk 1$/)
})

await check('dxtBufferSize arrotonda i blocchi per eccesso (10x6, 5x5)', () => {
  assert.equal(dxtBufferSize('dxt1', 10, 6), 3 * 2 * 8)
  assert.equal(dxtBufferSize('rgtc1', 10, 6), 3 * 2 * 8)
  for (const f of ['dxt5', 'ycocg', 'alpha', 'bc7', 'bc6u']) assert.equal(dxtBufferSize(f, 10, 6), 3 * 2 * 16, f)
  assert.equal(dxtBufferSize('dxt1', 5, 5), 2 * 2 * 8)
})

// ======================================================= 2. .mov + ffmpeg
const be32 = n => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]
const be16 = n => [(n >> 8) & 255, n & 255]
const box = (type, ...parts) => { const p = cat(...parts.map(x => (typeof x === 'string' ? Buffer.from(x, 'latin1') : x))); return cat(be32(8 + p.length), Buffer.from(type, 'latin1'), p) }
const full = (type, ...parts) => box(type, [0, 0, 0, 0], ...parts)
const zeros = n => new Array(n).fill(0)
const MATRIX = [...be32(0x10000), ...zeros(12), ...be32(0x10000), ...zeros(12), ...be32(0x40000000)]
/** Minimal QuickTime file, one frame of 1 s, moov after mdat (same shape as check-media.mjs's). */
function mov(fourcc, frame) {
  const ftyp = box('ftyp', 'qt  ', be32(0), 'qt  ')
  const mdat = box('mdat', frame)
  const moov = box('moov',
    full('mvhd', be32(0), be32(0), be32(1000), be32(1000), be32(0x10000), be16(0x100), zeros(10), MATRIX, zeros(24), be32(2)),
    box('trak',
      box('tkhd', [0, 0, 0, 3], be32(0), be32(0), be32(1), be32(0), be32(1000), zeros(8), be16(0), be16(0), be16(0), be16(0), MATRIX, be32(W << 16), be32(H << 16)),   // flags 3: enabled, in movie
      box('mdia',
        full('mdhd', be32(0), be32(0), be32(1000), be32(1000), be16(0x55c4), be16(0)),
        full('hdlr', be32(0), 'vide', zeros(12), 'v\0'),
        box('minf',
          full('vmhd', zeros(8)),
          box('dinf', full('dref', be32(1), box('url ', [0, 0, 0, 1]))),
          box('stbl',
            full('stsd', be32(1), box(fourcc, zeros(6), be16(1), zeros(16), be16(W), be16(H),
              be32(0x480000), be32(0x480000), be32(0), be16(1), zeros(32), be16(24), be16(0xffff))),
            full('stts', be32(1), be32(1), be32(1000)),
            full('stsc', be32(1), be32(1), be32(1), be32(1)),
            full('stsz', be32(0), be32(1), be32(frame.length)),
            full('stco', be32(1), be32(ftyp.length + 8)))))))
  return Buffer.from(cat(ftyp, mdat, moov))
}
function serve(file) {
  globalThis.fetch = async (_url, opt) => {
    const [, a, b] = /bytes=(\d+)-(\d+)/.exec(opt.headers.Range)
    const end = Math.min(Number(b), file.length - 1)
    return new Response(file.subarray(Number(a), end + 1), { status: 206, headers: { 'Content-Range': `bytes ${a}-${end}/${file.length}` } })
  }
}

console.log('[check-hap] clip .mov (probe hapContainer' + (spawnSync('ffmpeg', ['-version']).status === 0 ? ' + decoder hap di ffmpeg)' : ', ffmpeg assente: niente confronto)'))
const scratch = mkdtempSync(join(tmpdir(), 'djg-hap-'))
const hasFfmpeg = spawnSync('ffmpeg', ['-hide_banner', '-h', 'decoder=hap']).stdout?.toString().includes('Vidvox Hap')
// expected RGBA of the 8x8 frame's pixels, as ffmpeg outputs them (HapA: ffmpeg gives the alpha plane as gray/alpha)
const FFMPEG_EXPECT = { Hap1: [255, 0, 0, 255], Hap5: [255, 0, 0, 255], HapY: [...ycocgExpected, 255], HapM: [...ycocgExpected, 200] }
try {
  for (const fourcc of ['Hap1', 'Hap5', 'HapY', 'HapA', 'HapM', 'Hap7', 'HapH']) {
    const file = mov(fourcc, frameFor(fourcc))
    await check(`${fourcc} in .mov: probe + frameAt danno il frame decodificato`, async () => {
      serve(file)
      const track = await probeHapTrack('/x/clip.mov')
      assert.deepEqual([track.fourcc, track.width, track.height], [fourcc, W, H])
      const f = await track.frameAt(0)
      assert.deepEqual(f, decodeHapFrame(frameFor(fourcc), fourcc, W, H))
    })
    if (!hasFfmpeg || fourcc === 'Hap7' || fourcc === 'HapH') continue
    const path = join(scratch, `${fourcc}.mov`)
    writeFileSync(path, file)
    await check(`${fourcc}: ffmpeg decodifica la stessa clip col colore atteso`, () => {
      const r = spawnSync('ffmpeg', ['-v', 'error', '-i', path, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'])
      assert.equal(r.status, 0, r.stderr.toString())
      const px = r.stdout
      assert.equal(px.length, W * H * 4)
      const got = [...px.subarray(0, 4)]
      if (fourcc === 'HapA') assert.ok(got[3] === 200 || got[0] === 200, `HapA ${got}`)   // gray or alpha, by ffmpeg version
      else got.forEach((c, i) => assert.ok(Math.abs(c - FFMPEG_EXPECT[fourcc][i]) <= 4, `${fourcc} ${got} vs ${FFMPEG_EXPECT[fourcc]}`))
      for (let i = 4; i < px.length; i += 4) assert.deepEqual([...px.subarray(i, i + 4)], got, 'tinta unita')
    })
  }
} finally { rmSync(scratch, { recursive: true, force: true }) }

// ======================================================= 3. GPU (headless Chrome)
const CHROME = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(existsSync)
if (process.env.DJG_HAP_NO_GPU || !CHROME) {
  console.log('[check-hap] GPU: saltato (' + (CHROME ? 'DJG_HAP_NO_GPU' : 'Chrome non trovato') + ')')
} else {
  console.log('[check-hap] GPU: Chrome headless, hapblit.frag reale')
  const MODE = { dxt1: 0, dxt5: 0, bc7: 0, bc6u: 0, bc6s: 0, ycocg: 1, alpha: 2 }
  const cases = [...VARIANTS.map(v => v.fourcc), 'HapM'].map(fourcc => {
    const f = decodeHapFrame(frameFor(fourcc), fourcc, W, H)
    return { fourcc, w: W, h: H, format: f.format, mode: f.alpha ? 3 : MODE[f.format], data: [...f.data], alpha: f.alpha ? [...f.alpha] : null }
  })
  // Orientation and crop: top half red, bottom half blue, and green in the texels
  // past the clip's edge (sides that are not multiples of 4 leave some in the last blocks).
  const TWO = { 'Hap1 8x8 a due colori': [8, 8], 'Hap1 1366x766 a due colori': [1366, 766] }
  for (const [name, [w, h]] of Object.entries(TWO)) {
    const bw = Math.ceil(w / 4), bh = Math.ceil(h / 4), data = new Uint8Array(bw * bh * 8)
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
      const idx = [0, 1, 2, 3].map(r => [0, 1, 2, 3].reduce((b, c) => b | ((x * 4 + c >= w || y * 4 + r >= h ? 1 : 0) << (c * 2)), 0))
      data.set([...(y < bh / 2 ? [0x00, 0xf8] : [0x1f, 0x00]), 0xe0, 0x07, ...idx], (y * bw + x) * 8)   // colour 1 = green
    }
    const f = decodeHapFrame(texSection('dxt1', data, 'raw'), 'Hap1', w, h)
    cases.push({ fourcc: name, w, h, format: f.format, mode: 0, data: [...f.data], alpha: null, corners: true })
  }
  const EXPECT = { Hap1: [255, 0, 0, 255], Hap5: [255, 0, 0, 255], HapY: [...ycocgExpected, 255], HapA: [200, 200, 200, 255], HapM: [...ycocgExpected, 200], Hap7: [255, 1, 1, 255], HapH: [255, 0, 0, 255] }
  const RED = [255, 0, 0, 255], BLUE = [0, 0, 255, 255]
  for (const name in TWO) EXPECT[name] = [...RED, ...RED, ...BLUE, ...BLUE]   // corners: top left, top right, bottom left, bottom right
  const frag = '#version 300 es\nprecision highp float;\n#define varying in\n#define texture2D texture\n#define gl_FragColor pc_fragColor\nlayout(location=0) out highp vec4 pc_fragColor;\n' + readFileSync(join(REPO, 'src/engine/shaders/hapblit.frag'), 'utf8')
  const page = `<!doctype html><body><pre id=out>pending</pre><script>
const cases = ${JSON.stringify(cases)}, frag = ${JSON.stringify(frag)}
const out = {}
try {
  const gl = document.createElement('canvas').getContext('webgl2')
  if (!gl) throw new Error('WebGL2 non disponibile in Chrome headless')
  const dbg = gl.getExtension('WEBGL_debug_renderer_info')
  out.renderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
  const s3tc = gl.getExtension('WEBGL_compressed_texture_s3tc'), bptc = gl.getExtension('EXT_texture_compression_bptc')
  const GLF = { dxt1: s3tc && s3tc.COMPRESSED_RGB_S3TC_DXT1_EXT, dxt5: s3tc && s3tc.COMPRESSED_RGBA_S3TC_DXT5_EXT, ycocg: s3tc && s3tc.COMPRESSED_RGBA_S3TC_DXT5_EXT, alpha: s3tc && s3tc.COMPRESSED_RGBA_S3TC_DXT5_EXT,
    bc7: bptc && bptc.COMPRESSED_RGBA_BPTC_UNORM_EXT, bc6u: bptc && bptc.COMPRESSED_RGB_BPTC_UNSIGNED_FLOAT_EXT, bc6s: bptc && bptc.COMPRESSED_RGB_BPTC_SIGNED_FLOAT_EXT }
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s }
  const prog = gl.createProgram()
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, '#version 300 es\\nout vec2 vUv;void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);vUv=p;gl_Position=vec4(p*2.0-1.0,0.0,1.0);}'))
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, frag))
  gl.linkProgram(prog); if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog))
  gl.useProgram(prog)
  const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
  const target = (w, h) => {
    const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0)
    gl.viewport(0, 0, w, h)
  }
  const upload = (unit, fmt, bytes, w, h) => {   // w, h: whole blocks, as the Engine declares them
    const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.compressedTexImage2D(gl.TEXTURE_2D, 0, fmt, w, h, 0, new Uint8Array(bytes))
    return t
  }
  for (const c of cases) {
    const fmt = GLF[c.format]
    if (!fmt) { out[c.fourcc] = 'no-ext'; continue }
    const tw = Math.ceil(c.w / 4) * 4, th = Math.ceil(c.h / 4) * 4
    target(c.w, c.h)
    const t = upload(0, fmt, c.data, tw, th)
    if (c.alpha) upload(1, GLF.alpha, c.alpha, tw, th); else { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, t) }   // as the Engine: tAlpha = the colour texture
    gl.uniform1i(gl.getUniformLocation(prog, 'tDiffuse'), 0); gl.uniform1i(gl.getUniformLocation(prog, 'tAlpha'), 1); gl.uniform1i(gl.getUniformLocation(prog, 'uMode'), c.mode)
    gl.uniform2f(gl.getUniformLocation(prog, 'uCrop'), c.w / tw, c.h / th)
    gl.uniform2f(gl.getUniformLocation(prog, 'uScale'), 1, 1)
    gl.clearColor(0, 0, 1, 1); gl.clear(gl.COLOR_BUFFER_BIT)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    const px = new Uint8Array(4), read = (x, y) => { gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return [...px] }
    const res = c.corners ? [...read(0, c.h - 1), ...read(c.w - 1, c.h - 1), ...read(0, 0), ...read(c.w - 1, 0)] : read(c.w >> 1, c.h >> 1)
    const err = gl.getError(); out[c.fourcc] = err ? 'gl-error-' + err : res
  }
} catch (e) { out.error = String(e) }
document.getElementById('out').textContent = JSON.stringify(out)
</script>`
  const dir = mkdtempSync(join(tmpdir(), 'djg-hap-gpu-'))
  try {
    writeFileSync(join(dir, 'gpu.html'), page)
    // Linux (CI) non ha GPU: SwiftShader esplicito. Senza questi flag Chrome a volte non ripiega da solo
    // sul software e getContext('webgl2') torna null (release v0.94.1 fermata così). Su Mac resta la GPU vera.
    const sw = process.platform === 'linux' ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : []
    const r = spawnSync(CHROME, ['--headless=new', '--no-first-run', '--no-default-browser-check', ...sw, `--user-data-dir=${join(dir, 'profile')}`, '--dump-dom', 'file://' + join(dir, 'gpu.html')], { timeout: 60000 })
    const m = /<pre id="out">(.*?)<\/pre>/s.exec(r.stdout?.toString() ?? '')
    assert.ok(m, 'Chrome headless non ha risposto: ' + (r.stderr?.toString().slice(-400) ?? r.error))
    const res = JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&'))
    assert.equal(res.error, undefined, res.error)
    console.log('  GPU:', res.renderer)
    for (const [fourcc, want] of Object.entries(EXPECT)) {
      if (res[fourcc] === 'no-ext') { console.log(`  --  ${fourcc}: la GPU non espone l'estensione, saltato (in app: errore chiaro)`); continue }
      await check(`${fourcc} sulla GPU: ${want}`, () => {
        assert.ok(Array.isArray(res[fourcc]), `${fourcc}: ${res[fourcc]}`)
        res[fourcc].forEach((c, i) => assert.ok(Math.abs(c - want[i]) <= 4, `${fourcc} letto ${res[fourcc]}, atteso ${want}`))
      })
    }
  // Chrome's children may still be writing the profile when the parent is gone
  } finally { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }) }
}

console.log(`[check-hap] ${checks} check passati`)

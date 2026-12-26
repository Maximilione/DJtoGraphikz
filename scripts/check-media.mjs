#!/usr/bin/env node
/**
 * The media loaders, offline: what a clip, a GIF, a zip or a shader file can
 * do to the app before a single frame is drawn.
 *
 * Why it exists: deck B was black for every video clip from 0.77 to 0.85
 * because djg-media answered a Range request with a 200 and no length, and
 * no suite ever put a file through that door. The rest are the hostile-file
 * cases of the 2026-12-10 backend audit (a 98-byte GIF asking for 1.25 GB, a
 * HAP section size that hung the tab, a zip with no total limit, a library
 * copy that replaced a file of the same name).
 *
 *   node scripts/check-media.mjs      # exit 0 = all green
 *
 * Several of these bugs were infinite loops: the checks run in a child with
 * a timeout, so a regression fails the suite instead of hanging it.
 */
import { build } from 'esbuild'
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, readFileSync, readdirSync, rmSync, existsSync, utimesSync, symlinkSync, truncateSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { deflateRawSync } from 'node:zlib'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const SELF = fileURLToPath(import.meta.url)
if (!process.env.DJG_CHECK_MEDIA_CHILD) {
  const r = spawnSync(process.execPath, [SELF], { stdio: 'inherit', timeout: 90_000, env: { ...process.env, DJG_CHECK_MEDIA_CHILD: '1' } })
  if (r.error) console.error('[check-media] FALLITO: bloccato o non avviato —', r.error.message)
  process.exit(r.status ?? 1)
}

const REPO = dirname(dirname(SELF))
const TMP = mkdtempSync(join(tmpdir(), 'djg-check-media-'))
process.on('exit', () => rmSync(TMP, { recursive: true, force: true }))

// the handlers themselves run too, on a home and a tmpdir of our own: both are
// read by ipc-handlers, and its startup sweep must not touch the real ones
const HOME = join(TMP, 'home')
const SYSTMP = join(TMP, 'tmp')
mkdirSync(HOME); mkdirSync(SYSTMP)
process.env.HOME = process.env.USERPROFILE = HOME
process.env.TMPDIR = process.env.TMP = process.env.TEMP = SYSTMP
const ipc = {}
let picked = []
const appEvents = {}
const DL = join(TMP, 'download')
mkdirSync(DL)
globalThis.__electron = {
  app: { on: (ev, fn) => { appEvents[ev] = fn }, getPath: () => DL, getVersion: () => '1.0.0', isPackaged: true },
  net: {},
  ipcMain: { handle: (ch, fn) => { ipc[ch] = fn }, on: (ch, fn) => { ipc[ch] = fn } },
  dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: picked }) },
}
writeFileSync(join(TMP, 'electron.cjs'), 'module.exports = globalThis.__electron')
async function load(file) {
  const outfile = join(TMP, file.replace(/\W/g, '_') + '.cjs')
  await build({
    entryPoints: [join(REPO, file)], bundle: true, format: 'cjs', platform: 'node', outfile, logLevel: 'silent',
    alias: { electron: join(TMP, 'electron.cjs') },
    loader: { '.frag': 'text', '.vert': 'text' },
  })
  return import('file://' + outfile)
}

// the bundles read these modules at call time: a stand-in put here is the one they use
const require = createRequire(import.meta.url)
// except execFile, which ipc-handlers promisifies as it loads: this one goes in first, and calls onSips
const cp = require('child_process'), realExecFile = cp.execFile
let onSips = () => {}
cp.execFile = (cmd, args, opts, cb) => { onSips(args, opts); return realExecFile(cmd, args, opts, cb) }

const { planRange, mediaResponse, mediaMime } = await load('src/main/mediaRange.ts')
const { decodeHapFrame, HAP_MAX_DIMENSION } = await load('src/engine/hap.ts')
const { probeHapTrack, HapPlayer, declaredSamples, MAX_SAMPLES } = await load('src/engine/hapContainer.ts')
const { gifFramesToDecode, GIF_MAX_NATIVE } = await load('src/engine/GifDecoder.ts')
const { setupIpcHandlers, unzipEntries, saveToLibrary, copyToLibrary, writeIsfFile, readCapped, UNZIP_MAX_ENTRIES, UNZIP_MAX_TOTAL } = await load('src/main/ipc-handlers.ts')
const { sweepSequences } = await load('src/main/seqSweep.ts')
const { isNewer, setupUpdateCheck } = await load('src/main/update-check.ts')
const { setupRecording } = await load('src/main/recording.ts')
const { growingFile, saveBlob, stampedName, QUEUE_MAX } = await load('src/renderer/download.ts')
const { loadISF } = await load('src/engine/IsfLoader.ts')
const { loadShadertoy } = await load('src/engine/ShadertoyLoader.ts')
const { parseModel, MESH_MAX_VERTS } = await load('src/engine/meshModel.ts')
const { parseGIF } = await import('gifuct-js')

let checks = 0
const check = async (name, fn) => { await fn(); checks++; console.log('  ok', name) }
const quiet = async fn => {
  const saved = [console.warn, console.error]
  console.warn = console.error = () => {}
  try { return await fn() } finally { [console.warn, console.error] = saved }
}

// ---------------------------------------------------------------- djg-media
const bytes = Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 251))
const clip = join(TMP, 'clip.mp4')
writeFileSync(clip, bytes)
const empty = join(TMP, 'vuoto.mp4')
writeFileSync(empty, '')
const body = async res => Buffer.from(await res.arrayBuffer())

await check('range: senza header 200, intervallo 206, coda, aperto, oltre la fine 416', () => {
  assert.deepEqual(planRange(null, 1000), { status: 200 })
  assert.deepEqual(planRange('bytes=0-0', 1000), { status: 206, start: 0, end: 0 })
  assert.deepEqual(planRange('bytes=10-19', 1000), { status: 206, start: 10, end: 19 })
  assert.deepEqual(planRange('bytes=990-', 1000), { status: 206, start: 990, end: 999 })
  assert.deepEqual(planRange('bytes=990-5000', 1000), { status: 206, start: 990, end: 999 }, 'la fine si ferma al file')
  assert.deepEqual(planRange('bytes=-100', 1000), { status: 206, start: 900, end: 999 })
  assert.deepEqual(planRange('bytes=-5000', 1000), { status: 206, start: 0, end: 999 })
  assert.deepEqual(planRange('bytes=1000-', 1000), { status: 416 })
  assert.deepEqual(planRange('bytes=20-10', 1000), { status: 416 })
  assert.deepEqual(planRange('bytes=0-0', 0), { status: 416 })
  assert.deepEqual(planRange('bytes=-0', 1000), { status: 416 })
  for (const odd of ['', 'bytes=-', 'bytes=a-b', 'items=0-5', 'bytes=0-5,10-15', 'bytes=1e3-']) {
    assert.deepEqual(planRange(odd, 1000), { status: 200 }, `"${odd}" si ignora: file intero`)
  }
})

await check('djg-media: 206 con Content-Range, Content-Length, Accept-Ranges e solo quei byte', async () => {
  const res = mediaResponse(clip, 1000, 'bytes=100-299')
  assert.equal(res.status, 206)
  assert.equal(res.headers.get('content-range'), 'bytes 100-299/1000')
  assert.equal(res.headers.get('content-length'), '200')
  assert.equal(res.headers.get('accept-ranges'), 'bytes')
  assert.equal(res.headers.get('content-type'), 'video/mp4')
  assert.ok((await body(res)).equals(bytes.subarray(100, 300)))
  // the request the HAP probe sizes the file with — the one that failed in 0.77-0.85
  const one = mediaResponse(clip, 1000, 'bytes=0-0')
  assert.equal(one.headers.get('content-range'), 'bytes 0-0/1000')
  assert.equal((await body(one)).length, 1)
  assert.ok((await body(mediaResponse(clip, 1000, 'bytes=-10'))).equals(bytes.subarray(990)))
})

await check('djg-media: senza Range 200 con Content-Length e il file intero; oltre la fine 416; file vuoto', async () => {
  const res = mediaResponse(clip, 1000, null)
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('content-length'), '1000')
  assert.equal(res.headers.get('content-range'), null)
  assert.ok((await body(res)).equals(bytes))
  const past = mediaResponse(clip, 1000, 'bytes=2000-')
  assert.equal(past.status, 416)
  assert.equal(past.headers.get('content-range'), 'bytes */1000')
  const none = mediaResponse(empty, 0, null)
  assert.equal(none.status, 200)
  assert.equal(none.headers.get('content-length'), '0')
  assert.equal((await body(none)).length, 0)
  assert.equal(mediaMime('/x/Logo.SVG'), 'image/svg+xml')
  assert.equal(mediaMime('/x/a.mov'), 'video/quicktime')
})

// ---------------------------------------------------------------- HAP frame
const be32 = n => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]
const be16 = n => [(n >> 8) & 255, n & 255]

await check('hap: size a 32 bit col bit alto (0xFFFFFFF8) lancia, non gira in eterno', () => {
  // the audit's repro: read as -8 the sub-section ended where it began
  const sub = [0, 0, 0, 0x02, 0xf8, 0xff, 0xff, 0xff]
  const cont = [8, 0, 0, 0x01, ...sub]
  const frame = Uint8Array.from([cont.length, 0, 0, 0xcb, ...cont])
  assert.throws(() => decodeHapFrame(frame, 'Hap1', 4, 4), /oltre la fine/)
})

await check('hap: larghezza/altezza fuori misura rifiutate prima di allocare', () => {
  const frame = Uint8Array.from([8, 0, 0, 0xab, 0, 0xf8, 0, 0, 0, 0, 0, 0])
  assert.equal(decodeHapFrame(frame, 'Hap1', 4, 4).data.length, 8)
  for (const [w, h] of [[65535, 65535], [HAP_MAX_DIMENSION + 1, 4], [0, 4], [4, -1], [NaN, 4]]) {
    assert.throws(() => decodeHapFrame(frame, 'Hap1', w, h), /fuori dai limiti/, `${w}x${h}`)
  }
})

// ---------------------------------------------------------------- HAP container
const box = (type, ...parts) => {
  const payload = Buffer.concat(parts.map(p => Buffer.from(p)))
  return Buffer.concat([Buffer.from(be32(8 + payload.length)), Buffer.from(type, 'latin1'), payload])
}
const full = (type, ...parts) => box(type, [0, 0, 0, 0], ...parts)
const zeros = n => new Array(n).fill(0)
const MATRIX = [...be32(0x10000), ...zeros(12), ...be32(0x10000), ...zeros(12), ...be32(0x40000000)]

/** One hand-built 4x4 DXT1 block per frame, each a different colour, as raw HAP sections. */
const hapFrame = i => Uint8Array.from([8, 0, 0, 0xab, i + 1, 0xf8, 0, 0, 0, 0, 0, 0])

/** A minimal QuickTime file: N frames of `fourcc`, 1 s each. `stsz` replaces the sample size table. */
function mov({ fourcc = 'Hap1', frames = 3, width = 4, height = 4, moovFirst = true, stsz, audio } = {}) {
  const ftyp = box('ftyp', 'qt  ', be32(0), 'qt  ')
  const mdatBody = Buffer.concat(Array.from({ length: frames }, (_, i) => hapFrame(i)))
  const moov = mdatOffset => box('moov',
    full('mvhd', be32(0), be32(0), be32(1000), be32(frames * 1000), be32(0x10000), be16(0x100), zeros(10), MATRIX, zeros(24), be32(2)),
    audio ?? [],
    box('trak',
      full('tkhd', be32(0), be32(0), be32(1), be32(0), be32(frames * 1000), zeros(8), be16(0), be16(0), be16(0), be16(0), MATRIX, be32(width << 16), be32(height << 16)),
      box('mdia',
        full('mdhd', be32(0), be32(0), be32(1000), be32(frames * 1000), be16(0x55c4), be16(0)),
        full('hdlr', be32(0), 'vide', zeros(12), 'v\0'),
        box('minf',
          full('vmhd', zeros(8)),
          box('stbl',
            full('stsd', be32(1), box(fourcc, zeros(6), be16(1), zeros(16), be16(width), be16(height),
              be32(0x480000), be32(0x480000), be32(0), be16(1), zeros(32), be16(24), be16(0xffff))),
            full('stts', be32(1), be32(frames), be32(1000)),
            full('stsc', be32(1), be32(1), be32(frames), be32(1)),
            stsz ?? full('stsz', be32(12), be32(frames)),
            full('stco', be32(1), be32(mdatOffset)))))))
  const moovLen = moov(0).length
  const mdat = box('mdat', mdatBody)
  return moovFirst
    ? Buffer.concat([ftyp, moov(ftyp.length + moovLen + 8), mdat])
    : Buffer.concat([ftyp, mdat, moov(ftyp.length + 8)])
}

// DJG_CHECK_MEDIA_DUMP=<dir>: writes the fixture clips out, to load them in the real app or hand them to ffprobe
if (process.env.DJG_CHECK_MEDIA_DUMP) for (const [n, o] of [['hap1.mov', { frames: 4 }], ['hap1-tail.mov', { frames: 4, moovFirst: false }]]) writeFileSync(join(process.env.DJG_CHECK_MEDIA_DUMP, n), mov(o))

/** djg-media as the renderer sees it, over a Buffer. `mode`: 'range' (the fixed handler), 'whole' (the old one), 'gone'. */
function serve(file, mode = 'range') {
  const stats = { requests: 0, bytes: 0 }
  globalThis.fetch = async (_url, opt) => {
    stats.requests++
    if (mode === 'gone') return new Response('', { status: 404 })
    if (mode === 'whole') return new Response(file, { status: 200 })
    const plan = planRange(opt?.headers?.Range, file.length)
    if (plan.status !== 206) return new Response(plan.status === 200 ? file : null, { status: plan.status })
    const part = file.subarray(plan.start, plan.end + 1)
    stats.bytes += part.length
    return new Response(part, { status: 206, headers: { 'Content-Range': `bytes ${plan.start}-${plan.end}/${file.length}` } })
  }
  return stats
}

for (const moovFirst of [true, false]) {
  await check(`hap: una clip Hap1 ${moovFirst ? 'fast-start' : 'con il moov in coda'} si apre e dà il frame giusto`, async () => {
    const file = mov({ moovFirst, frames: 3 })
    const stats = serve(file)
    const track = await probeHapTrack('/x/clip.mov')
    assert.ok(track, 'riconosciuta come HAP')
    assert.deepEqual([track.fourcc, track.width, track.height, track.durationSec], ['Hap1', 4, 4, 3])
    assert.ok(stats.requests <= 4, `${stats.requests} richieste per il probe`)
    for (const [t, i] of [[0, 0], [1.5, 1], [2.9, 2], [99, 2]]) {
      assert.equal(track.indexAt(t), i)
      assert.deepEqual([...(await track.frameAt(t)).data], [...hapFrame(i).subarray(4)], `frame a ${t}s`)
    }
  })
}

await check('hap: un file non QuickTime (webm) non viene letto oltre i primi 16 byte', async () => {
  const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(4 << 20, 7)])
  const stats = serve(webm)
  assert.equal(await probeHapTrack('/x/clip.webm'), null)
  assert.deepEqual(stats, { requests: 1, bytes: 16 })
})

await check('hap: un mp4 non HAP (avc1) dà null, cioè <video>', async () => {
  serve(mov({ fourcc: 'avc1' }))
  assert.equal(await probeHapTrack('/x/clip.mp4'), null)
  const p = new HapPlayer('/x/clip.mp4')
  await p.ready()
  assert.deepEqual([p.status, p.probeFailed], ['not-hap', false], 'letta bene: non è HAP e basta')
})

await check('hap: una tabella campioni da 4 miliardi di voci non arriva al parser', async () => {
  const bomb = full('stsz', be32(12), be32(0xffffffff))
  assert.equal(declaredSamples(bomb), 0xffffffff)
  assert.equal(declaredSamples(full('stsz', be32(12), be32(MAX_SAMPLES))), MAX_SAMPLES)
  serve(mov({ stsz: bomb }))
  const t = Date.now()
  assert.equal(await probeHapTrack('/x/bomba.mov'), null)
  // hidden where a table walker would not look: mp4box parses a known box at any depth
  serve(Buffer.concat([box('ftyp', 'qt  ', be32(0)), box('moov', box('udta', bomb))]))
  assert.equal(await probeHapTrack('/x/bomba2.mov'), null)
  assert.ok(Date.now() - t < 2000, 'nessun giro a vuoto')
})

await check('hap: una traccia audio PCM lunga non fa rifiutare la clip, senza handler il limite resta', async () => {
  const track = (...hdlr) => box('trak', box('mdia', ...hdlr, box('minf', box('stbl', full('stsz', be32(4), be32(48000 * 11))))))
  serve(mov({ audio: track(full('hdlr', be32(0), 'soun', zeros(12), 's\0')) }))
  const t = await probeHapTrack('/x/pcm.mov')
  assert.deepEqual([t?.fourcc, t?.width, t?.height, t?.durationSec], ['Hap1', 4, 4, 3])
  assert.deepEqual([...(await t.frameAt(1)).data], [...hapFrame(1).subarray(4)])
  serve(mov({ audio: track() }))
  assert.equal(await probeHapTrack('/x/ostile.mov'), null)
})

await check('hap: scatole senza fine o in loop non fanno girare il probe', async () => {
  const many = Buffer.concat([box('ftyp', 'qt  ', be32(0)), ...Array.from({ length: 500 }, () => box('free', zeros(8)))])
  const stats = serve(many)
  assert.equal(await probeHapTrack('/x/tante.mov'), null)
  assert.ok(stats.requests <= 66, `${stats.requests} richieste`)
  serve(Buffer.concat([box('ftyp', 'qt  ', be32(0)), Buffer.from([...be32(4), ...Buffer.from('free'), ...zeros(64)])]))
  assert.equal(await probeHapTrack('/x/corta.mov'), null, 'una scatola più corta del suo header')
})

await check('hap: probe fallito su un file non HAP → not-hap (si prova <video>), mai error', async () => {
  for (const mode of ['whole', 'gone']) {
    serve(mov({ fourcc: 'avc1' }), mode)
    const p = new HapPlayer('/x/clip.mp4')
    await quiet(() => p.ready())
    assert.equal(p.probeFailed, true, 'illeggibile non vuol dire non HAP')
    assert.equal(p.status, 'not-hap', `djg-media ${mode === 'whole' ? 'che risponde 200 a un Range' : 'che risponde 404'}`)
  }
  // garbage after a valid first box: whatever the parser does with it, <video> gets its turn
  serve(Buffer.concat([box('ftyp', 'qt  ', be32(0)), box('moov', Buffer.alloc(64, 0xff))]))
  const p = new HapPlayer('/x/rotta.mov')
  await quiet(() => p.ready())
  assert.equal(p.status, 'not-hap')
})

await check('hap: ogni variante HAP passa dal probe; un frame di un\'altra variante è un errore, non un frame sbagliato', async () => {
  for (const fourcc of ['Hap5', 'HapY', 'HapA', 'HapM', 'Hap7', 'HapH']) {
    serve(mov({ fourcc }))
    const p = new HapPlayer('/x/v.mov')
    await p.ready()
    assert.deepEqual([p.status, p.fourcc], ['hap', fourcc])
  }
  serve(mov({ fourcc: 'HapY' }))   // the fixture's frames are Hap1 sections
  const track = await probeHapTrack('/x/y.mov')
  await assert.rejects(track.frameAt(0), /non combacia/)
  serve(mov({ width: 20000 }))
  await assert.rejects(new HapPlayer('/x/enorme.mov').ready(), /massimo/)
})

await check('hap: frame illeggibili → errore segnalato una volta dopo N tentativi, poi basta richieste', async () => {
  const file = mov()
  serve(file)
  const p = new HapPlayer('/x/clip.mov')
  await p.ready()
  assert.equal(p.status, 'hap')
  p.show(0)
  await new Promise(r => setTimeout(r, 10))
  assert.deepEqual([...p.frame.data], [...hapFrame(0).subarray(4)])
  const stats = serve(file, 'gone')   // the stick was unplugged
  let reported = 0
  p.onError = () => reported++
  await quiet(async () => {
    for (let i = 0; i < 200 && p.status === 'hap'; i++) { p.show(1); await new Promise(r => setTimeout(r, 1)) }
  })
  assert.equal(p.status, 'error')
  assert.equal(reported, 1)
  assert.ok(stats.requests >= 2 && stats.requests <= 30, `${stats.requests} tentativi`)
})

await check('hap: decodifica nel worker, errori come rifiuto, ripiego se il worker muore', async () => {
  // the real worker file behind a Worker that moves buffers the way the browser does
  const bundle = async (file, name) => {
    const outfile = join(TMP, name)
    await build({ entryPoints: [join(REPO, file)], bundle: true, format: 'cjs', platform: 'node', outfile, logLevel: 'silent', define: { 'import.meta.url': '"file:///x/"' } })
    return 'file://' + outfile
  }
  let w = null, inWorker = 0, dies = false
  globalThis.self = { postMessage(msg, { transfer = [] } = {}) { const data = structuredClone(msg, { transfer }); setImmediate(() => w.onmessage({ data })) } }
  globalThis.Worker = class {
    constructor(url) { assert.match(String(url), /hap\.worker\.ts$/); w = this }
    terminate() { this.dead = true }
    postMessage(msg, transfer) {
      const data = structuredClone(msg, { transfer })
      setImmediate(() => { if (dies) return this.onerror({ preventDefault() {} }); inWorker++; globalThis.self.onmessage({ data }) })
    }
  }
  try {
    await import(await bundle('src/engine/hap.worker.ts', 'hap_worker.cjs'))
    const { probeHapTrack: probe, HapPlayer: Player } = await import(await bundle('src/engine/hapContainer.ts', 'hap_in_worker.cjs'))
    serve(mov())
    const track = await probe('/x/clip.mov')
    assert.deepEqual([...(await track.frameAt(1)).data], [...hapFrame(1).subarray(4)], 'vista su un buffer spostato')
    assert.equal(inWorker, 1)
    serve(mov({ fourcc: 'HapY' }))
    await assert.rejects((await probe('/x/y.mov')).frameAt(0), /non combacia/)
    serve(mov())
    const p = new Player('/x/clip.mov')
    await p.ready()
    dies = true
    await quiet(async () => { p.show(0); await new Promise(r => setTimeout(r, 10)) })
    assert.ok(w.dead && !p.frame, 'worker caduto: fotogramma rifiutato, non in attesa per sempre')
    p.show(0)
    await new Promise(r => setTimeout(r, 10))
    assert.deepEqual([...p.frame.data], [...hapFrame(0).subarray(4)], 'e poi decodificato qui')
    assert.equal(inWorker, 2)
  } finally { delete globalThis.Worker; delete globalThis.self }
})

// ---------------------------------------------------------------- GIF
const le16 = n => [n & 255, n >> 8]
/** `frames` image blocks of fw x fh on a sw x sh logical screen; each is a few bytes of LZW whatever it declares. */
function gif(sw, sh, fw, fh, frames) {
  const frame = [0x2c, 0, 0, 0, 0, ...le16(fw), ...le16(fh), 0x80, 0, 0, 0, 255, 255, 255, 2, 2, 0x4c, 0x01, 0]
  return Uint8Array.from([...Buffer.from('GIF89a'), ...le16(sw), ...le16(sh), 0, 0, 0, ...Array(frames).fill(frame).flat(), 0x3b]).buffer
}

await check('gif: descrittori fuori misura rifiutati prima di decomprimere (98 byte → 1,25 GB)', () => {
  const rss = process.memoryUsage().rss
  assert.throws(() => gifFramesToDecode(parseGIF(gif(1, 1, 17700, 17700, 4))), /frame 17700x17700 fuori dai limiti/)
  assert.throws(() => gifFramesToDecode(parseGIF(gif(65535, 65535, 1, 1, 1))), /schermo logico/)
  assert.throws(() => gifFramesToDecode(parseGIF(gif(0, 10, 1, 1, 1))), /schermo logico/)
  assert.throws(() => gifFramesToDecode(parseGIF(gif(10, 10, GIF_MAX_NATIVE + 1, 1, 1))), /fuori dai limiti/)
  assert.ok(process.memoryUsage().rss - rss < 64 * 1024 * 1024, 'niente allocato per rifiutare')
})

await check('gif: un file normale passa, oltre 240 frame se ne tengono 240', async () => {
  assert.equal(gifFramesToDecode(parseGIF(gif(8, 8, 8, 8, 3))).length, 3)
  assert.equal(gifFramesToDecode(parseGIF(gif(GIF_MAX_NATIVE, GIF_MAX_NATIVE, 2, 2, 1))).length, 1)
  assert.equal((await quiet(() => gifFramesToDecode(parseGIF(gif(8, 8, 8, 8, 400))))).length, 240)
})

// ---------------------------------------------------------------- ZIP
/** Minimal zip (deflate): unzipEntries reads the central directory and never the CRC. */
function zip(files) {
  const local = [], central = []
  let offset = 0
  for (const f of files) {
    const name = Buffer.from(f.name), data = deflateRawSync(f.data)
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(f.data.length, 22); lh.writeUInt16LE(name.length, 26)
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(8, 10); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(f.data.length, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(offset, 42)
    local.push(lh, name, data); central.push(ch, name)
    offset += 30 + name.length + data.length
  }
  const dir = Buffer.concat(central)
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16)
  return Buffer.concat([...local, dir, end])
}
const isShader = n => /\.fs$/.test(n)

await check('zip: uno zip normale si estrae, solo i file chiesti', () => {
  const out = unzipEntries(zip([{ name: 'a.fs', data: Buffer.from('void main(){}') }, { name: 'a.vs', data: Buffer.from('x') }, { name: 'b.fs', data: Buffer.from('B') }]), isShader)
  assert.deepEqual(out.map(e => [e.name, e.data.toString()]), [['a.fs', 'void main(){}'], ['b.fs', 'B']])
})

await check(`zip: tetto sul totale estratto (${UNZIP_MAX_TOTAL >> 20} MB) e sul numero di file (${UNZIP_MAX_ENTRIES})`, async () => {
  // six entries of 3 MB: each under the per-entry limit, 18 MB together, ~18 KB on disk
  const bomb = zip(Array.from({ length: 6 }, (_, i) => ({ name: `z${i}.fs`, data: Buffer.alloc(3 << 20) })))
  assert.ok(bomb.length < 64 * 1024)
  assert.throws(() => unzipEntries(bomb, isShader), /troppo grande/)
  assert.throws(() => unzipEntries(zip([{ name: 'big.fs', data: Buffer.alloc(5 << 20) }]), isShader), /troppo grande/, 'una voce sola oltre 4 MB')
  // what is not wanted is never inflated, so it does not count
  assert.equal(unzipEntries(bomb, n => n === 'z0.fs').length, 1)
  const many = zip(Array.from({ length: 300 }, (_, i) => ({ name: `s${i}.fs`, data: Buffer.from('x' + i) })))
  assert.equal((await quiet(() => unzipEntries(many, isShader))).length, UNZIP_MAX_ENTRIES)
})

// ---------------------------------------------------------------- library, ISF
await check('library:save-copy: un file omonimo non viene sovrascritto', async () => {
  const [L, A, B, C] = ['lib', 'a', 'b', 'c'].map(d => { mkdirSync(join(TMP, d)); return join(TMP, d) })
  writeFileSync(join(A, 'intro.mp4'), 'primo clip')
  writeFileSync(join(B, 'intro.mp4'), 'un altro clip, stesso nome')
  writeFileSync(join(C, 'INTRO.MP4'), 'PRIMO CLIP')   // same size as the first, other bytes

  const first = await copyToLibrary(L, 'intro.mp4', join(A, 'intro.mp4'))
  assert.deepEqual([first.name, first.created], ['intro.mp4', true])
  const second = await copyToLibrary(L, 'intro.mp4', join(B, 'intro.mp4'))
  assert.deepEqual([second.name, second.created], ['intro-2.mp4', true])
  assert.equal(readFileSync(join(L, 'intro.mp4'), 'utf8'), 'primo clip', 'il primo è rimasto com\'era')
  assert.equal(readFileSync(join(L, 'intro-2.mp4'), 'utf8'), 'un altro clip, stesso nome')

  const again = await copyToLibrary(L, 'intro.mp4', join(A, 'intro.mp4'))
  assert.deepEqual([again.name, again.created], ['intro.mp4', false], 'stesso file: è già qui')
  const self = await copyToLibrary(L, 'intro.mp4', join(L, 'intro.mp4'))
  assert.deepEqual([self.name, self.created], ['intro.mp4', false], 'scelto dalla libreria stessa')
  const sameSize = await copyToLibrary(L, 'INTRO.MP4', join(C, 'INTRO.MP4'))
  assert.equal(sameSize.name, 'INTRO-3.MP4', 'stessa lunghezza, altri byte, maiuscole: un terzo file')
  assert.deepEqual(readdirSync(L).sort(), ['INTRO-3.MP4', 'intro-2.mp4', 'intro.mp4'])

  await assert.rejects(copyToLibrary(L, 'x.mp4', '/etc/hosts'), /non ammesso/)
  await assert.rejects(copyToLibrary(L, 'x.html', join(A, 'intro.mp4')), /non ammesso/)
  await assert.rejects(copyToLibrary(L, 'x.mp4', join(A, 'manca.mp4')))
  await assert.rejects(copyToLibrary(L, 'x.mp4', A + '.mp4'))
})

await check('disco pieno: né la libreria né gli shader lasciano un file mozzo con il nome buono', async () => {
  const dir = mkdtempSync(join(TMP, 'pieno-'))
  const fsp = require('fs/promises'), real = fsp.writeFile
  fsp.writeFile = async (file, data, opts) => {
    await real(file, data.slice(0, 2), opts)
    throw Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' })
  }
  try {
    await assert.rejects(saveToLibrary(dir, 'logo.png', 'data:image/png;base64,AAAAAAAA'), /ENOSPC/)
    await assert.rejects(writeIsfFile(dir, 'plasma', 'void main(){}'), /ENOSPC/)
  } finally { fsp.writeFile = real }
  assert.deepEqual(readdirSync(dir), [])
})

await check('avvio: una cartella dati non creabile (link a un disco staccato) non ferma gli altri canali', async () => {
  const assets = join(HOME, '.djtographikz', 'assets')
  mkdirSync(dirname(assets))
  symlinkSync(join(TMP, 'disco-staccato', 'assets'), assets, 'junction')
  await quiet(() => setupIpcHandlers())
  rmSync(assets)
  assert.ok(ipc['asset:import'], 'canali registrati')
  assert.ok(existsSync(join(HOME, '.djtographikz', 'sequences')), 'le cartelle dopo quella rotta ci sono')
})

await check('sequenze convertite: tra i dati dell’app, non in tmpdir; le cartelle vecchie in tmpdir non si cancellano', async () => {
  // a clip saved by 0.97 points in here; the lone PNG is a leftover
  const oldSeq = join(SYSTMP, 'djg-seq-vecchia')
  const oldPng = join(SYSTMP, 'djg-1-abcd.png')
  mkdirSync(oldSeq); writeFileSync(oldPng, '')
  for (const p of [oldSeq, oldPng]) utimesSync(p, 1, 1)
  setupIpcHandlers()
  for (let i = 0; i < 100 && existsSync(oldPng); i++) await new Promise(r => setTimeout(r, 20))
  assert.ok(!existsSync(oldPng), 'il PNG sparso si pulisce')
  assert.ok(existsSync(oldSeq), 'la cartella citata da una clip salvata resta')

  if (process.platform !== 'darwin') return // sips
  const seqDir = join(HOME, '.djtographikz', 'sequences')
  const src = join(TMP, 'frames')
  mkdirSync(src)
  writeFileSync(join(src, 'f1.tiff'), 'non un tiff')
  picked = [src]
  assert.deepEqual((await ipc['asset:pick-sequence']()).paths, [])
  assert.deepEqual(readdirSync(seqDir), [], 'nessuna cartella vuota dopo una conversione fallita')
  rmSync(join(src, 'f1.tiff'))
  spawnSync('/usr/bin/sips', ['-s', 'format', 'tiff', '-Z', '8', join(REPO, 'build/icon.png'), '--out', join(src, 'f1.tiff')], { stdio: 'ignore' })
  const { paths } = await ipc['asset:pick-sequence']()
  assert.equal(paths.length, 1)
  assert.ok(paths[0].startsWith(seqDir) && existsSync(paths[0]), paths[0])

  // one broken frame in the middle, and enough of them to need more than one sips
  for (let i = 2; i <= 25; i++) copyFileSync(join(src, 'f1.tiff'), join(src, `f${i}.tiff`))
  writeFileSync(join(src, 'f7.tiff'), 'non un tiff')
  let seen = 0
  onSips = (args, opts) => {
    const frames = args.filter(a => a.startsWith(src)).length
    seen += frames
    assert.ok(opts.timeout / frames >= 10_000, `${opts.timeout} ms per ${frames} fotogrammi`)
  }
  try {
    const partial = await ipc['asset:pick-sequence']()
    assert.equal(seen, 25, 'ogni fotogramma passa da sips una volta')
    assert.equal(partial.paths.length, 24)
    assert.match(partial.note, /24 frame su 25/)
  } finally { onSips = () => {} }
})

await check('file ._ di macOS: né tra i fotogrammi di una sequenza né tra gli shader', async () => {
  const src = join(TMP, 'chiavetta')
  mkdirSync(src)
  for (const f of ['._f_1.png', '._f_2.png', 'f_1.png', 'f_2.png']) writeFileSync(join(src, f), '')
  picked = [src]
  assert.deepEqual((await ipc['asset:pick-sequence']()).paths, [join(src, 'f_1.png'), join(src, 'f_2.png')])

  const isf = join(HOME, '.djtographikz', 'isf')
  const pack = join(TMP, 'mac.zip')
  writeFileSync(pack, zip([{ name: 'w/Nebbia.fs', data: Buffer.from('nebbia') }, { name: '__MACOSX/w/._Nebbia.fs', data: Buffer.from('x') }]))
  picked = [pack]
  await ipc['isf:import-file']()
  assert.deepEqual(readdirSync(isf), ['Nebbia.fs'])
  writeFileSync(join(isf, '._Vecchio.fs'), 'x')   // left by an earlier version
  assert.deepEqual((await ipc['isf:list']()).map(f => f.name), ['Nebbia'])
})

await check('sequenze: una seconda richiesta mentre la prima lavora non ne avvia un’altra', async () => {
  picked = [join(TMP, 'chiavetta')]
  const [first, second] = await Promise.all([ipc['asset:pick-sequence'](), ipc['asset:pick-sequence']()])
  assert.equal(first.paths.length, 2)
  assert.deepEqual(second.paths, [])
  assert.match(second.note, /già in caricamento/)
  assert.equal((await ipc['asset:pick-sequence']()).paths.length, 2, 'finita la prima si riparte')
})

await check('sequenze convertite: si cancella solo ciò che nessuno usa da 90 giorni', async () => {
  const DAY = 24 * 3600_000, T = Date.UTC(2026, 11, 26)
  const root = join(TMP, 'pulizia'), dir = join(root, 'sequences'), copies = join(root, 'backup'), away = join(root, 'altrove')
  const daysOld = (p, d, now = T) => utimesSync(p, (now - d * DAY) / 1000, (now - d * DAY) / 1000)
  const add = (name, d, now) => { const p = join(dir, name); mkdirSync(p); writeFileSync(join(p, 'f1.png'), ''); daysOld(p, d, now); return p }
  const age = (p, now = T) => Math.round((now - statSync(p).mtimeMs) / DAY)
  const copy = (f, text) => { mkdirSync(copies, { recursive: true }); writeFileSync(join(copies, f), text) }
  mkdirSync(dir, { recursive: true }); mkdirSync(away); daysOld(away, 200)

  // first round: the date is still the one of the conversion
  const first = add('seq-prima1', 200)
  const link = join(dir, 'seq-linkA1'); symlinkSync(away, link)
  assert.equal(await sweepSequences(dir, [], copies, T), 0)
  assert.equal(age(first), 0, 'mai usata finora: conta da oggi')
  assert.equal(age(away), 200, 'il collegamento non si segue')
  assert.equal(await sweepSequences(dir, [], copies, T + 89 * DAY), 0)
  assert.equal(await sweepSequences(dir, [], copies, T + 91 * DAY), 1, 'nessuna copia ancora fatta: si pulisce lo stesso')
  assert.ok(!existsSync(first))

  const used = add('seq-usata1', 200), inCopy = add('seq-copia1', 200), recent = add('seq-nuova1', 10), gone = add('seq-perso1', 200)
  const others = [add('mie-foto', 200), add('seq-a-mano', 200)]
  writeFileSync(join(dir, 'seq-fileA1'), ''); daysOld(join(dir, 'seq-fileA1'), 200)
  // a path as localStorage holds it: JSON inside JSON, here with the separators of Windows
  const settings = JSON.stringify({ videoDeck: { clips: [{ frames: ['C:\\u\\sequences\\seq-copia1\\f1.png'] }] } })
  const text = JSON.stringify({ format: 'djtographikz-backup', version: 1, data: { 'djtographikz-settings': settings } })
  const all = [used, inCopy, recent, gone, ...others, link, join(dir, 'seq-fileA1')]
  const intact = why => { for (const p of all) assert.ok(existsSync(p), `${why}: ${p}`) }

  for (const bad of [undefined, null, 'x', {}, [7], [join(used, 'f1.png'), null]]) assert.equal(await sweepSequences(dir, bad, copies, T), 0)
  intact('elenco non valido')
  copy('2026-12-26.json', text)
  copy('prima-del-ripristino-2026-12-01-120000.json', text.slice(20))
  await assert.rejects(sweepSequences(dir, [], copies, T), /illeggibile/)
  rmSync(join(copies, 'prima-del-ripristino-2026-12-01-120000.json'))
  mkdirSync(join(copies, '2026-12-25.json'))
  await assert.rejects(sweepSequences(dir, [], copies, T), { code: 'EISDIR' })
  rmSync(join(copies, '2026-12-25.json'), { recursive: true })
  intact('copia illeggibile')

  const paths = [join(used, 'f1.png'), join(dir, '..', 'altrove', 'x.png'), `${dir}/seq-perso1/../../altrove/x.png`, '']
  assert.equal(await sweepSequences(dir, paths, copies, T), 1)
  assert.ok(!existsSync(gone))
  all.splice(all.indexOf(gone), 1)
  intact('pulizia')
  assert.deepEqual([age(used), age(recent), age(away)], [0, 10, 200], 'si rinnova solo la data di quella usata')

  // no marker, no deletion: here it can neither be read nor written
  rmSync(join(dir, '.pulizia-v1'))
  symlinkSync(join(root, 'manca', 'x'), join(dir, '.pulizia-v1'))
  for (let i = 0; i < 2; i++) await assert.rejects(sweepSequences(dir, [], copies, T + i * 200 * DAY), { code: 'ENOENT' })
  intact('marcatore non scrivibile')

  // the door the window uses, on the folders of the app
  const real = join(HOME, '.djtographikz', 'sequences')
  mkdirSync(real, { recursive: true })
  await ipc['asset:sweep-sequences'](null, [])
  const stale = join(real, 'seq-scade1')
  mkdirSync(stale); utimesSync(stale, 1, 1)
  await ipc['asset:sweep-sequences'](null, 'x')
  assert.ok(existsSync(stale))
  await ipc['asset:sweep-sequences'](null, [])
  assert.ok(!existsSync(stale))
})

await check('isf da file: un omonimo diverso non sovrascrive, nemmeno dentro lo stesso zip', async () => {
  const isf = join(HOME, '.djtographikz', 'isf')
  mkdirSync(isf, { recursive: true })
  writeFileSync(join(isf, 'plasma.fs'), 'ritoccato a mano')
  const file = join(TMP, 'plasma.fs')
  writeFileSync(file, 'dal pacchetto')
  const pack = join(TMP, 'pacco.zip')
  writeFileSync(pack, zip([{ name: 'a/plasma.fs', data: Buffer.from('uno è') }, { name: 'b/plasma.fs', data: Buffer.from('due') }]))
  picked = [file, pack, file]
  assert.deepEqual((await ipc['isf:import-file']()).items, [
    { name: 'plasma-2', source: 'dal pacchetto' },
    { name: 'plasma-3', source: 'uno è' },
    { name: 'plasma-4', source: 'due' },
    { name: 'plasma-2', source: 'dal pacchetto' },
  ])
  assert.equal(readFileSync(join(isf, 'plasma.fs'), 'utf8'), 'ritoccato a mano')
  assert.equal(readFileSync(join(isf, 'plasma-3.fs'), 'utf8'), 'uno è')
})

await check('import: ogni file scartato torna con nome e motivo, gli altri entrano', async () => {
  const at = (name, data) => { const p = join(TMP, name); writeFileSync(p, data); return p }
  picked = [at('rotto.zip', 'non uno zip'), at('senza.zip', zip([{ name: 'leggimi.txt', data: Buffer.from('x') }])), at('buono.fs', 'buono')]
  const isf = await quiet(() => ipc['isf:import-file']())
  assert.deepEqual(isf.items, [{ name: 'buono', source: 'buono' }])
  assert.deepEqual(isf.skipped, ['rotto.zip (ZIP non valido)', 'senza.zip (nessuno shader nello ZIP)'])

  const big = at('enorme.png', '')
  truncateSync(big, 129 << 20)   // sparse
  picked = [at('rotta.heic', 'non un heic'), big, join(TMP, 'sparita.png'), at('buona.png', 'x')]
  const img = await quiet(() => ipc['asset:import']())
  assert.deepEqual(img.items.map(a => a.name), ['buona.png'])
  assert.deepEqual(img.skipped, [`rotta.heic (formato non ${process.platform === 'darwin' ? 'leggibile' : 'supportato'})`, 'enorme.png (oltre 128 MB)', 'sparita.png (file non leggibile)'])
})

await check('isf online: corpo interrotto o non valido → indice in cache, non un errore', async () => {
  const cache = join(HOME, '.djtographikz', 'isf-index.json')
  const shaders = [{ id: '1', title: 'Vecchio' }]
  writeFileSync(cache, JSON.stringify({ fetchedAt: 0, shaders }))
  const stalled = () => new Response(new ReadableStream({ pull(c) { c.error(new Error('timeout')) } }))
  for (const res of [stalled, () => new Response('<html>'), () => new Response('{}')]) {
    globalThis.__electron.net.fetch = async () => res()
    assert.deepEqual(await quiet(() => ipc['isf:browse']({})), shaders)
  }
  rmSync(cache)
  await assert.rejects(ipc['isf:browse']({}), /non valida/, 'senza cache l’errore resta')
})

await check('isf online: stesso titolo, altro sorgente → un secondo file; risposta oltre il tetto rifiutata', async () => {
  const dir = mkdtempSync(join(TMP, 'isf-'))
  assert.equal(await writeIsfFile(dir, 'Plasma', 'A'), 'Plasma')
  assert.equal(await writeIsfFile(dir, 'Plasma', 'B'), 'Plasma-2')
  assert.equal(await writeIsfFile(dir, 'Plasma', 'A'), 'Plasma', 'stesso sorgente: nessun doppione')
  assert.equal(await writeIsfFile(dir, 'Plasma', 'B'), 'Plasma-2')
  assert.equal(readFileSync(join(dir, 'Plasma.fs'), 'utf8'), 'A')
  assert.deepEqual(readdirSync(dir).sort(), ['Plasma-2.fs', 'Plasma.fs'])

  assert.equal(await readCapped(new Response('{"a":1}'), 100), '{"a":1}')
  await assert.rejects(readCapped(new Response('x'.repeat(200)), 100), /troppo grande/)
  await assert.rejects(readCapped(new Response('x', { headers: { 'content-length': '999999' } }), 100), /troppo grande/)
  // no length declared, and a body that never ends
  let sent = 0
  const endless = new ReadableStream({ pull(c) { sent++; c.enqueue(new Uint8Array(64)) } })
  await assert.rejects(readCapped(new Response(endless), 1000), /troppo grande/)
  assert.ok(sent < 100, 'lettura interrotta al tetto')
})

await check('aggiornamenti: la versione definitiva è più nuova della sua beta, non il contrario', () => {
  assert.equal(isNewer('v1.0.0', '1.0.0-beta'), true)
  assert.equal(isNewer('v1.0.0-beta', '1.0.0'), false)
  assert.equal(isNewer('v1.0.0-beta', '1.0.0-beta'), false)
})

await check('aggiornamenti: senza rete si riprova dopo 10 minuti, dopo una risposta ogni 6 ore', async () => {
  const { net } = globalThis.__electron, sent = [], waits = []
  const win = { isDestroyed: () => false, webContents: { on() {}, send: (ch, m) => sent.push(m.version) } }
  const replies = [() => { throw new Error('offline') }, () => ({ ok: false }), () => ({ ok: true, json: async () => ({ tag_name: 'v9.0.0' }) })]
  net.fetch = async () => (replies.length > 1 ? replies.shift() : replies[0])()
  const real = globalThis.setTimeout, log = console.log
  let next = null
  globalThis.setTimeout = (fn, ms) => { waits.push(ms); next = fn }
  console.log = () => {}
  try {
    setupUpdateCheck(() => win)
    for (let i = 0; i < 4; i++) { const fn = next; next = null; await fn(); await new Promise(r => setImmediate(r)) }
  } finally { globalThis.setTimeout = real; console.log = log }
  assert.deepEqual(waits, [15_000, 600_000, 600_000, 6 * 3600_000, 6 * 3600_000])
  assert.deepEqual(sent, ['v9.0.0'], 'un avviso per versione')
})

await check('registrazione: su disco mentre si registra, in ordine; pagina chiusa o disco che rifiuta', async () => {
  const page = {}
  setupRecording({ webContents: { on: (ev, fn) => { page[ev] = fn } } })
  globalThis.window = { api: {
    recOpen: n => ipc['rec:open'](null, n), recChunk: (id, d) => ipc['rec:chunk'](null, id, d), recClose: async id => ipc['rec:close'](null, id),
  } }
  const slow = (text, ms) => ({ arrayBuffer: () => new Promise(r => setTimeout(() => r(new TextEncoder().encode(text).buffer), ms)) })
  const until = async cond => { for (let i = 0; i < 200 && !cond(); i++) await new Promise(r => setTimeout(r, 10)); assert.ok(cond()) }
  let errors = 0
  const onError = () => { errors++ }
  let behind = 0
  const onBehind = () => { behind++ }

  const a = join(DL, 'djtographikz-2026-10-01T22-15-30-123.webm')
  const rec = growingFile('djtographikz-2026-10-01T22-15-30-123.webm', onError, onBehind)
  rec.write(slow('uno ', 40)); rec.write(slow('due ', 0))
  await until(() => existsSync(a) && readFileSync(a, 'utf8') === 'uno due ')   // before any stop
  rec.write(slow('tre', 20))
  assert.equal(await rec.close(), true)
  assert.equal(readFileSync(a, 'utf8'), 'uno due tre')
  assert.equal(errors, 0)

  for (const ext of ['webm', 'mp4']) assert.equal(await growingFile(stampedName(ext), onError, onBehind).close(), true, 'il nome che usa l\'app passa')
  assert.ok(await ipc['rec:free']() > 0, 'spazio libero dove sta Download')

  // a disk that does not keep up: said once, and what is queued is still written
  const late = growingFile('djtographikz-2026-10-01T22-16-00-000.mp4', onError, onBehind)
  const big = text => Object.assign(slow(text, 20), { size: QUEUE_MAX / 2 })
  late.write(big('A')); late.write(big('B')); assert.equal(behind, 0)
  late.write(big('C')); late.write(big('D')); assert.equal(behind, 1)
  assert.equal(await late.close(), true)
  assert.equal(readFileSync(join(DL, 'djtographikz-2026-10-01T22-16-00-000.mp4'), 'utf8'), 'ABCD')
  assert.equal(errors, 0)

  // the app quits while recording: closed, readable
  const quit = growingFile('djtographikz-2026-10-01T22-17-00-000.mp4', onError, onBehind)
  const q = join(DL, 'djtographikz-2026-10-01T22-17-00-000.mp4')
  quit.write(slow('fine', 0)); await until(() => existsSync(q) && readFileSync(q, 'utf8') === 'fine')
  appEvents['will-quit']()
  await quiet(async () => { assert.equal(await quit.close().then(() => ipc['rec:chunk'](null, 1e9, new ArrayBuffer(1))).catch(() => 'rifiutato'), 'rifiutato', 'id sconosciuto') })
  assert.equal(readFileSync(q, 'utf8'), 'fine')

  await quiet(async () => {
    // reloaded or crashed console: the file keeps what it had, the old handle is refused
    const cut = growingFile('djtographikz-2026-10-01T22-20-00-000.webm', onError, onBehind)
    const b = join(DL, 'djtographikz-2026-10-01T22-20-00-000.webm')
    cut.write(slow('resta', 0))
    await until(() => existsSync(b) && readFileSync(b, 'utf8') === 'resta')
    page['render-process-gone']()
    cut.write(slow('perso', 0)); cut.write(slow('perso', 0))
    assert.equal(await cut.close(), false)
    assert.equal(errors, 1, 'un solo avviso')
    assert.equal(readFileSync(b, 'utf8'), 'resta')

    for (const name of ['../fuori.webm', 'djtographikz-2026-10-01T22-15-30-124.exe', 'djtographikz-2026-10-01T1/../../x.webm', 'djtographikz-2026-10-01T22-15-30-123.webm']) {
      assert.equal(await growingFile(name, onError, onBehind).close(), false, `${name}: rifiutato o già esistente`)
    }
    assert.equal(errors, 5)
    assert.equal(readFileSync(a, 'utf8'), 'uno due tre', 'un file esistente non si sovrascrive')
  })
})

await check('download: riuscito solo quando il main dice che il file è su disco, ognuno per il suo URL', async () => {
  const waiting = new Set(), revoked = []
  globalThis.window = { api: { onDownloadDone: cb => { waiting.add(cb); return () => waiting.delete(cb) } }, setTimeout: () => 0 }
  globalThis.document = { createElement: () => ({ click() {}, remove() {} }), body: { appendChild() {} } }
  const { createObjectURL, revokeObjectURL } = URL
  let n = 0
  URL.createObjectURL = () => `blob:${++n}`
  URL.revokeObjectURL = u => revoked.push(u)
  const done = (url, state) => { for (const cb of [...waiting]) cb(url, state) }
  try {
    const out = {}
    // two exports with the same name, both dialogs open
    for (const k of ['a', 'b', 'c']) saveBlob(new Blob(['x']), 'custom-shader.frag').then(ok => { out[k] = ok })
    const tick = () => new Promise(r => setTimeout(r, 0))
    await tick()
    assert.deepEqual(out, {}, 'nessun esito prima del main')
    done('blob:2', 'cancelled'); await tick()
    assert.deepEqual(out, { b: false })
    done('blob:1', 'completed'); done('blob:3', 'interrupted'); await tick()
    assert.deepEqual(out, { b: false, a: true, c: false })
    assert.deepEqual(revoked, ['blob:2', 'blob:1', 'blob:3'])
    assert.equal(waiting.size, 0)
  } finally { Object.assign(URL, { createObjectURL, revokeObjectURL }) }
})

await check('loader ISF/Shadertoy: input malformato → { error }, mai un\'eccezione', () => {
  const isf = h => `/*${h}*/\nvoid main(){ gl_FragColor = vec4(1.0); }`
  for (const h of ['{"INPUTS":5}', '{"INPUTS":"x"}', '{"INPUTS":{"a":1}}']) {
    assert.match(loadISF(isf(h)).error ?? '', /INPUTS|malformato/, h)
  }
  for (const h of ['{"INPUTS":[null,5,"x",{"NAME":7},{"NAME":"a b; evil"}]}', '{"PASSES":[null,3]}', '{"INPUTS":[{"NAME":"a","TYPE":"long","VALUES":[{}]}]}', '{"INPUTS":[{"NAME":"c","TYPE":"color","DEFAULT":[null]}]}']) {
    const r = loadISF(isf(h))
    assert.ok(r.error || typeof r.fragment === 'string', h)
    assert.ok(!/evil/.test(r.fragment ?? ''), 'un NAME che non è un identificatore non entra nel GLSL')
  }
  for (const src of [undefined, null, 5, {}]) assert.ok(loadISF(src).error, String(src))
  const ok = loadISF(isf('{"INPUTS":[{"NAME":"speed","TYPE":"float","MAX":2}]}'))
  assert.equal(ok.params?.[0].key, 'speed', 'un header valido passa come prima')

  for (const j of ['{"renderpass":[null]}', '{"renderpass":[5,"x"]}', '{"renderpass":[{"type":"image","code":"void mainImage(out vec4 c,in vec2 p){}","inputs":3}]}',
    '{"renderpass":[{"type":"buffer","outputs":5,"code":7},{"type":"image","code":"void mainImage(out vec4 c,in vec2 p){}"}]}', '[null]', '[]', '{"Shader":5}']) {
    const r = loadShadertoy(j)
    assert.ok(r.error || typeof r.fragment === 'string', j)
  }
  for (const src of [undefined, null, 5]) assert.ok(loadShadertoy(src).error, String(src))
  assert.ok(loadShadertoy('void mainImage(out vec4 c, in vec2 p){ c = vec4(1.0); }').fragment)
})

// ---------------------------------------------------------------- 3D models
await check('modello 3D: un vertice NaN costa quel punto o quel triangolo, non il modello', () => quiet(async () => {
  const ply = (verts, faces = []) => new TextEncoder().encode(['ply', 'format ascii 1.0', `element vertex ${verts.length}`,
    'property float x', 'property float y', 'property float z', ...(faces.length ? [`element face ${faces.length}`, 'property list uchar int vertex_indices'] : []),
    'end_header', ...verts, ...faces, ''].join('\n')).buffer
  const dots = Array.from({ length: 100 }, (_, i) => i === 40 ? 'nan nan nan' : `${i % 10} ${Math.floor(i / 10)} 0`)
  const cloud = (await parseModel(ply(dots), 'x.ply')).geometry.getAttribute('position').array
  assert.equal(cloud.length, 297)
  assert.ok(cloud.every(Number.isFinite))
  const mesh = (await parseModel(ply(['0 0 0', '1 0 0', '0 1 0', '1 1 0', 'nan nan nan'], ['3 0 1 2', '3 1 3 2', '3 1 4 2']), 'x.ply')).geometry
  assert.equal(mesh.getIndex().count, 6)
  assert.ok(mesh.getAttribute('position').array.every(Number.isFinite))
  await assert.rejects(parseModel(ply(['nan nan nan', 'nan nan nan', 'nan nan nan'], ['3 0 1 2']), 'x.ply'), /modello vuoto/)
}))

await check('modello 3D: facce doppie, normali tutte dallo stesso lato e retro ancora disegnato', async () => {
  const N = 20, v = [], one = [], both = []
  for (let y = 0; y <= N; y++) for (let x = 0; x <= N; x++) v.push(`v ${x} ${y} 0`)
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const a = y * (N + 1) + x + 1, b = a + 1, c = a + N + 1, d = c + 1
    for (const [i, j, k] of [[a, b, d], [a, d, c]]) { one.push(`f ${i} ${j} ${k}`); both.push(`f ${i} ${j} ${k}`, `f ${j} ${i} ${k}`) }
  }
  const obj = f => parseModel(new TextEncoder().encode([...v, ...f, ''].join('\n')).buffer, 'x.obj')
  const m = await obj(both), n = m.geometry.getAttribute('normal')
  assert.equal(Array.from({ length: n.count }, (_, i) => n.getZ(i)).filter(z => z > 0.99).length, 441)
  assert.equal(m.geometry.getIndex().count, both.length * 3)
  assert.equal(m.twoSided, true)
  assert.equal((await obj(one)).twoSided, false)
})

await check('modello 3D denso: decimato sotto il tetto senza una passata ogni 0,8', async () => {
  const S = 700, stl = new DataView(new ArrayBuffer(84 + S * S * 2 * 50))   // 980.000 triangles
  stl.setUint32(80, S * S * 2, true)
  const at = (i, j) => { const x = i / S * 9, y = j / S * 9; return [x, y, Math.sin(x * 3) * Math.cos(y * 2) * 0.3] }
  let o = 84
  for (let i = 0; i < S; i++) for (let j = 0; j < S; j++) for (const t of [[at(i, j), at(i + 1, j), at(i + 1, j + 1)], [at(i, j), at(i + 1, j + 1), at(i, j + 1)]]) {
    t.flat().forEach((f, k) => stl.setFloat32(o + 12 + k * 4, f, true)); o += 50
  }
  const map = globalThis.Map
  let passes = 0
  globalThis.Map = class extends map { constructor(...a) { super(...a); passes++ } }
  try {
    const verts = (await parseModel(stl.buffer, 'x.stl')).geometry.getAttribute('position').count
    assert.ok(verts <= MESH_MAX_VERTS && verts > MESH_MAX_VERTS / 3, `${verts} vertici`)
    assert.ok(passes <= 6, `${passes} passate`)
  } finally { globalThis.Map = map }
})

await check('djg-media: schema CORS, e ogni <video> del motore chiede il CORS (senza, da Electron 44 clip e sequenze restano nere)', async () => {
  assert.match(readFileSync(join(REPO, 'src/main/index.ts'), 'utf8'), /scheme: 'djg-media',\s+privileges: \{[^}]*corsEnabled: true/)
  const engine = readFileSync(join(REPO, 'src/engine/Engine.ts'), 'utf8')
  const videos = engine.match(/createElement\('video'\)\n[^\n]*/g)
  assert.ok(videos?.length)
  for (const v of videos) assert.match(v, /crossOrigin = 'anonymous'/)
})

console.log(`[check-media] ${checks} check passati`)

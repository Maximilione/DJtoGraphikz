#!/usr/bin/env node
/**
 * Duration and index of the recorded WebM: the real src/main/recording.ts writes
 * a stream like MediaRecorder's to a real file, cut in chunks at any point, and
 * the file is read back. The real encoder is in check-recmedia.mjs.
 *     node scripts/check-webm.mjs
 */
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const T = mkdtempSync(join(tmpdir(), 'djg-webm-'))
process.on('exit', () => rmSync(T, { recursive: true, force: true }))

const handlers = {}
globalThis.electron = { app: { getPath: () => T, on() {} }, ipcMain: { handle: (n, f) => { handlers[n] = f } } }
globalThis.logged = []
const out = await build({
  stdin: { contents: "export { setupRecording } from './main/recording'; export { finishWebm, WebmIndexer } from './shared/webm'", resolveDir: join(REPO, 'src') },
  bundle: true, format: 'esm', write: false, platform: 'node',
  plugins: [{ name: 'stub', setup(b) {
    b.onResolve({ filter: /^electron$|\/debug-log$/ }, a => ({ path: a.path, namespace: 'stub' }))
    b.onLoad({ filter: /.*/, namespace: 'stub' }, a => ({ contents: a.path === 'electron' ? 'export const { app, ipcMain } = globalThis.electron' : 'export const logLine = (...a) => globalThis.logged.push(a)' }))
  } }],
})
writeFileSync(join(T, 'm.mjs'), out.outputFiles[0].text)
const { setupRecording, finishWebm, WebmIndexer } = await import(pathToFileURL(join(T, 'm.mjs')))
setupRecording({ webContents: { on() {} } })

// ---- a stream as MediaRecorder makes it: Segment and Clusters of unknown size
const be = (v, n) => Array.from({ length: n }, (_, i) => Math.floor(v / 256 ** (n - 1 - i)) % 256)
const E = (id, ...body) => { const b = body.flat(); return [...be(id, Math.ceil(Math.log2(id) / 8)), ...(b.length < 127 ? [0x80 | b.length] : [0x40 | b.length >> 8, b.length & 255]), ...b] }
const UNKNOWN = [1, 255, 255, 255, 255, 255, 255, 255]
const block = (track, rel, key, len) => E(0xa3, [0x80 | track], be(rel < 0 ? rel + 65536 : rel, 2), [key ? 0x80 : 0], Array.from({ length: len }, (_, i) => [0x1f, 0x43, 0xb6, 0x75][i % 4]))   // pictures that look like clusters
const HEAD = [...E(0x1a45dfa3, E(0x4282, [...Buffer.from('webm')])), 0x18, 0x53, 0x80, 0x67, ...UNKNOWN,
  ...E(0x1549a966, E(0x2ad7b1, be(1e6, 3)), E(0x4d80, [...Buffer.from('Chrome')])),
  ...E(0x1654ae6b, E(0xae, E(0xd7, [1]), E(0x83, [2])), E(0xae, E(0xd7, [2]), E(0x83, [1])))]
const cluster = (t, ...blocks) => [0x1f, 0x43, 0xb6, 0x75, ...UNKNOWN, ...E(0xe7, be(t, 3)), ...blocks.flat()]
const STREAM = Uint8Array.from([...HEAD,
  ...cluster(0, block(1, 0, true, 40), block(2, 5, true, 300), block(2, 38, false, 90)),
  ...cluster(3000, block(1, -10, true, 40), block(2, 0, true, 300), block(2, 33, false, 50)),
  ...cluster(70000, block(2, 0, true, 200), E(0xa0, E(0xa1, [0x82], be(500, 2), [0], [1, 2, 3])))])

/** A strict reader: every byte belongs to an element */
function read(b) {
  const el = at => {
    const il = Math.clz32(b[at]) - 23, sl = Math.clz32(b[at + il]) - 23
    const num = (from, n) => { let v = 0; for (let i = 0; i < n; i++) v = v * 256 + b[from + i]; return v }
    const unknown = b.subarray(at + il, at + il + sl).every((x, i) => x === (i ? 255 : 255 >> sl - 1 & 255))
    return { at, id: num(at, il), size: (b[at + il] & 0xff >> sl) * 256 ** (sl - 1) + num(at + il + 1, sl - 1), body: at + il + sl, unknown, num }
  }
  const kids = e => { const l = []; for (let p = e.body; p < e.body + e.size;) { const k = el(p); l.push(k); p = k.body + k.size; assert.ok(p <= e.body + e.size) } return l }
  const seg = el(el(0).body + el(0).size), top = []
  assert.equal(seg.id, 0x18538067)
  for (let p = seg.body; p < b.length;) { const e = el(p); top.push(e); p = [0x1f43b675, 0xa0].includes(e.id) ? e.body : e.body + e.size; assert.ok(p <= b.length, 'elemento tagliato') }
  const val = e => e.num(e.body, e.size), find = (l, id) => l.find(e => e.id === id)
  const info = find(top, 0x1549a966), dur = find(kids(info), 0x4489), cues = find(top, 0x1c53bb6b), seek = find(top, 0x114d9b74)
  return {
    duration: dur && Buffer.from(b).readDoubleBE(dur.body),
    seek: seek && kids(seek).map(s => { const [id, pos] = kids(s).map(val); return [id, el(seg.body + pos).id] }),
    cues: cues && kids(cues).map(c => { const [t, p] = kids(c), [track, at] = kids(p).map(val); return [val(t), track, el(seg.body + at).id, el(el(seg.body + at).body).num(el(el(seg.body + at).body).body, 3)] }),
    blocks: top.filter(e => e.id === 0xa3).length,
  }
}
let names = 0
async function record(bytes, sizes, ext = 'webm', close = true) {
  const name = `djtographikz-2026-12-26T00-00-${String(names++).padStart(5, '0')}.${ext}`
  const id = await handlers['rec:open'](null, name)
  for (let at = 0, i = 0; at < bytes.length; i++) { const n = sizes[i % sizes.length]; await handlers['rec:chunk'](null, id, bytes.slice(at, at + n).buffer); at += n }
  if (close) await handlers['rec:close'](null, id)
  return new Uint8Array(readFileSync(join(T, name)))
}

const whole = await record(STREAM, [STREAM.length])
assert.deepEqual(read(whole), {
  duration: 70500,
  seek: [[0x1549a966, 0x1549a966], [0x1654ae6b, 0x1654ae6b], [0x1c53bb6b, 0x1c53bb6b]],
  cues: [[5, 2, 0x1f43b675, 0], [3000, 2, 0x1f43b675, 3000], [70000, 2, 0x1f43b675, 70000]],
  blocks: 7,
})
for (const sizes of [[1], [2, 3], [7], [64, 1, 13], [HEAD.length], [HEAD.length + 3], [500]]) assert.deepEqual(await record(STREAM, sizes), whole, `pezzi da ${sizes}`)
assert.deepEqual(finishWebm([STREAM.slice(0, 100), STREAM.slice(100)]), whole, 'il reel, in RAM')

// a crash: nothing filled in, and still a file whose every byte reads
const cut = read(await record(STREAM, [97], 'webm', false))
assert.deepEqual([cut.duration, cut.cues, cut.blocks], [undefined, undefined, 7])
// half a block at the end: an index there would be read as its picture
const half = await record(STREAM.slice(0, -150), [97])
assert.equal(half.length, STREAM.length - 150 + 72 + 11 + 7)   // the room, and the size of Info on 8 bytes
// not ours to touch
const junk = Uint8Array.from({ length: 5000 }, (_, i) => i * 7 % 256)
assert.deepEqual(await record(junk, [333]), junk)
assert.deepEqual(finishWebm([junk]), junk)
assert.deepEqual(await record(STREAM, [97], 'mp4'), STREAM, 'un MP4 non si tocca')
const known = STREAM.slice(); known.set([1, 0, 0, 0, 0, 0, 9, 9], HEAD.length - E(0x1549a966, E(0x2ad7b1, be(1e6, 3)), E(0x4d80, [...Buffer.from('Chrome')])).length - E(0x1654ae6b, E(0xae, E(0xd7, [1]), E(0x83, [2])), E(0xae, E(0xd7, [2]), E(0x83, [1]))).length - 8)
assert.deepEqual(await record(known, [97]), known, 'gia\' finito da altri')

// an hour, one cluster every 3 s: the chunks are not held in RAM
{ const w = new WebmIndexer(); w.push(Uint8Array.from(HEAD)); const pic = new Uint8Array(1.5e6)
  const t0 = performance.now()
  for (let s = 0; s < 3600; s += 3) { w.push(Uint8Array.from([...cluster(s * 1000), 0xa3, 0x10, ...be(pic.length + 4, 3), 0x82, 0, 0, 0x80])); w.push(pic) }
  const end = w.finish()
  assert.ok(end.tail.length > 1200 * 20 && end.tail.length < 1200 * 60)
  assert.ok(performance.now() - t0 < 10_000) }
assert.deepEqual(logged, [])
console.log('OK: durata, indice, pezzi tagliati ovunque, file di un crash, flussi estranei intatti')

#!/usr/bin/env node
/** GIF export: struttura del file + round-trip con il decoder (gifuct-js, lo stesso di GifDecoder).  node scripts/check-gif.mjs */
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import assert from 'node:assert/strict'
import { parseGIF, decompressFrames } from 'gifuct-js'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const out = await build({ entryPoints: [join(REPO, 'src/renderer/gifEncoder.ts')], bundle: true, format: 'esm', write: false, platform: 'neutral' })
const { encodeGif, buildPalette, gifTiming, barsSeconds } =
  await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))

const check = async (name, fn) => { await fn(); console.log('  ok', name) }
const W = 48, H = 32
// synthetic frames: moving coloured bar over a gradient; noise forces LZW table resets
const mk = (t, noise = 0) => {
  const d = new Uint8ClampedArray(W * H * 4)
  let s = 12345 + t
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = (y * W + x) * 4
    const bar = Math.abs(x - t * 6) < 4
    d[p] = bar ? 255 : x * 5; d[p + 1] = bar ? 40 : y * 7; d[p + 2] = bar ? 0 : 128
    if (noise) { s = (s * 1103515245 + 12345) & 0x7fffffff; d[p] ^= s & 255; d[p + 1] ^= (s >> 8) & 255; d[p + 2] ^= (s >> 16) & 255 }
    d[p + 3] = 255
  }
  return { data: d }
}

await check('struttura: GIF89a, NETSCAPE2.0, trailer, dimensioni, frame', async () => {
  const g = await encodeGif([0, 1, 2, 3].map(t => mk(t)), { width: W, height: H, delayCs: 7 })
  assert.equal(Buffer.from(g.subarray(0, 6)).toString(), 'GIF89a')
  assert.equal(g.at(-1), 0x3b)
  assert.ok(Buffer.from(g).includes('NETSCAPE2.0'))
  assert.equal(g[6] | (g[7] << 8), W)
  assert.equal(g[8] | (g[9] << 8), H)
  assert.ok(g[10] & 0x80, 'global colour table presente')
  assert.equal(parseGIF(g.buffer).frames.filter(f => f.image).length, 4)
})

await check('round-trip: frame, dimensioni, ritardo e colori ritrovati', async () => {
  const g = await encodeGif([0, 1, 2, 3, 4].map(t => mk(t)), { width: W, height: H, delayCs: 7 })
  const gif = parseGIF(g.buffer)
  assert.equal(gif.lsd.width, W)
  assert.equal(gif.lsd.height, H)
  const dec = decompressFrames(gif, true)
  assert.equal(dec.length, 5)
  for (const f of dec) assert.equal(f.delay, 70)
  const px = (f, x, y) => { const i = (y * W + x) * 4; return [...f.patch.slice(i, i + 3)] }
  const [r, gg, b] = px(dec[0], 1, 5)
  assert.ok(r > 200 && gg < 90 && b < 40, `barra rossa, trovato ${[r, gg, b]}`)
  const e = px(dec[0], 40, 10)
  const ex = [200, 70, 128]
  assert.ok(e.every((v, i) => Math.abs(v - ex[i]) < 24), `gradiente, trovato ${e}`)
})

await check('LZW: rumore (tabella piena, piu clear) e lunghezze limite decodificano', async () => {
  const g = await encodeGif([mk(0, 1), mk(1, 1)], { width: W, height: H, delayCs: 5, dither: true })
  const dec = decompressFrames(parseGIF(g.buffer), true)
  assert.equal(dec.length, 2)
  assert.equal(dec[0].patch.length, W * H * 4)
  for (const n of [1, 2, 3, 255, 256, 257, 258, 500, 4000, 9000, 20000]) {
    const one = { data: new Uint8ClampedArray(n * 4) }
    for (let i = 0; i < n; i++) one.data.set([((i * 7 + (i >> 3)) & 255) & 0xf8, 0, 0, 255], i * 4)
    const gg = await encodeGif([one], { width: n, height: 1, delayCs: 5 })
    const d = decompressFrames(parseGIF(gg.buffer), false)
    assert.equal(d[0].pixels.length, n, `n=${n}`)
    // stessi indici a ogni pixel: il pixel i e il pixel j con lo stesso colore devono avere lo stesso indice
    const seen = new Map()
    for (let i = 0; i < n; i++) {
      const c = one.data[i * 4]
      if (seen.has(c)) assert.equal(d[0].pixels[i], seen.get(c), `n=${n} i=${i}`)
      else seen.set(c, d[0].pixels[i])
    }
  }
})

await check('palette: al massimo 256 colori, un solo colore resta uno', () => {
  assert.ok(buildPalette([mk(0, 1)]).length / 3 <= 256)
  assert.equal(buildPalette([{ data: new Uint8ClampedArray(16 * 4).fill(255) }]).length / 3, 1)
})

await check('tempi: fps, ritardo, battute', () => {
  assert.equal(gifTiming(5, 15).frames, 75)
  assert.equal(barsSeconds(2, 120), 4)
  assert.equal(barsSeconds(1, 128), 1.875)
})

await check('tempi: la GIF dura quanto la cattura, non il 5% in più', async () => {
  const px = { data: new Uint8ClampedArray(4).fill(255) }
  for (const s of [3, 5, 8, barsSeconds(2, 142), barsSeconds(2, 174), barsSeconds(1, 70)]) {
    const { frames, delayCs } = gifTiming(s, 15)
    const g = await encodeGif(Array(frames).fill(px), { width: 1, height: 1, delayCs })
    const delays = decompressFrames(parseGIF(g.buffer), false).map(f => f.delay / 10)
    assert.equal(delays.reduce((a, b) => a + b), Math.round(s * 100), `${s.toFixed(3)} s`)
    assert.ok(delays.every(d => d === 6 || d === 7), `ritardi ${[...new Set(delays)]}`)
  }
})

const dec = await build({ entryPoints: [join(REPO, 'src/engine/GifDecoder.ts')], bundle: true, format: 'esm', write: false, platform: 'node' })
const { gifFramesToDecode, GifDecoder } = await import('data:text/javascript;base64,' + Buffer.from(dec.outputFiles[0].text).toString('base64'))

await check('una GIF troncata prima del primo frame e\' un errore, non un overlay 0x0', async () => {
  const whole = await encodeGif([mk(0)], { width: W, height: H, delayCs: 7 })
  assert.equal(gifFramesToDecode(parseGIF(whole.slice().buffer)).length, 1)
  // header, logical screen 10x10, trailer: 14 bytes
  const empty = Uint8Array.from([...Buffer.from('GIF89a'), 10, 0, 10, 0, 0, 0, 0, 0x3b])
  assert.throws(() => gifFramesToDecode(parseGIF(empty.buffer)), /GIF senza frame leggibili/)
  await assert.rejects(new GifDecoder().decode('data:image/gif;base64,' + Buffer.from(empty).toString('base64')), /GIF senza frame leggibili/)
})

await check('ritardo di 1 cs: 100 ms come nei browser, da 2 cs in su resta quello dichiarato', async () => {
  const ctx = { putImageData() {}, drawImage() {}, clearRect() {}, getImageData: () => ({}) }
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) }
  globalThis.ImageData = class {}
  for (const [cs, ms] of [[1, 100], [2, 20], [7, 70]]) {
    const d = new GifDecoder()
    // the encoder writes 2 cs at least: the delay is patched in the graphic control extension
    const g = Buffer.from(await encodeGif([mk(0), mk(1)], { width: W, height: H, delayCs: 200 }))
    for (let i = 0; (i = g.indexOf('21f904', i, 'hex')) >= 0; i += 8) g.writeUInt16LE(cs, i + 4)
    await d.decode('data:image/gif;base64,' + g.toString('base64'))
    assert.deepEqual(d.frames.map(f => f.delay), [ms, ms], cs + ' cs')
  }
})

// The decoder yields, so messages reach the output window in the middle of a
// decode. The real output-main, with an Engine whose images land on command.
const om = await build({
  entryPoints: [join(REPO, 'src/renderer/output-main.ts')], bundle: true, format: 'esm', write: false, platform: 'neutral',
  plugins: [{
    name: 'engine', setup(b) {
      b.onResolve({ filter: /^@engine\/Engine$/ }, () => ({ path: 'engine', namespace: 'stub' }))
      b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const Engine = globalThis.FakeEngine' }))
    },
  }],
})
const list = [], started = [], land = {}, on = {}
const put = id => { const o = { id }; list.push(o); return o }
const slow = id => { started.push(id); return new Promise((ok, ko) => { land[id] = err => err ? ko(new Error('rotta')) : ok(put(id)) }) }
globalThis.FakeEngine = class {
  start() {}
  addOverlay(_n, _d, id) { return slow(id) }
  addVideoOverlay(_n, _s, id) { return slow(id) }
  addTextOverlay(_t, _s, id) { return put(id) }
  getOverlays() { return list }
  updateOverlay(id, u) { const o = list.find(x => x.id === id); if (o) Object.assign(o, u) }
  removeOverlay(id) { const i = list.findIndex(x => x.id === id); if (i >= 0) list.splice(i, 1) }
}
globalThis.window = { addEventListener() {}, api: Object.fromEntries(['EngineState', 'AudioData', 'OverlayAdd', 'OverlayRemove', 'OverlayUpdate', 'OutputSlice', 'OutputResolution'].map(k => ['on' + k, cb => { on[k] = cb }])) }
globalThis.document = { getElementById: () => null }
const realInterval = globalThis.setInterval
globalThis.setInterval = () => 0
await import('data:text/javascript;base64,' + Buffer.from(om.outputFiles[0].text).toString('base64'))
globalThis.setInterval = realInterval

const settle = () => new Promise(r => setTimeout(r, 0))
const add = (id, kind, extra) => on.OverlayAdd({ id, name: id, scale: 0.3, opacity: 1, ...(kind ? { source: { kind, text: id } } : { dataUrl: 'x' }), ...extra })
const ids = () => list.map(o => o.id).join()

await check('uscita: un update arrivato durante la decodifica non va perso', async () => {
  add('gif'); await settle()
  on.OverlayUpdate('gif', { scale: 0.9 })
  on.OverlayUpdate('gif', { offsetX: 0.5 })
  land.gif(); await settle()
  assert.deepEqual([list[0].scale, list[0].offsetX, list[0].opacity], [0.9, 0.5, 1])
  on.OverlayUpdate('gif', { scale: 0.2 })
  assert.equal(list[0].scale, 0.2)
  on.OverlayRemove('gif')
})

await check('uscita: fusione, sopra gli effetti e BLACK arrivano col replay; senza, i predefiniti', async () => {
  const of = () => list.map(({ blend, clean, overBlack, fade }) => [blend, clean, overBlack, fade])
  add('t', 'text', { blend: 'screen', clean: true, overBlack: true, fade: 0.5 }); add('u', 'text'); await settle()
  assert.deepEqual(of(), [['screen', true, true, 0.5], ['mix', false, false, 1]])
  on.OverlayRemove('t'); on.OverlayRemove('u')
})

await check('uscita: GIF, poi PNG e testo: l\'ordine resta quello della console', async () => {
  add('gif'); add('png'); add('testo', 'text'); await settle()
  assert.equal(ids(), '')
  land.gif(); await settle()
  land.png(); await settle()
  assert.equal(ids(), 'gif,png,testo')
  for (const id of ['gif', 'png', 'testo']) on.OverlayRemove(id)
})

await check('uscita: tolta o sostituita durante la decodifica, un file rotto, una webcam lenta', async () => {
  started.length = 0
  add('a'); add('b'); add('c'); await settle()
  on.OverlayRemove('a')
  on.OverlayRemove('b')
  land.a(); await settle()
  assert.deepEqual(started, ['a', 'c'], 'b tolta prima del suo turno: non si decodifica')
  assert.equal(ids(), '')
  add('c', 'text'); add('d', 'text')       // c sostituita mentre si decodifica
  land.c(); await settle()
  assert.equal(ids(), 'c,d')
  assert.equal(list[0].scale, 0.3)
  const err = console.error
  console.error = () => {}
  add('rotta'); add('e', 'text'); await settle()
  land.rotta(true); await settle()
  console.error = err
  assert.equal(ids(), 'c,d,e')
  add('cam', 'webcam'); add('f', 'text'); await settle()
  assert.equal(ids(), 'c,d,e,f', 'la webcam che si apre piano non ferma le altre')
})

await check('uscita: un video lento resta sotto il logo e il testo aggiunti dopo', async () => {
  list.length = 0
  add('clip', 'video'); add('logo'); add('scritta', 'text'); await settle()
  land.logo(); await settle()
  assert.equal(ids(), 'logo,scritta')
  land.clip(); await settle()
  assert.equal(ids(), 'clip,logo,scritta')
})

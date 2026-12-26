#!/usr/bin/env node
/**
 * Pixel map (I6) without a panel: the cut into universes and the sACN bytes.
 * A pixel split across two universes, or a wrong length field, is a LED wall
 * that shows garbage with every counter in the app looking fine.
 *
 *     node scripts/check-pixelmap.mjs
 */
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import assert from 'node:assert/strict'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const load = async (entry, platform = 'neutral') => {
  const out = await build({ entryPoints: [join(REPO, entry)], bundle: true, format: 'esm', write: false, platform })
  return import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))
}
const { packUniverses, universesFor, sanitizePixelMap, movedUniverse, PIXELS_PER_UNIVERSE } = await load('src/renderer/pixelmap.ts')
const { sacnPacket, sacnMulticast, CID } = await load('src/main/sacn.ts', 'node')

let checks = 0
const check = (name, fn) => { fn(); checks++; console.log('  ok', name) }

/** a readback where pixel (x, y from the top) is r = x, g = y, b = 7 */
function frame(cols, rows) {
  const rgba = new Uint8Array(cols * rows * 4)
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const glRow = rows - 1 - y
    const o = (glRow * cols + x) * 4
    rgba[o] = x; rgba[o + 1] = y; rgba[o + 2] = 7; rgba[o + 3] = 255
  }
  return rgba
}

check('un pannello piccolo sta in un universo, in alto a sinistra per primo', () => {
  const out = packUniverses(frame(10, 2), { cols: 10, rows: 2, universe: 3, snake: false })
  assert.equal(out.length, 1)
  assert.equal(out[0].universe, 3)
  assert.equal(out[0].values.length, 60)
  assert.ok(out[0].values instanceof Uint8Array, 'bytes, not JS numbers: one copy over IPC')
  assert.deepEqual(Array.from(out[0].values.slice(0, 3)), [0, 0, 7])        // (0,0)
  assert.deepEqual(Array.from(out[0].values.slice(27, 30)), [9, 0, 7])      // (9,0): end of the first row
  assert.deepEqual(Array.from(out[0].values.slice(30, 33)), [0, 1, 7])      // (0,1): the second row starts at the left
})

check('ogni universo ha i suoi byte: il ponte clona il buffer dietro ogni vista', () => {
  for (const u of packUniverses(frame(200, 1), { cols: 200, rows: 1, universe: 1, snake: false })) assert.equal(u.values.buffer.byteLength, u.values.length)
})

check('170 pixel per universo, il 171esimo apre il successivo', () => {
  const cols = 200, rows = 1
  assert.equal(universesFor(cols, rows), 2)
  const out = packUniverses(frame(cols, rows), { cols, rows, universe: 1, snake: false })
  assert.equal(out.length, 2)
  assert.equal(out[0].values.length, PIXELS_PER_UNIVERSE * 3)
  assert.equal(out[1].universe, 2)
  assert.equal(out[1].values.length, 30 * 3)
  assert.equal(out[1].values[0], 170)                            // first pixel of universe 2 is x = 170
})

check('la serpentina inverte le righe dispari', () => {
  const out = packUniverses(frame(4, 2), { cols: 4, rows: 2, universe: 0, snake: true })
  const v = out[0].values
  assert.deepEqual([v[0], v[3], v[6], v[9]], [0, 1, 2, 3])        // row 0 left to right
  assert.deepEqual([v[12], v[15], v[18], v[21]], [3, 2, 1, 0])    // row 1 right to left
})

check('il pacchetto sACN ha le lunghezze, il vettore, il CID e lo start code al posto giusto', () => {
  const data = new Uint8Array(510).fill(0).map((_, i) => i & 255)
  const pkt = sacnPacket(5, data, 9)
  assert.equal(pkt.length, 636)
  assert.equal(pkt.readUInt16BE(0), 0x10)
  assert.equal(pkt.toString('ascii', 4, 13), 'ASC-E1.17')
  assert.equal(pkt.readUInt16BE(16), 0x7000 | (636 - 16))
  assert.equal(pkt.readUInt32BE(18), 4)
  assert.ok(CID.equals(pkt.subarray(22, 38)))
  assert.equal(pkt.readUInt16BE(38), 0x7000 | (636 - 38))
  assert.equal(pkt.readUInt32BE(40), 2)
  assert.equal(pkt.toString('utf8', 44, 44 + 12), 'DJtoGraphikz')
  assert.equal(pkt[108], 100)                                   // priority
  assert.equal(pkt[111], 9)                                     // sequence
  assert.equal(pkt.readUInt16BE(113), 5)                        // universe
  assert.equal(pkt.readUInt16BE(115), 0x7000 | (636 - 115))
  assert.equal(pkt[117], 2); assert.equal(pkt[118], 0xa1)
  assert.equal(pkt.readUInt16BE(123), 511)                      // start code + 510 slots
  assert.equal(pkt[125], 0)                                     // DMX start code
  assert.equal(pkt[126 + 200], 200)
  assert.equal(sacnMulticast(5), '239.255.0.5')
  assert.equal(sacnMulticast(300), '239.255.1.44')
})

check('una configurazione sporca torna sana', () => {
  const c = sanitizePixelMap({ cols: 0, rows: 99999, fps: 'x', protocol: 'nope', universe: -3 })
  assert.deepEqual([c.cols, c.rows, c.fps, c.protocol, c.universe], [1, 1024, 30, 'sacn', 1])
})

check('sACN non ha l\'universo 0 (E1.31: 1..63999), ArtNet si\'', () => {
  assert.equal(sanitizePixelMap({ protocol: 'sacn', universe: 0 }).universe, 1)
  assert.equal(sanitizePixelMap({ protocol: 'artnet', universe: 0 }).universe, 0)
  // un profilo salvato in ArtNet sull'universo 0 e poi passato a sACN
  assert.equal(sanitizePixelMap({ ...sanitizePixelMap({ protocol: 'artnet', universe: 0 }), protocol: 'sacn' }).universe, 1)
})

check('un universo salvato e poi spostato viene detto, uno rimasto dov\'era no', () => {
  const moved = raw => movedUniverse(raw, sanitizePixelMap(raw))
  assert.equal(moved({ protocol: 'sacn', universe: 0 }), 0)
  assert.equal(moved({ protocol: 'artnet', universe: 40000 }), 40000)
  assert.equal(moved({ protocol: 'artnet', universe: 0 }), null)
  assert.equal(moved({ protocol: 'sacn', universe: 7 }), null)
  // mai salvato, o salvato senza universo: niente da dire
  assert.equal(moved(undefined), null)
  assert.equal(moved({ protocol: 'sacn' }), null)
  // dopo il salvataggio della versione spostata non lo ripete
  assert.equal(moved(sanitizePixelMap({ protocol: 'sacn', universe: 0 })), null)
})

check('ArtNet indirizza 15 bit: universo 40000 non esce come 7232, e il pannello sta sotto il massimo', () => {
  assert.equal(sanitizePixelMap({ protocol: 'artnet', universe: 40000 }).universe, 32767 - universesFor(32, 8) + 1)
  assert.equal(sanitizePixelMap({ protocol: 'sacn', universe: 40000 }).universe, 40000)
  // 200x1 = 2 universi: dal 63999 non si puo' partire, dal 63998 si'
  assert.equal(sanitizePixelMap({ protocol: 'sacn', cols: 200, rows: 1, universe: 63999 }).universe, 63998)
})

// ---- the sender itself: the real hook, on a fake engine and a fake bridge ----
const hook = await build({
  entryPoints: [join(REPO, 'src/renderer/useDmxOutput.ts')], bundle: true, format: 'esm', write: false, platform: 'neutral', logLevel: 'silent',
  plugins: [{ name: 'stub', setup(b) {
    b.onResolve({ filter: /^react(\/jsx-runtime)?$|Toasts\/Toasts$/ }, a => ({ path: a.path, namespace: 'stub' }))
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const useEffect = fn => { fn() }, pushToast = () => {}' }))
  } }],
})
const store = new Map(), bus = new EventTarget(), sent = []
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => { store.set(k, v) }, removeItem: k => { store.delete(k) } }
globalThis.window = Object.assign(bus, { localStorage, api: { sendDmxFrame: f => sent.push(structuredClone(f)), sendPixelMap: f => sent.push(structuredClone(f)) } })
const { useDmxOutput, saveDmxConfig, DMX_DEFAULTS } = await import('data:text/javascript;base64,' + Buffer.from(hook.outputFiles[0].text).toString('base64'))
let tick
useDmxOutput({
  isFlashLimit: () => true, onAudioFrame: fn => { tick = () => fn(true); return () => {} }, getCurrentColors: () => ['#ffffff'],
  getAudioLevels: () => ({ bass: 1, energy: 1, beatPulse: 1 }), setPixelMap() {}, onPixelFrame: null,
})
/** what one config change sends */
const after = cfg => { sent.length = 0; saveDmxConfig(cfg); return sent.slice() }
const dark = v => v.every(x => x === 0)
const PAR = { ...DMX_DEFAULTS, enabled: true, baseChannel: 101, fixtures: 8 }

check('PAR: spegnere azzera tutti i canali scritti, non i primi 64', () => {
  assert.deepEqual(after({ ...PAR, enabled: false }), [])           // never lit: not our universe to clear
  after(PAR); tick()
  const lit = sent.at(-1)
  assert.equal(lit.values.length, 132); assert.equal(lit.values[131], 255)
  const [z, ...rest] = after({ ...PAR, enabled: false })
  assert.equal(rest.length, 0); assert.equal(z.values.length, 132); assert.ok(dark(z.values))
})

check('PAR: cambiare universo, nodo o interfaccia, o accorciare il rig, spegne quelli di prima', () => {
  for (const patch of [{ universe: 3 }, { host: '10.0.0.9' }, { iface: 'en7' }, { fixtures: 4 }, { hasDimmer: false }, { baseChannel: 1 }]) {
    after(PAR); tick()
    const [z, ...rest] = after({ ...PAR, ...patch })
    assert.ok(z && rest.length === 0, JSON.stringify(patch))
    assert.deepEqual([z.host, z.universe, z.iface, z.values.length, dark(z.values)], ['', 0, '', 132, true])
  }
  after(PAR); tick()
  // a longer rig, or another source for the dimmer: the next frame covers it all, no dark flash
  assert.deepEqual(after({ ...PAR, fixtures: 9 }), []); tick()
  assert.deepEqual(after({ ...PAR, fixtures: 9, dimmerSource: 'full' }), [])
  after({ ...PAR, enabled: false })
})

check('pixel map: spenta, spostata o rimpicciolita manda un frame nero a dove trasmetteva', () => {
  const pm = { ...DMX_DEFAULTS.pixelMap, enabled: true, cols: 200, rows: 1, universe: 5, host: '10.0.0.7' }
  const cfg = p => ({ ...DMX_DEFAULTS, pixelMap: { ...pm, ...p } })
  for (const patch of [{ enabled: false }, { universe: 9 }, { host: '' }, { protocol: 'artnet' }, { cols: 100 }]) {
    assert.deepEqual(after(cfg({})).filter(m => m.host === '10.0.0.7' && m.frames.some(f => !dark(f.values))), [])
    const [z, ...rest] = after(cfg(patch))
    assert.ok(z && rest.length === 0, JSON.stringify(patch))
    assert.deepEqual([z.host, z.protocol, z.frames.map(f => f.universe), z.frames.every(f => dark(f.values))], ['10.0.0.7', 'sacn', [5, 6], true])
  }
  after(cfg({}))
  assert.deepEqual(after(cfg({ fps: 50, snake: true })), [])
})

console.log(`\n${checks} controlli passati`)

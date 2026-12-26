#!/usr/bin/env node
/**
 * The bytes the PARs receive. A rig that worked before the spacing and the
 * white channel must get the very same packet; one with 7 or 8 channels per
 * fixture must find each value at its address and zeros in between.
 *
 *     node scripts/check-dmxframe.mjs
 */
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import assert from 'node:assert/strict'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const load = async (file, plugins = []) => {
  const out = await build({
    entryPoints: [join(REPO, file)], bundle: true, format: 'esm', write: false, platform: 'neutral',
    tsconfig: join(REPO, 'tsconfig.web.json'), plugins,
  })
  return import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))
}
const { fillFixtures, fittingFixtures, fixtureStride, rigSize, usedChannels } = await load('src/renderer/dmxFrame.ts')
const { useDmxOutput, loadDmxConfig, saveDmxConfig, DMX_DEFAULTS } = await load('src/renderer/useDmxOutput.ts', [{ name: 'stub', setup(b) {
  b.onResolve({ filter: /^react(\/jsx-runtime)?$|Toasts\/Toasts$/ }, a => ({ path: a.path, namespace: 'stub' }))
  b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const useEffect = fn => { fn() }, pushToast = () => {}' }))
} }])

let checks = 0
const check = (name, fn) => { fn(); checks++; console.log('  ok', name) }

const rig = (over = {}) => ({ ...DMX_DEFAULTS, ...over })
const frame = (c, rgb, level) => {
  const v = new Uint8Array(rigSize(c)).fill(99)   // the sender reuses the buffer: leftovers must go
  fillFixtures(v, c, rgb, level)
  return [...v]
}

/** The fill as it was in v0.99.1, level as an input. */
function before(c, [r, g, b], level) {
  const chPerFixture = c.hasDimmer ? 4 : 3
  const values = new Uint8Array(Math.min(512, Math.max(2, c.baseChannel - 1 + c.fixtures * chPerFixture)))
  for (let f = 0; f < c.fixtures; f++) {
    let ch = c.baseChannel - 1 + f * chPerFixture
    if (ch + chPerFixture > 512) break
    if (c.hasDimmer) {
      values[ch++] = Math.round(level * 255)
      values[ch++] = r; values[ch++] = g; values[ch++] = b
    } else {
      values[ch++] = Math.round(r * level)
      values[ch++] = Math.round(g * level)
      values[ch++] = Math.round(b * level)
    }
  }
  return values
}

check('senza le opzioni nuove i byte sono quelli di prima', () => {
  for (let fixtures = 1; fixtures <= 128; fixtures++)
    for (const baseChannel of [1, 2, 17, 100, 129, 257, 385, 500, 508, 509])
      for (const hasDimmer of [true, false])
        for (const level of [0, 0.004, 0.37, 0.5, 1]) {
          const c = rig({ fixtures, baseChannel, hasDimmer }), v = new Uint8Array(rigSize(c)).fill(99)
          fillFixtures(v, c, [255, 128, 3], level)
          assert.ok(Buffer.from(v).equals(Buffer.from(before(c, [255, 128, 3], level))), JSON.stringify({ fixtures, baseChannel, hasDimmer, level }))
          assert.equal(fittingFixtures(c), Math.floor((513 - baseChannel) / (hasDimmer ? 4 : 3)))
        }
})

check('con 7 e 8 canali per faro ogni valore è al suo indirizzo, zeri in mezzo', () => {
  assert.deepEqual(frame(rig({ fixtures: 3, baseChannel: 3, stride: 7 }), [10, 20, 30], 1),
    [0, 0, 255, 10, 20, 30, 0, 0, 0, 255, 10, 20, 30, 0, 0, 0, 255, 10, 20, 30])
  assert.deepEqual(frame(rig({ fixtures: 2, stride: 8, hasDimmer: false }), [10, 20, 30], 0.5),
    [5, 10, 15, 0, 0, 0, 0, 0, 5, 10, 15])
})

check('RGBW: il bianco prende la parte comune ai tre colori', () => {
  const dim = rig({ fixtures: 1, white: true }), bare = rig({ fixtures: 1, white: true, hasDimmer: false })
  assert.deepEqual(frame(dim, [255, 255, 255], 0.5), [128, 0, 0, 0, 255])
  assert.deepEqual(frame(dim, [255, 0, 0], 1), [255, 255, 0, 0, 0])
  assert.deepEqual(frame(dim, [200, 100, 50], 1), [255, 150, 50, 0, 50])
  assert.deepEqual(frame(bare, [255, 255, 255], 0.5), [0, 0, 0, 128])
  assert.deepEqual(frame(bare, [200, 100, 50], 0.5), [75, 25, 0, 25])
  assert.deepEqual(frame(rig({ fixtures: 2, white: true, stride: 8 }), [200, 100, 50], 1),
    [255, 150, 50, 0, 50, 0, 0, 0, 255, 150, 50, 0, 50])
})

check('un faro entra solo se i suoi canali usati stanno entro il 512', () => {
  // the 64th starts at 505: its spare channel ends the universe; the 65th is out
  const full = rig({ fixtures: 65, stride: 8 })
  assert.equal(fittingFixtures(full), 64)
  assert.deepEqual(frame(full, [1, 2, 3], 1).slice(504), [255, 1, 2, 3, 0, 0, 0, 0])
  // spare channels past the 512 do not matter, used ones do
  const edge = rig({ fixtures: 2, stride: 8, baseChannel: 501 })
  assert.equal(fittingFixtures(edge), 2)
  assert.deepEqual(frame(edge, [1, 2, 3], 1).slice(500), [255, 1, 2, 3, 0, 0, 0, 0, 255, 1, 2, 3])
  const over = { ...edge, baseChannel: 502 }
  assert.equal(fittingFixtures(over), 1)
  assert.deepEqual(frame(over, [1, 2, 3], 1).slice(501), [255, 1, 2, 3, 0, 0, 0, 0, 0, 0, 0])
  const none = rig({ white: true, baseChannel: 509 })
  assert.equal(fittingFixtures(none), 0)
  assert.ok(frame(none, [1, 2, 3], 1).every(b => b === 0))
})

const store = {}
globalThis.localStorage = { getItem: k => store[k] ?? null, setItem(k, v) { store[k] = v }, removeItem(k) { delete store[k] } }
const saved = dmx => { store['djtographikz-dmx'] = JSON.stringify(dmx); return loadDmxConfig() }

check('valori salvati rovinati, troppo piccoli o assenti: automatico', () => {
  for (const stride of [undefined, null, -1, 65, 7.5, '8', 'ciao', {}, true])
    assert.equal(saved({ stride }).stride, 0, String(stride))
  for (const stride of [0, 7, 64]) assert.equal(saved({ stride }).stride, stride)
  for (const white of [undefined, null, 1, 'true', false]) assert.equal(saved({ white }).white, false)
  assert.equal(saved({ white: true }).white, true)
  assert.deepEqual(saved({ fixtures: 6 }), rig({ fixtures: 6 }))
  const small = rig({ stride: 4, white: true })
  assert.equal(usedChannels(small), 5)
  assert.equal(fixtureStride(small), 5)
  assert.deepEqual(frame(small, [9, 8, 7], 1), frame({ ...small, stride: 0 }, [9, 8, 7], 1))
})

check('il trasmettitore usa distanza e bianco, e spegne i canali lasciati fuori', () => {
  const sent = []
  let tick
  globalThis.window = Object.assign(new EventTarget(), { localStorage, api: { sendDmxFrame: f => sent.push([...f.values]) } })
  const cfg = saved({ enabled: true, fixtures: 2, stride: 7, white: true, dimmerSource: 'full' })
  useDmxOutput({
    onAudioFrame: fn => { tick = fn; return () => {} }, getCurrentColors: () => ['#c86432'], isFlashLimit: () => false,
    getAudioLevels: () => ({ bass: 0, energy: 0, beatPulse: 0 }), setPixelMap() {}, onPixelFrame: null,
  })
  tick(true)
  assert.deepEqual(sent.pop(), [255, 150, 50, 0, 50, 0, 0, 255, 150, 50, 0, 50])
  saveDmxConfig({ ...cfg, stride: 0 })
  assert.deepEqual(sent.pop(), Array(12).fill(0))
  tick(true)
  assert.deepEqual(sent.pop(), [255, 150, 50, 0, 50, 255, 150, 50, 0, 50])
})

console.log(`\n${checks} controlli passati`)

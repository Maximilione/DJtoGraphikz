#!/usr/bin/env node
/**
 * effectParams arrive from files somebody else wrote (presets, setlists,
 * plugins, a settings snapshot edited by hand). One entry without `source`
 * used to throw inside the frame, freeze both windows and — already saved —
 * freeze them again at every start. The sanitizer is the one door.
 *
 *     node scripts/check-effectparams.mjs
 */
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import assert from 'node:assert/strict'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const out = await build({
  entryPoints: [join(REPO, 'src/engine/EffectParams.ts')],
  bundle: true, format: 'esm', write: false, platform: 'neutral',
})
const { sanitizeEffectParams, presetShapeOk, AUDIO_SOURCES, COMMON_PARAMS, EFFECT_PARAMS } =
  await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))

let checks = 0
const check = (name, fn) => { fn(); checks++; console.log('  ok', name) }

// pulsar.sim.frag saturates at `flow * 2.857 = 1`; the slider ran on to 1.5
check('Flusso di Pulsar: tutta la corsa muove, il mapping salvato col vecchio range vale ancora', () => {
  const def = EFFECT_PARAMS.pulsar.find(d => d.key === 'flow')
  const k = +readFileSync(join(REPO, 'src/engine/shaders/pulsar.sim.frag'), 'utf8').match(/min\(1\.0, flow \* ([\d.]+)\)/)[1]
  assert.ok(def.max * k < 1.01, `da ${(1 / k).toFixed(2)} a ${def.max} il cursore non fa nulla`)
  const old = { pulsar: { flow: { value: 0.05, source: 'energy', depth: 0.3 } } }
  assert.equal(sanitizeEffectParams(old).pulsar.flow.depth, 1)
  assert.equal(old.pulsar.flow.depth, 0.3, 'l\'originale non si tocca')
  const own = { pulsar: { flow: { value: 0.1, source: 'bass', depth: 0.3 } } }
  assert.deepEqual(sanitizeEffectParams(own), own)
})

check('nessun effetto mostra due cursori con lo stesso nome', () => {
  for (const [id, own] of Object.entries(EFFECT_PARAMS)) {
    const labels = [...COMMON_PARAMS.filter(c => !own.some(d => d.key === c.key)), ...own].map(d => d.label)
    assert.equal(new Set(labels).size, labels.length, `${id}: ${labels}`)
  }
})

check('uno stato buono passa intatto, ma e\' una copia', () => {
  const good = { tunnel: { speed: { value: 1.5, source: 'bass', depth: -0.4, lfoRate: 8 }, twist: { value: 0, source: 'none', depth: 0.5 } } }
  const s = sanitizeEffectParams(good)
  assert.deepEqual(s, good)
  assert.notEqual(s.tunnel, good.tunnel)
  assert.notEqual(s.tunnel.speed, good.tunnel.speed)
})

check('cio\' che non e\' un oggetto diventa vuoto', () => {
  for (const raw of [null, undefined, 'x', 3, [], [{}]]) assert.deepEqual(sanitizeEffectParams(raw), {})
})

check('bucket non oggetto scartato, gli altri restano', () => {
  const s = sanitizeEffectParams({ tunnel: 'rotto', plasma: null, rings: [1], fire: { sparks: { value: 4, source: 'mid', depth: 1 } } })
  assert.deepEqual(Object.keys(s), ['fire'])
})

check('voce senza valore finito scartata', () => {
  const s = sanitizeEffectParams({ fx: { a: { source: 'bass', depth: 1 }, b: { value: NaN }, c: { value: '1' }, d: null, e: 7, f: { value: Infinity }, g: { value: 2 } } })
  assert.deepEqual(Object.keys(s.fx), ['g'])
})

check('source fuori lista → none, depth non finita → 0.5, depth e lfoRate nei limiti', () => {
  const s = sanitizeEffectParams({ fx: {
    a: { value: 1 },
    b: { value: 1, source: 42, depth: 'x' },
    c: { value: 1, source: 'constructor', depth: NaN },
    d: { value: 1, source: 'lfo-saw', depth: 9, lfoRate: 1e9 },
    e: { value: 1, source: 'beat', depth: -9, lfoRate: 'x' },
  } })
  for (const k of ['a', 'b', 'c']) assert.deepEqual(s.fx[k], { value: 1, source: 'none', depth: 0.5 })
  assert.deepEqual(s.fx.d, { value: 1, source: 'lfo-saw', depth: 1, lfoRate: 64 })
  assert.deepEqual(s.fx.e, { value: 1, source: 'beat', depth: -1 })
  for (const b of Object.values(s.fx)) assert.ok(AUDIO_SOURCES.includes(b.source))
})

check('__proto__ in un file non tocca i prototipi', () => {
  const s = sanitizeEffectParams(JSON.parse('{"__proto__":{"x":{"value":1}},"fx":{"__proto__":{"value":1},"a":{"value":1}}}'))
  assert.deepEqual(Object.keys(s), ['fx'])
  assert.deepEqual(Object.keys(s.fx), ['a'])
  assert.equal(Object.getPrototypeOf(s), Object.prototype)
  assert.equal({}.x, undefined)
})

check('forma del preset: post, colori, effectParams', () => {
  const ok = { name: 'a', effect: 'tunnel', post: [], colors: ['#000', '#111', '#222'] }
  assert.ok(presetShapeOk(ok))
  assert.ok(presetShapeOk({ ...ok, post: undefined }), 'un preset vecchio senza post resta valido')
  assert.ok(presetShapeOk({ ...ok, effectParams: { tunnel: {} } }))
  // the look bank: colours may be missing (the slot would be erased otherwise), never malformed
  assert.ok(!presetShapeOk({ effect: 'plasma' }))
  assert.ok(presetShapeOk({ effect: 'plasma' }, true))
  assert.ok(!presetShapeOk({ effect: 'plasma', colors: ['#000', 1, {}] }, true))
  assert.ok(!presetShapeOk({ effect: 'plasma', effectParams: 'x' }, true))
  for (const bad of [null, 'x', [], { ...ok, post: 'bloom' }, { ...ok, colors: ['#000', '#111'] }, { ...ok, colors: ['#000', 1, {}] },
    { ...ok, colors: 'rosso' }, { ...ok, effectParams: 'x' }, { ...ok, effectParams: [] }]) {
    assert.ok(!presetShapeOk(bad), JSON.stringify(bad))
  }
})

console.log(`\n${checks} controlli passati`)

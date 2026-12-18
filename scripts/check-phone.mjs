#!/usr/bin/env node
/**
 * Phone / OSC / MIDI commands: the pure part. Hostile input must never reach
 * the engine (NaN master = black projector, unknown id in the post chain).
 *
 *   node scripts/check-phone.mjs
 */
import { execFileSync } from 'child_process'
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import { createRequire } from 'module'
import assert from 'assert'

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = mkdtempSync(join(tmpdir(), 'djg-phone-'))
const bundle = join(out, 'phoneCmd.cjs')
execFileSync('npx', ['esbuild', join(REPO, 'src/renderer/phoneCmd.ts'),
  '--bundle', '--format=cjs', '--platform=node', `--outfile=${bundle}`], { cwd: REPO, stdio: 'pipe' })
const { sanitizeCmd, stepPalette, remoteHoldKey } = createRequire(import.meta.url)(bundle)

const K = {
  effects: new Set(['plasma', 'tunnel']), posts: new Set(['bloom', 'feedback']),
  transitions: new Set(['crossfade', 'radial']), blendModes: new Set(['add', 'mix']),
  genres: new Set(['techno', 'house']), sources: new Set(['none', 'bass', 'beat']),
}
const S = (type, value, extra) => sanitizeCmd({ type, value, ...extra }, K)
const val = (type, value) => S(type, value)?.value

let failed = 0
const check = (name, fn) => {
  try { fn(); console.log(`  ok   ${name}`) } catch (e) { failed++; console.log(`  FAIL ${name}: ${e.message}`) }
}

check('numeri fuori range clampati', () => {
  assert.equal(val('brightness', 7), 1)
  assert.equal(val('brightness', -3), 0)
  assert.equal(val('motionBlur', 5), 0.95)
  assert.equal(val('bpmSet', 10), 60)
  assert.equal(val('bpmSet', 999), 300)
  assert.equal(val('transitionDuration', 1e9), 10)
})
check('NaN, Infinity, stringhe, null: scartati', () => {
  for (const bad of [NaN, Infinity, -Infinity, '0.5', null, undefined, {}, [], true])
    for (const t of ['brightness', 'crossfade', 'intensity', 'maskSoft', 'motionBlur', 'bpmSet', 'transitionDuration'])
      assert.equal(S(t, bad), null, `${t} accettato ${JSON.stringify(bad)}`)
})
check('comando senza tipo o non oggetto: scartato', () => {
  for (const bad of [null, undefined, 5, 'x', [], {}, { type: 3 }]) assert.equal(sanitizeCmd(bad, K), null)
})
check('tipo sconosciuto scartato', () => assert.equal(S('rm-rf', 1), null))
check('postClear: passa senza valore', () => assert.deepEqual(S('postClear', 'x'), { type: 'postClear' }))
check('panicUndo: passa senza valore (ANNULLA dopo PANIC dal telefono)', () => assert.deepEqual(S('panicUndo', 'x'), { type: 'panicUndo' }))
check('id sconosciuti (effetto, post, deck B, genere, blend, transizione) scartati', () => {
  assert.equal(S('effect', 'nope'), null)
  assert.equal(S('deckB', '__proto__'), null)
  assert.equal(S('post', 'nope'), null)
  assert.equal(S('genre', 'polka'), null)
  assert.equal(S('blendMode', 'nope'), null)
  assert.equal(S('transitionType', 'nope'), null)
  assert.equal(S('postAmount', { id: 'nope', value: 0.5 }), null)
  assert.equal(S('postMove', { id: 'nope', delta: 1 }), null)
  assert.equal(val('effect', 'plasma'), 'plasma')
})
check('post: amount clampato, delta ridotto a +-1', () => {
  assert.deepEqual(val('postAmount', { id: 'bloom', value: 9 }), { id: 'bloom', value: 1 })
  assert.equal(val('postMove', { id: 'bloom', delta: -40 }).delta, -1)
  assert.equal(val('postMove', { id: 'bloom', delta: 7 }).delta, 1)
})
check('palette: tre colori esadecimali, altro scartato', () => {
  assert.deepEqual(val('palette', ['#fff', '#00ff88', '#FF00AA']), ['#fff', '#00ff88', '#FF00AA'])
  for (const bad of [['#fff'], ['red', 'green', 'blue'], [1, 2, 3], 'x', ['#fff', '#fff', '#fff', '#fff'], [null, null, null]])
    assert.equal(S('palette', bad), null)
})
check('chiavi ereditate (constructor, toString, __proto__) non passano per comandi noti', () => {
  for (const t of ['constructor', 'toString', 'hasOwnProperty', '__proto__']) assert.equal(S(t, 0.5), null, t)
  for (const key of ['constructor', 'toString', '__proto__']) assert.equal(S('grade', { key, value: 1 }), null, key)
})
check('grade: chiave ignota scartata, valore clampato', () => {
  assert.equal(S('grade', { key: 'evil', value: 1 }), null)
  assert.equal(S('grade', { key: 'exposure', value: NaN }), null)
  assert.equal(val('grade', { key: 'exposure', value: 99 }).value, 2)
  assert.equal(val('grade', { key: 'lift', value: -9 }).value, -0.5)
})
check('camera: chiavi note clampate, il resto ignorato, vuota scartata', () => {
  assert.deepEqual(val('camera', { zoom: 99, rotation: 900, tile: 3.4, evil: 1, push: NaN }), { zoom: 4, rotation: 180, tile: 3.4 })
  assert.equal(S('camera', { evil: 1 }), null)
  assert.equal(S('camera', 5), null)
})
check('mapping audio: sorgente ignota scartata, profondita clampata', () => {
  assert.equal(S('paramMap', { key: 'a', source: 'evil', depth: 0 }), null)
  assert.equal(val('paramMap', { key: 'a', source: 'bass', depth: 9 }).depth, 1)
  assert.equal(S('param', { key: '', value: 1 }), null)
  assert.equal(S('param', { key: 'x'.repeat(200), value: 1 }), null)
})
check('look: solo interi 0..15', () => {
  assert.equal(val('look', 0), 0)
  assert.equal(val('look', 15), 15)
  for (const bad of [-1, 16, 1.5, '3', NaN]) assert.equal(S('look', bad), null)
})
check('booleani: true/false/1/0, altro scartato; autovj accetta __toggle__', () => {
  assert.equal(val('blackout', true), true)
  assert.equal(val('freeze', 0), false)
  assert.equal(S('blackout', 'yes'), null)
  assert.equal(val('autovj', '__toggle__'), '__toggle__')
  assert.equal(S('autovj', 'maybe'), null)
})
check('BPM: modi noti, scala solo 1/2 e 2, set clampato', () => {
  assert.equal(val('bpmMode', 'manual'), 'manual')
  assert.equal(S('bpmMode', 'midi'), null)
  assert.equal(val('bpmScale', 0.5), 0.5)
  assert.equal(val('bpmScale', 2), 2)
  assert.equal(S('bpmScale', 3), null)
})
check('palette successiva: gira, rientra, parte dal bordo se sconosciuta', () => {
  const L = [{ colors: ['#a', '#b', '#c'] }, { colors: ['#d', '#e', '#f'] }, { colors: ['#g', '#h', '#i'] }]
  assert.equal(stepPalette(L, ['#a', '#b', '#c'], 1), L[1])
  assert.equal(stepPalette(L, ['#g', '#h', '#i'], 1), L[0])
  assert.equal(stepPalette(L, ['#a', '#b', '#c'], -1), L[2])
  assert.equal(stepPalette(L, ['#X', '#Y', '#Z'], 1), L[0])
  assert.equal(stepPalette(L, undefined, -1), L[2])
  assert.equal(stepPalette([], ['#a'], 1), null)
  assert.equal(val('paletteStep', 1), 1)
  assert.equal(S('paletteStep', 2), null)
})
check('video deck: barre solo tra le scelte, clip intero, vuoto scartato', () => {
  assert.deepEqual(val('videoDeck', { enabled: true, clip: 2, barsPerClip: 8, evil: 1 }), { enabled: true, clip: 2, barsPerClip: 8 })
  assert.equal(S('videoDeck', { barsPerClip: 3 }), null)
  assert.equal(S('videoDeck', { clip: -1 }), null)
  assert.equal(S('videoDeck', {}), null)
})
check('cicla palette: intervallo e battiti clampati', () => {
  assert.deepEqual(val('cycle', { intervalMs: 5, beatsPerSwitch: 9999, enabled: true }), { enabled: true, intervalMs: 1000, beatsPerSwitch: 64 })
  assert.equal(S('cycle', { intervalMs: NaN }), null)
})
check('overlay: id obbligatorio, opacita clampata, nessun campo scartato', () => {
  assert.deepEqual(val('overlay', { id: 'a', opacity: 3, visible: false }), { id: 'a', visible: false, opacity: 1 })
  assert.equal(S('overlay', { opacity: 0.5 }), null)
  assert.equal(S('overlay', { id: 'a' }), null)
})
check('heldMs sulla release solo se numero finito e non negativo', () => {
  assert.equal(S('release', 'look:1', { heldMs: 300 }).heldMs, 300)
  assert.equal(S('release', 'look:1', { heldMs: NaN }).heldMs, undefined)
  assert.equal(S('release', 'look:1', { heldMs: -5 }).heldMs, undefined)
  assert.equal(S('look', 1, { heldMs: 300 }).heldMs, undefined)
})

check('source e hold conservati solo se sensati', () => {
  const c = S('post', 'bloom', { source: 'telefono', hold: 'post:bloom' })
  assert.equal(c.source, 'telefono'); assert.equal(c.hold, 'post:bloom')
  const d = S('post', 'bloom', { source: 5, hold: 'x'.repeat(500) })
  assert.equal(d.source, undefined); assert.equal(d.hold, undefined)
})
check('shader: nome di file non vuoto e corto, il resto scartato (la libreria la controlla App)', () => {
  assert.equal(val('shader', 'CandyWarp'), 'CandyWarp')
  for (const bad of ['', 'x'.repeat(129), 5, null, {}, ['a']]) assert.equal(S('shader', bad), null, JSON.stringify(bad))
})
check('session: conservata se corta, chiave di hold separata per telefono', () => {
  assert.equal(S('look', 1, { session: 's3' }).session, 's3')
  assert.equal(S('look', 1, { session: 'x'.repeat(17) }).session, undefined)
  assert.equal(S('look', 1, { session: 7 }).session, undefined)
  assert.notEqual(remoteHoldKey('look:1', 's1'), remoteHoldKey('look:1', 's2'))
  assert.equal(remoteHoldKey('look:1'), 'remote:look:1', 'OSC/MIDI senza sessione: chiave di prima')
})

check('parita col desktop (T4/T5): valori buoni passano, cattivi no', () => {
  // beat-roll: only the three divisions of the , . / keys
  for (const r of [4, 8, 16]) assert.equal(val('beatRoll', r), r)
  for (const r of [0, 2, 32, '8', null, NaN]) assert.equal(S('beatRoll', r), null, String(r))
  const h = S('beatRoll', 8, { hold: 'roll:8' }); assert.equal(h.hold, 'roll:8')
  // no-value commands
  assert.deepEqual(S('magicMap'), { type: 'magicMap' })
  assert.deepEqual(S('intensityHit', undefined, { hold: 'int' }), { type: 'intensityHit', hold: 'int' })
  // booleans
  for (const t of ['vjHold', 'transitionBeatSync']) {
    assert.equal(val(t, true), true); assert.equal(val(t, 0), false)
    assert.equal(S(t, 'si'), null); assert.equal(S(t, 2), null)
  }
  // blackout and freeze carry a hold name like a look does
  assert.equal(S('blackout', true, { hold: 'blackout' }).hold, 'blackout')
  // ranges
  assert.equal(val('colorSpeed', 0.3), 0.3); assert.equal(val('colorSpeed', 9), 1); assert.equal(S('colorSpeed', NaN), null)
  assert.equal(val('sensitivity', -1), 0); assert.equal(val('sensitivity', 0.7), 0.7); assert.equal(S('sensitivity', '0.5'), null)
  // impact: on and/or intensity, nothing else
  assert.deepEqual(val('impact', { on: false }), { on: false })
  assert.deepEqual(val('impact', { intensity: 4, shake: 1 }), { intensity: 1 })
  assert.equal(S('impact', { shake: 1 }), null)
  assert.equal(S('impact', [1]), null)
  assert.equal(S('impact', { on: 'yes', intensity: Infinity }), null)
  // camera pan was accepted already: the phone sends it now
  assert.deepEqual(val('camera', { panX: 3, panY: -0.5 }), { panX: 1, panY: -0.5 })
  // LFO rate rides paramMap, only the desktop's choices
  assert.deepEqual(val('paramMap', { key: 'speed', source: 'bass', depth: 0.5, lfoRate: 8 }), { key: 'speed', source: 'bass', depth: 0.5, lfoRate: 8 })
  assert.deepEqual(val('paramMap', { key: 'speed', source: 'bass', depth: 0.5, lfoRate: 0.25 }).lfoRate, 0.25)
  for (const r of [3, 0, 64, -4, '8', NaN]) assert.ok(!('lfoRate' in val('paramMap', { key: 'speed', source: 'bass', depth: 0.5, lfoRate: r })), String(r))
  // save a look: a slot index like 'look'
  assert.equal(val('lookSave', 0), 0); assert.equal(val('lookSave', 15), 15)
  for (const i of [16, -1, 1.5, '3', null]) assert.equal(S('lookSave', i), null, String(i))
})

// ---- what the phone is allowed to read of the engine snapshot ----
const { build } = await import('esbuild')
const rsBundle = join(out, 'remote-server.cjs')
await build({
  entryPoints: [join(REPO, 'src/main/remote-server.ts')], bundle: true, format: 'cjs', platform: 'node',
  outfile: rsBundle, logLevel: 'silent',
  plugins: [{ name: 'no-electron', setup(b) {
    // Vite's ?raw (the phone page): the file's text
    b.onResolve({ filter: /\?raw$/ }, a => ({ path: join(a.resolveDir, a.path.slice(0, -4)), namespace: 'raw' }))
    b.onLoad({ filter: /.*/, namespace: 'raw' }, a => ({ contents: readFileSync(a.path, 'utf8'), loader: 'text' }))
    b.onResolve({ filter: /^electron$/ }, () => ({ path: 'electron', namespace: 'stub' }))
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'module.exports = {}' }))
  } }],
})
const { phoneState } = createRequire(import.meta.url)(rsBundle)

check('stato per il telefono: nessun percorso locale, nessun sorgente shader, niente immagini', () => {
  const raw = {
    activeEffect: 'plasma', brightness: 0.8,
    customShader: 'void main(){ /* /Users/dj/segreto */ }',
    customImages: { a: 'data:image/png;base64,AAAA' }, customImageInputs: ['a'], customImagePaths: { a: '/Users/dj/Pictures/a.png' },
    keystone: [0, 0, 1, 0, 1, 1, 0, 1],
    meshModel: { name: 'logo.glb', path: '/Users/dj/Modelli/logo.glb' },
    imgbeatImages: [{ name: 'x.png', path: '/Users/dj/Pictures/x.png' }],
    videoDeck: { enabled: true, clip: 1, barsPerClip: 4, clipStartBeat: 12, clips: [
      { path: '/Users/dj/Video/intro.mp4', name: 'intro.mp4', bpm: 126 },
      { path: '/Users/dj/Video/seq', name: 'seq', bpm: 120, frames: ['/Users/dj/Video/seq/0001.png'], fps: 25 },
    ] },
  }
  const frozen = JSON.stringify(raw)
  const st = phoneState(raw)
  assert.ok(!JSON.stringify(st).includes('/Users/'), JSON.stringify(st))
  assert.strictEqual(st.customShader, true)
  assert.deepEqual(st.videoDeck, { enabled: true, clip: 1, barsPerClip: 4, clipStartBeat: 12, clips: [{ name: 'intro.mp4' }, { name: 'seq' }] })
  for (const k of ['customImages', 'customImageInputs', 'customImagePaths', 'keystone', 'meshModel', 'imgbeatImages']) assert.ok(!(k in st), k)
  assert.equal(st.activeEffect, 'plasma')
  assert.equal(st.brightness, 0.8)
  assert.equal(JSON.stringify(raw), frozen, 'lo snapshot del motore non viene toccato: e\' quello che va alle uscite')
})
check('stato per il telefono: solo i parametri dell\'effetto in onda e dello shader custom', () => {
  const ep = { plasma: { a: { value: 1 } }, tunnel: { b: { value: 2 } }, __custom__: { c: { value: 3 } } }
  const st = phoneState({ activeEffect: 'plasma', effectParams: ep })
  assert.deepEqual(Object.keys(st.effectParams).sort(), ['__custom__', 'plasma'])
  assert.equal(Object.keys(ep).length, 3, 'lo snapshot del motore non viene toccato')
  assert.deepEqual(phoneState({ activeEffect: 'constructor', effectParams: {} }).effectParams, {})
})
check('stato per il telefono: senza shader resta false, deck sporco o assente non rompe', () => {
  assert.strictEqual(phoneState({ customShader: null }).customShader, false)
  assert.ok(!('customShader' in phoneState({ activeEffect: 'x' })))
  assert.deepEqual(phoneState({ videoDeck: { enabled: false, clips: 'no' } }).videoDeck, { enabled: false, clips: [] })
  assert.deepEqual(phoneState({ videoDeck: { clips: [null, { path: '/a' }] } }).videoDeck.clips, [{ name: '' }, { name: '' }])
  assert.equal(phoneState(null), null)
})

// ---- the page itself: a syntax error in it is a blank phone at the gig ----
// src/main/remote-page.html is served as is (imported ?raw), so its text is what the phone gets.
check('pagina del telefono: lo <script> passa node --check', () => {
  const page = readFileSync(join(REPO, 'src/main/remote-page.html'), 'utf8')
  const scripts = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(x => x[1])
  assert.equal(scripts.length, 1)
  const f = join(out, 'page.js')
  writeFileSync(f, scripts[0])
  try { execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }) }
  catch (e) { throw new Error(String(e.stderr || e.message).split('\n').slice(0, 5).join(' | ')) }
})

rmSync(out, { recursive: true, force: true })
if (failed) { console.log(`\n${failed} fallite`); process.exit(1) }
console.log('\ncheck-phone: tutto ok')

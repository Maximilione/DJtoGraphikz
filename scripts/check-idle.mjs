#!/usr/bin/env node
/**
 * Idle on silence: enters after N seconds of nothing, not on a gap between
 * tracks; leaves when the music is really back, not on one frame of noise.
 *
 *     node scripts/check-idle.mjs
 */
import { build, transform } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const out = await build({ entryPoints: [join(REPO, 'src/renderer/idle.ts')], bundle: true, format: 'esm', write: false, platform: 'neutral' })
const { IdleWatch, SOUND_HOLD_MS } = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))

let checks = 0
const check = (name, fn) => { fn(); checks++; console.log('  ok', name) }

function run(script, seconds = 10) {
  const w = new IdleWatch(seconds)
  const events = []
  let t = 0
  for (const [ms, sound] of script) {
    const end = t + ms
    while (t < end) { const e = w.update(sound, t); if (e) events.push([Math.round(t / 100) / 10, e]); t += 1000 / 60 }
  }
  return { events, w }
}

check('dieci secondi di silenzio entrano in idle, otto no', () => {
  assert.deepEqual(run([[30000, true], [8000, false], [5000, true]]).events, [])
  const { events } = run([[30000, true], [10500, false]])
  assert.equal(events.length, 1)
  assert.equal(events[0][1], 'enter')
  assert.ok(events[0][0] >= 40 && events[0][0] < 40.2, `entrato a ${events[0][0]} s`)
})

check('un frame di rumore non fa uscire, la musica si\'', () => {
  const { events, w } = run([[30000, true], [12000, false], [100, true], [3000, false], [2000, true]])
  assert.deepEqual(events.map(e => e[1]), ['enter', 'exit'])
  assert.ok(events[1][0] * 1000 >= 45100 + SOUND_HOLD_MS - 20, `uscito a ${events[1][0]} s`)
  assert.equal(w.isIdle(), false)
})

check('il silenzio dall\'avvio conta', () => {
  const { events } = run([[11000, false]])
  assert.deepEqual(events.map(e => e[1]), ['enter'])
})

// ---- App's own idle block and session writer, over a fake engine ----
const app = readFileSync(join(REPO, 'src/renderer/App.tsx'), 'utf8')
const cut = (a, b) => {
  const from = app.indexOf(a), to = app.indexOf(b, from)
  assert.ok(from > 0 && to > from, `non trovato in App.tsx: ${a}`)
  return app.slice(from, to)
}
const resume = await build({ entryPoints: [join(REPO, 'src/renderer/sessionResume.ts')], bundle: true, format: 'esm', write: false, platform: 'neutral' })
const session = await import('data:text/javascript;base64,' + Buffer.from(resume.outputFiles[0].text).toString('base64'))
const block = (await transform(`function mount(d) {
  const { eng, idleBeforeRef, vj, seqPlayingRef, lastSoundRef, heardInputRef, IdleWatch, loadIdleSettings, onIdleSettings, performance, window, sessionImages, sessionDrive, preDriveRef, lookOf, writeJsonText, setTimeout, clearTimeout, requestIdleCallback, overlayRules } = d
  const SETTINGS_KEY = 'k'
  const sendState = () => {}
  let ipcTimer = 0, lastSent = 0, persistTimer = 0, pending = null
  ${cut("let lastSnap = ''", 'eng.onDeckClipError')}
  ${cut('let idleSettings = loadIdleSettings()', '// Push catalogs to the phone')}
  return { flush, setPending: p => { pendingImages = p } }
}`, { loader: 'ts' })).code
const mount = new Function(`${block}; return mount`)()

/** The engine as the idle sees it: a stock effect, a custom shader over it, a queue for the beat */
function rig(effect = 'tunnel') {
  const s = { effect, shader: '', params: [], inputs: [], images: {}, paths: {}, queued: null, brightness: 1 }
  let frame, settings, now = 1000, saved = null, kind = 'device'
  const emit = () => eng.onStateChange?.({ activeEffect: s.effect, brightness: s.brightness, ...(s.shader ? { customShader: s.shader, customParams: s.params, customImageInputs: s.inputs, customImages: s.images, customImagePaths: s.paths } : {}) })
  const eng = {
    batch: fn => fn(), getCurrentEffect: () => s.effect, getCustomShaderSource: () => s.shader, getPendingEffect: () => s.queued,
    setCustomShader: (src, params = s.params, inputs = s.inputs) => { Object.assign(s, { shader: src, params, inputs, queued: null }); emit(); return true },
    setEffect: id => { s.effect = id; s.shader = ''; s.queued = null; emit() },
    getTransitionType: () => 'cut', getTransitionDuration: () => 0, setTransitionType: emit, setTransitionDuration: emit,
    onAudioFrame: fn => { frame = fn }, notePhase() {}, getOverlays: () => [], audioAnalyzer: { getSourceKind: () => kind },
  }
  const idleBeforeRef = { current: null }, heardInputRef = { current: false }, vj = { on: false }
  const m = mount({
    eng, idleBeforeRef, preDriveRef: { current: null }, IdleWatch, ...session, vj: { update() {}, getPhase() {}, isEnabled: () => vj.on },
    seqPlayingRef: { current: false }, lastSoundRef: { current: -Infinity }, heardInputRef, performance: { now: () => now }, window: { setTimeout: () => 0 },
    loadIdleSettings: () => ({ enabled: true, seconds: 12, effect: 'caustics' }), onIdleSettings: fn => { settings = fn },
    writeJsonText: (_k, text) => { saved = JSON.parse(text); return true }, setTimeout() {}, clearTimeout() {}, requestIdleCallback() {}, overlayRules: { step() {} },
  })
  emit()
  const play = (ms, sound) => { for (const end = now + ms; now < end; now += 1000 / 60) frame(false, 0, 0, 0, 0, sound ? 0.5 : 0, null) }
  return { s, eng, emit, play, vj, heard: () => heardInputRef.current, source: k => { kind = k }, settings: x => settings(x), setPending: m.setPending, disk: () => { m.flush(); return saved } }
}

check('idle: lo shader importato torna con la musica, con parametri e immagini', () => {
  const r = rig()
  r.eng.setCustomShader('ISF', [{ key: 'a' }], ['tex'])
  r.play(1000, true); r.play(12500, false)
  assert.deepEqual([r.s.effect, r.s.shader], ['caustics', ''])
  r.play(1000, true)
  assert.deepEqual([r.s.shader, r.s.params, r.s.inputs], ['ISF', [{ key: 'a' }], ['tex']])
  // and it is not taken for a pick by hand: the next silence fades again
  r.play(12500, false)
  assert.equal(r.s.shader, '')
})
check('idle: anche sopra l\'effetto calmo, e spegnendo l\'idle', () => {
  const r = rig('caustics')
  r.eng.setCustomShader('ISF')
  r.play(12500, false)
  assert.equal(r.s.shader, '')
  r.settings({ enabled: false, seconds: 12, effect: 'caustics' })
  assert.equal(r.s.shader, 'ISF')
})
check('idle: uno shader scelto a mano nel silenzio resta', () => {
  const r = rig()
  r.play(12500, false)
  r.eng.setCustomShader('MIO')
  r.play(1000, true); r.play(20000, false)
  assert.equal(r.s.shader, 'MIO')
})
check('idle: un effetto di serie torna come prima', () => {
  const r = rig()
  r.play(12500, false); assert.equal(r.s.effect, 'caustics')
  r.play(1000, true); assert.equal(r.s.effect, 'tunnel')
})
check('idle: una scelta in attesa del beat non viene cancellata', () => {
  const r = rig()
  r.play(11000, false)
  r.s.queued = 'plasma'
  r.play(2000, false)
  assert.equal(r.s.queued, 'plasma')
  r.eng.setEffect('plasma'); r.play(15000, false)
  assert.equal(r.s.effect, 'plasma')
})
check('idle: chiudere nel silenzio salva il look di prima, con le modifiche fatte dopo', () => {
  const r = rig()
  r.play(12500, false)
  r.s.brightness = 0.4; r.emit()
  let d = r.disk()
  assert.deepEqual([d.activeEffect, d.brightness, d.customShader], ['tunnel', 0.4, undefined])
  r.play(1000, true)
  r.eng.setCustomShader('ISF', [{ key: 'a' }], ['tex', 'mask', 'lib'])
  r.s.images = { tex: 'data:A', mask: 'data:B' }; r.s.paths = { tex: '/lib/a.png' }
  r.setPending({ shader: 'ISF', paths: { lib: '/lib/c.png' } })   // still being read back
  r.emit(); r.play(9000, true); r.play(12500, false)
  assert.equal(r.s.shader, '')
  d = r.disk()
  assert.deepEqual([d.activeEffect, d.customShader, d.customParams, d.customImages, d.customImagePaths],
    ['tunnel', 'ISF', [{ key: 'a' }], { mask: 'data:B' }, { tex: '/lib/a.png', lib: '/lib/c.png' }])
})
check('idle: una scelta fatta nel silenzio e\' quella che si salva', () => {
  const r = rig()
  r.play(12500, false)
  r.eng.setEffect('plasma')
  assert.equal(r.disk().activeEffect, 'plasma')
})
check('idle: a volume basso la scelta a mano nel silenzio non sospende la pausa per sempre', () => {
  const quiet = (r, n) => { for (let i = 0; i < n; i++) { r.play(150, true); r.play(250, false) } }   // the gate shuts between two kicks
  const r = rig()
  r.play(12500, false); r.eng.setEffect('plasma')
  quiet(r, 25); r.play(12500, false)
  assert.equal(r.s.effect, 'caustics')
  const k = rig()   // under 8 s of it, or knocks: the pick stays
  k.play(12500, false); k.eng.setEffect('plasma')
  quiet(k, 15); k.play(12500, false)
  for (let i = 0; i < 20; i++) { k.play(50, true); k.play(1000, false) }
  k.play(12500, false)
  assert.equal(k.s.effect, 'plasma')
  const g = rig()   // picked in the first gap after the music: the silence that follows does not end the hold
  g.play(10000, true); g.play(300, false); g.eng.setEffect('plasma'); g.play(15000, false)
  assert.equal(g.s.effect, 'plasma')
})
check('brano demo: un rumore nel microfono non conta come musica, otto secondi di fila si\'', () => {
  const r = rig()
  for (let i = 0; i < 20; i++) { r.play(50, true); r.play(1000, false) }   // knocks
  r.play(6000, true); r.play(1000, false); r.play(6000, true)               // two long sentences
  assert.equal(r.heard(), false)
  r.source('file'); r.play(20000, true)                                     // a file, or the demo itself
  r.source('device'); r.play(7000, true)
  assert.equal(r.heard(), false)
  r.play(1500, true)
  assert.equal(r.heard(), true)
  const v = rig()
  v.vj.on = true; v.play(8500, true)   // with the idle not in charge too
  assert.equal(v.heard(), true)
  const k = rig()
  for (let i = 0; i < 18; i++) { k.play(150, true); k.play(250, false) }   // a quiet track: the gate shuts between two kicks at 150 BPM
  assert.equal(k.heard(), false)
  for (let i = 0; i < 4; i++) { k.play(150, true); k.play(250, false) }
  assert.equal(k.heard(), true)
})

console.log(`\n${checks} controlli passati`)

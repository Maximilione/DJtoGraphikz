#!/usr/bin/env node
// The 'ti sento' state of Simple mode, on a fake clock; then "come l'ultima
// volta": the genre proposed by Simple, Pro and Live, and what accepts it.
//     node scripts/check-simpleflow.mjs
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const { build, transform } = await import('esbuild')
const src = await transform(readFileSync(join(REPO, 'src/renderer/simpleFlow.ts'), 'utf8'), { loader: 'ts' })
const { flowState, demoOffered, HEARD_MS, SILENCE_MS } = await import('data:text/javascript,' + encodeURIComponent(src.code))

assert.equal(flowState(false, 0), 'fermo')
assert.equal(flowState(false, 99999), 'fermo')
assert.equal(flowState(true, 0), 'sento')
assert.equal(flowState(true, HEARD_MS - 1), 'sento')
assert.equal(flowState(true, HEARD_MS), 'attesa')
assert.equal(flowState(true, SILENCE_MS - 1), 'attesa')
assert.equal(flowState(true, SILENCE_MS), 'silenzio')
assert.equal(flowState(true, Infinity), 'silenzio')   // never heard anything
console.log('OK: fermo / attesa / silenzio / sento')

const FRESH = { heardInput: false, vjOn: false, seqPlaying: false, projecting: false }
assert.equal(demoOffered(FRESH), true)
for (const k of Object.keys(FRESH)) assert.equal(demoOffered({ ...FRESH, [k]: true }), false, `brano demo offerto con ${k}`)

// ---- the panels, drawn by React on the server ----
const out = mkdtempSync(join(tmpdir(), 'djg-simpleflow-'))
const mem = { 'djtographikz-vj-prefs': JSON.stringify({ excluded: ['fire'], lastGenre: 'gabber' }) }
globalThis.localStorage = { getItem: k => mem[k] ?? null, setItem: (k, v) => { mem[k] = v }, removeItem: k => { delete mem[k] } }
const file = join(out, 'panels.cjs')
await build({
  stdin: { resolveDir: join(REPO, 'src/renderer'), loader: 'ts', contents: `
    export * as prefs from './vjPrefs'
    export { AutoVJControl } from './components/AutoVJ/AutoVJControl'
    export { SimplePanel } from './components/SimplePanel/SimplePanel'` },
  bundle: true, format: 'cjs', platform: 'node', jsx: 'automatic', outfile: file, logLevel: 'silent', nodePaths: [join(REPO, 'node_modules')],
  external: ['react', 'react/jsx-runtime'],
  plugins: [{ name: 'engine', setup(b) { b.onResolve({ filter: /^@engine\// }, a => ({ path: join(REPO, 'src/engine', a.path.slice(8) + '.ts') })) } }],
})
const require = createRequire(join(REPO, 'package.json'))
const React = require('react')
React.useSyncExternalStore = (_sub, get) => get()   // no server snapshot in the app
const { renderToStaticMarkup } = require('react-dom/server')
const load = () => {
  const m = { exports: {} }
  new Function('module', 'exports', 'require', readFileSync(file, 'utf8'))(m, m.exports, require)
  return m.exports
}
const text = html => html.replace(/<[^>]+>/g, ' ').replaceAll('&#x27;', "'").replace(/\s+/g, ' ')
const button = (html, label) => html.match(/<button[\s\S]*?<\/button>/g).find(b => text(b).includes(label))
const ST = { effect: null, label: '', mine: false, count: 0, phase: 'groove' }
const noop = () => {}
const P = load()
const simple = p => renderToStaticMarkup(React.createElement(P.SimplePanel, { vjEnabled: false, vjGenre: 'gabber', vjStatus: ST, vjHeld: false, onVJToggle: noop, onVJGenre: noop, onVJHold: noop, onVJNext: noop, onVJExclude: noop, flow: 'attesa', demo: false, bpm: 0, audio: null, ...p }))
const control = p => renderToStaticMarkup(React.createElement(P.AutoVJControl, { enabled: false, genre: 'gabber', status: ST, onToggle: noop, onGenre: noop, held: false, onHold: noop, onNext: noop, onExclude: noop, ...p }))

assert.match(text(simple()), /Grafiche in automatico Gabber, come l'ultima volta/)
assert.match(text(control()), /Riparte da Gabber/)
const FIRE = { ...ST, effect: 'plasma', label: 'Plasma', count: 1 }
for (const draw of [p => simple({ vjEnabled: true, vjStatus: FIRE, ...p }), p => control({ enabled: true, status: FIRE, ...p })]) {
  assert.doesNotMatch(button(draw(), 'Prossima scena'), /disabled/)
  assert.doesNotMatch(button(draw(), 'Non mostrarlo più'), /disabled/)
  const mine = { status: { ...FIRE, mine: true }, vjStatus: { ...FIRE, mine: true } }
  assert.match(button(draw(mine), 'È una tua scena: toglila dal pannello Auto VJ'), /disabled/)
  const gone = { status: { ...FIRE, effect: 'fire' }, vjStatus: { ...FIRE, effect: 'fire' } }
  assert.match(button(draw(gone), 'Già escluso'), /disabled/)
  assert.match(button(draw({ held: true, vjHeld: true }), 'Prossima scena'), /disabled/)
}
assert.doesNotMatch(text(simple({ vjEnabled: true })), /Colori fissi|Cambi:/)
P.prefs.setKeepColors(true); P.prefs.setPace(0.5)
assert.match(text(simple({ vjEnabled: true })), /Colori fissi · Cambi: veloce Togli/)

// ---- the demo track in Simple: the panel's own hooks, kept between one draw and the next ----
{
  const cells = []
  const panel = props => {
    const real = { ...React }
    let html
    for (let again = true; again;) {
      again = false
      let i = 0
      const effects = []
      React.useRef = v => (cells[i] ??= { current: v }, cells[i++])
      React.useState = v => { const c = cells[i++] ??= { v }; return [c.v, n => { if (n !== c.v) { c.v = n; again = true } }] }
      React.useEffect = (fn, deps) => { const c = cells[i++] ??= {}; if (!c.deps || deps.some((d, k) => d !== c.deps[k])) { c.deps = deps; effects.push(fn) } }
      const tree = P.SimplePanel({ vjEnabled: false, vjGenre: 'gabber', vjStatus: ST, vjHeld: false, bpm: 150, audio: 'INGRESSO', flow: 'fermo', demo: false, ...props })
      effects.forEach(fn => fn())
      Object.assign(React, { useRef: real.useRef, useState: real.useState, useEffect: real.useEffect })
      html = renderToStaticMarkup(tree)
    }
    return { html: text(html), step: Number(/sf-step current[\s\S]*?sf-num">(\d)/.exec(html)?.[1]) }
  }
  assert.equal(panel({}).step, 1)
  let p = panel({ flow: 'sento', demo: true, vjEnabled: true })
  assert.equal(p.step, 1, 'il brano demo non chiude il passo 1')
  assert.match(p.html, /Brano demo, ingresso non ancora provato/)
  assert.match(p.html, /INGRESSO/)
  assert.doesNotMatch(p.html, /Ti sento/)
  assert.doesNotMatch(panel({ flow: 'silenzio', demo: true, vjEnabled: true }).html, /Non arriva suono/)
  p = panel({ flow: 'fermo' })   // App drops what was heard together with `demo`
  assert.deepEqual([p.step, /ingresso non ancora provato/.test(p.html)], [1, false], 'finito il brano si torna al passo 1')
  assert.equal(panel({ flow: 'sento' }).step, 2, 'la musica vera lo chiude')
  // closed by a file of one's own, then the demo: step 1 again at the end
  p = panel({ flow: 'sento', demo: true, vjEnabled: true })
  assert.doesNotMatch(p.html, /INGRESSO/)
  assert.match(p.html, /Brano demo, ingresso non ancora provato/)
  assert.equal(panel({ flow: 'fermo' }).step, 1)
  console.log('OK: il brano demo non passa per musica vera')
}

// ---- toggleVJ and changeVJGenre, cut out of App.tsx ----
const app = readFileSync(join(REPO, 'src/renderer/App.tsx'), 'utf8')
const cut = (from, to) => { const a = app.indexOf(from), b = app.indexOf(to, a); assert.ok(a > 0 && b > a, `non trovato in App.tsx: ${from}`); return app.slice(a, b) }
const js = (await transform(`${cut('const toggleVJ = useCallback(', '  const toggleVJHold = ')}\n${cut('const changeVJGenre = useCallback(', '  // P2 ')}`, { loader: 'ts' })).code
const rig = () => {
  const { prefs } = load()
  const vjTouchesRef = { current: 0 }, vjByDemoRef = { current: -1 }
  const log = [], vj = { on: false, genre: 'gabber' }
  const known = {
    ...prefs, vjTouchesRef, vjByDemoRef, useCallback: f => f, GENRE_CONFIGS: new Proxy({}, { get: () => ({ preferredBpm: 1 }) }),
    vjRef: { current: { isEnabled: () => vj.on, setEnabled: on => { vj.on = on; log.push(on ? 'acceso' : 'spento') }, getGenre: () => vj.genre, setGenre: g => { vj.genre = g; log.push(g) }, getPhase: () => 'groove', setHeld: noop } },
    engineRef: { current: { audioAnalyzer: { setTempoPrior: () => log.push('bpm') }, getIntensity: () => 0, setIntensity: noop, getCamera: () => ({ push: 0 }), setCamera: noop, getTransitionDuration: () => 0 } },
    vjClips: { stop: noop }, preDriveRef: { current: null }, idleBeforeRef: { current: null }, window: {},
  }
  const scope = new Proxy(known, { has: (t, k) => k in t || !(k in globalThis), get: (t, k) => k === Symbol.unscopables ? undefined : t[k] ?? noop })
  // the App's own test for writing the Auto VJ into the crash record
  const kept = new Function('vj', 'vjByDemoRef', 'vjTouchesRef', `return ${cut('vj.isEnabled() && vjByDemoRef', ' ? {')}`)
  return { log, prefs, vjTouchesRef, resumed: () => kept({ isEnabled: () => vj.on }, vjByDemoRef, vjTouchesRef), ...new Function('scope', `with (scope) { ${js}\nreturn { toggleVJ, changeVJGenre } }`)(scope) }
}
const G = 'djtographikz-vj-prefs'
mem[G] = JSON.stringify({ lastGenre: 'gabber' })
let r = rig()
assert.deepEqual(r.log, [], 'all\'avvio non si accende niente e il BPM resta neutro')
r.toggleVJ(false); assert.equal(r.prefs.proposedGenre(), 'gabber', 'spegnere non e\' accettare')
r.log.length = 0
r.toggleVJ(true)
assert.deepEqual([r.log, r.prefs.proposedGenre()], [['gabber', 'bpm', 'acceso'], null])
r.toggleVJ(false); r.toggleVJ(true)
assert.deepEqual(r.log, ['gabber', 'bpm', 'acceso', 'spento', 'acceso'], 'una volta sola')
r = rig(); r.changeVJGenre('trance'); r.toggleVJ(true)
assert.deepEqual([r.log, JSON.parse(mem[G]).lastGenre], [['trance', 'bpm', 'acceso'], 'trance'], 'il genere scelto a mano vince')
// after a crash: the effect that resumes calls changeVJGenre with the record's genre, then toggleVJ
mem[G] = JSON.stringify({ lastGenre: 'gabber' })
r = rig(); r.changeVJGenre('psytrance'); r.toggleVJ(true)
assert.deepEqual(r.log, ['psytrance', 'bpm', 'acceso'], 'la ripresa chiude la proposta')
// the demo track: on with the genre on show, which stays a proposal
mem[G] = JSON.stringify({ lastGenre: 'gabber' })
r = rig(); r.toggleVJ(true, true)
assert.deepEqual([r.log, r.prefs.proposedGenre(), r.vjTouchesRef.current], [['acceso'], 'gabber', 1])
assert.equal(r.resumed(), false, 'dopo un errore l\'Auto VJ della demo non si riaccende')
r.changeVJGenre('trance')
assert.equal(r.resumed(), true, 'toccato durante la demo, e\' dell\'utente')
assert.equal(r.vjTouchesRef.current, 2, 'il genere scelto durante la demo conta come tocco')
const resume = cut('if (r.vj) {', 'if (r.seq)')
assert.ok(resume.indexOf('changeVJGenre(') > 0 && resume.indexOf('changeVJGenre(') < resume.indexOf('toggleVJ(true)'))
delete mem[G]
r = rig(); r.toggleVJ(true)
assert.deepEqual(r.log, ['acceso'], 'prima volta: come sempre')
assert.equal(r.resumed(), true)
// Live: the same rule and the same words
assert.match(cut('className="u-hint ld-now"', '</div>'), /lastGenre \? `Riparte da \$\{GENRE_CONFIGS\[lastGenre\]\.label\}`/)
assert.ok(app.includes('const lastGenre = proposedGenre(vjPrefs)'))
rmSync(out, { recursive: true, force: true })
console.log('OK: genere dell\'ultima volta in Simple, Pro e Live')

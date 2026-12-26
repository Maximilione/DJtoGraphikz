#!/usr/bin/env node
/** Griglia effetti: preferiti, recenti (max 8, niente doppioni, id sconosciuti scartati), "adatti ora" per fase.  node scripts/check-fxpicks.mjs */
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import assert from 'node:assert/strict'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const stub = {
  name: 'stub',
  setup(b) {
    b.onResolve({ filter: /Toasts$/ }, () => ({ path: 't', namespace: 'stub' }))
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export function pushToast() {}', loader: 'js' }))
    b.onResolve({ filter: /^@engine\// }, a => ({ path: join(REPO, 'src/engine', a.path.slice(8) + '.ts') }))
    b.onResolve({ filter: /\.(frag|vert)\?raw$/ }, () => ({ path: 'glsl', namespace: 'stub' }))
  },
}
const mem = { 'djtographikz-fx-recent': JSON.stringify(['tunnel', 'nope', 'tunnel', 42, 'pipes']) }
globalThis.localStorage = {
  getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v) }, removeItem: k => { delete mem[k] },
}
const out = await build({ entryPoints: [join(REPO, 'src/renderer/fxPicks.ts')], bundle: true, format: 'esm', write: false, platform: 'neutral', plugins: [stub] })
const P = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))

assert.deepEqual(P.getRecent(), ['tunnel', 'pipes'], 'salvati puliti')
for (const id of ['plasma', 'fire', 'smoke', 'glitch', 'matrix', 'ascii', 'flash', 'lasers', 'pipes']) P.noteRecent(id)
assert.equal(P.getRecent().length, P.RECENT_MAX)
assert.equal(P.getRecent()[0], 'pipes', 'il piu recente in testa, senza doppione')
assert.equal(P.getRecent().filter(i => i === 'pipes').length, 1)
P.noteRecent('nope'); assert.equal(P.getRecent()[0], 'pipes', 'id sconosciuto ignorato')

P.toggleFav('fire'); P.toggleFav('nope'); assert.deepEqual(P.getFavs(), ['fire'])
assert.deepEqual(JSON.parse(mem['djtographikz-fx-favs']), ['fire'])
P.toggleFav('fire'); assert.deepEqual(P.getFavs(), [])

assert.deepEqual(P.suggestedNow(), [], 'senza genere nessun suggerimento')
P.setPickContext('acid-techno', 'peak')
const peak = P.suggestedNow()
assert.ok(peak.length > 0 && new Set(peak).size === peak.length, 'peak: effetti senza doppioni')
P.setPickContext('acid-techno', 'break')
assert.notDeepEqual(P.suggestedNow(), peak, 'la fase cambia i suggerimenti')

// ---- vjPrefs.ts: what the Auto VJ must not show, the last genre, colours and pace of tonight ----
const KEY = 'djtographikz-vj-prefs'
const prefsOut = await build({ entryPoints: [join(REPO, 'src/renderer/vjPrefs.ts')], bundle: true, format: 'esm', write: false, platform: 'neutral', plugins: [{
  name: 'react', setup(b) {
    b.onResolve({ filter: /^react$/ }, () => ({ path: 'react', namespace: 'react' }))
    b.onLoad({ filter: /.*/, namespace: 'react' }, () => ({ contents: 'export const useSyncExternalStore = (_s, g) => g()' }))
  } }, stub] })
let nth = 0
/** the module as it starts with this on disk */
const start = async raw => {
  if (raw === undefined) delete mem[KEY]; else mem[KEY] = typeof raw === 'string' ? raw : JSON.stringify(raw)
  return import('data:text/javascript;base64,' + Buffer.from(`${prefsOut.outputFiles[0].text}\n//${nth++}`).toString('base64'))
}
const FACTORY = { excluded: [], lastGenre: null, keepColors: false, pace: 1, genrePicked: false, clips: 'off' }
const quiet = console.error
console.error = () => {}
for (const bad of [undefined, '{', 'null', '7', '[]', '"x"', { excluded: 'fire', lastGenre: 'polka' }, { excluded: [1, null, 'nope'], lastGenre: 7 }, { lastGenre: 'constructor' }, { keepColors: true, pace: 2, genrePicked: true }])
  assert.deepEqual((await start(bad)).getVjPrefs(), FACTORY, JSON.stringify(bad))
console.error = quiet
for (const [raw, clips] of [['"break"', 'break'], ['"scenes"', 'scenes'], ['"nope"', 'off'], ['7', 'off']]) {
  mem['djtographikz-vj-clip'] = raw
  assert.equal((await start(undefined)).getVjPrefs().clips, clips)
}
delete mem['djtographikz-vj-clip']
{ const v = await start(undefined); v.setClips('break'); assert.equal(mem['djtographikz-vj-clip'], '"break"'); delete mem['djtographikz-vj-clip'] }
let V = await start({ excluded: ['fire', 'nope', 'fire'], lastGenre: 'gabber' })
assert.deepEqual(V.getVjPrefs(), { ...FACTORY, excluded: ['fire'], lastGenre: 'gabber' })
assert.equal(V.proposedGenre(), 'gabber', 'finche\' nessuno sceglie, si propone l\'ultimo')
let told = 0
V.onVjPrefs(() => told++)
V.setKeepColors(true); V.setPace(2); V.setExcluded('smoke', true); V.setExcluded('smoke', true); V.setExcluded('fire', false)
assert.equal(told, 5)
assert.equal(V.proposedGenre(), 'gabber', 'colori, ritmo ed esclusi non sono una scelta di genere')
assert.equal(V.sessionPrefsLabel(V.getVjPrefs()), 'Colori fissi · Cambi: calmo')
V.pickGenre('trance')
assert.equal(V.proposedGenre(), null)
assert.deepEqual(JSON.parse(mem[KEY]), { excluded: ['smoke'], lastGenre: 'trance' }, 'colori fissi e ritmo restano fuori dal disco')
V = await start(mem[KEY])
assert.deepEqual([V.proposedGenre(), V.getVjPrefs().keepColors, V.getVjPrefs().pace], ['trance', false, 1])
console.log('check-fxpicks: ok')

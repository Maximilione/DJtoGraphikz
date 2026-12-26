#!/usr/bin/env node
/**
 * Phone remote -> sequences: the pure part. A phone (or OSC) can send anything,
 * so an index must be validated before it reaches the player, and the manual
 * step must behave exactly like N / Shift+N.
 *
 * And what comes back after the window reloads (sessionResume.ts): the shader
 * pictures of the snapshot, and who was driving the wall.
 *
 *   node scripts/check-phoneseq.mjs
 */
import { execFileSync } from 'child_process'
import { mkdtempSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import { createRequire } from 'module'
import assert from 'assert'

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = mkdtempSync(join(tmpdir(), 'djg-phoneseq-'))
const bundle = join(out, 'sequences.cjs')
execFileSync('npx', ['esbuild', join(REPO, 'src/renderer/components/PresetPanel/sequences.ts'),
  '--bundle', '--format=cjs', '--platform=node', `--outfile=${bundle}`], { cwd: REPO, stdio: 'pipe' })
const { validSeqIndex, manualStep } = createRequire(import.meta.url)(bundle)
const resumeBundle = join(out, 'resume.cjs')
execFileSync('npx', ['esbuild', join(REPO, 'src/renderer/sessionResume.ts'),
  '--bundle', '--format=cjs', '--platform=node', `--outfile=${resumeBundle}`], { cwd: REPO, stdio: 'pipe' })
const { sessionImages, sessionDrive, missingImages, parseResume, takeResume, saveResume } = createRequire(import.meta.url)(resumeBundle)

let failed = 0
const check = (name, fn) => {
  try { fn(); console.log(`  ok   ${name}`) } catch (e) { failed++; console.log(`  FAIL ${name}: ${e.message}`) }
}

check('indici validi', () => {
  assert.equal(validSeqIndex(0, 3), 0)
  assert.equal(validSeqIndex(2, 3), 2)
  assert.equal(validSeqIndex('1', 3), 1)   // JSON from a sloppy client
})
check('indici fuori range o non interi rifiutati', () => {
  for (const bad of [-1, 3, 99, 1.5, NaN, Infinity, '', ' ', 'abc', '1x', null, undefined, {}, [], [1], true])
    assert.equal(validSeqIndex(bad, 3), -1, `accettato ${JSON.stringify(bad)}`)
})
check('nessuna scaletta: ogni indice rifiutato', () => assert.equal(validSeqIndex(0, 0), -1))

check('avanti: incrementa, a fine scaletta torna a 0 (come N)', () => {
  assert.equal(manualStep(0, 50, false, 1), 1)
  assert.equal(manualStep(48, 50, false, 1), 49)
  assert.equal(manualStep(49, 50, false, 1), 0)
})
check('indietro: decrementa, sul primo resta (loop off) o va in fondo (loop on)', () => {
  assert.equal(manualStep(5, 50, false, -1), 4)
  assert.equal(manualStep(0, 50, false, -1), 0)
  assert.equal(manualStep(0, 50, true, -1), 49)
})
check('scaletta vuota o passo singolo: indice invariato', () => {
  assert.equal(manualStep(0, 0, false, 1), 0)
  assert.equal(manualStep(0, 0, true, -1), 0)
  assert.equal(manualStep(0, 1, false, 1), 0)
})
check('50 avanti di fila fanno un giro completo', () => {
  let i = 0
  for (let k = 0; k < 50; k++) i = manualStep(i, 50, false, 1)
  assert.equal(i, 0)
})

// ---- the snapshot's shader pictures ----
const disk = o => JSON.parse(JSON.stringify(o))   // what localStorage gives back
check('foto con percorso in libreria: nello snapshot resta il percorso, non il base64', () => {
  const s = { customShader: 'S', customImageInputs: ['tex', 'mask'], customImages: { tex: 'data:A', mask: 'data:B', vecchio: 'data:C' }, customImagePaths: { tex: '/lib/a.png' } }
  assert.deepEqual(disk(sessionImages(s, null)), { customImages: { mask: 'data:B' }, customImagePaths: { tex: '/lib/a.png' } })
  assert.deepEqual(Object.keys(s.customImages), ['tex', 'mask', 'vecchio'], 'la mappa del motore, che va alle uscite, resta intera')
  assert.deepEqual(disk(sessionImages({ customShader: undefined }, null)), {})
})
check('riavvio: i percorsi ancora in lettura non si perdono, salvo scelta nuova o altro shader', () => {
  const saved = { customShader: 'S', customImageInputs: ['tex', 'mask'], customImagePaths: { tex: '/lib/a.png', mask: '/lib/b.png' } }
  const pending = missingImages(saved)
  assert.deepEqual(pending, { shader: 'S', paths: saved.customImagePaths })
  const now = { customShader: 'S', customImageInputs: ['tex', 'mask'], customImages: {} }
  assert.deepEqual(disk(sessionImages(now, pending)), { customImagePaths: saved.customImagePaths })
  // tex read, mask still on its way
  assert.deepEqual(disk(sessionImages({ ...now, customImages: { tex: 'data:A' }, customImagePaths: { tex: '/lib/a.png' } }, pending)), { customImagePaths: saved.customImagePaths })
  // a new picture, never saved to the library, wins over the path of the old one
  assert.deepEqual(disk(sessionImages({ ...now, customImages: { tex: 'data:N' } }, pending)), { customImages: { tex: 'data:N' }, customImagePaths: { mask: '/lib/b.png' } })
  assert.deepEqual(disk(sessionImages({ ...now, customShader: 'T' }, pending)), {})
})
check('snapshot vecchio con le foto in base64: niente da rileggere', () => {
  assert.equal(missingImages({ customShader: 'S', customImages: { tex: 'data:A' }, customImagePaths: { tex: '/lib/a.png' } }), null)
  for (const bad of [{}, { customShader: 'S' }, { customShader: 'S', customImagePaths: 'x' }, { customShader: 'S', customImagePaths: { a: 7, b: '' } }, { customImagePaths: { a: '/x' } }])
    assert.equal(missingImages(bad), null, JSON.stringify(bad))
})

check('chiusura con l\'Auto VJ acceso: nello snapshot Intensita\' e push dell\'utente', () => {
  const s = { intensity: 0.75, camera: { zoom: 1.2, push: 0.35 } }
  assert.deepEqual({ ...s, ...sessionDrive(s, { intensity: 0, push: 0.1 }) }, { intensity: 0, camera: { zoom: 1.2, push: 0.1 } })
  assert.deepEqual({ ...s, ...sessionDrive(s, null) }, s, 'Auto VJ spento: niente cambia')
})

// ---- the console reloaded after a crash ----
const G = new Set(['techno', 'hard-tekno']), SEQS = [{ name: 'A', steps: [1] }, { name: 'B', steps: [1, 2, 3] }]
const P = (o, seqs = SEQS) => parseResume(typeof o === 'string' || o === null ? o : JSON.stringify(o), G, seqs)
const VJ = { genre: 'techno', picked: true, held: true, pre: { intensity: 0.1, push: 0 } }
check('ripresa: Auto VJ, scaletta e blackout come erano', () => {
  assert.deepEqual(P({ vj: VJ, seq: null, blackout: true }), { vj: VJ, seq: null, blackout: true, overlays: [] })
  assert.deepEqual(P({ vj: null, seq: { index: 1, name: 'B', step: 2 }, blackout: false }), { vj: null, seq: { index: 1, name: 'B', step: 2 }, blackout: false, overlays: [] })
})
check('ripresa: gli overlay tolti dal muro si nominano, anche da soli', () => {
  assert.deepEqual(P({ overlays: ['logo.png', 7, null] }), { vj: null, seq: null, blackout: false, overlays: ['logo.png'] })
  assert.equal(P({ overlays: 'logo' }), null)
  assert.equal(P({ overlays: [] }), null)
})
check('ripresa: record senza overlays letto uguale', () => {
  assert.deepStrictEqual(P({ vj: VJ }), { vj: VJ, seq: null, blackout: false, overlays: [] })
})
const GRAPHIC = { kind: 'image', name: 'logo.png', path: '/lib/logo.png', opacity: 0.5, scale: 0.2, offsetX: 0.1, offsetY: -0.1, visible: false, displace: 0, gifSync: 'bpm', blend: 'add', clean: true, overBlack: false, when: 'drop', keep: true }
check('ripresa: solo grafiche da rimettere, accanto ai nomi di quelle che non tornano', () => {
  assert.deepStrictEqual(P({ overlays: [GRAPHIC, 'webcam'] }), { vj: null, seq: null, blackout: false, overlays: [GRAPHIC, 'webcam'] })
})
check('ripresa: overlays ostili ripuliti campo per campo, 24 al massimo', () => {
  const bad = [null, 7, [], {}, { kind: 'image', name: 'a' }, { kind: 'webcam', name: 'a', path: '/a' }, { kind: 'text', name: 'a', text: {} }, { kind: 'image', name: 'x'.repeat(5000), path: '/a' }]
  assert.equal(P({ overlays: bad }), null)
  assert.deepStrictEqual(P({ overlays: [...bad, { kind: 'text', name: 'a', text: 'a', color: 'url(x)', path: '/etc/x', dataUrl: 'data:', fade: 0, opacity: -3, scale: 1e9, offsetX: '0', offsetY: 4, visible: 'no', displace: -1, gifSync: 'x', blend: 'diff', clean: 'si', overBlack: 1, when: 'constructor', keep: 1 }] }).overlays, [
    { kind: 'text', text: 'a', name: 'a', opacity: 0, scale: 2, offsetX: 0, offsetY: 0.5, visible: true, displace: 0, gifSync: 'beat', clean: false, overBlack: false, when: 'sempre' }])
  assert.equal(P({ overlays: Array(99).fill(GRAPHIC) }).overlays.length, 24)
})
check('ripresa: mai Auto VJ e scaletta insieme, vince la scaletta', () => {
  const both = { vj: VJ, seq: { index: 1, name: 'B', step: 0 } }
  assert.equal(P(both).vj, null)
  assert.deepEqual(P(both, []).vj, VJ, 'scaletta sparita: resta l\'Auto VJ')
})
check('ripresa: record assente, vuoto o storto = avvio normale', () => {
  for (const bad of [null, '', '{', 'null', '7', '[]', '{}', { vj: null, seq: null, blackout: false }, { blackout: 'si' }, { vj: true }, { vj: { genre: 'constructor' } },
    { seq: { index: 9, name: 'B', step: 0 } }, { seq: { index: 1, name: 'A', step: 0 } }, { seq: { index: 1, name: 'B', step: 3 } },
    { seq: { index: 1, name: 'B', step: -1 } }, { seq: { index: '1', name: 'B', step: 0 } }, { seq: { index: 1, name: 'B', step: 0.5 } }])
    assert.equal(P(bad), null, JSON.stringify(bad))
  assert.deepEqual(P({ vj: { genre: 'techno', held: 1, pre: { intensity: 'x', push: 0 } } }).vj, { genre: 'techno', picked: false, held: false, pre: null })
})
check('ripresa: colori fissi e ritmo dell\'Auto VJ tornano, rovinati si ignorano', () => {
  const more = { ...VJ, keepColors: true, pace: 0.5 }
  assert.deepEqual(P({ vj: more }).vj, more)
  assert.deepStrictEqual(P({ vj: VJ }).vj, VJ, 'record di prima: letto uguale')
  for (const bad of [{ keepColors: 'si', pace: 3 }, { keepColors: 1, pace: '2' }, { keepColors: null, pace: [2] }, { pace: NaN }])
    assert.deepStrictEqual(P({ vj: { ...VJ, ...bad } }).vj, VJ, JSON.stringify(bad))
})
check('ripresa: il record si legge una volta sola', () => {
  const store = new Map()
  globalThis.sessionStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) }
  assert.equal(takeResume(), null)
  saveResume({ vj: VJ, seq: null, blackout: false, overlays: [] })
  assert.deepEqual(P(takeResume()).vj, VJ)
  assert.equal(takeResume(), null)
  globalThis.sessionStorage = { getItem() { throw new Error('SecurityError') }, setItem() { throw new Error('SecurityError') } }
  assert.equal(takeResume(), null); saveResume({ vj: null, seq: null, blackout: true })
  delete globalThis.sessionStorage
})
check('ripartenza: lo stato dell\'Auto VJ va al telefono anche senza ripresa', () => {
  const app = readFileSync(join(REPO, 'src/renderer/App.tsx'), 'utf8')
  const effect = app.slice(app.indexOf('const r = parseResume('), app.indexOf('const upSince ='))
  assert.match(effect, /\n    }\n(    \/\/.*\n)*    try \{ window\.api\?\.sendRemoteVj\(/)
})

rmSync(out, { recursive: true, force: true })
if (failed) { console.log(`\n${failed} fallite`); process.exit(1) }
console.log('\ncheck-phoneseq: tutto ok')

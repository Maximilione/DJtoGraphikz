#!/usr/bin/env node
/**
 * Sequences: does a playlist saved by an older version still load, and does
 * playback walk it correctly?
 *
 * The migration runs on data the user already has on disk. Getting it wrong
 * silently empties somebody's setlist the night they need it, and nothing in
 * the app would report an error.
 *
 *   node scripts/check-sequences.mjs
 */
import { execFileSync } from 'child_process'
import { mkdtempSync, rmSync, writeFileSync, readFileSync, readdirSync, mkdirSync } from 'fs'
import { tmpdir } from 'os'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import assert from 'assert'

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = mkdtempSync(join(tmpdir(), 'djg-seq-'))
const bundle = join(out, 'sequences.cjs')
const playerBundle = join(out, 'player.cjs')
const mainBundle = join(out, 'ipc.cjs')

const workerBundle = join(out, 'worker.cjs')
for (const [src, dst] of [['sequences.ts', bundle], ['sequencePlayer.ts', playerBundle], ['unpack.worker.ts', workerBundle]]) {
  execFileSync('npx', ['esbuild', join(REPO, 'src/renderer/components/PresetPanel', src),
    '--bundle', '--format=cjs', '--platform=node', `--outfile=${dst}`],
    { cwd: REPO, stdio: 'pipe' })
}

const { migrate, migrateAll, clampHold, nextIndex, prevIndex, moveStep, totalHold, indexAfterRemoval, indexAfterInsert, sequencesUsing, usesHold,
  packSequences, unpackSequences, readBundle, localizeSequences, usedMedia, missingImages, isImageDataUrl, freeName, dataUrlBytes, BUNDLE_FORMAT } =
  await import('file://' + bundle)
// main's side of the same door; `electron` is only touched inside setupIpcHandlers
writeFileSync(join(out, 'electron.cjs'), 'module.exports = {}')
execFileSync('npx', ['esbuild', join(REPO, 'src/main/ipc-handlers.ts'), '--bundle', '--format=cjs', '--platform=node',
  `--alias:electron=${join(out, 'electron.cjs')}`, `--outfile=${mainBundle}`], { cwd: REPO, stdio: 'pipe' })
const { safeName, saveToLibrary, readAsset, LIBRARY_SAVE_MAX } = await import('file://' + mainBundle)
const { enterStep, clearStepOverlays, paramsFromScreen, SEQ_PREFIX } = await import('file://' + playerBundle)

const look = name => ({ name, effect: 'tunnel', post: [], colors: ['#000', '#111', '#222'] })

// --- a playlist written by v0.27 and earlier ---
const legacy = {
  name: 'Serata vecchia',
  presets: [look('uno'), look('due'), look('tre')],
  loop: false,
  autoAdvance: true,
  advanceMode: 'beats',
  advanceInterval: 16,
}
const m = migrate(legacy)
assert.equal(m.name, 'Serata vecchia')
assert.equal(m.mode, 'beats')
assert.equal(m.loop, false)
assert.deepEqual(m.steps.map(s => s.name), ['uno', 'due', 'tre'], 'ordine dei passi conservato')
assert.ok(m.steps.every(s => s.hold === 16), 'ogni passo eredita l’intervallo unico della vecchia playlist')
assert.equal(m.steps[0].preset.effect, 'tunnel', 'il look arriva intero')
console.log('vecchia playlist migrata:', m.steps.length, 'passi da', m.steps[0].hold, 'beat')

// --- a sequence already in the new shape must survive untouched ---
const modern = {
  name: 'Nuova', mode: 'timer', loop: true, defaultHold: 8,
  steps: [{ name: 'a', preset: look('a'), hold: 4 }, { name: 'b', preset: look('b'), hold: 30 }],
}
const m2 = migrate(modern)
assert.deepEqual(m2.steps.map(s => s.hold), [4, 30], 'le durate per passo restano quelle')
assert.equal(totalHold(m2), 34)

// --- junk must not throw ---
assert.equal(migrate({}).steps.length, 0)
assert.equal(migrateAll(null).length, 0)
assert.equal(migrateAll([null, undefined, { name: 'ok' }]).length, 1)

// --- a step without a usable look is dropped, the rest of the sequence loads ---
// (such a step used to reach applyPreset from a useEffect and unmount the whole app)
const dirty = migrate({ name: 'Sporca', steps: [
  null, { name: 'ok', preset: look('ok'), hold: 2 }, { name: 'senza', hold: 2 }, { preset: { effect: 'x' }, hold: 2 }, 'junk',
] })
assert.equal(dirty.steps.length, 1, 'passi senza look valido scartati')
assert.equal(dirty.steps[0].name, 'ok')
assert.equal(migrate({ presets: [null, look('a'), { effect: 'b' }] }).steps.length, 1, 'playlist vecchia con voci rotte: restano solo i look interi')
assert.equal(migrate({ steps: [{ preset: look('x'), hold: 2 }] }).steps[0].name, 'x', 'un passo senza nome prende quello del look')
assert.equal(migrate({ steps: [{ name: 'o', preset: look('o'), hold: 2, overlays: 'no' }] }).steps[0].overlays, undefined, 'overlays non lista = nessuna grafica')

// --- holds stay inside the unit's range ---
assert.equal(clampHold(999, 'beats'), 128)
assert.equal(clampHold(0, 'timer'), 1)
assert.equal(clampHold(NaN, 'timer'), 1)

// --- walking the sequence ---
assert.equal(nextIndex(0, 3, false), 1)
assert.equal(nextIndex(2, 3, true), 0, 'in loop torna al primo')
assert.equal(nextIndex(2, 3, false), -1, 'senza loop finisce')
assert.equal(nextIndex(0, 0, true), -1, 'scaletta vuota')
assert.equal(prevIndex(0, 3, true), 2)
assert.equal(prevIndex(0, 3, false), 0)

// --- reorder ---
const steps = ['a', 'b', 'c', 'd'].map(n => ({ name: n, preset: look(n), hold: 1 }))
assert.deepEqual(moveStep(steps, 0, 2).map(s => s.name), ['b', 'c', 'a', 'd'])
assert.deepEqual(moveStep(steps, 3, 0).map(s => s.name), ['d', 'a', 'b', 'c'])
assert.deepEqual(moveStep(steps, 1, 1).map(s => s.name), ['a', 'b', 'c', 'd'])
assert.deepEqual(moveStep(steps, -1, 9).map(s => s.name), ['a', 'b', 'c', 'd'], 'indici fuori range non rompono nulla')

// --- deleting a sequence must not make the editor save over another one ---
assert.equal(indexAfterRemoval(3, 1), 2, 'cancellandone una prima, quella aperta scala di uno')
assert.equal(indexAfterRemoval(1, 3), 1, 'cancellandone una dopo, l’indice non cambia')
assert.equal(indexAfterRemoval(2, 2), -1, 'cancellata proprio quella aperta')
assert.equal(indexAfterRemoval(-1, 0), -1, 'nessuna scaletta aperta')
// delete + Annulla + Salva: the draft must land on the sequence it came from
for (const [open, gone] of [[2, 0], [0, 2], [1, 1], [1, 0], [-1, 0]]) {
  assert.equal(indexAfterInsert(indexAfterRemoval(open, gone), gone), open === gone ? -1 : open, `aperta ${open}, eliminata e ripristinata ${gone}`)
}

// --- sequences saved before step graphics existed: no `overlays`, still load ---
assert.equal(m2.steps[0].overlays, undefined, 'niente grafica inventata su un passo vecchio')
const withGfx = migrate({
  name: 'Con grafica', mode: 'track', loop: true, defaultHold: 8,
  steps: [{ name: 'a', preset: look('a'), hold: 4, overlays: [
    { kind: 'image', name: 'logo.png', path: '/lib/logo.png', opacity: 0.8, scale: 0.5, offsetX: 0.1, offsetY: -0.2 },
  ] }],
})
assert.equal(withGfx.mode, 'track')
assert.equal(withGfx.steps[0].overlays.length, 1, 'la grafica del passo sopravvive alla migrazione')
assert.equal(migrate({ mode: 'manual' }).mode, 'manual')
assert.equal(migrate({ mode: 'bogus' }).mode, 'timer', 'un modo sconosciuto torna a timer')

// --- hold is ignored in track/manual, but must not break ---
assert.equal(usesHold('timer'), true)
assert.equal(usesHold('beats'), true)
assert.equal(usesHold('track'), false)
assert.equal(usesHold('manual'), false)
assert.equal(clampHold(5000, 'track'), 120, 'hold clampato come secondi anche dove non conta')
assert.equal(clampHold(NaN, 'manual'), 1)
console.log('modi track/manual: hold ignorato, migrazione senza overlays ok')

// --- player: a step's graphics come up on enter and go down on leave,
//     the user's own overlays are never touched ---
const params = ({ opacity, scale, offsetX, offsetY, gifSync } = {}) => ({ opacity, scale, offsetX, offsetY, gifSync })
function fakeHost() {
  const items = [{ id: 'overlay_user', name: 'mio.png', opacity: 1, scale: 0.3, offsetX: 0, offsetY: 0, gifSync: 'beat' }]
  const log = []
  return {
    items, log,
    getOverlays: () => items,
    removeOverlay(id) { const i = items.findIndex(o => o.id === id); if (i >= 0) items.splice(i, 1); log.push('rm ' + id) },
    // no updateOverlay: it reaches the outputs 33 ms after the add, and until
    // then they would paint the graphic centred, small and full
    async addOverlay(name, dataUrl, id, init) { items.push({ ...params(init), id, name, dataUrl }); log.push('add ' + id) },
    addTextOverlay(text, opts, id, init) { items.push({ ...params(init), id, name: text, color: opts?.color }); log.push('text ' + id) },
  }
}
const seqIds = host => host.items.map(o => o.id).filter(id => id.startsWith(SEQ_PREFIX))
const readPath = async (path) => 'data:image/png;base64,' + path

const host = fakeHost()
const stepA = { overlays: [
  { kind: 'image', name: 'logo.png', path: '/lib/logo.png', opacity: 0.8, scale: 0.5, offsetX: 0.1, offsetY: -0.2 },
  { kind: 'gif', name: 'loop.gif', path: '/lib/loop.gif', opacity: 1, scale: 0.3, offsetX: 0, offsetY: 0, gifSync: 'bpm' },
  { kind: 'text', name: 'DROP', text: 'DROP', color: '#ff0000', opacity: 1, scale: 0.4, offsetX: 0, offsetY: 0.3 },
] }
await enterStep(host, stepA, readPath)
assert.equal(seqIds(host).length, 3, 'tre grafiche del passo a schermo')
assert.ok(host.items.some(o => o.id === 'overlay_user'), 'l’overlay dell’utente resta')
const logo = host.items.find(o => o.name === 'logo.png')
assert.deepEqual([logo.opacity, logo.scale, logo.offsetX, logo.offsetY], [0.8, 0.5, 0.1, -0.2], 'parametri del passo applicati')
assert.equal(logo.dataUrl, 'data:image/png;base64,/lib/logo.png', 'l’immagine viene letta dal percorso in libreria')
assert.equal(host.items.find(o => o.name === 'loop.gif').gifSync, 'bpm', 'gifSync del passo applicato')
const drop = host.items.find(o => o.name === 'DROP')
assert.equal(drop.color, '#ff0000', 'testo col suo colore')
assert.deepEqual([drop.scale, drop.offsetY], [0.4, 0.3], 'il testo nasce già al suo posto')
assert.equal(host.log.filter(l => l.startsWith('rm')).length, 0, 'primo ingresso: niente da togliere')

// next step with no graphics: clean screen from sequence overlays, user's untouched
await enterStep(host, { overlays: undefined }, readPath)
assert.equal(seqIds(host).length, 0, 'passo senza grafica = schermo pulito dalle grafiche di scaletta')
assert.ok(host.items.some(o => o.id === 'overlay_user'), 'l’overlay dell’utente resta anche dopo')
assert.ok(!host.log.includes('rm overlay_user'), 'mai rimosso l’overlay dell’utente')

// enter → leave order: the new step removes the old step's ids BEFORE adding its own
const host2 = fakeHost()
await enterStep(host2, stepA, readPath)
host2.log.length = 0
await enterStep(host2, { overlays: [stepA.overlays[2]] }, readPath)
const firstAdd = host2.log.findIndex(l => l.startsWith('text') || l.startsWith('add'))
const lastRm = host2.log.map((l, i) => (l.startsWith('rm') ? i : -1)).filter(i => i >= 0).pop()
assert.ok(lastRm < firstAdd, 'prima si tolgono le vecchie, poi si aggiungono le nuove')
assert.equal(seqIds(host2).length, 1)

// a step left while its image was still loading must not land on the next one
const host3 = fakeHost()
let alive = true
const slow = enterStep(host3, { overlays: [stepA.overlays[0]] }, p => new Promise(r => setTimeout(() => r('data:' + p), 10)), () => alive)
alive = false
await slow
assert.equal(seqIds(host3).length, 0, 'immagine arrivata in ritardo: tolta subito')

// a step left while its image was still loading: nothing of that step may
// come up afterwards, not even its text overlay after the image failed
const host5 = fakeHost()
let alive5 = true
const slow5 = enterStep(host5, { overlays: [stepA.overlays[0], stepA.overlays[2]] },
  () => new Promise((_, rej) => setTimeout(() => rej(new Error('ENOENT')), 10)), () => alive5, n => assert.fail(`passo lasciato, avviso su ${n}`))
alive5 = false
await slow5
assert.equal(seqIds(host5).length, 0, 'passo lasciato: niente testo aggiunto dopo un’immagine fallita')

// the images of a step are read together, and still added in the step's order
const host6 = fakeHost()
let inFlight = 0, maxInFlight = 0
const togetherRead = p => {
  inFlight++; maxInFlight = Math.max(maxInFlight, inFlight)
  return new Promise(r => setTimeout(() => { inFlight--; r('data:' + p) }, p.endsWith('logo.png') ? 8 : 2))
}
await enterStep(host6, { overlays: [stepA.overlays[0], stepA.overlays[1], stepA.overlays[2]] }, togetherRead)
assert.equal(maxInFlight, 2, 'le immagini del passo si leggono insieme, non una dopo l’altra')
assert.deepEqual(host6.items.filter(o => o.id.startsWith(SEQ_PREFIX)).map(o => o.name), ['logo.png', 'loop.gif', 'DROP'], 'aggiunte nell’ordine del passo anche se la seconda arriva prima')

// a missing file skips that graphic, the rest of the step still comes up
const host4 = fakeHost(), missing = []
await enterStep(host4, { overlays: [stepA.overlays[0], stepA.overlays[2]] }, async () => { throw new Error('ENOENT') }, undefined, n => missing.push(n))
assert.equal(seqIds(host4).length, 1, 'file mancante: le altre grafiche del passo escono lo stesso')
assert.deepEqual(missing, ['logo.png'], 'e chi la guarda viene a saperlo, una volta')
// a picture that reads but does not decode is just as missing
missing.length = 0
await enterStep({ ...fakeHost(), addOverlay: async () => { throw new Error('decode') } }, { overlays: [stepA.overlays[0]] }, readPath, undefined, n => missing.push(n))
assert.deepEqual(missing, ['logo.png'])

// stop = clear
clearStepOverlays(host2)
assert.equal(seqIds(host2).length, 0, 'stop toglie le grafiche di scaletta')
assert.ok(host2.items.some(o => o.id === 'overlay_user'))

// "as it is now": on-screen params win over the defaults
assert.deepEqual(paramsFromScreen([{ name: 'logo.png', opacity: 0.4, scale: 1.2, offsetX: 0.2, offsetY: 0.1, gifSync: 'free' }], 'logo.png'),
  { opacity: 0.4, scale: 1.2, offsetX: 0.2, offsetY: 0.1, gifSync: 'free' })
assert.deepEqual(paramsFromScreen([], 'logo.png'), { opacity: 1, scale: 0.3, offsetX: 0, offsetY: 0 }, 'non a schermo: default centrati')
// blend, clean and overBlack: from the screen to the step, to the stored file and back, to the wall
{
  const looks = { blend: 'screen', clean: true, overBlack: true }
  const at = { name: 'logo.png', opacity: 0.4, scale: 1.2, offsetX: 0.2, offsetY: 0.1, gifSync: 'free' }
  assert.deepEqual(paramsFromScreen([{ ...at, ...looks }], 'logo.png'), { opacity: 0.4, scale: 1.2, offsetX: 0.2, offsetY: 0.1, gifSync: 'free', ...looks })
  assert.deepEqual(paramsFromScreen([{ ...at, blend: 'mix', clean: false, overBlack: false }], 'logo.png'), paramsFromScreen([at], 'logo.png'), 'valori normali: niente di nuovo nel passo')
  const store = overlays => migrate(JSON.parse(JSON.stringify({ name: 's', steps: [{ name: 'a', preset: look('a'), hold: 1, overlays }] }))).steps[0].overlays
  const [img, txt] = store([{ ...stepA.overlays[0], ...looks }, { ...stepA.overlays[2], ...looks, blend: 'add' }])
  assert.deepEqual([img, txt], [{ ...stepA.overlays[0], ...looks }, { ...stepA.overlays[2], ...looks, blend: 'add' }], 'andata e ritorno')
  assert.deepEqual(store(stepA.overlays), stepA.overlays, 'una scaletta vecchia si legge identica')
  assert.deepEqual(store([{ ...stepA.overlays[0], blend: 'boh', clean: 'si', overBlack: 1 }]), [stepA.overlays[0]], 'valori ignoti = predefinito')
  const got = []
  await enterStep({ getOverlays: () => [], removeOverlay() {}, addOverlay: async (_n, _d, _id, init) => { got.push(init) }, addTextOverlay: (_t, _o, _id, init) => { got.push(init) } }, { overlays: [img, txt] }, readPath)
  assert.deepEqual(got.map(({ blend, clean, overBlack }) => ({ blend, clean, overBlack })), [looks, { ...looks, blend: 'add' }], 'arrivano al motore gia\' alla nascita')
}

// what an overlay put up by hand is born as: texts and PNGs over the effects, the rest in the scene
{
  const lib = join(out, 'overlayLibrary.cjs')
  execFileSync('npx', ['esbuild', join(REPO, 'src/renderer/overlayLibrary.ts'), '--bundle', '--format=cjs', '--platform=node', `--outfile=${lib}`], { cwd: REPO, stdio: 'pipe' })
  const { addLibraryOverlay, addNewImage, addText, libraryPathOf } = await import('file://' + lib)
  let n = 0
  const eng = {
    addOverlay: async (name, _d, _id, init) => ({ id: 'o' + ++n, name, clean: !!init?.clean }),
    addTextOverlay: (name, _o, _id, init) => ({ id: 'o' + ++n, name, clean: !!init?.clean }),
    addVideoOverlay: async (name, _s, _id, init) => ({ id: 'o' + ++n, name, clean: !!init?.clean }),
  }
  globalThis.FileReader = class { readAsDataURL() { this.result = 'data:x'; this.onload() } }
  globalThis.window = { api: { readFile: async () => new Uint8Array(1), librarySave: async name => ({ name, path: '/lib/2-' + name, created: true }) } }
  for (const [name, clean] of [['logo.png', true], ['LOGO.PNG', true], ['logo.svg', true], ['foto.webp', false], ['loop.gif', false], ['foto.jpg', false], ['clip.mp4', false]]) {
    const o = await addLibraryOverlay(eng, { name, path: '/lib/' + name })
    assert.equal(o.clean, clean, name + ' dalla libreria')
    assert.equal(libraryPathOf(o.id), '/lib/' + name)
  }
  assert.equal(addText(eng, 'DROP', { color: '#fff' }).clean, true, 'testo')
  assert.equal(libraryPathOf('o' + n), undefined, 'un testo non ha file')
  const failed = []
  await addNewImage(eng, 'nuovo.png', 'data:x', e => failed.push(e))
  assert.equal(libraryPathOf('o' + n), '/lib/2-nuovo.png', 'il percorso e\' quello che dice la libreria')
  window.api.librarySave = async () => { throw new Error('disco pieno') }
  await addNewImage(eng, 'altro.png', 'data:x', e => failed.push(e))
  assert.deepEqual([failed.length, libraryPathOf('o' + n)], [1, undefined], 'non salvato: sul muro si\', in libreria no, e si sa')
  delete globalThis.window; delete globalThis.FileReader
}
console.log('player: grafiche del passo con prefisso', SEQ_PREFIX, 'entrano/escono, overlay utente intatti')

{
  const uses = (name, steps) => migrate({ name, steps: steps.map(s => ({ hold: 1, ...s, preset: { ...look('p'), ...s.preset } })) })
  const lists = [uses('a', [{ overlays: [stepA.overlays[0]] }, { overlays: [stepA.overlays[0]] }]),
    uses('b', [{ preset: { customImagePaths: { tex: '/lib/logo.png' } } }]), uses('c', [{ overlays: [stepA.overlays[2]] }])]
  assert.equal(sequencesUsing(lists, '/lib/logo.png'), 2, 'grafica di passo o immagine dello shader; una scaletta conta una volta')
  assert.equal(sequencesUsing(lists, '/lib/altro.png'), 0)
}

// --- S12: an exported setlist carries its images, and gets them back elsewhere ---
{
  const files = {
    '/lib/logo.png': Uint8Array.from([137, 80, 78, 71, 1, 2, 3]),
    '/lib/loop.gif': Uint8Array.from({ length: 70000 }, (_, i) => i % 251),   // past one base64 slice
    '/lib/huge.gif': new Uint8Array(2000),
  }
  const reads = []
  const read = async p => { reads.push(p); if (!files[p]) throw new Error('ENOENT'); return files[p] }
  const g = (name, extra = {}) => ({ kind: name.endsWith('.gif') ? 'gif' : 'image', name, path: '/lib/' + name, opacity: 1, scale: 1, offsetX: 0, offsetY: 0, ...extra })
  const txt = { kind: 'text', name: 'DROP', text: 'DROP', opacity: 1, scale: 1, offsetX: 0, offsetY: 0 }
  const seqs = [migrate({
    name: 'Portatile', mode: 'timer', loop: true, defaultHold: 8,
    steps: [
      { name: 'a', preset: look('a'), hold: 4, overlays: [g('logo.png'), g('loop.gif', { gifSync: 'bpm' }), txt] },
      { name: 'b', preset: look('b'), hold: 4, overlays: [g('logo.png'), g('huge.gif'), g('gone.png')] },
      { name: 'c', preset: look('c'), hold: 4 },
    ],
  })]

  const library = Object.entries(files).map(([path, b]) => ({ path, size: b.length })).concat({ path: '/lib/gone.png' })
  const noTick = async () => {}
  const open = async r => ({ ...r, bundle: JSON.parse(await new Blob(r.parts).text()) })

  const small = await open(await packSequences(seqs, read, { library, cap: 1000, tick: noTick }))
  assert.equal(small.bundle.format, BUNDLE_FORMAT)
  assert.deepEqual(Object.keys(small.bundle.media).sort(), ['logo.png'], 'sopra il tetto (1000 byte qui) resta fuori')
  assert.deepEqual(small.skipped.sort(), ['gone.png', 'huge.gif', 'loop.gif'], 'troppo grande o illeggibile: saltata e nominata')
  assert.deepEqual(reads, ['/lib/logo.png', '/lib/gone.png'], 'letta una volta sola; un file che la libreria dice troppo grande non viene nemmeno letto')

  // with the real cap everything readable is in, byte for byte
  const full = await open(await packSequences(seqs, read, { library }))
  assert.deepEqual(full.skipped, ['gone.png'])
  assert.equal(full.embedded, 3)
  for (const name of ['logo.png', 'loop.gif', 'huge.gif']) {
    const url = full.bundle.media[name]
    assert.ok(url.startsWith(`data:image/${name.split('.').pop()};base64,`), 'data URL col tipo giusto')
    assert.deepEqual(Uint8Array.from(Buffer.from(url.split(',')[1], 'base64')), files['/lib/' + name], name + ' identica dopo il giro')
    assert.equal(dataUrlBytes(url), files['/lib/' + name].length, 'dimensione letta dal data URL')
  }
  const fo = full.bundle.sequences[0].steps[0].overlays
  assert.deepEqual(fo.map(o => [o.media, o.path]), [['logo.png', undefined], ['loop.gif', undefined], [undefined, undefined]], 'nel file la grafica nomina la sua immagine, non il percorso di questo computer')
  assert.equal(full.bundle.sequences[0].steps[1].overlays[2].path, '/lib/gone.png', 'quella non inclusa tiene il percorso')
  // the total cap also stops the file from growing without end
  const tight = await packSequences(seqs, read, { library, cap: 1e9, totalCap: 70010, tick: noTick })
  assert.deepEqual(tight.skipped.sort(), ['gone.png', 'huge.gif'], 'oltre il tetto complessivo: saltata')

  // the other computer: through JSON, media saved under local paths, steps re-pointed
  const back = unpackSequences(full.bundle)
  assert.equal(back.sequences.length, 1)
  assert.deepEqual([...back.media.keys()].sort(), ['huge.gif', 'logo.png', 'loop.gif'])
  assert.deepEqual([...usedMedia(back.sequences)].sort(), ['huge.gif', 'logo.png', 'loop.gif'])
  const saved = new Map([['logo.png', 'C:\\lib\\logo.png'], ['loop.gif', 'C:\\lib\\loop-2.gif']])
  const there = localizeSequences(back.sequences, saved, new Set())
  const [a, b, c] = there.sequences[0].steps
  assert.deepEqual(a.overlays.map(o => o.path), ['C:\\lib\\logo.png', 'C:\\lib\\loop-2.gif', undefined], 'i passi puntano alla libreria locale; il testo non ha percorso')
  assert.equal(a.overlays[1].gifSync, 'bpm', 'i parametri della grafica restano')
  assert.deepEqual(b.overlays.map(o => o.path), ['C:\\lib\\logo.png'], 'quello che non è stato salvato non tiene un percorso straniero: la grafica cade, il passo resta')
  assert.equal(c.overlays, undefined)
  assert.deepEqual([there.repointed, there.kept, there.dropped], [3, 0, 2], 'il conto di cosa è successo, per il messaggio')
  assert.ok(there.sequences[0].steps.every(s => (s.overlays ?? []).every(o => !o.dataUrl && !o.media)), 'in storage resta solo il percorso')
  assert.equal(back.sequences[0].steps[0].overlays[0].media, 'logo.png', 'localizeSequences non tocca l’originale')
  // back on the computer that exported: the oversized file is still in its library, and found again
  const home = localizeSequences(unpackSequences(small.bundle).sequences, new Map([['logo.png', '/lib/logo.png']]), new Set(Object.keys(files)))
  assert.deepEqual([home.repointed, home.kept, home.dropped], [2, 2, 1])

  // an export from before S12 is a bare array, and still loads; so does this week's, keyed by name with the path left in
  const old = unpackSequences(JSON.parse(JSON.stringify(seqs)))
  assert.equal(old.sequences[0].steps.length, 3)
  assert.equal(old.media.size, 0)
  assert.equal(unpackSequences([legacy]).sequences[0].steps.length, 3, 'anche la vecchia playlist dentro un vecchio export')
  assert.equal(localizeSequences(old.sequences, new Map(), new Set(Object.keys(files))).kept, 4, 'un vecchio export reimportato qui ritrova i file della libreria')
  const week = unpackSequences({ format: BUNDLE_FORMAT, version: 2, sequences: JSON.parse(JSON.stringify(seqs)), media: { 'logo.png': full.bundle.media['logo.png'] } })
  assert.equal(localizeSequences(week.sequences, new Map([['logo.png', '/qui/logo.png']]), new Set()).sequences[0].steps[0].overlays[0].path, '/qui/logo.png', 'export 0.85: chiave = nome')

  // two different logo.png, mine too big for the file: it must not come back as the friend's
  const logos = { '/a/logo.png': new Uint8Array(2000), '/a/logo-2.png': Uint8Array.from([7]) }
  const pair = [migrate({ name: 'due loghi', steps: ['/a/logo.png', '/a/logo-2.png'].map(path => ({ preset: look('p'), overlays: [g('logo.png', { path })] })) })]
  const pack = await open(await packSequences(pair, async p => logos[p], { library: Object.keys(logos).map(path => ({ path })), cap: 1000, tick: noTick }))
  const pathsOf = r => r.sequences[0].steps.map(s => s.overlays[0]?.path)
  assert.deepEqual(pathsOf(localizeSequences(unpackSequences(pack.bundle).sequences, new Map([['logo.png', '/a/logo-2.png']]), new Set(Object.keys(logos)))), ['/a/logo.png', '/a/logo-2.png'], 'stesso computer: ognuno il suo')
  const away = localizeSequences(unpackSequences(pack.bundle).sequences, new Map([['logo.png', '/b/logo.png']]), new Set())
  assert.deepEqual([pathsOf(away), away.dropped], [[undefined, '/b/logo.png'], 1], 'altrove: quella non inclusa cade e viene contata')

  // the presets export picked by mistake, and steps whose look is not valid
  assert.deepEqual(unpackSequences([look('A'), look('B')]).sequences, [], 'i preset non diventano scalette vuote')
  const holes = unpackSequences([{ name: 'x', steps: [{ preset: look('a') }, { preset: { name: 'senza colori' } }, null] }])
  assert.deepEqual([holes.sequences[0].steps.length, holes.badSteps], [1, 2], 'i passi scartati si contano')

  const withPic = { ...look('isf'), customImagePaths: { tex: '/lib/logo.png' } }
  assert.equal(missingImages([look('a'), withPic, { ...look('b'), customImagePaths: 'rotto' }], new Set()), 1, 'preset con immagini fuori dal file')
  assert.equal(missingImages([withPic], new Set(['/lib/logo.png'])), 0)

  // a hostile or broken file: nothing that is not a base64 image gets near the library
  const png = 'data:image/png;base64,AAAA'
  const bad = unpackSequences({ format: BUNDLE_FORMAT, version: 2, sequences: seqs, media: { 'a.png': 'file:///etc/passwd', 'b.png': 7, 'c.html': 'data:text/html;base64,PGI+', 'd.png': png, 'evil.html': png, '..': png, 'e.png': 'data:image/png;base64,AA AA', 'f.png': 'data:image/png;base64,' } })
  assert.deepEqual([...bad.media.keys()], ['d.png'])
  assert.deepEqual(bad.refused.sort(), ['..', 'a.png', 'b.png', 'c.html', 'e.png', 'evil.html', 'f.png'], 'e chi importa sa cosa è stato rifiutato')
  for (const junk of [null, 7, 'x', {}, { sequences: 'no' }]) {
    const u = unpackSequences(junk)
    assert.deepEqual([u.sequences, u.media.size, u.refused], [[], 0, []])
  }
  // names that an object would answer for by itself
  const proto = unpackSequences(JSON.parse(`{"sequences":[],"media":{"__proto__":"${png}","toString.png":"${png}"}}`))
  assert.deepEqual([...proto.media.keys()], ['toString.png'])
  assert.equal({}.polluted, undefined)

  // caps on import: per file and in total, read off the string length — nothing decoded, no regex over megabytes
  const big = 'data:image/png;base64,' + 'A'.repeat(12 * 1024 * 1024)   // 9 MB decoded
  // the best of five: a pause of the machine hits one call, a real scan of 12 MB is slow in all of them
  let capped, best = Infinity
  for (let n = 0; n < 5; n++) {
    const t0 = performance.now()
    capped = unpackSequences({ sequences: [], media: { 'big.png': big, 'ok.png': png } })
    best = Math.min(best, performance.now() - t0)
  }
  assert.ok(best < 5, `la validazione non scorre il file intero (${best.toFixed(1)} ms)`)
  assert.deepEqual([[...capped.media.keys()], capped.refused], [['ok.png'], ['big.png']], 'oltre 8 MB: rifiutata prima di arrivare a main')
  const mb3 = 'data:image/png;base64,' + 'A'.repeat(4 * 1024 * 1024)
  const sum = unpackSequences({ sequences: [], media: { '1.png': mb3, '2.png': mb3, '3.png': mb3, '4.png': png } }, 8 * 1024 * 1024, 7 * 1024 * 1024)
  assert.deepEqual([[...sum.media.keys()], sum.refused], [['1.png', '2.png', '4.png'], ['3.png']], 'tetto complessivo anche in import')
  assert.ok(isImageDataUrl(png) && isImageDataUrl('data:image/svg+xml;base64,PHN2Zz4='))
  for (const no of ['https://x/y.png', 'data:image/png;base64,', 'data:text/html;base64,AAAA', 'data:image/png,AAAA', png + '\n<script>', null, 7]) assert.ok(!isImageDataUrl(no), String(no))

  // hostile paths: an imported graphic never keeps a path of its own choosing
  const evil = unpackSequences({ format: BUNDLE_FORMAT, version: 2, media: {}, sequences: [{ name: 'x', steps: [{
    name: 'st', preset: look('p'), hold: 4, thumb: 'https://tracker.example/pixel.gif',
    overlays: [null, 7, { kind: 'exe', name: 'x' }, g('k.png', { path: '/etc/hosts' }), g('toString', { path: '/etc/passwd' }), g('z.png', { path: '/dev/zero' }),
      g('w.png', { path: undefined, dataUrl: 'https://tracker.example/w.png' }), g('in.png', { path: '/etc/hosts', dataUrl: png }), g('mine.png', { path: '/lib/logo.png' }), txt],
  }, { name: 'ok', preset: look('p'), hold: 4, thumb: 'data:image/jpeg;base64,AAAA' }] }] })
  assert.equal(evil.sequences[0].steps[0].thumb, undefined, 'una miniatura remota sarebbe un segnale a un server: via')
  assert.equal(evil.sequences[0].steps[1].thumb, 'data:image/jpeg;base64,AAAA')
  assert.equal(evil.sequences[0].steps[0].overlays.length, 7, 'null e forme sconosciute non arrivano nemmeno al passo')
  const tame = localizeSequences(evil.sequences, new Map(), new Set(['/lib/logo.png']))
  assert.equal(tame.sequences[0].steps.length, 2, 'i passi restano')
  assert.deepEqual(tame.sequences[0].steps[0].overlays.map(o => [o.name, o.path, !!o.dataUrl]), [['in.png', undefined, true], ['mine.png', '/lib/logo.png', false], ['DROP', undefined, false]])
  assert.deepEqual([tame.repointed, tame.kept, tame.dropped], [0, 1, 4])
  // …and an older import that already stored such a path: export reads library files only
  const seen = []
  const leak = await open(await packSequences(evil.sequences, async p => { seen.push(p); return files[p] ?? Uint8Array.from([1]) }, { library, tick: noTick }))
  assert.deepEqual(seen, ['/lib/logo.png'], '/etc/hosts e /dev/zero non vengono mai letti')
  assert.deepEqual([Object.keys(leak.bundle.media), leak.outside], [['mine.png'], 3])
  // null overlays in storage must not throw at play time either
  const hostN = fakeHost()
  await enterStep(hostN, migrate({ steps: [{ preset: look('p'), overlays: [null, txt] }] }).steps[0], async () => '')
  assert.equal(seqIds(hostN).length, 1)

  // two different files with the same name (and one called like an Object method) stay two pictures
  const twins = [migrate({ name: 't', steps: [{ name: '1', preset: look('a'), overlays: [g('logo.png', { path: '/A/logo.png' }), g('LOGO.PNG', { path: '/B/LOGO.PNG' }), g('toString', { path: '/A/toString' }), g('logo.png', { path: '/A/logo.png' })] }] })]
  const twinFiles = { '/A/logo.png': Uint8Array.from([1]), '/B/LOGO.PNG': Uint8Array.from([2, 2]), '/A/toString': Uint8Array.from([3]) }
  const tw = await open(await packSequences(twins, async p => twinFiles[p], { library: Object.keys(twinFiles).map(path => ({ path })), tick: noTick }))
  assert.deepEqual(Object.keys(tw.bundle.media), ['logo.png', 'LOGO-2.PNG', 'toString'], 'chiavi distinte anche a meno di maiuscole')
  assert.deepEqual(tw.bundle.sequences[0].steps[0].overlays.map(o => o.media), ['logo.png', 'LOGO-2.PNG', 'toString', 'logo.png'])
  assert.equal(Buffer.from(tw.bundle.media['LOGO-2.PNG'].split(',')[1], 'base64').length, 2, 'ognuna con i suoi byte')
  const twBack = localizeSequences(unpackSequences(tw.bundle).sequences, new Map([['logo.png', '/L/logo.png'], ['LOGO-2.PNG', '/L/LOGO-2.PNG']]), new Set())
  assert.deepEqual(twBack.sequences[0].steps[0].overlays.map(o => o.path), ['/L/logo.png', '/L/LOGO-2.PNG', '/L/logo.png'], 'toString non è una PNG: rifiutata, grafica scartata')

  assert.equal(freeName('logo.png', ['logo.png']), 'logo-2.png')
  assert.equal(freeName('logo.png', ['logo.png', 'LOGO-2.png']), 'logo-3.png')
  assert.equal(freeName('senzaestensione', []), 'senzaestensione-2')
  console.log('export portatile: media nel file, tetti in export e import, percorsi ostili scartati, omonimi distinti, vecchi formati ancora importabili')
}

// --- N7: the custom shader's pictures travel with the setlist like the step graphics ---
{
  const files = { '/lib/tex.png': Uint8Array.from([137, 80, 78, 71, 9]), '/lib/logo.png': Uint8Array.from([137, 80, 78, 71, 7]) }
  const library = Object.entries(files).map(([path, b]) => ({ path, size: b.length }))
  const shader = { ...look('isf'), customShader: 'void main(){}', customImageInputs: ['inputImage', 'mask', 'far', 'empty'],
    customImagePaths: { inputImage: '/lib/tex.png', mask: '/lib/logo.png', far: '/elsewhere/x.png', empty: '' } }
  const seqs = [migrate({ name: 'Shader', steps: [
    { name: 's', preset: shader, hold: 4, overlays: [{ kind: 'image', name: 'logo.png', path: '/lib/logo.png', opacity: 1, scale: 1, offsetX: 0, offsetY: 0 }] },
  ] })]
  const reads = []
  const r = await packSequences(seqs, async p => { reads.push(p); return files[p] }, { library, tick: async () => {} })
  const bundle = JSON.parse(await new Blob(r.parts).text())
  assert.deepEqual(reads.sort(), ['/lib/logo.png', '/lib/tex.png'], 'ogni file della libreria letto una volta, anche se usato da grafica e shader')
  assert.equal(r.outside, 1, 'il percorso fuori dalla libreria non viene letto')
  assert.deepEqual(Object.keys(bundle.media).sort(), ['logo.png', 'tex.png'])
  const p = bundle.sequences[0].steps[0].preset
  assert.deepEqual(p.customImageMedia, { inputImage: 'tex.png', mask: 'logo.png' }, 'nel file lo shader nomina le sue immagini')
  assert.deepEqual(p.customImagePaths, { far: '/elsewhere/x.png', empty: '' }, 'resta il percorso solo di quella non inclusa')
  assert.equal(bundle.sequences[0].steps[0].overlays[0].media, 'logo.png', 'stessa immagine, stessa chiave della grafica')

  const back = unpackSequences(bundle)
  assert.deepEqual([...usedMedia(back.sequences)].sort(), ['logo.png', 'tex.png'], 'le immagini dello shader contano come usate')
  const there = localizeSequences(back.sequences, new Map([['tex.png', 'C:\\lib\\tex.png'], ['logo.png', 'C:\\lib\\logo.png']]), new Set())
  const lp = there.sequences[0].steps[0].preset
  assert.deepEqual(lp.customImagePaths, { inputImage: 'C:\\lib\\tex.png', mask: 'C:\\lib\\logo.png', empty: '' }, 'lo shader punta alla libreria locale; il percorso straniero cade')
  assert.equal(lp.customImageMedia, undefined, 'in storage niente chiavi del file')
  assert.deepEqual([there.repointed, there.kept, there.dropped], [3, 0, 1])
  assert.equal(lp.customShader, 'void main(){}', 'il resto del look intatto')

  // trust boundary: a hostile file cannot smuggle a path or a non-string past import
  const evil = unpackSequences({ format: BUNDLE_FORMAT, version: 2, media: {}, sequences: [{ name: 'x', steps: [{ name: 'e', hold: 1,
    preset: { ...look('e'), customImagePaths: { a: '/etc/passwd.png', b: 7, c: '' }, customImageMedia: JSON.parse('{"__proto__":"x.png","d":{"o":1}}') } }] }] })
  const ep = evil.sequences[0].steps[0].preset
  assert.deepEqual(ep.customImagePaths, { a: '/etc/passwd.png', c: '' }, 'solo stringhe; vuota = nessuna immagine')
  assert.deepEqual(Object.keys(ep.customImageMedia), ['__proto__'], '__proto__ resta una chiave qualunque')
  assert.equal(Object.getPrototypeOf(ep.customImageMedia), Object.prototype)
  const tame = localizeSequences(evil.sequences, new Map(), new Set())
  assert.deepEqual(tame.sequences[0].steps[0].preset.customImagePaths, { c: '' }, 'nessun percorso del file sopravvive da solo')
  assert.equal(tame.dropped, 2)
  // a look without shader pictures goes through untouched
  assert.equal(localizeSequences([migrate({ name: 'y', steps: [{ name: 'p', preset: look('p'), hold: 1 }] })], new Map(), new Set()).sequences[0].steps[0].preset.customImagePaths, undefined)
  console.log('N7: immagini dello shader custom nel file della scaletta e riportate alla libreria all\'import')
}

// --- main: the library never writes over the user's file, and asset:read-file reads media only ---
{
  const dir = join(out, 'assets')
  mkdirSync(dir)
  const url = bytes => 'data:image/png;base64,' + Buffer.from(bytes).toString('base64')
  writeFileSync(join(dir, 'logo.png'), 'IL LOGO DELL’UTENTE')
  assert.equal(safeName('x/logo.png'), 'logo.png')
  assert.equal(safeName('../../a<b>.png'), 'a_b_.png')

  const first = await saveToLibrary(dir, 'x/logo.png', url('altro'))
  assert.deepEqual([first.name, first.created], ['logo-2.png', true], 'stesso nome, altra immagine: accanto, mai sopra')
  assert.equal(readFileSync(join(dir, 'logo.png'), 'utf8'), 'IL LOGO DELL’UTENTE')
  const upper = await saveToLibrary(dir, 'LOGO.PNG', url('terza'))
  assert.equal(upper.name, 'LOGO-3.PNG', 'LOGO.PNG su un disco che non distingue le maiuscole sarebbe logo.png')
  const again = await saveToLibrary(dir, 'Logo.png', url('altro'))
  assert.deepEqual([again.name, again.created], ['logo-2.png', false], 'stessi byte (confronto vero, non la dimensione): è già qui')
  const sameSize = await saveToLibrary(dir, 'logo.png', url('ALTRO'))
  assert.deepEqual([sameSize.name, sameSize.created], ['logo-4.png', true], 'stessa dimensione, altro contenuto: non è la stessa immagine')
  const dupA = await saveToLibrary(dir, 'a/dup.png', url('A')), dupB = await saveToLibrary(dir, 'b/dup.png', url('BB'))
  assert.deepEqual([dupA.name, dupB.name], ['dup.png', 'dup-2.png'], 'a/dup.png e b/dup.png non si pestano')
  const forced = await saveToLibrary(dir, 'dup.png', url('CCC'), true)
  assert.deepEqual([forced.name, forced.created, readFileSync(join(dir, 'dup.png'), 'utf8')], ['dup.png', false, 'CCC'], 'sovrascrive solo chi lo chiede')
  for (const name of ['evil.html', '..', '.nascosto.png', 'senzaestensione', 'x.png/..']) await assert.rejects(saveToLibrary(dir, name, url('x')), name)
  await assert.rejects(saveToLibrary(dir, 'n.png', 'file:///etc/passwd'))
  // refused on the length of the string, before any decode
  const before = process.memoryUsage().arrayBuffers
  await assert.rejects(saveToLibrary(dir, 'n.png', 'data:image/png;base64,' + 'A'.repeat(Math.ceil(LIBRARY_SAVE_MAX * 4 / 3) + 8)), /troppo grande/)
  assert.ok(process.memoryUsage().arrayBuffers - before < 1e6, 'rifiutato senza decodificare')
  assert.deepEqual(readdirSync(dir).sort(), ['LOGO-3.PNG', 'dup-2.png', 'dup.png', 'logo-2.png', 'logo-4.png', 'logo.png'])

  assert.equal((await readAsset(join(dir, 'logo.png'))).toString(), 'IL LOGO DELL’UTENTE')
  writeFileSync(join(dir, 'note.txt'), 'x')
  mkdirSync(join(dir, 'cartella.png'))
  for (const p of ['/etc/hosts', '/dev/zero', join(dir, 'note.txt'), join(dir, 'cartella.png'), join(dir, 'manca.png'), 7, null]) await assert.rejects(readAsset(p), String(p))
  if (process.platform !== 'win32') {
    execFileSync('ln', ['-s', '/dev/zero', join(dir, 'zero.png')])
    await assert.rejects(readAsset(join(dir, 'zero.png')), 'un device dietro un nome da immagine')
  }
  console.log('libreria: nessuna sovrascrittura, confronto dei byte, solo media e solo file veri in lettura')
}

// --- a setlist somebody else wrote: names, transitions and looks of the wrong shape ---
{
  const good = look('buono')
  const hostile = migrate({
    name: { toString: 1 },
    steps: [
      { name: 42, preset: { ...good, name: ['x'] }, transition: 'constructor' },
      { name: 'ok', preset: good, transition: 'radial' },
      { name: 'niente', preset: good, transition: 7 },
      { name: 'parametri rotti', preset: { ...good, effectParams: 'x' } },
      { name: 'colori rotti', preset: { ...good, colors: ['#000', 1, null] } },
      { name: 'post rotto', preset: { ...good, post: 'bloom' } },
    ],
  })
  assert.equal(hostile.name, 'Senza nome', 'nome della scaletta non stringa')
  assert.deepEqual(hostile.steps.map(s => s.name), ['Senza nome', 'ok', 'niente'], 'passi con look malformato scartati, nomi stringa')
  assert.deepEqual(hostile.steps.map(s => s.transition), [undefined, 'radial', undefined], 'solo transizioni note')
  assert.ok(hostile.steps.every(s => typeof s.name === 'string'))
  const legacyNames = migrate({ presets: [{ ...good, name: 9 }, good] })
  assert.deepEqual(legacyNames.steps.map(s => s.name), ['Senza nome', 'buono'])
  console.log('scaletta di terzi: nomi stringa, transizioni note, look malformati fuori')
}

// N11: the import file is read and parsed in a worker, the window keeps painting.
// The worker answers { ok: result } or { ok: null } on a file that is not JSON —
// PresetPanel shows the same toasts as when this ran on the main thread
{
  const png = 'data:image/png;base64,AAAA'
  const file = new Blob([JSON.stringify({ format: BUNDLE_FORMAT, version: 2, sequences: [legacy], media: { 'a.png': png, 'x.html': png } })])
  const direct = await readBundle(file)
  assert.deepEqual([direct.sequences[0].steps.length, [...direct.media.keys()], direct.refused], [3, ['a.png'], ['x.html']])
  await assert.rejects(readBundle(new Blob(['{non json'])), SyntaxError, 'JSON rotto: rifiuto, il pannello dice "File non leggibile"')
  const posted = []
  globalThis.self = { postMessage: m => posted.push(m) }
  await import('file://' + workerBundle)
  for (const data of [file, new Blob(['{non json']), new Blob(['[]'])]) await self.onmessage({ data })
  assert.deepEqual(posted[0].ok.sequences, direct.sequences, 'il worker restituisce lo stesso risultato di readBundle')
  assert.ok(posted[0].ok.media instanceof Map && posted[0].ok.media.get('a.png') === png)
  // the reply must survive structured clone (postMessage): Map and plain data only
  assert.deepEqual(structuredClone(posted[0]).ok.refused, ['x.html'])
  assert.equal(posted[1].ok, null, 'file non JSON: nessun risultato, nessuna eccezione nel worker')
  assert.deepEqual(posted[2].ok.sequences, [], 'file vuoto: "Nessuna scaletta nel file" come prima')
  delete globalThis.self
  console.log('N11: lettura e parse del file di import nel worker, stessi esiti di prima')
}

// --- the real hook and the real panel, on react-dom and a document that only
//     keeps the tree: what is clicked is the props React put on the nodes ---
{
  const uiBundle = join(out, 'ui.cjs')
  execFileSync('npx', ['esbuild', '--bundle', '--format=cjs', '--platform=node', '--jsx=automatic', '--loader:.css=empty',
    `--alias:@engine=${join(REPO, 'src/engine')}`, '--define:process.env.NODE_ENV="development"', '--log-level=error', `--outfile=${uiBundle}`],
  { cwd: REPO, input: `
    export { createElement } from 'react'
    export { createRoot } from 'react-dom/client'
    export { flushSync } from 'react-dom'
    export { useSequencePlayer } from './src/renderer/components/PresetPanel/useSequencePlayer'
    export { PresetPanel } from './src/renderer/components/PresetPanel/PresetPanel'
    export { Toasts } from './src/renderer/components/Toasts/Toasts'` })

  class El {
    constructor(name) { this.nodeType = 1; this.nodeName = this.tagName = name.toUpperCase(); this.namespaceURI = 'http://www.w3.org/1999/xhtml'; this.kids = []; this.style = { setProperty() {} } }
    get ownerDocument() { return globalThis.document }
    get firstChild() { return this.kids[0] ?? null }
    get options() { return this.kids }
    set textContent(v) { this.kids = [] }
    appendChild(c) { c.parentNode?.removeChild(c); this.kids.push(c); c.parentNode = this; return c }
    insertBefore(c, b) { c.parentNode?.removeChild(c); this.kids.splice(this.kids.indexOf(b), 0, c); c.parentNode = this; return c }
    removeChild(c) { this.kids.splice(this.kids.indexOf(c), 1); c.parentNode = null; return c }
    setAttribute() {} removeAttribute() {} addEventListener() {} removeEventListener() {} getAttribute() { return null } hasAttribute() { return false } focus() {}
  }
  const store = new Map()
  const saved = { window: globalThis.window, document: globalThis.document, localStorage: globalThis.localStorage }
  const doc = Object.assign(new El('#document'), { nodeType: 9, createElement: n => new El(n), createElementNS: (_, n) => new El(n), createTextNode: v => Object.assign(new El('#text'), { nodeType: 3, nodeValue: v }) })
  doc.documentElement = new El('html'); doc.body = new El('body'); doc.activeElement = doc.body; doc.defaultView = globalThis
  Object.assign(globalThis, {
    window: globalThis, document: doc, HTMLIFrameElement: class {}, HTMLElement: El,
    addEventListener() {}, removeEventListener() {},
    api: { sendRemoteSeq() {}, libraryList: async () => [], logToFile() {} },
  })
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) } })
  if (!globalThis.navigator) globalThis.navigator = { userAgent: '' }
  const ui = await import('file://' + uiBundle)
  // toasts with the same key merge for 1.5 s; the ones that last 5 s are warnings and undos
  const { now } = Date, { setTimeout: later } = globalThis
  let skip = 0, longToasts = 0
  Date.now = () => now() + skip
  globalThis.setTimeout = (fn, ms, ...a) => { if (ms === 5000) longToasts++; return later(fn, ms, ...a) }
  const tick = (ms = 0) => new Promise(r => setTimeout(r, ms))

  const audio = { isRunning: false, mode: 'auto', midi: false, link: false, getBpmMode() { return this.mode }, hasMidiClock() { return this.midi }, hasProLink() { return this.link } }
  const engine = {
    ...fakeHost(), applied: [], audioAnalyzer: audio,
    applyPreset(p) { this.applied.push(p.name) }, resetTrackChange() {}, onAudioFrame: () => () => {}, onTrackChange: () => () => {},
    // a GIF takes its time to decode
    async addOverlay(name, _d, id) { if (name.endsWith('.gif')) await tick(30); engine.items.push({ id, name }) },
  }
  const gfx = name => [{ kind: name.endsWith('.gif') ? 'gif' : 'image', name, dataUrl: 'data:image/png;base64,AAAA', opacity: 1, scale: 0.3, offsetX: 0, offsetY: 0 }]
  const seq = (name, steps, extra) => ({ name, mode: 'manual', loop: true, defaultHold: 8, steps: steps.map(n => ({ name: n, preset: look(n), hold: 8, overlays: gfx(n + '.png') })), ...extra })
  let player, root, box
  const Host = ({ panel, onManual }) => { player = ui.useSequencePlayer(engine); return ui.createElement('div', null, panel && ui.createElement(ui.PresetPanel, { engine, player, onManual }), ui.createElement(ui.Toasts)) }
  const mount = async list => {
    root?.unmount(); await tick()
    store.set('djtographikz-playlists', JSON.stringify(list))
    store.set('djtographikz-panels', '{"presets":false}')
    box = new El('div'); root = ui.createRoot(box)
    ui.flushSync(() => root.render(ui.createElement(Host, { panel: true })))
    await tick(5)
    await click('Mostra le scalette')
    engine.applied.length = 0
  }
  const props = n => n[Object.keys(n).find(k => k.startsWith('__reactProps$'))] ?? {}
  const all = (match, n = box) => [...(match(props(n), n) ? [props(n)] : []), ...n.kids.flatMap(k => all(match, k))]
  const act = async fn => { ui.flushSync(fn); await tick(5) }
  const by = what => all(p => p.title === what || p['aria-label'] === what || p.children === what)
  const click = async (what, i = 0) => { const b = by(what)[i]; assert.ok(b && !b.disabled, `pulsante "${what}" ${i}`); await act(() => b.onClick({})) }
  const names = () => by('Nome del passo').map(p => p.value)
  const rename = v => act(() => by('Nome del passo')[0].onChange({ target: { value: v } }))
  const wall = () => seqIds(engine).map(id => engine.items.find(o => o.id === id).name)
  const onDisk = () => JSON.parse(store.get('djtographikz-playlists')).map(s => s.steps.map(x => x.name).join(''))
  const errors = []
  const group = async (name, fn) => { try { await fn() } catch (e) { errors.push(`${name}: ${e.message.split('\n').slice(0, 12).join(' ')}`) } }

  await group('scaletta in onda salvata dall’editor', async () => {
    await mount([seq('Uno', ['a', 'b']), seq('Due', ['c', 'd'])])
    await act(() => player.start(player.sequences[1]))
    await click("Apri nell'editor", 1)
    await rename('c2')
    await click('Salva')
    assert.equal(player.sequences.indexOf(player.playingSeq), 1, 'quella in onda è quella in lista')
    assert.deepEqual(engine.applied, ['c'], 'salvare non rifà il look del passo in onda')
    await act(() => player.next()); await act(() => player.next())
    assert.equal(player.step.name, 'c2', 'al giro dopo c’è la versione nuova')
    await act(() => player.next())
    await click('Togli il passo', 1); await click('Salva')
    assert.equal(player.stepIndex, 0, 'il passo che non c’è più: si va all’ultimo')
    await click('Elimina la scaletta', 1)
    assert.equal(player.playing, false, 'eliminarla la ferma')
    assert.deepEqual(wall(), [])
    await mount([seq('Uno', ['a', 'b'], { mode: 'beats' })])
    await act(() => player.start(player.sequences[0]))
    // the text nodes, not the props: they are what is on screen
    const text = n => (n.nodeValue ?? '') + n.kids.map(text).join('')
    assert.match(text(box), /1\/2: a · 8b/)
    await click("Apri nell'editor"); await click('Secondi')
    await act(() => by('Secondi su questo passo')[0].onChange({ target: { value: '60' } }))
    await click('Salva')
    assert.equal(player.playingSeq.steps[0].hold, 60)
    assert.match(text(box), /1\/2: a · 60s/, 'il riquadro mostra la durata che usa il timer')
    await act(() => player.stop())
  })
  await group('ripresa dopo il PANIC', async () => {
    await mount([seq('Uno', ['a', 'b'])])
    await act(() => player.start(player.sequences[0], 1, true))
    assert.deepEqual([engine.applied, wall()], [[], ['b.png']], 'le grafiche del passo, non il look')
    await act(() => player.next())
    assert.deepEqual(engine.applied, ['a'], 'dal passo dopo torna tutto')
  })
  await group('avviso di audio fermo', async () => {
    const warns = async (mode, a) => {
      await mount([seq('Uno', ['a'], { mode })])
      Object.assign(audio, { isRunning: false, mode: 'auto', midi: false, link: false }, a)
      longToasts = 0
      await act(() => player.start(player.sequences[0]))
      return longToasts > 0
    }
    const cases = [
      ['beats', { midi: true }, true], ['beats', { mode: 'midi', midi: true }, false], ['beats', { mode: 'midi' }, true],
      ['beats', { mode: 'manual' }, false], ['beats', { mode: 'tap' }, false], ['beats', { link: true }, true],
      ['beats', { mode: 'prodjlink', link: true }, false], ['beats', { isRunning: true }, false],
      ['track', { link: true }, false], ['track', { mode: 'manual' }, true], ['track', { midi: true }, true],
    ]
    for (const [mode, a, want] of cases) assert.equal(await warns(mode, a), want, `${mode} ${JSON.stringify(a)}`)
  })
  await group('prova di un passo con una GIF lenta', async () => {
    const s = seq('Uno', ['a', 'b']); s.steps[0].overlays = gfx('lenta.gif')
    await mount([s]); await click("Apri nell'editor")
    await click('Prova questo passo'); await click('Prova questo passo'); await tick(50)
    assert.deepEqual(wall(), [], 'prova tolta: la GIF non compare')
    await click('Prova questo passo'); await click('Prova questo passo', 1); await tick(50)
    assert.deepEqual(wall(), ['b.png'], 'provato un altro passo: resta solo la sua')
    await click('Prova questo passo'); await act(() => root.render(ui.createElement(Host, { panel: false }))); await tick(50)
    assert.deepEqual(wall(), [], 'pannello chiuso')
  })
  await group('la prova di un passo spegne l’Auto VJ prima del look', async () => {
    const calls = [], { applyPreset, addOverlay } = engine
    engine.applyPreset = (p, t) => calls.push(`look ${p.name} ${t}`)
    engine.addOverlay = async function (name, d, id) { calls.push(`grafica ${name}`); return addOverlay.call(this, name, d, id) }
    try {
      const s = seq('Uno', ['a', 'b']); s.steps[0].transition = 'radial'
      await mount([s])
      await act(() => root.render(ui.createElement(Host, { panel: true, onManual: () => calls.push('manuale') })))
      await click("Apri nell'editor")
      await click('Prova questo passo')
      assert.deepEqual(calls, ['manuale', 'look a radial', 'grafica a.png'])
      await click('Prova questo passo')
      assert.equal(calls.length, 3, 'togliere la prova non tocca l’Auto VJ')
      await click('Prova questo passo', 1)
      assert.equal(calls[3], 'manuale')
      await click('Prova questo passo', 1)
    } finally { Object.assign(engine, { applyPreset, addOverlay }) }
  })
  await group('selettore e prova quando i passi si spostano', async () => {
    await mount([seq('Uno', ['a', 'b', 'c'])]); await click("Apri nell'editor")
    const open = () => all(p => p.placeholder === 'Testo…').length
    for (const [what, i, order] of [['Sposta il passo su', 1, 'bac'], ['Sposta il passo giù', 0, 'abc'], ['Duplica il passo', 0, 'aabc'], ['Togli il passo', 0, 'abc']]) {
      await click('Aggiungi una grafica a questo passo', 1); await click('Prova questo passo', 1)
      assert.equal(open(), 1)
      await click(what, i)
      assert.deepEqual([names().join(''), open(), wall()], [order, 0, []], what)
    }
    await click('Aggiungi una grafica a questo passo', 1)
    const rows = all(p => p.onDrop)
    await act(() => { rows[0].onDragStart(); rows[2].onDrop({ preventDefault() {} }) })
    assert.deepEqual([names().join(''), open()], ['bca', 0], 'trascinamento')
  })
  await group('Annulla dell’editor', async () => {
    const three = () => mount([seq('A', ['a']), seq('B', ['b']), seq('C', ['c'])])
    await three()
    await click("Apri nell'editor", 1); skip += 2000; await click("Apri nell'editor", 2)
    const undo = all(p => p.children === 'Annulla').at(-1)
    await click('Elimina la scaletta', 1)
    await act(() => undo.onClick())
    await click('Salva la scaletta')
    assert.deepEqual(onDisk(), ['a', 'c', 'b'], 'B torna come nuova, C resta')
    skip += 2000
    await three()
    await click("Apri nell'editor"); skip += 2000; await rename('mio')
    await click("Apri nell'editor"); await click("Apri nell'editor")
    assert.deepEqual(names(), ['a'])
    await act(() => all(p => p.children === 'Annulla').at(-1).onClick())
    assert.deepEqual(names(), ['mio'], 'due matite sulla stessa riga: le modifiche tornano')
  })
  root.unmount(); await tick()
  Date.now = now; globalThis.setTimeout = later
  assert.deepEqual(errors, [])
  for (const [k, v] of Object.entries(saved)) Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v })
  console.log('riproduzione ed editor: scaletta salvata in onda, prova, spostamenti, Annulla, avviso di audio fermo')
}

rmSync(out, { recursive: true, force: true })
console.log('OK: migrazione, durate per passo, scorrimento della scaletta, modi track/manual, grafica di passo')

#!/usr/bin/env node
/**
 * Palette from a picture: a flyer that is mostly black still gives three
 * colours with hue, and the dominant one comes first.
 *
 *     node scripts/check-palette.mjs
 */
import { build, transform } from 'esbuild'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import assert from 'node:assert/strict'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const out = await build({ entryPoints: [join(REPO, 'src/renderer/paletteFromImage.ts')], bundle: true, format: 'esm', write: false, platform: 'neutral' })
const { kmeans, paletteFromPixels } = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))

let checks = 0
const check = (name, fn) => { fn(); checks++; console.log('  ok', name) }

/** an image of solid blocks: [[r,g,b], share] */
function image(blocks, n = 4096) {
  const px = new Uint8Array(n * 4)
  let i = 0
  for (const [c, share] of blocks) for (let k = 0; k < Math.round(n * share) && i < n; k++, i++) {
    // a little grain, so the clusters are clusters and not single points
    px[i * 4] = c[0] + (i % 7) - 3; px[i * 4 + 1] = c[1] + (i % 5) - 2; px[i * 4 + 2] = c[2] + (i % 3) - 1; px[i * 4 + 3] = 255
  }
  return px
}
const hexToRgb = (h) => [1, 3, 5].map(o => parseInt(h.slice(o, o + 2), 16))
const near = (h, c, tol = 12) => hexToRgb(h).every((v, i) => Math.abs(v - c[i]) <= tol)

check('k-means trova i blocchi e li ordina per copertura', () => {
  const cl = kmeans(image([[[200, 30, 30], 0.6], [[30, 30, 200], 0.3], [[30, 200, 30], 0.1]]), 3)
  assert.equal(cl.length, 3)
  assert.ok(near('#' + cl[0].color.map(v => Math.round(v).toString(16).padStart(2, '0')).join(''), [200, 30, 30]))
  assert.ok(cl[0].share > 0.55 && cl[2].share < 0.15)
})

check('un flyer quasi tutto nero da\' tre colori con tinta, il dominante per primo', () => {
  const pal = paletteFromPixels(image([[[8, 8, 8], 0.8], [[230, 40, 20], 0.12], [[250, 200, 30], 0.05], [[20, 160, 230], 0.03]]))
  assert.ok(pal && pal.length === 3)
  assert.ok(near(pal[0], [230, 40, 20]), `dominante ${pal[0]}`)
  const rest = pal.slice(1)
  assert.ok(rest.some(h => near(h, [250, 200, 30])) && rest.some(h => near(h, [20, 160, 230])), rest.join(' '))
  assert.ok(!pal.some(h => near(h, [8, 8, 8])), 'il nero e\' finito in palette')
})

check('un\'immagine vuota non da\' palette, una monocroma la ripete', () => {
  assert.equal(paletteFromPixels(new Uint8Array(0)), null)
  const pal = paletteFromPixels(image([[[120, 120, 120], 1]]))
  assert.ok(pal && pal.length === 3)
})

// --- C23: a removed palette leaves the running colour cycle ---
const pal = await build({ entryPoints: [join(REPO, 'src/renderer/palettes.ts')], bundle: true, format: 'esm', write: false, platform: 'neutral' })
// the user's list lives in localStorage: an empty one in memory is enough here
const store = new Map()
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => { store.set(k, v) }, removeItem: k => { store.delete(k) } }
const { cycleWithout, cycleFollower, selectionFollower, paletteIndexOf, paletteMover, allPalettes, addUserPalette, removeUserPalette, userPalettes, onPalettes, MAX_USER, USER_PALETTES_KEY } = await import('data:text/javascript;base64,' + Buffer.from(pal.outputFiles[0].text).toString('base64'))
const P = (...c) => ({ colors: c })
const A = P('#111111', '#222222', '#333333'), B = P('#444444', '#555555', '#666666'), C = P('#777777', '#888888', '#999999')

check('la palette rimossa esce dal ciclo in corso, le altre restano in ordine', () => {
  const cycle = [A.colors, B.colors, C.colors]
  assert.deepEqual(cycleWithout(cycle, [A, B, C], [A, C]), [A.colors, C.colors])
})

check('una palette aggiunta, o una rimossa che non era nel ciclo, lascia il ciclo com\'è (stesso array)', () => {
  const cycle = [A.colors, B.colors]
  assert.equal(cycleWithout(cycle, [A, B], [A, B, C]), cycle)
  assert.equal(cycleWithout(cycle, [A, B, C], [A, B]), cycle)
})

check('rimosso un doppione: i colori esistono ancora, il ciclo non cambia', () => {
  const cycle = [A.colors, B.colors]
  assert.equal(cycleWithout(cycle, [A, B, P(...A.colors)], [A, B]), cycle)
})

// --- the one remap of both panels, undo at the old place, the cycle's way back ---
const U = (label, n) => ({ label, colors: [`#${n}${n}0000`, `#00${n}${n}00`, `#0000${n}${n}`] })
const labels = () => userPalettes().map(p => p.label).join()
const F = allPalettes().length   // the factory ones come first
const stored = () => JSON.parse(store.get(USER_PALETTES_KEY)).map(p => p.label).join()

check('un solo confronto di colori: maiuscole e minuscole sono la stessa palette, colori di nessuno danno -1', () => {
  assert.equal(paletteIndexOf(['#AABBCC', '#ddeeff', '#001122'], [A, P('#aabbcc', '#DDEEFF', '#001122')]), 1)
  assert.equal(paletteIndexOf(['#000001', '#000002', '#000003'], [A, B]), -1)
})

check('rimossa una palette prima di quella attiva: l\'indice la segue; due gemelle non si scambiano', () => {
  const twin = P(...B.colors)
  const moved = paletteMover([A, B, twin, C], [B, twin, C])
  assert.equal(moved(3), 2)
  assert.equal(moved(2), 1, 'la gemella resta se stessa, non la prima con quei colori')
  assert.equal(moved(0), -1)
  assert.equal(moved(0, C.colors), 2, 'tolta l\'attiva: decide il colore sul muro')
  assert.equal(moved(-1, B.colors), 0, 'da Custom: decide il colore sul muro')
  // un plugin ricrea i suoi oggetti a ogni cambio: lì vale il colore
  assert.equal(paletteMover([A, B], [P(...B.colors), P(...A.colors)])(0), 1)
})

check('Annulla rimette la palette al suo posto, su disco prima che a schermo', () => {
  for (const [l, n] of [['a', 1], ['b', 2], ['c', 3], ['d', 4]]) addUserPalette(U(l, n))
  // chi ascolta trova già scritto quello che sta per disegnare
  const seen = []
  const off = onPalettes(() => seen.push(stored()))
  const undo = removeUserPalette(F + 1)
  assert.equal(labels(), 'a,c,d')
  assert.equal(undo(), F + 1)
  assert.equal(labels(), 'a,b,c,d')
  off()
  assert.deepEqual(seen, ['a,c,d', 'a,b,c,d'])
  assert.equal(undo(), -1, 'un secondo Annulla non la raddoppia')
  assert.equal(removeUserPalette(3), null, 'una di fabbrica non si rimuove')
})

check('due rimozioni: ciascuna si annulla da sola, in qualsiasi ordine, anche vicine', () => {
  for (const order of [[0, 1], [1, 0]]) {
    const undos = [removeUserPalette(F + 1), removeUserPalette(F + 1)]   // b, poi c
    assert.equal(labels(), 'a,d')
    undos[order[0]](); undos[order[1]]()
    assert.equal(labels(), 'a,b,c,d', `ordine ${order}`)
  }
  const undoA = removeUserPalette(F)
  addUserPalette(U('e', 5))
  assert.equal(undoA(), F)
  assert.equal(labels(), 'a,b,c,d,e', 'una aggiunta nel frattempo resta in coda')
})

check('lista di nuovo piena: Annulla rinuncia invece di buttare fuori un\'altra palette', () => {
  const undo = removeUserPalette(F)
  for (let i = userPalettes().length; i < MAX_USER; i++) addUserPalette(U('x' + i, 6))
  assert.equal(undo(), -1)
  assert.equal(userPalettes().length, MAX_USER)
  assert.ok(!labels().includes('a,'))
  while (userPalettes().length) removeUserPalette(F)
})

check('ciclo: la palette rimossa esce, Annulla la riporta al suo posto; una che non c\'era non entra', () => {
  for (const [l, n] of [['a', 1], ['b', 2], ['c', 3]]) addUserPalette(U(l, n))
  const [a, b, c] = userPalettes().map(p => p.colors)
  const follow = cycleFollower()
  let cycle = [a, b, c]
  const undoB = removeUserPalette(F + 1)
  cycle = follow(cycle); assert.deepEqual(cycle, [a, c])
  const undoA = removeUserPalette(F)
  cycle = follow(cycle); assert.deepEqual(cycle, [c])
  undoB()
  cycle = follow(cycle); assert.deepEqual(cycle, [b, c])
  undoA()
  cycle = follow(cycle); assert.deepEqual(cycle, [a, b, c])
  // fuori dal ciclo quando viene rimossa: Annulla non la fa entrare
  cycle = [a, b]
  const undoC = removeUserPalette(F + 2)
  assert.equal(follow(cycle), cycle)
  undoC()
  assert.equal(follow(cycle), cycle, 'stesso array: il motore non riparte')
})

check('spunte del ciclo: seguono gli indici, e tornano con Annulla solo se c\'erano', () => {
  const follow = selectionFollower()
  let sel = new Set([0, F, F + 2])               // una di fabbrica, a, c
  const undoA = removeUserPalette(F)
  sel = follow(sel); assert.deepEqual([...sel].sort((x, y) => x - y), [0, F + 1])
  const undoB = removeUserPalette(F)             // b, senza spunta
  sel = follow(sel); assert.deepEqual([...sel], [0, F])
  undoB(); sel = follow(sel); assert.deepEqual([...sel].sort((x, y) => x - y), [0, F + 1])
  undoA(); sel = follow(sel); assert.deepEqual([...sel].sort((x, y) => x - y), [0, F, F + 2])
})

check('plugin spento e riacceso: esce dal ciclo e non rientra da solo, gli indici degli altri non si muovono', () => {
  // le palette di un plugin stanno in fondo e sono oggetti nuovi a ogni cambio
  const plug = () => [P('#abcdef', '#123456', '#654321')]
  let list = [A, B, ...plug()]
  const follow = cycleFollower(() => list), ticks = selectionFollower(() => list)
  let cycle = [A.colors, list[2].colors], sel = new Set([0, 2])
  let old = list
  list = [A, B]
  assert.equal(paletteMover(old, list)(1), 1); assert.equal(paletteMover(old, list)(2), -1)
  cycle = follow(cycle); sel = ticks(sel)
  assert.deepEqual(cycle, [A.colors]); assert.deepEqual([...sel], [0])
  old = list
  list = [A, B, ...plug()]
  assert.equal(paletteMover(old, list)(1), 1)
  assert.equal(follow(cycle), cycle); assert.deepEqual([...ticks(sel)], [0])
})

// ---- pannello Effetti: le due funzioni prese dal sorgente ----
const panel = readFileSync(join(REPO, 'src/renderer/components/EffectPanel/EffectPanel.tsx'), 'utf8')
const cut = (from, to) => { const i = panel.indexOf(from), j = panel.indexOf(to, i); assert.ok(i >= 0 && j > i, from); return panel.slice(i, j + to.length) }
const js = async src => (await transform(src, { loader: 'ts' })).code

const toggleSrc = await js(cut('const toggleCyclePreset = ', '\n  }, [engine, cycleEnabled, cycleSelection])'))
check('le palette scelte per il ciclo arrivano al motore anche a ciclo spento', () => {
  const run = (cycleEnabled, selected, idx) => {
    const sent = [], toasts = []
    new Function('useCallback', 'engine', 'cycleEnabled', 'cycleSelection', 'allPalettes', 'pushToast', 'setCycleSelection',
      `${toggleSrc}; return toggleCyclePreset`)(f => f, { setCyclePalettes: p => sent.push(p) }, cycleEnabled, new Set(selected),
      () => [A, B, C], m => toasts.push(m), () => {})(idx)
    return { sent, toasts: toasts.length }
  }
  assert.deepEqual(run(false, [0, 1, 2], 1), { sent: [[A.colors, C.colors]], toasts: 0 })
  assert.deepEqual(run(true, [0, 1, 2], 1), { sent: [[A.colors, C.colors]], toasts: 0 })
  // sotto le due palette: niente al motore, e l'avviso solo a ciclo acceso
  assert.deepEqual(run(false, [0, 1], 1), { sent: [], toasts: 0 })
  assert.deepEqual(run(true, [0, 1], 1), { sent: [], toasts: 1 })
})

const hidesDeckA = new Function(`${await js(cut('function hidesDeckA(', '\n}'))}; return hidesDeckA`)()
check('il deck A e\' "nascosto" solo quando il fader su B lo toglie davvero', () => {
  for (const b of ['add', 'screen', 'multiply', 'difference']) assert.equal(hidesDeckA(1, b), false, b)
  for (const b of ['mix', 'split-v', 'luma', undefined]) assert.equal(hidesDeckA(1, b), true, b)
  assert.equal(hidesDeckA(0.5, 'mix'), false)
})

console.log(`\n${checks} controlli passati`)

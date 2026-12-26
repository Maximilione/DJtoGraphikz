#!/usr/bin/env node
/**
 * Every value here ends up driving a real wall: a window on a display, at a
 * resolution, showing a rectangle of the show. A crop of zero width is a black
 * output that reads exactly like a dead projector, and a resolution out of
 * range is a renderer that does not come back — so the list is checked before
 * it reaches main, not after.
 *
 *     node scripts/check-outputs.mjs
 */
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import assert from 'node:assert/strict'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const out = await build({
  entryPoints: [join(REPO, 'src/shared/outputs.ts')],
  bundle: true, format: 'esm', write: false, platform: 'neutral',
})
const {
  sanitizeOutput, sanitizeOutputs, sanitizeKeystone, keystoneActive, migrateKeystone,
  totalPixels, compositionSize, DEFAULT_OUTPUT, DEFAULT_KEYSTONE, PIXEL_BUDGET, pickDisplay, hangVerdict, HANG_GRACE_MS,
  lostVerdict, LOST_KILL_MAX, adoptsPlugged,
} =
  await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))

let checks = 0
const check = (name, fn) => { fn(); checks++; console.log('  ok', name) }

const SKEW = [0.05, 0.02, 0.98, 0, 1, 1, 0.03, 0.97]

check('un\'uscita normale passa intatta', () => {
  const o = { displayId: 7, width: 1536, height: 256, src: [0, 0.5, 1, 0.5], gamma: 1.8, brightness: 0.7, keystone: SKEW }
  assert.deepEqual(sanitizeOutput(o), o)
})

check('il keystone e\' 8 numeri finiti o niente — mai un quad degenere', () => {
  assert.deepEqual(sanitizeKeystone(SKEW), SKEW)
  assert.deepEqual(sanitizeKeystone([0, 0, 1, 0]), DEFAULT_KEYSTONE)
  assert.deepEqual(sanitizeKeystone([0, 0, 1, 0, 1, 1, 0, NaN]), DEFAULT_KEYSTONE)
  assert.deepEqual(sanitizeKeystone('storto'), DEFAULT_KEYSTONE)
  assert.deepEqual(sanitizeKeystone(undefined), DEFAULT_KEYSTONE)
  // fuori dalla finestra si puo' andare un po' (pincushion), non all'infinito
  assert.deepEqual(sanitizeKeystone([-9, 0, 1, 0, 1, 1, 0, 9]), [-0.5, 0, 1, 0, 1, 1, 0, 1.5])
  // ogni chiamata restituisce una copia: il default condiviso non si sporca
  const k = sanitizeKeystone(null); k[0] = 0.3
  assert.deepEqual(sanitizeKeystone(null), DEFAULT_KEYSTONE)
  assert.ok(!keystoneActive(DEFAULT_KEYSTONE))
  assert.ok(keystoneActive(SKEW))
})

check('un\'uscita salvata prima di I7 carica senza deformazione', () => {
  assert.deepEqual(sanitizeOutput({}).keystone, DEFAULT_KEYSTONE)
  assert.deepEqual(sanitizeOutputs(null)[0].keystone, DEFAULT_KEYSTONE)
})

check('il keystone globale di prima diventa quello dell\'uscita 1, una volta sola', () => {
  const old = [{ width: 1280, height: 720 }, { width: 1920, height: 1080 }]
  // lista pre-I7 + taratura della serata precedente: finisce sull'uscita 1
  const m = migrateKeystone(old, SKEW)
  assert.deepEqual(m[0].keystone, SKEW)
  assert.deepEqual(m[1].keystone, DEFAULT_KEYSTONE)
  assert.equal(m[0].width, 1280)
  // nessuna lista salvata (primo avvio dopo l'aggiornamento): idem, sul proiettore
  assert.deepEqual(migrateKeystone(null, SKEW)[0].keystone, SKEW)
  // lista gia' migrata: il vecchio valore non sovrascrive piu' niente
  const fresh = [{ keystone: DEFAULT_KEYSTONE }]
  assert.deepEqual(migrateKeystone(fresh, SKEW)[0].keystone, DEFAULT_KEYSTONE)
  // niente da migrare: default
  assert.deepEqual(migrateKeystone(old, undefined)[0].keystone, DEFAULT_KEYSTONE)
  // un vecchio valore rotto non passa la sanitizzazione
  assert.deepEqual(migrateKeystone(old, [1, 2, 3])[0].keystone, DEFAULT_KEYSTONE)
})

check('la risoluzione resta dentro quello che una GPU disegna', () => {
  assert.equal(sanitizeOutput({ width: 32000 }).width, 7680)
  assert.equal(sanitizeOutput({ width: 4 }).width, 64)
  assert.equal(sanitizeOutput({ height: 0 }).height, 64)
  // nastro LED e totem restano della loro forma
  const ribbon = sanitizeOutput({ width: 1920, height: 128 }), totem = sanitizeOutput({ width: 192, height: 1152 })
  assert.deepEqual([ribbon.width, ribbon.height, totem.width, totem.height], [1920, 128, 192, 1152])
  assert.equal(sanitizeOutput({ width: 'grande' }).width, DEFAULT_OUTPUT.width)
  assert.equal(sanitizeOutput({ width: NaN }).width, DEFAULT_OUTPUT.width)
  assert.equal(sanitizeOutput({ width: 1920.6 }).width, 1921)   // intera, sempre
})

check('il ritaglio non esce dalla scena e non e\' mai vuoto', () => {
  assert.deepEqual(sanitizeOutput({ src: [0, 0, 0, 0] }).src, [0, 0, 0.01, 0.01])
  assert.deepEqual(sanitizeOutput({ src: [0.5, 0, 1, 1] }).src, [0.5, 0, 0.5, 1])
  assert.deepEqual(sanitizeOutput({ src: [-1, 2, 1, 1] }).src, [0, 1, 1, 0.01])
  assert.deepEqual(sanitizeOutput({ src: 'meta\'' }).src, [0, 0, 1, 1])
  assert.deepEqual(sanitizeOutput({ src: [0, 0, 1] }).src, [0, 0, 1, 1])
})

check('gamma e tetto restano in un intervallo che si vede', () => {
  assert.equal(sanitizeOutput({ gamma: 0 }).gamma, 0.2)
  assert.equal(sanitizeOutput({ gamma: 99 }).gamma, 4)
  assert.equal(sanitizeOutput({ brightness: -1 }).brightness, 0)
  assert.equal(sanitizeOutput({ brightness: 5 }).brightness, 1)
  assert.equal(sanitizeOutput({}).gamma, 1)
})

check('lo schermo si dimentica solo se non e\' un numero', () => {
  assert.equal(sanitizeOutput({ displayId: 3 }).displayId, 3)
  assert.equal(sanitizeOutput({ displayId: 'principale' }).displayId, null)
  assert.equal(sanitizeOutput({}).displayId, null)
})

check('la lista ha sempre almeno il proiettore', () => {
  assert.equal(sanitizeOutputs(null).length, 1)
  assert.equal(sanitizeOutputs([]).length, 1)
  assert.equal(sanitizeOutputs('due').length, 1)
  assert.deepEqual(sanitizeOutputs(null)[0], DEFAULT_OUTPUT)
  // e non si aprono finestre all'infinito da un archivio modificato a mano
  assert.equal(sanitizeOutputs(new Array(50).fill({})).length, 8)
})

check('il conto dei pixel e\' quello che decide se la GPU regge', () => {
  const hd = { ...DEFAULT_OUTPUT }
  assert.equal(totalPixels([hd]), 1920 * 1080)
  assert.ok(totalPixels([hd, hd]) < PIXEL_BUDGET, 'due 1080p devono passare')
  assert.ok(totalPixels([hd, { ...hd, width: 3840, height: 2160 }]) > PIXEL_BUDGET,
    '1080p + 4K deve far scattare l\'avviso')
  // un'uscita ritagliata disegna la scena intera: due meta' sono due scene 3840x1080
  assert.deepEqual(compositionSize({ ...hd, src: [0.5, 0, 0.5, 1] }), { width: 3840, height: 1080 })
  assert.deepEqual(compositionSize({ ...hd, src: [1 / 3, 0, 1 / 3, 1] }), { width: 5760, height: 1080 })
  assert.equal(totalPixels([{ ...hd, src: [0, 0, 0.5, 1] }]), 3840 * 1080)
})

// Laptop (interno, all'origine) + due proiettori: la disposizione di una sala
const LAPTOP = { id: 1, internal: true, x: 0, y: 0 }
const PROJ_A = { id: 2, internal: false, x: 1512, y: 0 }
const PROJ_B = { id: 3, internal: false, x: 3432, y: 0 }
const ROOM = [LAPTOP, PROJ_A, PROJ_B]

check('lo schermo configurato vince, se c\'e\' ed e\' libero', () => {
  assert.equal(pickDisplay(ROOM, [3], [], [1], false), 3)
  assert.equal(pickDisplay(ROOM, [9, 3], [], [1], false), 3)      // il primo non c'e': il secondo
  assert.equal(pickDisplay(ROOM, [1], [], [1], false), 1)         // scelto a mano: anche quello della console
})

check('una seconda uscita non finisce mai sopra un\'altra (A3)', () => {
  // il suo schermo e' scollegato: aspetta, non ripiega sul proiettore dell'uscita 1
  assert.equal(pickDisplay([LAPTOP, PROJ_A], [3], [2], [1], false), null)
  assert.equal(pickDisplay(ROOM, [9], [], [1], false), null)
  // il suo schermo e' gia' di un'uscita viva
  assert.equal(pickDisplay(ROOM, [2], [2], [1], false), null)
  // nessuno schermo scelto: uno esterno libero, mai quello occupato
  assert.equal(pickDisplay(ROOM, [null], [2], [1], false), 3)
  assert.equal(pickDisplay([LAPTOP, PROJ_A], [null], [2], [1], false), null)
  // un'uscita in finestra senza schermo (null) non occupa niente
  assert.equal(pickDisplay(ROOM, [null], [null], [1], false), 2)
})

check('il proiettore ripiega su uno schermo esterno libero, o resta in finestra', () => {
  assert.equal(pickDisplay(ROOM, [9], [], [1], true), 2)
  assert.equal(pickDisplay(ROOM, [2], [2], [1], true), 3)
  assert.equal(pickDisplay([LAPTOP], [null], [], [1], true), null)
  // lascia stare lo schermo configurato per un'altra uscita
  assert.equal(pickDisplay(ROOM, [null], [], [1, 2], true), 3)
})

check('da solo non sceglie mai lo schermo della console, e preferisce un esterno', () => {
  // console sul proiettore A: resta B
  assert.equal(pickDisplay(ROOM, [null], [], [2], true), 3)
  // un solo monitor esterno (desktop, o `internal` sempre false): e' quello della console
  assert.equal(pickDisplay([{ id: 5, internal: false, x: 0, y: 0 }], [null], [], [5], true), null)
  // l'esterno all'origine (schermo principale) batte l'interno spostato: prima contava solo la posizione
  const desk = [{ id: 1, internal: true, x: -1512, y: 0 }, { id: 2, internal: false, x: 0, y: 0 }]
  assert.equal(pickDisplay(desk, [null], [], [null], true), 2)
  // console sull'esterno: resta il pannello interno, solo se non e' lo schermo principale
  assert.equal(pickDisplay(desk, [null], [], [2], true), 1)
  assert.equal(pickDisplay([LAPTOP, { id: 2, internal: false, x: 1512, y: 0 }], [null], [], [2], true), null)
})

check('un\'uscita bloccata si riavvia una volta per stato, mai in ciclo', () => {
  // un link di shader pesante o un modello 3D tengono il thread 8-12 s: non e' un blocco
  for (const ms of [8_000, 12_000, 20_000, HANG_GRACE_MS - 1]) assert.equal(hangVerdict(ms, 0, undefined), 'wait')
  assert.ok(HANG_GRACE_MS >= 30_000)
  assert.equal(hangVerdict(HANG_GRACE_MS, 0, undefined), 'kill')

  // Il watchdog come lo guida main: un ping ogni 4 s, il renderer riavviato
  // riceve lo stesso stato e si blocca di nuovo. Un'ora cosi': un solo riavvio.
  const watch = (minutes, changeAt = []) => {
    let rev = 0, killedAt, stuckSince = 0, kills = 0, warned = false
    for (let t = 0; t < minutes * 60_000; t += 4000) {
      if (changeAt.includes(t)) rev++
      const v = hangVerdict(t - stuckSince, rev, killedAt)
      if (v === 'kill') { kills++; killedAt = rev; stuckSince = t; warned = false }   // ricreato, si blocca subito
      if (v === 'warn') warned = true
    }
    return { kills, warned }
  }
  assert.deepEqual(watch(60), { kills: 1, warned: true })
  // l'operatore cambia effetto: un tentativo in piu', non un ciclo
  assert.deepEqual(watch(60, [600_000]), { kills: 2, warned: true })
  // un'uscita mai riavviata per blocco non e' "gia' provata" solo perche' lo stato e' al numero 0
  assert.equal(hangVerdict(HANG_GRACE_MS, 0, undefined), 'kill')
  assert.equal(hangVerdict(HANG_GRACE_MS, 5, 5), 'warn')
  assert.equal(hangVerdict(HANG_GRACE_MS, 6, 5), 'kill')
})

check('contesto GPU perso: un riavvio, e mai un ciclo nemmeno se lo show cambia da solo', () => {
  // un ripristino normale (circa 1 s) puo' farsi vedere da un ping solo
  assert.equal(lostVerdict(1, 0, undefined, 0), 'wait')
  assert.equal(lostVerdict(2, 0, undefined, 0), 'kill')
  assert.equal(lostVerdict(2, 5, 5, 1), 'warn')
  // lo shader abbatte la GPU appena il renderer riparte; un'ora di ping ogni 4 s
  const watch = autoVj => {
    let rev = 0, killedAt, lost = 0, kills = 0
    for (let t = 0; t < 3_600_000; t += 4000) {
      if (autoVj) rev++
      if (lostVerdict(++lost, rev, killedAt, kills) === 'kill') { kills++; killedAt = rev; lost = 0 }
    }
    return kills
  }
  assert.equal(watch(false), 1)
  assert.equal(watch(true), LOST_KILL_MAX)
})

check('il proiettore ricollegato con un altro id si riprende lo schermo, e solo allora', () => {
  const SPARE = { id: 7, internal: false, x: 1512, y: 0 }
  const unplugged = { displayId: 2, lostDisplayId: 2, fullscreen: false }
  const never = { displayId: null, fullscreen: false }
  // altra porta o proiettore di scorta; e collegato dopo l'avvio
  assert.ok(adoptsPlugged(7, [LAPTOP, SPARE], unplugged, [], [1]))
  assert.ok(adoptsPlugged(7, [LAPTOP, SPARE], never, [], [1]))
  // messa in finestra dall'operatore, o gia' in proiezione
  assert.ok(!adoptsPlugged(7, [LAPTOP, PROJ_A, SPARE], { displayId: 2, fullscreen: false }, [], [1]))
  assert.ok(!adoptsPlugged(7, [LAPTOP, SPARE], { ...never, fullscreen: true }, [], [1]))
  // lo schermo originale e' tornato entro il ritardo
  assert.ok(!adoptsPlugged(7, [LAPTOP, PROJ_A, SPARE], unplugged, [], [1]))
  // un altro monitor gia' presente non c'entra: conta solo quello appena collegato, se c'e' ancora
  assert.ok(adoptsPlugged(7, [LAPTOP, PROJ_B, SPARE], unplugged, [], [1]))
  assert.ok(!adoptsPlugged(7, [LAPTOP, PROJ_B], unplugged, [], [1]))
  // il pannello del portatile, lo schermo della console, quello di un'altra uscita (viva o configurata)
  assert.ok(!adoptsPlugged(1, [LAPTOP], never, [], [null]))
  assert.ok(!adoptsPlugged(7, [LAPTOP, SPARE], unplugged, [], [7]))
  assert.ok(!adoptsPlugged(7, [LAPTOP, SPARE], unplugged, [7], [1]))
  assert.ok(!adoptsPlugged(7, [LAPTOP, SPARE], unplugged, [], [1, 7]))
  // una secondaria automatica in attesa non lo prende intanto: e' riservato (sta in `avoid`)
  assert.equal(pickDisplay([LAPTOP, SPARE], [null], [2], [1, 7], false), null)
  // chi quello schermo l'ha configurato se lo prende comunque
  assert.equal(pickDisplay([LAPTOP, SPARE], [7], [2], [1, 7], false), 7)
})

console.log(`\n${checks} controlli passati`)

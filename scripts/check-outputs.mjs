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
import { EventEmitter } from 'node:events'
import { createRequire } from 'node:module'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const out = await build({
  entryPoints: [join(REPO, 'src/shared/outputs.ts')],
  bundle: true, format: 'esm', write: false, platform: 'neutral',
})
const {
  sanitizeOutput, sanitizeOutputs, sanitizeKeystone, keystoneActive, migrateKeystone,
  totalPixels, compositionSize, DEFAULT_OUTPUT, DEFAULT_KEYSTONE, PIXEL_BUDGET, pickDisplay, hangVerdict, HANG_GRACE_MS,
  lostVerdict, LOST_KILL_MAX, adoptsPlugged, movesTogether,
  mirrorKeystone, rotateKeystone, keystoneOrientation,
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

check('chi si scambia lo schermo si sposta insieme, chi e\' bloccato resta fermo', () => {
  const plan = (from, to) => [...movesTogether([...ROOM, { id: 4, internal: false, x: 5352, y: 0 }],
    from.map((displayId, i) => ({ id: i + 1, displayId, wanted: to[i] })))]
  assert.deepEqual(plan([2, 3], [3, 2]), [[1, 3], [2, 2]])
  assert.deepEqual(plan([2, 3, 4], [3, 4, 2]), [[1, 3], [2, 4], [3, 2]])
  assert.deepEqual(plan([2, 3], [3, 3]), [])             // il passo intermedio: mai due sullo stesso
  assert.deepEqual(plan([2, 3, 4], [3, 4, 4]), [])       // catena bloccata in fondo
  assert.deepEqual(plan([2, 3], [4, 4]), [[1, 4]])       // lo chiedono in due: il primo
  assert.deepEqual(plan([2, 3], [9, null]), [])          // scollegato, automatico
})

check('specchia e capovolgi: due volte = com\'era, commutano, si leggono dagli angoli', () => {
  for (const k of [DEFAULT_KEYSTONE, SKEW, [0.2, -0.1, 0.9, 0.15, 1.2, 0.8, -0.05, 1.1]]) {
    const m = mirrorKeystone(k), r = rotateKeystone(k), both = mirrorKeystone(r)
    assert.deepEqual(mirrorKeystone(m), k)
    assert.deepEqual(rotateKeystone(r), k)
    assert.deepEqual(rotateKeystone(m), both)
    for (const x of [m, r, both]) { assert.deepEqual(sanitizeKeystone(x), x); assert.ok(keystoneActive(x)) }
    assert.deepEqual([k, m, r, both].map(keystoneOrientation), [
      { mirrored: false, flipped: false }, { mirrored: true, flipped: false },
      { mirrored: false, flipped: true }, { mirrored: true, flipped: true }])
  }
  // mezzo giro, non ribaltamento verticale: l'angolo in alto a sinistra finisce in basso a destra
  assert.deepEqual(rotateKeystone(DEFAULT_KEYSTONE).slice(0, 2), [1, 1])
  assert.deepEqual(mirrorKeystone(DEFAULT_KEYSTONE).slice(0, 2), [1, 0])
})

// ---------------------------------------------------------------- main vero
// src/main/index.ts con un Electron finto: schermi che si collegano e cambiano
// misura, finestre che sono solo un rettangolo, un orologio a mano.
const stub = { 'ipc-handlers': 'setupIpcHandlers', 'remote-server': 'setupRemoteServer publishOutput',
  'osc-server': 'setupOscServer', prodjlink: 'setupProDjLink', stagelinq: 'setupStagelinq', 'update-check': 'setupUpdateCheck',
  artnet: 'setupArtnet', 'debug-log': 'setupDebugLog logWindow logDisplayState logLine' }
const mainJs = (await build({
  entryPoints: [join(REPO, 'src/main/index.ts')],
  bundle: true, format: 'cjs', write: false, platform: 'node', external: ['electron'], logLevel: 'error',
  plugins: [{ name: 'stub', setup(b) {
    b.onResolve({ filter: /^\.\// }, a => stub[a.path.slice(2)] ? { path: a.path.slice(2), namespace: 'stub' } : null)
    b.onLoad({ filter: /.*/, namespace: 'stub' }, a => ({ contents: stub[a.path].split(' ').map(n => `export const ${n} = (...a) => { globalThis.__main?.push(['${n}', ...a]) }`).join('\n') }))
  } }],
})).outputFiles[0].text

const D = (id, x, w = 1920, h = 1080, internal = false) =>
  ({ id, internal, bounds: { x, y: 0, width: w, height: h }, workArea: { x, y: 25, width: w, height: h - 25 }, size: { width: w, height: h }, label: '' })
const L = D(1, 0, 1512, 982, true)

async function room(displays, { packaged = false, platform = 'darwin', cursor = 1 } = {}) {
  const calls = { menu: undefined, dock: 0 }
  let now = 0, timers = []
  const setT = (fn, ms = 0) => { const t = { fn, at: now + ms, unref() {} }; timers.push(t); return t }
  const clearT = t => { timers = timers.filter(x => x !== t) }
  const advance = ms => {
    for (const end = now + ms; ;) {
      const next = timers.filter(t => t.at <= end).sort((a, b) => a.at - b.at)[0]
      if (!next) { now = end; return }
      clearT(next); now = next.at; next.fn()
    }
  }
  const overlap = (a, b) => Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
    Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))
  const screen = Object.assign(new EventEmitter(), {
    getAllDisplays: () => displays,
    getPrimaryDisplay: () => displays[0],
    getCursorScreenPoint: () => ({ x: 0, y: 0 }),
    getDisplayNearestPoint: () => displays.find(d => d.id === cursor),
    getDisplayMatching: r => displays.reduce((a, d) => overlap(d.bounds, r) > overlap(a.bounds, r) ? d : a),
  })
  const app = Object.assign(new EventEmitter(), {
    setName() {}, commandLine: { appendSwitch() {} }, disableDomainBlockingFor3DAPIs() {}, requestSingleInstanceLock: () => true,
    whenReady: () => Promise.resolve(), quit() {}, getPath: () => '', isPackaged: packaged,
    dock: { hide() {}, show() { calls.dock++ } },
  })
  const wins = [], handlers = {}
  class BrowserWindow extends EventEmitter {
    constructor(o) {
      super()
      this.o = o; this.b = { x: o.x, y: o.y, width: o.width, height: o.height }
      this.shown = o.show !== false; this.activated = this.shown; this.dead = false; this.top = false; this.sent = []
      this.webContents = Object.assign(new EventEmitter(), { send: (...a) => this.sent.push(a), isLoading: () => false,
        executeJavaScript: () => Promise.resolve(false), openDevTools() {}, setWindowOpenHandler() {}, reload() {},
        forcefullyCrashRenderer: () => this.webContents.emit('render-process-gone', {}, { reason: 'crashed' }) })
      wins.push(this)
      app.emit('web-contents-created', {}, this.webContents)
    }
    isDestroyed() { return this.dead } destroy() { if (!this.dead) { this.dead = true; this.emit('closed') } } close() { this.destroy() }
    getBounds() { return { ...this.b } } setBounds(b) { this.b = { ...b } } setSize(w, h) { this.b.width = w; this.b.height = h }
    isAlwaysOnTop() { return this.top } setAlwaysOnTop(v) { this.top = v }
    isVisible() { return this.shown } show() { this.shown = this.activated = true } showInactive() { this.shown = true }
    isMinimized() { return false } isSimpleFullScreen() { return false } isFullScreen() { return false } focus() { this.activated = true }
    setVisibleOnAllWorkspaces() {}
    loadURL() {} loadFile() {}
  }
  const ipcMain = Object.assign(new EventEmitter(), { handle(name, fn) { handlers[name] = fn } })
  const electron = {
    app, BrowserWindow, ipcMain, screen, dialog: { showMessageBox: () => new Promise(() => {}) },
    Menu: { setApplicationMenu: m => { calls.menu = m }, buildFromTemplate: t => t },
    powerSaveBlocker: { start: () => 1, isStarted: () => false, stop() {} }, protocol: { registerSchemesAsPrivileged() {}, handle() {} },
    session: { defaultSession: { setPermissionRequestHandler() {}, setPermissionCheckHandler() {}, on() {} } },
    systemPreferences: { getMediaAccessStatus: () => 'granted' },
  }
  const req = createRequire(import.meta.url)
  new Function('require', 'module', 'exports', '__dirname', 'process', 'console', 'setTimeout', 'clearTimeout', 'setInterval', mainJs)(
    n => n === 'electron' ? electron : req(n), { exports: {} }, {}, '/', { env: {}, platform },
    { ...console, log() {}, error() {} }, setT, clearT, () => 0)
  await new Promise(r => setImmediate(r))

  const live = () => wins.slice(1).filter(w => !w.dead)
  const r = {
    calls, wins, live, advance, console: wins[0], info: () => handlers['output:info'](),
    /** lo schermo sotto ogni uscita viva, nell'ordine in cui sono nate */
    on: () => live().map(w => screen.getDisplayMatching(w.b).id),
    /** la finestra copre esattamente lo schermo, a tutto schermo */
    covers: (w, id) => { const d = displays.find(x => x.id === id).bounds; assert.ok(w.top); assert.deepEqual(w.b, d) },
    painted: () => { for (const w of live()) w.emit('ready-to-show'); advance(4000) },
    set: (ids, removed) => { ipcMain.emit('outputs:set', {}, ids.map((o, i) => typeof o === 'object' && o ? o : { displayId: o, gamma: 1 + i / 10 }), removed); r.painted() },
    toggle: id => { ipcMain.emit('output:toggle-fullscreen', {}, id); advance(600) },
    plug: d => { displays = [...displays, d]; screen.emit('display-added', {}, d); r.painted() },
    unplug: id => {
      const gone = displays.find(d => d.id === id); displays = displays.filter(d => d !== gone)
      screen.emit('display-removed', {}, gone); advance(600)
    },
    resize: (d, changed) => { displays = displays.map(x => x.id === d.id ? d : x); screen.emit('display-metrics-changed', {}, d, changed); advance(600) },
    key: (w, key) => { w.webContents.emit('before-input-event', {}, { type: 'keyDown', key }); advance(600) },
    crash: w => w.webContents.emit('render-process-gone', {}, { reason: 'crashed' }),
    card: on => ipcMain.emit('outputs:test-card', {}, on),
    drift: () => screen.emit('display-metrics-changed', {}, displays[0], ['workArea']),
  }
  r.painted()
  return r
}
const checkMain = async (name, fn) => { await fn(); checks++; console.log('  ok', name) }
const A = D(2, 1512), B = D(3, 3432), C = D(4, 5352)

await checkMain('main: la proiezione segue lo schermo che cambia misura', async () => {
  const r = await room([L, D(2, 1512, 1280, 720)])
  const [w] = r.live()
  r.covers(w, 2)
  r.resize(A, ['bounds', 'workArea'])
  r.covers(w, 2)
  r.resize(D(2, 1512, 960, 540), ['bounds', 'scaleFactor'])
  r.covers(w, 2)
})

await checkMain('main: due muri invertiti si scambiano, uno scelto non si perde per strada', async () => {
  const r = await room([L, A, B, C])
  r.set([2, 3])
  assert.deepEqual(r.on(), [2, 3])
  r.set([3, 3]); assert.deepEqual(r.on(), [2, 3])
  r.set([3, 2]); assert.deepEqual(r.on(), [3, 2])
  for (const w of r.live()) assert.ok(w.top)
  // l'automatica lascia lo schermo chiesto da un'altra, anche se quello libero si libera adesso
  const s = await room([L, A, B, C])
  s.set([2, null, 4]); assert.deepEqual(s.on(), [2, 3, 4])
  s.set([3, null, 4]); assert.deepEqual(s.on(), [2, 3, 4])   // nessuno libero: fermi, mai due insieme
  const t = await room([L, A, B, C])
  t.set([2, null]); t.set([4, null, 3]); assert.deepEqual(t.on(), [4, 2, 3])
})

await checkMain('main: l\'uscita automatica passa allo schermo tornato con un altro id', async () => {
  const r = await room([L, A, B])
  r.set([null, null])
  const second = r.live()[1]
  r.unplug(3)
  assert.ok(!second.top)
  r.plug(C)
  r.covers(second, 4)
  // e il bottone, se lo schermo libero c'era gia'
  const s = await room([L, A, B])
  s.set([2, null]); s.set([2, null, 9])
  s.plug(C); s.unplug(3)
  const w = s.live()[1]
  assert.ok(!w.top)
  s.toggle(2); s.covers(w, 4)
})

await checkMain('main: la finestra spostata a mano resta li\' finche\' non si sceglie un altro schermo', async () => {
  const r = await room([L, A, B])
  r.set([2])
  const [w] = r.live()
  r.toggle(1)
  w.b = { x: 3500, y: 40, width: 1000, height: 600 }
  r.drift(); r.toggle(1); r.covers(w, 3)
  r.set([{ displayId: 2, gamma: 1.4 }]); r.covers(w, 3)
  // anche ricreata dopo un crash
  r.crash(w); r.painted()
  r.set([{ displayId: 2, gamma: 1.5 }]); r.covers(r.live()[0], 3)
  r.set([3]); r.set([2]); r.covers(r.live()[0], 2)
})

await checkMain('main: togliere un\'uscita di mezzo spegne il suo muro, non l\'ultimo', async () => {
  const r = await room([L, A, B, C])
  r.set([null, null, null])
  const [w1, w2, w3] = r.live()
  assert.deepEqual(r.on(), [2, 3, 4])
  r.set([null, { displayId: null, gamma: 2 }], 1)
  assert.deepEqual(r.live(), [w1, w3])
  assert.deepEqual(r.on(), [2, 4])
  assert.equal(w3.sent.findLast(m => m[0] === 'output:slice')[1].gamma, 2)
  // la finestra rinumerata e' l'uscita 2 a tutti gli effetti
  r.toggle(2); assert.ok(!w3.top)
  r.toggle(2)
  r.crash(w3); r.painted()
  assert.deepEqual(r.on(), [2, 4])
  // quella tolta non aveva ancora uno schermo
  const s = await room([L, A, B])
  s.set([2, 9, 3]); assert.deepEqual(s.on(), [2, 3])
  const last = s.live()[1]
  s.set([2, 3], 1); assert.deepEqual(s.live()[1], last)
  // un indice sbagliato non chiude niente: vale la lista
  s.set([2, 3], 1); s.set([2, 3], 0); s.set([2, 3], 'x'); assert.deepEqual(s.on(), [2, 3])
})

await checkMain('main: a tutto schermo sopra la console si esce con Esc, e il proiettore si riprende', async () => {
  const r = await room([L, A])
  const [w] = r.live()
  r.key(r.console, 'Escape'); r.covers(w, 2)      // un muro vero non si tocca
  r.unplug(2); assert.ok(!w.top)
  r.toggle(1); r.covers(w, 1)                     // schermo unico: resta possibile
  r.key(r.console, 'b'); assert.ok(w.top)
  r.key(r.console, 'Escape'); assert.ok(!w.top)
  r.toggle(1); r.key(w, 'Escape'); assert.ok(!w.top)
  r.plug(A); r.covers(w, 2)                       // lo stesso schermo che torna
  r.unplug(2); r.toggle(1); r.covers(w, 1)
  r.plug(B); r.covers(w, 3)                       // uno con un altro id
})

await checkMain('main: la console si apre sul portatile anche col puntatore sul proiettore', async () => {
  const r = await room([A, L], { cursor: 2 })
  assert.equal(r.console.o.x, L.workArea.x)
  r.covers(r.live()[0], 2)
})

await checkMain('main: un\'uscita nuova non prende la tastiera, e l\'app torna nel Dock', async () => {
  const r = await room([L, A, B])
  r.set([2, 3])
  r.crash(r.live()[1]); r.painted()
  for (const w of r.wins.slice(1)) { assert.ok(w.shown); assert.ok(!w.activated) }
  assert.ok(r.calls.dock > 0)
})

await checkMain('main: nel pacchetto niente menu con Reload, DevTools e chiusura', async () => {
  assert.equal((await room([L, A])).calls.menu, undefined)     // in sviluppo resta quello di Electron
  assert.equal((await room([L, A], { packaged: true, platform: 'win32' })).calls.menu, null)
  const roles = (await room([L, A], { packaged: true })).calls.menu.flatMap(m => m.submenu.map(i => i.role)).filter(Boolean)
  for (const r of ['quit', 'copy', 'paste', 'cut', 'selectAll']) assert.ok(roles.includes(r), r)
  for (const r of ['reload', 'forceReload', 'toggleDevTools', 'close', 'hide']) assert.ok(!roles.includes(r), r)
})

await checkMain('main: proiettore chiuso, un\'altra uscita a schermo intero conta ancora', async () => {
  const r = await room([L, A, B])
  r.set([2, 3])
  r.live()[0].close()
  assert.deepEqual(r.info(), { open: false, fullscreen: false, anyFullscreen: true, display: '' })
  r.toggle(2); assert.equal(r.info().anyFullscreen, false)
})

await checkMain('main: un\'uscita tolta mentre aspetta di ripartire non si riapre', async () => {
  const r = await room([L, A, B])
  r.set([2, 3])
  r.crash(r.live()[1]); r.painted()
  r.crash(r.live()[1])                            // seconda volta: rimandata di 1 s
  r.set([2], 1); r.advance(5000)
  assert.deepEqual(r.on(), [2])
})

await checkMain('main: l\'uscita senza contesto GPU all\'avvio risulta persa, non sana', async () => {
  const js = (await build({
    entryPoints: [join(REPO, 'src/renderer/output-main.ts')],
    bundle: true, format: 'cjs', write: false, platform: 'browser', logLevel: 'error',
    plugins: [{ name: 'gpu', setup(b) {
      b.onResolve({ filter: /engine\/Engine$/ }, () => ({ path: 'x', namespace: 'gpu' }))
      b.onLoad({ filter: /.*/, namespace: 'gpu' }, () => ({ contents: 'export class Engine { constructor() { throw new Error("Error creating WebGL context.") } }' }))
    } }],
  })).outputFiles[0].text
  const window = { api: {}, addEventListener() {} }
  assert.throws(() => new Function('window', 'document', js)(window, { getElementById: () => ({}) }), /WebGL context/)
  assert.equal(window['djgContextLost']?.(), true)
})

await checkMain('main: immagine di prova sulle finestre, anche su quelle aperte dopo, mai su OBS', async () => {
  const seen = globalThis.__main = []
  const r = await room([L, A, B, C])
  const cards = w => w.sent.filter(m => m[0] === 'output:test-card').map(m => m[1])
  const loaded = w => w.webContents.emit('did-finish-load')
  r.set([2, 3])
  const [w1, w2] = r.live()
  loaded(w1); assert.deepEqual(cards(w1), [])      // spenta: nessun messaggio
  r.card(true); r.card(true)
  assert.deepEqual([w1, w2].map(cards), [[1], [2]])
  // un'uscita aperta adesso, una ricaricata e una ricreata dopo un crash
  r.set([2, 3, 4])
  const w3 = r.live()[2]
  assert.deepEqual(cards(w3), []); loaded(w3); assert.deepEqual(cards(w3), [3])
  loaded(w1); assert.equal(cards(w1).at(-1), 1)
  r.crash(w3); r.painted()
  const again = r.live()[2]; loaded(again); assert.deepEqual(cards(again), [3])
  // tolta la 2: la 3 diventa la 2, come nel pannello
  r.set([2, 4], 1); assert.equal(cards(again).at(-1), 2)
  r.card(false); assert.deepEqual(r.live().map(w => cards(w).at(-1)), [null, null])
  // la console che si ricarica, cade o si chiude la toglie
  for (const gone of ['did-navigate', 'render-process-gone']) {
    r.card(true); assert.equal(cards(w1).at(-1), 1)
    r.console.webContents.emit(gone, {}, { reason: 'crashed' }); assert.equal(cards(w1).at(-1), null)
    const n = cards(w1).length; loaded(w1); assert.equal(cards(w1).length, n)
  }
  // OBS: ne' in diretta ne' quando si collega
  r.card(true)
  const connect = seen.find(c => c[0] === 'setupRemoteServer')[2], got = []
  connect((...a) => got.push(a))
  assert.ok(got.some(m => m[0] === 'output:slice'))
  assert.ok(![...got.map(m => m[0]), ...seen.filter(c => c[0] === 'publishOutput').map(c => c[1])].includes('output:test-card'))
  r.console.emit('closed'); assert.equal(cards(w1).at(-1), null)
  delete globalThis.__main
})

await checkMain('console: l\'immagine di prova si spegne da sola 15 minuti dopo l\'ultima modifica, mai nei self-test', async () => {
  const js = (await build({
    entryPoints: [join(REPO, 'src/renderer/useTestCard.ts')],
    bundle: true, format: 'cjs', write: false, platform: 'browser', logLevel: 'error',
    plugins: [{ name: 'finti', setup(b) {
      b.onResolve({ filter: /^react$|Toasts$/ }, a => ({ path: a.path, namespace: 'finti' }))
      b.onLoad({ filter: /.*/, namespace: 'finti' }, () => ({ contents: 'export const { useState, useEffect, useCallback, pushToast } = globalThis.__hook' }))
    } }],
  })).outputFiles[0].text
  const mount = selfTest => {
    let on = false, now = 0, timer = null, old = null, undo
    const sent = [], toasts = []
    globalThis.__hook = {
      useState: () => [on, v => { on = v }], useCallback: f => f, pushToast: m => toasts.push(m),
      useEffect: (f, [a, b]) => { if (old && old[0] === a && old[1] === b) return; undo?.(); old = [a, b]; undo = f() },
    }
    const m = { exports: {} }
    new Function('module', 'exports', 'window', 'setTimeout', 'clearTimeout', js)(m, m.exports,
      { api: { setTestCard: v => sent.push(v) } }, (fn, ms) => (timer = { fn, at: now + ms }), t => { if (timer === t) timer = null })
    let list = []
    const render = () => m.exports.useTestCard(list, selfTest)
    render()
    return {
      sent, toasts, on: () => render()[0], set: v => { render()[1](v); render() }, edit: () => { list = []; render() },
      wait: min => { now += min * 60_000; if (timer && timer.at <= now) { const t = timer; timer = null; t.fn(); render() } },
    }
  }
  const h = mount(false)
  h.set(true); assert.deepEqual([h.on(), h.sent], [true, [true]])
  h.wait(14); h.edit(); h.wait(14); assert.ok(h.on())
  h.wait(1); assert.deepEqual([h.on(), h.sent, h.toasts.length], [false, [true, false], 1])
  h.set(true); h.set(false); h.wait(60); assert.equal(h.toasts.length, 1)   // tolta a mano: nessun avviso dopo
  const t = mount(true)
  t.set(true); assert.deepEqual([t.on(), t.sent], [false, []])
  delete globalThis.__hook
})

console.log(`\n${checks} controlli passati`)

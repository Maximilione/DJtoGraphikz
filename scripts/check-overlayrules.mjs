#!/usr/bin/env node
/**
 * Graphics that come in by themselves (overlayRules.ts) and that come back
 * after a restart or a crash (overlayKeep.ts), with a fake clock and engine.
 *
 *     node scripts/check-overlayrules.mjs
 */
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const bundle = async contents => (await build({ stdin: { contents, resolveDir: join(REPO, 'src/renderer'), loader: 'ts' }, bundle: true, format: 'esm', write: false, platform: 'node', alias: { '@engine': join(REPO, 'src/engine') }, banner: { js: "import { createRequire } from 'module'; const require = createRequire('/');" } })).outputFiles[0].text
const url = js => 'data:text/javascript;base64,' + Buffer.from(js).toString('base64')
const { OverlayRules } = await import(url(await bundle("export * from './overlayRules'")))

let checks = 0
const check = async (name, fn) => { await fn(); checks++; console.log('  ok', name) }

/** Plays frames and answers with every fade sent. `phase` and `bar` are functions of the time in ms */
function show({ fps = 60, phase = () => 'groove', bar = t => (t / 2000) % 1 } = {}) {
  const rules = new OverlayRules(), wall = [], log = []
  let n = 0
  const s = {
    rules, wall, log, fade: {}, t: 0,
    add(id, when, shown = 1) { wall.push({ id }); s.fade[id] = shown; rules.set(id, when, s.t, shown) },
    to(end) {
      while ((n + 1) * 1000 / fps <= end + 1e-6) {
        s.t = ++n * 1000 / fps
        rules.step(s.t, phase(s.t), bar(s.t), wall, (id, f) => { s.fade[id] = f; log.push([s.t, id, f]) })
      }
      return s
    },
  }
  return s
}
const near = (a, b, d, what) => assert.ok(Math.abs(a - b) <= d, `${what}: ${a}, atteso ${b}`)
/** [start, end] of every stretch in which the overlay was seen at all */
const stretches = (log, id) => {
  const out = []; let from = null
  for (const [t, i, f] of log) if (i === id) { if (f > 0 && from === null) from = t; if (f === 0 && from !== null) { out.push([from, t]); from = null } }
  return out
}

await check('Sempre: nessuna regola, niente da mandare; tornando a Sempre riappare', () => {
  const s = show(); s.add('a', 'sempre'); s.to(5000)
  assert.deepEqual(s.log, [])
  s.rules.set('a', 'pausa', s.t); s.to(7000); assert.equal(s.fade.a, 0)
  s.rules.set('a', 'sempre', s.t); s.to(8100); assert.equal(s.fade.a, 1)
})
await check('Nelle pause: su con break e build, giù con groove e peak; il silenzio è una pausa', () => {
  const s = show({ phase: t => t < 5000 ? 'groove' : t < 10000 ? 'break' : t < 15000 ? 'build' : 'peak', bar: () => 0 })
  s.add('a', 'pausa')
  assert.equal(s.to(4000).fade.a, 0); assert.equal(s.to(6100).fade.a, 1)
  assert.equal(s.to(14900).fade.a, 1); assert.equal(s.to(16100).fade.a, 0)
})
await check('Sul drop: otto battute, entra in 0,15 s; groove-peak non è un drop', () => {
  const s = show({ phase: t => t < 3000 ? 'groove' : t < 6000 ? 'peak' : t < 10000 ? 'break' : t < 14000 ? 'peak' : 'groove' })
  s.add('a', 'drop', 0)
  assert.equal(s.to(9900).log.length, 0)
  assert.equal(s.to(10200).fade.a, 1)
  s.to(40000)
  const [[from, to]] = stretches(s.log, 'a')
  near(from, 10000, 20, 'inizio'); near(to, 27000, 60, 'fine: 8 battute da 2 s e 1 s di dissolvenza')
})
await check('Sul drop senza battute: quindici secondi; anche se si fermano a metà non resta su', () => {
  const phase = t => t < 1000 ? 'build' : 'peak'
  const still = show({ phase, bar: () => 0 }); still.add('a', 'drop', 0); still.to(30000)
  near(stretches(still.log, 'a')[0][1], 17000, 60, 'battute ferme')
  const stops = show({ phase, bar: t => (Math.min(t, 5500) / 2000) % 1 }); stops.add('a', 'drop', 0); stops.to(40000)
  near(stretches(stops.log, 'a')[0][1], 20000, 60, 'battute che si fermano')
})
await check('Sul drop scelto a drop in corso: si vede subito; un secondo drop riparte da capo', () => {
  const s = show({ phase: t => t < 1000 ? 'break' : t < 9000 ? 'peak' : t < 10000 ? 'break' : 'peak' })
  s.to(5000); s.add('a', 'drop', 0)
  assert.equal(s.to(5200).fade.a, 1)
  assert.equal(s.to(25500).fade.a, 1); assert.equal(s.to(27200).fade.a, 0)
})
await check('Ogni 5, 10, 20 minuti: 20 secondi, la prima volta dopo 10 s', () => {
  for (const [when, min] of [['ogni5', 5], ['ogni10', 10], ['ogni20', 20]]) {
    const s = show({ fps: 10 }); s.add('a', when); s.to((2 * min * 60 + 60) * 1000)
    const [first, ...seen] = stretches([[0, 'a', 1], ...s.log], 'a')
    near(first[1], 1000, 250, when + ' esce subito')
    assert.equal(seen.length, 3, when)
    seen.forEach(([from, to], i) => { near(from, 10000 + i * min * 60000, 150, `${when} inizio ${i}`); near(to - from, 21000, 300, `${when} durata`) })
  }
})
await check('loghi con lo stesso intervallo: sfalsati di 25 s, scelti insieme o dopo; un altro intervallo non conta', () => {
  const s = show({ fps: 10 }); for (const id of ['a', 'b', 'c']) s.add(id, 'ogni5', 0)
  s.add('x', 'ogni10', 0)
  s.to(303000); s.add('d', 'ogni5', 0); s.to(700000)
  const starts = id => stretches(s.log, id).map(([f]) => f)
  ;[10000, 35000, 60000].forEach((t, i) => near(starts('abc'[i])[0], t, 150, 'abc'[i]))
  near(starts('x')[0], 10000, 150, 'x')
  near(starts('d')[0], 385000, 150, 'd aspetta il suo turno')
  const all = ['a', 'b', 'c', 'd'].flatMap(id => stretches(s.log, id)).sort((p, q) => p[0] - q[0])
  for (let i = 1; i < all.length; i++) assert.ok(all[i][0] > all[i - 1][1], 'due insieme')
  const many = show({ fps: 10 }); for (let i = 0; i < 24; i++) many.add('n' + i, 'ogni5'); many.to(1000)   // no free turn: it ends anyway
})
await check('la dissolvenza è a tempo: uguale a 30 e 60 fps, e pochi invii', () => {
  const at = fps => { const s = show({ fps, phase: t => t < 2000 ? 'break' : 'groove', bar: () => 0 }); s.add('a', 'pausa'); s.to(2500); return s }
  near(at(30).fade.a, at(60).fade.a, 0.04, 'a metà, un fotogramma a 30 fps')
  near(at(60).fade.a, 0.5, 0.03, 'dopo mezzo secondo')
  const fast = show({ fps: 240, phase: () => 'groove' }); fast.add('a', 'pausa'); fast.to(5000)
  assert.ok(fast.log.length <= 50 && fast.log.at(-1)[2] === 0, `${fast.log.length} invii`)
})
await check('cambio di regola a metà dissolvenza: riparte da dov\'è, senza scatti', () => {
  const s = show(); s.add('a', 'pausa'); s.to(500)
  s.rules.set('a', 'sempre', s.t); s.to(3000)
  const f = [1, ...s.log.map(l => l[2])]
  assert.ok(f.every((v, i) => !i || Math.abs(v - f[i - 1]) < 0.05), String(f)); assert.equal(f.at(-1), 1)
})
await check('overlay tolto: la regola se ne va con lui; seq: e senza regola mai toccati', () => {
  const s = show(); s.wall.push({ id: 'seq:1:0' }, { id: 'mio' }); s.add('a', 'pausa'); s.to(100)
  s.wall.pop(); s.to(200); assert.equal(s.rules.whenOf('a'), 'sempre')
  assert.deepEqual([...new Set(s.log.map(l => l[1]))], ['a'])
})
await check('in App: la regola gira anche con Auto VJ spento e in silenzio, e muove solo fade', () => {
  const app = readFileSync(join(REPO, 'src/renderer/App.tsx'), 'utf8')
  assert.match(app, /eng\.notePhase\(vj\.getPhase\(\)\).*\n\s+overlayRules\.step\(heardAt, vj\.getPhase\(\), barPhase, eng\.getOverlays\(\), setFade\)\n/)
  assert.ok(app.indexOf('overlayRules.step(') < app.indexOf('if (!idleSettings.enabled || vj.isEnabled()'), 'dopo il return dell\'idle')
  assert.match(app, /const setFade = \(id: string, fade: number\) => eng\.updateOverlay\(id, \{ fade \}\)/)
})

// ---- overlayKeep ----
const KEY = 'djtographikz-overlay-fissi'
const store = new Map()
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) }
const heard = {}
let library, hold, readable
globalThis.window = {
  addEventListener: (t, fn) => { heard[t] = fn }, removeEventListener: (t, fn) => { if (heard[t] === fn) delete heard[t] },
  setTimeout: () => 0, setInterval: () => 0,
  api: { libraryList: async () => { if (!readable) throw new Error('EACCES'); return library }, readFile: async () => { await hold; return new Uint8Array(1) } },
}
globalThis.FileReader = class { readAsDataURL() { this.result = 'data:'; this.onload() } }
const js = await bundle(`export * from './overlayKeep'; export { overlayRules } from './overlayRules'; export { addLibraryOverlay, addText } from './overlayLibrary'; export { addFromPhone } from './phoneOverlays'; export { parseResume, diedBefore } from './sessionResume'`)
  + '\nexport const toastsNow = () => toasts'
assert.match(js, /\n(var|let) toasts = \[\]/, 'l\'elenco degli avvisi ha cambiato nome')
console.error = () => {}   // the broken files below are said on purpose
let run = 0
/** A console just opened: modules from scratch, the store stays */
async function open() {
  const m = await import(url(js + `\n// ${++run}`))
  const wall = []; let n = 0
  const add = (name, init, more) => { const o = { id: `${run}-${++n}`, name, opacity: 1, scale: 0.3, offsetX: 0, offsetY: 0, visible: true, displace: 0, gifSync: 'beat', ...more, ...init }; wall.push(o); return o }
  const engine = {
    getOverlays: () => wall, removeOverlay: id => { const i = wall.findIndex(o => o.id === id); if (i >= 0) wall.splice(i, 1) },
    addOverlay: async (name, _d, _id, init) => { if (name.startsWith('rotto')) throw new Error('rotto'); return add(name, init) },
    addVideoOverlay: async (name, source, _id, init) => add(name, init, { source, _isVideo: true }),
    addTextOverlay: (text, opts, _id, init) => add(text, init, { source: { kind: 'text', text, color: opts?.color } }),
  }
  return { ...m, engine, wall, start: (...a) => m.startOverlayKeep(engine, ...a), said: () => m.toastsNow().map(t => t.msg), names: () => wall.map(o => o.name) }
}
const tick = () => new Promise(r => setTimeout(r, 15))
const saved = () => JSON.parse(store.get(KEY) ?? '[]')
const reset = () => { store.clear(); hold = undefined; readable = true; library = ['logo.png', 'giro.gif', 'altro.png'].map(name => ({ name, path: '/lib/' + name })) }
const IMG = { kind: 'image', name: 'logo.png', path: '/lib/logo.png' }

await check('fisse: andata e ritorno con tutti i valori, nell\'ordine, mai fade né base64; un avviso con Togli', async () => {
  reset()
  const a = await open(); a.start(null); await tick()
  const t = a.addText(a.engine, 'DJ Ago', { color: '#ff0000' })
  const l = await a.addLibraryOverlay(a.engine, library[0]), free = await a.addLibraryOverlay(a.engine, library[1])
  Object.assign(l, { opacity: 0.5, scale: 0.2, offsetX: 0.3, offsetY: -0.4, visible: false, gifSync: 'bpm', blend: 'screen', clean: false, overBlack: true, fade: 0.4 })
  a.overlayRules.set(l.id, 'ogni10', 0)
  assert.ok(a.setKept(a.engine, t.id, true) && a.setKept(a.engine, l.id, true)); heard.pagehide()
  assert.equal(free.name, 'giro.gif'); assert.deepEqual(saved().map(s => s.name), ['DJ Ago', 'logo.png'])
  assert.doesNotMatch(store.get(KEY), /fade|data:/)
  const b = await open(); b.start(null); await tick()
  assert.deepEqual(b.names(), ['DJ Ago', 'logo.png'])
  const { id, fade, ...back } = b.wall[1]
  assert.deepEqual(back, { name: 'logo.png', opacity: 0.5, scale: 0.2, offsetX: 0.3, offsetY: -0.4, visible: false, displace: 0, gifSync: 'bpm', blend: 'screen', clean: false, overBlack: true })
  assert.deepEqual([fade, b.overlayRules.whenOf(id), b.wall[0].fade, b.wall[0].source.color], [0, 'ogni10', undefined, '#ff0000'], 'con una regola nasce nascosta')
  assert.deepEqual(b.said(), ['Ricaricati: DJ Ago, logo.png'])
  b.toastsNow()[0].action.fn(); heard.pagehide()
  assert.deepEqual([b.wall, saved()], [[], []])
})
await check('di fabbrica: niente si ricarica e niente si scrive', async () => {
  reset(); const a = await open(); await a.addLibraryOverlay(a.engine, library[0]); a.start(null); await tick(); heard.pagehide()
  assert.deepEqual([a.said(), store.size, a.isKept(a.wall[0].id)], [[], 0, false])
})
await check('fisse: dati rovinati ripuliti, video e tipi ignoti fuori', async () => {
  for (const raw of ['{', '7', '{}', 'null', '[null,7,"x",{},[]]', JSON.stringify([{ ...IMG, path: 5 }, { ...IMG, name: '' }, { ...IMG, kind: 'webcam' }, { kind: 'video', name: 'v', path: '/v.mp4' }, { kind: 'text', name: 't' }])]) {
    reset(); store.set(KEY, raw); const a = await open(); a.start(null); await tick(); assert.deepEqual(a.names(), [], raw)
  }
  reset(); store.set(KEY, JSON.stringify([{ ...IMG, opacity: 9, scale: 'x', offsetX: -7, offsetY: null, visible: 0, blend: 'boh', clean: 1, when: 'mai', gifSync: [], displace: 5 }]))
  const a = await open(); a.start(null); await tick()
  const { opacity, scale, offsetX, offsetY, visible, blend, clean, gifSync, displace, id } = a.wall[0]
  assert.deepEqual([opacity, scale, offsetX, offsetY, visible, blend, clean, gifSync, displace, a.overlayRules.whenOf(id)], [1, 0.3, -0.5, 0, true, undefined, false, 'beat', 0.5, 'sempre'])
})
await check('fisse: file mancante detto una volta, gli altri continuano; su un altro computer si trova per nome', async () => {
  reset(); store.set(KEY, JSON.stringify([{ ...IMG, name: 'via.png', path: '/lib/via.png' }, { ...IMG, path: 'C:\\casa\\assets\\logo.png' }, { kind: 'text', name: 'ciao', text: 'ciao' }]))
  const a = await open(); a.start(null); await tick()
  assert.deepEqual([a.names(), a.said()], [['logo.png', 'ciao'], ['Ricaricati: logo.png, ciao', 'via.png non è più in libreria']])
  assert.deepEqual(saved().map(s => s.path), ['/lib/logo.png', undefined])
})
await check('fisse: libreria illeggibile o file rotto non svuotano l\'elenco', async () => {
  reset(); readable = false; store.set(KEY, JSON.stringify([IMG])); const a = await open(); a.start(null); await tick(); heard.pagehide()
  assert.deepEqual([a.names(), saved().length, a.said()], [[], 1, ['Non riesco a ricaricare logo.png']])
  reset(); library.push({ name: 'rotto.png', path: '/lib/rotto.png' }); store.set(KEY, JSON.stringify([{ ...IMG, name: 'rotto.png', path: '/lib/rotto.png' }, IMG]))
  const b = await open(); b.start(null); await tick(); heard.pagehide()
  assert.deepEqual([b.names(), saved().length], [['logo.png'], 2])
})
await check('fisse: al massimo otto, tolta una c\'è posto', async () => {
  reset(); store.set(KEY, JSON.stringify(Array(12).fill(IMG))); const a = await open(); a.start(null); await tick()
  assert.equal(a.wall.length, 8)
  const more = a.addText(a.engine, 'nona'); assert.equal(a.setKept(a.engine, more.id, true), false)
  a.engine.removeOverlay(a.wall[0].id); assert.equal(a.setKept(a.engine, more.id, true), true)
})
await check('fisse: doppio montaggio, niente doppioni', async () => {
  reset(); store.set(KEY, JSON.stringify([IMG, { kind: 'text', name: 'ciao', text: 'ciao' }]))
  let go; hold = new Promise(r => { go = r })
  const a = await open(); a.start(null)(); await tick(); a.start(null); await tick(); go(); await tick()
  assert.deepEqual([a.names(), a.said().length], [['logo.png', 'ciao'], 1])
})
await check('logo dal telefono: ha il percorso, quindi si può tenere; senza percorso, webcam e scaletta no', async () => {
  reset(); const a = await open(); a.start(null); await tick()
  await a.addFromPhone(a.engine, 'overlayLibrary', 'logo.png'); a.setKept(a.engine, a.wall[0].id, true); heard.pagehide()
  assert.deepEqual([saved()[0].path, a.isKeepable(a.wall[0])], ['/lib/logo.png', true])
  a.wall.push({ id: 'n', name: 'nuda.png' }, { id: 'w', name: 'cam', source: { kind: 'webcam' } }, { id: 'q', name: 'giro', source: { kind: 'sequence', paths: [] } }, { id: 'seq:1:0', name: 'passo' })
  assert.deepEqual(a.wall.slice(1).map(a.isKeepable), [true, false, false, false])
  assert.deepEqual(a.describeWall(a.engine).slice(1), ['nuda.png', 'cam', 'giro'], 'chi non si può rifare resta un nome')
})
await check('crash: torna tutto dal registro, anche i video; le fisse una volta sola e restano fisse', async () => {
  reset(); const a = await open(); a.start(null); await tick()
  const l = await a.addLibraryOverlay(a.engine, library[0]); a.setKept(a.engine, l.id, true)
  await a.addLibraryOverlay(a.engine, { name: 'clip.mp4', path: '/altrove/clip.mp4' }); a.addText(a.engine, 'ciao'); a.wall[2].opacity = 0.3; heard.pagehide()
  const record = JSON.stringify({ overlays: a.describeWall(a.engine) }); assert.doesNotMatch(record, /data:/)
  const b = await open(); b.start(b.parseResume(record, new Set(), []).overlays); await tick(); heard.pagehide()
  assert.deepEqual([b.names(), b.wall[1].source.path, b.wall[2].opacity], [['logo.png', 'clip.mp4', 'ciao'], '/altrove/clip.mp4', 0.3])
  assert.deepEqual([b.said(), saved().length, b.isKept(b.wall[0].id), b.isKept(b.wall[1].id)], [[], 1, true, false], 'lo dice il messaggio di ripresa')
})
await check('crash subito dopo l\'avvio, senza registro: le fisse non si ricaricano e l\'elenco resta', async () => {
  reset(); store.set(KEY, JSON.stringify([IMG])); const a = await open(); a.start([], true); await tick(); heard.pagehide()
  assert.deepEqual([a.names(), saved().length], [[], 1]); assert.match(a.said()[0], /^Grafiche fisse non ricaricate/)
  a.toastsNow()[0].action.fn(); assert.deepEqual(saved(), [])
  const session = new Map()
  globalThis.sessionStorage = { getItem: k => session.get(k) ?? null, setItem: (k, v) => session.set(k, v), removeItem: k => session.delete(k) }
  assert.deepEqual([a.diedBefore(), a.diedBefore()], [false, true], 'chi muore lascia il segno')
  heard.pagehide(); assert.equal(a.diedBefore(), false, 'chi si chiude o si ricarica no')
})
console.log(`check-overlayrules: ${checks} ok`)
process.exit(0)

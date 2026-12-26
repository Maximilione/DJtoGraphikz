#!/usr/bin/env node
/** LEDs of a MIDI controller: what is sent, when, and what the controller sends back.  node scripts/check-midileds.mjs */
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import assert from 'node:assert/strict'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
let checks = 0
const check = (name, fn) => { fn(); checks++; console.log('  ok', name) }

// ---- a fake Web MIDI: every message sent is written down, on a clock of ours ----
let clock = 1000, timer = null
performance.now = () => clock
globalThis.window = globalThis
globalThis.setInterval = fn => { timer = fn; return 1 }
globalThis.clearInterval = () => { timer = null }
const store = {}
globalThis.localStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v }, removeItem: k => { delete store[k] } }
const look = { name: 'uno', thumb: '', preset: { name: 'uno', effect: 'tunnel', post: [], colors: ['#000000', '#111111', '#222222'] } }
store['djtographikz-looks'] = JSON.stringify([look])
const wire = []
const input = (id, name) => ({ id, name, state: 'connected', onmidimessage: null })
const output = (id, name) => ({ id, name, state: 'connected', send: bytes => { wire.push([id, ...bytes]) } })
const padIn = input('i1', 'Pad'), padOut = output('o1', 'Pad'), knobIn = input('i2', 'Knob'), knobOut = output('o2', '2- Knob'), stray = output('o3', 'Synth')
const access = { inputs: new Map([padIn, knobIn].map(p => [p.id, p])), outputs: new Map([padOut, knobOut, stray].map(p => [p.id, p])), onstatechange: null }
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { requestMIDIAccess: async () => access } })
globalThis.toasts = []
const out = await build({
  stdin: { contents: "export { midi } from './midi'; export { momentary } from './momentary'; export { ledMessages } from './midiLeds'", resolveDir: join(REPO, 'src/renderer') },
  bundle: true, format: 'esm', write: false, platform: 'neutral', alias: { '@engine': join(REPO, 'src/engine') },
  plugins: [{ name: 'no-react', setup(b) {
    b.onResolve({ filter: /Toasts\/Toasts$/ }, () => ({ path: 't', namespace: 'stub' }))
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export function pushToast(m) { globalThis.toasts.push(m) }' }))
  } }],
})
const { midi, momentary, ledMessages } = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))

const wall = { black: false, frozen: false, roll: 0, autovj: false, vjhold: false }
const engine = { isBlackout: () => wall.black, isFrozen: () => wall.frozen, getBeatRoll: () => wall.roll, createPreset: () => '', applyPreset() {} }
const log = []
const dispatch = c => { log.push(c.type); if (c.type === 'blackout') wall.black = c.value; if (c.type === 'freeze') wall.frozen = c.value }
const start = () => midi.start(engine, dispatch, () => ({ autovj: wall.autovj, vjhold: wall.vjhold }))
const note = num => ({ kind: 'note', ch: 0, num, port: 'Pad' })
const say = (p, ...bytes) => p.onmidimessage({ data: Uint8Array.from(bytes), timeStamp: clock, target: p })
/** What leaves at the next turn */
const tick = () => { wire.length = 0; clock += 100; timer?.(); return wire.map(m => m.join(' ')) }

// ---- the pure part ----
const st = { blackout: false, freeze: false, autovj: false, vjhold: false, roll: 0, looks: [] }
const P = [{ id: 'x', name: 'X' }, { id: 'y', name: 'Y' }]
const short = r => r.msgs.map(m => `${m.port.id} ${m.kind}${m.num} ${m.on}`)
check('stato: beat-roll della divisione giusta, look pieno e vuoto, comandi senza LED muti', () => {
  const b = { 'roll:4': note(1), 'roll:8': note(2), 'look:0': note(3), 'look:1': note(4), tap: note(5), panic: note(6), vjnext: note(7), master: note(8) }
  for (const k in b) b[k] = { ...b[k], port: 'X' }
  assert.deepEqual(short(ledMessages(b, { ...st, roll: 8, looks: [{}, null] }, P, new Map())), ['x note1 false', 'x note2 true', 'x note3 true', 'x note4 false'])
})
check('collegamento senza ingresso: tutte le porte; con ingresso: solo la sua, o nessuna', () => {
  const any = { blackout: { kind: 'cc', ch: 2, num: 9 } }, on = { ...st, blackout: true }
  assert.deepEqual(short(ledMessages(any, on, P, new Map())), ['x cc9 true', 'y cc9 true'])
  assert.deepEqual(short(ledMessages({ blackout: { ...any.blackout, port: 'Y' } }, on, P, new Map())), ['y cc9 true'])
  assert.deepEqual(short(ledMessages({ blackout: { ...any.blackout, port: 'Z' } }, on, P, new Map())), [])
})
check('collegamento tolto o spostato col LED acceso: si spegne', () => {
  const on = { ...st, blackout: true }, b = n => ({ blackout: { kind: 'note', ch: 0, num: n, port: 'X' } })
  const first = ledMessages(b(1), on, P, new Map())
  assert.deepEqual(short(ledMessages(b(2), on, P, first.sent)), ['x note2 true', 'x note1 false'])
  assert.deepEqual(short(ledMessages({}, on, P, first.sent)), ['x note1 false'])
})

// ---- the app's MIDI over the fake ports ----
await start()
midi.setBinding('blackout', note(36)); midi.setBinding('look:0', note(40)); midi.setBinding('look:1', note(41))
midi.setBinding('freeze', { kind: 'cc', ch: 1, num: 20, port: 'Knob' })
check('spento di fabbrica: nessun messaggio, nemmeno alla chiusura', () => {
  assert.equal(midi.ledsOn, false); assert.equal(timer, null)
  midi.stop(); void start(); assert.deepEqual(wire, [])
})
check('acceso: stato intero una volta, poi solo al cambio, note e CC sul loro canale', () => {
  midi.setLeds(true)
  assert.equal(store['djtographikz-midi-led'], 'true')
  assert.deepEqual(wire.map(m => m.join(' ')).sort(), ['o1 144 36 0', 'o1 144 40 127', 'o1 144 41 0', 'o2 177 20 0'])
  assert.deepEqual(tick(), [])
  wall.black = true; assert.deepEqual(tick(), ['o1 144 36 127']); assert.deepEqual(tick(), [])
  wall.frozen = true; assert.deepEqual(tick(), ['o2 177 20 127'])
  wall.black = wall.frozen = false; assert.deepEqual(tick().sort(), ['o1 144 36 0', 'o2 177 20 0'])
  store['djtographikz-looks'] = JSON.stringify([look, look]); assert.deepEqual(tick(), ['o1 144 41 127'])
})
check('Auto VJ e Tieni scena: lo stato arriva da App', () => {
  midi.setBinding('autovj', note(50)); midi.setBinding('vjhold', note(51)); tick()
  wall.autovj = wall.vjhold = true; assert.deepEqual(tick(), ['o1 144 50 127', 'o1 144 51 127'])
  wall.autovj = wall.vjhold = false; tick()
  midi.clearBinding('autovj'); midi.clearBinding('vjhold'); tick()
})
check('ricollegamento: rimanda tutto, anche se la porta torna prima del giro dopo', () => {
  wall.black = true; tick()
  wire.length = 0
  padOut.state = 'disconnected'; access.onstatechange(); assert.deepEqual(wire, [], 'niente verso una porta che non c\'e\'')
  padOut.state = 'connected'; access.onstatechange()
  assert.deepEqual(wire.map(m => m.join(' ')), ['o1 144 36 127', 'o1 144 40 127', 'o1 144 41 127'])
  access.onstatechange(); assert.equal(wire.length, 3, 'un evento qualunque non rimanda nulla')
  wall.black = false; tick()
})
check('eco della pressione: ignorata entro 50 ms, accettata dopo, anche in Learn', () => {
  const on = () => { wall.black = true; tick(); log.length = 0 }
  on(); clock += 20; say(padIn, 0x90, 36, 127)
  assert.deepEqual([log, wall.black], [[], true])
  clock += 40; say(padIn, 0x90, 36, 127); assert.deepEqual([log, wall.black], [['blackout'], false])
  say(padIn, 0x80, 36, 0); tick()
  on(); clock += 10; say(padIn, 0x90, 40, 127); say(knobIn, 0x90, 36, 127); say(padIn, 0x91, 36, 127); say(padIn, 0x90, 36, 90)
  assert.deepEqual(log, ['look', 'blackout'], 'passano un altro pad, un\'altra porta, un altro canale e un\'altra forza')
  say(padIn, 0x80, 36, 0); say(padIn, 0x80, 40, 0); tick()
  wall.frozen = true; tick(); log.length = 0
  clock += 10; say(knobIn, 0xb1, 20, 127); assert.deepEqual([log, wall.frozen], [[], true], 'eco di un CC')
  clock += 45; say(knobIn, 0xb1, 20, 127); assert.equal(wall.frozen, false)
  say(knobIn, 0xb1, 20, 0); tick()
  on(); midi.learn('tap'); clock += 10; say(padIn, 0x90, 36, 127)
  assert.deepEqual([midi.learning(), midi.getBinding('tap')], ['tap', undefined], 'il Learn ha preso il nostro messaggio')
  midi.cancelLearn(); wall.black = false; tick()
})
check('spento subito dopo l\'accensione: l\'eco dell\'accensione resta un\'eco', () => {
  wall.black = true; tick(); wall.black = false; timer(); log.length = 0
  clock += 20; say(padIn, 0x90, 36, 127); say(padIn, 0x90, 36, 0)
  assert.deepEqual([log, wall.black], [[], false])
  clock += 100
})
check('BLACK acceso, pad premuto per toglierlo, LED spento, rilascio vero entro 50 ms: muro acceso e nessun pad premuto', () => {
  wall.black = true; tick()
  clock += 1000; say(padIn, 0x90, 36, 127); assert.equal(wall.black, false)
  assert.deepEqual(tick(), ['o1 144 36 0'])
  say(padIn, 0x90, 36, 0)         // what the controller sends back
  clock += 30; say(padIn, 0x80, 36, 0)
  assert.equal(momentary.anyDown(), false); assert.equal(wall.black, false)
})
check('un rilascio con la forza di un\'accensione non si perde: BLACK tenuto torna indietro', () => {
  say(padIn, 0x90, 36, 100); assert.equal(wall.black, true)
  clock += 300; tick()
  clock += 10; say(padIn, 0x80, 36, 127)
  assert.deepEqual([momentary.anyDown(), wall.black], [false, false])
  tick()
})
check('invio che fallisce: un avviso solo, e i comandi vanno avanti', () => {
  const send = padOut.send, warn = console.warn
  console.warn = () => {}
  padOut.send = () => { throw new Error('chiusa') }
  for (const b of [true, false, true, false]) { wall.black = b; tick() }
  padOut.send = send; console.warn = warn
  assert.deepEqual(toasts, ['Pad: i LED non rispondono'])
  wall.black = true; assert.deepEqual(tick(), ['o1 144 36 127'])
  wall.black = false; tick()
})
check('interruttore spento, chiusura e perdita del motore: si spengono solo i LED accesi da noi', () => {
  const lit = ['o1 144 36 127', 'o1 144 40 127', 'o1 144 41 127'], off = ['o1 144 36 0', 'o1 144 40 0', 'o1 144 41 0']
  wall.black = true; tick()
  wire.length = 0; midi.setLeds(false)
  assert.deepEqual([wire.map(m => m.join(' ')), timer], [off, null])
  midi.setLeds(true); wire.length = 0; midi.stop()
  assert.deepEqual([wire.map(m => m.join(' ')), timer], [off, null])
  wire.length = 0; void start()
  assert.ok(timer, 'il motore torna, i LED no')
  assert.deepEqual(wire.map(m => m.join(' ')).filter(m => m.endsWith('127')), lit)
})
check('uscita con un altro nome: si sceglie a mano, resta scelta, e cambiandola si spegne la vecchia', () => {
  wall.black = true; tick(); padOut.name = 'Pad OUT'; access.onstatechange(); tick()
  assert.deepEqual(midi.ledChoices(), [{ input: 'Pad', output: '', outputs: ['Pad OUT', 'Knob', 'Synth'] }])
  wire.length = 0; midi.setLedOutput('Pad', 'Pad OUT')
  assert.ok(wire.some(m => m.join(' ') === 'o1 144 36 127'), 'il LED si accende')
  assert.ok(!wire.some(m => m[0] === 'o3'), 'niente alle altre uscite')
  assert.equal(store['djtographikz-midi-led-out'], '{"Pad":"Pad OUT"}')
  clock += 10; log.length = 0; say(padIn, 0x90, 36, 127); assert.deepEqual(log, [], 'l\'eco vale anche qui')
  wire.length = 0; midi.setLedOutput('Pad', 'Synth')
  assert.ok(wire.some(m => m.join(' ') === 'o1 144 36 0') && wire.some(m => m.join(' ') === 'o3 144 36 127'))
  padOut.name = 'Pad'; midi.setLedOutput('Pad', ''); assert.deepEqual(midi.ledChoices(), [])
})

console.log(`\n${checks} controlli passati`)

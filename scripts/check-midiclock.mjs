#!/usr/bin/env node
/**
 * The MIDI clock is a parser, and a parser that is quietly half a beat off
 * puts every visual on the offbeat for a whole set — which looks like the
 * beat detection is broken, not like the clock is. So it gets fed a
 * synthetic transport and asserted on.
 *
 *     node scripts/check-midiclock.mjs
 */
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import assert from 'node:assert/strict'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))

const out = await build({
  entryPoints: [join(REPO, 'src/engine/audio/MidiClock.ts')],
  bundle: true, format: 'esm', write: false, platform: 'neutral',
})
const { MidiClock, MIDI_CLOCK, MIDI_START, MIDI_STOP, MIDI_CONTINUE, MIDI_SONG_POSITION } =
  await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))

let checks = 0
const check = (name, fn) => { fn(); checks++; console.log('  ok', name) }

/** Tick a clock at `bpm` for `beats` beats, starting at t0. Returns the end time. */
function run(clock, bpm, beats, t0 = 1000, jitterMs = 0) {
  const tick = 60000 / (bpm * 24)
  let t = t0
  for (let i = 0; i < beats * 24; i++) {
    t += tick
    const j = jitterMs ? (Math.sin(i * 12.9898) * jitterMs) : 0
    clock.onByte(MIDI_CLOCK, t + j)
  }
  return t
}

check('un clock a 128 BPM legge 128 BPM', () => {
  const c = new MidiClock()
  c.onByte(MIDI_START, 1000)
  const t = run(c, 128, 4)
  const s = c.read(t)
  assert.equal(s.running, true)
  assert.ok(Math.abs(s.bpm - 128) < 0.5, `bpm=${s.bpm}`)
})

check('174 BPM drum & bass, e 92 a mezza velocita', () => {
  for (const bpm of [92, 128, 174]) {
    const c = new MidiClock()
    c.onByte(MIDI_START, 0)
    const t = run(c, bpm, 4, 0)
    assert.ok(Math.abs(c.read(t).bpm - bpm) < 0.5, `${bpm} -> ${c.read(t).bpm}`)
  }
})

check('la fase sta a 0 sul battito e a mezzo a meta battito', () => {
  const c = new MidiClock()
  c.onByte(MIDI_START, 1000)
  // the first tick after Start is tick 0, the downbeat: 2 beats = 48 ticks
  // later the 49th tick (index 48) opens the third beat and we are ON it
  const t = run(c, 120, 2 + 1 / 24)
  const onBeat = c.read(t)
  assert.ok(onBeat.beatPhase < 0.02, `fase sul battito = ${onBeat.beatPhase}`)
  const t2 = run(c, 120, 0.5, t)     // +12 ticks = half a beat
  const half = c.read(t2)
  assert.ok(Math.abs(half.beatPhase - 0.5) < 0.02, `mezza fase = ${half.beatPhase}`)
})

check('il secondo battito scatta al 25° tick, non al 24°', () => {
  const c = new MidiClock()
  c.onByte(MIDI_START, 1000)
  c.clearBeat()                       // the downbeat Start announced
  const t = run(c, 120, 1)            // 24 ticks: indices 0..23, all inside beat 1
  assert.equal(c.read(t).beatDetected, false, 'battito segnalato un tick in anticipo')
  const t2 = run(c, 120, 1 / 24, t)   // the 25th tick (index 24) opens beat 2
  assert.equal(c.read(t2).beatDetected, true)
  assert.ok(c.read(t2).beatPhase < 0.02, `fase all'inizio del battito 2 = ${c.read(t2).beatPhase}`)
})

check('la fase scorre fra un tick e l\'altro', () => {
  const c = new MidiClock()
  c.onByte(MIDI_START, 1000)
  const t = run(c, 120, 1)
  const a = c.read(t).beatPhase
  const b = c.read(t + 5).beatPhase   // 5ms later, no tick arrived
  assert.ok(b > a, `la fase non si muove fra i tick: ${a} -> ${b}`)
})

check('Start e un downbeat: la fase di battuta riparte da zero', () => {
  const c = new MidiClock()
  c.onByte(MIDI_START, 0)
  let t = run(c, 120, 3, 0)           // three beats in
  assert.ok(c.read(t).barPhase > 0.7, 'dovremmo essere sul quarto movimento')
  c.onByte(MIDI_START, t)
  t = run(c, 120, 0.25, t)
  assert.ok(c.read(t).barPhase < 0.1, `Start non ha riportato alla battuta: ${c.read(t).barPhase}`)
})

check('il battito viene segnalato una volta sola', () => {
  const c = new MidiClock()
  c.onByte(MIDI_START, 1000)
  const t = run(c, 120, 1)
  assert.equal(c.read(t).beatDetected, true)
  assert.equal(c.read(t).beatDetected, true, 'leggere non deve consumare')
  c.clearBeat()
  assert.equal(c.read(t + 1).beatDetected, false, 'segnalato due volte')
})

check('quattro movimenti fanno una battuta', () => {
  const c = new MidiClock()
  c.onByte(MIDI_START, 0)
  let t = 0
  const bars = []
  for (let b = 0; b < 4; b++) {
    t = run(c, 120, 1, t)
    bars.push(Math.round(c.read(t).barPhase * 4) % 4)
  }
  assert.deepEqual(bars, [1, 2, 3, 0])
})

check('il puntatore di posizione mette il clock nella battuta giusta', () => {
  const c = new MidiClock()
  c.onByte(MIDI_START, 0)
  run(c, 120, 2, 0)
  // 4 sedicesimi = un movimento: siamo sul secondo movimento della battuta
  c.onByte(MIDI_SONG_POSITION, 5000, 4, 0)
  const t = run(c, 120, 1 / 24, 5000)   // un tick solo, per riavviare l'orologio
  assert.ok(Math.abs(c.read(t).barPhase - 0.25) < 0.03, `barPhase = ${c.read(t).barPhase}`)
})

check('Stop spegne il clock, Continue lo riaccende', () => {
  const c = new MidiClock()
  c.onByte(MIDI_START, 0)
  let t = run(c, 120, 2, 0)
  assert.equal(c.read(t).running, true)
  c.onByte(MIDI_STOP, t)
  assert.equal(c.read(t).running, false)
  c.onByte(MIDI_CONTINUE, t)
  t = run(c, 120, 1, t)
  assert.equal(c.read(t).running, true)
})

check('un battito passato subito prima di Stop non scatta al Continue', () => {
  const c = new MidiClock()
  c.onByte(MIDI_START, 0)
  let t = run(c, 120, 1 + 1 / 24, 0)  // the 25th tick crossed into beat 2
  assert.equal(c.read(t).beatDetected, true)
  c.onByte(MIDI_STOP, t)
  c.onByte(MIDI_CONTINUE, t + 5000)
  t = run(c, 120, 0.5, t + 5000)
  assert.equal(c.read(t).beatDetected, false, 'battito stantio alla ripresa')
})

check('due tick arrivati insieme (burst USB) non spengono il clock', () => {
  const c = new MidiClock()
  c.onByte(MIDI_START, 0)
  let t = run(c, 128, 2, 0)
  const tick = 60000 / (128 * 24)
  t += tick; c.onByte(MIDI_CLOCK, t)
  c.onByte(MIDI_CLOCK, t + 1)         // the driver delivered the next one with it
  assert.equal(c.read(t + 1).running, true, 'un solo intervallo fuori range ha azzerato il tempo')
  assert.ok(Math.abs(c.read(t + 1).bpm - 128) < 0.5)
})

check('un transport che sparisce non resta "in corso" per sempre', () => {
  const c = new MidiClock()
  c.onByte(MIDI_START, 0)
  const t = run(c, 120, 2, 0)
  assert.equal(c.read(t).running, true)
  assert.equal(c.read(t + 3000).running, false, 'clock morto ancora dichiarato vivo')
})

check('un messaggio in ritardo non sposta il tempo', () => {
  const c = new MidiClock()
  c.onByte(MIDI_START, 1000)
  let t = run(c, 128, 2)
  const tick = 60000 / (128 * 24)
  // un tick arriva con 8ms di ritardo, il successivo recupera
  t += tick + 8; c.onByte(MIDI_CLOCK, t)
  t += tick - 8; c.onByte(MIDI_CLOCK, t)
  t = run(c, 128, 1, t)
  assert.ok(Math.abs(c.read(t).bpm - 128) < 1, `bpm dopo il ritardo = ${c.read(t).bpm}`)
})

check('un buco nel clock non produce un tempo assurdo', () => {
  const c = new MidiClock()
  c.onByte(MIDI_START, 0)
  let t = run(c, 128, 2, 0)
  t += 900                            // il cavo si stacca per quasi un secondo
  c.onByte(MIDI_CLOCK, t)
  const s = c.read(t)
  assert.ok(s.bpm === 0 || Math.abs(s.bpm - 128) < 5, `bpm = ${s.bpm}`)
})

check('senza abbastanza tick non dichiara un tempo', () => {
  const c = new MidiClock()
  c.onByte(MIDI_START, 0)
  run(c, 128, 0.1, 0)                 // ~2 tick
  assert.equal(c.read(100).running, false)
})

check('reset dimentica tutto', () => {
  const c = new MidiClock()
  c.onByte(MIDI_START, 0)
  const t = run(c, 128, 2, 0)
  assert.equal(c.seen, true)
  c.reset()
  assert.equal(c.seen, false)
  assert.equal(c.read(t).running, false)
})

// Web MIDI timestamps on some ports are whole milliseconds. A tick at 128 BPM
// is 19.53 ms: every interval then reads 19 or 20, and the median of them said
// 125 or 131.6 and hopped between the two for the whole set.
check('timestamp al millisecondo: il tempo resta entro mezzo BPM e non salta', () => {
  for (const bpm of [120, 128, 140, 174]) {
    const c = new MidiClock()
    const tick = 60000 / (bpm * 24)
    let lo = Infinity, hi = -Infinity
    for (let i = 0; i < 24 * 40; i++) {
      const t = Math.round(1000 + i * tick)
      c.onByte(MIDI_CLOCK, t)
      if (i > 48) { const b = c.read(t).bpm; lo = Math.min(lo, b); hi = Math.max(hi, b) }
    }
    assert.ok(Math.abs(lo - bpm) < 0.5 && Math.abs(hi - bpm) < 0.5, `${bpm}: letto fra ${lo.toFixed(2)} e ${hi.toFixed(2)}`)
  }
})

// Software that emits the ticks with its audio buffer: 11.6 or 23.2 ms apart, or
// several at once. It read 215 for 150, 174 and 200, and 108 for everything.
check('tick a blocchi audio: il tempo resta quello vero entro il 4 %', () => {
  for (const [buf, rate] of [[256, 44100], [512, 44100], [512, 48000], [1024, 44100], [1024, 48000]]) {
    for (const bpm of [100, 128, 140, 150, 174, 200]) {
      const c = new MidiClock(), block = buf / rate * 1000
      c.onByte(MIDI_START, 0)
      for (let i = 1; i < 24 * 40; i++) {
        const t = Math.ceil(i * 60000 / (bpm * 24) / block) * block
        c.onByte(MIDI_CLOCK, t)
        if (i < 96) continue
        const s = c.read(t)
        assert.ok(s.running && Math.abs(s.bpm / bpm - 1) < 0.04, `${buf}@${rate}, ${bpm}: letto ${s.bpm.toFixed(1)}`)
      }
    }
  }
})

check('un tick perso non piega il tempo', () => {
  const c = new MidiClock()
  const tick = 60000 / (128 * 24)
  let t = 1000
  for (let i = 0; i < 24 * 4; i++) {
    t += tick
    if (i === 80) continue   // dropped on the wire: the next interval is double
    c.onByte(MIDI_CLOCK, t)
    if (i > 80) assert.ok(Math.abs(c.read(t).bpm - 128) < 0.5, `dopo il tick perso: ${c.read(t).bpm}`)
  }
})

// Tick 23 with tick 24 late: `within` reached 1, the beat phase wrapped to 0 and
// the bar, still on the old beat, jumped back a quarter for a frame.
check('un tick del battere in ritardo non fa tornare indietro la battuta', () => {
  const c = new MidiClock()
  c.onByte(MIDI_START, 1000)
  const t = run(c, 140, 1)            // last tick in: index 23
  let last = c.read(t).barPhase
  for (let ms = 1; ms <= 40; ms++) {
    const bar = c.read(t + ms).barPhase
    assert.ok(bar >= last, `barPhase indietro a +${ms} ms: ${last.toFixed(3)} -> ${bar.toFixed(3)}`)
    last = bar
  }
  assert.ok(last < 0.25, `battuta oltre il battito non ancora arrivato: ${last}`)
})

// `positioned`: are the ticks counted from a known point of the bar?
check('senza Start il tempo c\'e\' ma la posizione no; Start la da\'', () => {
  const c = new MidiClock()
  let t = run(c, 140, 2)
  assert.equal(c.read(t).running, true)
  assert.equal(c.read(t).positioned, false, 'aggancio a meta battito dichiarato esatto')
  c.onByte(MIDI_START, t)
  t = run(c, 140, 1, t)
  assert.equal(c.read(t).positioned, true)
  c.reset(); t = run(c, 140, 1, t)
  assert.equal(c.read(t).positioned, false, 'reset non ha dimenticato la posizione')
  c.onByte(MIDI_SONG_POSITION, t, 4, 0); t = run(c, 140, 1, t)
  assert.equal(c.read(t).positioned, true, 'il puntatore da\' la posizione')
})

check('un buco nel cavo perde la posizione, un burst USB no', () => {
  const c = new MidiClock()
  c.onByte(MIDI_START, 1000)
  let t = run(c, 140, 4)
  c.onByte(MIDI_CLOCK, t + 1)
  t = run(c, 140, 1, t)
  assert.equal(c.read(t).positioned, true, 'il burst ha tolto la posizione')
  t = run(c, 140, 2, t + 100 * 60000 / (140 * 24))   // 100 ticks lost
  assert.equal(c.read(t).running, true)
  assert.equal(c.read(t).positioned, false, 'dopo 100 tick persi la fase e\' ancora dichiarata esatta')
})

check('Continue riparte da Stop o dal puntatore, qualunque tick sia arrivato da fermo', () => {
  const c = new MidiClock()
  c.onByte(MIDI_START, 1000)
  let t = run(c, 140, 2)
  c.onByte(MIDI_STOP, t); c.onByte(MIDI_CONTINUE, t + 5000)
  t = run(c, 140, 1, t + 5000)
  assert.equal(c.read(t).positioned, true, 'Stop e Continue puliti')
  c.onByte(MIDI_STOP, t)
  t = run(c, 140, 0.5, t)
  assert.equal(c.read(t).positioned, false, 'da fermo la posizione non si muove coi tick')
  c.onByte(MIDI_SONG_POSITION, t, 0, 0)
  t = run(c, 140, 1.5, t)             // still stopped: tempo only
  c.onByte(MIDI_CONTINUE, t)
  assert.equal(c.read(t).beatDetected, false, 'un battito contato da fermo scatta alla ripresa')
  t = run(c, 140, 1 / 24, t)
  assert.ok(c.read(t).positioned && c.read(t).barPhase < 0.001, `SPP 0 + Continue: battuta a ${c.read(t).barPhase}`)
  // Stop at beat 2 of the bar, ten ticks, Continue: beat 2 again
  c.onByte(MIDI_START, t); t = run(c, 140, 1, t)
  c.onByte(MIDI_STOP, t); t = run(c, 140, 10 / 24, t)
  c.onByte(MIDI_CONTINUE, t); t = run(c, 140, 1 / 24, t)
  assert.ok(Math.abs(c.read(t).barPhase - 0.25) < 0.001, `Stop + Continue: battuta a ${c.read(t).barPhase}`)
})

// --- src/renderer/midi.ts: which port the clock is read from ---
// A fake MIDIAccess; the engine is only the clock the messages end up in.
const ports = new Map()
const port = (id, state = 'connected') => { const p = { id, name: id, state, onmidimessage: null }; ports.set(id, p); return p }
const access = { inputs: ports, onstatechange: null }
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { requestMIDIAccess: async () => access } })
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} }
globalThis.window = globalThis
const midiOut = await build({
  entryPoints: [join(REPO, 'src/renderer/midi.ts')], bundle: true, format: 'esm', write: false, platform: 'neutral',
  alias: { '@engine': join(REPO, 'src/engine') },
  plugins: [{ name: 'no-react', setup(b) {
    b.onResolve({ filter: /Toasts\/Toasts$/ }, () => ({ path: 't', namespace: 'stub' }))
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export function pushToast() {}' }))
  } }],
})
const { midi } = await import('data:text/javascript;base64,' + Buffer.from(midiOut.outputFiles[0].text).toString('base64'))
const A = port('a'), B = port('b')
const wall = { frozen: false }, sent = []
let last
const fake = { audioAnalyzer: { midiClock: new MidiClock() }, isFrozen: () => wall.frozen }
await midi.start(fake, cmd => { sent.push(cmd.type); last = cmd.value; if (cmd.type === 'freeze') wall.frozen = cmd.value })
const say = (p, timeStamp, ...bytes) => p.onmidimessage({ data: Uint8Array.from(bytes), timeStamp, target: p })
/** Interleaved ticks from `trains` [port, bpm, offset in ticks], from t0 for `ms`. */
const trains = (t0, ms, ...list) => {
  const ev = list.flatMap(([p, bpm, off]) => {
    const tick = 60000 / (bpm * 24)
    return Array.from({ length: Math.floor(ms / tick) }, (_, i) => [t0 + (i + off) * tick, p])
  }).sort((x, y) => x[0] - y[0])
  for (const [t, p] of ev) say(p, t, MIDI_CLOCK)
  return t0 + ms
}
const clk = () => fake.audioAnalyzer.midiClock

check('due porte col clock: il tempo e\' quello di una sola', () => {
  for (const [bpm, off] of [[140, 0.5], [140, 0.25], [175, 0.5]]) {
    clk().reset()
    const t0 = 1e5 * off + bpm * 1e6    // each case well after the previous one's silence
    say(A, t0, MIDI_START)
    const t = trains(t0, 3000, [A, bpm, 0], [B, bpm, off])
    const s = clk().read(t)
    assert.ok(s.running && Math.abs(s.bpm - bpm) < 0.5, `${bpm} BPM sfasato di ${off}: letto ${s.bpm}`)
  }
})

check('il trasporto dell\'altra porta non tocca il clock seguito', () => {
  let t = 3e8
  say(A, t, MIDI_START); t = trains(t, 2000, [A, 140, 0])
  say(B, t, MIDI_STOP); say(B, t, MIDI_SONG_POSITION, 4, 0)
  t = trains(t, 1000, [A, 140, 0])
  assert.equal(clk().read(t).running, true); assert.equal(clk().read(t).positioned, true)
  say(B, t, 0xfe); say(B, t, 0xf0, 1, 0xf7)     // Active Sensing, SysEx: nothing to do with the clock
})

check('la sorgente tace: resta il suo tempo, poi subentra l\'altra porta', () => {
  let t = 4e8
  say(A, t, MIDI_START); t = trains(t, 2000, [A, 140, 0])
  say(A, t + 1400, 0xfe)                         // Active Sensing does not keep the source alive
  trains(t + 100, 1000, [B, 100, 0])
  assert.ok(Math.abs(clk().read(t + 1100).bpm - 140) < 0.5, 'entro 1,5 s la seconda porta e\' ignorata')
  // the same port after a long pause: its last tempo is still there at the first tick
  t += 10000; say(A, t, MIDI_CLOCK)
  assert.ok(Math.abs(clk().read(t).bpm - 140) < 0.5, 'la stessa porta che riprende non azzera il tempo')
  t = trains(t + 1600, 2000, [B, 100, 0])
  assert.ok(Math.abs(clk().read(t).bpm - 100) < 0.5, `cambio di sorgente: ${clk().read(t).bpm}`)
  assert.equal(clk().read(t).positioned, false, 'la posizione era dell\'altra porta')
})

check('la sorgente tace: SPP e Continue dell\'altra porta danno la posizione', () => {
  let t = 45e7
  say(A, t, MIDI_START); t = trains(t, 1000, [A, 140, 0])
  say(B, t + 100, MIDI_SONG_POSITION, 4, 0)      // A is still the source
  assert.ok(Math.abs(clk().read(t + 100).bpm - 140) < 0.5)
  t += 5000
  say(B, t, MIDI_SONG_POSITION, 4, 0); say(B, t, MIDI_CONTINUE)
  t = trains(t, 1000, [B, 120, 0])
  const s = clk().read(t)
  assert.ok(Math.abs(s.bpm - 120) < 0.5, `letto ${s.bpm}`)
  assert.equal(s.positioned, true, 'posizione della nuova porta persa')
})

check('due porte speculari riprendono a meta\' brano: la posizione resta', () => {
  let t = 46e7
  const both = (...bytes) => { say(A, t, ...bytes); say(B, t, ...bytes) }
  for (const [first, second] of [[A, B], [B, A]]) {
    t += 1e6
    both(MIDI_START); t = trains(t, 2000, [A, 140, 0], [B, 140, 0.1]); both(MIDI_STOP)
    t += 5000
    both(MIDI_SONG_POSITION, 4, 0); both(MIDI_CONTINUE)
    t = trains(t, 1000, [first, 140, 0], [second, 140, 0.1])
    const s = clk().read(t)
    assert.equal(s.positioned, true, 'posizione persa alla ripresa')
    assert.ok(Math.abs(s.barPhase - 0.833) < 0.02, `barPhase = ${s.barPhase}`)
  }
})

check('un SPP isolato dell\'altra porta non toglie la sorgente ne\' invecchia', () => {
  let t = 48e7
  say(A, t, MIDI_START); t = trains(t, 1000, [A, 140, 0]) + 5000
  say(B, t, MIDI_SONG_POSITION, 4, 0)
  assert.ok(Math.abs(clk().read(t).bpm - 140) < 0.5, 'tempo di A azzerato')
  say(A, t + 500, MIDI_START); t = trains(t + 500, 1000, [A, 140, 0], [B, 140, 0.5])
  assert.equal(clk().read(t).positioned, true, 'lo Start di A non e\' passato')
  t = trains(t + 1600, 1000, [B, 100, 0])        // B kept ticking since that position
  assert.equal(clk().read(t).positioned, false, 'posizione vecchia data per buona')
})

check('la porta scollegata lascia subito il posto', () => {
  let t = 5e8
  say(A, t, MIDI_START); t = trains(t, 2000, [A, 140, 0])
  A.state = 'disconnected'; access.onstatechange()
  t = trains(t + 100, 1000, [B, 100, 0])
  assert.ok(Math.abs(clk().read(t).bpm - 100) < 0.5, `letto ${clk().read(t).bpm}`)
  A.state = 'connected'; access.onstatechange()
})

// A cable that comes out mid-hold never sends the note-off
check('porta staccata col pad premuto: FREEZE si rilascia, una volta sola', () => {
  const realNow = performance.now.bind(performance)
  let now = 1000
  performance.now = () => now
  try {
    midi.setBinding('freeze', { kind: 'cc', ch: 0, num: 20 })
    say(A, 1, 0xb0, 20, 127); assert.equal(wall.frozen, true)
    now += 500
    access.onstatechange(); assert.equal(wall.frozen, true, 'un evento di altre porte non rilascia nulla')
    A.state = 'disconnected'; access.onstatechange()
    assert.equal(wall.frozen, false, 'il muro resta fermo')
    // B holds it now: more events about the port already gone must not let go
    say(B, 2, 0xb0, 20, 127); assert.equal(wall.frozen, true, 'la pressione dopo lo stacco non va persa')
    now += 500
    access.onstatechange(); assert.equal(wall.frozen, true, 'la porta gia\' staccata rilascia di nuovo')
    say(B, 3, 0xb0, 20, 0); assert.equal(wall.frozen, false)
  } finally { performance.now = realNow; A.state = 'connected'; access.onstatechange() }
})

check('staccare una porta non rilascia il pad tenuto sull\'altra', () => {
  const realNow = performance.now.bind(performance)
  let now = 1000
  performance.now = () => now
  try {
    say(A, 1, 0xb0, 20, 127); assert.equal(wall.frozen, true)
    now += 500
    B.state = 'disconnected'; access.onstatechange()
    assert.equal(wall.frozen, true, 'stacco di B, rilasciato il pad di A')
    say(A, 2, 0xb0, 20, 0); assert.equal(wall.frozen, false, 'il rilascio vero non fa nulla')
  } finally { performance.now = realNow; B.state = 'connected'; access.onstatechange() }
})

// Faders go out on a timer: send what is pending now
const fader = (p, ...bytes) => { last = undefined; say(p, 1, ...bytes); midi.flushFaders(); return last }
const learn = (id, p, ...bytes) => { midi.learn(id); say(p, 1, ...bytes) }

check('due controller sullo stesso CC: ognuno muove il suo comando', () => {
  midi.setBinding('intensity', { kind: 'cc', ch: 0, num: 7 })   // saved before bindings had a port
  assert.equal(fader(A, 0xb0, 7, 127), 1); assert.equal(fader(B, 0xb0, 7, 0), 0)
  learn('crossfade', A, 0xb0, 7, 100)
  assert.equal(midi.getBinding('intensity'), undefined, 'il binding senza porta vale ovunque: va spostato')
  assert.equal(fader(A, 0xb0, 7, 127), 1)
  assert.equal(fader(B, 0xb0, 7, 127), undefined, 'il CC 7 di B muove il crossfade imparato su A')
  learn('master', B, 0xb0, 7, 100)
  assert.equal(midi.getBinding('crossfade')?.port, 'a', 'il learn su B toglie il binding di A')
  sent.length = 0; fader(A, 0xb0, 7, 127); fader(B, 0xb0, 7, 127)
  assert.deepEqual(sent, ['crossfade', 'brightness'])
})

// Windows puts "2- " before the name when the device moves to another USB socket
check('stesso controller in un\'altra presa USB: i comandi rispondono ancora', () => {
  const nano = Object.assign(port('n1'), { name: 'nanoKONTROL2' }), moved = Object.assign(port('n2'), { name: '2- nanoKONTROL2' })
  access.onstatechange()
  learn('master', nano, 0xb0, 9, 100); assert.equal(fader(moved, 0xb0, 9, 127), 1)
  learn('master', moved, 0xb0, 9, 100); assert.equal(fader(nano, 0xb0, 9, 127), 1)
  assert.equal(fader(A, 0xb0, 9, 127), undefined, 'risponde anche un altro dispositivo')
  // Two equal devices, one goes: warned. Same one back under the other name: not.
  moved.state = 'disconnected'; access.onstatechange()
  assert.deepEqual(midi.lostNames, [nano.name], 'uno dei due uguali manca')
  midi.seenNames.set(nano.name, 1); access.onstatechange()
  assert.deepEqual(midi.lostNames, [])
  nano.state = 'disconnected'; access.onstatechange()
  assert.deepEqual(midi.lostNames, [nano.name])
  moved.state = 'connected'; access.onstatechange()
  assert.deepEqual(midi.lostNames, [], 'è tornato con il prefisso di Windows')
  ports.delete('n1'); ports.delete('n2')
  midi.seenNames.delete(nano.name); access.onstatechange()
})

check('learn di un fader a 14 bit che parte da zero: prende il byte alto', () => {
  midi.learn('motionblur')
  say(A, 1000, 0xb0, 19, 0); say(A, 1001, 0xb0, 51, 40)
  assert.equal(midi.getBinding('motionblur').num, 19)
  // CC 32..63 on their own stay learnable: other port, or too long after
  midi.learn('motionblur'); say(B, 2000, 0xb0, 19, 0); say(A, 2001, 0xb0, 51, 40)
  assert.equal(midi.getBinding('motionblur').num, 51)
  midi.learn('motionblur'); say(A, 3000, 0xb0, 20, 0); say(A, 3500, 0xb0, 52, 40)
  assert.equal(midi.getBinding('motionblur').num, 52)
})

check('CC 64 e\' il centro esatto, gli estremi restano 0 e 1', () => {
  midi.setBinding('cam:rotation', { kind: 'cc', ch: 0, num: 30 })
  const rot = v => fader(A, 0xb0, 30, v).rotation
  assert.equal(rot(64), 0); assert.equal(rot(0), -180); assert.equal(rot(127), 180)
  assert.ok(rot(63) < 0 && rot(65) > 0)
})

check('una porta persa si segnala anche se ne resta un\'altra', () => {
  assert.deepEqual(midi.lostNames, [])
  A.state = 'disconnected'; access.onstatechange()
  assert.deepEqual(midi.lostNames, ['a'])
  A.state = 'connected'; access.onstatechange()
  assert.deepEqual(midi.lostNames, [])
})

console.log(`\n${checks} controlli passati`)

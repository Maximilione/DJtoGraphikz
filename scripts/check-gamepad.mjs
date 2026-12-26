#!/usr/bin/env node
/** Gamepad: edge detection, dead zone, axis normalisation, learn.  node scripts/check-gamepad.mjs */
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import assert from 'node:assert/strict'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const out = await build({ entryPoints: [join(REPO, 'src/renderer/gamepadLogic.ts')], bundle: true, format: 'esm', write: false, platform: 'neutral' })
const { GamepadTracker, normalizeAxis, DEAD_ZONE, bindingKey } =
  await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))

const check = (name, fn) => { fn(); console.log('  ok', name) }
const fr = (buttons, axes = []) => ({ buttons, axes })

check('dead zone: centro = 0.5, estremi 0 e 1', () => {
  assert.equal(normalizeAxis(0), 0.5)
  assert.equal(normalizeAxis(DEAD_ZONE - 0.01), 0.5)
  assert.equal(normalizeAxis(-DEAD_ZONE + 0.01), 0.5)
  assert.equal(normalizeAxis(1), 1)
  assert.equal(normalizeAxis(-1), 0)
  assert.ok(normalizeAxis(DEAD_ZONE + 0.01) > 0.5)
  assert.equal(normalizeAxis(NaN), 0.5)
  assert.equal(normalizeAxis(5), 1)
})
check("il primo frame e' solo baseline (tasto gia' giu' non preme)", () => {
  const t = new GamepadTracker()
  assert.deepEqual(t.poll(0, fr([1, 0])), [])
})
check('pressed / released sulle soglie, una volta sola', () => {
  const t = new GamepadTracker()
  t.poll(0, fr([0]))
  const d = t.poll(0, fr([1]))
  assert.equal(d.length, 1); assert.ok(d[0].pressed && !d[0].released)
  assert.deepEqual(t.poll(0, fr([1])), [])
  const u = t.poll(0, fr([0]))
  assert.ok(u[0].released && !u[0].pressed)
})
check('grilletto analogico: valori intermedi passano, edge a 0.5', () => {
  const t = new GamepadTracker()
  t.poll(0, fr([0]))
  assert.ok(!t.poll(0, fr([0.3]))[0].pressed)
  assert.ok(t.poll(0, fr([0.6]))[0].pressed)
})
check('grilletto analogico: la corsa arriva a 1 e torna a 0', () => {
  const t = new GamepadTracker()
  const seen = [0, 0.3, 0.7, 0.95, 1, 1, 0.8, 0.45, 0.2, 0, 0].flatMap(v => t.poll(0, fr([v])).map(e => e.value))
  assert.deepEqual(seen, [0.3, 0.7, 0.95, 1, 0.8, 0.45, 0.2, 0])
})
check('asse: debounce e dead zone silenziosa', () => {
  const t = new GamepadTracker()
  t.poll(0, fr([], [0]))
  assert.deepEqual(t.poll(0, fr([], [0.05])), [])
  const e = t.poll(0, fr([], [1]))
  assert.equal(e[0].value, 1)
  assert.deepEqual(t.poll(0, fr([], [1])), [])
})
check('pad indipendenti e drop riparte da baseline', () => {
  const t = new GamepadTracker()
  t.poll(0, fr([0])); t.poll(1, fr([0]))
  assert.equal(t.poll(1, fr([1])).length, 1)
  assert.equal(t.poll(0, fr([0])).length, 0)
  t.drop(1)
  assert.deepEqual(t.poll(1, fr([1])), [])
})
check('learn: pulsante, asse lontano dalla base, non il rumore', () => {
  const t = new GamepadTracker()
  t.poll(0, fr([0], [-1, 0]))           // grilletto a riposo su -1
  let f = fr([0], [-0.9, 0]), e = t.poll(0, f)
  assert.equal(t.learnCandidate(0, f, e), null)
  f = fr([0], [1, 0]); e = t.poll(0, f)
  assert.deepEqual(t.learnCandidate(0, f, e), { kind: 'axis', num: 0 })
  f = fr([1], [1, 0]); e = t.poll(0, f)
  assert.deepEqual(t.learnCandidate(0, f, e), { kind: 'btn', num: 0 })
  assert.equal(bindingKey({ kind: 'btn', num: 3 }), 'btn:3')
})

check('asse come pulsante: scatta a 0.75, una volta, e si rilascia', () => {
  const t = new GamepadTracker()
  const at = a => t.poll(0, fr([], [a])).map(e => [e.pressed, e.released])[0]
  at(0)
  assert.deepEqual(at(0.4), [false, false]); assert.deepEqual(at(0.9), [true, false])
  assert.deepEqual(at(1), [false, false]); assert.deepEqual(at(0), [false, true])
})
check("learn di un trigger: l'asse si prende solo oltre la soglia, mai verso -1", () => {
  const t = new GamepadTracker()
  t.poll(0, fr([], [-1, 0]))
  const learn = (...axes) => { const f = fr([], axes); return t.learnCandidate(0, f, t.poll(0, f), true) }
  assert.equal(learn(0.1, 0), null, 'a meta\' corsa il resto farebbe scattare il comando')
  assert.equal(learn(0.1, -1), null)
  assert.deepEqual(learn(1, -1), { kind: 'axis', num: 0 })
})

check('learn di una levetta che non riposa esattamente a zero', () => {
  for (const rest of [-0.1, -0.03, 0, 0.004, 0.03, 0.1]) for (const dir of [1, -1]) for (const steps of [1, 6, 60]) for (const trigger of [true, false]) {
    const t = new GamepadTracker()
    t.poll(0, fr([], [rest]))
    let got = null, after = false
    for (let i = 1; i <= steps; i++) {
      const f = fr([], [rest + (dir - rest) * i / steps]), e = t.poll(0, f)
      if (got) after ||= e.some(x => x.pressed)
      got ??= t.learnCandidate(0, f, e, trigger)
    }
    const want = trigger && dir < 0 ? null : { kind: 'axis', num: 0 }
    assert.deepEqual(got, want, `riposo ${rest}, verso ${dir}, ${steps} fotogrammi, trigger ${trigger}`)
    if (trigger) assert.ok(!after, 'il resto della corsa fa scattare il comando appena assegnato')
  }
  const t = new GamepadTracker()
  t.poll(0, fr([], [0.9]))   // riposa a fondo scala: il tremolio non e' una scelta
  const f = fr([], [1])
  assert.equal(t.learnCandidate(0, f, t.poll(0, f), true), null)
})

// --- a look held on a pad: letting go gives back the look AND what the command itself
// switched off (the Auto VJ). dispatch returns that way back; without one, only the look.
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
  getGamepads: () => [{ index: 0, id: 'pad', axes: [], buttons: [{ value: pad }] }],
  requestMIDIAccess: async () => ({ inputs: new Map([['m', midiIn]]) }),
} })
const midiIn = { id: 'm', name: 'm', state: 'connected', onmidimessage: null }
globalThis.toasts = []
let pad = 0, clock = 1000, frame = null
performance.now = () => clock
globalThis.window = globalThis
globalThis.addEventListener = () => {}
const bank = JSON.stringify([{ name: 'uno', thumb: '', preset: { name: 'uno', effect: 'tunnel', post: [], colors: ['#000000', '#111111', '#222222'] } }])
globalThis.localStorage = { getItem: k => k === 'djtographikz-looks' ? bank : null, setItem() {}, removeItem() {} }
globalThis.requestAnimationFrame = fn => { frame = fn; return 1 }
const appOut = await build({
  stdin: { contents: "export { gamepad } from './gamepad'; export { midi, MIDI_TARGETS } from './midi'; export { sanitizeCmd } from './phoneCmd'", resolveDir: join(REPO, 'src/renderer') },
  bundle: true, format: 'esm', write: false, platform: 'neutral', alias: { '@engine': join(REPO, 'src/engine') },
  plugins: [{ name: 'no-react', setup(b) {
    b.onResolve({ filter: /Toasts\/Toasts$/ }, () => ({ path: 't', namespace: 'stub' }))
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export function pushToast(m) { globalThis.toasts.push(m) }' }))
  } }],
})
const { gamepad, midi, MIDI_TARGETS, sanitizeCmd } = await import('data:text/javascript;base64,' + Buffer.from(appOut.outputFiles[0].text).toString('base64'))
let log = [], back = () => { log.push('vj') }
let black = false, roll = 0, level = 0
const engine = { createPreset: () => 'prima', applyPreset: p => log.push(p), isBlackout: () => black,
  getBeatRoll: () => roll, getIntensity: () => level }
const dispatch = raw => {
  // the validation and the effect of App's own dispatchCmd, for the commands with a value to put back
  const cmd = sanitizeCmd(raw, { effects: new Set(), posts: new Set(), transitions: new Set(), blendModes: new Set(), genres: new Set(), sources: new Set() })
  assert.ok(cmd, `comando rifiutato: ${JSON.stringify(raw)}`)
  if (cmd.type === 'blackout') black = cmd.value
  if (cmd.type === 'beatRoll') roll = roll === cmd.value ? 0 : cmd.value
  if (cmd.type === 'intensity') level = cmd.value
  if (cmd.type === 'intensityHit') level = level >= 1 ? 0 : 1
  log.push(cmd.type); return back
}
gamepad.setBinding('look:0', { kind: 'btn', num: 0 }); gamepad.start(engine, dispatch)
midi.setBinding('look:0', { kind: 'note', ch: 0, num: 60 }); await midi.start(engine, dispatch)
frame()   // baseline
const sources = {
  gamepad: on => { pad = on ? 1 : 0; frame() },
  MIDI: on => midiIn.onmidimessage({ data: Uint8Array.from([on ? 0x90 : 0x80, 60, 100]), timeStamp: clock, target: midiIn }),
}
const bind = {
  gamepad: id => { gamepad.clearAll(); gamepad.setBinding(id, { kind: 'btn', num: 0 }) },
  MIDI: id => { midi.setBinding(id, { kind: 'note', ch: 0, num: 60 }) },
}
for (const [name, set] of Object.entries(sources)) {
  const hold = ms => { log = []; set(true); clock += ms; set(false); return log }
  check(`${name}: look tenuto e rilasciato ripristina look e Auto VJ`, () => assert.deepEqual(hold(500), ['look', 'prima', 'vj']))
  check(`${name}: tocco breve non ripristina nulla`, () => assert.deepEqual(hold(100), ['look']))
  check(`${name}: niente limite di tempo sul pad tenuto`, () => assert.deepEqual(hold(90_000), ['look', 'prima', 'vj']))
  check(`${name}: dispatch senza ripristino, torna solo il look`, () => {
    back = undefined
    assert.deepEqual(hold(500), ['look', 'prima'])
    back = () => { log.push('vj') }
  })
  bind[name]('look:1')
  check(`${name}: slot vuoto tenuto e rilasciato, non torna nessuna immagine`, () => assert.deepEqual(hold(500), []))
  bind[name]('blackout')
  check(`${name}: BLACK tenuto torna com'era, anche se intanto un'altra superficie l'ha tolto`, () => {
    for (const other of [false, true]) {
      set(true); assert.equal(black, true)
      if (other) black = false
      clock += 500; set(false)
      assert.equal(black, false)
    }
  })
  bind[name]('autovj')
  check(`${name}: Auto VJ tenuto, al rilascio il ritorno che ha dato App e nessun secondo comando`, () => assert.deepEqual(hold(500), ['autovj', 'vj']))
  bind[name]('vjhold')
  check(`${name}: Tieni scena tenuto, al rilascio il ritorno che ha dato App`, () => assert.deepEqual(hold(500), ['vjHold', 'vj']))
  for (const n of [4, 8, 16]) {
    bind[name](`roll:${n}`)
    check(`${name}: Beat-roll 1/${n}, tenuto torna com'era, un tocco resta`, () => {
      for (const before of [0, 8]) {
        const pressed = before === n ? 0 : n
        roll = before; set(true); assert.equal(roll, pressed); clock += 500; set(false)
        assert.equal(roll, before, `tenuto, prima ${before}`)
        set(true); clock += 100; set(false)
        assert.equal(roll, pressed, `tocco, prima ${before}`)
        // another surface put the old value back, or a third one, while the pad was down
        for (const meanwhile of [before, 4, 16]) {
          roll = before; set(true); roll = meanwhile; clock += 500; set(false)
          assert.equal(roll, before, `prima ${before}, intanto ${meanwhile}`)
        }
      }
    })
  }
  bind[name]('hit')
  check(`${name}: colpo di intensità, tenuto torna com'era, un tocco resta`, () => {
    for (const [before, pressed] of [[0, 1], [0.8, 1], [1, 0]]) {
      level = before; set(true); assert.equal(level, pressed); clock += 500; set(false)
      assert.equal(level, before, `tenuto, prima ${before}`)
      set(true); clock += 100; set(false)
      assert.equal(level, pressed, `tocco, prima ${before}`)
    }
    level = 0.2; set(true); level = 0.9; clock += 500; set(false)
    assert.equal(level, 0.9, "l'Intensità scelta intanto dall'Auto VJ resta")
  })
  check(`${name}: ogni voce nuova manda il suo comando`, () => {
    const sent = { vjhold: 'vjHold', vjnext: 'vjNext', 'seq:next': 'seqNext', 'seq:prev': 'seqPrev', 'roll:4': 'beatRoll', 'roll:8': 'beatRoll', 'roll:16': 'beatRoll', 'pal:next': 'paletteStep', 'pal:prev': 'paletteStep', hit: 'intensityHit', reel: 'reelSave' }
    for (const [id, type] of Object.entries(sent)) { bind[name](id); assert.deepEqual(hold(100), [type], id) }
    // stored by id: a new one goes after all the old ones, none repeated
    const ids = MIDI_TARGETS.map(t => t.id)
    assert.deepEqual(ids.slice(-12), ['look:15', ...Object.keys(sent)])
    assert.equal(new Set(ids).size, ids.length)
  })
}
check('learn di un pulsante gia\' assegnato: passa al nuovo comando, con avviso', () => {
  bind.gamepad('look:0'); toasts.length = 0; log = []
  gamepad.learn('tap'); pad = 1; frame(); pad = 0; frame()
  assert.equal(gamepad.getBinding('look:0'), undefined, 'il pannello mostra ancora il vecchio comando')
  assert.deepEqual(toasts, ['Pulsante 0 spostato da Look 1'])
  pad = 1; frame(); pad = 0; frame()
  assert.deepEqual(log, ['tap'])
})

#!/usr/bin/env node
/**
 * The flash limiter's rule, without a GPU: flashes at every rate go through the
 * real FlashGate the way Engine.limitFlashes uses them (the
 * measure can come back frames late), and what the room would see is counted
 * on the light that comes out, not on the gate's own counters. Then the same
 * rule on the real DMX sender.
 * It proves the app's own rule, not the safety of a show: that takes a
 * measuring tool on a recording.
 *
 *     node scripts/check-flash.mjs
 */
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import assert from 'node:assert/strict'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const load = async (entry, plugins = []) => {
  const out = await build({ entryPoints: [join(REPO, entry)], bundle: true, format: 'esm', write: false, platform: 'neutral', logLevel: 'error', plugins })
  return import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))
}
const { FlashGate } = await load('src/engine/flashLimit.ts')

let checks = 0
const check = (name, fn) => { fn(); checks++; console.log('  ok', name) }
const F = 1000 / 60
let seed = 1
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }

/** Runs `light(t, cell)` for `ms`; returns the frames: time, light in, light out, gate; zs and z are the mean of the cells in `zone` */
function run(light, { ms = 12000, cells = 1, delay = 0, frame = F, zone = [0, 0] } = {}) {
  const gate = new FlashGate(cells), prev = new Float32Array(cells), was = new Float32Array(cells), queue = [], out = []
  for (let k = 0; k * frame < ms; k++) {
    const t = k * frame
    while (queue.length && queue[0].k <= k - delay) { const q = queue.shift(); gate.step(q.s, q.t, q.open, delay * frame) }
    const s = Float32Array.from({ length: cells }, (_, i) => light(t, i))
    // no delay: the measure is in before the frame is drawn, as in the DMX sender
    if (!delay) gate.step(s, t)
    else queue.push({ k, t, s, open: !gate.closed })
    let a = 0, b = 0, zs = 0, z = 0
    for (let i = 0; i < cells; i++) {
      prev[i] = gate.allow(prev[i], was[i], s[i], frame / 1000)
      was[i] = s[i]
      a += s[i] / cells; b += prev[i] / cells
      if (i >= zone[0] && i < zone[1]) { zs += s[i] / (zone[1] - zone[0]); z += prev[i] / (zone[1] - zone[0]) }
    }
    out.push({ t, s: a, o: b, zs, z, closed: gate.closed, limiting: gate.limiting })
  }
  return out
}
/** Flashes of a run (dark, light, dark): start, peak in, peak out */
function flashes(frames) {
  const list = []
  let cur = null
  for (const f of frames) {
    if (f.s > 0.12) { cur ??= (list.push({ t: f.t, s: 0, o: 0 }), list.at(-1)); cur.s = Math.max(cur.s, f.s); cur.o = Math.max(cur.o, f.o) } else cur = null
  }
  return list
}
/** Starts nudged by half a frame each way, so two of them can be one frame off */
const square = (hz, on, jitter = 0) => {
  const p = 1000 / hz, shift = Array.from({ length: 400 }, () => (rnd() - 0.5) * jitter * F)
  return t => { const i = Math.floor((t + F) / p); let l = 0; for (const j of [i, i + 1]) { const x = t - j * p - shift[j]; if (x >= -1e-6 && x < on * F - 1e-6) l = 1 } return l }
}
const kick = bpm => t => Math.exp(-((t / (60000 / bpm)) % 1) * 7)
const mean = (frames, k) => frames.reduce((a, f) => a + f[k], 0) / frames.length
/** At most three let through in any second, the others under 0.12 */
function limited(frames, what, from = 1500) {
  const list = flashes(frames).filter(f => f.t > from), lit = list.filter(f => f.o >= 0.12)
  for (const a of lit) {
    const n = lit.filter(b => b.t >= a.t && b.t < a.t + 1000 - 0.01).length
    assert.ok(n <= 3, `${what}: ${n} lampi in un secondo da ${a.t.toFixed(0)} ms`)
  }
  assert.ok(lit.length < list.length, what + ': nessun lampo smorzato')
  assert.ok(lit.length > 0, what + ': tutto spento')
}
const untouched = (frames, what) => assert.ok(frames.every(f => f.o === f.s && !f.limiting), what + ': luce toccata')

check('2, 2,8 e 3 lampi al secondo e casse a 174 BPM: mai toccati, anche con un fotogramma di scarto', () => {
  for (const hz of [2, 2.8, 3]) for (const on of [1, 4, 9]) for (const jitter of [0, 1]) for (const delay of [0, 3])
    untouched(run(square(hz, on, jitter), { ms: 60000, delay }), `${hz} Hz, ${on} fotogrammi, scarto ${jitter}`)
  untouched(run(kick(174), { ms: 60000 }), '174 BPM')
})

check('da 3,5 a 12 Hz: al piu\' tre in un secondo, gli altri sotto 0,12, anche con la misura in ritardo', () => {
  for (const delay of [0, 1, 2, 3]) for (const hz of [3.5, 4, 5, 6, 7.5, 10, 12]) for (let on = 1; on < 60 / hz - 0.5; on++)
    limited(run(square(hz, on), { delay, ms: 20000 }), `${hz} Hz, ${on} fotogrammi, ritardo ${delay}`, delay ? 3000 : 1500)
})

check('casse a 185 e 200 BPM: due su tre tengono il 90%, la media resta oltre il 60%', () => {
  for (const bpm of [185, 200]) for (const delay of [0, 3]) {
    const all = run(kick(bpm), { ms: 30000, delay }).filter(f => f.t > 2000), list = flashes(all)
    const kept = list.filter(f => f.o >= 0.9 * f.s).length / list.length
    assert.ok(kept >= 2 / 3 - 0.02, `${bpm} BPM: restano ${(kept * 100).toFixed(0)}%`)
    assert.ok(mean(all, 'o') > 0.6 * mean(all, 's'), `${bpm} BPM: media`)
    limited(all, `${bpm} BPM`)
  }
  const all = run(square(5, 6), { ms: 30000 })
  assert.ok(mean(all, 'o') > 0.35 * mean(all, 's'), '5 Hz: media')
})

check('area: il 20% del quadro non conta, il 30% si\'', () => {
  const blink = square(5, 6)
  const area = share => run((t, i) => i < share * 576 ? blink(t) : 0, { cells: 576, ms: 4000 })
  untouched(area(0.2), '20%')
  assert.ok(area(0.3).some(f => f.limiting), '30% non contato')
})

check('strisce che scorrono, dissolvenza lenta e luce ferma non contano', () => {
  untouched(run((t, i) => ((i % 32) + Math.floor(t / 50)) % 8 < 4 ? 1 : 0, { cells: 576, ms: 6000 }), 'strisce')
  untouched(run(t => 0.5 - 0.5 * Math.cos(t / 4000 * 2 * Math.PI)), 'dissolvenza')
  untouched(run(() => 0.9), 'luce ferma')
  // over 0.80 on both sides it is not a flash
  untouched(run(t => square(5, 6)(t) ? 1 : 0.82), 'fra 0,82 e 1')
})

check('un attacco morbido di 100 ms non e\' mai tagliato a meta\'', () => {
  const p = 60000 / 200
  const soft = t => { const x = t % p; return x < 100 ? x / 100 : x < 150 ? 1 : 0 }
  for (const f of flashes(run(soft, { ms: 20000 }))) assert.ok(f.o >= 0.99 * f.s || f.o < 0.12, `picco ${f.o.toFixed(2)}`)
})

check('una luce che resta accesa torna piena entro 1,5 s', () => {
  const blink = square(8, 3)
  for (let stop = 3000; stop < 3500; stop += 50) {
    const all = run(t => t < stop ? blink(t) : 1, { ms: 6000 })
    assert.ok(all.filter(f => f.t > stop + 1500).every(f => f.o === 1), `ferma a ${stop}`)
    assert.ok(all.some(f => f.closed), 'mai agganciato')
  }
})

check('una zona che si accende e resta accesa mentre il resto lampeggia torna piena entro 1,5 s', () => {
  for (const [what, blink] of [['200 BPM', kick(200)], ['240 BPM', kick(240)], ['300 BPM', kick(300)], ['5 Hz', square(5, 6)], ['10 Hz', square(10, 3)]])
    for (const delay of [0, 3]) {
      let shut = 0
      for (let on = 4000; on < 5000; on += 50) {
        const all = run((t, i) => i < 60 ? blink(t) : i < 80 && t >= on ? 0.9 : 0, { cells: 100, ms: 9000, delay, zone: [60, 80] })
        const lit = all.filter(f => f.t >= on)
        if (lit[0].closed) shut++
        assert.ok(lit.every(f => f.t <= on + 1500 || f.z > 0.89), `${what}, ritardo ${delay}, accesa a ${on} ms: ancora scura`)
        limited(all.map(f => ({ ...f, s: (f.s - f.zs * 0.2) / 0.6, o: (f.o - f.z * 0.2) / 0.6 })), `${what}, ritardo ${delay}, zona accesa a ${on} ms`, delay ? 3000 : 1500)
      }
      assert.ok(shut > 0, what + ': nessuna accensione a cancello chiuso')
    }
})

check('forme che cambiano a ogni colpo: i colpi lasciati passare sono pieni ovunque', () => {
  for (const bpm of [200, 300]) for (const delay of [0, 3]) {
    const p = 60000 / bpm
    // a pattern in black and white that swaps at every beat, all lit on the hit
    const all = run((t, i) => { const b = Math.floor(t / p), x = t - b * p; return x < 67 || (i * 7 + b * 13) % 10 < 5 ? 0.95 : 0 }, { cells: 100, ms: 12000, delay }).filter(f => f.t > 3000)
    const hits = []
    for (const f of all) if (f.s > 0.94) { const b = Math.floor(f.t / p); hits[b] = Math.max(hits[b] ?? 0, f.o) }
    const list = hits.filter(o => o !== undefined), full = list.filter(o => o > 0.94).length
    assert.ok(full >= list.length * (bpm === 200 ? 0.66 : 0.45), `${bpm} BPM, ritardo ${delay}: pieni ${full} colpi su ${list.length}`)
  }
})

check('a 30 fotogrammi al secondo la regola regge', () => {
  untouched(run(square(2, 4), { frame: 2 * F }), '2 Hz a 30 fps')
  limited(run(square(5, 3 * 2), { frame: 2 * F, ms: 20000 }), '5 Hz a 30 fps')
})

// ---- the real DMX sender, on a fake engine, bridge and clock ----
const { useDmxOutput, DMX_DEFAULTS } = await load('src/renderer/useDmxOutput.ts', [{ name: 'stub', setup(b) {
  b.onResolve({ filter: /^react(\/jsx-runtime)?$|Toasts\/Toasts$/ }, a => ({ path: a.path, namespace: 'stub' }))
  b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const useEffect = fn => { fn() }, pushToast = () => {}' }))
} }])
function dmx(bpm, on, limit) {
  const { light, beatMs } = bpm ? { light: kick(bpm), beatMs: 60000 / bpm } : { light: square(10, 3), beatMs: 100 }
  const sent = [], bus = new EventTarget()
  let tick, level = 0
  const store = { 'dmx': JSON.stringify({ ...DMX_DEFAULTS, enabled: true, fixtures: 1, dimmerSource: 'beat', strobeOnBeat: on }) }
  globalThis.localStorage = { getItem: () => store.dmx, setItem() {}, removeItem() {} }
  globalThis.window = Object.assign(bus, { localStorage, api: { sendDmxFrame: f => sent.push({ t: now, o: f.values[0] / 255, bytes: [...f.values] }) } })
  let now = 0
  const real = performance.now
  performance.now = () => now
  try {
    useDmxOutput({
      onAudioFrame: fn => { tick = fn; return () => {} }, getCurrentColors: () => ['#ff8040'], isFlashLimit: () => limit,
      getAudioLevels: () => ({ bass: 0, energy: 0, beatPulse: level }), setPixelMap() {}, onPixelFrame: null,
    })
    let last = -1
    for (let k = 60; k < 60 * 20; k++) {
      now = k * F
      const beat = Math.floor(now / beatMs + 1e-6)
      level = light(now)
      tick(beat !== last); last = beat
    }
  } finally { performance.now = real }
  return sent
}
check('DMX: a 150 BPM e a limitatore spento gli stessi byte, oltre la stessa regola degli schermi', () => {
  for (const strobe of [false, true]) {
    assert.deepEqual(dmx(150, strobe, true), dmx(150, strobe, false))
    for (const bpm of [185, 200, 0]) {
      const open = dmx(bpm, strobe, false), shut = dmx(bpm, strobe, true)
      assert.equal(open.length, shut.length)
      limited(open.map((f, i) => ({ t: f.t, s: f.o, o: shut[i].o })), `DMX ${bpm || '10 Hz'}`, 2500)
    }
  }
})

console.log(`\n${checks} controlli passati`)

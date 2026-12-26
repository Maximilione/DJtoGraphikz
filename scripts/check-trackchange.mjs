#!/usr/bin/env node
/**
 * The track-change detector's promises, on synthetic frames:
 *
 * - a settled tempo (30 s) that moves > 1.5 % and holds 8 s is a change; a
 *   3 s blip is not, nor an octave flip of the tracker, nor an estimator
 *   hunting between two neighbouring tempi
 * - a confident key that changes and holds 10 s is a change; a weak one is not
 * - a break of >= 20 s ending in a drop is a change; a short break, or a
 *   break that fades into the groove, is not
 * - two audio detections never come closer than 60 s, a drop included: one
 *   track change turns one page
 * - a tempo/key change that matures inside a break is held and comes out when
 *   the break ends (on the drop) or 45 s later: once, never lost
 * - a pause of more than 2 minutes is silence, not a breakdown: no drop when
 *   the music returns, clean references; `reset()` does the same on demand
 * - after a Pro DJ Link track the audio side is quiet for 30 s, and for as
 *   long as the frames say the link is alive
 * - Pro DJ Link: id 0 and a repeated id are ignored, a new id fires
 *
 *     node scripts/check-trackchange.mjs
 */
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import assert from 'node:assert/strict'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const load = async (entry) => {
  const out = await build({ entryPoints: [join(REPO, entry)], bundle: true, format: 'esm', write: false, platform: 'neutral' })
  return import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))
}
const { TrackChangeDetector, TRACK_CHANGE } = await load('src/engine/audio/TrackChange.ts')

// The shipped hold times are 20 s (tuned on a tekno mix: 8 s let the tempo
// estimator's hunting through as "changes"). The mechanism is checked here at
// the shorter timings the scenarios were written for; the table is mutable
// for exactly this (check-phases sweeps it the same way).
assert.ok(TRACK_CHANGE.bpmHoldMs >= 20000 && TRACK_CHANGE.keyHoldMs >= 20000, 'le soglie di tenuta spedite sono 20 s')
TRACK_CHANGE.bpmHoldMs = 8000
TRACK_CHANGE.keyHoldMs = 10000

let checks = 0
const check = (name, fn) => { fn(); checks++; console.log('  ok', name) }

const Am = { tonic: 9, mode: 'minor', confidence: 0.8 }
const Fsm = { tonic: 6, mode: 'minor', confidence: 0.8 }
const Cmaj = { tonic: 0, mode: 'major', confidence: 0.8 }
const BASE = { bpm: 128, bpmConfidence: 1, key: Am, phase: 'groove' }

/** Feed `seconds` of frames (10 per second) from `t0`, returning the events. */
function run(det, t0, seconds, frame) {
  const events = []
  for (let t = t0; t < t0 + seconds * 1000; t += 100) {
    const ev = det.update({ ...BASE, ...frame, t })
    if (ev) events.push(ev)
  }
  return events
}
/** 40 s of steady 128 BPM in A minor on a deck already named (id 1): a settled reference, no event. */
const settle = (det) => { det.feedProLink(1, 0); assert.equal(run(det, 0, 40, {}).length, 0, 'il primo aggancio non e\' un cambio'); return 40000 }

check('BPM: +3 % tenuto 8 s su un tempo assestato e\' un cambio, con il motivo', () => {
  const det = new TrackChangeDetector()
  const t0 = settle(det)
  assert.equal(run(det, t0, 7, { bpm: 132 }).length, 0, 'prima di 8 s nulla')
  const ev = run(det, t0 + 7000, 3, { bpm: 132 })
  assert.equal(ev.length, 1)
  assert.equal(ev[0].source, 'audio')
  assert.equal(ev[0].reason, 'BPM 128 → 132')
  assert.ok(ev[0].at >= t0 + 8000 && ev[0].at < t0 + 8200, `scatta a 8 s: ${ev[0].at}`)
})

check('BPM: un blip di 3 s, +1 %, letture senza confidenza e salti di ottava non sono cambi', () => {
  const det = new TrackChangeDetector()
  const t0 = settle(det)
  let ev = run(det, t0, 3, { bpm: 132 })
  ev = ev.concat(run(det, t0 + 3000, 30, { bpm: 128 }))
  assert.equal(ev.length, 0, 'blip')
  assert.equal(run(det, t0 + 33000, 30, { bpm: 129 }).length, 0, '+0.8 %')
  assert.equal(run(det, t0 + 63000, 30, { bpm: 140, bpmConfidence: 0.3 }).length, 0, 'confidenza bassa')
  assert.equal(run(det, t0 + 93000, 30, { bpm: 64 }).length, 0, 'ottava')
})

check('BPM: uno stimatore che oscilla fra 134.5 e 138.2 ogni 12 s non e\' mai un cambio', () => {
  const det = new TrackChangeDetector()
  let t = 0, events = 0
  for (let i = 0; i < 30; i++, t += 12000) events += run(det, t, 12, { bpm: i % 2 ? 138.2 : 134.5 }).length
  assert.equal(events, 0)
  // ...and a tempo that first settles for a minute, then is left for good, is
  assert.equal(run(det, t, 60, { bpm: 134.5 }).length, 0)
  assert.equal(run(det, t + 60000, 10, { bpm: 140 }).length, 1)
})

check('tonalita\': cambio con confidenza >= 0.5 tenuto 10 s', () => {
  const det = new TrackChangeDetector()
  const t0 = settle(det)
  assert.equal(run(det, t0, 9, { key: Fsm }).length, 0, 'prima di 10 s nulla')
  const ev = run(det, t0 + 9000, 3, { key: Fsm })
  assert.equal(ev.length, 1)
  assert.equal(ev[0].reason, 'tonalità Am → F#m')
})

check('tonalita\': confidenza sotto 0.5 ignorata, null ignorato', () => {
  const det = new TrackChangeDetector()
  const t0 = settle(det)
  assert.equal(run(det, t0, 30, { key: { ...Fsm, confidence: 0.3 } }).length, 0)
  assert.equal(run(det, t0 + 30000, 30, { key: null }).length, 0)
})

check('due lampi della stessa lettura lontani minuti non sono una tenuta', () => {
  const weak = { key: { ...Am, confidence: 0.4 } }
  const det = new TrackChangeDetector()
  const t0 = settle(det)
  run(det, t0, 1, { key: Fsm })
  run(det, t0 + 1000, 180, weak)
  const ev = run(det, t0 + 181000, 12, { key: Fsm })
  assert.equal(ev.length, 1)
  assert.ok(ev[0].at >= t0 + 191000, `tonalita\': la tenuta riparte dal secondo lampo, ${ev[0].at - t0}`)
  const d2 = new TrackChangeDetector()
  settle(d2)
  run(d2, t0, 1, { bpm: 134 })
  run(d2, t0 + 1000, 60, { bpmConfidence: 0 })
  assert.equal(run(d2, t0 + 61000, 5, { bpm: 134 }).length, 0, 'tempo')
  // ...while the library's own gap, up to 10 s, does not break a real hold
  run(d2, t0 + 66000, 1, { bpmConfidence: 0 })
  assert.equal(run(d2, t0 + 67000, 4, { bpm: 134 }).length, 1, 'un vuoto breve non azzera la tenuta')
})

check('drop: pausa >= 20 s poi peak e\' un cambio', () => {
  const det = new TrackChangeDetector()
  const t0 = settle(det)
  assert.equal(run(det, t0, 24, { phase: 'break' }).length, 0, 'nella pausa nulla')
  const ev = run(det, t0 + 24000, 1, { phase: 'peak' })
  assert.equal(ev.length, 1)
  assert.equal(ev[0].reason, 'drop dopo 24 s di pausa')
})

check('drop: break → build → peak conta come una pausa sola', () => {
  const det = new TrackChangeDetector()
  const t0 = settle(det)
  run(det, t0, 15, { phase: 'break' })
  run(det, t0 + 15000, 10, { phase: 'build' })
  const ev = run(det, t0 + 25000, 1, { phase: 'peak' })
  assert.equal(ev.length, 1)
  assert.equal(ev[0].reason, 'drop dopo 25 s di pausa')
})

check('drop: pausa corta, o pausa che sfuma nel groove, non e\' un cambio', () => {
  const det = new TrackChangeDetector()
  const t0 = settle(det)
  run(det, t0, 10, { phase: 'break' })
  assert.equal(run(det, t0 + 10000, 10, { phase: 'peak' }).length, 0, 'pausa di 10 s')
  run(det, t0 + 20000, 30, { phase: 'break' })
  assert.equal(run(det, t0 + 50000, 10, { phase: 'groove' }).length, 0, 'uscita in groove')
  assert.equal(run(det, t0 + 60000, 10, { phase: 'peak' }).length, 0, 'peak dal groove')
})

check('cooldown: due rilevamenti audio mai a meno di 60 s', () => {
  const det = new TrackChangeDetector()
  const t0 = settle(det)
  const first = run(det, t0, 12, { key: Fsm })
  assert.equal(first.length, 1, 'scatta a 10 s')
  // a second key change maturing inside the minute: swallowed, but the reference moves to C
  const second = run(det, t0 + 12000, 40, { key: Cmaj })
  assert.equal(second.length, 0, 'dentro il minuto')
  run(det, t0 + 52000, 13, { key: Cmaj })
  // back to F#m, maturing after the minute: a change again, from C
  const third = run(det, t0 + 65000, 20, { key: Fsm })
  assert.equal(third.length, 1)
  assert.equal(third[0].reason, 'tonalità C → F#m')
  assert.ok(third[0].at - first[0].at >= 60000)
})

/** Feed [from, to) seconds at one phase/tempo/key, collecting "seconds reason". */
const span = (det, out, from, to, frame) => { for (const e of run(det, from * 1000, to - from, frame)) out.push(`${(e.at / 1000).toFixed(1)} ${e.reason}`) }
const K = (tonic) => ({ tonic, mode: 'minor', confidence: 0.9 })

// The auditor's two scenarios against 0.85.0, at the shipped 20 s holds.
check('un cambio, una pagina: tempo maturato, poi la pausa e il drop della canzone nuova', () => {
  TRACK_CHANGE.bpmHoldMs = 20000
  const det = new TrackChangeDetector(), ev = []
  span(det, ev, 0, 40, { key: null })
  span(det, ev, 40, 61, { key: null, bpm: 134 })
  span(det, ev, 61, 82, { key: null, bpm: 134, phase: 'break' })
  span(det, ev, 82, 90, { key: null, bpm: 134, phase: 'peak' })
  TRACK_CHANGE.bpmHoldMs = 8000
  assert.deepEqual(ev, ['60.0 BPM 128 → 134'], 'il drop a 82 s non gira una seconda pagina')
})

check('un cambio, una pagina, sul drop: tonalita\' maturata dentro la pausa', () => {
  TRACK_CHANGE.keyHoldMs = 20000
  const det = new TrackChangeDetector(), ev = []
  span(det, ev, 0, 30, { key: K(0) })
  span(det, ev, 30, 65, { key: K(5), phase: 'break' })   // the key matures at 50 s, mid-break: held
  span(det, ev, 65, 70, { key: K(5), phase: 'peak' })
  TRACK_CHANGE.keyHoldMs = 10000
  assert.deepEqual(ev, ['65.0 drop dopo 35 s di pausa'], 'la pagina gira sul drop, non a 50 s')
})

check('tenuta: la pausa che sfuma nel groove rilascia il cambio li\', con il suo motivo', () => {
  const det = new TrackChangeDetector()
  const t0 = settle(det)
  assert.equal(run(det, t0, 15, { key: Fsm, phase: 'break' }).length, 0, 'matura a 10 s, tenuto')
  const ev = run(det, t0 + 15000, 5, { key: Fsm })
  assert.equal(ev.length, 1)
  assert.equal(ev[0].at, t0 + 15000, 'sul primo fotogramma fuori dalla pausa')
  assert.equal(ev[0].reason, 'tonalità Am → F#m')
})

check('tenuta: una pausa che non finisce rilascia dopo 45 s, e il suo drop poi non conta', () => {
  const det = new TrackChangeDetector()
  const t0 = settle(det)
  // key matures 10 s into the break, the break lasts 70 s
  const ev = run(det, t0, 70, { key: Fsm, phase: 'break' })
  assert.equal(ev.length, 1, 'non si perde')
  assert.ok(Math.abs(ev[0].at - (t0 + 10000 + TRACK_CHANGE.holdMaxMs)) <= 100, `a 45 s dalla maturazione: ${ev[0].at - t0}`)
  assert.equal(run(det, t0 + 70000, 5, { key: Fsm, phase: 'peak' }).length, 0, 'il drop e\' dentro il minuto')
})

check('tenuta: tempo e tonalita\' maturati nella stessa pausa sono un evento solo', () => {
  const det = new TrackChangeDetector()
  const t0 = settle(det)
  const ev = run(det, t0, 30, { key: Fsm, bpm: 134, phase: 'break' })   // tempo at 8 s, key at 10 s
    .concat(run(det, t0 + 30000, 70, { key: Fsm, bpm: 134, phase: 'peak' }))
  assert.equal(ev.length, 1)
  assert.equal(ev[0].at, t0 + 30000)
})

check('tenuta: dentro il minuto non si tiene niente, e Pro DJ Link la annulla', () => {
  const det = new TrackChangeDetector()
  const t0 = settle(det)
  assert.equal(run(det, t0, 12, { key: Fsm }).length, 1)
  // a second key matures in a break inside the minute: absorbed, not parked for the drop
  run(det, t0 + 12000, 25, { key: Cmaj, phase: 'break' })
  assert.equal(run(det, t0 + 37000, 40, { key: Cmaj, phase: 'peak' }).length, 0)
  const d2 = new TrackChangeDetector()
  settle(d2)
  run(d2, t0, 15, { key: Fsm, phase: 'break' })   // held
  assert.ok(d2.feedProLink(5, t0 + 15000))
  assert.equal(run(d2, t0 + 15000, 10, { key: Fsm, phase: 'break' }).concat(run(d2, t0 + 25000, 60, { key: Fsm, phase: 'peak' })).length, 0, 'il deck ha gia\' girato la pagina')
})

// Every mix of wobbling key, tempo steps and breaks of any length: the two
// promises the hold has to keep, on 300 seeded random nights of 20 minutes.
check('tenuta: mai due eventi a meno di 60 s, mai un cambio perso (300 serate casuali)', () => {
  let seed = 12345
  const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32
  let events = 0, heldRuns = 0
  for (let n = 0; n < 300; n++) {
    const det = new TrackChangeDetector()
    let last = -Infinity, phase = 'groove', phaseEnd = 0, key = Am, keyEnd = 0, bpm = 128, bpmEnd = 0, pendingSince = -1
    for (let t = 0; t < 1200000; t += 100) {
      if (t >= phaseEnd) {
        const paused = phase === 'break' || phase === 'build'
        phase = paused ? (rnd() < 0.7 ? 'peak' : 'groove') : (rnd() < 0.5 ? 'break' : 'groove')
        phaseEnd = t + 5000 + rnd() * (phase === 'break' ? 100000 : 60000)
      }
      if (t >= keyEnd) { key = [Am, Fsm, Cmaj][Math.floor(rnd() * 3)]; keyEnd = t + 5000 + rnd() * 90000 }
      if (t >= bpmEnd) { bpm = 126 + Math.floor(rnd() * 5) * 3; bpmEnd = t + 20000 + rnd() * 120000 }
      const wasHeld = det.held !== null
      const ev = det.update({ t, bpm, bpmConfidence: 1, key, phase })
      if (!wasHeld && det.held !== null) { pendingSince = t; heldRuns++ }
      if (ev) {
        assert.ok(ev.at - last >= TRACK_CHANGE.audioCooldownMs, `serata ${n}: due eventi a ${ev.at - last} ms`)
        last = ev.at; events++
        pendingSince = -1
      }
      // a held change is out within 45 s, and its hold ends in an event, never in nothing
      if (pendingSince >= 0) {
        assert.ok(det.held !== null, `serata ${n}: cambio tenuto a ${pendingSince} sparito senza evento`)
        assert.ok(t - pendingSince <= TRACK_CHANGE.holdMaxMs, `serata ${n}: tenuto oltre 45 s`)
      }
    }
  }
  assert.ok(events > 1000 && heldRuns > 200, `la prova deve esercitare la tenuta: ${events} eventi, ${heldRuns} tenute`)
})

check('tonalita\' che oscilla + drop regolari: al piu\' un evento al minuto', () => {
  const det = new TrackChangeDetector(), at = []
  for (let t = 0; t < 400000; t += 100) {
    const cyc = t % 50000
    const ev = det.update({ t, bpm: 128, bpmConfidence: 1, key: K(Math.floor(t / 25000) % 2 ? 5 : 0), phase: cyc < 24000 ? 'break' : cyc < 30000 ? 'peak' : 'groove' })
    if (ev) at.push(ev.at)
  }
  assert.ok(at.length >= 3 && at.length <= 6, `${at.length} eventi in 400 s`)
  for (let i = 1; i < at.length; i++) assert.ok(at[i] - at[i - 1] >= TRACK_CHANGE.audioCooldownMs)
})

check('silenzio: 10 minuti di pausa e poi musica al picco non sono un drop, e si riparte puliti', () => {
  const det = new TrackChangeDetector()
  run(det, 0, 5, {})
  assert.equal(run(det, 5000, 600, { bpm: 0, key: null, phase: 'break' }).length, 0)
  // the next set: another tempo, another key — a first lock, not a change
  assert.equal(run(det, 605000, 60, { bpm: 140, key: Fsm, phase: 'peak' }).length, 0, 'nessun avanzamento')
  // ...and from there the detector works: a break of 25 s and its drop
  run(det, 665000, 25, { bpm: 140, key: Fsm, phase: 'break' })
  assert.equal(run(det, 690000, 1, { bpm: 140, key: Fsm, phase: 'peak' }).length, 1)
  // a breakdown just under the ceiling is still a breakdown
  const d2 = new TrackChangeDetector()
  const t0 = settle(d2)
  run(d2, t0, 115, { phase: 'break' })
  assert.equal(run(d2, t0 + 115000, 1, { phase: 'peak' }).length, 1, 'pausa di 115 s')
})

check('silenzio prima della prima canzone: il suo attacco non e\' un drop, la pausa vera dopo si\'', () => {
  for (const s of [15, 40, 90, 150]) {
    const det = new TrackChangeDetector()
    run(det, 0, 3, { bpm: 0, key: null })     // the Auto VJ takes ~3 s to call silence a break
    run(det, 3000, s, { bpm: 0, key: null, phase: 'break' })
    const t = 3000 + s * 1000
    assert.equal(run(det, t, 60, { phase: 'peak' }).length, 0, `attacco dopo ${s} s di silenzio`)
    run(det, t + 60000, 25, { phase: 'break' })
    assert.equal(run(det, t + 85000, 1, { phase: 'peak' }).length, 1, `pausa vera, ${s} s`)
  }
})

check('reset(): pausa, riferimenti e minuto dimenticati; l\'ultimo id Pro DJ Link resta', () => {
  const det = new TrackChangeDetector()
  const t0 = settle(det)
  det.feedProLink(7, t0)
  run(det, t0, 25, { phase: 'break' })
  det.reset()
  assert.equal(run(det, t0 + 25000, 5, { bpm: 140, key: Fsm, phase: 'peak' }).length, 0, 'la pausa di prima non fa un drop')
  assert.equal(run(det, t0 + 30000, 30, { bpm: 140, key: Fsm }).length, 0, 'tempo e tonalita\' nuovi sono il primo aggancio')
  assert.equal(det.feedProLink(7, t0 + 60000), null, 'la traccia ancora sul piatto non e\' nuova')
  assert.equal(det.last.trackId, 7, 'il pannello tiene l\'ultimo evento')
})

check('resetTempo(): il tempo nuovo e\' un primo aggancio, pausa e tonalita\' restano', () => {
  const det = new TrackChangeDetector()
  const t0 = settle(det)
  run(det, t0, 5, { bpm: 150 })           // a candidate is already waiting
  det.resetTempo()
  assert.equal(run(det, t0 + 5000, 60, { bpm: 150 }).length, 0, 'tempo corretto a mano o da un\'altra fonte')
  assert.equal(run(det, t0 + 65000, 12, { bpm: 150, key: Fsm })[0]?.reason, 'tonalità Am → F#m')
  const d2 = new TrackChangeDetector()
  settle(d2)
  run(d2, t0, 25, { phase: 'break' })
  d2.resetTempo()
  assert.equal(run(d2, t0 + 25000, 1, { bpm: 150, phase: 'peak' })[0]?.reason, 'drop dopo 25 s di pausa')
})

check('Pro DJ Link vivo: l\'audio non gira pagine, nemmeno al primo drop oltre i 30 s; torna 30 s dopo l\'ultimo pacchetto', () => {
  const det = new TrackChangeDetector()
  const t0 = settle(det)
  const live = { proLinkAlive: true }
  assert.ok(det.feedProLink(7, t0))
  // the new track: tempo and key move, 60 s of groove, then its own breakdown and drop at 85 s
  let ev = run(det, t0, 60, { ...live, bpm: 132, key: Fsm })
  ev = ev.concat(run(det, t0 + 60000, 25, { ...live, bpm: 132, key: Fsm, phase: 'break' }))
  ev = ev.concat(run(det, t0 + 85000, 60, { ...live, bpm: 132, key: Fsm, phase: 'peak' }))
  assert.equal(ev.length, 0, 'con il deck in rete parla solo il deck')
  // the link goes silent at 145 s: a drop 20 s later is still quiet, one 35 s later counts
  run(det, t0 + 145000, 20, { bpm: 132, key: Fsm, phase: 'break' })
  assert.equal(run(det, t0 + 165000, 1, { bpm: 132, key: Fsm, phase: 'peak' }).length, 0, '20 s dopo l\'ultimo pacchetto')
  run(det, t0 + 166000, 21, { bpm: 132, key: Fsm, phase: 'break' })
  assert.equal(run(det, t0 + 187000, 1, { bpm: 132, key: Fsm, phase: 'peak' }).length, 1, 'il link tace da 42 s: l\'audio riprende')
})

check('Pro DJ Link con i soli battiti, mai un id: il cambio lo sente l\'audio', () => {
  const det = new TrackChangeDetector()
  const live = { proLinkAlive: true }
  assert.equal(run(det, 0, 40, live).length, 0)
  run(det, 40000, 30, { ...live, phase: 'break' })
  assert.equal(run(det, 70000, 1, { ...live, phase: 'peak' }).length, 1)
})

check('cooldown: drop dopo drop, e tempo dopo drop, restano fermi 60 s', () => {
  const det = new TrackChangeDetector()
  const t0 = settle(det)
  run(det, t0, 22, { phase: 'break' })
  const first = run(det, t0 + 22000, 5, { phase: 'peak' })
  assert.equal(first.length, 1)
  // the same track's second drop 26 s later, then a tempo move maturing at 43 s
  run(det, t0 + 27000, 21, { phase: 'break' })
  assert.equal(run(det, t0 + 48000, 5, { phase: 'peak' }).length, 0, 'secondo drop')
  assert.equal(run(det, t0 + 53000, 20, { bpm: 133 }).length, 0, 'tempo dentro il minuto')
  // out of the minute a drop counts again
  run(det, t0 + 73000, 22, { bpm: 133, phase: 'break' })
  const again = run(det, t0 + 95000, 1, { bpm: 133, phase: 'peak' })
  assert.equal(again.length, 1)
  assert.ok(again[0].at - first[0].at >= TRACK_CHANGE.audioCooldownMs)
})

check('dopo Pro DJ Link un drop non gira una seconda pagina', () => {
  const det = new TrackChangeDetector()
  const t0 = settle(det)
  det.feedProLink(7, t0)
  run(det, t0, 22, { phase: 'break' })
  assert.equal(run(det, t0 + 22000, 5, { phase: 'peak' }).length, 0, 'drop a 22 s dal deck')
  // a key detection first, then the deck: the deck closes the way the key had left open
  const d2 = new TrackChangeDetector()
  settle(d2)
  assert.equal(run(d2, t0, 12, { key: Fsm }).length, 1)
  d2.feedProLink(9, t0 + 12000)
  run(d2, t0 + 12000, 22, { key: Fsm, phase: 'break' })
  assert.equal(run(d2, t0 + 34000, 5, { key: Fsm, phase: 'peak' }).length, 0, 'drop dentro il silenzio del deck')
})

check('Pro DJ Link: id 0 e id ripetuto ignorati, id nuovo scatta', () => {
  const det = new TrackChangeDetector()
  assert.equal(det.feedProLink(0, 1000), null)
  const ev = det.feedProLink(42, 2000)
  assert.ok(ev)
  assert.equal(ev.source, 'prolink')
  assert.equal(ev.trackId, 42)
  assert.equal(ev.reason, 'Pro DJ Link')
  assert.equal(det.feedProLink(42, 3000), null)
  assert.equal(det.feedProLink(0, 4000), null)
  assert.equal(det.feedProLink(43, 5000).trackId, 43)
  assert.equal(det.last.trackId, 43)
})

check('Pro DJ Link collegato a brano in corso: il primo id non e\' un cambio, il secondo si\'', () => {
  const det = new TrackChangeDetector()
  run(det, 0, 40, {})
  assert.equal(det.feedProLink(7, 40000), null)
  assert.equal(det.feedProLink(8, 45000)?.trackId, 8)
  // choosing Pro DJ Link as the tempo source drops the tempo reference before the first id arrives
  const d2 = new TrackChangeDetector()
  run(d2, 0, 40, {})
  d2.resetTempo()
  assert.equal(d2.feedProLink(7, 40000), null, 'BPM passato a Pro DJ Link a meta\' brano')
  assert.equal(d2.feedProLink(8, 45000)?.trackId, 8)
  // the cable goes in with the mode already chosen: no tempo reading ever counted
  const d3 = new TrackChangeDetector()
  run(d3, 0, 40, { bpmConfidence: 0 })
  assert.equal(d3.feedProLink(7, 40000), null, 'cavo collegato a meta\' brano')
  // silence, then the deck names the first song: that one is a change
  const d4 = new TrackChangeDetector()
  run(d4, 0, 3, { bpm: 0, key: null })
  run(d4, 3000, 40, { bpm: 0, key: null, phase: 'break' })
  assert.equal(d4.feedProLink(7, 43000)?.trackId, 7, 'prima canzone dopo il silenzio')
})

check('dopo Pro DJ Link l\'euristica audio tace 30 s, poi riparte', () => {
  const det = new TrackChangeDetector()
  const t0 = settle(det)
  det.feedProLink(7, t0)
  // the tempo moves with the new track: matures 8 s in, inside the quiet window — absorbed
  assert.equal(run(det, t0, 35, { bpm: 132 }).length, 0, 'tace')
  // the quiet is over, 132 has settled: a new tempo is a change, from 132
  const ev = run(det, t0 + 35000, 12, { bpm: 136 })
  assert.equal(ev.length, 1)
  assert.equal(ev[0].reason, 'BPM 132 → 136', 'il riferimento si e\' mosso in silenzio')
})

console.log(`\n${checks} controlli ok`)

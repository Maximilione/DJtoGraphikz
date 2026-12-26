#!/usr/bin/env node
/**
 * Rate clocks (`EffectParam.clock`, uniform `<key>Clock`). A shader that
 * multiplies a running clock by a param jumps by clock * delta every time the
 * param moves, and the jump grows with uptime. The Engine integrates the param
 * instead; this checks the integration step and that declarations and shaders
 * agree, with no WebGL context. Last, the beat clock itself (beatClock.ts): on
 * the kick with the real BeatTracker, never backwards, untouched by a grid that
 * stands still or moves its downbeat.
 *
 *     node scripts/check-rateclock.mjs
 */
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import assert from 'node:assert/strict'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const load = async file => {
  const out = await build({
    entryPoints: [join(REPO, 'src/engine', file)],
    bundle: true, format: 'esm', write: false, platform: 'neutral',
    mainFields: ['module', 'main'], loader: { '.frag': 'text', '.vert': 'text', '.png': 'empty' }, logLevel: 'error',
  })
  return import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))
}
const { stepRateClock, clockUniform, holdParam, EFFECT_PARAMS, COMMON_PARAMS, NO_SPEED } = await load('EffectParams.ts')
const { stepBeatClock, steerClock } = await load('beatClock.ts')
const { BeatTracker } = await load('audio/BeatTracker.ts')
const { Engine } = await load('Engine.ts')

let checks = 0
const check = (name, fn) => {
  // the message alone: a stack through a bundle loaded as a data URL prints the whole bundle
  try { fn() } catch (e) { console.error('  FAIL', name, '-', e.message); process.exit(1) }
  checks++; console.log('  ok', name)
}
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg}: ${a} != ${b}`)

const time = { key: 'rotspeed', label: '', min: 0, max: 3, default: 1, clock: 'time' }
const beat = { key: 'rate', label: '', min: 0, max: 3, default: 1, clock: 'beat' }
const DT = 1 / 60, DB = DT * 128 / 60

check('valore fermo: il clock e` clock * valore', () => {
  let a = 0, b = 0
  for (let i = 0; i < 600; i++) { a = stepRateClock(a, time, 0.7, DT, DB); b = stepRateClock(b, beat, 0.7, DT, DB) }
  near(a, 600 * DT * 0.7, 'time')
  near(b, 600 * DB * 0.7, 'beat')
})

// N2: a 'bass' clock moves only with the bass, at the param's slope
check('clock dei bassi: fermo senza bassi, pendenza = valore', () => {
  const bass = { key: 'pace', label: '', min: 0, max: 2, default: 1, clock: 'bass' }
  let a = 0
  for (let i = 0; i < 300; i++) a = stepRateClock(a, bass, 1.5, DT, DB, 0)
  near(a, 0, 'senza bassi')
  for (let i = 0; i < 300; i++) a = stepRateClock(a, bass, 1.5, DT, DB, DT * 0.8)
  near(a, 300 * DT * 0.8 * 1.5, 'con i bassi')
  near(stepRateClock(5, bass, 2, DT, DB, -DT), 5 - 2 * DT, 'indietro (riallineamento della finestra di uscita)')
})

check('il valore cambia: cambia la pendenza, nessun salto', () => {
  // an hour on air, then the slider goes from 0.5 to 3: uTime * rotspeed would jump by 9000
  let a = 0
  for (let i = 0; i < 216000; i++) a = stepRateClock(a, time, 0.5, DT, DB)
  const before = a
  a = stepRateClock(a, time, 3, DT, DB)
  near(a - before, 3 * DT, 'un frame alla nuova pendenza')
})

check('beat roll: il clock base torna indietro e il rate clock con lui', () => {
  const start = 12.5
  let a = start
  for (let i = 0; i < 7; i++) a = stepRateClock(a, beat, 1.5, DT, DB)
  a = stepRateClock(a, beat, 1.5, -7 * DT, -7 * DB)   // the loop wraps
  near(a, start, 'riavvolto')
})

check('speed proprio su time: e` uTime, non il suo quadrato', () => {
  const own = { key: 'speed', label: '', min: 0.1, max: 3, default: 1.1, clock: 'time' }
  // dTime is already dt * speed
  near(stepRateClock(0, own, 2, DT * 2, DB), DT * 2, 'time')
  near(stepRateClock(0, { ...own, clock: 'beat' }, 2, DT * 2, DB), DB * 2, 'beat')
})

check('effetto nuovo: parte da zero, qualunque fosse il clock base', () => {
  // the accumulator lives in the new material's uniform (value 0); only deltas reach it
  near(stepRateClock(0, time, 2, DT, DB), 2 * DT, 'primo frame')
})

const SHADERS = join(REPO, 'src/engine/shaders')
const sources = id => readdirSync(SHADERS).filter(f => f.startsWith(id + '.')).map(f => readFileSync(join(SHADERS, f), 'utf8')).join('\n')
const effects = Object.entries(EFFECT_PARAMS).filter(([id]) => existsSync(join(SHADERS, id + '.frag')))

check('Velocita` manca solo dove non muoverebbe niente', () => {
  const inert = effects.filter(([id, defs]) => {
    const code = sources(id).replace(/\/\*[^]*?\*\//g, '').replace(/\/\/.*/g, '').replace(/uniform\s+(?:highp\s+)?float\s+uTime\s*;/g, '')
    return !/\buTime\b/.test(code) && !defs.some(d => d.clock === 'time')
  }).map(([id]) => id)
  assert.deepEqual([...NO_SPEED].sort(), inert.sort())
})

check('dichiarazioni e shader coincidono', () => {
  assert.ok(!COMMON_PARAMS.some(d => d.clock), 'i parametri comuni non hanno uniform: niente clock')
  for (const [id, defs] of effects) {
    const src = sources(id)
    // with or without a precision qualifier: `uniform highp float xClock;` is the same uniform
    const declared = new Set([...src.matchAll(/uniform\s+(?:(?:highp|mediump|lowp)\s+)?float\s+(\w+)Clock\s*;/g)].map(m => m[1]).filter(k => k !== 'uBeat'))
    for (const d of defs) {
      assert.ok(!d.hold || d.clock === 'beat', `${id}.${d.key}: hold senza clock 'beat'`)
      if (!d.clock) continue
      assert.ok(['time', 'beat', 'bass'].includes(d.clock), `${id}.${d.key}: clock '${d.clock}'`)
      // an own speed may carry `clock: 'time'` only to receive the plain value (its clock would be uTime);
      // on 'beat' its clock is the reason it is there, like any other key
      if (d.key === 'speed' && d.clock === 'time') continue
      assert.ok(declared.has(d.key), `${id}: '${d.key}' ha clock ma lo shader non dichiara ${clockUniform(d.key)}`)
    }
    for (const k of declared) {
      assert.ok(defs.some(d => d.key === k && d.clock), `${id}: lo shader legge ${clockUniform(k)} ma '${k}' non ha clock in EffectParams (resterebbe a 0)`)
    }
  }
})

// The rule itself: no running clock times a param, with or without `clock` in
// its def. Direct products only, either order, the clock by name or through a
// plain alias (`float t = uTime;`); a product hidden behind other arithmetic is
// not seen. The exceptions step a whole count on purpose and wrap it, so a
// moving param reshuffles a pattern that is random anyway:
const PRODUCT_ALLOWED = {
  'glitch.fps': 'floor(t * fps): the stutter frame counter, a hash seed',
  'truchet.flip': 'floor(uBeatClock * flip): the generation counter of the tile flips, a hash seed',
}
check('nessun clock moltiplicato per un parametro', () => {
  const BASE = ['uTime', 'uBeatClock', 'uBassTime', 'uHighTime']
  const seen = new Set()
  for (const [id, defs] of effects) {
    const src = sources(id).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
    const alias = [...src.matchAll(new RegExp(`\\bfloat\\s+(\\w+)\\s*=\\s*(?:${BASE.join('|')})\\s*;`, 'g'))].map(m => m[1])
    const clk = `(?:${[...BASE, ...alias].join('|')})`
    for (const d of defs) {
      const hit = src.match(new RegExp(`\\b${clk}\\s*\\*\\s*${d.key}\\b|\\b${d.key}\\s*\\*\\s*${clk}\\b`))
      if (!hit) continue
      seen.add(`${id}.${d.key}`)
      assert.ok(PRODUCT_ALLOWED[`${id}.${d.key}`], `${id}: '${hit[0]}' moltiplica un clock per il parametro '${d.key}': salta di clock * delta quando il parametro si muove. Usare ${clockUniform(d.key)} (clock nel def) o tenere il parametro fuori dal clock`)
    }
  }
  for (const k of Object.keys(PRODUCT_ALLOWED)) assert.ok(seen.has(k), `eccezione '${k}' non piu' usata: toglierla da PRODUCT_ALLOWED`)
})

// The products above cannot see (a cell size, a phase that wraps, a hash seed):
// the shader's own scalar expression, run here with chosen uniforms.
const G = {
  TAU: 2 * Math.PI, floor: Math.floor, sin: Math.sin, max: Math.max, min: Math.min,
  mod: (a, b) => a - b * Math.floor(a / b), fract: a => a - Math.floor(a), clamp: (v, a, b) => Math.min(Math.max(v, a), b),
  smoothstep: (a, b, v) => { const t = Math.min(Math.max((v - a) / (b - a), 0), 1); return t * t * (3 - 2 * t) },
}
/** The expression captured by `re` in the shader, as a function of its variables */
const formula = (id, re) => {
  const m = sources(id).match(re)
  assert.ok(m, `${id}: formula non trovata, aggiornare il test: ${re}`)
  return vars => { const e = { ...G, ...vars }; return Function(...Object.keys(e), `return ${m[1]}`)(...Object.values(e)) }
}
/** distance between two phases of the same period */
const gap = (a, b, period) => Math.abs((a - b) / period - Math.round((a - b) / period)) * period

check('dopo ore, muovere la grandezza delle celle non sposta la camera', () => {
  const t = { uTime: 36000, uBassTime: 14400 }
  const cases = [
    ['gyroid', /gPh = ([^;]+);/, { z: 25000 }, 'k', [4.52, 4.6], 2 * Math.PI],
    ['datacenter', /float z0 = ([^;]+);/, t, 'gPeriod', [2.8, 2.7], 0],
    ['warehouse', /float z0 = ([^;]+);/, t, 'sp', [2, 2.1], 0],
    ['raymarch', /vec3 ro = .*\), ([^;]+)\);/, { ...t, t: t.uTime }, 'gRep', [1.1, 1.15], 0],
  ]
  for (const [id, re, vars, key, vals, period] of cases) {
    const f = formula(id, re)
    // where the camera sits inside its cell (the phase itself when the period is fixed)
    const [a, b] = vals.map(v => period ? f({ ...vars, [key]: v }) / period : f({ ...vars, [key]: v }) / v)
    assert.ok(gap(a, b, 1) < 1e-6, `${id}: la fase salta di ${gap(a, b, 1).toFixed(3)} celle`)
  }
})

check('lattice: dopo ore la camera resta vicina allo zero e i colori delle celle non saltano al giro', () => {
  // past 131072 a float32 step (0.0156) swallows the 0.004 taps of the normals: black faces
  const z = formula('raymarch', /vec3 ro = .*\), ([^;]+)\);/), cell = formula('raymarch', /float cellH = hash\((.+)\);/)
  const gRep = 4.4, at = n => z({ gRep, t: n * 1.1 / 0.9, uBassTime: 0 })   // after n cells
  for (const h of [1, 7, 24, 100]) assert.ok(at(h * 3600) < 8192, `ro.z ${at(h * 3600)} a ${h} ore`)
  // the same wall, three cells ahead, just before and just after every possible wrap
  for (let n = 1; n <= 2048; n++) {
    const ids = [-0.01, 0.01].map(e => cell({ gRep, p: { zz: at(n + e) + (3.5 - e) * gRep } }))
    near(ids[0], ids[1], `la cella cambia colore a ${n} celle`)
  }
})

check('fine battuta: nessuna rotazione torna indietro', () => {
  const at = b => ({ uBeatClock: b, uBarPhase: G.fract(b / 4), t: 0, speed: 0, dir: 1, h: 0, rotspeedClock: 0 })
  for (const [id, re] of [
    ['raymarch', /uv \* rot\(([^;]+)\), fov/], ['orbits', /float ang = ([^;]+);/],
    ['moire', /vec2 c2 = .*rot\(([^;]+)\);/], ['inkflow', /inkscale \* rot\(([^;]+)\);/],
  ]) {
    const f = formula(id, re), step = f(at(4.001)) - f(at(3.999))
    assert.ok(step >= 0 && step < 0.01, `${id}: salto di ${step.toFixed(3)} rad`)
  }
})

check('ringworld: l`onda di colore avanza sempre, anche se il clock non e` sul battere', () => {
  const bar = formula('ringworld', /float bar = ([^;]+);/), sw = formula('ringworld', /float sw = ([^;]+);/)
  let last = -Infinity
  for (let b = 100; b < 116; b += 0.01) {
    const v = { uBeatClock: b, uBarPhase: G.fract((b + 2) / 4), key: 0.5 }, tint = bar(v) - 1 + sw(v)
    assert.ok(tint >= last - 1e-9, `battito ${b.toFixed(2)}: il colore torna da ${last.toFixed(2)} a ${tint.toFixed(2)}`)
    last = tint
  }
})

check('scintille sugli hat: l`argomento di sin() resta piccolo a ogni durata', () => {
  // past ~2^22 * TAU the GPU's sin() returns 0 (842b50a)
  for (const [id, re] of [['strobegrid', /float h2 = hash\(cell \* 1\.7 \+ ([^;]+)\);/], ['ripples', /float gh = hash\(floor\(gw\) \+ ([^;]+)\);/]]) {
    const f = formula(id, re)
    for (const uHighTime of [600, 5000, 40000]) assert.ok(f({ uHighTime }) * (127.1 + 311.7) < 1e7, `${id}: argomento ${f({ uHighTime }) * 438.8} a uHighTime ${uHighTime}`)
  }
})

check('macromosh e scanlines: stesso disegno a ogni risoluzione', () => {
  const at = y => ({ uResolution: { y }, uLineBoost: 0.5 })
  const bs = formula('macromosh', /\n  bs = ([^;]+);/), base = formula('scanlines', /float period = ([^;]+);/), k = formula('scanlines', /period \*= ([^;]+);/)
  const blocks = y => y / bs({ ...at(y), ps: y / 1080, bs: 20 * 1.1 }), rows = y => y / (base(at(y)) * k(at(y)))
  for (const y of [2160, 1944, 972]) near(blocks(y), blocks(1080), `file di blocchi a ${y}`)
  for (const y of [2160, 1944]) near(rows(y), rows(1080), `righe a ${y}`)
})

// ---- uBeatClock on the kick ----
const wrap = d => d - Math.round(d)

/** The app's loop at 60 fps on a synthetic kick train: worst |phase error| against the kicks after `settle` s */
function follow(bpm, { seconds = 180, settle = 20, readBpm = b => b } = {}) {
  const BINS = 256, tracker = new BeatTracker(), spec = new Float32Array(BINS), period = 60 / bpm
  tracker.externalBpm = readBpm(bpm)   // tempo known to the operator or a clock, as the Engine reads it
  let clock = 0.37, shown = 0, worst = 0, seed = 12345
  for (let f = 1; f < seconds * 60; f++) {
    const t = f / 60, kick = Math.exp(-(t % period) / 0.08)
    for (let i = 0; i < BINS; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff
      spec[i] = (i < 2 ? 0.7 * kick : 0) + 0.05 + 0.03 * seed / 0x7fffffff
    }
    const { beatPhase } = tracker.update(spec, 86, t * 1000)
    const next = stepBeatClock(clock, readBpm(bpm) / 60 / 60, beatPhase !== shown ? beatPhase : null)
    assert.ok(next > clock, `il clock torna indietro a ${t.toFixed(2)} s`)
    clock = next; shown = beatPhase
    if (t > settle) worst = Math.max(worst, Math.abs(wrap(clock - t / period)))
  }
  return worst
}
for (const bpm of [140.4, 150.5]) check(`uBeatClock resta sul kick a ${bpm} BPM`, () => {
  for (const [name, readBpm] of [['tempo esatto', b => b], ['tempo arrotondato', Math.round]]) {
    const e = follow(bpm, { readBpm })
    assert.ok(e < 0.1, `${name}: errore ${e.toFixed(3)} battiti`)
  }
})

check('uBeatClock: aggancio in pochi battiti, velocita` entro l`8%, mai indietro', () => {
  const step = 128 / 3600
  for (let off = -0.5; off <= 0.5; off += 0.05) {
    let c = 100, at = 0
    for (let i = 1; i < 60 * 8; i++) {
      const grid = 100 + off + i * step, next = stepBeatClock(c, step, grid - Math.floor(grid))
      assert.ok(next - c >= step * 0.92 - 1e-9 && next - c <= step * 1.08 + 1e-9, `passo ${(next - c) / step}`)
      c = next
      if (Math.abs(wrap(c - grid)) > 0.1) at = i
    }
    assert.ok(at * step < 8, `sfasato di ${off.toFixed(2)}: ancora oltre 0,1 dopo ${(at * step).toFixed(1)} battiti`)
  }
})

check('uBeatClock: fase ferma = solo tempo; battere ruotato = nessuna correzione', () => {
  const step = 140 / 3600
  near(stepBeatClock(7.3, step, null), 7.3 + step, 'fase ferma')
  // the tracker moves its downbeat by two beats: barPhase leaps, the phase in the beat does not
  let c = 0, bar = 0
  for (let i = 0; i < 1200; i++) {
    bar = (bar + step / 4 + (i === 600 ? 0.5 : 0)) % 1
    const next = stepBeatClock(c, step, bar * 4 % 1)
    assert.ok(Math.abs(next - c - step) < 1e-6, `il clock insegue il battere: passo ${next - c}`)
    c = next
  }
})

// control and output windows with their own refresh, a packet every 33 ms, IPC late by 0..8 ms
check('orologio in uscita: passo regolare con refresh diversi e IPC irregolare', () => {
  for (const [ctrl, hz] of [[60, 60], [60, 50], [60, 75], [72, 60]]) {
    let seed = 7, sent = -1, local = 0, last = 0, k = 0, worst = 0
    const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
    const packets = []
    for (let f = 0; f < ctrl * 60; f++) { const t = f / ctrl; if (t - sent >= 0.033) { sent = t; packets.push([t + rnd() * 0.008, t]) } }
    for (let f = 1; f < hz * 59; f++) {
      const t = f / hz + 0.003, shown = local
      for (; k < packets.length && packets[k][0] < t; k++) local = steerClock(local, packets[k][1], packets[k][0] - last, 1)
      local += t - last; last = t
      if (t > 5) worst = Math.max(worst, Math.abs(local - shown - 1 / hz))
    }
    assert.ok(worst < 0.001, `${ctrl} -> ${hz} Hz: passo fuori di ${(worst * 1000).toFixed(1)} ms`)
    assert.ok(Math.abs(local - last) < 0.02, `${ctrl} -> ${hz} Hz: uscita sfasata di ${local - last} s`)
  }
  near(steerClock(3, 100, 0.01, 2), 99.98, 'salto grande: subito sul valore ricevuto')
})

// ---- `hold`: Kaiju Stomp's planted foot (N8), on the Engine's own methods with no WebGL context ----
/** Where the shader puts the heel of stomp m on the road, in road units: constant = the foot is planted */
const heelX = formula('kaijustomp', /float heel\(float m\) \{ return sn\((land\(m\) [^;]+)\) - sn\(gSc\); \}/)
const PIXEL = 1 / 216   // one virtual pixel of the shader
const pace = EFFECT_PARAMS.kaijustomp.find(d => d.key === 'pace')
assert.equal(pace.hold, 4, 'kaijustomp.pace senza hold')
/** An Engine with kaijustomp on deck A (and at its defaults on B), nothing else alive */
const stomper = (remote, def = pace) => {
  const e = Object.create(Engine.prototype), block = () => e.addRateClocks({ pace: { value: 1 }, uBeatClock: { value: 0 } }, [def])
  Object.assign(e, {
    remote, rateClocks: new WeakMap(), clockMark: { time: 0, timeB: 0, beat: 0, bass: 0 }, heldFedAt: -Infinity,
    beatClock: 0, effectTime: 0, bassTime: 0, highTime: 0, dTime: 0, dBeat: 0, dBass: 0, smoothBass: 0, audioScale: 1, deckB: { effectTime: 0 },
    currentEffect: 'kaijustomp', deckBEffect: 'kaijustomp', spectrumPixels: new Uint8Array(0), clock: { getElapsedTime: () => 0 }, lastFrameTime: 0,
    getParamDefs: () => [def], effParamValue: () => e.live, getSpectrumTexture: () => null, live: 1,
  })
  e.mainMaterial = { uniforms: block() }; e.deckBMaterial = { uniforms: block() }
  return e
}
/** The end of renderFrame: the clock is final, then params, then the rate clocks */
const draw = (e, beat, live) => {
  e.live = live; e.beatClock = beat
  e.dBeat = e.clockDelta(e.beatClock, e.clockMark.beat); e.clockMark.beat = e.beatClock
  e.applyParams(e.mainMaterial)
  for (const m of [e.mainMaterial, e.deckBMaterial]) e.applyEffectUniforms(m, 0)
}
/** How far each foot slides on the road while it is in sight: planted up to 0.72 of its stomp, coming down from 0.78 */
const slide = () => {
  const seen = new Map()
  let worst = 0
  return e => {
    const u = e.mainMaterial.uniforms, gSb = u.uBeatClock.value / 4, up = gSb - Math.floor(gSb)
    if (up >= 0.72 && up <= 0.78) return worst
    const m = Math.floor(gSb) + (up > 0.78 ? 1 : 0)
    const x = heelX({ land: () => 0, m, gSb, gSc: u.paceClock.value * 0.2, gPc: u.pace.value })
    if (!seen.has(m)) seen.set(m, x)
    return worst = Math.max(worst, Math.abs(x - seen.get(m)))
  }
}
const wobble = f => 1.65 + 1.35 * Math.sin(f / 7)   // pace on the bass, end to end of its range

check('hold: il valore cambia sul colpo, entro 4 battiti, e un salto rilegge', () => {
  let h = holdParam(undefined, 5.5, 4, 0.7)
  assert.deepEqual(h, { n: 1, v: 0.7 }, 'effetto appena acceso: valore corrente')
  assert.equal(holdParam(h, 7.999, 4, 3), h, 'dentro il colpo: lo stesso oggetto')
  assert.equal(holdParam(h, 8, 4, 3).v, 3, 'sul colpo')
  assert.equal(holdParam(h, 3.9, 4, 2).v, 2, 'indietro')
  assert.equal(holdParam(h, 900, 4, 2).v, 2, 'avanti')
})

check('Kaiju Stomp: 32 battiti con Andatura che oscilla, il piede appoggiato non scivola', () => {
  const run = def => {
    const e = stomper(false, def), s = slide()
    let worst = 0
    for (let f = 0; f * DB < 32; f++) { draw(e, f * DB, wobble(f)); worst = s(e) }
    return worst
  }
  const held = run(pace), free = run({ ...pace, hold: undefined })
  assert.ok(held < PIXEL, `scivola di ${held}`)
  assert.ok(free > 10 * PIXEL, `controprova senza hold: solo ${free}, la prova non vede il difetto`)
})

check('Kaiju Stomp: beat-roll sul colpo e salti del clock, nessun valore bloccato', () => {
  const e = stomper(false), s = slide(), u = e.mainMaterial.uniforms
  let worst = 0
  for (let f = 0; f < 60; f++) draw(e, f * DB, 1)
  for (let f = 0; f < 300; f++) { draw(e, 3.9 + (f * DB) % 0.25, wobble(f)); worst = s(e) }   // the loop straddles beat 4
  assert.ok(worst < PIXEL, `beat-roll: scivola di ${worst}`)
  for (const beat of [200.5, 1.5]) {   // first sync, clock restored
    const before = u.paceClock.value
    draw(e, beat, 2.5)
    assert.equal(u.pace.value, 2.5, `salto a ${beat}: valore vecchio`)
    near(u.paceClock.value, before + (Math.abs(e.dBeat) > 0 ? e.dBeat * 2.5 : 0), 'il salto entra nella strada')
  }
  let f = 0
  while (u.pace.value !== 0.4) { draw(e, 1.5 + ++f * DB, 0.4); assert.ok(f * DB <= 4 + DB, 'valore nuovo oltre 4 battiti') }
})

/** Control and output on the same show, the output `late` frames behind, packets at 30 Hz as they go over IPC */
const wall = (late, strip = x => x) => {
  const c = stomper(false), o = stomper(true), s = slide(), sent = []
  const real = globalThis.window
  let packet = null, worst = 0
  globalThis.window = { api: { sendAudioData: d => { packet = d } } }
  try {
    for (let f = 0; f * DB < 32 + 3 * DB; f++) {
      draw(c, f * DB, wobble(f))
      if (f % 2 === 0) { c.lastIpcTime = -Infinity; c.syncAudioToOutput(128, false); sent.push([f + late, structuredClone(strip(packet))]) }
      // the bass reaches the output with the packet: it maps pace on another value
      if (f < late) continue
      if (sent[0]?.[0] <= f) o.setAudioData(sent.shift()[1])
      draw(o, o.beatClock + DB, wobble(f - late - 1))
      if (f > late + 4) worst = s(o)
    }
  } finally { globalThis.window = real }
  return { worst, o }
}
check('Kaiju Stomp sul proiettore: 1, 2 e 3 fotogrammi di ritardo, il piede non scivola', () => {
  for (const late of [1, 2, 3]) {
    const { worst, o } = wall(late)
    assert.ok(worst < PIXEL, `${late} fotogrammi: scivola di ${worst}`)
    assert.ok(o.rateClocks.get(o.deckBMaterial.uniforms)[0].held === undefined, 'deck B sta ai valori di fabbrica: niente da trattenere')
    // the control without the new field: accepted, and the proof that the field is what keeps the foot down
    const old = wall(late, d => { const p = structuredClone(d); delete p.rateClocks.h; return p })
    assert.ok(old.worst > PIXEL, `controprova senza il campo: solo ${old.worst}`)
    assert.ok(Number.isFinite(old.o.mainMaterial.uniforms.paceClock.value), 'pacchetto vecchio')
  }
})

check('valori trattenuti: deck B, effetto diverso, lunghezza diversa, null via SSE, console che tace', () => {
  const o = stomper(true), uA = o.mainMaterial.uniforms, uB = o.deckBMaterial.uniforms
  const send = (key, rc) => o.setAudioData({ beatClock: 0.5, effectTime: 0, effectTimeB: 0, bassTime: 0, highTime: 0, bpm: 128, [key]: rc })
  draw(o, 0.5, 1)
  send('rateClocksB', { fx: 'kaijustomp', v: [7], h: [{ n: 0, v: 2 }] })
  assert.deepEqual([uB.pace.value, uB.paceClock.value, uA.pace.value], [2, 7, 1], 'deck B')
  send('rateClocks', { fx: 'tunnel', v: [7], h: [{ n: 0, v: 2 }] })
  send('rateClocks', { fx: 'kaijustomp', v: [7, 8], h: [{ n: 0, v: 2 }, null] })
  assert.deepEqual([uA.pace.value, uA.paceClock.value], [1, 0.5], 'snapshot non suo')
  send('rateClocks', { fx: 'kaijustomp', v: [7], h: [null] })
  assert.deepEqual([uA.pace.value, uA.paceClock.value], [1, 7], 'null')
  send('rateClocks', { fx: 'kaijustomp', v: [7], h: [{ n: 0, v: 2 }] })
  draw(o, 4.1, 0.5)
  assert.equal(uA.pace.value, 2, 'tra due pacchetti l`uscita non ne prende di propri')
  o.heldFedAt -= 5000
  draw(o, 4.2, 0.5)
  assert.equal(uA.pace.value, 0.5, 'console che non manda piu`: bloccata sul valore vecchio')
})

console.log(`check-rateclock: ${checks} ok`)

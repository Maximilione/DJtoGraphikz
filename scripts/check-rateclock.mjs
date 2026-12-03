#!/usr/bin/env node
/**
 * Rate clocks (`EffectParam.clock`, uniform `<key>Clock`). A shader that
 * multiplies a running clock by a param jumps by clock * delta every time the
 * param moves, and the jump grows with uptime. The Engine integrates the param
 * instead; this checks the integration step and that declarations and shaders
 * agree, with no WebGL context.
 *
 *     node scripts/check-rateclock.mjs
 */
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import assert from 'node:assert/strict'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const out = await build({
  entryPoints: [join(REPO, 'src/engine/EffectParams.ts')],
  bundle: true, format: 'esm', write: false, platform: 'neutral',
})
const { stepRateClock, clockUniform, EFFECT_PARAMS, COMMON_PARAMS } =
  await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))

let checks = 0
const check = (name, fn) => { fn(); checks++; console.log('  ok', name) }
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

check('dichiarazioni e shader coincidono', () => {
  const dir = join(REPO, 'src/engine/shaders')
  assert.ok(!COMMON_PARAMS.some(d => d.clock), 'i parametri comuni non hanno uniform: niente clock')
  const sources = id => readdirSync(dir).filter(f => f.startsWith(id + '.')).map(f => readFileSync(join(dir, f), 'utf8')).join('\n')
  for (const [id, defs] of Object.entries(EFFECT_PARAMS)) {
    if (!existsSync(join(dir, id + '.frag'))) continue
    const src = sources(id)
    const declared = new Set([...src.matchAll(/uniform\s+float\s+(\w+)Clock\s*;/g)].map(m => m[1]).filter(k => k !== 'uBeat'))
    for (const d of defs) {
      if (!d.clock) continue
      assert.ok(['time', 'beat'].includes(d.clock), `${id}.${d.key}: clock '${d.clock}'`)
      // an own speed may carry `clock` only to receive the plain value
      if (d.key !== 'speed') assert.ok(declared.has(d.key), `${id}: '${d.key}' ha clock ma lo shader non dichiara ${clockUniform(d.key)}`)
    }
    for (const k of declared) {
      assert.ok(defs.some(d => d.key === k && d.clock), `${id}: lo shader legge ${clockUniform(k)} ma '${k}' non ha clock in EffectParams (resterebbe a 0)`)
    }
  }
})

console.log(`check-rateclock: ${checks} ok`)

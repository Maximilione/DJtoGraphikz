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

check('dichiarazioni e shader coincidono', () => {
  assert.ok(!COMMON_PARAMS.some(d => d.clock), 'i parametri comuni non hanno uniform: niente clock')
  for (const [id, defs] of effects) {
    const src = sources(id)
    // with or without a precision qualifier: `uniform highp float xClock;` is the same uniform
    const declared = new Set([...src.matchAll(/uniform\s+(?:(?:highp|mediump|lowp)\s+)?float\s+(\w+)Clock\s*;/g)].map(m => m[1]).filter(k => k !== 'uBeat'))
    for (const d of defs) {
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

console.log(`check-rateclock: ${checks} ok`)

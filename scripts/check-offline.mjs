#!/usr/bin/env node
/**
 * Every offline suite, in one command: all the check:* of package.json except
 * the ones listed below. A new suite is in by default, here and in CI.
 *
 *   yarn check:offline
 *   DJG_CHECK_JOBS=1 yarn check:offline   # one at a time (CI: small runner, suites with timings)
 */
import { spawn } from 'child_process'
import { readFileSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..')
const EXCLUDED = {
  offline: 'e\' questa',
  output: 'avvia l\'app', sweep: 'avvia l\'app', ui: 'avvia l\'app', dryrun: 'avvia l\'app',
  enginestate: 'avvia Electron', render: 'avvia Electron', recmedia: 'avvia Electron',
  glsl: 'vuole glslangValidator, in CI ha un passo suo',
  phases: 'vuole tracce audio',
  layout: 'Chrome',
  notice: 'Chrome, vuole yarn build',
  keyboard: 'Chrome, vuole yarn build',
  'palette-use': 'Chrome con GPU', shaders: 'Chrome con GPU', posts: 'Chrome con GPU', deckmix: 'Chrome con GPU',
}

const { scripts } = JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8'))
const all = Object.keys(scripts).filter(k => k.startsWith('check:')).map(k => k.slice(6))
const stale = Object.keys(EXCLUDED).filter(s => !all.includes(s))
if (stale.length) { console.error(`check:offline: esclusioni che non esistono piu': ${stale.join(', ')}`); process.exit(1) }

const jobs = Number(process.env.DJG_CHECK_JOBS || 4)
if (!(jobs >= 1)) { console.error(`check:offline: DJG_CHECK_JOBS=${process.env.DJG_CHECK_JOBS} non valido`); process.exit(1) }
const queue = all.filter(s => !(s in EXCLUDED))
const total = queue.length
const failed = []

/** The command as written in package.json: its name does not always match the file */
const run = name => new Promise(resolve => {
  const t0 = Date.now()
  const p = spawn(scripts[`check:${name}`], { cwd: REPO, shell: true, stdio: ['ignore', 'pipe', 'pipe'] })
  let out = ''
  p.stdout.on('data', d => { out += d })
  p.stderr.on('data', d => { out += d })
  p.on('error', e => { out += e })
  p.on('close', code => {
    console.log(`  ${code === 0 ? 'ok  ' : 'FAIL'} check:${name} (${((Date.now() - t0) / 1000).toFixed(1)} s)`)
    if (code !== 0) { failed.push(name); console.log(out.trimEnd()) }
    resolve()
  })
})
await Promise.all(Array.from({ length: jobs }, async () => { while (queue.length) await run(queue.shift()) }))

console.log(`escluse: ${Object.entries(EXCLUDED).map(([k, why]) => `${k} (${why})`).join(', ')}`)
console.log(failed.length ? `check:offline: ${failed.length} su ${total} fallite: ${failed.join(', ')}` : `check:offline: ${total} suite ok`)
process.exit(failed.length ? 1 : 0)

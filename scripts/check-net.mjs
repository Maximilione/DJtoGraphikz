#!/usr/bin/env node
/**
 * Network inputs and outputs, the parts that need no network: what an OSC
 * flood can push into the renderer, and how often a node's hostname is looked
 * up. Nothing here opens a socket.
 *
 *   node scripts/check-net.mjs
 */
import { build } from 'esbuild'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import { createRequire } from 'module'
import assert from 'assert'

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = mkdtempSync(join(tmpdir(), 'djg-net-'))
const require = createRequire(import.meta.url)
// electron is imported only for the servers these modules set up: nothing of
// it runs at load, so an empty stub is enough to reach the pure parts.
async function load(entry) {
  const outfile = join(out, entry.replace(/\W/g, '_') + '.cjs')
  await build({
    entryPoints: [join(REPO, entry)], bundle: true, format: 'cjs', platform: 'node', outfile, logLevel: 'silent',
    plugins: [{ name: 'no-electron', setup(b) {
      b.onResolve({ filter: /^electron$/ }, () => ({ path: 'electron', namespace: 'stub' }))
      b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'module.exports = {}' }))
    } }],
  })
  return require(outfile)
}
const { toCmd, createThrottle, rateGate, OSC_MAX_EMITS_PER_S, OSC_MAX_PACKETS_PER_S } = await load('src/main/osc-server.ts')

let failed = 0
const check = async (name, fn) => {
  try { await fn(); console.log(`  ok   ${name}`) } catch (e) { failed++; console.log(`  FAIL ${name}: ${e.message}`) }
}
const sleep = ms => new Promise(r => setTimeout(r, ms))

console.log('check-net')

await check('OSC: look fino a 16 e sequenze fino a 64, oltre non e\' un comando', () => {
  assert.deepEqual(toCmd('/djg/look/1', [1]), { type: 'look', value: 0 })
  assert.deepEqual(toCmd('/djg/look/16', [1]), { type: 'look', value: 15 })
  assert.equal(toCmd('/djg/look/17', [1]), null)
  assert.equal(toCmd('/djg/look/9' + '0'.repeat(30), [1]), null)
  assert.deepEqual(toCmd('/djg/seq/start/64', [1]), { type: 'seqStart', value: 63 })
  assert.equal(toCmd('/djg/seq/start/65', [1]), null)
  assert.equal(toCmd('/djg/look/3', [0]), null, 'il rilascio del tasto non e\' un comando')
  assert.deepEqual(toCmd('/djg/brightness', [0.5]), { type: 'brightness', value: 0.5 })
})

await check('OSC: gli indirizzi validi sono un insieme finito (200000 indirizzi diversi, zero comandi)', () => {
  let cmds = 0
  for (let i = 17; i < 200_017; i++) if (toCmd('/djg/look/' + i, [1]) || toCmd('/djg/seq/start/' + (i + 48), [1])) cmds++
  assert.equal(cmds, 0)
})

await check('OSC: stesso indirizzo 300 volte, esce il primo e poi l\'ultimo valore', async () => {
  const got = []
  const send = createThrottle(c => got.push(c))
  for (let i = 0; i < 300; i++) send('/djg/brightness', i)
  assert.deepEqual(got, [0])
  await sleep(80)
  assert.deepEqual(got, [0, 299])
})

await check('OSC: tetto globale al secondo; quello che non entra aspetta, ultimo valore per indirizzo', async () => {
  const got = []
  const send = createThrottle(c => got.push(c))
  const N = OSC_MAX_EMITS_PER_S + 100
  for (let i = 0; i < N; i++) send('/a/' + i, 'old')
  for (let i = 0; i < N; i++) send('/a/' + i, i)
  // per-address flushes fall inside the same second: the budget still holds
  await sleep(300)
  assert.equal(got.length, OSC_MAX_EMITS_PER_S, 'nel primo secondo passa solo il budget')
  await sleep(1000)
  assert.ok(got.length <= 2 * OSC_MAX_EMITS_PER_S)
  await sleep(1100)
  const last = new Map()
  for (const c of got) if (c !== 'old') last.set(c, true)
  assert.equal(last.size, N, 'ogni indirizzo ha consegnato il suo ultimo valore')
})

await check('OSC: la mappa del throttle non cresce con indirizzi che non tornano', async () => {
  const send = createThrottle(() => {})
  for (let round = 0; round < 3; round++) {
    for (let i = 0; i < 290; i++) send(`/r${round}/${i}`, 1)
    await sleep(1050)
  }
  assert.ok(send.size() <= 600, `${send.size()} voci`)
})

await check('OSC: tetto ai datagrammi al secondo, prima del parsing', () => {
  const gate = rateGate(OSC_MAX_PACKETS_PER_S)
  let passed = 0
  for (let i = 0; i < 50_000; i++) if (gate(1000 + (i % 900))) passed++
  assert.equal(passed, OSC_MAX_PACKETS_PER_S)
  assert.ok(gate(2000), 'il secondo dopo si riparte')
})

rmSync(out, { recursive: true, force: true })
if (failed) { console.log(`\n${failed} fallite`); process.exit(1) }
console.log('\ncheck-net: tutto ok')

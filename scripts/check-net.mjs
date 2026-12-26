#!/usr/bin/env node
/**
 * Network inputs and outputs, the parts that need no network: what an OSC
 * flood can push into the renderer, and how often a node's hostname is looked
 * up. Nothing here opens a socket.
 *
 *   node scripts/check-net.mjs
 */
import { build } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync, readFileSync, writeFileSync } from 'fs'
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
      // the engine state osc-server.ts reads comes from the phone remote's cache
      b.onResolve({ filter: /\/remote-server$/ }, () => ({ path: 'remote-server', namespace: 'remote' }))
      b.onLoad({ filter: /.*/, namespace: 'remote' }, () => ({ contents: 'exports.getLastEngineState = () => globalThis.djgState; exports.getRemoteDefs = () => null' }))
      b.onResolve({ filter: /^electron$/ }, () => ({ path: 'electron', namespace: 'stub' }))
      b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'module.exports = globalThis.__electron ?? {}' }))
      b.onResolve({ filter: /^dgram$/ }, () => ({ path: 'dgram', namespace: 'udp' }))
      b.onLoad({ filter: /.*/, namespace: 'udp' }, () => ({ contents: 'module.exports = globalThis.__dgram' }))
    } }],
  })
  return require(outfile)
}
const { rateGate } = await load('src/shared/rateGate.ts')
const { toCmd, createThrottle, OSC_MAX_EMITS_PER_S, OSC_MAX_PACKETS_PER_S } = await load('src/main/osc-server.ts')
const ipc = {}, onApp = {}, udp = []
let quits = 0, answers = true
globalThis.__electron = {
  ipcMain: { on: (k, fn) => { ipc[k] = fn }, handle: (k, fn) => { ipc[k] = fn } },
  app: { on: (k, fn) => { onApp[k] = fn }, quit: () => { quits++ } },
}
globalThis.__dgram = { createSocket: () => ({
  on() {}, bind(cb) { cb() }, setBroadcast() {}, setMulticastInterface() {}, close() {},
  send(buf, port, to, cb) { udp.push({ buf, port, to }); if (answers) setTimeout(() => cb?.(null), 1) },
}) }
const { setupArtnet, hostIp, nextSeq, ifaceOut, RESOLVE_TTL_MS, RESOLVE_RETRY_MS } = await load('src/main/artnet.ts')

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

await check('OSC: un parametro ISF bool o long risponde al nome scritto nello shader', () => {
  const val = (key, f) => toCmd('/djg/param/' + key, [f])?.value
  globalThis.djgState = { paramDefs: [{ key: 'invert_f', min: 0, max: 1 }, { key: 'k', min: 2, max: 4 }, { key: 'k_f', min: 0, max: 1 }] }
  assert.deepEqual(val('invert', 1), { key: 'invert_f', value: 1 })
  assert.deepEqual(val('invert_f', 1), { key: 'invert_f', value: 1 })
  assert.deepEqual(val('k', 0.5), { key: 'k', value: 3 }, 'la chiave esatta vince')
  assert.equal(val('zzz', 1), undefined)
})

await check('OSC: un pulsante senza argomenti vale una pressione, il rilascio [0] no', () => {
  for (const a of ['panic', 'tap', 'cam/reset', 'seq/next', 'seq/prev', 'seq/stop', 'bpm/half', 'bpm/double', 'palette/next', 'palette/prev', 'seq/start/2', 'look/3']) {
    assert.ok(toCmd('/djg/' + a, []), a)
    assert.deepEqual(toCmd('/djg/' + a, []), toCmd('/djg/' + a, [1]), a)
    assert.equal(toCmd('/djg/' + a, [0]), null, a)
  }
  for (const a of ['blackout', 'freeze', 'autovj', 'cycle']) assert.equal(toCmd('/djg/' + a, []), null, a + ' vuole lo stato')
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

await check('ora di sistema riportata indietro di un\'ora: OSC e DNS non si fermano', async () => {
  const real = Date.now
  const got = []
  let lookups = 0
  const look = (_h, _o, cb) => { lookups++; cb(null, '10.0.0.5') }
  try {
    const send = createThrottle(c => got.push(c))
    send('/djg/blackout', 1); hostIp('nodo-ora.invalid', undefined, look)
    Date.now = () => real() - 3_600_000
    await sleep(50); send('/djg/blackout', 2)
    assert.deepEqual(got, [1, 2])
    const mono = performance.now
    performance.now = () => mono.call(performance) + RESOLVE_TTL_MS + 1
    try { hostIp('nodo-ora.invalid', undefined, look) } finally { performance.now = mono }
    assert.equal(lookups, 2)
  } finally { Date.now = real }
})

await check('OSC: tetto ai datagrammi al secondo, prima del parsing', () => {
  const gate = rateGate(OSC_MAX_PACKETS_PER_S)
  let passed = 0
  for (let i = 0; i < 50_000; i++) if (gate(1000 + (i % 900))) passed++
  assert.equal(passed, OSC_MAX_PACKETS_PER_S)
  assert.ok(gate(2000), 'il secondo dopo si riparte')
})

// The server itself, with fake sockets, home folder and catalogs: a datagram goes in, commands come out
async function oscServer(saved) {
  const home = mkdtempSync(join(out, 'home-'))
  const file = join(home, '.djtographikz', 'osc.json')
  mkdirSync(dirname(file))
  if (saved) writeFileSync(file, JSON.stringify(saved))
  const handle = {}, got = [], socks = []
  globalThis.__osc = {
    electron: { app: { on() {} }, ipcMain: { handle: (ch, f) => { handle[ch] = f } } },
    os: { homedir: () => home },
    dgram: { createSocket: () => {
      const s = { on: (ev, f) => { if (ev === 'message') s.msg = f }, once() {}, removeAllListeners() {}, close() {}, bind: (_p, _h, cb) => cb() }
      socks.push(s); return s
    } },
    './remote-server': { getRemoteDefs: () => ({ posts: ['bloom', 'mirror', 'filmgrain', 'scanlines'].map(id => ({ id })) }), getLastEngineState: () => null },
  }
  const outfile = join(home, 'osc.cjs')
  await build({
    entryPoints: [join(REPO, 'src/main/osc-server.ts')], bundle: true, format: 'cjs', platform: 'node', outfile, logLevel: 'silent',
    plugins: [{ name: 'fakes', setup(b) {
      b.onResolve({ filter: /^(electron|os|dgram|\.\/remote-server)$/ }, a => ({ path: a.path, namespace: 'fake' }))
      b.onLoad({ filter: /.*/, namespace: 'fake' }, a => ({ contents: `module.exports = globalThis.__osc[${JSON.stringify(a.path)}]` }))
    } }],
  })
  const log = console.log
  console.log = () => {}
  try {
    require(outfile).setupOscServer({ isDestroyed: () => false, webContents: { isDestroyed: () => false, send: (_ch, c) => got.push(c) } })
    if (!saved?.enabled) await handle['osc:set']({}, { enabled: true })
  } finally { console.log = log }
  const pad = s => Buffer.from(s + '\0'.repeat(4 - s.length % 4))
  return {
    got, socks, set: next => handle['osc:set']({}, next), get: () => handle['osc:get'](), disk: () => JSON.parse(readFileSync(file, 'utf8')),
    msg: (addr, arg, from = '10.0.0.9') => socks.at(-1).msg(arg === undefined ? pad(addr) : Buffer.concat([pad(addr), pad(',s'), pad(arg)]), { address: from }),
  }
}

await check('OSC: una lista di indirizzi scritta male si rifiuta e il filtro resta com\'era', async () => {
  const o = await oscServer()
  assert.equal((await o.set({ allow: '192.168.1.20' })).allow, '192.168.1.20')
  for (const bad of ['192.168.1.0/24', '192.168.1.20, 192.168.1.0/24', 'tablet', '192.168.1.300']) {
    await assert.rejects(o.set({ allow: bad }), /non è un indirizzo IPv4/, bad)
    assert.equal(o.get().allow, '192.168.1.20'); assert.equal(o.disk().allow, '192.168.1.20')
  }
  o.msg('/djg/tap'); assert.equal(o.got.length, 0, 'un altro mittente resta fuori')
  for (const good of ['192.168.1.20; 192.168.1.21', '192.168.1.20 192.168.1.21', ' 192.168.1.20 ,192.168.1.21, '])
    assert.equal((await o.set({ allow: good })).allow, '192.168.1.20, 192.168.1.21', good)
  o.msg('/djg/tap', undefined, '192.168.1.21'); assert.equal(o.got.length, 1)
  assert.equal((await o.set({ allow: '  ' })).allow, '', 'solo il campo vuoto apre a tutti')
  await sleep(40); o.msg('/djg/tap'); assert.equal(o.got.length, 2)
})

await check('OSC: osc.json con una lista non valida parte spento, non aperto a tutti', async () => {
  for (const allow of ['192.168.1.0/24', ['192.168.1.20'], 5]) {
    const o = await oscServer({ enabled: true, allow })
    assert.equal(o.get().enabled, false, JSON.stringify(allow)); assert.equal(o.socks.length, 0)
  }
  const o = await oscServer({ enabled: true, allow: '192.168.1.20, 192.168.1.21' })
  assert.deepEqual([o.get().enabled, o.get().allow, o.socks.length], [true, '192.168.1.20, 192.168.1.21', 1])
  assert.equal((await oscServer({ enabled: true })).get().enabled, true, 'senza lista: come prima')
})

await check('OSC: piu\' /djg/post insieme accendono tutti i post, un id inventato non passa', async () => {
  const o = await oscServer()
  const ids = ['bloom', 'mirror', 'filmgrain', 'scanlines']
  for (const id of ids) o.msg('/djg/post', id)
  o.msg('/djg/post', 'inventato')
  await sleep(80)
  assert.deepEqual(o.got.map(c => c.value), ids)
})

// ---- ArtNet / sACN ----
await check('DNS: un nome che non risolve costa una ricerca ogni pochi secondi, non una a frame', () => {
  let lookups = 0
  const fail = (_h, _o, cb) => { lookups++; cb(new Error('ENOTFOUND')) }
  const T = 1_000_000
  // 10 s a 60 fps x 4 universi
  for (let i = 0; i < 2400; i++) assert.equal(hostIp('nodo-spento.invalid', T + i * (10_000 / 2400), fail), null)
  assert.ok(lookups >= 2 && lookups <= Math.ceil(10_000 / RESOLVE_RETRY_MS) + 1, `${lookups} ricerche in 10 s`)
})

await check('DNS: una ricerca ancora in volo non ne fa partire altre', () => {
  let lookups = 0
  let answer = null
  const slow = (_h, _o, cb) => { lookups++; answer = cb }
  const T = 2_000_000
  for (let i = 0; i < 100; i++) assert.equal(hostIp('nodo-lento.invalid', T + i, slow), null)
  assert.equal(lookups, 1)
  answer(null, '10.0.0.9')
  assert.equal(hostIp('nodo-lento.invalid', T + 200, slow), '10.0.0.9')
})

await check('DNS: nome risolto tenuto 30 s; un rinnovo fallito non spegne le luci', () => {
  let lookups = 0
  let ok = true
  const look = (_h, _o, cb) => { lookups++; ok ? cb(null, '10.0.0.5') : cb(new Error('EAI_AGAIN')) }
  const T = 3_000_000
  assert.equal(hostIp('nodo.invalid', T, look), '10.0.0.5')
  for (let i = 1; i < 1000; i++) hostIp('nodo.invalid', T + i, look)
  assert.equal(lookups, 1)
  ok = false
  assert.equal(hostIp('nodo.invalid', T + RESOLVE_TTL_MS + 1, look), '10.0.0.5')
  assert.equal(lookups, 2)
  assert.equal(hostIp('10.0.0.7', T, () => { throw new Error('un IP non si cerca') }), '10.0.0.7')
  assert.equal(hostIp('', T, () => { throw new Error('vuoto non si cerca') }), '')
})

await check('sequenza per universo: ognuno conta per se\', ArtNet 1..255 senza zero, sACN 0..255', () => {
  const art = new Map(), sacn = new Map()
  // 3 universi a frame: ognuno vede +1, non +3
  for (let frame = 1; frame <= 4; frame++) for (const u of [1, 2, 3]) assert.equal(nextSeq(art, u, true), frame)
  const seen = new Set()
  for (let i = 0; i < 600; i++) seen.add(nextSeq(art, 9, true))
  assert.ok(!seen.has(0) && seen.size === 255)
  assert.equal(nextSeq(sacn, 1, false), 0)
  for (let i = 1; i < 256; i++) assert.equal(nextSeq(sacn, 1, false), i)
  assert.equal(nextSeq(sacn, 1, false), 0, 'sACN rientra a 0')
  assert.equal(nextSeq(sacn, 2, false), 0, 'un altro universo parte da capo')
})

await check('interfaccia scelta: broadcast diretto della sua rete; vuota o assente = come prima', () => {
  const table = {
    lo0: [{ family: 'IPv4', internal: true, address: '127.0.0.1', netmask: '255.0.0.0' }],
    en0: [{ family: 'IPv6', internal: false, address: 'fe80::1', netmask: 'ffff:ffff:ffff:ffff::' }, { family: 'IPv4', internal: false, address: '192.168.1.50', netmask: '255.255.255.0' }],
    en7: [{ family: 'IPv4', internal: false, address: '2.0.0.10', netmask: '255.0.0.0' }],
    awdl0: [{ family: 'IPv6', internal: false, address: 'fe80::2', netmask: 'ffff:ffff:ffff:ffff::' }],
  }
  assert.deepEqual(ifaceOut('en0', table), { address: '192.168.1.50', broadcast: '192.168.1.255' })
  assert.deepEqual(ifaceOut('en7', table), { address: '2.0.0.10', broadcast: '2.255.255.255' })
  for (const none of ['', undefined, null, 7, 'en9', 'lo0', 'awdl0', 'constructor', '__proto__']) assert.equal(ifaceOut(none, table), null, String(none))
})

setupArtnet()

await check('soundcheck: la sonda esce dalla strada dei frame, e un\'interfaccia scelta che manca e\' un errore', async () => {
  const res = await ipc['dmx:probe'](null, '', 'en-che-non-esiste')
  assert.equal(res.ok, false); assert.match(res.error, /en-che-non-esiste non collegata/)
  assert.equal(udp.length, 0)
  const real = (await ipc['dmx:ifaces']())[0]
  if (real) {
    assert.equal((await ipc['dmx:probe'](null, '', real.name)).ok, true)
    assert.equal(udp.at(-1).to, ifaceOut(real.name).broadcast)
  }
  // a unicast node is routed by the system: the interface does not matter
  assert.equal((await ipc['dmx:probe'](null, '10.0.0.9', 'en-che-non-esiste')).ok, true)
  assert.equal(udp.at(-1).to, '10.0.0.9')
  assert.equal((await ipc['dmx:probe'](null, '')).ok, true)
  assert.equal(udp.at(-1).to, '255.255.255.255')
})

await check('chiusura: zeri a ogni universo usato da poco, poi si esce', async () => {
  const quit = () => { let held = false; onApp['will-quit']({ preventDefault() { held = true } }); return held }
  const now = performance.now
  const send = () => {
    performance.now = () => now.call(performance) - 10_000   // ten seconds ago: no longer ours
    ipc['dmx:frame'](null, { host: '10.0.0.8', universe: 7, values: new Uint8Array(8).fill(9) })
    performance.now = now
    ipc['dmx:frame'](null, { host: '10.0.0.9', universe: 2, values: new Uint8Array(132).fill(200) })
    ipc['pixelmap:frame'](null, { host: '', protocol: 'sacn', frames: [{ universe: 5, values: new Uint8Array(510).fill(200) }] })
  }
  assert.equal(quit(), false, 'niente da spegnere: nessuna attesa')
  setupArtnet()
  send(); udp.length = 0
  assert.equal(quit(), true)
  assert.deepEqual(udp.map(p => [p.to, p.port, p.buf.length]), [['10.0.0.9', 6454, 18 + 132], ['239.255.0.5', 5568, 126 + 510]])
  assert.ok(udp[0].buf.subarray(18).every(v => v === 0) && udp[1].buf.subarray(126).every(v => v === 0))
  assert.equal(quits, 0, 'prima gli zeri, poi l\'uscita')
  await sleep(50)
  assert.equal(quits, 1)
  assert.equal(quit(), false, 'la seconda passata non trattiene')

  setupArtnet(); send(); answers = false; quits = 0   // a network that never answers
  assert.equal(quit(), true)
  await sleep(350)
  assert.equal(quits, 1, 'il tetto')
})

rmSync(out, { recursive: true, force: true })
if (failed) { console.log(`\n${failed} fallite`); process.exit(1) }
console.log('\ncheck-net: tutto ok')

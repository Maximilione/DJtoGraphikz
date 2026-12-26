#!/usr/bin/env node
/**
 * Pro DJ Link is reverse engineered and we have no CDJ on the desk: the one
 * thing that can be checked without hardware is that the parser reads the
 * documented offsets and that the clock turns a beat stream into tempo and
 * phase. Fixtures are built from the layout in src/main/prodjlink-packets.ts
 * (dysentery / Beat Link), not from captures — a real deck is the last test.
 *
 *     node scripts/check-prodjlink.mjs
 */
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import assert from 'node:assert/strict'
import { connect, createServer } from 'node:net'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))

async function load(entry, platform) {
  const out = await build({
    entryPoints: [join(REPO, entry)], bundle: true, format: 'esm', write: false, platform,
    // prodjlink.ts imports electron only for the listener it sets up: nothing of it runs at load
    plugins: [{ name: 'no-electron', setup(b) {
      b.onResolve({ filter: /^electron$/ }, () => ({ path: 'electron', namespace: 'stub' }))
      b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const app = {}, ipcMain = {}' }))
    } }],
  })
  return import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))
}
const { parseBeat, parseKeepAlive, parseStatus, buildKeepAlive, buildDbMessage, parseDbMessage, askingNumber, DB_PORT_QUERY, MAGIC } = await load('src/main/prodjlink-packets.ts', 'node')
const { ifaceForAnnounce, refreshIface, fromAnnounced } = await load('src/main/prodjlink.ts', 'node')
const { ProDjLinkClock } = await load('src/engine/audio/ProDjLinkClock.ts', 'neutral')

let checks = 0
const check = (name, fn) => { fn(); checks++; console.log('  ok', name) }

// ---- fixtures ----

const hex = s => Buffer.from(s.replace(/\s+/g, ''), 'hex')
const name20 = s => Buffer.from(s.padEnd(20, '\0'), 'latin1').toString('hex')

/** Beat packet, 0x60 bytes: CDJ-2000nexus #2, 128.00 BPM, pitch +0 %, beat 3 of the bar. */
function beatPacket({ device = 2, bpm100 = 12800, pitch = 0x100000, beat = 3, name = 'CDJ-2000nexus' } = {}) {
  const u32 = n => n.toString(16).padStart(8, '0')
  const u16 = n => n.toString(16).padStart(4, '0')
  return hex(
    MAGIC.toString('hex') + '28' + name20(name)          // 0x00 magic, 0x0a type, 0x0b name
    + '01 00' + device.toString(16).padStart(2, '0')      // 0x1f, 0x20, 0x21 device
    + '003c'                                              // 0x22 length of the rest
    + u32(469) + u32(937) + u32(937) + u32(1875) + u32(2812) + u32(3750)   // 0x24.. next beat / 2nd / bar / 4th / 2nd bar / 8th
    + 'ff'.repeat(24)                                     // 0x3c padding
    + u32(pitch)                                          // 0x54 pitch
    + '0000' + u16(bpm100)                                // 0x58 reserved, 0x5a bpm ×100
    + beat.toString(16).padStart(2, '0') + '0000'         // 0x5c beat in bar, 0x5d
    + device.toString(16).padStart(2, '0'),               // 0x5f device again
  )
}

/** Keep-alive, 0x36 bytes, as a CDJ #1 at 192.168.1.11 sends it. */
const KEEP_ALIVE = hex(
  MAGIC.toString('hex') + '06 00' + name20('CDJ-2000nexus')
  + '01 02 0036' + '01' + '01' + '00e036d1a2b3' + 'c0a8010b' + '01 00 00 00 01 00',
)

/** CDJ status, 0xd4 bytes, from deck #1: playing, master, on air, track id 0x1234. */
function statusPacket({ device = 1, flags = 0x40 | 0x20 | 0x08, beat = 2, trackId = 0x1234, source = 0, slot = 3, type = 1 } = {}) {
  const b = Buffer.alloc(0xd4)
  MAGIC.copy(b, 0)
  b[0x0a] = 0x0a
  b.write('CDJ-2000nexus', 0x0b, 'latin1')
  b[0x1f] = 0x01; b[0x20] = 0x03; b[0x21] = device
  b.writeUInt16BE(0xd4 - 0x24, 0x22)
  b[0x28] = source; b[0x29] = slot; b[0x2a] = type
  b.writeUInt32BE(trackId, 0x2c)
  b[0x89] = flags
  b.writeUInt16BE(12800, 0x92)
  b[0xa6] = beat
  return b
}

// ---- parser ----

check('il beat packet legge BPM, battito, pitch e lettore agli offset di Beat Link', () => {
  const p = beatPacket()
  assert.equal(p.length, 0x60, 'fixture lunga sbagliata')
  const b = parseBeat(p)
  assert.ok(b, 'non riconosciuto')
  assert.equal(b.device, 2)
  assert.equal(b.name, 'CDJ-2000nexus')
  assert.equal(b.trackBpm, 128)
  assert.equal(b.bpm, 128)
  assert.equal(b.pitch, 0)
  assert.equal(b.beatInBar, 3)
  assert.equal(b.nextBeatMs, 469)
})

check('il pitch moltiplica il BPM: +3.125 % su 128 fa 132', () => {
  const b = parseBeat(beatPacket({ pitch: 0x108000 }))
  assert.ok(Math.abs(b.pitch - 3.125) < 1e-9, `pitch=${b.pitch}`)
  assert.ok(Math.abs(b.bpm - 132) < 1e-9, `bpm=${b.bpm}`)
  const slow = parseBeat(beatPacket({ pitch: 0x0f0000 }))
  assert.ok(Math.abs(slow.bpm - 120) < 1e-9, `-6.25 % -> ${slow.bpm}`)
})

check('pacchetti che non sono beat vengono scartati senza eccezioni', () => {
  assert.equal(parseBeat(Buffer.alloc(0)), null)
  assert.equal(parseBeat(beatPacket().subarray(0, 0x50)), null, 'troncato')
  const wrongMagic = beatPacket(); wrongMagic[0] = 0x00
  assert.equal(parseBeat(wrongMagic), null, 'magic sbagliato')
  assert.equal(parseBeat(KEEP_ALIVE), null, 'un keep-alive non e\' un beat')
  assert.equal(parseBeat(beatPacket({ bpm100: 0xffff })), null, 'senza griglia')
  assert.equal(parseBeat(beatPacket({ beat: 0 })), null, 'battito fuori 1..4')
})

check('il keep-alive di un CDJ da numero, nome e IP', () => {
  assert.equal(KEEP_ALIVE.length, 0x36)
  const d = parseKeepAlive(KEEP_ALIVE)
  assert.deepEqual(d, { device: 1, name: 'CDJ-2000nexus', ip: '192.168.1.11' })
  assert.equal(parseKeepAlive(beatPacket()), null)
})

check('il nostro keep-alive e\' lungo 54 byte e si rilegge come lettore virtuale', () => {
  const pkt = buildKeepAlive({ device: 7, name: 'DJtoGraphikz', mac: [0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff], ip: [192, 168, 1, 50] })
  assert.equal(pkt.length, 0x36)
  assert.equal(pkt[0x0a], 0x06)
  assert.equal(pkt.readUInt16BE(0x22), 0x36)
  assert.equal(pkt[0x24], 7, 'numero device a 0x24')
  assert.equal(pkt.subarray(0x26, 0x2c).toString('hex'), 'aabbccddeeff', 'MAC a 0x26')
  assert.deepEqual(parseKeepAlive(pkt), { device: 7, name: 'DJtoGraphikz', ip: '192.168.1.50' })
  assert.equal(pkt.subarray(0x34).toString('hex'), '0164', 'finale compatibile con i CDJ-3000')
  const long = buildKeepAlive({ device: 8, name: 'x'.repeat(40), mac: [0, 0, 0, 0, 0, 0], ip: [10, 0, 0, 1] })
  assert.equal(long.length, 0x36, 'un nome lungo non sfonda il pacchetto')
  assert.equal(long[0x20], 0x01, 'il nome e\' troncato a 20 byte')
})

check('lo stato di un CDJ dice chi e\' master e cosa suona', () => {
  const s = parseStatus(statusPacket())
  assert.ok(s)
  assert.equal(s.device, 1)
  assert.equal(s.master, true)
  assert.equal(s.playing, true)
  assert.equal(s.onAir, true)
  assert.equal(s.trackId, 0x1234)
  assert.equal(s.beatInBar, 2)
  const slave = parseStatus(statusPacket({ device: 2, flags: 0x40 }))
  assert.equal(slave.master, false)
  assert.equal(parseStatus(statusPacket().subarray(0, 0x38)), null, 'uno stato da mixer (corto) non e\' un CDJ')
  assert.equal(parseStatus(beatPacket()), null)
})

check('i lettori prima dei nexus (pacchetto corto) dicono "in play" nello stato a 0x7b', () => {
  const old = state => { const b = statusPacket({ flags: 0x20 }).subarray(0, 0xd0); b[0x7b] = state; return parseStatus(b).playing }
  assert.deepEqual([3, 4, 5, 6].map(old), [true, true, false, false])
})

// ---- clock ----

const msg = (device, beatInBar, extra = {}) => ({ device, name: `CDJ #${device}`, bpm: 128, pitch: 0, beatInBar, ...extra })

/** Feed `beats` beats from `device` at `bpm`, starting at t0, one per beat period. Returns the end time. */
function play(clock, device, bpm, beats, t0 = 1000, startBeat = 1, extra = {}) {
  const period = 60000 / bpm
  let t = t0
  for (let i = 0; i < beats; i++) {
    clock.onBeat({ ...msg(device, ((startBeat - 1 + i) % 4) + 1, extra), bpm }, t)
    if (i < beats - 1) t += period
  }
  return t
}

check('un lettore a 128 BPM legge 128 BPM', () => {
  const c = new ProDjLinkClock()
  const t = play(c, 1, 128, 4)
  const s = c.read(t)
  assert.equal(s.running, true)
  assert.equal(s.bpm, 128)
  assert.equal(c.seen, true)
})

check('la fase sta a 0 sul battito e a mezzo a meta battito', () => {
  const c = new ProDjLinkClock()
  const t = play(c, 1, 120, 2)
  assert.ok(c.read(t).beatPhase < 0.01, `sul battito = ${c.read(t).beatPhase}`)
  assert.ok(Math.abs(c.read(t + 250).beatPhase - 0.5) < 0.01, `a meta = ${c.read(t + 250).beatPhase}`)
  assert.ok(c.read(t + 600).beatPhase < 1, 'un pacchetto in ritardo non fa scattare la fase oltre il battito')
})

check('il battito nella battuta viene dal lettore, non contato da noi', () => {
  const c = new ProDjLinkClock()
  c.onBeat(msg(1, 3), 1000)
  assert.ok(Math.abs(c.read(1000).barPhase - 0.5) < 0.01, `barPhase = ${c.read(1000).barPhase}`)
  c.onBeat(msg(1, 1), 1000 + 60000 / 128)
  assert.ok(c.read(1000 + 60000 / 128).barPhase < 0.01, 'il downbeat riporta a zero')
})

check('il battito viene segnalato una volta sola', () => {
  const c = new ProDjLinkClock()
  const t = play(c, 1, 128, 1)
  assert.equal(c.read(t).beatDetected, true)
  assert.equal(c.read(t).beatDetected, true, 'leggere non deve consumare')
  c.clearBeat()
  assert.equal(c.read(t + 1).beatDetected, false, 'segnalato due volte')
})

check('senza master il primo lettore sentito tiene il tempo, il secondo non lo scalza', () => {
  const c = new ProDjLinkClock()
  let t = play(c, 1, 128, 2)
  c.onBeat({ ...msg(2, 1), bpm: 140 }, t + 100)
  assert.equal(c.read(t + 100).bpm, 128, 'il secondo deck ha preso il tempo')
  assert.equal(c.sourceLabel, 'CDJ #1 #1')
  // the first deck stops: after the silence window the other one takes over
  t += 3000
  c.onBeat({ ...msg(2, 1), bpm: 140 }, t)
  assert.equal(c.read(t).bpm, 140, 'nessun passaggio al deck rimasto')
})

check('il lettore master vince subito su quello seguito', () => {
  const c = new ProDjLinkClock()
  const t = play(c, 1, 128, 2)
  c.onBeat({ ...msg(2, 1, { master: true }), bpm: 140 }, t + 50)
  assert.equal(c.read(t + 50).bpm, 140)
  assert.equal(c.sourceLabel, 'CDJ #2 #2 (master)')
  // and a non-master deck beating afterwards is ignored
  c.onBeat({ ...msg(1, 2, { master: false }), bpm: 128 }, t + 80)
  assert.equal(c.read(t + 80).bpm, 140)
})

check('un lettore che tace non resta "in corso" per sempre, ma tiene il tempo', () => {
  const c = new ProDjLinkClock()
  const t = play(c, 1, 128, 2)
  assert.equal(c.read(t).running, true)
  const dead = c.read(t + 4000)
  assert.equal(dead.running, false)
  assert.equal(dead.bpm, 128, 'il tempo dell\'ultimo beat serve al pannello')
  assert.equal(dead.beatDetected, false)
})

check('un tempo assurdo (scratch, deck fermato a mano) non entra', () => {
  const c = new ProDjLinkClock()
  const t = play(c, 1, 128, 2)
  c.onBeat({ ...msg(1, 3), bpm: 4 }, t + 100)
  assert.equal(c.read(t + 100).bpm, 128)
  c.onBeat({ ...msg(1, 3), bpm: 0 }, t + 100)
  assert.equal(c.read(t + 100).bpm, 128)
})

check('i lettori annunciati compaiono nell\'elenco; reset dimentica tutto', () => {
  const c = new ProDjLinkClock()
  c.setDevices([{ device: 1, name: 'CDJ-3000' }, { device: 2, name: 'CDJ-3000' }])
  assert.equal(c.devices.size, 2)
  const t = play(c, 1, 128, 2)
  assert.equal(c.read(t).running, true)
  c.reset()
  assert.equal(c.seen, false)
  assert.equal(c.devices.size, 0)
  assert.equal(c.read(t).running, false)
  assert.equal(c.sourceLabel, '')
})

// ---- who we listen to (no authentication in the protocol: the fence is the wire) ----

const ETH = { address: '169.254.20.7', netmask: '255.255.0.0', mac: '00:e0:36:00:00:01' }
const WIFI = { address: '192.168.1.50', netmask: '255.255.255.0', mac: '00:e0:36:00:00:02' }
const ALL = [WIFI, ETH]

check('il primo lettore porta sull\'interfaccia della sua sottorete', () => {
  assert.equal(ifaceForAnnounce(WIFI, ALL, '169.254.20.11', '169.254.20.11', 0), ETH)
  assert.equal(ifaceForAnnounce(null, ALL, '169.254.20.11', '169.254.20.11', 0), ETH)
  assert.equal(ifaceForAnnounce(ETH, ALL, '169.254.20.11', '169.254.20.11', 3), ETH)
})

check('keep-alive rifiutato: IP dichiarato diverso dal mittente, o sottorete che non e\' nostra', () => {
  assert.equal(ifaceForAnnounce(ETH, ALL, '169.254.20.11', '169.254.20.99', 0), null, 'dichiara l\'IP di un altro')
  assert.equal(ifaceForAnnounce(ETH, ALL, '10.9.9.9', '10.9.9.9', 0), null, 'non e\' su nessuna nostra rete')
  assert.equal(ifaceForAnnounce(null, [], '169.254.20.11', '169.254.20.11', 0), null)
})

check('con lettori vivi su una rete, un keep-alive dall\'altra non sposta l\'interfaccia', () => {
  assert.equal(ifaceForAnnounce(ETH, ALL, '192.168.1.66', '192.168.1.66', 2), null)
  // senza lettori si', e' cosi' che si trova la rete dei CDJ
  assert.equal(ifaceForAnnounce(ETH, ALL, '192.168.1.66', '192.168.1.66', 0), WIFI)
})

check('battiti e stato solo da un lettore annunciato, e dal suo indirizzo', () => {
  const devices = new Map([[1, { name: 'CDJ-3000', ip: '169.254.20.11', seen: 0 }]])
  assert.ok(fromAnnounced(devices, 1, '169.254.20.11'))
  assert.ok(!fromAnnounced(devices, 1, '169.254.20.99'), 'numero giusto, host sbagliato')
  assert.ok(!fromAnnounced(devices, 2, '169.254.20.11'), 'lettore mai annunciato')
  assert.ok(!fromAnnounced(new Map(), 1, '169.254.20.11'))
})

check('il nostro indirizzo cambia sulla stessa rete: il keep-alive porta quello nuovo', () => {
  const renewed = { ...ETH, address: '169.254.77.3' }
  assert.equal(refreshIface(ETH, [WIFI, renewed], 2), renewed)
  assert.equal(refreshIface(ETH, ALL, 2), ETH)
  assert.equal(refreshIface(null, ALL, 0), WIFI, 'all\'avvio la prima interfaccia vera')
  assert.equal(refreshIface(null, [], 0), null)
})

check('rete dei lettori sparita: resta finche\' ci sono lettori in elenco, poi si riparte dalla prima', () => {
  assert.equal(refreshIface(ETH, [WIFI], 2), ETH)
  assert.equal(refreshIface(ETH, [WIFI], 0), WIFI)
  assert.equal(refreshIface(ETH, [], 0), null)
})

check('un lettore sul cavo (169.254) scalza chi si annuncia dalla wifi, un numero virtuale no', () => {
  assert.equal(ifaceForAnnounce(WIFI, ALL, '169.254.20.11', '169.254.20.11', 1), ETH)
  assert.equal(ifaceForAnnounce(WIFI, ALL, '169.254.20.11', '169.254.20.11', 1, false), null)
})

// ---- the listener itself, on fake sockets ----

const net = { sockets: {}, sent: [], ipc: {}, connect: () => { throw new Error('nessuno doveva collegarsi') } }
globalThis.__net = net
const listener = await build({
  entryPoints: [join(REPO, 'src/main/prodjlink.ts')], bundle: true, format: 'esm', write: false, platform: 'node',
  plugins: [{ name: 'fake-net', setup(b) {
    b.onResolve({ filter: /^(electron|dgram|os|net)$/ }, a => ({ path: a.path, namespace: 'stub' }))
    b.onLoad({ filter: /.*/, namespace: 'stub' }, a => ({ contents: {
      electron: 'export const app = { on() {} }, ipcMain = { on: (n, f) => { __net.ipc[n] = f } }',
      dgram: `export const createSocket = () => { const s = { on(n, f) { s[n] = f }, bind(p) { __net.sockets[p] = s }, send() {}, close() {}, setBroadcast() {} }; return s }`,
      net: 'export const connect = o => __net.connect(o)',
      os: `export const networkInterfaces = () => ({ all: ${JSON.stringify(ALL.map(i => ({ ...i, family: 'IPv4', internal: false })))} })`,
    }[a.path] }))
  } }],
})
const { setupProDjLink } = await import('data:text/javascript;base64,' + Buffer.from(listener.outputFiles[0].text).toString('base64'))
setupProDjLink({ isDestroyed: () => false, webContents: { isDestroyed: () => false, send: (ch, v) => net.sent.push([ch, v]) } })
const got = ch => net.sent.filter(([c]) => c === ch).map(([, v]) => v)
/** A fresh session: `fn` gets hear(port, packet, from). The module's own log lines are muted. */
const session = fn => {
  const log = console.log
  console.log = () => {}
  net.sent.length = 0
  net.ipc['prolink:enable'](null, true)
  try { fn((p, pkt, from) => net.sockets[p].message(pkt, { address: from })) } finally { net.ipc['prolink:enable'](null, false); console.log = log }
}
const hello = (device, ip) => buildKeepAlive({ device, name: `X${device}`, mac: [0, 0, 0, 0, 0, 1], ip: ip.split('.').map(Number) })

check('un\'altra copia dell\'app, o un finto lettore, sulla wifi non blocca i CDJ sul cavo', () => {
  for (const first of [8, 2]) session(hear => {
    hear(50000, hello(first, '192.168.1.60'), '192.168.1.60')
    hear(50000, hello(1, '169.254.20.11'), '169.254.20.11')
    hear(50001, beatPacket({ device: 1 }), '169.254.20.11')
    assert.equal(got('prolink:beat').length, 1, `CDJ #1 sordo dopo l'annuncio di #${first}`)
  })
})

check('i battiti del mixer (#33) non escono, il mixer resta in elenco', () => session(hear => {
  hear(50000, hello(33, '169.254.20.33'), '169.254.20.33')
  hear(50000, hello(1, '169.254.20.11'), '169.254.20.11')
  hear(50001, beatPacket({ device: 33, name: 'DJM-900NXS2' }), '169.254.20.33')
  assert.equal(got('prolink:beat').length, 0)
  hear(50001, beatPacket({ device: 1 }), '169.254.20.11')
  assert.equal(got('prolink:beat').length, 1)
  assert.deepEqual(got('prolink:devices').at(-1).map(d => d.device), [33, 1])
}))

check('un brano caricato su un lettore fermo non e\' un cambio: conta al Play, una volta', () => session(hear => {
  const FROM = '169.254.20.11', status = (flags, trackId) => hear(50002, statusPacket({ flags, trackId }), FROM)
  hear(50000, hello(1, FROM), FROM)
  for (const id of [10, 11, 12]) status(0x20, id)
  assert.equal(got('prolink:track').length, 0)
  status(0x60, 12); status(0x20, 12); status(0x60, 12)
  assert.deepEqual(got('prolink:track').map(t => t.trackId), [12])
  status(0x60, 13)
  assert.deepEqual(got('prolink:track').map(t => t.trackId), [12, 13])
}))

// ---- title and artist: a player with a real dbserver, on localhost ----

const num = (v, size = 4) => { const b = Buffer.alloc(1 + size); b[0] = { 1: 0x0f, 2: 0x10, 4: 0x11 }[size]; b.writeUIntBE(v, 1, size); return b }
const text = t => { const s = Buffer.from(t + '\0', 'utf16le').swap16(), n = Buffer.alloc(5); n[0] = 0x26; n.writeUInt32BE(s.length / 2, 1); return Buffer.concat([n, s]) }
/** A dbserver message as the player writes it; written here apart from the module's own builder. */
const dbMsg = (txid, type, ...args) => Buffer.concat([
  num(0x872349ae), num(txid), num(type, 2), num(args.length, 1),
  hex('14 0000000c'), Buffer.from(Array.from({ length: 12 }, (_, i) => i < args.length ? (typeof args[i] === 'string' ? 2 : 6) : 0)),
  ...args.map(a => typeof a === 'string' ? text(a) : num(a)),
])
const item = (kind, label) => dbMsg(2, 0x4101, 0, 0, label.length * 2 + 2, label, 2, '', kind, 0, 0, 0, 0, 0)

check('i messaggi al dbserver hanno i byte dell\'analisi dysentery', () => {
  assert.equal(DB_PORT_QUERY.toString('hex'), '0000000f' + Buffer.from('RemoteDBServer').toString('hex') + '00')
  assert.equal(buildDbMessage(0xfffffffe, 0, 2).toString('hex'), '11872349ae11fffffffe1000000f01140000000c0600000000000000000000001100000002')
  assert.deepEqual(buildDbMessage(1, 0x2002, 0x02010301, 99), dbMsg(1, 0x2002, 0x02010301, 99))
})

check('messaggio del dbserver: intero si legge, troncato aspetta, malformato e\' un errore', () => {
  // the high bytes of the item type are what a CDJ-3000 adds
  const m = item(0x01000004, 'Ünder ▲')
  const got = parseDbMessage(Buffer.concat([m, hex('11 87')]))
  assert.equal(got.size, m.length)
  assert.equal(got.args[3], 'Ünder ▲\0')
  for (let n = 0; n < m.length; n++) assert.equal(parseDbMessage(m.subarray(0, n)), null, `troncato a ${n}`)
  assert.throws(() => parseDbMessage(hex('11 00000000 11 00000001')), 'magic')
  assert.throws(() => parseDbMessage(hex('99')), 'tipo di campo sconosciuto')
  const huge = Buffer.from(dbMsg(1, 0x4101, 'x')); huge.writeUInt32BE(0x7fffffff, 33)
  assert.throws(() => parseDbMessage(huge), 'una stringa da 4 GB non si aspetta: si chiude')
  const many = Buffer.from(dbMsg(1, 0x4000)); many[14] = 200
  assert.throws(() => parseDbMessage(many), '200 argomenti')
})

check('con che numero si chiede: 1-4, presente, diverso dal lettore, non collegato a lui', () => {
  const old = device => ({ device, name: 'CDJ-2000nexus', ip: '' })
  assert.equal(askingNumber(old(1), [{ device: 1, source: 1 }]), 0, 'un solo CDJ: nessun numero')
  assert.equal(askingNumber(old(1), [{ device: 1, source: 1 }, { device: 2, source: 1 }, { device: 3, source: 3 }]), 3)
  assert.equal(askingNumber(old(1), [{ device: 5, source: 5 }]), 0)
  assert.equal(askingNumber({ device: 1, name: 'CDJ-3000', ip: '' }, []), 1, 'il CDJ-3000 risponde anche da solo')
})

const TRACK = [dbMsg(2, 0x4001, 1, 0), item(4, 'Acid Rain'), item(7, 'Tizio\nCaio'), item(2, 'Album'), dbMsg(2, 0x4201)]
/** `answer(type, socket)`: what the player does with each request. Collects them in `asked`. */
async function player(answer, run) {
  const asked = [], live = new Set()
  const server = onData => new Promise(res => {
    const s = createServer(c => { live.add(c); c.on('close', () => live.delete(c)); c.on('error', () => {}); onData(c) })
    s.listen(0, '127.0.0.1', () => res(s))
  })
  const db = await server(c => {
    let buf = Buffer.alloc(0), greeted = false
    c.on('data', d => {
      buf = Buffer.concat([buf, d])
      if (!greeted && buf.length >= 5) { greeted = true; c.write(buf.subarray(0, 5)); buf = buf.subarray(5) }
      for (let m; greeted && (m = parseDbMessage(buf)); buf = buf.subarray(m.size)) { asked.push(m); answer(m.type, c) }
    })
  })
  const query = await server(c => c.once('data', d => {
    assert.deepEqual(d, DB_PORT_QUERY)
    const p = Buffer.alloc(2); p.writeUInt16BE(db.address().port); c.write(p.subarray(0, 1)); setTimeout(() => c.write(p.subarray(1)), 5)
  }))
  net.connect = o => connect({ ...o, host: '127.0.0.1', port: o.port === 12523 ? query.address().port : o.port })
  const log = console.log; console.log = () => {}
  net.sent.length = 0
  net.ipc['prolink:enable'](null, true)
  const A = '169.254.20.11', B = '169.254.20.12', hear = (p, pkt, from) => net.sockets[p].message(pkt, { address: from })
  const until = async (ok, what) => { for (let i = 0; !ok(); i++) { assert.ok(i < 400, `mai arrivato: ${what}`); await new Promise(r => setTimeout(r, 10)) } }
  try {
    hear(50000, hello(1, A), A); hear(50000, hello(2, B), B)
    hear(50002, statusPacket({ device: 2, flags: 0, source: 2 }), B)
    await run({ asked, live, until, play: trackId => hear(50002, statusPacket({ trackId, source: 1 }), A), beat: () => hear(50001, beatPacket({ device: 1 }), A) })
  } finally {
    net.ipc['prolink:enable'](null, false)
    await until(() => live.size === 0, 'chiusura dei collegamenti allo spegnimento')
    console.log = log; db.close(); query.close()
  }
}
const good = (type, c) => {
  if (type === 0) c.write(dbMsg(0xfffffffe, 0x4000, 0, 1))
  if (type === 0x2002) c.write(dbMsg(1, 0x4000, 0x2002, 3))
  // split where it hurts: mid message, several messages per read
  if (type === 0x3000) { const all = Buffer.concat(TRACK); c.write(all.subarray(0, 70)); setTimeout(() => c.write(all.subarray(70)), 10) }
}
const checkAsync = async (name, fn) => { await fn(); checks++; console.log('  ok', name) }

await checkAsync('titolo e artista arrivano dal dbserver, chiesti una volta col numero dell\'altro lettore', () => player(good, async p => {
  p.play(77)
  assert.deepEqual(got('prolink:track'), [{ device: 1, trackId: 77, master: true }], 'il cambio brano non aspetta il titolo')
  await p.until(() => got('prolink:track').length === 2, 'titolo')
  assert.deepEqual(got('prolink:track')[1], { device: 1, trackId: 77, master: true, title: 'Acid Rain', artist: 'Tizio Caio' })
  await p.until(() => p.asked.length === 4, 'saluto finale')
  assert.deepEqual(p.asked.map(m => [m.type, m.args]), [
    [0, [2]], [0x2002, [0x02010301, 77]], [0x3000, [0x02010301, 0, 3, 0, 3, 0]], [0x0100, []]])
  p.play(77)
  assert.equal(got('prolink:track').length, 2)
}))

for (const [name, answer] of [
  ['brano sconosciuto al lettore', (t, c) => t === 0 ? good(t, c) : c.write(dbMsg(1, 0x4000, 0x2002, 0xffffffff))],
  ['risposta che non e\' del protocollo', (t, c) => c.write('HTTP/1.1 400 Bad Request\r\n\r\n')],
  ['collegamento caduto a meta\' titolo', (t, c) => t === 0x3000 ? c.end(Buffer.concat(TRACK).subarray(0, 90)) : good(t, c)],
  ['lettore muto', () => {}],
]) await checkAsync(`${name}: niente titolo, i battiti continuano, allo spegnimento non resta un socket`, () => player(answer, async p => {
  p.play(5)
  await p.until(() => p.asked.length > 0, 'domanda')
  await new Promise(r => setTimeout(r, 50))
  p.beat()
  assert.equal(got('prolink:beat').length, 1)
  assert.deepEqual(got('prolink:track'), [{ device: 1, trackId: 5, master: true }])
}))

await checkAsync('caduto il collegamento, il titolo si richiede al keep-alive dopo', () => {
  let falls = 1
  return player((t, c) => t === 0x2002 && falls-- > 0 ? c.destroy() : good(t, c), async p => {
    p.play(6)
    await p.until(() => got('prolink:track').length === 2, 'titolo al secondo tentativo')
    assert.equal(got('prolink:track')[1].title, 'Acid Rain')
  })
})

console.log(`\n${checks} controlli passati`)

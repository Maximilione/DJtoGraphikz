#!/usr/bin/env node
/**
 * StagelinQ with no Denon on the desk: the parsers against bytes captured from
 * a real Prime 4 (published in the tests of github.com/icedream/go-stagelinq,
 * MIT), and the listener against a fake player on real localhost sockets that
 * sends its answers cut in awkward places, malformed, or not at all.
 * A real player is the last test.
 *
 *     node scripts/check-stagelinq.mjs
 */
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import assert from 'node:assert/strict'
import dgram from 'node:dgram'
import { createServer } from 'node:net'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const net = globalThis.__net = { sent: [], ipc: {}, announced: [], udp: null }

/** Discovery on a free port of localhost: 51337 may belong to a program of whoever runs this, and nothing is broadcast. */
net.createSocket = opts => {
  const s = dgram.createSocket(opts), bind = s.bind.bind(s)
  s.bind = (port, _host, cb) => { assert.equal(port, 51337); return bind(0, '127.0.0.1', cb) }
  s.send = (pkt, port, ip, cb) => { net.announced.push({ pkt, port, ip }); setImmediate(() => cb?.()) }
  s.once('close', () => { net.udp = null })
  return net.udp = s
}

async function load(entry, platform = 'node') {
  const out = await build({
    entryPoints: [join(REPO, entry)], bundle: true, format: 'esm', write: false, platform,
    plugins: [{ name: 'fake-net', setup(b) {
      b.onResolve({ filter: /^(electron|dgram|os)$/ }, a => ({ path: a.path, namespace: 'stub' }))
      b.onLoad({ filter: /.*/, namespace: 'stub' }, a => ({ contents: {
        electron: `export const app = { on() {}, getVersion: () => '1.2.3' }, ipcMain = { on: (n, f) => { __net.ipc[n] = f } }`,
        dgram: 'export const createSocket = o => __net.createSocket(o)',
        os: `export const networkInterfaces = () => ({ lo: [{ family: 'IPv4', internal: false, address: '127.0.0.1', netmask: '255.0.0.0', mac: '00:e0:36:00:00:01' }] })`,
      }[a.path] }))
    } }],
  })
  return import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))
}
const P = await load('src/main/stagelinq-packets.ts')
const { setupStagelinq } = await load('src/main/stagelinq.ts')
const { ProDjLinkClock } = await load('src/engine/audio/ProDjLinkClock.ts', 'neutral')

let checks = 0
const check = async (name, fn) => { await fn(); checks++; console.log('  ok', name) }
const hex = s => Buffer.from(s.replace(/\s+/g, ''), 'hex')

// ---- bytes as a player writes them, apart from the module's own builders ----

const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b }
const str = s => { const b = Buffer.from(s, 'utf16le').swap16(); return Buffer.concat([u32(b.length), b]) }
const framed = (...p) => { const b = Buffer.concat(p); return Buffer.concat([u32(b.length), b]) }
const rawState = (name, json) => framed(Buffer.from('smaa'), u32(0), str(name), str(json))
const state = (name, value) => rawState(name, JSON.stringify(value))
const beats = (...list) => framed(u32(2), Buffer.alloc(8), u32(list.length),
  ...list.map(([beat, bpm]) => { const b = Buffer.alloc(24); b.writeDoubleBE(beat, 0); b.writeDoubleBE(bpm, 16); return b }), Buffer.alloc(8 * list.length))
const u16 = n => { const b = Buffer.alloc(2); b.writeUInt16BE(n); return b }

// ---- captured bytes ----

const PRIME4 = hex(`61697244 f405dc14022347f58b792c8c49335276
  0000000c 007000720069006d00650034
  00000022 0044004900530043004f00560045005200450052005f0048004f005700440059005f
  00000008 004a004300310031 0000000a 0031002e0035002e0032 8403`)
const SERVICE = hex('00000000 523e679da4184d1e83d0c752cfca8ff7 00000010 00530074006100740065004d00610070 e196')
const UPTIME = hex('00000001 00000000000000000000000000000000 f405dc14022347f58b792c8c49335276 000009ed4f310604')
const BEATS = hex(`00000090 00000002 00000673fc6481ac 00000004
  4071d6a30ef9c644 40790fe1e82d23bd 405b800000000000  4071b922536dc520 408061b101767dce 405a400000000000
  0000000000000000 0000000000000000 405e000000000000  0000000000000000 0000000000000000 405e000000000000
  415a309ce016d364 415b5b1c8bd215f2 0000000000000000 0000000000000000`)

await check('annuncio di un Prime 4 vero: nome, programma, porta; troncato o sporco non e\' niente', () => {
  assert.deepEqual(P.parseDiscovery(PRIME4), { token: 'f405dc14022347f58b792c8c49335276', name: 'prime4', action: P.HOWDY, software: 'JC11', port: 0x8403 })
  for (let n = 0; n < PRIME4.length; n++) assert.equal(P.parseDiscovery(PRIME4.subarray(0, n)), null, `troncato a ${n}`)
  const huge = Buffer.from(PRIME4); huge.writeUInt32BE(0xffffffff, 20)
  assert.equal(P.parseDiscovery(huge), null)
  const odd = Buffer.from(PRIME4); odd.writeUInt32BE(11, 20)
  assert.equal(P.parseDiscovery(odd), null)
})

await check('collegamento principale: servizi e uptime, un pezzo alla volta; un tipo ignoto e\' un errore', () => {
  assert.deepEqual(P.parseMain(Buffer.concat([SERVICE, UPTIME])), { size: SERVICE.length, service: 'StateMap', port: 0xe196 })
  assert.deepEqual(P.parseMain(UPTIME), { size: UPTIME.length })
  for (const m of [SERVICE, UPTIME]) for (let n = 0; n < m.length; n++) assert.equal(P.parseMain(m.subarray(0, n)), null)
  assert.throws(() => P.parseMain(hex('00000009' + '00'.repeat(16))))
  const huge = Buffer.from(SERVICE); huge.writeUInt32BE(0x7ffffff0, 20)
  assert.throws(() => P.parseMain(huge))
})

await check('BeatInfo vero: posizione e BPM per deck; contatori assurdi e NaN scartati', () => {
  const { size, body } = P.parseFrame(BEATS)
  assert.equal(size, BEATS.length)
  const d = P.parseBeatInfo(body)
  assert.deepEqual(d.map(x => x.bpm), [110, 105, 120, 120])
  assert.ok(Math.abs(d[0].beat - 285.4148) < 1e-3)
  for (let n = 0; n < 16 + 96; n++) assert.equal(P.parseBeatInfo(body.subarray(0, n)), null)
  const many = Buffer.from(body); many.writeUInt32BE(0xffffffff, 12)
  assert.equal(P.parseBeatInfo(many), null)
  const nan = Buffer.from(body); nan.writeDoubleBE(NaN, 16)
  assert.equal(P.parseBeatInfo(nan), null)
  assert.throws(() => P.parseFrame(hex('7fffffff 00')))
})

await check('StateMap: l\'iscrizione ha i byte della cattura, i valori illeggibili non sono valori', () => {
  assert.equal(P.buildSubscribe('/Client/Preferences/Player').toString('hex'),
    '00000044736d6161000007d200000034002f0043006c00690065006e0074002f0050007200650066006500720065006e006300650073002f0050006c006100790065007200000000')
  const body = m => P.parseFrame(m).body
  assert.deepEqual(P.parseState(body(state('/a', { string: 'x', type: 8 }))), { name: '/a', state: undefined, string: 'x' })
  assert.equal(P.parseState(body(P.buildSubscribe('/a'))), null)
  assert.equal(P.parseState(body(state('/a', null))).string, undefined)
  assert.equal(P.parseState(body(rawState('/a', '{"string":'))), null)
})

// ---- the listener, against a player on localhost ----

const token = Buffer.alloc(16, 5)

const got = ch => net.sent.filter(([c]) => c === ch).map(([, v]) => v)
const wait = ms => new Promise(r => setTimeout(r, ms))
const until = async (ok, what) => { for (let i = 0; !ok(); i++) { assert.ok(i < 800, `mai arrivato: ${what}`); await wait(10) } }
const enable = on => net.ipc['stagelinq:enable'](null, on)
setupStagelinq({ isDestroyed: () => false, webContents: { isDestroyed: () => false, send: (ch, v) => net.sent.push([ch, v]) } })

/** A player: main port, StateMap, BeatInfo. `onMain` replaces its answer to the services request. */
async function player(run, onMain) {
  const live = new Set(), heard = { main: [], StateMap: [], BeatInfo: [] }, at = {}
  const server = (kind, onFirst) => new Promise(res => {
    const s = createServer(c => {
      live.add(c); at[kind] = c
      c.on('close', () => live.delete(c)); c.on('error', () => {})
      c.on('data', d => { heard[kind].push(d); if (heard[kind].length === 1 || kind === 'main') onFirst?.(c) })
    })
    s.listen(0, '127.0.0.1', () => res(s))
  })
  const states = await server('StateMap'), beat = await server('BeatInfo')
  const list = [['StateMap', states], ['Broadcast', states], ['BeatInfo', beat], ['StateMap', states]]
  const services = Buffer.concat([u32(2), token, UPTIME, ...list.flatMap(([n, s]) => [u32(0), token, str(n), u16(s.address().port)])])
  const main = await server('main', onMain ?? (c => { c.write(services.subarray(0, 81)); setTimeout(() => c.write(services.subarray(81)), 5) }))
  const say = (action = P.HOWDY, software = 'JC11', port = main.address().port) => {
    const s = dgram.createSocket('udp4')
    s.send(Buffer.concat([Buffer.from('airD'), token, str('prime4'), str(action), str(software), str('1.5.2'), u16(port)]), net.udp.address().port, '127.0.0.1', () => s.close())
  }
  const log = console.log; console.log = () => {}
  net.sent.length = net.announced.length = 0
  enable(true)
  try {
    await until(() => { try { return !!net.udp.address() } catch { return false } }, 'ascolto UDP')
    await run({ say, live, heard, at, services, up: async () => { say(); await until(() => heard.StateMap.length && heard.BeatInfo.length, 'servizi') } })
  } finally {
    enable(false)
    await until(() => live.size === 0 && net.udp === null, 'chiusura di tutti i socket allo spegnimento')
    console.log = log
    for (const s of [main, states, beat]) s.close()
  }
}

await check('spento non apre niente; acceso si annuncia, spento saluta', async () => {
  assert.equal(net.udp, null)
  enable(false)
  assert.equal(net.udp, null)
  await player(async () => {
    const { pkt, port, ip } = net.announced[0]
    assert.deepEqual([port, ip], [51337, '127.255.255.255'])
    const me = P.parseDiscovery(pkt)
    assert.deepEqual([me.name, me.action, me.software, me.port], ['djtographikz', P.HOWDY, 'DJtoGraphikz', 0])
    assert.ok(parseInt(me.token.slice(0, 2), 16) < 0x80, 'primo bit del token a zero')
  })
  assert.equal(P.parseDiscovery(net.announced.at(-1).pkt).action, P.EXIT)
})

await check('dal lettore al clock: BPM, battito, fase, master, titolo e artista', () => player(async p => {
  await p.up()
  const subs = () => Buffer.concat(p.heard.StateMap).swap16().toString('utf16le')
  await until(() => subs().includes('/Engine/Deck4/Track/TrackNetworkPath'), 'iscrizioni')
  assert.ok(Buffer.concat(p.heard.BeatInfo).subarray(-8).equals(hex('00000004 00000000')), 'avvio del flusso BeatInfo')
  assert.deepEqual(got('prolink:devices').at(-1), [{ device: 1, name: 'prime4' }])

  const S = p.at.StateMap, B = p.at.BeatInfo
  const all = Buffer.concat([
    state('/Engine/Deck2/DeckIsMaster', { state: true }), state('/Engine/Deck1/DeckIsMaster', { state: false }),
    state('/Engine/Deck2/Track/TrackNetworkPath', { string: 'net://x/a.mp3' }), state('/Engine/Deck2/Track/SongName', { string: 'Acid\nRain' }),
    rawState('/Engine/Deck2/PlayState', 'non json'), state('/Engine/Deck1/PlayState', { state: true }), state('/Engine/Deck2/PlayState', { state: true })])
  for (let i = 0; i < all.length; i += 37) { S.write(all.subarray(i, i + 37)); if (i % 5 === 0) await wait(1) }
  await until(() => got('prolink:track').length === 1, 'brano')
  const [t] = got('prolink:track')
  assert.deepEqual([t.device, t.master, t.title, t.artist], [2, true, 'Acid Rain', ''])
  assert.ok(t.trackId > 0)
  S.write(state('/Engine/Deck2/Track/ArtistName', { string: 'Tizio' }))
  await until(() => got('prolink:track').length === 2, 'artista')
  assert.equal(got('prolink:track')[1].trackId, t.trackId, 'l\'artista in ritardo non e\' un altro brano')

  B.write(Buffer.concat([beats([7.9, 128], [9.9, 140]), beats([7.95, 128], [9.95, 140]), beats([8.0, 128], [10.25, 140]), beats([8.1, 128], [10.4, 140])]))
  await until(() => got('prolink:beat').length === 2, 'battiti')
  const [a, b] = got('prolink:beat')
  assert.deepEqual([a.device, a.bpm, a.beatInBar, a.master, a.lateMs], [1, 128, 1, false, 0])
  assert.deepEqual([b.device, b.bpm, b.beatInBar, b.master], [2, 140, 3, true])
  const clock = new ProDjLinkClock()
  for (const m of [a, b]) clock.onBeat(m, 1000 - m.lateMs)
  const s = clock.read(1000)
  assert.equal(s.bpm, 140)
  assert.ok(Math.abs(s.beatPhase - 0.25) < 1e-6 && Math.abs(s.barPhase - 2.25 / 4) < 1e-6, `fase ${s.beatPhase} ${s.barPhase}`)
  clock.setTrack(got('prolink:track')[1])
  assert.equal(clock.trackLabel, 'Acid Rain — Tizio')

  // the other deck takes over with a new track: one more event, another id
  S.write(Buffer.concat([state('/Engine/Deck1/Track/TrackNetworkPath', { string: 'net://x/b.mp3' }),
    state('/Engine/Deck2/DeckIsMaster', { state: false }), state('/Client/Deck1/DeckIsMaster', { state: true })]))
  await until(() => got('prolink:track').length === 3, 'cambio brano')
  assert.notEqual(got('prolink:track')[2].trackId, t.trackId)
}))

await check('un deck fermo che si sposta non batte', () => player(async p => {
  await p.up()
  p.at.StateMap.write(state('/Engine/Deck1/PlayState', { state: false }))
  await wait(30)
  p.at.BeatInfo.write(Buffer.concat([beats([1, 128], [1, 128]), beats([5, 128], [2, 128])]))
  await until(() => got('prolink:beat').length, 'battito del deck 2')
  assert.deepEqual(got('prolink:beat').map(b => b.device), [2])
}))

await check('mixer, analizzatore, porta 0 e noi stessi: nessun collegamento', () => player(async p => {
  p.say(P.HOWDY, 'JM08'); p.say(P.HOWDY, 'OfflineAnalyzer'); p.say(P.HOWDY, 'JC11', 0); p.say(P.EXIT)
  await wait(80)
  assert.equal(p.heard.main.length, 0)
  assert.equal(got('prolink:devices').length, 0)
}))

for (const [name, breakIt] of [
  ['StateMap caduto', p => p.at.StateMap.destroy()],
  ['collegamento principale chiuso', p => p.at.main.end()],
  ['BeatInfo che manda una lunghezza assurda', p => p.at.BeatInfo.write(hex('7fffffff 00000002'))],
]) await check(`${name}: il lettore esce dall'elenco e si riprende all'annuncio dopo`, () => player(async p => {
  await p.up()
  breakIt(p)
  await until(() => got('prolink:devices').at(-1)?.length === 0, 'lettore scollegato')
  await until(() => p.live.size === 0, 'chiusura degli altri suoi socket')
  const before = p.heard.main.length
  p.say()
  await wait(60)
  assert.equal(p.heard.main.length, before, 'non insiste subito')
  await until(() => { if (p.heard.main.length === before) p.say(); return p.heard.main.length > before }, 'nuovo collegamento')
  await until(() => got('prolink:devices').at(-1)?.length === 1, 'di nuovo in elenco')
}))

await check('il lettore che saluta esce subito', () => player(async p => {
  await p.up()
  p.say(P.EXIT)
  await until(() => got('prolink:devices').at(-1)?.length === 0, 'uscita')
}))

await check('risposta che non e\' StagelinQ, o silenzio dopo il collegamento: nessun errore esce', async () => {
  for (const answer of [c => c.write('HTTP/1.1 400 Bad Request\r\n\r\n'), () => {}]) await player(async p => {
    p.say()
    await until(() => p.heard.main.length, 'richiesta dei servizi')
    await until(() => got('prolink:devices').at(-1)?.length === 0, 'abbandono')
  }, answer)
})

console.log(`\n${checks} controlli passati`)

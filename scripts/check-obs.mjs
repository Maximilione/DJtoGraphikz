#!/usr/bin/env node
/**
 * OBS / browser output feed (I2): what leaves main over SSE must come back in
 * the browser as the very same IPC arguments — the spectrum included, byte for
 * byte, or the projector in OBS shows a frozen analyser — and the token must
 * be read exactly where the page and its scripts can put it.
 *
 *     node scripts/check-obs.mjs
 */
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import http from 'node:http'
import net from 'node:net'
import { tmpdir } from 'node:os'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const out = await build({ entryPoints: [join(REPO, 'src/shared/obsWire.ts')], bundle: true, format: 'esm', write: false, platform: 'neutral' })
const { encodeEvent, decodeEvent, tokenFromRequest, feedStalled, FEED_STALL_MS, FEED_HARD_BACKLOG } = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))

let checks = 0
const check = async (name, fn) => { await fn(); checks++; console.log('  ok', name) }

/** what a browser's EventSource makes of a frame */
function parseFrame(frame) {
  assert.ok(frame.endsWith('\n\n'), 'frame ends with a blank line')
  const lines = frame.slice(0, -2).split('\n')
  const event = lines.find(l => l.startsWith('event: ')).slice(7)
  const data = lines.filter(l => l.startsWith('data: ')).map(l => l.slice(6)).join('\n')
  assert.equal(lines.length, 2, 'one event line, one data line — no stray newlines in the payload')
  return { event, data }
}

console.log('check-obs')

await check('audio: 2048 spectrum bytes round-trip, numbers untouched', () => {
  const spectrum = new Uint8Array(512 * 4).map((_, i) => (i * 37) & 255)
  const audio = { bass: 0.42, mid: 0.1, high: 0.9, energy: 0.5, beatPulse: 1, bpm: 136.5, beatDetected: true, beatClock: 1234.5, spectrum }
  const frame = encodeEvent('audio:data', [audio])
  const { event, data } = parseFrame(frame)
  assert.equal(event, 'audio:data')
  const [back] = decodeEvent(data)
  assert.ok(back.spectrum instanceof Uint8Array, 'spectrum is a Uint8Array again, so Engine.setAudioData accepts it')
  assert.deepEqual([...back.spectrum], [...spectrum])
  assert.deepEqual({ ...back, spectrum: undefined }, { ...audio, spectrum: undefined })
  assert.ok(frame.length < 4096, `a frame stays small at 30/s (${frame.length} B)`)
})

await check('state: a snapshot with nested objects and strings with newlines survives', () => {
  const state = { effect: 'tunnel', effectParams: { a: 1, b: [1, 2, 3] }, customShader: 'void main() {\n  gl_FragColor = vec4(1.0);\n}', keystone: null }
  const { event, data } = parseFrame(encodeEvent('engine:state-update', [state]))
  assert.equal(event, 'engine:state-update')
  assert.deepEqual(decodeEvent(data), [state])
})

await check('multi-arg channels keep their arity (overlay:update id, updates / resolution w, h)', () => {
  assert.deepEqual(decodeEvent(parseFrame(encodeEvent('overlay:update', ['ov_1', { opacity: 0.5 }])).data), ['ov_1', { opacity: 0.5 }])
  assert.deepEqual(decodeEvent(parseFrame(encodeEvent('output:set-resolution', [1920, 1080])).data), [1920, 1080])
})

await check('a channel name cannot break the framing', () => {
  assert.throws(() => encodeEvent('x\ndata: evil', []))
})

await check('garbage data decodes to no args, not to a throw in the render loop listener', () => {
  assert.deepEqual(decodeEvent('{"not":"an array"}'), [])
})

await check('token: query string wins, cookie is the fallback for /assets, nothing else counts', () => {
  assert.equal(tokenFromRequest('/output?token=abc123'), 'abc123')
  assert.equal(tokenFromRequest('/events?feed=x&token=abc123', 'djg-out=zzz'), 'abc123')
  assert.equal(tokenFromRequest('/assets/output-x.js', 'other=1; djg-out=abc123; more=2'), 'abc123')
  assert.equal(tokenFromRequest('/assets/output-x.js', 'notdjg-out=abc123'), '')
  assert.equal(tokenFromRequest('/assets/output-x.js'), '')
  assert.equal(tokenFromRequest('/output?token='), '')
})

// ---- back-pressure: who gets dropped from the feed ----

await check('feed: un primo stato da 3 MiB non e\' uno stallo finche\' il client legge', () => {
  const mark = { drained: 0, at: 0 }
  const total = 3 << 20
  // 33 ms dopo il replay: tutto ancora in coda. La regola vecchia (> 1 MiB) chiudeva qui.
  assert.equal(feedStalled(mark, 0, total, 33), false)
  // un client lento, 64 kB ogni 100 ms: 4,8 s per svuotare, mai fermo
  let now = 33
  for (let got = 0; got < total; got += 64 << 10) { now += 100; assert.equal(feedStalled(mark, got, total - got, now), false) }
  assert.ok(now > 4000)
})

await check('feed: chi non legge piu\' viene chiuso dopo lo stallo, non prima', () => {
  const mark = { drained: 0, at: 1000 }
  assert.equal(feedStalled(mark, 500, 200_000, 1000), false)   // ha letto 500 byte, poi basta
  assert.equal(feedStalled(mark, 500, 200_000, 1000 + FEED_STALL_MS), false)
  assert.equal(feedStalled(mark, 500, 900_000, 1001 + FEED_STALL_MS), true)
  // l'overhead del chunked fa scendere di poco "drained" a ogni scrittura: non e' un progresso
  const m2 = { drained: 0, at: 0 }
  feedStalled(m2, 1000, 0, 0)
  for (let i = 1; i <= 200; i++) feedStalled(m2, 1000 - i * 8, i * 3000, i * 33)
  assert.equal(feedStalled(m2, -1000, 700_000, FEED_STALL_MS + 1), true)
})

await check('feed: coda vuota azzera il conto; oltre il tetto di memoria si chiude comunque', () => {
  const mark = { drained: 0, at: 0 }
  assert.equal(feedStalled(mark, 10, 0, 60_000), false)   // fermo da un minuto ma senza coda: e' solo silenzio
  assert.equal(mark.at, 60_000)
  assert.equal(feedStalled(mark, 10, FEED_HARD_BACKLOG + 1, 60_001), true)
})

// ---- the address pasted in OBS across restarts of the app ----
const dir = realpathSync(mkdtempSync(join(tmpdir(), 'djg-obs-')))   // require.cache is keyed on the real path
process.on('exit', () => rmSync(dir, { recursive: true, force: true }))
const bundle = join(dir, 'remote-server.cjs')
await build({
  entryPoints: [join(REPO, 'src/main/remote-server.ts')], bundle: true, format: 'cjs', platform: 'node', outfile: bundle, logLevel: 'silent',
  plugins: [{ name: 'electron-stub', setup(b) {
    b.onResolve({ filter: /\?raw$/ }, a => ({ path: join(a.resolveDir, a.path.slice(0, -4)), namespace: 'raw' }))
    b.onLoad({ filter: /.*/, namespace: 'raw' }, a => ({ contents: readFileSync(a.path, 'utf8'), loader: 'text' }))
    b.onResolve({ filter: /^electron$/ }, () => ({ path: 'electron', namespace: 'stub' }))
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'module.exports = globalThis.__electron' }))
  } }],
})
const require = createRequire(import.meta.url)
const file = join(dir, 'obs-token')
/** The app starting again: a fresh module over the same userData. Gives its token, its reset and what it logged */
async function start(replayOutput) {
  const handle = {}, log = []
  globalThis.__electron = { app: { getVersion: () => 't', getPath: () => dir }, ipcMain: { on() {}, handle: (ch, f) => { handle[ch] = f } } }
  delete require.cache[bundle]
  const real = { log: console.log, warn: console.warn }
  console.log = console.warn = (...a) => log.push(a.join(' '))
  let publish
  try { const m = require(bundle); publish = m.publishOutput; m.setupRemoteServer({ webContents: { send() {} } }, replayOutput); await new Promise(r => setTimeout(r, 200)) }
  finally { Object.assign(console, real) }
  const token = u => new URL(u).searchParams.get('token')
  const reset = () => { console.warn = (...a) => log.push(a.join(' ')); try { return token(handle['remote:reset']().obsUrl) } finally { console.warn = real.warn } }
  return { url: handle['remote:info']().obsUrl, token: token(handle['remote:info']().obsUrl), reset, log, publish }
}

await check('indirizzo OBS: lo stesso dopo un riavvio, diverso dopo Nuovo codice, file 0600, mai nel log', async () => {
  const a = await start()
  assert.match(a.token, /^[0-9a-f]{48}$/)
  if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600)
  const b = await start()
  assert.equal(b.token, a.token, 'dopo il riavvio OBS resta collegato')
  // /events, not /output: the page itself is not built here
  const ev = t => fetch(new URL('/events?token=' + t, b.url.replace(/\/\/[^:]+/, '//127.0.0.1')), { signal: AbortSignal.timeout(2000) }).then(async r => { await r.body?.cancel(); return r.status })
  assert.equal(await ev(a.token), 200)
  const next = b.reset()
  assert.notEqual(next, a.token)
  assert.equal(await ev(a.token), 401, 'il vecchio indirizzo non vale piu\'')
  const c = await start()
  assert.equal(c.token, next)
  assert.ok(![...a.log, ...b.log, ...c.log].some(l => /[0-9a-f]{48}/.test(l)), 'token nel log')
})

await check('indirizzo OBS: file rovinato rifatto; scrittura fallita non ferma nulla e il token revocato non torna', async () => {
  writeFileSync(file, 'x'.repeat(48))
  const a = await start()
  assert.match(a.token, /^[0-9a-f]{48}$/)
  assert.equal(readFileSync(file, 'utf8'), a.token)
  if (process.platform !== 'win32' && process.getuid() !== 0) {
    chmodSync(file, 0o400)
    const next = a.reset()
    assert.ok(!existsSync(file), 'il token revocato e\' rimasto sul disco')
    assert.ok(!a.log.some(l => l.includes(next)))
  }
  rmSync(file, { force: true }); mkdirSync(file)   // unreadable, unwritable, undeletable
  const b = await start()
  assert.match(b.token, /^[0-9a-f]{48}$/)
  assert.match(b.reset(), /^[0-9a-f]{48}$/)
})

// ---- the feed of the real server, with a reader as slow as a venue wifi ----
let replay = []
const srv = await start(send => { for (const r of replay) send(...r) })
const sleep = ms => new Promise(r => setTimeout(r, ms))
const audio = () => srv.publish('audio:data', { bass: 1, spectrum: new Uint8Array(2048) })

/** A browser on the feed: takes `rate` bytes a second (0 = all), reconnects when closed, keeps what arrived */
function listen(rate = 0) {
  const c = { conns: 0, received: 0, frames: [], done: false }
  const connect = () => {
    if (c.done) return
    c.conns++
    const parts = []
    c.req = http.get(srv.url.replace(/\/\/[^:]+/, '//127.0.0.1').replace('/output', '/events'), r => {
      r.on('data', d => {
        c.received += d.length; parts.push(d)
        if (d.includes('\n\n')) {
          const all = Buffer.concat(parts).toString(), end = all.lastIndexOf('\n\n') + 2
          parts.length = 0; parts.push(Buffer.from(all.slice(end)))
          for (const f of all.slice(0, end).split(/(?<=\n\n)/)) if (f.startsWith('event: ')) { const { event, data } = parseFrame(f); c.frames.push({ event, args: decodeEvent(data) }) }
        }
        if (rate) { r.pause(); setTimeout(() => r.resume(), d.length / rate * 1000) }
      })
      r.on('close', () => setTimeout(connect, 100))
      r.on('error', () => {})
    }).on('error', () => {})
  }
  connect()
  c.stop = () => { c.done = true; c.req.destroy() }
  c.of = event => c.frames.filter(f => f.event === event)
  return c
}
/** 30 audio frames a second until `ok`, or `ms` */
async function until(ok, ms) {
  const t = setInterval(audio, 33), end = Date.now() + ms
  while (!ok() && Date.now() < end) await sleep(20)
  clearInterval(t)
}
const MB = 1 << 20

await check('feed: primo stato da 3 MiB a un lettore lento: una connessione, stato intero, un overlay mandato intanto arriva dopo', async () => {
  replay = [['engine:state-update', { big: 'x'.repeat(3 * MB) }]]
  const c = listen(3 * MB)
  await sleep(100)
  srv.publish('overlay:add', { id: 'live' })
  await until(() => c.of('overlay:add').length && c.of('audio:data').length > 3, 5000)
  c.stop()
  assert.equal(c.conns, 1, 'nessuna riconnessione')
  assert.equal(c.of('engine:state-update')[0]?.args[0].big.length, 3 * MB)
  assert.deepEqual(c.of('overlay:add').map(f => f.args[0].id), ['live'])
  assert.ok(c.frames.indexOf(c.of('overlay:add')[0]) > c.frames.indexOf(c.of('engine:state-update')[0]))
  assert.ok(c.of('audio:data').length > 3, 'finito il primo stato, l\'audio riprende')
})

await check('feed: un overlay che impiega piu\' dello stallo a passare non fa chiudere chi sta scaricando', async () => {
  replay = [['overlay:add', { id: 'gif', dataUrl: 'x'.repeat(12 * MB) }]]
  const c = listen(1.6 * MB), t0 = Date.now()
  await until(() => c.of('overlay:add').length, 15_000)
  c.stop()
  assert.equal(c.conns, 1, `chiuso con ${c.received >> 10} kB ricevuti`)
  assert.equal(c.of('overlay:add')[0]?.args[0].dataUrl.length, 12 * MB)
  assert.ok(Date.now() - t0 > FEED_STALL_MS, 'la prova dura piu\' dello stallo')
})

await check('feed: BLACK premuto mentre passa un overlay grande arriva a coda svuotata, e vince l\'ultimo stato', async () => {
  replay = []
  const c = listen(8 * MB)
  await sleep(100)
  srv.publish('overlay:add', { id: 'gif', dataUrl: 'x'.repeat(8 * MB) })
  srv.publish('engine:state-update', { blackout: false, n: 1 })
  srv.publish('engine:state-update', { blackout: true, n: 2 })
  await until(() => c.of('engine:state-update').length, 5000)
  assert.deepEqual(c.of('engine:state-update').map(f => f.args[0].n), [2])
  // a state with the images is never skipped, and the one skipped before it must not come after
  srv.publish('overlay:add', { id: 'gif2', dataUrl: 'x'.repeat(4 * MB) })
  srv.publish('engine:state-update', { n: 3 })
  srv.publish('engine:state-update', { n: 4, customImages: { a: 'x' } })
  await until(() => c.of('engine:state-update').length > 1, 5000)
  await sleep(200)
  c.stop()
  assert.deepEqual(c.of('engine:state-update').map(f => f.args[0].n), [2, 4])
})

await check('feed: replay oltre il tetto di memoria: una connessione, tutti gli overlay in ordine', async () => {
  replay = ['a', 'b', 'c'].map(id => ['overlay:add', { id, dataUrl: 'x'.repeat(12 * MB) }])
  const c = listen()
  await until(() => c.of('overlay:add').length === 3, 10_000)
  c.stop()
  assert.equal(c.conns, 1)
  assert.deepEqual(c.of('overlay:add').map(f => f.args[0].id), ['a', 'b', 'c'])
})

await check('feed: chi smette davvero di leggere viene chiuso', async () => {
  replay = [['overlay:add', { id: 'gif', dataUrl: 'x'.repeat(12 * MB) }]]
  const c = listen(1)   // one chunk, then nothing
  let closed = false
  const warn = console.warn; console.warn = m => { closed ||= /client fermo/.test(m) }
  await until(() => closed, FEED_STALL_MS + 3000)
  console.warn = warn; c.stop()
  assert.ok(closed)
})

await check('feed: nessun percorso di questo computer, ne\' dal replay ne\' dal vivo; immagini e look restano', async () => {
  const P = '/Users/nome/Clienti/'
  const state = {
    activeEffect: '__custom__', customShader: 'void main(){}', customImages: { tex: 'data:image/png;base64,AA' }, customImagePaths: { tex: P + 'a.png' },
    meshModel: { name: 'm.glb', path: P + 'm.glb' }, imgbeatImages: [{ name: 'b.png', path: P + 'b.png' }],
    videoDeck: { enabled: true, clip: 0, clips: [{ name: 'c.mp4', path: P + 'c.mp4', bpm: 128 }, { name: 'seq', path: P + 'seq', bpm: 128, fps: 30, frames: [P + 'seq/1.png'] }] },
  }
  const overlays = [
    { id: 'i', name: 'i.png', dataUrl: 'data:image/png;base64,BB' },
    { id: 'v', name: 'v.mp4', dataUrl: '', source: { kind: 'video', path: P + 'v.mp4' } },
    { id: 's', name: 's', dataUrl: '', source: { kind: 'sequence', paths: [P + 's/1.png'], fps: 30, beats: 4 } },
    { id: 't', name: 't', dataUrl: '', source: { kind: 'text', text: 'CIAO' } },
  ]
  const before = JSON.stringify([state, overlays])
  replay = [['engine:state-update', state], ...overlays.map(o => ['overlay:add', o])]
  const c = listen()
  await until(() => c.frames.length >= 5, 3000)
  srv.publish('engine:state-update', state)
  for (const o of overlays) srv.publish('overlay:add', o)
  await until(() => c.of('overlay:add').length >= 8, 3000)
  c.stop()
  assert.equal(c.of('overlay:add').length, 8)
  assert.ok(!JSON.stringify(c.frames).includes('/Users/'), 'un percorso e\' uscito')
  assert.equal(JSON.stringify([state, overlays]), before, 'gli originali vanno alle finestre: non si toccano')
  for (const { args: [st] } of c.of('engine:state-update')) {
    assert.deepEqual(st.customImages, state.customImages)
    assert.deepEqual(st.meshModel, { name: 'm.glb', path: '' })
    assert.deepEqual(st.videoDeck.clips.map(x => x.name), ['c.mp4', 'seq'])
  }
  const [i, v, s, t] = c.of('overlay:add').map(f => f.args[0])
  assert.deepEqual([i, t], [overlays[0], overlays[3]])
  assert.equal(v.source.path, ''); assert.deepEqual(s.source.paths, [])
})

await check('porta riservata da Windows (EACCES): si passa alla dopo; nessuna porta: remote:info lo dice', async () => {
  const real = net.Server.prototype.listen
  const refuse = no => { net.Server.prototype.listen = function (port, ...a) {
    if (!no(port)) return real.call(this, port, ...a)
    process.nextTick(() => this.emit('error', Object.assign(new Error('listen EACCES'), { code: 'EACCES' })))
    return this
  } }
  const err = console.error; console.error = () => {}
  try {
    refuse(p => p === 9666)
    const a = await start()
    assert.notEqual(new URL(a.url).port, '9666')
    assert.equal((await fetch(a.url.replace(/\/\/[^:]+/, '//127.0.0.1').replace(/output.*/, ''))).status, 200)
    refuse(() => true)
    await assert.rejects(start(), /server non avviato/)
  } finally { net.Server.prototype.listen = real; console.error = err }
})

console.log(`check-obs: ${checks} controlli ok`)
process.exit(0)   // the servers above are still listening

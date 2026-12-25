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

// The repro of the bug, on localhost: a 3 MiB replay, then 30 frames a second,
// to a reader that takes ~64 kB every 30 ms. Was: kicked and reconnected in a loop.
await check('feed: lettore lento su socket vero (localhost), nessuna espulsione', async () => {
  const http = await import('node:http')
  const big = 'event: engine:state-update\ndata: ' + 'x'.repeat(3 << 20) + '\n\n'
  let kicks = 0, conns = 0, received = 0
  const srv = http.createServer((_q, res) => {
    conns++
    const mark = { drained: 0, at: Date.now() }
    let queued = 0
    const write = f => {
      const backlog = res.writableLength
      if (feedStalled(mark, queued - backlog, backlog, Date.now())) { kicks++; clearInterval(t); res.destroy(); return }
      queued += Buffer.byteLength(f); res.write(f)
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    const t = setInterval(() => write('event: audio:data\ndata: [1]\n\n'), 33)
    write(big)
    res.on('close', () => clearInterval(t))
  })
  await new Promise(r => srv.listen(0, '127.0.0.1', r))
  const port = srv.address().port
  let done = false
  const connect = () => http.get({ port, host: '127.0.0.1' }, r => {
    r.on('data', d => { received += d.length; r.pause(); setTimeout(() => r.resume(), 30) })
    r.on('close', () => { if (!done) setTimeout(connect, 100) })
    r.on('error', () => {})
  }).on('error', () => {})
  connect()
  await new Promise(r => setTimeout(r, 2500))
  done = true
  srv.closeAllConnections(); srv.close()
  assert.equal(kicks, 0)
  assert.equal(conns, 1, 'nessuna riconnessione')
  assert.ok(received > 3 << 20, `il primo stato e\' arrivato intero (${received} B)`)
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
async function start() {
  const handle = {}, log = []
  globalThis.__electron = { app: { getVersion: () => 't', getPath: () => dir }, ipcMain: { on() {}, handle: (ch, f) => { handle[ch] = f } } }
  delete require.cache[bundle]
  const real = { log: console.log, warn: console.warn }
  console.log = console.warn = (...a) => log.push(a.join(' '))
  try { require(bundle).setupRemoteServer({ webContents: { send() {} } }); await new Promise(r => setTimeout(r, 200)) }
  finally { Object.assign(console, real) }
  const token = u => new URL(u).searchParams.get('token')
  const reset = () => { console.warn = (...a) => log.push(a.join(' ')); try { return token(handle['remote:reset']().obsUrl) } finally { console.warn = real.warn } }
  return { url: handle['remote:info']().obsUrl, token: token(handle['remote:info']().obsUrl), reset, log }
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

console.log(`check-obs: ${checks} controlli ok`)
process.exit(0)   // the servers above are still listening

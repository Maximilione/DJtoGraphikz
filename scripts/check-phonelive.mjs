#!/usr/bin/env node
/**
 * Phone live stream (GET /live, T6) and the catalog revisions (T7), end to
 * end on the real HTTP server with Electron stubbed: auth, push on change,
 * throttle, beat count, defsRev, /looks, cut-off on reset. Binds a port from
 * 9666 up (walks forward if the app is running).
 *
 *   node scripts/check-phonelive.mjs
 */
import { build } from 'esbuild'
import { mkdtempSync, rmSync, readFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import { createRequire } from 'module'
import http from 'http'
import net from 'net'
import vm from 'vm'
import assert from 'assert'

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = mkdtempSync(join(tmpdir(), 'djg-live-'))
const bundle = join(out, 'remote-server.cjs')
const on = {}, handle = {}
globalThis.__electron = {
  app: { getVersion: () => '0.0.0-test', getPath: () => out },  // sessions file lands in the temp dir
  ipcMain: { on: (ch, fn) => { on[ch] = fn }, handle: (ch, fn) => { handle[ch] = fn } },
}
await build({
  entryPoints: [join(REPO, 'src/main/remote-server.ts')], bundle: true, format: 'cjs', platform: 'node',
  outfile: bundle, logLevel: 'silent',
  plugins: [{ name: 'electron-stub', setup(b) {
    // Vite's ?raw (the phone page): the file's text
    b.onResolve({ filter: /\?raw$/ }, a => ({ path: join(a.resolveDir, a.path.slice(0, -4)), namespace: 'raw' }))
    b.onLoad({ filter: /.*/, namespace: 'raw' }, a => ({ contents: readFileSync(a.path, 'utf8'), loader: 'text' }))
    b.onResolve({ filter: /^electron$/ }, () => ({ path: 'electron', namespace: 'stub' }))
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'module.exports = globalThis.__electron' }))
  } }],
})
const { setupRemoteServer, HTTP_MAX_REQUESTS_PER_S, HTTP_MAX_CONNECTIONS } = createRequire(import.meta.url)(bundle)
const origLog = console.log
console.log = () => {}
const cmds = []
setupRemoteServer({ webContents: { send: (_ch, c) => cmds.push(c) } })
await new Promise(r => setTimeout(r, 300))
console.log = origLog
const base = handle['remote:info']().url.replace(/\/$/, '').replace(/\/\/[^:]+:/, '//127.0.0.1:')
const emit = (ch, arg) => on[ch]({}, arg)
const sleep = ms => new Promise(r => setTimeout(r, ms))

/** Open an SSE stream; collects { event, data } frames */
function stream(path) {
  return new Promise((resolve, reject) => {
    const frames = []
    const req = http.get(base + path, res => {
      let buf = ''
      const s = { status: res.statusCode, frames, closed: false, req }
      res.setEncoding('utf8')
      res.on('data', d => {
        buf += d
        let i
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, i); buf = buf.slice(i + 2)
          const ev = /^event: (.*)$/m.exec(block)?.[1], data = /^data: (.*)$/m.exec(block)?.[1]
          if (ev) frames.push({ event: ev, data: JSON.parse(data) })
        }
      })
      res.on('close', () => { s.closed = true })
      resolve(s)
    })
    req.on('error', reject)
  })
}
const getJson = async (path, token) => {
  const r = await fetch(base + path, { headers: token ? { Authorization: 'Bearer ' + token } : {} })
  return { status: r.status, body: await r.json() }
}

let failed = 0
const check = async (name, fn) => {
  try { await fn(); console.log(`  ok   ${name}`) } catch (e) { failed++; console.log(`  FAIL ${name}: ${e.message}`) }
}

let token = ''
await check('senza token o con token sbagliato: 401, nessuno stream', async () => {
  const a = await stream('/live'); assert.equal(a.status, 401); a.req.destroy()
  const b = await stream('/live?token=deadbeef'); assert.equal(b.status, 401); b.req.destroy()
})

await check('abbinato: lo stream parte con lo stato e l\'audio', async () => {
  const r = await fetch(base + '/pair', { method: 'POST', body: JSON.stringify({ code: handle['remote:info']().code }) })
  token = (await r.json()).token
  assert.ok(token)
})

const s = await stream('/live?token=' + token)
await check('primo frame: state con le revisioni, poi audio', async () => {
  assert.equal(s.status, 200)
  await sleep(50)
  assert.equal(s.frames[0]?.event, 'state')
  for (const k of ['looksRev', 'thumbsRev', 'defsRev']) assert.equal(typeof s.frames[0].data[k], 'number', k)
  assert.equal(s.frames[1]?.event, 'audio')
})

await check('un cambio di stato arriva da solo, limitato a 10 al secondo', async () => {
  const n0 = s.frames.filter(f => f.event === 'state').length
  const t = setInterval(() => emit('engine:state-update', { activeEffect: 'plasma', customImages: { a: 'x' } }), 5)
  await sleep(500)
  clearInterval(t)
  await sleep(150)
  const st = s.frames.filter(f => f.event === 'state')
  const got = st.length - n0
  assert.ok(got >= 3 && got <= 7, `frame di stato in 0,5 s: ${got}`)
  assert.equal(st.at(-1).data.engine.activeEffect, 'plasma')
  assert.ok(!('customImages' in st.at(-1).data.engine), 'lo stato del telefono resta filtrato')
})

await check('nessun cambio: nessuno stato, ma l\'audio almeno ogni secondo (keepalive)', async () => {
  const n0 = s.frames.length
  await sleep(1300)
  const fresh = s.frames.slice(n0)
  assert.ok(!fresh.some(f => f.event === 'state'), 'stato mandato senza cambi')
  assert.ok(fresh.some(f => f.event === 'audio'))
})

await check('beat contati alla fonte, energia passata', async () => {
  emit('audio:data', { bpm: 128, energy: 0.7, beatPulse: 1, beatDetected: true })
  emit('audio:data', { bpm: 128, energy: 0.6, beatPulse: 0.9, beatDetected: false })
  emit('audio:data', { bpm: 128, energy: 0.6, beatPulse: 1, beatDetected: true })
  await sleep(250)
  const a = s.frames.filter(f => f.event === 'audio').at(-1).data
  assert.equal(a.beats, 2)
  assert.equal(a.energy, 0.6)
  assert.equal(a.bpm, 128)
})

await check('catalogo nuovo: defsRev sale su stream, /state e /defs', async () => {
  emit('remote:defs', { palettes: [{ label: 'Mia', colors: ['#000000', '#111111', '#222222'] }] })
  await sleep(250)
  const st = s.frames.filter(f => f.event === 'state').at(-1).data
  assert.equal(st.defsRev, 1)
  assert.equal((await getJson('/state', token)).body.defsRev, 1)
  const d = (await getJson('/defs', token)).body
  assert.equal(d.defsRev, 1)
  assert.equal(d.palettes[0].label, 'Mia')
})

await check('/looks: solo il banco, senza cataloghi; 401 senza token', async () => {
  emit('remote:looks', [{ index: 0, name: 'A' }])
  const r = await getJson('/looks', token)
  assert.equal(r.status, 200)
  assert.deepEqual(Object.keys(r.body).sort(), ['looks', 'looksRev'])
  assert.equal(r.body.looks[0].name, 'A')
  assert.equal((await getJson('/looks')).status, 401)
  await sleep(200)
  assert.equal(s.frames.filter(f => f.event === 'state').at(-1).data.looksRev, r.body.looksRev)
})

await check('console muta da 5 s: avviso su stream e /state, comandi sempre inoltrati; via appena riparte', async () => {
  const last = () => s.frames.filter(f => f.event === 'audio').at(-1).data
  emit('audio:data', { bpm: 128, energy: 0.5, beatPulse: 0 })
  await sleep(200)
  assert.equal(last().stopped, false)
  await sleep(4000)
  assert.equal(last().stopped, false, 'una pausa di 4 s (shader pesante) non e\' un allarme')
  await sleep(2100)
  assert.equal(last().stopped, true)
  assert.equal((await getJson('/state', token)).body.stopped, true)
  const r = await fetch(base + '/cmd', { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: JSON.stringify({ type: 'blackout', value: true }) })
  assert.equal(r.status, 200)
  assert.equal(cmds.at(-1)?.type, 'blackout', 'BLACK passa comunque')
  emit('audio:data', { bpm: 128, energy: 0.5, beatPulse: 0 })
  await sleep(250)
  assert.equal(last().stopped, false)
})

await check('troppi stream: escono prima quelli del telefono che riconnette, non quello sano di un altro', async () => {
  const r = await fetch(base + '/pair', { method: 'POST', body: JSON.stringify({ code: handle['remote:info']().code }) })
  const other = (await r.json()).token, mine = []
  for (let i = 0; i < 10; i++) mine.push(await stream('/live?token=' + other))
  await sleep(50)
  assert.ok(!s.closed, 'chiuso lo stream sano dell\'altro telefono')
  assert.ok(mine[0].closed && mine[2].closed && !mine[3].closed, 'usciti i tre piu\' vecchi dei suoi')
  for (const m of mine) m.req.destroy()
})

await check('telefono scollegato dal computer: lo stream si chiude entro un secondo', async () => {
  handle['remote:reset']()
  await sleep(1300)
  assert.ok(s.closed, 'stream ancora aperto dopo il reset')
  const r = await stream('/live?token=' + token)
  assert.equal(r.status, 401); r.req.destroy()
})

// ---- the page's own logic, taken from the file and run on a stub DOM ----
const PAGE = readFileSync(join(REPO, 'src/main/remote-page.html'), 'utf8')
/** A top-level function of the page, as written there */
const fn = name => {
  const m = new RegExp(`^(async )?function ${name}\\((.*}|[\\s\\S]*?\\n})$`, 'm').exec(PAGE)
  assert.ok(m, `${name} non trovata nella pagina`)
  return m[0]
}
const page = (names, globals) => {
  const ctx = vm.createContext({ setTimeout, clearTimeout, Date, ...globals })
  vm.runInContext(names.map(fn).join('\n'), ctx)
  return ctx
}

await check('schermata del codice: senza token il poll non chiede nulla (un 401 ricarica la pagina)', async () => {
  let asked = 0
  const p = page(['poll'], { polling: false, wantPoll: false, token: '', document: { hidden: false }, es: null, liveOk: () => false, pollOnce: async () => { asked++ } })
  await p.poll(); assert.equal(asked, 0)
  p.token = 'x'; await p.poll(); assert.equal(asked, 1)
})

await check('richiesta con limite: scatta anche se il corpo si ferma a meta\', e non tocca un corpo gia\' letto', async () => {
  const srv = http.createServer((req, res) => { res.write('{"effects":['); if (req.url === '/ok') res.end(']}') })
  await new Promise(r => srv.listen(0, '127.0.0.1', r))
  const url = `http://127.0.0.1:${srv.address().port}`
  const p = page(['tfetch'], { fetch, AbortController })
  const r = await p.tfetch(url + '/ok', {}, 200)
  assert.deepEqual(await r.json(), { effects: [] })
  const hung = p.tfetch(url + '/', {}, 200).then(r => r.json()).then(() => 'letto', () => 'interrotto')
  assert.equal(await Promise.race([hung, sleep(1500).then(() => 'appeso')]), 'interrotto')
  srv.closeAllConnections(); srv.close()
})

await check('catalogo nuovo a muro fermo: la pagina si ridipinge dall\'ultimo stato; se lo scarico fallisce no', async () => {
  const painted = [], state = { defsRev: 2 }
  let ok = false
  const p = page(['refreshDefs'], {
    defsFetching: false, holding: 0, defs: {}, defsRev: 1, lastState: state, auth: () => ({}), buildStatic() {}, paintThumbs() {},
    prev: { fx: 'a', chain: 'bloom', psig: 'x', shaders: 's' },
    applyState: j => painted.push([j, p.defsRev, p.defsFetching, Object.keys(p.prev)]),
    tfetch: async () => { if (!ok) throw new Error('rete'); return { status: 200, json: async () => ({ posts: [1] }) } },
  })
  await p.refreshDefs(2); assert.equal(painted.length, 0); assert.equal(p.defsRev, 1)
  ok = true; await p.refreshDefs(2)
  assert.equal(painted.length, 1); assert.equal(painted[0][0], state)
  assert.deepEqual(JSON.parse(JSON.stringify(painted[0].slice(1))), [2, false, ['shaders']], 'revisione gia\' presa: nessun giro a vuoto')
})

await check('AUTO VJ: se il comando non arriva torna com\'era, e il secondo tocco ripete ON', async () => {
  const js = /\$\('autovj'\)\.addEventListener\('click', function\(\)\{[\s\S]*?\n  \}\)/.exec(PAGE)[0]
  let click, lit = false, ok = false
  const btn = { classList: { toggle: (_c, v) => { lit = v } }, addEventListener: (_t, f) => { click = f.bind(btn) } }
  const sent = []
  const ctx = vm.createContext({ $: () => btn, local: { autovj: false }, lastState: null, setOn: (_n, v) => { lit = v }, cmd: async c => { sent.push(c.value); return ok } })
  vm.runInContext(js, ctx)
  click(); assert.equal(lit, true); await sleep(5); assert.equal(lit, false)
  ctx.lastState = { vj: { enabled: false } }; click(); await sleep(5); assert.equal(lit, false)
  assert.deepEqual(sent, [true, true])
  // landed, only the answer was lost: the app already said ON
  click(); ctx.lastState = { vj: { enabled: true } }; await sleep(5); assert.equal(lit, true)
  ctx.local.autovj = false; ok = true; ctx.lastState = null; click(); await sleep(5); assert.equal(lit, true)
})

await check('slider: il valore del rilascio non sorpassa quello ancora in volo', async () => {
  let inFlight = 0, most = 0, ok = true
  const got = []
  const p = page(['slide', 'flush', 'fire'], {
    timers: {}, pending: {}, flying: {}, rush: {},
    // 0.4 is the packet the wifi had to retransmit
    send: async c => { most = Math.max(most, ++inFlight); await sleep(c === 0.4 ? 300 : 5); got.push(c); inFlight--; return ok },
  })
  p.slide('m', 0.4); await sleep(120)
  p.flush('m', 1); p.slide('m', 0.6); p.flush('m', 0.9)
  await sleep(400)
  assert.deepEqual(got, [0.4, 0.9], 'in ordine, e solo l\'ultimo rilascio')
  got.length = 0; ok = false
  p.flush('m', 0.4); p.slide('m', 0.5); await sleep(150); p.flush('m', 1)
  await sleep(300)
  assert.deepEqual(got, [0.4, 1], 'anche l\'invio del rilascio conta come in volo, e uno fallito non blocca il successivo')
  assert.equal(most, 1, 'mai due richieste insieme per lo stesso slider')
  got.length = 0
  p.flush('m', 0.7); assert.equal(inFlight, 1, 'senza nulla in volo il rilascio parte subito')
  await sleep(50); assert.deepEqual(got, [0.7])
})

await check('stream muto da 3 s: conta come primo errore, uno sano no', async () => {
  const log = []
  const p = page(['poll', 'liveOk'], {
    polling: false, wantPoll: false, token: 'x', document: { hidden: false }, es: { readyState: 1 }, esAt: Date.now() - 3100,
    dropLive: () => log.push('drop'), live: () => log.push('live'), conn: ok => log.push(ok), pollOnce: async () => { log.push('state') },
  })
  await p.poll(); assert.deepEqual(log, ['drop', false, 'live', 'state'])
  log.length = 0; p.esAt = Date.now(); await p.poll(); assert.deepEqual(log, [])
  p.es = null; await p.poll(); assert.deepEqual(log, ['state'], 'senza stream (pagina appena tornata visibile) nessun errore')
})

await check('miniature: prima subito, poi 30 s di pausa, anche dopo un errore; a mappa vuota nessuna pausa', async () => {
  let now = 1e12, asked = 0, map = {}, limit = 0
  const p = page(['refreshThumbs'], {
    Date: { now: () => now }, THUMBS_EVERY_MS: Number(/THUMBS_EVERY_MS = (\d+)/.exec(PAGE)?.[1]),
    thumbsFetching: false, thumbsAt: 0, thumbs: {}, thumbsRev: -1, auth: () => ({}), paintThumbs() {},
    tfetch: async (_u, _o, ms) => { asked++; limit = ms; if (!map) throw new Error('rete'); return { status: 200, json: async () => ({ thumbs: map }) } },
  })
  await p.refreshThumbs(0); assert.equal(asked, 1)
  map = { a: 'x' }; await p.refreshThumbs(1); assert.equal(asked, 2, 'app appena avviata: la mappa vera arriva subito')
  await p.refreshThumbs(2); assert.equal(asked, 2); assert.equal(p.thumbsRev, 1, 'resta indietro, quindi si recupera')
  now += 30000; map = null; await p.refreshThumbs(2); assert.equal(asked, 3)
  now += 29999; await p.refreshThumbs(2); assert.equal(asked, 3, 'dopo un errore non riparte subito')
  now += 1; map = { a: 'x' }; await p.refreshThumbs(2); assert.equal(asked, 4); assert.equal(p.thumbsRev, 2)
  assert.equal(limit, 20000)
})

await check('CONSOLE FERMA e COLLEGAMENTO PERSO: una riga sola, vince il collegamento', async () => {
  const nodes = {}
  const $ = id => nodes[id] ??= { hidden: true, textContent: '', cls: {}, classList: { toggle: (c, v) => { nodes[id].cls[c] = v } } }
  const p = page(['conn', 'setStopped', 'lostLine', 'setText'], { $, connFails: 0, stopped: false })
  const line = () => $('lost').hidden ? '' : $('lostt').textContent
  p.conn(true); p.setStopped(false); assert.equal(line(), '')
  p.setStopped(true); assert.equal(line(), 'CONSOLE FERMA'); assert.equal(nodes.wall.cls.lost, true)
  p.conn(false); assert.equal(line(), 'CONSOLE FERMA'); p.conn(false); assert.equal(line(), 'COLLEGAMENTO PERSO')
  p.conn(true); assert.equal(line(), 'CONSOLE FERMA')
  p.setStopped(undefined); assert.equal(line(), ''); assert.equal(nodes.wall.cls.lost, false)
})

// Last: from here on this address has used up its second
await check('raffica di richieste senza codice: la connessione cade al tetto, un secondo dopo si riparte anche con l\'ora di sistema spostata indietro', async () => {
  await sleep(1100)
  const port = Number(new URL(base).port)
  const text = await new Promise((resolve, reject) => {
    let got = ''
    const sock = net.connect(port, '127.0.0.1', () => sock.write('GET /x HTTP/1.1\r\nHost: a\r\n\r\n'.repeat(20_000)))
    sock.on('data', d => { got += d })
    sock.on('error', () => {})
    sock.on('close', () => resolve(got))
    setTimeout(() => { sock.destroy(); reject(new Error(`ancora aperta dopo ${got.split('HTTP/1.1 404').length - 1} risposte`)) }, 5000).unref()
  })
  assert.ok(text.split('HTTP/1.1 404').length - 1 <= HTTP_MAX_REQUESTS_PER_S)
  const realNow = Date.now
  Date.now = () => realNow() - 3_600_000
  try {
    await sleep(1100)
    assert.equal((await fetch(base + '/')).status, 200)
  } finally { Date.now = realNow }
})

await check('un indirizzo non tiene aperte piu\' di HTTP_MAX_CONNECTIONS connessioni, e chiudendole si riparte', async () => {
  const socks = Array.from({ length: HTTP_MAX_CONNECTIONS + 20 }, () => net.connect(Number(new URL(base).port), '127.0.0.1').on('error', () => {}))
  await sleep(500)
  const open = socks.filter(k => !k.destroyed && k.readyState === 'open').length
  assert.ok(open > 0 && open <= HTTP_MAX_CONNECTIONS, `${open} aperte`)
  for (const k of socks) k.destroy()
  await sleep(200)
  const r = await new Promise(res => http.get(base + '/', { agent: false }, m => { m.resume(); res(m.statusCode) }).on('error', e => res(e.message)))
  assert.equal(r, 200)
})

rmSync(out, { recursive: true, force: true })
if (failed) { console.log(`\n${failed} fallite`); process.exit(1) }
console.log('\ncheck-phonelive: tutto ok')
process.exit(0)

#!/usr/bin/env node
/**
 * The session log is what a user sends when the projector went black at 2 a.m.
 * It is read by a person, by the three Python gates and by whoever receives
 * it, so it has to keep going all night, stay one event per line, and not
 * carry the user name, the pairing code or the output token out of the
 * machine. This runs the real src/main/debug-log.ts against a temporary home.
 *
 *     node scripts/check-log.mjs
 */
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const say = console.log.bind(console)   // setupDebugLog patches console: this one stays out of the log
const sleep = ms => new Promise(r => setTimeout(r, ms))

// a home of our own, with a user name to look for; os.homedir() reads these
const HOME = join(mkdtempSync(join(tmpdir(), 'djg-log-')), 'Users', 'mariorossi')
const LOGS = join(HOME, '.djtographikz', 'logs')
const DOWNLOADS = join(HOME, 'Downloads')
mkdirSync(LOGS, { recursive: true })
mkdirSync(DOWNLOADS, { recursive: true })
process.env.HOME = process.env.USERPROFILE = HOME

// 12 older sessions, one of them in three files, one written by a version that redacted nothing
for (let i = 1; i <= 12; i++) writeFileSync(join(LOGS, `202001${String(i).padStart(2, '0')}-000000.log`), `00:00:00.000 [log] vecchia ${i}\n`)
writeFileSync(join(LOGS, '20200103-000000-2.log'), 'x\n')
writeFileSync(join(LOGS, '20200103-000000-3.log'), 'x\n')
writeFileSync(join(LOGS, '20200112-000000-2.log'), `00:00:01.000 [main/log] [Remote] pairing code 123456 in ${HOME}/x\n`)

const ipc = {}
const appEvents = {}
globalThis.__electron = {
  app: {
    isPackaged: false, getVersion: () => '9.9.9-test', getPath: () => DOWNLOADS,
    on: (ev, fn) => { appEvents[ev] = fn },
    getGPUInfo: async () => ({ gpuDevice: [{ vendorId: 1, deviceId: 2, active: true }], machineModelName: 'non deve uscire' }),
  },
  screen: {
    getPrimaryDisplay: () => ({ id: 1 }),
    getAllDisplays: () => [{ id: 1, label: 'Proiettore di Mario', size: { width: 1920, height: 1080 }, scaleFactor: 2, rotation: 0, displayFrequency: 60, internal: true }],
  },
  shell: { showItemInFolder: p => { globalThis.__electron.shown = p } },
  ipcMain: { handle: (ch, fn) => { ipc[ch] = fn }, on: (ch, fn) => { ipc[ch] = fn } },
  BrowserWindow: class {},
  dialog: {}, net: {},
}
const stubElectron = {
  name: 'stub-electron',
  setup(b) {
    b.onResolve({ filter: /^electron$/ }, () => ({ path: 'electron', namespace: 'stub' }))
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
      contents: 'const e = globalThis.__electron\nexport const { app, screen, shell, ipcMain, BrowserWindow, dialog, net } = e',
      loader: 'js',
    }))
  },
}
async function load(file) {
  const out = await build({
    entryPoints: [join(REPO, file)], bundle: true, format: 'esm', write: false, platform: 'node',
    plugins: [stubElectron], logLevel: 'silent',
    banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  })
  const tmp = join(HOME, file.replace(/\W/g, '_') + '.mjs')
  writeFileSync(tmp, out.outputFiles[0].text)
  return import(tmp)
}

const log = await load('src/main/debug-log.ts')
const { unzipEntries } = await load('src/main/ipc-handlers.ts')

console.log = console.warn = console.error = () => {}   // what setupDebugLog wraps: silent here, still logged
log.setLogLimitsForTest(16384, 3)
log.setupDebugLog()

const flushed = async () => { appEvents['before-quit'](); await sleep(60) }
const session = () => readdirSync(LOGS).filter(f => !f.startsWith('2020')).sort((a, b) => (parseInt(a.slice(16)) || 1) - (parseInt(b.slice(16)) || 1))
const text = () => session().map(f => readFileSync(join(LOGS, f), 'utf8')).join('')
const lines = () => text().split('\n').filter(Boolean)
const fromRenderer = (tag, msg) => ipc['log:renderer']({}, tag, msg)
const LINE = /^\d\d:\d\d:\d\d\.\d{3} \[[\w/.-]{1,64}\] [^\r\n\x00-\x08\x0b-\x1f]*$/

let checks = 0
// setupDebugLog takes over uncaughtException: a failed assert has to be reported here
const check = async (name, fn) => {
  try { await fn() } catch (e) { say('  FALLITO', name, '\n', e?.stack || e); process.exit(1) }
  checks++
  say('  ok', name)
}

say('check-log')

await check('housekeeping: 10 sessions kept, a pruned session loses all of its files', async () => {
  const ids = [...new Set(readdirSync(LOGS).map(f => f.slice(0, 15)))]
  assert.equal(ids.length, 10, 'nine old sessions and this one')
  assert.deepEqual(readdirSync(LOGS).filter(f => f.startsWith('20200103')), [], 'the three files of 03 went together')
  assert.ok(readdirSync(LOGS).includes('20200112-000000-2.log'), 'a kept session keeps its second file')
})

await check('newline injection writes one line, and a renderer cannot sign as main', async () => {
  fromRenderer('main/log', 'x\ny')
  fromRenderer('sweep', 'a\r\n12:00:00.000 [main/fatal] forged\u2028[output/health] frames=1')
  fromRenderer('output/fatal', 'boom')
  fromRenderer('bad tag]\n00:00:00.000 [main/log', 'z')
  fromRenderer('x', 'k'.repeat(50_000))
  fromRenderer(42, 'not a string tag')
  fromRenderer('x', { not: 'a string' })
  await flushed()
  const l = lines()
  assert.ok(l.every(x => LINE.test(x)), 'every line is HH:MM:SS.mmm [tag] message: ' + l.find(x => !LINE.test(x)))
  assert.equal(l.filter(x => x.includes('x ⏎ y')).length, 1)
  assert.ok(l.some(x => x.includes('[renderer/main.log] x ⏎ y')))
  assert.ok(l.some(x => x.includes('[renderer/output.fatal] boom')))
  assert.equal(l.filter(x => / \[main\/fatal\] /.test(x.slice(0, 30))).length, 0, 'no line tagged main/fatal')
  assert.equal(l.filter(x => / \[output\/health\] /.test(x.slice(0, 32))).length, 0, 'no forged heartbeat')
  assert.ok(l.every(x => x.length < 4200), 'message length capped')
  assert.ok(!text().includes('not a string'))
})

await check('home path, pairing code and tokens never reach the file', async () => {
  log.logLine('main/log', `[Remote] listening, pairing code 483920 file ${HOME}/Movies/set.mp4`)
  log.logLine('main/log', `http://192.168.1.5:8080/output?token=abcDEF123&x=1 Authorization: Bearer eyJhbGciOi.J9 outputToken=zzz999`)
  log.logLine('main/log', JSON.stringify({ path: 'C:\\Users\\Mario Rossi\\clip.mov', other: '/Users/qualcunaltro/a.png', url: `file://${encodeURI(HOME)}/a.png` }))
  console.log('[Log] percorso', HOME.toUpperCase())
  await flushed()
  const t = text()
  for (const secret of ['mariorossi', 'MARIOROSSI', '483920', 'abcDEF123', 'eyJhbGciOi', 'zzz999', 'qualcunaltro', 'Mario']) {
    assert.ok(!t.includes(secret), `"${secret}" is in the log`)
  }
  assert.ok(t.includes('pairing code ••••••') && t.includes('token=•••&x=1') && t.includes('~/Movies/set.mp4'))
  assert.ok(lines().some(x => x.includes('[Log] sessione registrata in ~/.djtographikz/logs/')), 'the line that prints the log path is redacted')
  assert.equal(log.redact(log.redact(t)), log.redact(t), 'redaction is idempotent')
})

await check('[show]: fields in fixed order, one line every 20s at most', async () => {
  const now = Date.now
  let t = 1_000_000
  Date.now = () => t
  try {
    const f = { step: '3/12', audio: 'BlackHole 2ch', bpm: 127.96, bpmMode: 'auto', vj: true, genre: 'techno', phase: 'drop', evil: 'x\n[main/log] y' }
    ipc['log:show']({}, f)
    ipc['log:show']({}, f)
    t += 19_000; ipc['log:show']({}, f)
    t += 2_000; ipc['log:show']({}, { ...f, phase: 'break' })
    ipc['log:show']({}, 'not an object')
    fromRenderer('show', 'bpm=1')
  } finally { Date.now = now }
  await flushed()
  const show = lines().filter(x => / \[show\] /.test(x.slice(0, 22)))
  assert.equal(show.length, 2)
  assert.ok(show[0].endsWith('[show] bpm=128 bpmMode=auto vj=on genre=techno phase=drop audio="BlackHole 2ch" step=3/12'), show[0])
  assert.ok(show[1].includes('phase=break'))
})

await check('rotation: the session goes on in -2 and -3, then the total cap holds', async () => {
  for (let i = 0; i < 1000; i++) log.logLine('output/health', `frames=${i} ${'.'.repeat(60)}`)
  log.logLine('output/fatal', 'render process gone: crashed')
  await flushed()
  const files = session()
  assert.equal(files.length, 3, files.join(' '))
  assert.match(files[1], /^\d{8}-\d{6}-2\.log$/)
  assert.match(files[2], /^\d{8}-\d{6}-3\.log$/)
  const sizes = files.map(f => readFileSync(join(LOGS, f)).length)
  assert.ok(sizes.every(s => s < 16384 + 400), 'no file grows past its size: ' + sizes)
  const l = lines()
  assert.ok(l.every(x => LINE.test(x)))
  const frames = l.filter(x => x.startsWith('[output/health] frames=', 13)).map(x => +x.split('frames=')[1].split(' ')[0])
  assert.ok(frames.length > 300 && frames.length < 1000, `stopped at the cap (${frames.length} of 1000)`)
  assert.deepEqual(frames, frames.map((_, i) => i), 'nothing lost or reordered across files')
  assert.ok(l.some(x => x.includes('solo i fatal')), 'the cap is declared')
  assert.ok(l.at(-1).includes('[output/fatal] render process gone'), 'a fatal still gets through')
  assert.equal(await ipc['log:path'](), join(LOGS, files[2]), 'log:path is the file being written')
})

await check('diagnostic zip: opens with the app\'s own reader, holds this session, the previous one and info.json', async () => {
  const out = await ipc['log:bundle']()
  assert.match(out.slice(DOWNLOADS.length + 1), /^djtographikz-diagnostica-\d{8}-\d{6}\.zip$/)
  assert.equal(globalThis.__electron.shown, out)
  const entries = unzipEntries(readFileSync(out), () => true)
  const names = entries.map(e => e.name)
  assert.deepEqual(names, [...session(), '20200112-000000.log', '20200112-000000-2.log', 'info.json'])
  for (const f of session()) assert.equal(entries.find(e => e.name === f).data.toString(), readFileSync(join(LOGS, f), 'utf8'))
  const all = entries.map(e => e.data.toString()).join('\n')
  for (const secret of ['mariorossi', '123456', 'Proiettore di Mario', 'non deve uscire']) assert.ok(!all.includes(secret), `"${secret}" is in the zip`)
  const info = JSON.parse(entries.at(-1).data.toString())
  assert.equal(info.app, '9.9.9-test')
  assert.equal(info.platform, process.platform)
  assert.deepEqual(info.displays, [{ size: { width: 1920, height: 1080 }, scale: 2, rotation: 0, hz: 60, internal: true, primary: true }])
  assert.deepEqual(info.gpu, [{ vendorId: 1, deviceId: 2, active: true }])
  // and a stock unzip agrees with ours on the CRC, where there is one
  const { spawnSync } = await import('node:child_process')
  const r = spawnSync('unzip', ['-tq', out], { encoding: 'utf8' })
  if (!r.error) assert.equal(r.status, 0, r.stdout + r.stderr)
})

rmSync(dirname(dirname(HOME)), { recursive: true, force: true })
say(`check-log: ${checks} checks ok`)
process.exit(0)

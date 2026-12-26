#!/usr/bin/env node
/**
 * The session log is what a user sends when the projector went black at 2 a.m.
 * It is read by a person, by the three Python gates and by whoever receives
 * it, so it has to keep going all night, stay one event per line, and not
 * carry the user name, the pairing code or the output token out of the
 * machine. This runs the real src/main/debug-log.ts against a temporary home.
 * A renderer that floods must not cost the rest of the night: repeats are
 * counted, a tag has a budget, and at the cap the start and the end are kept.
 *
 *     node scripts/check-log.mjs
 */
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir, hostname, userInfo } from 'node:os'
import { spawnSync } from 'node:child_process'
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
// not ours: never counted as a session, never pruned, never zipped
const STRAYS = ['notes.log', 'zzz.log', '20200101-000000-copy.log', '20200112-000000-copy.log']
for (const f of STRAYS) writeFileSync(join(LOGS, f), 'stray\n')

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
  shell: { showItemInFolder: p => { globalThis.__electron.shown = p; globalThis.__electron.shownTimes = (globalThis.__electron.shownTimes || 0) + 1 } },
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
async function load(file, extra = [], as = '') {
  const out = await build({
    entryPoints: [join(REPO, file)], bundle: true, format: 'esm', write: false, platform: 'node',
    plugins: [stubElectron, ...extra], logLevel: 'silent',
    banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  })
  const tmp = join(HOME, file.replace(/\W/g, '_') + as + '.mjs')
  writeFileSync(tmp, out.outputFiles[0].text)
  return import(tmp)
}

const log = await load('src/main/debug-log.ts')
const { unzipEntries } = await load('src/main/ipc-handlers.ts')

console.log = console.warn = console.error = () => {}   // what setupDebugLog wraps: silent here, still logged
log.setLogLimitsForTest(16384, 3)
log.setupDebugLog()

const flushed = async () => { appEvents['before-quit'](); await sleep(60) }
const SESSION_FILE = /^\d{8}-\d{6}(-\d+)?\.log$/
const session = () => readdirSync(LOGS).filter(f => SESSION_FILE.test(f) && !f.startsWith('2020')).sort((a, b) => (parseInt(a.slice(16)) || 1) - (parseInt(b.slice(16)) || 1))
const text = () => session().map(f => readFileSync(join(LOGS, f), 'utf8')).join('')
const lines = () => text().split('\n').filter(Boolean)
// who sent a line is the window main knows by its webContents, never the tag: by default the control window
const CONTROL = { id: 1 }, OUTPUT = { id: 2 }
const fromRenderer = (tag, msg, sender = CONTROL) => ipc['log:renderer']({ sender }, tag, msg)
for (const [wc, name] of [[CONTROL, 'control'], [OUTPUT, 'output']]) log.logWindow({ webContents: { ...wc, on: () => {}, once: () => {} } }, name)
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
  const ids = [...new Set(readdirSync(LOGS).filter(f => SESSION_FILE.test(f)).map(f => f.slice(0, 15)))]
  assert.equal(ids.length, 10, 'nine old sessions and this one: a stray file is not a session')
  for (const f of STRAYS) assert.ok(readdirSync(LOGS).includes(f), `${f} is not ours to delete`)
  assert.ok(!readdirSync(LOGS).includes('20200101-000000.log'), 'the session next to a stray copy is still pruned')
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
  assert.ok(l.some(x => x.includes('[renderer/control.main.log] x ⏎ y')))
  assert.ok(l.some(x => x.includes('[renderer/control.output.fatal] boom')))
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

await check('tag spoofing: a cut that ends in /fatal, capitals, a bare fatal — none passes as main or as a fatal', async () => {
  fromRenderer('x'.repeat(58) + '/fatalZZ', 'spoofed')
  fromRenderer('Main/error', 'spoof2')
  fromRenderer('output/FATAL', 'spoof3')
  fromRenderer('fatal', 'spoof4')
  fromRenderer('LOG', 'spoof5')
  await flushed()
  const l = lines().filter(x => x.includes('spoof'))
  assert.equal(l.length, 5)
  assert.ok(l.every(x => LINE.test(x) && / \[renderer\/[\w.]+\] spoof/.test(x)), l.join('\n'))
  assert.ok(!l.some(x => /fatal\] /i.test(x) && !x.includes('[renderer/')), 'no renderer line carries the fatal level')
  assert.ok(l.some(x => x.includes('[renderer/control.Main.error] spoof2')))
})

await check('the sender decides the window: only the output window writes output/health, only control writes control/', async () => {
  fromRenderer('output/health', 'frames=5 forged-by-control')
  fromRenderer('control/warn', 'forged-by-output', OUTPUT)
  fromRenderer('output/health', 'frames=5 from-nowhere', {})
  fromRenderer('output/health', 'frames=5 genuine', OUTPUT)
  fromRenderer('fatal', 'bare-fatal-from-output', OUTPUT)
  await flushed()
  const l = lines()
  assert.ok(l.some(x => x.endsWith('[renderer/control.output.health] frames=5 forged-by-control')))
  assert.ok(l.some(x => x.endsWith('[renderer/output.control.warn] forged-by-output')))
  assert.ok(l.some(x => x.endsWith('[renderer/output.health] frames=5 from-nowhere')), 'an unknown sender owns no window')
  assert.ok(l.some(x => x.endsWith('[output/health] frames=5 genuine')))
  assert.ok(l.some(x => x.endsWith('[renderer/output.fatal] bare-fatal-from-output')), 'a window cannot write <window>/fatal either')
  assert.equal(l.filter(x => / \[output\/health\] /.test(x.slice(0, 32)) && !x.endsWith('genuine')).length, 0)
})

await check('redaction: device labels (it/en), host and user name, Windows name with a space, cookie; URLs left alone', async () => {
  const R = log.redact
  const cases = [
    ['input in use: "Microfono di iPhone di Massimiliano" — chosen', 'input in use: "Microfono di iPhone di •••" — chosen'],
    ['audio="AirPods di Massimiliano Fergnani"', 'audio="AirPods di •••"'],
    ['lost "MacBook Pro di Massimiliano"', 'lost "MacBook Pro di •••"'],
    ['input in use: "Massimiliano\'s AirPods Pro" — FALLBACK, lost "Anna Maria’s iPhone Microphone"',
      'input in use: "•••\'s AirPods Pro" — FALLBACK, lost "•••’s iPhone Microphone"'],
    ['input in use: "BlackHole 2ch" — chosen', 'input in use: "BlackHole 2ch" — chosen'],
    // any maker, not only Apple; a short name too
    ['input in use: "Bose QC35 di Ugo" — chosen', 'input in use: "Bose QC35 di •••" — chosen'],
    ['audio="Galaxy Buds di Anna Maria"', 'audio="Galaxy Buds di •••"'],
    ['lost "JBL di Al", "Sony WH-1000XM4 di Massimiliano"', 'lost "JBL di •••", "Sony WH-1000XM4 di •••"'],
    ['lost "AirPods di Li"', 'lost "AirPods di •••"'],
    ['input in use: "Ugo\'s Bose QC35" — FALLBACK, lost "Al’s JBL Flip"', 'input in use: "•••\'s Bose QC35" — FALLBACK, lost "•••’s JBL Flip"'],
    ['Proiettore di Mario', 'Proiettore di •••'],
    // Italian prose stays: a lowercase word after "di", or none before it
    ['[Shader] Errore di compilazione — tetto di 5 file, seguito di 20260101.log', '[Shader] Errore di compilazione — tetto di 5 file, seguito di 20260101.log'],
    ['C:\\Users\\Mario Rossi\\Videos\\clip.mp4', 'C:\\Users\\~\\Videos\\clip.mp4'],
    [JSON.stringify({ p: 'C:\\Users\\Mario Rossi\\clip.mov' }), '{"p":"C:\\\\Users\\\\~\\\\clip.mov"}'],
    ['Set-Cookie: djg-out=deadbeefcafe; Path=/', 'Set-Cookie: djg-out=•••; Path=/'],
    ['http://192.168.1.5:9120/home/index.html GET /home/anna/x', 'http://192.168.1.5:9120/home/index.html GET /home/~/x'],
    ['https://example.org/Users/guide?token=abc123', 'https://example.org/Users/guide?token=•••'],
    ['/Volumes/SSD di Mario/sets/a.mp4', '/Volumes/SSD di Mario/sets/a.mp4'],
  ]
  for (const [input, want] of cases) {
    assert.equal(R(input), want)
    assert.equal(R(R(input)), want, 'idempotent: ' + input)
  }
  // this machine's own names, whatever they are here
  const host = hostname(), user = userInfo().username
  const ordinary = n => n.length < 4 || /^(user|admin|root|home|guest|test|main|output|control|localhost)$/i.test(n)
  for (const n of new Set([host, host.replace(/\.(local|lan|home)$/i, ''), user])) {
    assert.equal(R(`/Volumes/${n}/sets/a.mp4`), '/Volumes/•••/sets/a.mp4', 'a volume named like the machine or the user')
    if (ordinary(n)) continue
    assert.equal(R(`lost on ${n}, again ${n.toUpperCase()}.`), 'lost on •••, again •••.')
    assert.equal(R(`x${n}x`), `x${n}x`, 'whole words only')
  }
  // a machine called "Max" with a user "ugo": a name under 4 letters is masked as a name is written
  const stubOs = { name: 'stub-os', setup(b) {
    b.onResolve({ filter: /^os$/ }, () => ({ path: 'os', namespace: 'stub-os' }))
    b.onLoad({ filter: /.*/, namespace: 'stub-os' }, () => ({ loader: 'js', contents:
      "export * from 'node:os'\nexport const hostname = () => 'Max.local', userInfo = () => ({ username: 'ugo' })" }))
  } }
  const S = (await load('src/main/debug-log.ts', [stubOs], '-short')).redact
  assert.equal(S('lost on Max, Ugo said; max=3 ugo'), 'lost on •••, ••• said; max=3 ugo')
  assert.equal(S('/Volumes/Max/sets/a.mp4'), '/Volumes/•••/sets/a.mp4')
  // and through the one place that writes
  log.logLine('main/warn', '[AudioAnalyzer] input in use: "Microfono di iPhone di Massimiliano" — FALLBACK, lost "Massimiliano\'s AirPods"')
  await flushed()
  assert.ok(!text().includes('Massimiliano') && !text().includes('Rossi'))
  assert.ok(lines().some(x => x.endsWith('input in use: "Microfono di iPhone di •••" — FALLBACK, lost "•••\'s AirPods"')))
})

// From here on the clock is ours: windows of 10 s and of a minute are stepped, not waited for.
let T = Date.now() + 1_000_000
Date.now = () => T
const count = re => lines().filter(x => re.test(x)).length

await check('repeats: the same line is written once and counted, a different number is a different line', async () => {
  for (let i = 0; i < 500; i++) fromRenderer('control/warn', 'THREE.WebGLRenderer: same warning 123')
  T += 5000
  for (let i = 0; i < 100; i++) fromRenderer('control/warn', 'THREE.WebGLRenderer: same warning 123')
  fromRenderer('control/warn', 'frame 1 slow'); fromRenderer('control/warn', 'frame 2 slow')
  for (let i = 0; i < 3; i++) log.logLine('main/warn', 'dup from main')
  for (let i = 0; i < 3; i++) fromRenderer('output/health', 'frames=77 fps=0 stuck', OUTPUT)
  await flushed()   // quitting closes every window
  assert.equal(count(/same warning 123$/), 1, 'the first one, at the time it happened')
  assert.equal(count(/\[control\/warn\] THREE\.WebGLRenderer: same warning 123 \(×600 in 10 s\)$/), 1)
  assert.equal(count(/frame \d slow$/), 2)
  assert.equal(count(/\[main\/warn\] dup from main \(×3 in 10 s\)$/), 1)
  assert.equal(count(/frames=77 fps=0 stuck$/), 3, 'health beats are never collapsed: the gates compare them')
  // the window closes by itself, at the next line of any kind
  for (let i = 0; i < 50; i++) fromRenderer('control/warn', 'second burst')
  T += 11_000
  fromRenderer('idle', 'anything else')
  await sleep(350)   // the ordinary flush, not the one at quit
  assert.equal(count(/second burst \(×50 in 10 s\)$/), 1)
  assert.ok(lines().every(x => LINE.test(x)))
})

await check('budget: a renderer tag trips at 32 KB a minute, says so once, the others go on, and it recovers', async () => {
  T += 61_000
  for (let i = 0; i < 100; i++) { fromRenderer('noisy', `n=${i} ${'w'.repeat(1000)}`); if (i === 60) fromRenderer('quiet', 'still here') }
  await flushed()
  const kept = count(/ \[noisy\] n=\d+ /)
  assert.ok(kept >= 28 && kept <= 32, `about 32 KB of it: ${kept} lines`)
  assert.equal(count(/ \[log\] tag noisy rate-limited/), 1)
  assert.equal(count(/ \[quiet\] still here$/), 1)
  T += 61_000
  fromRenderer('noisy', 'back')
  await flushed()
  assert.equal(count(new RegExp(` \\[log\\] tag noisy rate-limit finito: ${100 - kept} righe scartate$`)), 1)
  assert.equal(count(/ \[noisy\] back$/), 1)
  // a window's console is a renderer too
  const on = {}
  log.logWindow({ webContents: { on: (ev, fn) => { on[ev] = fn } } }, 'fakewin')
  for (let i = 0; i < 100; i++) on['console-message']({ level: 'warning', message: `c=${i} ${'w'.repeat(1000)}`, lineNumber: 7, sourceId: 'file:///a/b.js' })
  on['console-message']({ level: 'info', message: 'an info line', lineNumber: 7, sourceId: 'file:///a/b.js' })
  await flushed()
  assert.equal(count(/ \[log\] tag fakewin\/warn rate-limited/), 1)
  assert.ok(count(/ \[fakewin\/warn\] c=\d+ w+ \(b\.js:7\)$/) <= 32)
  assert.ok(!text().includes('an info line'))
})

await check('with two outputs a line says which one: the second ends with uscita=N, the first is unchanged', async () => {
  const on = {}, SECOND = { id: 3 }
  log.logWindow({ webContents: { ...SECOND, on: (ev, fn) => { on[ev] = fn }, once: () => {} } }, 'output', 2)
  fromRenderer('output/health', 'frames=31 first', OUTPUT)
  fromRenderer('output/health', 'frames=32 second', SECOND)
  on['console-message']({ level: 'error', message: 'WebGL context LOST', lineNumber: 7, sourceId: 'file:///a/b.js' })
  on['render-process-gone']({}, { reason: 'crashed', exitCode: 5 })
  await flushed()
  const l = lines()
  assert.ok(l.some(x => x.endsWith('[output/health] frames=31 first')))
  assert.ok(l.some(x => x.endsWith('[output/health] frames=32 second uscita=2')))
  assert.ok(l.some(x => x.endsWith('[output/error] WebGL context LOST (b.js:7) uscita=2')))
  assert.ok(l.some(x => x.endsWith('[output/fatal] render process gone: crashed (exit 5) uscita=2')))
})

const header = () => readFileSync(join(LOGS, session()[0]), 'utf8').split('\n')[0]

await check('a flooded night: past the cap the first file and the end are kept, [show] and a main warning still land', async () => {
  const first = session()[0]
  assert.match(first, /^\d{8}-\d{6}\.log$/)
  assert.ok(header().includes('[log] DJtoGraphikz 9.9.9-test'))
  // six minutes of one warning per frame, each one different: the budget lets 32 KB a minute through
  for (let m = 0; m < 6; m++) {
    T += 61_000
    for (let i = 0; i < 3600; i++) fromRenderer('control/warn', `frame ${m}.${i} late ${'.'.repeat(120)}`)
  }
  T += 61_000
  ipc['log:show']({}, { bpm: 128, genre: 'afterflood', audio: 'AirPods di Massimiliano' })
  fromRenderer('output/health', 'frames=1 NOSIGNAL', OUTPUT)
  console.warn('[AudioAnalyzer] input in use: "MacBook" — FALLBACK')
  await flushed()
  const files = session()
  assert.equal(files.length, 3, 'the cap is three files here: ' + files.join(' '))
  assert.equal(files[0], first, 'the first file is never the one deleted')
  assert.ok(header().includes('[log] DJtoGraphikz 9.9.9-test'), 'the session header is still the first line')
  assert.ok(parseInt(files[2].slice(16)) > 3, 'the middle was rolled: ' + files.join(' '))
  const sizes = files.map(f => readFileSync(join(LOGS, f)).length)
  assert.ok(sizes.every(s => s < 16384 + 400), 'no file grows past its size: ' + sizes)
  const l = lines()
  assert.ok(l.every(x => LINE.test(x)))
  assert.ok(l.some(x => / \[log\] seguito di .* eliminato \d{8}-\d{6}-\d+\.log, restano l'inizio/.test(x)), 'the roll is declared')
  const tail = readFileSync(join(LOGS, files[2]), 'utf8')
  assert.match(tail, / \[show\] bpm=128 genre=afterflood audio="AirPods di •••"\n/)
  assert.match(tail, / \[output\/health\] frames=1 NOSIGNAL\n/)
  assert.match(tail, / \[main\/warn\] \[AudioAnalyzer\] input in use: "MacBook" — FALLBACK\n/)
  assert.ok(count(/ \[log\] tag control\/warn rate-limited/) >= 1)
})

await check('rotation from main: nothing lost or reordered in what is kept, a fatal is the last line', async () => {
  for (let i = 0; i < 1000; i++) log.logLine('output/health', `frames=${i} ${'.'.repeat(60)}`)
  log.logLine('output/fatal', 'render process gone: crashed')
  await flushed()
  const files = session()
  assert.equal(files.length, 3, files.join(' '))
  assert.match(files[0], /^\d{8}-\d{6}\.log$/)
  assert.ok(header().includes('[log] DJtoGraphikz 9.9.9-test'))
  const n = files.map(f => parseInt(f.slice(16)) || 1)
  assert.equal(n[2], n[1] + 1, 'the last two files follow each other')
  const sizes = files.map(f => readFileSync(join(LOGS, f)).length)
  assert.ok(sizes.every(s => s < 16384 + 400), 'no file grows past its size: ' + sizes)
  const l = files.slice(1).flatMap(f => readFileSync(join(LOGS, f), 'utf8').split('\n').filter(Boolean))
  assert.ok(l.every(x => LINE.test(x)))
  const frames = l.filter(x => x.startsWith('[output/health] frames=', 13) && x.endsWith('.'.repeat(60))).map(x => +x.split('frames=')[1].split(' ')[0])
  assert.ok(frames.length > 150 && frames.length < 1000, `the last two files of it (${frames.length} of 1000)`)
  assert.deepEqual(frames, frames.map((_, i) => 1000 - frames.length + i), 'the end, whole and in order')
  assert.ok(l.at(-1).includes('[output/fatal] render process gone'), 'a fatal goes straight to disk')
  assert.equal(await ipc['log:path'](), join(LOGS, files[2]), 'log:path is the file being written')
})

await check('diagnostic zip: opens with the app\'s own reader, holds this session, the previous one and info.json', async () => {
  writeFileSync(join(LOGS, session()[0].replace('.log', '-copy.log')), 'stray\n')   // not a file of this session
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
  const r = spawnSync('unzip', ['-tq', out], { encoding: 'utf8' })
  if (!r.error) assert.equal(r.status, 0, r.stdout + r.stderr)
})

await check('diagnostic zip: a second request within 5 s gets the same file, no second zip and no second window', async () => {
  const zips = () => readdirSync(DOWNLOADS).filter(f => f.endsWith('.zip'))
  const before = globalThis.__electron.shown
  assert.equal(globalThis.__electron.shownTimes, 1)
  const again = await Promise.all([ipc['log:bundle'](), ipc['log:bundle']()])
  assert.deepEqual(again, [before, before])
  assert.equal(globalThis.__electron.shownTimes, 1)
  assert.equal(zips().length, 1)
  T += 6000
  await sleep(1100)   // the name has the second in it
  const later = await ipc['log:bundle']()
  assert.notEqual(later, before)
  assert.equal(globalThis.__electron.shownTimes, 2)
  assert.equal(zips().length, 2)
})

await check('the Python gates read a session with a stray file next to it', async () => {
  const dir = join(dirname(dirname(HOME)), 'pylogs')
  mkdirSync(dir)
  for (const [f, body] of [['20261203-100000.log', 'one\n'], ['20261203-100000-2.log', 'two\n'], ['20261203-100000-10.log', 'ten\n'],
    ['20261203-100000-copy.log', 'COPY\n'], ['notes.log', 'NOTES\n']]) writeFileSync(join(dir, f), body)
  const py = `
import pathlib, re, sys
src = pathlib.Path(sys.argv[1]).read_text()
LOG_DIR = pathlib.Path(sys.argv[2])
exec(re.search(r"def session_text\\(log\\).*?\\n(?=\\n|\\S)", src, re.S).group(0))
for name in ["20261203-100000-10.log", "20261203-100000.log"]:
    assert session_text(LOG_DIR / name) == "one\\ntwo\\nten\\n", repr(session_text(LOG_DIR / name))
print("ok")
`
  for (const script of ['check-output.py', 'check-sweep.py', 'check-dryrun.py']) {
    const r = spawnSync('python3', ['-I', '-c', py, join(REPO, 'scripts', script), dir], { encoding: 'utf8' })
    assert.equal(r.stdout?.trim(), 'ok', `${script}: ${r.error || r.stderr}`)
  }
})

rmSync(dirname(dirname(HOME)), { recursive: true, force: true })
say(`check-log: ${checks} checks ok`)
process.exit(0)

import { app, BrowserWindow, screen, shell, ipcMain } from 'electron'
import { appendFileSync, mkdirSync, readdirSync, unlinkSync } from 'fs'
import { appendFile, readFile, writeFile } from 'fs/promises'
import { join } from 'path'
import { homedir, hostname, release, userInfo } from 'os'
import { deflateRaw } from 'zlib'
import { promisify } from 'util'

// Everything that happens in this app used to be invisible once the terminal
// was gone: the output window's errors were not forwarded anywhere, and a
// projector that fails on someone else's machine left no trace to look at.
// This writes one plain-text log per session, so a bug report is a file.
//
// Format, strict: every line is `HH:MM:SS.mmm [tag] message`, the tag is
// [A-Za-z0-9_/.-]{1,64}, the message has no line break (they become ` ⏎ `)
// and no control character. A session is `<YYYYMMDD-HHMMSS>.log`, then
// `<…>-2.log`, `<…>-3.log` once a file reaches the segment size.
//
// A night that floods (2026-12-03: one renderer warning per frame used to
// reach the session cap in ~45 minutes and silence everything after it) is
// held in three layers, in this order: an identical line is counted instead of
// rewritten (REPEAT_MS), a renderer tag has a byte budget per minute
// (TAG_BUDGET), and at the session cap the oldest file after the first is
// deleted, so the log never goes silent.

const LOG_DIR = join(homedir(), '.djtographikz', 'logs')
const KEEP_SESSIONS = 10
/** one file; a 5.5 hour night is 0.8MB, so a second file means something is looping */
let SEGMENT_BYTES = 5 * 1024 * 1024
/**
 * Files per session on disk. At the cap the session does not stop: the oldest
 * file that is not the first is deleted and writing goes on in a new one, so
 * the start (header, startup, displays) and the END of the night are always
 * there, and what a flood costs is its own middle. Chosen over "past the cap
 * only a whitelist of tags": no list to keep in step with the tags, and the
 * error nobody thought to whitelist is still written at 4 a.m.
 * Worst case on disk: MAX_SEGMENTS × SEGMENT_BYTES = 25 MB per session (each
 * file can exceed its size by one line, ≤ 12 KB), 250 MB for KEEP_SESSIONS.
 */
let MAX_SEGMENTS = 5
/** an identical line (same tag, same message) inside this window is counted, not written */
const REPEAT_MS = 10_000
/** distinct lines watched for repeats at once; past this a line is written as it comes */
const REPEAT_KEYS = 64
/**
 * Bytes a renderer tag may write per minute. A whole 5.5 hour night is 2.4 KB
 * a minute over all tags; a warning per frame is 540.
 */
const TAG_BUDGET = 32 * 1024
const TAG_WINDOW_MS = 60_000

/** `YYYYMMDD-HHMMSS`, the part every file of this session starts with */
let session = ''
let segment = 1
let logFile = ''
/** bytes handed to the writer for the current file — counted here, no stat per line */
let written = 0
const MAX_LINE = 4000
/** lines waiting for the next flush; the show never waits on the disk */
let pending: string[] = []
let flushTimer: NodeJS.Timeout | null = null
const FLUSH_MS = 250

/** check-log.mjs only: megabytes are slow to fill in a test */
export function setLogLimitsForTest(segmentBytes: number, segments: number) {
  SEGMENT_BYTES = segmentBytes
  MAX_SEGMENTS = segments
}

function stamp(): string {
  const d = new Date()
  const p = (n: number, w = 2) => String(n).padStart(w, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`
}

const HOME = homedir()
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** the home as it shows up in JSON (doubled backslashes) and in file:// URLs */
const HOME_FORMS = [...new Set([HOME, HOME.replace(/\\/g, '\\\\'), HOME.replace(/\\/g, '/'), encodeURI(HOME.replace(/\\/g, '/'))])]
  .filter(h => h.length > 1)
  .map(h => new RegExp(esc(h), 'gi'))

/** this machine's name (with and without `.local`) and the OS user: both are usually the owner's name */
const OWN_NAMES = (() => {
  const names: string[] = []
  try { const h = hostname(); names.push(h, h.replace(/\.(local|lan|home)$/i, '')) } catch { /* no name */ }
  try { names.push(userInfo().username) } catch { /* no passwd entry */ }
  return [...new Set(names.filter(Boolean))].sort((a, b) => b.length - a.length)
})()
const alt = (names: string[]) => names.map(esc).join('|')
// An ordinary word ("user", "main") is left alone outside paths: masking it
// would eat the log itself. A name under 4 letters ("max", "ugo") is masked
// only as a name is written, capitalised ("Max"): lowercase it is too often a word.
const ORDINARY = /^(user|admin|root|home|guest|test|main|output|control|localhost)$/i
const WORD_NAMES = OWN_NAMES.filter(n => n.length >= 4 && !ORDINARY.test(n))
const SHORT_NAMES = OWN_NAMES.filter(n => n.length >= 2 && n.length < 4 && /^\p{L}+$/u.test(n) && !ORDINARY.test(n))
  .map(n => n[0].toUpperCase() + n.slice(1).toLowerCase())
const OWN_WORD = WORD_NAMES.length ? new RegExp(`(?<![\\p{L}\\p{N}_])(?:${alt(WORD_NAMES)})(?![\\p{L}\\p{N}_])`, 'giu') : null
const OWN_SHORT = SHORT_NAMES.length ? new RegExp(`(?<![\\p{L}\\p{N}_])(?:${alt(SHORT_NAMES)})(?![\\p{L}\\p{N}_])`, 'gu') : null
const OWN_VOLUME = OWN_NAMES.length ? new RegExp(`(/Volumes/)(?:${alt(OWN_NAMES)})(?=[/\\s"']|$)`, 'gi') : null

// Device labels: macOS writes the owner's name in them ("AirPods di Mario",
// "Mario's iPhone Microphone") and they are logged by `input in use:` and
// `[show] audio=`. The kind of device stays, it is what a diagnosis needs.
// Apple's kinds take a name in any case; any other maker ("Bose QC35 di Anna",
// "Ugo's Sony WH-1000XM4") is a capitalised word before a capitalised name,
// so Italian prose ("tetto di 5 file", "Errore di compilazione") is left alone.
const KIND = 'AirPods(?: Pro| Max)?|iPhone|iPad|MacBook(?: Pro| Air)?|iMac|Mac(?: mini| Studio| Pro)?|Apple Watch|HomePod(?: mini)?'
const BRAND = `\\p{Lu}[\\p{L}\\p{N}+-]*`
const NAME_WORD = `[\\p{L}\\p{N}._'’-]+`
const CAP_NAME = `\\p{Lu}${NAME_WORD.slice(0, -1)}*`
const LABEL_IT = new RegExp(`\\b(${KIND}) di (?!(?:${KIND})\\b)${NAME_WORD}(?: ${NAME_WORD}){0,3}`, 'giu')
// not after a slash: "/Volumes/SSD di Mario/…" is a path, it stays findable
const LABEL_IT_ANY = new RegExp(`(?<![/\\\\\\p{L}\\p{N}_])(${BRAND}) di (?!(?:${KIND})\\b)${CAP_NAME}(?: ${CAP_NAME}){0,3}`, 'gu')
const LABEL_EN = new RegExp(`(?:\\p{Lu}[\\p{L}\\p{N}._-]* ){0,3}[\\p{L}\\p{N}._-]+(['’]s (?:${KIND}|${BRAND}))(?![\\p{L}\\p{N}_])`, 'gu')
/**
 * A home directory that is not ours, or ours spelled differently. A Windows
 * user name may hold spaces ("Mario Rossi"): there it runs to the next
 * backslash. A path inside an http(s) URL is a route, not a home: untouched.
 */
const HOME_PATHS = /https?:\/\/[^\s"'<>]+|(\\Users\\{1,2}(?!~))[^/\\"'<>:|?*\r\n]+(?=\\)|((?:\/Users\/|\/home\/|\\Users\\{1,2})(?!~))[^/\\\s"'<>:]+/gi

/**
 * What must not be in a file that gets sent around for diagnosis: the user
 * name inside paths and device labels, the machine's name, the remote's
 * pairing code, the output token and its cookie. Applied in
 * `logLine`, the one place that writes, and again on the files that go in the
 * diagnostic zip (a session written by an older version is not redacted).
 * Idempotent.
 */
export function redact(s: string): string {
  for (const re of HOME_FORMS) s = s.replace(re, '~')
  // somebody else's home, or ours spelled in a way the list above missed
  s = s.replace(HOME_PATHS, (m, win, any) => win || any ? (win || any) + '~' : m)
  if (OWN_VOLUME) s = s.replace(OWN_VOLUME, '$1•••')
  if (OWN_WORD) s = s.replace(OWN_WORD, '•••')
  if (OWN_SHORT) s = s.replace(OWN_SHORT, '•••')
  return s
    .replace(LABEL_IT, '$1 di •••')
    .replace(LABEL_IT_ANY, '$1 di •••')
    .replace(LABEL_EN, '•••$1')
    .replace(/(pairing code|codice(?: di accoppiamento)?)(\W{0,3})\d{6}\b/gi, '$1$2••••••')
    .replace(/\b(\w*token|secret|password|djg-out)=[^;&\s"'<>)]+/gi, '$1=•••')
    .replace(/\b(Bearer)\s+[\w.~+/=-]+/gi, '$1 •••')
}

/** the tag as it is written: a renderer's tag is validated on THIS form, never on the one before the cut */
const cleanTag = (tag: string) => tag.slice(0, 64).replace(/[^\w/.-]/g, '_') || '_'

/** One line on disk per call, whatever is in the arguments */
function format(tag: string, message: string): string {
  const t = cleanTag(tag)
  let m = redact(message).replace(/\r\n?|[\n\u2028\u2029]/g, ' ⏎ ').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, ' ')
  if (m.length > MAX_LINE) m = m.slice(0, MAX_LINE) + '…'
  return `${stamp()} [${t}] ${m}\n`
}

const segmentName = (n: number) => `${session}${n > 1 ? `-${n}` : ''}.log`

function flush() {
  flushTimer = null
  if (!pending.length) return
  const s = pending.join('')
  pending = []
  appendFile(logFile, s).catch(() => { /* disk full / permissions — never break the show for a log */ })
}

/** Whatever is still buffered, written now (quit, crash, change of file) */
function flushSync() {
  if (flushTimer) { clearTimeout(flushTimer); flushTimer = null }
  if (!pending.length) return
  const s = pending.join('')
  pending = []
  try { appendFileSync(logFile, s) } catch { /* see flush */ }
}

/**
 * Buffered: a renderer in a warning loop (one per frame) used to cost main a
 * stat and a sync append per line, ~240 syscalls a second on the thread that
 * routes the show. Lines are batched and written off-thread every 250ms;
 * `/fatal` lines go straight to disk. A full file is closed and the session
 * goes on in the next one; at MAX_SEGMENTS the oldest file after the first is
 * deleted (see MAX_SEGMENTS): a logger in a loop must not fill the disk, and
 * the end of the night is exactly what the file is for.
 */
function write(line: string, sync = false) {
  written += Buffer.byteLength(line)
  if (written > SEGMENT_BYTES) {
    const next = segmentName(segment + 1)
    pending.push(format('log', `file pieno, la sessione continua in ${next}`))
    flushSync()   // the old file gets its last lines before the name changes
    segment++
    logFile = join(LOG_DIR, next)
    // on disk: the first file and the last MAX_SEGMENTS - 1
    const old = segment - (MAX_SEGMENTS - 1)
    let rolled = ''
    if (old > 1) {
      try { unlinkSync(join(LOG_DIR, segmentName(old))) } catch { /* already gone */ }
      rolled = ` — tetto di ${MAX_SEGMENTS} file da ${(SEGMENT_BYTES / 1048576).toFixed(1)}MB: eliminato ${segmentName(old)}, restano l'inizio (${segmentName(1)}) e la fine della sessione`
    }
    const head = format('log', `seguito di ${segmentName(segment - 1)}${rolled}`)
    pending.push(head)
    written = Buffer.byteLength(head) + Buffer.byteLength(line)
  }
  pending.push(line)
  if (sync) flushSync()
  else if (!flushTimer) flushTimer = setTimeout(flush, FLUSH_MS)
}

/** lines seen in the last REPEAT_MS: `n` is how many times, the first one is already in the file */
const repeats = new Map<string, { tag: string; message: string; n: number; t0: number; renderer: boolean }>()
/** per renderer tag: bytes written in the current minute, lines refused since it tripped */
const budgets = new Map<string, { t0: number; bytes: number; dropped: number }>()
let nextSweep = 0

function put(tag: string, message: string, renderer: boolean, now: number) {
  if (renderer) {
    // past 64 tags the rest share one budget: inventing tags is not a way around it
    const key = budgets.has(tag) || budgets.size < 64 ? tag : '*'
    let b = budgets.get(key)
    if (!b) budgets.set(key, b = { t0: now, bytes: 0, dropped: 0 })
    if (b.dropped) { b.dropped++; return }   // before `format`: a refused line costs a map lookup, not a redaction
    const line = format(tag, message)
    if ((b.bytes += Buffer.byteLength(line)) > TAG_BUDGET) {
      b.dropped = 1
      write(format('log', `tag ${key} rate-limited: oltre ${TAG_BUDGET / 1024} KB in un minuto, le sue righe sono scartate fino alla fine del minuto`))
    } else write(line)
    return
  }
  write(format(tag, message))
}

/**
 * Closes what has run out: a window of repeats becomes one `(×N in 10 s)`
 * line, a tripped budget says how much it refused. `Infinity` closes all.
 */
function sweep(now: number) {
  const over = (t0: number, ms: number) => now - t0 >= ms || now < t0   // `now < t0`: the clock was set back
  for (const [k, b] of budgets) {
    if (!over(b.t0, TAG_WINDOW_MS)) continue
    budgets.delete(k)
    if (b.dropped) write(format('log', `tag ${k} rate-limit finito: ${b.dropped} righe scartate`))
  }
  for (const [k, r] of repeats) {
    if (!over(r.t0, REPEAT_MS)) continue
    repeats.delete(k)
    // N counts the first one too; the message is cut so the count is never what MAX_LINE cuts off
    if (r.n > 1) put(r.tag, `${r.message.length > 200 ? r.message.slice(0, 200) + '…' : r.message} (×${r.n} in ${REPEAT_MS / 1000} s)`, r.renderer, now)
  }
}

function emit(tag: string, message: string, renderer: boolean) {
  if (!logFile) return
  try {
    const now = Date.now()
    // a renderer never writes a fatal: `renderer` wins over whatever the tag says
    if (!renderer && tag.endsWith('/fatal')) {
      sweep(Infinity)   // the counts first, so the fatal is the last line
      write(format(tag, message), true)
      return
    }
    // once a second at most: the two maps are small, the lines can be many
    if (now >= nextSweep || now < nextSweep - 1000) { nextSweep = now + 1000; sweep(now) }
    // output/health is never collapsed: the gates compare consecutive beats,
    // and a frame counter that stands still is exactly what they look for
    if (tag !== 'output/health') {
      const key = tag + '\n' + message
      const r = repeats.get(key)
      if (r) { r.n++; return }
      if (repeats.size < REPEAT_KEYS) repeats.set(key, { tag, message, n: 1, t0: now, renderer })
    }
    put(tag, message, renderer, now)
  } catch { /* a log line never throws into the show */ }
}

/** A line from main. `<name>/fatal` goes straight to disk. */
export function logLine(tag: string, message: string) {
  emit(tag, message, false)
}

/** A line whose text a renderer decides (the bridge, a window's console): it counts against its tag's budget */
function logRenderer(tag: string, message: string) {
  emit(tag, message.slice(0, 4 * MAX_LINE), true)
}

/** webContents id -> window name, and the ` uscita=N` its lines end with: who sent a `log:renderer` line, decided by main, never by the tag */
const WINDOWS = new Map<number, { name: string; where: string }>()

/**
 * Attach a window's console output (and crashes) to the session log. From the
 * second output on, every line ends with ` uscita=N`: same tag, another wall.
 */
export function logWindow(win: BrowserWindow, name: string, outputId = 1) {
  const where = outputId > 1 ? ` uscita=${outputId}` : ''
  const id = win.webContents.id
  if (typeof id === 'number') {
    WINDOWS.set(id, { name, where })
    win.webContents.once?.('destroyed', () => WINDOWS.delete(id))
  }
  win.webContents.on('console-message', ({ level, message, lineNumber, sourceId }) => {
    // level: debug, info, warning, error — keep warnings and up.
    // This is the one place renderer output is recorded: index.ts used to
    // log the same messages again through console.error (twice the I/O).
    if (level !== 'warning' && level !== 'error') return
    const src = sourceId ? ` (${sourceId.split('/').pop()}:${lineNumber})` : ''
    logRenderer(`${name}/${level === 'error' ? 'error' : 'warn'}`, message + src + where)
    // in dev the terminal still shows renderer errors, without re-entering the log
    if (level === 'error' && !app.isPackaged) process.stderr.write(`[${name.toUpperCase()} ERROR] ${message}${src}\n`)
  })
  win.webContents.on('render-process-gone', (_e, d) =>
    logLine(`${name}/fatal`, `render process gone: ${d.reason} (exit ${d.exitCode})${where}`))
  win.webContents.on('did-fail-load', (_e, code, desc) =>
    logLine(`${name}/fatal`, `did-fail-load ${code} ${desc}${where}`))
  win.webContents.on('unresponsive', () => logLine(`${name}/warn`, `window unresponsive${where}`))
  win.webContents.on('responsive', () => logLine(`${name}/warn`, `window responsive again${where}`))
}

/** Snapshot of the display topology and where the windows actually sit */
export function logDisplayState(label: string, control: BrowserWindow | null, output: BrowserWindow | null) {
  try {
    const displays = screen.getAllDisplays().map(d => ({
      id: d.id, bounds: d.bounds, scale: d.scaleFactor, internal: (d as any).internal,
      primary: d.id === screen.getPrimaryDisplay().id,
    }))
    logLine('displays', `${label} ${JSON.stringify(displays)}`)
    for (const [name, w] of [['control', control], ['output', output]] as const) {
      if (!w || w.isDestroyed()) { logLine('window', `${name}: assente`); continue }
      const b = w.getBounds()
      logLine('window', `${name}: ${JSON.stringify({
        bounds: b, visible: w.isVisible(), minimized: w.isMinimized(),
        simpleFullScreen: w.isSimpleFullScreen(), fullScreen: w.isFullScreen(),
        onDisplay: screen.getDisplayMatching(b).id,
      })}`)
    }
  } catch (e: any) {
    logLine('displays', `snapshot failed: ${e?.message}`)
  }
}

/** `YYYYMMDD-HHMMSS` of a log file name: all the files of one session share it */
const sessionOf = (file: string) => file.slice(0, 15)
/** the files of one session in the order they were written (`.log`, `-2.log`, …) */
const segmentsOf = (files: string[], id: string) => files.filter(f => sessionOf(f) === id)
  .sort((a, b) => (parseInt(a.slice(16)) || 1) - (parseInt(b.slice(16)) || 1))
/** anything else in the folder (`notes.log`, `<session>-copy.log`) is not ours: not counted, not pruned, not zipped */
const SESSION_FILE = /^\d{8}-\d{6}(-\d+)?\.log$/
const listLogs = () => readdirSync(LOG_DIR).filter(f => SESSION_FILE.test(f))

// ponytail: minimal ZIP writer (deflate), the counterpart of `unzipEntries` in
// ipc-handlers.ts — a zip library is overkill for a handful of text files.
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function crc32(buf: Buffer): number {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
const deflateRawP = promisify(deflateRaw)
export async function zipFiles(files: { name: string; data: Buffer }[]): Promise<Buffer> {
  const d = new Date()
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)
  const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()
  const local: Buffer[] = []
  const central: Buffer[] = []
  let offset = 0
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8')
    const body = await deflateRawP(f.data)   // off the main thread: a full session is megabytes
    // version 20, flag 0x0800 (UTF-8 names), method 8, time, date, crc, sizes, name length, no extra
    const meta = Buffer.alloc(26)
    meta.writeUInt16LE(20, 0); meta.writeUInt16LE(0x0800, 2); meta.writeUInt16LE(8, 4)
    meta.writeUInt16LE(time, 6); meta.writeUInt16LE(date, 8); meta.writeUInt32LE(crc32(f.data), 10)
    meta.writeUInt32LE(body.length, 14); meta.writeUInt32LE(f.data.length, 18); meta.writeUInt16LE(name.length, 22)
    const lh = Buffer.alloc(4); lh.writeUInt32LE(0x04034b50, 0)
    local.push(lh, meta, name, body)
    // central record: signature, made-by, the same 26 bytes, comment/disk/attributes at zero, offset
    const ch = Buffer.alloc(6); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4)
    const rest = Buffer.alloc(14); rest.writeUInt32LE(offset, 10)
    central.push(ch, meta, rest, name)
    offset += 30 + name.length + body.length
  }
  const dir = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16)
  return Buffer.concat([...local, dir, end])
}

/**
 * The file a user attaches to a bug report: this session's log, the one
 * before it, and what the machine is. No settings, no presets, no media.
 * Returns the path of the zip in Downloads, or null if it could not be made.
 */
/** `redact` over a whole file, a slice of lines at a time: a 5 MB segment in one go holds the main thread */
async function redactText(text: string): Promise<string> {
  let out = ''
  for (let i = 0; i < text.length;) {
    let j = text.indexOf('\n', i + 262144)
    j = j < 0 ? text.length : j + 1
    out += redact(text.slice(i, j))
    i = j
    await new Promise(r => setImmediate(r))
  }
  return out
}

/** the last zip asked for: a request within BUNDLE_EVERY_MS of it gets the same one (each costs a zip and a file manager window) */
let bundle: Promise<string | null> | null = null
let bundleAt = -Infinity
const BUNDLE_EVERY_MS = 5000

async function writeDiagnostics(): Promise<string | null> {
  try {
    sweep(Infinity)
    flushSync()
    const files: { name: string; data: Buffer }[] = []
    if (session) {
      const all = listLogs()
      const previous = [...new Set(all.map(sessionOf))].sort().filter(id => id < session).pop()
      for (const f of [...segmentsOf(all, session), ...(previous ? segmentsOf(all, previous) : [])]) {
        // redacted again: the previous session may come from a version that wrote everything
        try { files.push({ name: f, data: Buffer.from(await redactText(await readFile(join(LOG_DIR, f), 'utf8'))) }) } catch { /* pruned meanwhile */ }
      }
    }
    let gpu: unknown = null
    try {
      const info: any = await Promise.race([app.getGPUInfo('basic'), new Promise(r => setTimeout(r, 2000))])
      gpu = info?.gpuDevice ?? null
    } catch { /* no GPU process to ask */ }
    const primary = screen.getPrimaryDisplay().id
    const info = {
      app: app.getVersion(), packaged: app.isPackaged,
      platform: process.platform, arch: process.arch, os: release(),
      electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node,
      // no `label`: it is the monitor's name, and on some systems the machine's
      displays: screen.getAllDisplays().map(d => ({
        size: d.size, scale: d.scaleFactor, rotation: d.rotation, hz: d.displayFrequency,
        internal: d.internal, primary: d.id === primary,
      })),
      gpu,
      logs: files.map(f => f.name),
      created: new Date().toISOString(),
    }
    files.push({ name: 'info.json', data: Buffer.from(JSON.stringify(info, null, 2)) })
    const d = new Date()
    const p = (n: number) => String(n).padStart(2, '0')
    const out = join(app.getPath('downloads'),
      `djtographikz-diagnostica-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.zip`)
    await writeFile(out, await zipFiles(files))
    logLine('log', `pacchetto diagnostico scritto: ${out}`)
    shell.showItemInFolder(out)
    return out
  } catch (e: any) {
    logLine('log', `pacchetto diagnostico fallito: ${e?.message}`)
    return null
  }
}

/**
 * Tags only main writes: a renderer asking for one gets `renderer/<tag>` with
 * its slashes turned into dots. Tested on the tag as written (after the cut to
 * 64) and without regard to case: `xxx…/fatalZZ` cut to `…/fatal`, and
 * `Main/error`, used to pass.
 */
const MAIN_ONLY = /^(main|log|displays|window|show)(\/|$)|(^|\/)fatal$/i
/** the windows `logWindow` names in index.ts: their tags belong to them alone, even before the window exists */
const WINDOW_TAG = /^(control|output)$/i
/** the fields of a `[show]` line, in the order they are written */
const SHOW_FIELDS = ['bpm', 'bpmMode', 'vj', 'genre', 'phase', 'audio', 'step'] as const
const SHOW_EVERY_MS = 20_000
let lastShow = -Infinity

export function setupDebugLog() {
  try {
    mkdirSync(LOG_DIR, { recursive: true })
    // keep only the last N sessions, each with all of its files
    const old = listLogs()
    const sessions = [...new Set(old.map(sessionOf))].sort()
    const gone = new Set(sessions.slice(0, Math.max(0, sessions.length - KEEP_SESSIONS + 1)))
    for (const f of old) {
      if (!gone.has(sessionOf(f))) continue
      try { unlinkSync(join(LOG_DIR, f)) } catch { /* in use */ }
    }
    const d = new Date()
    session = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}` +
      `-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}${String(d.getSeconds()).padStart(2, '0')}`
    segment = 1
    logFile = join(LOG_DIR, segmentName(1))
    const head = format('log', `DJtoGraphikz ${app.getVersion()} — ${process.platform} ${process.arch} — ${d.toISOString()}`)
    appendFileSync(logFile, head)
    written = Buffer.byteLength(head)
  } catch {
    // No file (home read-only, disk full): everything below still gets wired.
    // Returning here used to leave the process without uncaughtException and
    // unhandledRejection handlers — a late socket error then closed the app —
    // and `log:path` without a handler. logLine is a no-op with no file.
    logFile = ''
    session = ''
  }

  // main-process console also goes to the file
  for (const level of ['log', 'warn', 'error'] as const) {
    const original = console[level].bind(console)
    console[level] = (...args: unknown[]) => {
      original(...args)
      logLine(`main/${level}`, args.map(a => {
        if (typeof a === 'string') return a
        if (a instanceof Error) return a.stack || a.message   // JSON.stringify gives {} for an Error
        try { return JSON.stringify(a) } catch { return String(a) }
      }).join(' '))
    }
  }

  process.on('uncaughtException', e => logLine('main/fatal', `uncaught: ${e?.stack || e}`))
  process.on('unhandledRejection', e => logLine('main/fatal', `unhandled rejection: ${e instanceof Error ? e.stack || e.message : e}`))
  app.on('before-quit', () => { try { sweep(Infinity) } catch { /* quitting anyway */ } flushSync() })

  ipcMain.handle('log:path', () => logFile)
  ipcMain.on('log:open', () => { if (logFile) shell.showItemInFolder(logFile) })
  // strings only; `format` in logLine keeps tag and message on one line and
  // caps them. Main's own tags are refused, so a line that says [main/…] or
  // […/fatal] was written by main. A tag that names a window ("output/health")
  // is kept only when that window sent it: the sender comes from `event.sender`,
  // so the control window cannot forge the projector's heartbeat.
  ipcMain.on('log:renderer', (e, tag: unknown, message: unknown) => {
    if (typeof tag !== 'string' || typeof message !== 'string') return
    const t = cleanTag(tag)
    const { name: who, where = '' } = WINDOWS.get(e?.sender?.id) ?? {}
    const claimed = t.split('/')[0]
    const forged = MAIN_ONLY.test(t) || (WINDOW_TAG.test(claimed) && claimed !== who)
    // under renderer/, whoever sent it: `output/fatal` from a window must not come out as a window's own tag
    logRenderer(forged ? `renderer/${who ? `${who}.` : ''}${t.replace(/\//g, '.')}` : t, message + where)
  })
  // What the show was doing, so a log can answer "which BPM, which phase,
  // which input" hours later. One line every 20s at most, whoever asks.
  ipcMain.on('log:show', (_e, fields: unknown) => {
    if (!fields || typeof fields !== 'object') return
    const now = Date.now()
    if (now - lastShow < SHOW_EVERY_MS) return
    const parts: string[] = []
    for (const k of SHOW_FIELDS) {
      const v = (fields as Record<string, unknown>)[k]
      if (typeof v === 'number' && Number.isFinite(v)) parts.push(`${k}=${Math.round(v * 10) / 10}`)
      else if (typeof v === 'boolean') parts.push(`${k}=${v ? 'on' : 'off'}`)
      else if (typeof v === 'string' && v) parts.push(`${k}=${/^[\w./:+-]+$/.test(v) ? v : JSON.stringify(v.slice(0, 80))}`)
    }
    if (!parts.length) return
    lastShow = now
    logLine('show', parts.join(' '))
  })
  ipcMain.handle('log:bundle', () => {
    const now = Date.now()
    if (!bundle || now - bundleAt >= BUNDLE_EVERY_MS || now < bundleAt) { bundleAt = now; bundle = writeDiagnostics() }
    return bundle
  })

  if (logFile) console.log('[Log] sessione registrata in', logFile)
  else console.warn('[Log] cartella dei log non scrivibile: sessione senza file')
}

export function getLogPath(): string { return logFile }

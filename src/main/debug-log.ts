import { app, BrowserWindow, screen, shell, ipcMain } from 'electron'
import { appendFileSync, mkdirSync, readdirSync, unlinkSync } from 'fs'
import { appendFile, readFile, writeFile } from 'fs/promises'
import { join } from 'path'
import { homedir, release } from 'os'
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

const LOG_DIR = join(homedir(), '.djtographikz', 'logs')
const KEEP_SESSIONS = 10
/** one file; a 5.5 hour night is 0.8MB, so a second file means something is looping */
let SEGMENT_BYTES = 5 * 1024 * 1024
/** files per session: past the last one only `/fatal` lines are written */
let MAX_SEGMENTS = 5

/** `YYYYMMDD-HHMMSS`, the part every file of this session starts with */
let session = ''
let segment = 1
let logFile = ''
let dropped = false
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
/** the home as it shows up in JSON (doubled backslashes) and in file:// URLs */
const HOME_FORMS = [...new Set([HOME, HOME.replace(/\\/g, '\\\\'), HOME.replace(/\\/g, '/'), encodeURI(HOME.replace(/\\/g, '/'))])]
  .filter(h => h.length > 1)
  .map(h => new RegExp(h.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'))

/**
 * What must not be in a file that gets sent around for diagnosis: the user
 * name inside paths, the remote's pairing code, the output token. Applied in
 * `logLine`, the one place that writes, and again on the files that go in the
 * diagnostic zip (a session written by an older version is not redacted).
 * Idempotent.
 */
export function redact(s: string): string {
  for (const re of HOME_FORMS) s = s.replace(re, '~')
  return s
    // somebody else's home, or ours spelled in a way the list above missed
    .replace(/((?:\/Users\/|\/home\/|\\Users\\{1,2})(?!~))[^/\\\s"'<>:]+/gi, '$1~')
    .replace(/(pairing code|codice(?: di accoppiamento)?)(\W{0,3})\d{6}\b/gi, '$1$2••••••')
    .replace(/\b(\w*token|secret|password)=[^&\s"'<>)]+/gi, '$1=•••')
    .replace(/\b(Bearer)\s+[\w.~+/=-]+/gi, '$1 •••')
}

/** One line on disk per call, whatever is in the arguments */
function format(tag: string, message: string): string {
  const t = tag.replace(/[^\w/.-]/g, '_').slice(0, 64) || '_'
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
 * goes on in the next one; past the last file only `/fatal` lines are written
 * — a crash at the end of the night is exactly what the file is for, and a
 * logger in a loop must not fill the disk.
 */
export function logLine(tag: string, message: string) {
  if (!logFile) return
  const fatal = tag.endsWith('/fatal')
  if (dropped && !fatal) return
  const line = format(tag, message)
  written += Buffer.byteLength(line)
  if (written > SEGMENT_BYTES && !dropped) {
    if (segment < MAX_SEGMENTS) {
      const next = segmentName(segment + 1)
      pending.push(format('log', `file pieno, la sessione continua in ${next}`))
      flushSync()   // the old file gets its last lines before the name changes
      segment++
      logFile = join(LOG_DIR, next)
      const head = format('log', `seguito di ${segmentName(segment - 1)} (file ${segment} di ${MAX_SEGMENTS} al massimo)`)
      pending.push(head)
      written = Buffer.byteLength(head) + Buffer.byteLength(line)
    } else {
      dropped = true
      pending.push(format('log', `tetto di ${MAX_SEGMENTS} file da ${(SEGMENT_BYTES / 1048576).toFixed(1)}MB raggiunto: da qui solo i fatal`))
    }
  }
  pending.push(line)
  if (fatal) flushSync()
  else if (!flushTimer) flushTimer = setTimeout(flush, FLUSH_MS)
}

/** Attach a window's console output (and crashes) to the session log */
export function logWindow(win: BrowserWindow, name: string) {
  win.webContents.on('console-message', (_e, level, message, line, sourceId) => {
    // level: 0 verbose, 1 info, 2 warning, 3 error — keep warnings and up.
    // This is the one place renderer output is recorded: index.ts used to
    // log the same messages again through console.error (twice the I/O).
    if (level < 2) return
    const src = sourceId ? ` (${sourceId.split('/').pop()}:${line})` : ''
    logLine(`${name}/${level >= 3 ? 'error' : 'warn'}`, message + src)
    // in dev the terminal still shows renderer errors, without re-entering the log
    if (level >= 3 && !app.isPackaged) process.stderr.write(`[${name.toUpperCase()} ERROR] ${message}${src}\n`)
  })
  win.webContents.on('render-process-gone', (_e, d) =>
    logLine(`${name}/fatal`, `render process gone: ${d.reason} (exit ${d.exitCode})`))
  win.webContents.on('did-fail-load', (_e, code, desc) =>
    logLine(`${name}/fatal`, `did-fail-load ${code} ${desc}`))
  win.webContents.on('unresponsive', () => logLine(`${name}/warn`, 'window unresponsive'))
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
const listLogs = () => readdirSync(LOG_DIR).filter(f => f.endsWith('.log'))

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
async function writeDiagnostics(): Promise<string | null> {
  try {
    flushSync()
    const files: { name: string; data: Buffer }[] = []
    if (session) {
      const all = listLogs()
      const previous = [...new Set(all.map(sessionOf))].sort().filter(id => id < session).pop()
      for (const f of [...segmentsOf(all, session), ...(previous ? segmentsOf(all, previous) : [])]) {
        // redacted again: the previous session may come from a version that wrote everything
        try { files.push({ name: f, data: Buffer.from(redact(await readFile(join(LOG_DIR, f), 'utf8'))) }) } catch { /* pruned meanwhile */ }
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

/** Tags only main writes: a renderer asking for one gets `renderer/<tag>` */
const MAIN_ONLY = /^(main|log|displays|window|show)(\/|$)|\/fatal$/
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
    dropped = false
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
      if (dropped) return   // past the cap: no stringify for nothing
      logLine(`main/${level}`, args.map(a => {
        if (typeof a === 'string') return a
        if (a instanceof Error) return a.stack || a.message   // JSON.stringify gives {} for an Error
        try { return JSON.stringify(a) } catch { return String(a) }
      }).join(' '))
    }
  }

  process.on('uncaughtException', e => logLine('main/fatal', `uncaught: ${e?.stack || e}`))
  process.on('unhandledRejection', e => logLine('main/fatal', `unhandled rejection: ${e instanceof Error ? e.stack || e.message : e}`))
  app.on('before-quit', flushSync)

  ipcMain.handle('log:path', () => logFile)
  ipcMain.on('log:open', () => { if (logFile) shell.showItemInFolder(logFile) })
  // strings only; `format` in logLine keeps tag and message on one line and
  // caps them. Main's own tags are refused, so a line that says [main/…] or
  // […/fatal] was written by main.
  ipcMain.on('log:renderer', (_e, tag: unknown, message: unknown) => {
    if (typeof tag !== 'string' || typeof message !== 'string') return
    logLine(MAIN_ONLY.test(tag) ? `renderer/${tag.replace(/\//g, '.')}` : tag, message.slice(0, 4 * MAX_LINE))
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
  ipcMain.handle('log:bundle', () => writeDiagnostics())

  if (logFile) console.log('[Log] sessione registrata in', logFile)
  else console.warn('[Log] cartella dei log non scrivibile: sessione senza file')
}

export function getLogPath(): string { return logFile }

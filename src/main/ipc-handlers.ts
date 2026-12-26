import { app, BrowserWindow, ipcMain, dialog, net, shell } from 'electron'
import { readFileSync, mkdirSync, mkdtempSync, existsSync, readdirSync, unlinkSync, lstatSync, realpathSync } from 'fs'
import { statfs, readFile, writeFile, copyFile, readdir, rename, stat, rm, open, realpath, constants } from 'fs/promises'
import { basename, dirname, join, relative, isAbsolute } from 'path'
import { homedir, tmpdir } from 'os'
import { execFile } from 'child_process'
import { promisify } from 'util'
import { IMAGE_NATIVE, IMAGE_CONVERT, VIDEO_EXT, MODEL_EXT, CONVERT_RE, SEQ_RE, SEQ_CONVERT_RE, imageMime } from '../shared/mediaFormats'
import { sortNatural } from '../shared/imageSequence'
import { inflateRawSync } from 'zlib'
import { loadAllPlugins, type PluginFs } from '../shared/plugins'
import { BACKUP_DIR } from './backupStore'
import { logLine } from './debug-log'
import { sweepSequences } from './seqSweep'

const USER_DATA_DIR = join(homedir(), '.djtographikz')
const ASSETS_DIR = join(USER_DATA_DIR, 'assets')
const ISF_DIR = join(USER_DATA_DIR, 'isf')
const PLUGINS_DIR = join(USER_DATA_DIR, 'plugins')
/**
 * EXR/TIFF sequences converted to PNG. Not in tmpdir: a deck clip keeps
 * these paths in its saved settings and must still play next week.
 * Cleaned at startup: a folder goes when nothing has used it for 90 days (seqSweep.ts).
 */
const SEQ_DIR = join(USER_DATA_DIR, 'sequences')

// sips runs OUT of process and the main thread must not wait for it: while a
// sync spawn converted a TIFF sequence, main forwarded no state and no audio
// to the outputs and served no remote/OSC/DMX — the projector froze mid-set.
const execFileP = promisify(execFile)
const SIPS_TIMEOUT_MS = 120_000
const sips = (args: string[]) => execFileP('/usr/bin/sips', args, { timeout: SIPS_TIMEOUT_MS })
/** Frames per sips call: a noisy 16-bit 4K frame takes about 2 s, and a batch killed at the timeout loses the frames left in it */
const SIPS_BATCH = 10
const tmpPng = () => join(tmpdir(), `djg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.png`)

/**
 * The PNGs sips leaves in tmpdir were never removed: every EXR/TIFF import
 * left tens of MB behind and macOS clears /var/folders only after days. Old
 * ones go at startup, never at quit — a picture picked this session may
 * still be one of these files. The `djg-seq-*` folders of versions up to 0.97
 * are left alone: clips saved back then still point into them.
 */
const TMP_KEEP_MS = 7 * 24 * 3600_000
async function sweepTmp() {
  try {
    const dir = tmpdir()
    const cutoff = Date.now() - TMP_KEEP_MS
    for (const f of await readdir(dir)) {
      if (!/^djg-.*\.png$/i.test(f)) continue
      const p = join(dir, f)
      try {
        if ((await stat(p)).mtimeMs < cutoff) await rm(p, { force: true })
      } catch { /* vanished meanwhile */ }
    }
  } catch { /* tmpdir unreadable: nothing to clean */ }
}

const NODE_PLUGIN_FS: PluginFs = {
  readdir: d => readdirSync(d),
  lstat: p => { const s = lstatSync(p); return { isFile: s.isFile(), isDirectory: s.isDirectory(), isSymlink: s.isSymbolicLink(), size: s.size } },
  realpath: p => realpathSync(p),
  readFile: p => readFileSync(p, 'utf-8'),
  join,
  isInside: (root, p) => { const r = relative(root, p); return !!r && !r.startsWith('..') && !isAbsolute(r) },
}

function ensureDirs() {
  for (const dir of [USER_DATA_DIR, ASSETS_DIR, ISF_DIR, PLUGINS_DIR, SEQ_DIR]) {
    // a throw here stopped the rest of the startup: no state or audio to the outputs, no remote
    try { if (!existsSync(dir)) mkdirSync(dir, { recursive: true }) }
    catch (e) { console.error('[Main] cartella non creabile:', dir, (e as Error)?.message) }
  }
}

/** Filenames only — no separators, no traversal */
export function safeName(name: string): string {
  return basename(String(name)).replace(/[^\w.\- ]/g, '_')
}

// ---------------------------------------------------------------------------
// What the renderer may read and write through this file. The renderer is not
// trusted with paths: a setlist file from somebody else put `/etc/hosts` in a
// step and the next export carried it out, and `/dev/zero` made readFile grow
// until the app was killed. Regular files only, of a media type, within a size.
// ---------------------------------------------------------------------------
const extRe = (l: string[]) => new RegExp(`\\.(${l.join('|')})$`, 'i')
/** asset:read-file callers: step graphics and the library (images), imgbeat pictures, the mesh model */
const READ_RE = extRe([...IMAGE_NATIVE, ...IMAGE_CONVERT, ...MODEL_EXT])
/** Everything the library is ever given: pictures, clips, models */
const LIBRARY_RE = extRe([...IMAGE_NATIVE, ...IMAGE_CONVERT, ...VIDEO_EXT, ...MODEL_EXT])
/** The largest thing read whole into memory is a 3D model; clips stream over djg-media and never come through here */
export const ASSET_READ_MAX = 256 * 1024 * 1024
/** A data URL crosses IPC as one string and is decoded in one go on the main thread */
export const LIBRARY_SAVE_MAX = 128 * 1024 * 1024

/** A regular file — not a device, FIFO, socket or folder — and how big it is */
async function regularFileSize(path: string): Promise<number> {
  const st = await stat(path)
  if (!st.isFile()) throw new Error('non è un file')
  return st.size
}

export async function readAsset(filePath: unknown): Promise<Buffer> {
  if (typeof filePath !== 'string' || !READ_RE.test(filePath)) throw new Error('tipo di file non ammesso')
  if (await regularFileSize(filePath) > ASSET_READ_MAX) throw new Error('file troppo grande')
  return readFile(filePath)
}

function libraryName(raw: unknown): string {
  const name = safeName(String(raw))
  if (name.startsWith('.') || !LIBRARY_RE.test(name)) throw new Error('tipo di file non ammesso nella libreria')
  return name
}

/**
 * A data URL → a file in `dir`, never over somebody else's file. The name is
 * matched without regard to case (the usual macOS and Windows disks would
 * write LOGO.PNG over logo.png). Same name and the same bytes: it is already
 * here, nothing is written. Same name, other bytes: saved beside it as
 * `name-2.ext`. `overwrite` is for a caller that means to replace the file.
 * `created` tells the caller which files it may remove again if it gives up.
 */
export async function saveToLibrary(dir: string, rawName: unknown, dataUrl: unknown, overwrite = false):
  Promise<{ name: string; path: string; created: boolean }> {
  const name = libraryName(rawName)
  const head = typeof dataUrl === 'string' ? /^data:[^;,]+;base64,/.exec(dataUrl.slice(0, 160)) : null
  if (!head) throw new Error('expected base64 data URL')
  const b64 = (dataUrl as string).length - head[0].length
  // before decoding: the size is in the length of the string
  if (b64 * 3 / 4 > LIBRARY_SAVE_MAX) throw new Error('file troppo grande')
  const buf = Buffer.from((dataUrl as string).slice(head[0].length), 'base64')
  const existing = await readdir(dir)
  const dot = name.lastIndexOf('.')
  for (let n = 1; n < 1000; n++) {
    const candidate = n === 1 ? name : `${name.slice(0, dot)}-${n}${name.slice(dot)}`
    const hit = existing.find(f => f.toLowerCase() === candidate.toLowerCase())
    const file = join(dir, hit ?? candidate)
    if (!hit) {
      // wx: if the file appeared since readdir, fail instead of writing over it
      try { await writeFile(file, buf, { flag: 'wx' }) } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'EEXIST') continue
        await rm(file, { force: true }).catch(() => {}) // disk full: half a file under the good name
        throw e
      }
      return { name: candidate, path: file, created: true }
    }
    if (overwrite) { await writeFile(file, buf); return { name: hit, path: file, created: false } }
    try {
      if (await regularFileSize(file) === buf.length && (await readFile(file)).equals(buf)) return { name: hit, path: file, created: false }
    } catch { /* unreadable: not ours to touch, try the next name */ }
  }
  throw new Error('troppi file con lo stesso nome')
}

/** Same bytes? Read side by side in 1MB pieces: a clip is never held whole. Callers have already matched the sizes. */
async function sameBytes(a: string, b: string): Promise<boolean> {
  const fa = await open(a, 'r')
  try {
    const fb = await open(b, 'r')
    try {
      const ba = Buffer.alloc(1 << 20), bb = Buffer.alloc(1 << 20)
      for (;;) {
        const [ra, rb] = await Promise.all([fa.read(ba, 0, ba.length), fb.read(bb, 0, bb.length)])
        if (ra.bytesRead !== rb.bytesRead || !ba.subarray(0, ra.bytesRead).equals(bb.subarray(0, rb.bytesRead))) return false
        if (ra.bytesRead === 0) return true
      }
    } finally { await fb.close() }
  } finally { await fa.close() }
}

/**
 * saveToLibrary for a file that is copied, not sent: same naming, same rule
 * (never over somebody else's file). It used to copy straight onto
 * `dir/name`: a second `intro.mp4` from another folder replaced the first,
 * and the setlists that pointed at it played the wrong clip.
 */
export async function copyToLibrary(dir: string, rawName: unknown, sourcePath: unknown):
  Promise<{ name: string; path: string; created: boolean }> {
  const name = libraryName(rawName)
  if (typeof sourcePath !== 'string' || !LIBRARY_RE.test(sourcePath)) throw new Error('tipo di file non ammesso nella libreria')
  const size = await regularFileSize(sourcePath)
  const source = await realpath(sourcePath)
  const existing = await readdir(dir)
  const dot = name.lastIndexOf('.')
  for (let n = 1; n < 1000; n++) {
    const candidate = n === 1 ? name : `${name.slice(0, dot)}-${n}${name.slice(dot)}`
    const hit = existing.find(f => f.toLowerCase() === candidate.toLowerCase())
    const file = join(dir, hit ?? candidate)
    if (!hit) {
      // COPYFILE_EXCL: if the file appeared since readdir, fail instead of writing over it
      try { await copyFile(sourcePath, file, constants.COPYFILE_EXCL) } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'EEXIST') continue
        throw e
      }
      return { name: candidate, path: file, created: true }
    }
    try {
      // picked from the library itself, or the same clip imported twice: it is already here
      if (await realpath(file) === source) return { name: hit, path: file, created: false }
      if (await regularFileSize(file) === size && await sameBytes(file, sourcePath)) return { name: hit, path: file, created: false }
    } catch { /* unreadable: not ours to touch, try the next name */ }
  }
  throw new Error('troppi file con lo stesso nome')
}

// ponytail: minimal ZIP reader (stored + deflate) — the ISF site ships .fs/.vs
// in a zip and a full zip lib is overkill for extracting two text files.
// Only the entries `want` asks for are inflated, and never past 4MB: a shader
// source is kilobytes, and a corrupt or hostile zip must not expand in main.
const UNZIP_MAX_ENTRY = 4 * 1024 * 1024
/** Each extracted shader becomes a file and an effect: a pack is tens, not thousands. The rest of the zip is left alone. */
export const UNZIP_MAX_ENTRIES = 256
/** All the wanted entries together. 4MB each was no limit at all: 65535 entries of it are 256 GB. */
export const UNZIP_MAX_TOTAL = 16 * 1024 * 1024
/** The zip itself is read whole: the site's download is kilobytes */
export const ISF_ZIP_MAX = 64 * 1024 * 1024
export function unzipEntries(buf: Buffer, want: (name: string) => boolean): { name: string; data: Buffer }[] {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  if (eocd < 0) throw new Error('ZIP non valido')
  const count = buf.readUInt16LE(eocd + 10)
  let off = buf.readUInt32LE(eocd + 16)
  const out: { name: string; data: Buffer }[] = []
  let left = UNZIP_MAX_TOTAL
  for (let i = 0; i < count; i++) {
    if (off + 46 > buf.length || buf.readUInt32LE(off) !== 0x02014b50) break
    const method = buf.readUInt16LE(off + 10)
    const csize = buf.readUInt32LE(off + 20)
    const nameLen = buf.readUInt16LE(off + 28)
    const extraLen = buf.readUInt16LE(off + 30)
    const commentLen = buf.readUInt16LE(off + 32)
    const lho = buf.readUInt32LE(off + 42)
    const name = buf.toString('utf8', off + 46, off + 46 + nameLen)
    off += 46 + nameLen + extraLen + commentLen
    if (name.endsWith('/') || !want(name)) continue
    if (out.length >= UNZIP_MAX_ENTRIES) { console.warn(`[ZIP] oltre ${UNZIP_MAX_ENTRIES} file: gli altri sono ignorati`); break }
    if (lho + 30 > buf.length) throw new Error('ZIP troncato')
    const dataStart = lho + 30 + buf.readUInt16LE(lho + 26) + buf.readUInt16LE(lho + 28)
    if (dataStart + csize > buf.length) throw new Error('ZIP troncato')
    const cdata = buf.subarray(dataStart, dataStart + csize)
    // stored entries are counted before the copy, deflated ones are stopped by zlib at whatever is left
    if (method === 0 && csize > Math.min(UNZIP_MAX_ENTRY, left)) throw new Error('ZIP troppo grande una volta estratto')
    let data: Buffer
    try {
      data = method === 0 ? Buffer.from(cdata) : inflateRawSync(cdata, { maxOutputLength: Math.max(1, Math.min(UNZIP_MAX_ENTRY, left)) })
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE') throw new Error('ZIP troppo grande una volta estratto')
      throw e
    }
    left -= data.length
    if (left < 0) throw new Error('ZIP troppo grande una volta estratto')
    out.push({ name, data })
  }
  return out
}

const ISF_API = 'https://editor.isf.video/api/shaders'
const ISF_INDEX_CACHE = join(USER_DATA_DIR, 'isf-index.json')
const ISF_INDEX_TTL = 24 * 3600_000

const ISF_FETCH_TIMEOUT_MS = 20_000
/** One shader with its metadata: the source is kilobytes */
const ISF_SHADER_MAX = 4 * 1024 * 1024

/** The body as text, given up on past `max` bytes — `res.json()` reads whatever the server sends. */
export async function readCapped(res: Response, max: number): Promise<string> {
  if (Number(res.headers.get('content-length')) > max) { void res.body?.cancel().catch(() => {}); throw new Error('risposta troppo grande') }
  const reader = res.body?.getReader()
  if (!reader) return ''
  const parts: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > max) { void reader.cancel().catch(() => {}); throw new Error('risposta troppo grande') }
    parts.push(value)
  }
  return Buffer.concat(parts).toString('utf-8')
}

/**
 * A shader into `dir` as `name.fs`, never over a different one: two shaders
 * of the online library share a title more often than not ("Plasma"), two
 * folders of one zip a file name, and the second import replaced the first on disk with no word. Same source:
 * already here. Other source: `name-2.fs`. Returns the name it got.
 */
export async function writeIsfFile(dir: string, name: string, source: string): Promise<string> {
  for (let n = 1; n < 1000; n++) {
    const candidate = n === 1 ? name : `${name}-${n}`
    const file = join(dir, candidate + '.fs')
    try { await writeFile(file, source, { flag: 'wx' }); return candidate } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') {
        await rm(file, { force: true }).catch(() => {}) // as in saveToLibrary
        throw e
      }
    }
    try { if (await readFile(file, 'utf-8') === source) return candidate } catch { /* unreadable: next name */ }
  }
  throw new Error('troppi shader con lo stesso nome')
}

/** Not the `__MACOSX/._Name.fs` a zip made on a Mac carries beside every file */
const isShader = (n: string) => /\.(fs|frag|glsl)$/i.test(n) && !basename(n).startsWith('.')

function stripIsfExt(name: string): string {
  return safeName(name).replace(/\.(fs|frag|glsl)$/i, '').trim() || 'shader'
}

/** Electron 43+ opens every dialog in Downloads instead of the last folder used: remembered here, until the app closes */
let lastDir: string | undefined
async function pick(options: Electron.OpenDialogOptions) {
  const r = await dialog.showOpenDialog({ defaultPath: lastDir, ...options })
  if (!r.canceled && r.filePaths[0]) lastDir = dirname(r.filePaths[0])
  return r
}

export function setupIpcHandlers(
  _controlWindow: BrowserWindow,
  _outputWindow: BrowserWindow
) {
  ensureDirs()
  void sweepTmp()

  // What the user just saved, on disk now: Chromium batches localStorage for minutes
  ipcMain.on('storage:flush', e => e.sender.session.flushStorageData())

  // Soundcheck (P3): free bytes on the volume that holds the user data
  ipcMain.handle('disk:free', async () => {
    const s = await statfs(USER_DATA_DIR)
    return s.bavail * s.bsize
  })

  // Media library: assets copied under ~/.djtographikz/assets survive restarts
  ipcMain.handle('library:save', (_e, name: string, dataUrl: string, overwrite?: boolean) =>
    saveToLibrary(ASSETS_DIR, name, dataUrl, overwrite === true))

  // copyFile: the kernel moves the bytes, a 1GB clip no longer passes through
  // main's heap and the thread stays free while a USB stick is read.
  // Only media, only regular files: this used to copy any path the renderer
  // named, /dev/zero included, to a place asset:read-file would then serve.
  ipcMain.handle('library:save-copy', (_e, name: string, sourcePath: string) => copyToLibrary(ASSETS_DIR, name, sourcePath))

  // `size` lets the setlist export leave an oversized file out without reading it
  ipcMain.handle('library:list', async () => {
    const names = (await readdir(ASSETS_DIR)).filter(f => !f.startsWith('.'))
    return Promise.all(names.map(async f => {
      const path = join(ASSETS_DIR, f)
      const size = await regularFileSize(path).catch(() => undefined)
      return { name: f, path, size }
    }))
  })

  ipcMain.handle('library:delete', async (_e, name: string) => {
    const file = join(ASSETS_DIR, safeName(name))
    if (existsSync(file)) unlinkSync(file)
  })

  // ISF folder: every generator dropped in ~/.djtographikz/isf becomes an effect
  // One unreadable file no longer fails the whole list: it is skipped
  ipcMain.handle('isf:list', async () => {
    const files = (await readdir(ISF_DIR)).filter(f => isShader(f))
    const all = await Promise.all(files.map(async f => {
      try { return { name: f.replace(/\.(fs|frag|glsl)$/i, ''), source: await readFile(join(ISF_DIR, f), 'utf-8') } }
      catch { return null }
    }))
    return all.filter((x): x is { name: string; source: string } => x !== null)
  })

  // Plugin dichiarativi: solo dati, validati qui (src/shared/plugins.ts); un plugin rotto non butta giu' gli altri
  ipcMain.handle('plugins:list', async () => loadAllPlugins(NODE_PLUGIN_FS, PLUGINS_DIR))
  ipcMain.handle('plugins:open-folder', async () => { await shell.openPath(PLUGINS_DIR) })

  // Help menu: what a support request needs, and the licences shipped as extraResources
  ipcMain.handle('app:info', () => ({ version: app.getVersion(), platform: process.platform, arch: process.arch }))
  ipcMain.handle('app:open-licenses', async () =>
    !await shell.openPath(join(app.isPackaged ? process.resourcesPath : app.getAppPath(), 'THIRD_PARTY_LICENSES.txt')))

  // Online library (editor.isf.video): light index of the public generators,
  // cached 24h on disk — the full dump is ~40MB, fetched at most once a day.
  // One download at a time (two panels asking together parsed 40MB twice), a
  // timeout, and the stale cache as the fallback when the club has no internet.
  let browseInflight: Promise<any[]> | null = null
  ipcMain.handle('isf:browse', (_e, force?: boolean) =>
    browseInflight ??= browseIsf(!!force).finally(() => { browseInflight = null }))

  async function browseIsf(force: boolean): Promise<any[]> {
    let stale: any[] | null = null
    try {
      const c = JSON.parse(await readFile(ISF_INDEX_CACHE, 'utf-8'))
      if (Array.isArray(c.shaders)) {
        if (!force && Date.now() - c.fetchedAt < ISF_INDEX_TTL) return c.shaders
        stale = c.shaders
      }
    } catch { /* missing or corrupt cache — refetch */ }
    let all: any[]
    try {
      const res = await net.fetch(`${ISF_API}?limit=100000`, { signal: AbortSignal.timeout(30_000) })
      if (!res.ok) throw new Error(`editor.isf.video ha risposto ${res.status}`)
      // in here too: a slow network sends the headers and then stalls on the 40MB
      all = await res.json()
      if (!Array.isArray(all)) throw new Error('risposta non valida')
    } catch (e) {
      if (stale) { console.warn('[ISF] rete assente, uso l\'indice in cache:', (e as Error)?.message); return stale }
      throw e
    }
    const shaders = all
      .filter(s => {
        // same rejects as IsfLoader — don't list what can't load (~3%)
        if (s.shaderType !== 'generator' || s.private || !s._id) return false
        const src: string = s.rawFragmentSource || ''
        if (/\binputImage\b/.test(src)) return false
        const header = src.match(/\/\*\s*(\{[\s\S]*?\})\s*\*\//)
        try {
          const passes = header ? JSON.parse(header[1]).PASSES : null
          if (Array.isArray(passes) && passes.length > 1) return false
        } catch { return false }
        return true
      })
      .map(s => ({
        id: String(s._id),
        title: s.title || 'Senza nome',
        user: s.username || '',
        thumb: s.thumbnailCloudinaryId || '',
        stars: Array.isArray(s.stars) ? s.stars.length : 0,
      }))
      .sort((a, b) => b.stars - a.stars)
    // write + rename: a crash mid-write leaves the old index, not half a JSON
    try {
      const tmp = ISF_INDEX_CACHE + '.tmp'
      await writeFile(tmp, JSON.stringify({ fetchedAt: Date.now(), shaders }))
      await rename(tmp, ISF_INDEX_CACHE)
    } catch (e) { console.warn('[ISF] cache non scritta:', (e as Error)?.message) }
    return shaders
  }

  // Import one shader from the online library into ~/.djtographikz/isf
  ipcMain.handle('isf:import-online', async (_e, id: string, title: string) => {
    // a timeout (the club wifi stalls: the button used to spin for good) and a
    // ceiling on what is read into main
    const res = await net.fetch(`${ISF_API}/${encodeURIComponent(String(id))}`, { signal: AbortSignal.timeout(ISF_FETCH_TIMEOUT_MS) })
    if (!res.ok) throw new Error(`editor.isf.video ha risposto ${res.status}`)
    const s = JSON.parse(await readCapped(res, ISF_SHADER_MAX)) as any
    const source: unknown = s?.rawFragmentSource
    if (typeof source !== 'string' || !source) throw new Error('sorgente mancante nella risposta')
    const name = await writeIsfFile(ISF_DIR, stripIsfExt(title || s.title || String(id)), source)
    return { name, source }
  })

  // Import local .fs/.zip files (the site's download is a zip with .fs + .vs;
  // the .vs is ignored — our vertex stage is fixed)
  ipcMain.handle('isf:import-file', async () => {
    const r = await pick({
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Shader ISF', extensions: ['fs', 'frag', 'glsl', 'zip'] }]
    })
    const imported: { name: string; source: string }[] = []
    const skipped: string[] = []
    if (r.canceled) return { items: imported, skipped }
    // per file: one broken zip skips itself, not the others picked with it
    for (const fp of r.filePaths) {
      try {
        if (/\.zip$/i.test(fp)) {
          // stat first: readFile on a multi-GB "zip" filled main's heap before anything looked at it
          if (await regularFileSize(fp) > ISF_ZIP_MAX) throw new Error('ZIP troppo grande')
          const entries = unzipEntries(await readFile(fp), isShader)
          if (!entries.length) throw new Error('nessuno shader nello ZIP')
          for (const ent of entries) {
            const source = ent.data.toString('utf-8')
            imported.push({ name: await writeIsfFile(ISF_DIR, stripIsfExt(ent.name), source), source })
          }
        } else {
          if (await regularFileSize(fp) > UNZIP_MAX_ENTRY) throw new Error('shader troppo grande')
          const source = await readFile(fp, 'utf-8')
          imported.push({ name: await writeIsfFile(ISF_DIR, stripIsfExt(fp), source), source })
        }
      } catch (e) {
        console.error('[ISF] import saltato', fp, (e as Error)?.message)
        skipped.push(`${basename(fp)} (${(e as Error)?.message})`)
      }
    }
    return { items: imported, skipped }
  })

  // Video files are picked by path and read on demand — base64 over IPC would
  // blow up for a 100MB clip, and each window needs its own <video> anyway.
  ipcMain.handle('asset:pick-video', async () => {
    const result = await pick({
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Video', extensions: VIDEO_EXT }]
    })
    if (result.canceled) return []
    return result.filePaths.map(filePath => ({ name: basename(filePath), path: filePath }))
  })

  // One 3D model for the `mesh` effect; the renderer copies it into the library
  ipcMain.handle('asset:pick-model', async () => {
    const result = await pick({
      properties: ['openFile'],
      filters: [{ name: 'Modelli 3D', extensions: MODEL_EXT }]
    })
    if (result.canceled) return []
    return result.filePaths.map(filePath => ({ name: basename(filePath), path: filePath }))
  })

  // Pictures for the `imgbeat` effect (the renderer copies them into the library).
  // `img.decode()` in Engine.loadImgbeat only reads Chromium-native formats, so
  // HEIC/TIFF/PSD/RAW are converted to PNG here first — same sips path as asset:import.
  ipcMain.handle('asset:pick-image', async () => {
    const result = await pick({
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Immagini', extensions: process.platform === 'darwin' ? [...IMAGE_NATIVE, ...IMAGE_CONVERT] : IMAGE_NATIVE }]
    })
    if (result.canceled) return []
    // conversions run in parallel, off the main thread; the order is kept
    return Promise.all(result.filePaths.slice(0, 8).map(async filePath => {
      if (!CONVERT_RE.test(filePath)) return { name: basename(filePath), path: filePath }
      const png = tmpPng()
      try {
        await sips(['-s', 'format', 'png', filePath, '--out', png])
        return { name: basename(filePath).replace(/\.[^.]+$/, '') + '.png', path: png }
      } catch {
        return { name: basename(filePath), path: filePath }
      }
    }))
  })

  // A folder of numbered frames. One sequence per folder; frames are streamed
  // by the renderer over djg-media, so only paths cross IPC.
  // One at a time: the panel that asked can be unmounted and remounted, button
  // enabled again, while the conversion still runs.
  let picking = false
  ipcMain.handle('asset:pick-sequence', async () => {
    if (picking) return { name: '', dir: '', paths: [], note: 'una sequenza è già in caricamento: attendi che finisca' }
    picking = true
    try { return await pickSequence() } finally { picking = false }
  })

  async function pickSequence() {
    const result = await pick({ properties: ['openDirectory'] })
    if (result.canceled || !result.filePaths[0]) return null
    const dir = result.filePaths[0]
    // no dotfiles: on exFAT macOS writes a `._frame.png` beside every frame, and they sort first
    const files = readdirSync(dir).filter(f => !f.startsWith('.'))
    const native = files.filter(f => SEQ_RE.test(f))
    const foreign = files.filter(f => SEQ_CONVERT_RE.test(f))
    const name = basename(dir)
    if (native.length) {
      const note = foreign.length ? `${foreign.length} file EXR/TIFF ignorati: una sola sequenza per cartella` : undefined
      return { name, dir, paths: sortNatural(native).map(f => join(dir, f)), note }
    }
    if (!foreign.length) return { name, dir, paths: [], note: 'nessun frame PNG/JPG/WebP/AVIF nella cartella (i DPX vanno convertiti in PNG con ffmpeg o oiiotool)' }
    if (process.platform !== 'darwin') {
      return { name, dir, paths: [], note: 'EXR/TIFF non si leggono qui: convertili in PNG (ffmpeg, oiiotool) e riprova' }
    }
    // macOS: sips → PNG in a folder of ours, in batches of SIPS_BATCH
    // frames, two batches at a time, each one on its own: a batch that
    // fails leaves the others' output, and what landed is what counts
    const out = mkdtempSync(join(SEQ_DIR, 'seq-'))
    const src = sortNatural(foreign).map(f => join(dir, f))
    const batches: string[][] = []
    for (let i = 0; i < src.length; i += SIPS_BATCH) batches.push(src.slice(i, i + SIPS_BATCH))
    const worker = async () => {
      for (let b = batches.shift(); b; b = batches.shift()) {
        try { await sips(['-s', 'format', 'png', ...b, '--out', out]) }
        catch { /* partial output is still usable: judge by what landed */ }
      }
    }
    await Promise.all([worker(), worker()])
    const pngs = sortNatural((await readdir(out)).filter(f => /\.png$/i.test(f))).map(f => join(out, f))
    if (!pngs.length) {
      await rm(out, { recursive: true, force: true }).catch(() => {})
      return { name, dir, paths: [], note: 'conversione con sips fallita: converti i frame in PNG' }
    }
    const note = pngs.length < src.length
      ? `convertiti ${pngs.length} frame su ${src.length}: gli altri mancano, la sequenza avrà dei salti`
      : 'frame convertiti in PNG (sips)'
    return { name, dir, paths: pngs, note }
  }

  // `used`: the frames of the deck clips just restored
  ipcMain.handle('asset:sweep-sequences', async (_event, used: unknown) => {
    try {
      const removed = await sweepSequences(SEQ_DIR, used, BACKUP_DIR)
      if (removed) logLine('main', `sequenze convertite non usate da 90 giorni: ${removed} cartelle tolte`)
    } catch (e) {
      // the message of a file error carries the path: the code is enough
      logLine('main/warn', `sequenze convertite: pulizia saltata (${(e as NodeJS.ErrnoException).code ?? (e as Error).message})`)
    }
  })

  ipcMain.handle('asset:read-file', (_event, filePath: string) => readAsset(filePath))

  // Asset import via dialog
  ipcMain.handle('asset:import', async () => {
    const result = await pick({
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'Immagini', extensions: process.platform === 'darwin' ? [...IMAGE_NATIVE, ...IMAGE_CONVERT] : IMAGE_NATIVE }
      ]
    })
    const out: { name: string; ext: string; data: string }[] = []
    const skipped: string[] = []
    if (result.canceled) return { items: out, skipped }
    for (const filePath of result.filePaths) {
      let path = filePath
      let name = basename(filePath) || 'asset'
      // HEIC/TIFF/PSD/RAW...: Chromium can't decode them, macOS can. sips → PNG.
      if (CONVERT_RE.test(path)) {
        if (process.platform !== 'darwin') { skipped.push(`${name} (formato non supportato)`); continue }
        const png = tmpPng()
        try {
          await sips(['-s', 'format', 'png', path, '--out', png])
        } catch { skipped.push(`${name} (formato non leggibile)`); continue }
        path = png
        name = name.replace(/\.[^.]+$/, '') + '.png'
      }
      // the picture crosses IPC as one base64 string: same ceiling as the way back (library:save)
      try {
        if (await regularFileSize(path) > LIBRARY_SAVE_MAX) { skipped.push(`${name} (oltre ${LIBRARY_SAVE_MAX >> 20} MB)`); continue }
        const data = await readFile(path)
        out.push({ name, ext: name.split('.').pop() || 'png', data: `data:${imageMime(name)};base64,${data.toString('base64')}` })
      } catch { skipped.push(`${name} (file non leggibile)`) }
    }
    if (skipped.length) console.error('[Asset] import saltati:', skipped.join(', '))
    return { items: out, skipped }
  })
}

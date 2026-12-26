import { app, ipcMain } from 'electron'
import { access, mkdir, readdir, rename, rm, writeFile } from 'fs/promises'
import { homedir } from 'os'
import { join } from 'path'
import { logLine } from './debug-log'
import { BACKUP_HEAD, BACKUP_MAX_BYTES } from '../shared/backupFormat'

/**
 * The copies of the user's preparation (src/renderer/backup.ts makes the text).
 * Names and folders are decided here; every function answers with the path only
 * once the file is on disk, and throws otherwise.
 */
export const BACKUP_DIR = join(homedir(), '.djtographikz', 'backup')
const DAILY_RE = /^\d{4}-\d{2}-\d{2}\.json$/
const KEEP_DAILY = 7

/** Local time, `2026-12-26` or `2026-12-26-235959` */
function stamp(time: boolean): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  const day = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
  return time ? `${day}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}` : day
}

/** Beside the target, then renamed: a disk that fills up or a power cut never leaves half a copy under a good name */
async function write(dir: string, name: string, text: unknown): Promise<string> {
  // the head only: main forwards the show to the outputs and cannot stop to parse megabytes
  if (typeof text !== 'string' || !text.startsWith(BACKUP_HEAD)) throw new Error('non è una copia')
  if (Buffer.byteLength(text) > BACKUP_MAX_BYTES) throw new Error('copia troppo grande')
  const path = join(dir, name), tmp = join(dir, `.${name}.tmp`)
  await mkdir(dir, { recursive: true })
  try {
    await writeFile(tmp, text, { flush: true })
    await rename(tmp, path)
  } catch (e) {
    await rm(tmp, { force: true }).catch(() => {})
    throw e
  }
  return path
}

export const saveManual = (text: unknown, dir = app.getPath('downloads')) =>
  write(dir, `djtographikz-copia-${stamp(true)}.json`, text)

/** What a restore is about to replace: never deleted by the rotation */
export const saveBefore = (text: unknown, dir = BACKUP_DIR) =>
  write(dir, `prima-del-ripristino-${stamp(true)}.json`, text)

/** One a day, the first start wins; the last seven stay */
export async function saveDaily(text: unknown, dir = BACKUP_DIR): Promise<string> {
  const name = `${stamp(false)}.json`, path = join(dir, name)
  if (await access(path).then(() => true, () => false)) return path
  await write(dir, name, text)
  const old = (await readdir(dir)).filter(f => DAILY_RE.test(f)).sort().slice(0, -KEEP_DAILY)
  for (const f of old) await rm(join(dir, f)).catch(e => logLine('main/error', `copia vecchia non cancellata: ${e.message}`))
  return path
}

const SAVE = { manual: saveManual, before: saveBefore, daily: saveDaily }
export type BackupKind = keyof typeof SAVE

export function setupBackup() {
  ipcMain.handle('backup:save', async (_e, kind: BackupKind, text: unknown) => {
    if (!Object.hasOwn(SAVE, kind)) throw new Error('tipo di copia sconosciuto')
    try {
      return await SAVE[kind](text)
    } catch (e) {
      logLine('main/error', `copia di sicurezza (${kind}) non riuscita: ${(e as Error).message}`)
      throw e
    }
  })
}

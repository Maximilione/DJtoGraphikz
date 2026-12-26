import { access, lstat, readdir, readFile, rm, utimes, writeFile } from 'fs/promises'
import { join, relative, sep } from 'path'
import { BACKUP_HEAD } from '../shared/backupFormat'

const KEEP_MS = 90 * 24 * 3600_000
const MARKER = '.pulizia-v1'
/** What mkdtemp makes out of `seq-`: exact, so that the names found in a copy are whole ones */
const NAME = 'seq-[A-Za-z0-9]{6}'
const DIR_RE = new RegExp(`^${NAME}$`)

/** The sequences a restored copy would look for: names searched in the text, whatever key holds them. Throws on a copy it cannot read. */
async function namesInCopies(copies: string): Promise<Set<string>> {
  const names = new Set<string>()
  const files = await readdir(copies).catch(e => { if (e.code === 'ENOENT') return []; throw e })
  for (const f of files) {
    if (f.startsWith('.') || !f.endsWith('.json')) continue
    const text = await readFile(join(copies, f), 'utf8')
    if (!text.startsWith(BACKUP_HEAD)) throw new Error('copia di sicurezza illeggibile')
    for (const [name] of text.matchAll(new RegExp(NAME, 'g'))) names.add(name)
  }
  return names
}

/**
 * Deletes the converted sequences nobody has used for 90 days; answers how many.
 * The date of a folder is its last use: every start renews those in `used` (the
 * frames of the saved clips), because the development app and the installed one
 * share the folder but not the settings. Folders named in the automatic copies
 * stay too; copies the user saved elsewhere cannot be seen from here.
 * Any doubt (bad list, no marker, unreadable copy) deletes nothing.
 */
export async function sweepSequences(dir: string, used: unknown, copies: string, now = Date.now()): Promise<number> {
  if (!Array.isArray(used) || !used.every(p => typeof p === 'string')) return 0
  const today = new Date(now)
  // real folders only: utimes and rm must never go through a link
  const folders = (await readdir(dir, { withFileTypes: true })).filter(e => e.isDirectory() && DIR_RE.test(e.name)).map(e => e.name)

  // up to 0.99 the date was the one of the conversion: the first time everything counts as used today
  if (!await access(join(dir, MARKER)).then(() => true, () => false)) {
    for (const name of folders) await utimes(join(dir, name), today, today)
    await writeFile(join(dir, MARKER), '')
    return 0
  }

  const inUse = new Set(used.map(p => relative(dir, p).split(sep)[0]))
  const old: string[] = []
  for (const name of folders) {
    const path = join(dir, name)
    if (inUse.has(name)) { await utimes(path, today, today).catch(() => {}); continue }
    const s = await lstat(path)
    if (s.isDirectory() && now - s.mtimeMs > KEEP_MS) old.push(name)
  }
  if (!old.length) return 0

  const inCopies = await namesInCopies(copies)
  let removed = 0
  for (const name of old) {
    if (inCopies.has(name)) continue
    await rm(join(dir, name), { recursive: true }).then(() => { removed++ }, () => {})
  }
  return removed
}

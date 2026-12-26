import { BACKUP_FORMAT, BACKUP_MAX_BYTES } from '../shared/backupFormat'
import { STORAGE_KEY_PLAYLISTS } from './components/PresetPanel/sequences'
import { FACTORY_NAMES } from './factoryLooks'
import { clearResume } from './sessionResume'
import { SCHEMA_VERSION, suspendWrites } from './storage'
import { USER_SCENES_KEY } from './userScenes'
import { VENUES_KEY } from './venues'

/**
 * The whole preparation in one file: every `djtographikz-*` value of
 * localStorage as the raw string it is, so a key added tomorrow is in the copy
 * without touching this list. The storage comes from outside (check:backup).
 */
type Store = Pick<Storage, 'length' | 'key' | 'getItem' | 'setItem' | 'removeItem'>

const PREFIX = 'djtographikz-'
const VERSION = 1
const MAX_KEYS = 200
/** A cache, the schema stamp and the flashing-lights notice, accepted by whoever read it on that computer */
const LOCAL_KEYS = new Set(['djtographikz-fx-thumbs', 'djtographikz-schema', 'djtographikz-avviso-lampi'])

/** Never read, written or removed: one rule for the export, the import and the clean-up. */
export const isExcluded = (key: string): boolean =>
  !key.startsWith(PREFIX) || LOCAL_KEYS.has(key) || /(\.rotto|\.scartati|-broken)$/.test(key)

const parsed = (raw: string | null | undefined): unknown => {
  try { return JSON.parse(raw ?? 'null') } catch { return undefined }
}
const readable = (v: string) => !/^[{[]/.test(v) || parsed(v) !== undefined

const ownKeys = (s: Store) => Array.from({ length: s.length }, (_, i) => s.key(i)!).filter(k => !isExcluded(k))

/** A value already damaged stays out: importAll would refuse the whole copy because of it. */
export function exportAll(s: Store, app: string): string {
  const data: Record<string, string> = {}
  for (const k of ownKeys(s)) {
    const v = s.getItem(k)
    if (v !== null && readable(v)) data[k] = v
  }
  // `format` first: main recognises the text by its head
  return JSON.stringify({ format: BACKUP_FORMAT, version: VERSION, schema: SCHEMA_VERSION, date: new Date().toISOString(), app, data })
}

export interface BackupInfo {
  /** '' when the file does not say */
  date: string
  looks: number; sequences: number; venues: number; scenes: number
  data: Record<string, string>
}

/** Reads and checks a copy without writing anything. Throws with a sentence for the user. */
export function readBackup(text: string): BackupInfo {
  if (text.length > BACKUP_MAX_BYTES) throw new Error('Il file è troppo grande')
  const b = parsed(text) as { format?: unknown; version?: unknown; schema?: unknown; date?: unknown; data?: unknown } | null | undefined
  if (!b || b.format !== BACKUP_FORMAT || !b.data || typeof b.data !== 'object' || Array.isArray(b.data)
    || !Number.isInteger(b.version) || !Number.isInteger(b.schema)) throw new Error('Il file non è una copia di DJtoGraphikz')
  if ((b.version as number) > VERSION || (b.schema as number) > SCHEMA_VERSION) throw new Error("La copia viene da una versione più recente: aggiorna l'app")
  const entries = Object.entries(b.data as Record<string, unknown>)
  if (entries.length > MAX_KEYS || entries.some(([k, v]) => !k.startsWith(PREFIX) || typeof v !== 'string' || !readable(v))) throw new Error('La copia è danneggiata')
  const data = Object.fromEntries(entries.filter(([k]) => !isExcluded(k))) as Record<string, string>
  const count = (key: string) => { const l = parsed(data[key]); return Array.isArray(l) ? l.filter(Boolean).length : 0 }
  return {
    date: typeof b.date === 'string' && !Number.isNaN(Date.parse(b.date)) ? b.date : '',
    looks: count('djtographikz-looks'), sequences: count(STORAGE_KEY_PLAYLISTS),
    venues: count(VENUES_KEY), scenes: count(USER_SCENES_KEY),
    data,
  }
}

/** Replaces everything with the copy, or throws and leaves everything as it was. */
export function importAll(s: Store, text: string): void {
  const { data } = readBackup(text)
  const before = ownKeys(s).map(k => [k, s.getItem(k)!] as const)
  const put = (entries: readonly (readonly [string, string])[]) => {
    // all out first: the old and the new together may not fit
    for (const k of ownKeys(s)) s.removeItem(k)
    for (const [k, v] of entries) s.setItem(k, v)
  }
  try {
    put(Object.entries(data))
  } catch {
    put(before)
    throw new Error('Spazio di salvataggio insufficiente: non ho cambiato niente')
  }
}

const BEFORE_FAILED = 'Copia di quella attuale non riuscita: non ho cambiato niente'

/**
 * The restore: a copy of what is here now, then the import, then nothing else
 * may write until the console reloads (the caller does it), or the flush of a
 * page that closes would put the old data back. Throws with nothing touched.
 * `stillFree`: asked again after the copy, the show may have started meanwhile.
 */
export async function restore(s: Store, text: string, stillFree: () => boolean): Promise<void> {
  readBackup(text)
  let path: string | null = null
  try { path = await window.api.saveBackup('before', exportAll(s, (await window.api.getAppInfo()).version)) } catch { /* said below */ }
  if (!path) throw new Error(BEFORE_FAILED)
  if (!stillFree()) throw new Error('Ferma lo show prima di ripristinare')
  importAll(s, text)
  suspendWrites()
  clearResume()
  window.api.flushStorage()
}

/** Something of the user's own: with the factory looks alone, a profile started over would push the good copies out of the rotation. */
export function hasOwnWork(s: Store): boolean {
  const list = (key: string) => { const l = parsed(s.getItem(key)); return Array.isArray(l) ? l.filter(Boolean) : [] }
  return list('djtographikz-looks').some(l => !!l.thumb || !FACTORY_NAMES.has(l.name))
    || [STORAGE_KEY_PLAYLISTS, VENUES_KEY, USER_SCENES_KEY].some(k => list(k).length > 0)
}

/** The automatic copy of the day, when the window has nothing better to do. */
export function dailyBackup(): void {
  requestIdleCallback(async () => {
    try {
      if (hasOwnWork(localStorage)) await window.api.saveBackup('daily', exportAll(localStorage, (await window.api.getAppInfo()).version))
    } catch (e) { console.warn('[Copia] copia automatica non riuscita:', e) }   // main has the reason in the log
  }, { timeout: 60_000 })   // a computer that is never idle needs the copy too
}

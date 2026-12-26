import { pushToast } from './components/Toasts/Toasts'

/**
 * The one door to localStorage.
 *
 * Before this, thirteen keys each did their own thing, and the failures were
 * all silent in the same two ways:
 *
 * - A parse error returned the empty fallback, and the very next save
 *   **overwrote the corrupt value**. One bad byte and all sixteen looks were
 *   gone for good, with no toast and no log. Now a value that will not parse is
 *   moved aside to `<key>.rotto` first, so it is still there to recover.
 * - A quota failure was swallowed by `catch {}`. The biggest writer is the
 *   session snapshot, base64 images included, every 400 ms — so it is the one
 *   that fills the quota and thereby makes every *other* save fail in silence.
 *   Now a write says whether it happened, and the first failure is reported.
 */

/** Bumped when a stored shape changes in a way a reader must know about. */
export const SCHEMA_VERSION = 1

const VERSION_KEY = 'djtographikz-schema'

/** When the quota toast last fired: once per minute at most, so a snapshot
 *  that fails every 400 ms does not bury the screen in toasts, and a store
 *  that fills up again later in the night is reported again. */
let quotaReportedAt = -Infinity
const QUOTA_TOAST_EVERY_MS = 60_000

/** Keys already reported as unreadable: several are read again at every panel mount. */
const quarantineReported = new Set<string>()

/**
 * `quarantine: false` for caches. Keeping a corrupt copy is only worth it for
 * values the user made; for a regenerable one it just parks the fattest string
 * in the store forever.
 */
export function readJson<T>(key: string, fallback: T, quarantine = true): T {
  // getItem itself throws when storage is blocked (SecurityError): several
  // modules read at import time, so that used to be a blank window at start.
  let raw: string | null
  try { raw = localStorage.getItem(key) } catch { return fallback }
  if (raw === null) return fallback
  try {
    const value = JSON.parse(raw)
    // a list where a map belongs, a number where a list does: as unreadable as a
    // broken byte, and a `null` handed to a module that reads at import was a blank window
    if (fallback !== null && typeof fallback === 'object') {
      if (value === null) return fallback
      if (typeof value !== 'object' || Array.isArray(value) !== Array.isArray(fallback)) throw new Error('forma sbagliata')
    }
    return value as T
  } catch {
    // Keep the bytes. They are the user's presets or looks, and the next write
    // would erase them.
    if (quarantine) {
      let kept = true
      try { localStorage.setItem(`${key}.rotto`, raw) } catch { kept = false /* no room to even quarantine */ }
      console.error(`[storage] ${key} illeggibile — ${kept ? `spostato in ${key}.rotto` : 'copia non riuscita, spazio esaurito'}`)
      // an empty panel says nothing about why it is empty
      if (!quarantineReported.has(key)) {
        quarantineReported.add(key)
        pushToast(kept ? 'Dati salvati illeggibili: copia tenuta da parte' : 'Dati salvati illeggibili: copia non riuscita, spazio esaurito',
          `storage-rotto-${key}`, undefined, 'err')
      }
    } else {
      try { localStorage.removeItem(key) } catch { /* nothing to do */ }
      console.error(`[storage] ${key} illeggibile — buttato via`)
    }
    return fallback
  }
}

/**
 * setItem only reaches Chromium's memory: the commit to disk is rate limited,
 * and the session snapshot spends that budget for every other key too. A look
 * saved in the middle of a set was still not on disk 20 s later, and a power
 * cut took it away after the "salvato" toast. One flush per burst of saves.
 */
const FLUSH_AFTER_MS = 500
let flushTimer: ReturnType<typeof setTimeout> | undefined
function flushSoon() {
  clearTimeout(flushTimer)
  // globalThis: the offline suites run without a window
  flushTimer = setTimeout(() => globalThis.window?.api?.flushStorage?.(), FLUSH_AFTER_MS)
}

/**
 * After a restored copy (backup.ts) and until the reload: what this page still
 * holds is the old preparation, and its timers and `pagehide` flushes would put
 * it back. Writes answer true, so nobody reports a full store.
 */
let suspended = false
export function suspendWrites(): void { suspended = true }

/** false = nothing was written. Callers must not show what they did not save. */
export function writeJson(key: string, value: unknown): boolean {
  if (!writeJsonText(key, JSON.stringify(value))) return false
  flushSoon()
  return true
}

/** writeJson for a caller that already has the string (the session snapshot compares it first). No flush to disk: see flushSoon. */
export function writeJsonText(key: string, json: string): boolean {
  if (suspended) return true
  try {
    localStorage.setItem(key, json)
    return true
  } catch {
    const now = Date.now()
    if (now - quotaReportedAt >= QUOTA_TOAST_EVERY_MS) {
      quotaReportedAt = now
      pushToast('Spazio di salvataggio esaurito — le modifiche non vengono salvate',
        'storage-quota', undefined, 'err')
    }
    console.error(`[storage] scrittura di ${key} fallita: spazio esaurito`)
    return false
  }
}

/**
 * writeJson + pushToast in one call that cannot lie: the toast only fires
 * when writeJson actually returns true. The manual version of this —
 * `if (!writeJson(...)) return; pushToast(...)` — has already been skipped
 * by mistake twice (an unconditional toast slipped in after a write nobody
 * checked); this is the version that cannot skip the check.
 */
export function saveAndToast(key: string, value: unknown, msg: string, toastKey?: string): boolean {
  if (!writeJson(key, value)) return false
  pushToast(msg, toastKey, undefined, 'ok')
  return true
}

export function readString(key: string): string | null {
  try { return localStorage.getItem(key) } catch { return null }
}

export function writeString(key: string, value: string): boolean {
  if (suspended) return true
  try {
    localStorage.setItem(key, value)
    return true
  } catch {
    return false
  }
}

/** Records the schema version this build wrote, so a future one can migrate. */
export function stampSchemaVersion(): void {
  const seen = Number(readString(VERSION_KEY) ?? '0') || 0
  if (seen === SCHEMA_VERSION) return
  if (seen > SCHEMA_VERSION) {
    console.warn(`[storage] i dati vengono da una versione piu' recente (${seen} > ${SCHEMA_VERSION})`)
    return
  }
  writeString(VERSION_KEY, String(SCHEMA_VERSION))
}

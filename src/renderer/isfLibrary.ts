import type { EffectParam } from '@engine/EffectParams'
import { loadISF } from '@engine/IsfLoader'

// The ISF library (~/.djtographikz/isf), parsed once per source and shared:
// the effect panel shows it, the phone remote lists it and picks from it.
// The panel is not mounted in every layout, so the list cannot live in it.

export interface IsfFx { name: string; frag: string; params: EffectParam[]; imageInputs: string[] }

// Parsed ISF, keyed on file name and source: refreshing used to re-parse the
// whole folder synchronously, hundreds of files with a library pulled from the online index.
const cache = new Map<string, { source: string; res: ReturnType<typeof loadISF> }>()
let current: { ok: IsfFx[]; failed: string[] } = { ok: [], failed: [] }
const listeners = new Set<(lib: typeof current) => void>()
let req = 0

export const isfLibrary = () => current

/** Subscribe to library changes; returns the unsubscribe */
export function onIsfLibrary(fn: (lib: typeof current) => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

/** Re-read the folder. Two refreshes in flight used to land in either order: the last one wins. */
export function refreshIsfLibrary(): void {
  const my = ++req
  window.api?.listIsf?.()
    .then(files => {
      if (my !== req) return
      const ok: IsfFx[] = []
      const failed: string[] = []
      for (const f of files) {
        try {
          let c = cache.get(f.name)
          if (!c || c.source !== f.source) {
            c = { source: f.source, res: loadISF(f.source, f.name) }
            cache.set(f.name, c)
          }
          const res = c.res
          if ('error' in res) failed.push(f.name)
          else ok.push({ name: f.name, frag: res.fragment, params: res.params, imageInputs: res.imageInputs })
        } catch {
          failed.push(f.name)
        }
      }
      current = { ok, failed }
      for (const fn of listeners) fn(current)
    })
    .catch(() => { /* IPC unavailable (old preload) — the library stays empty */ })
}

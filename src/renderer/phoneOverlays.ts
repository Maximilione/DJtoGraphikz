import type { Engine } from '@engine/Engine'
import { IMAGE_RE, LIBRARY_EVENT } from '../shared/mediaFormats'
import { addLibraryOverlay, addText } from './overlayLibrary'

// Signs and logos put on the wall from the phone. The phone names a file of the
// library, never a path, and cannot pile up more than a few.

const MAX = 6
const made = new Set<string>()       // ids of the overlays the phone put up
const decoding = new Set<string>()   // names of the logos on their way

let names: string[] = []
let stale = true
window.addEventListener(LIBRARY_EVENT, () => { stale = true })

/** What the phone can pick from. Called every second: the folder is read at the start and after a change, for the next call. */
export function phoneLibrary(): string[] {
  if (stale) {
    stale = false
    window.api?.libraryList()
      .then(l => { names = l.map(f => f.name).filter(n => IMAGE_RE.test(n) && n.length <= 128).slice(0, 40) })
      .catch(() => { /* folder unreadable: the list stays as it was */ })
  }
  return names
}

/** Puts a sign (its text) or a logo (its file name) on the wall. False: that logo is already on its way. Rejects with the words for the DJ. */
export async function addFromPhone(engine: Engine, type: 'overlayText' | 'overlayLibrary', value: string): Promise<boolean> {
  const logo = type === 'overlayLibrary'
  if (logo && decoding.has(value)) return false
  const here = new Set(engine.getOverlays().map(o => o.id))
  for (const id of made) if (!here.has(id)) made.delete(id)
  if (made.size + decoding.size >= MAX) throw new Error(`Dal telefono al massimo ${MAX} scritte e loghi insieme: togline uno`)
  if (!logo) {
    made.add(addText(engine, value, { maxWidth: 0.9 }).id)
    return true
  }
  decoding.add(value)
  try {
    const item = (await window.api.libraryList()).find(f => f.name === value && IMAGE_RE.test(f.name))
    if (!item) throw new Error('Il logo scelto dal telefono non è nella libreria')
    const o = await addLibraryOverlay(engine, item).catch(() => { throw new Error(`Non riesco a caricare ${value}`) })
    made.add(o.id)
    return true
  } finally {
    decoding.delete(value)
  }
}

import type { Engine, OverlayInit, OverlayItem } from '@engine/Engine'
import { pushToast } from './components/Toasts/Toasts'
import { addLibraryOverlay, addText, libraryPathOf, type LibraryItem } from './overlayLibrary'
import { overlayRules } from './overlayRules'
import { cleanSavedOverlay, type SavedOverlay } from './sessionResume'
import { readJson, readString, writeJson } from './storage'

// The graphics that come back by themselves: the few the user ticked at every
// start, all of them after a crash. Described by library path or by text, never
// by their bytes.

const KEY = 'djtographikz-overlay-fissi'
export const KEEP_MAX = 8
const SAVE_EVERY_MS = 500

const kept = new Set<string>()   // ids ticked «Ricarica all'avvio»
export const isKept = (id: string) => kept.has(id)

/** Images, GIFs and texts of the user; the setlist puts up its own */
export const isKeepable = (o: OverlayItem) => !o.id.startsWith('seq:') && (!o.source || o.source.kind === 'text')

/** False: there are already as many as fit */
export function setKept(engine: Engine, id: string, on: boolean): boolean {
  if (!on) { kept.delete(id); return true }
  if (engine.getOverlays().filter(o => kept.has(o.id)).length >= KEEP_MAX) return false
  kept.add(id)
  return true
}

/** What it takes to make it again; null for a webcam, a sequence, an image that is not in the library */
export function describeOverlay(o: OverlayItem): SavedOverlay | null {
  const path = o.source?.kind === 'video' ? o.source.path : libraryPathOf(o.id)
  const what = o.source?.kind === 'text' ? { kind: 'text' as const, text: o.source.text, color: o.source.color }
    : path && (!o.source || o.source.kind === 'video') ? { kind: o.source ? 'video' as const : 'image' as const, path } : null
  return what && {
    ...what, name: o.name,
    opacity: o.opacity, scale: o.scale, offsetX: o.offsetX, offsetY: o.offsetY, visible: o.visible, displace: o.displace,
    gifSync: o.gifSync, blend: o.blend, clean: !!o.clean, overBlack: !!o.overBlack,
    when: overlayRules.whenOf(o.id), ...(kept.has(o.id) && { keep: true }),
  }
}

/** What the crash record says of the wall: a bare name for what cannot be made again */
export const describeWall = (engine: Engine): (string | SavedOverlay)[] =>
  engine.getOverlays().filter(o => !o.id.startsWith('seq:')).map(o => describeOverlay(o) ?? o.name)

const readKept = (): SavedOverlay[] => readJson<unknown[]>(KEY, []).map(cleanSavedOverlay)
  .filter((s): s is SavedOverlay => !!s && s.kind !== 'video').slice(0, KEEP_MAX).map(s => ({ ...s, keep: true }))

const base = (path: string) => path.split(/[\\/]/).pop()

/** One after the other, in the saved order. `listed`: the library could be read, so what is missing is really gone. */
async function recreate(engine: Engine, list: SavedOverlay[], alive: () => boolean) {
  const back: OverlayItem[] = [], gone: string[] = [], failed: string[] = []
  let library: LibraryItem[] | null = []
  if (list.some(s => s.kind === 'image')) library = await window.api.libraryList().catch(() => null)
  for (const s of list) {
    if (!alive()) break
    const { opacity, scale, offsetX, offsetY, visible, displace, gifSync, blend, clean, overBlack } = s
    // a rule brings it in: born hidden, or it would flash on the wall first
    const init: OverlayInit = { opacity, scale, offsetX, offsetY, visible, displace, gifSync, blend, clean, overBlack, fade: s.when === 'sempre' ? undefined : 0 }
    try {
      let o: OverlayItem
      if (s.kind === 'text') o = addText(engine, s.text!, { color: s.color }, init)
      else {
        // by name too: a copy of the settings restored on another computer has other folders
        const file = s.kind === 'video' ? { name: s.name, path: s.path! }
          : library?.find(f => f.path === s.path) ?? library?.find(f => f.name === base(s.path!))
        if (!file) { (library ? gone : failed).push(s.name); continue }
        o = await addLibraryOverlay(engine, file, init)
        if (!alive()) { engine.removeOverlay(o.id); break }
      }
      overlayRules.set(o.id, s.when, performance.now(), 0)
      if (s.keep) kept.add(o.id)
      back.push(o)
    } catch (err) {
      console.error('[Overlay] ricarica fallita:', err)
      failed.push(s.name)
    }
  }
  return { back, gone, failed, listed: !!library }
}

/**
 * At the start: the graphics come back, then the list on disk follows the wall.
 * `crash`: null at a normal start; after a crash, what its record says and
 * nothing else, or [] when there is no record: the console died right after
 * starting, and one of these files may be why.
 */
export function startOverlayKeep(engine: Engine, crash: SavedOverlay[] | null, noRecord = false): () => void {
  let on = true, timer = 0, last = ''
  const current = () => engine.getOverlays().filter(o => kept.has(o.id)).map(describeOverlay)
  const save = () => {
    const now = current()
    const json = JSON.stringify(now)
    if (json === last) return
    last = json
    writeJson(KEY, now)
  }
  if (noRecord && readKept().length) {
    pushToast("Grafiche fisse non ricaricate: la console si è chiusa per un errore subito dopo l'avvio", 'overlay-fissi',
      { label: "Togli dall'elenco", fn: () => { writeJson(KEY, []) } }, 'err')
  }
  void recreate(engine, crash ?? readKept(), () => on).then(({ back, gone, failed, listed }) => {
    if (!on) return
    if (!crash && back.length) {
      pushToast(`Ricaricati: ${back.map(o => o.name).join(', ')}`, 'overlay-fissi',
        { label: 'Togli', fn: () => { for (const o of back) engine.removeOverlay(o.id) } })
    }
    if (gone.length) pushToast(`${gone.join(', ')} ${gone.length > 1 ? 'non sono più' : 'non è più'} in libreria`, 'overlay-gone', undefined, 'err')
    if (failed.length) pushToast(`Non riesco a ricaricare ${failed.join(', ')}`, 'overlay-failed', undefined, 'err')
    // files that could not be read may be back tomorrow, and a crash record is not the list:
    // what is on disk stays until the user changes something
    if (crash || !listed || failed.length) last = JSON.stringify(current())
    else { last = readString(KEY) ?? '[]'; save() }
    timer = window.setInterval(save, SAVE_EVERY_MS)
    window.addEventListener('pagehide', save)
  })
  return () => { on = false; clearInterval(timer); window.removeEventListener('pagehide', save) }
}

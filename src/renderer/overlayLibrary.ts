import type { Engine, OverlayInit, OverlayItem } from '@engine/Engine'
import { IMAGE_RE, imageMime } from '../shared/mediaFormats'

export interface LibraryItem { name: string; path: string }

/** A library file → the data URL the Engine's addOverlay wants */
export async function readLibraryImage(path: string, name: string): Promise<string> {
  const bytes = await window.api.readFile(path)
  const blob = new Blob([bytes], { type: imageMime(name) })
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

// What an overlay put up by hand is born as. Only here: a playlist's graphics
// and direct calls to the engine stay in the scene, as they always did.
// A PNG or an SVG is taken for a logo, a text for a sign: both go over the effects. Not a WebP, often a photo.
const LOGO_RE = /\.(png|svg)$/i

const libraryPaths = new Map<string, string>()
/** The library file an overlay was made from, if any */
export const libraryPathOf = (id: string) => libraryPaths.get(id)

/** A picture just picked: on the wall first, then in the library. `onNotSaved` when only the first worked. */
export async function addNewImage(engine: Engine, name: string, dataUrl: string, onNotSaved: (err: Error) => void) {
  const o = await engine.addOverlay(name, dataUrl, undefined, { clean: LOGO_RE.test(name) })
  await window.api?.librarySave(name, dataUrl).then(f => libraryPaths.set(o.id, f.path), onNotSaved)
}

/** A picture or a video of the library. `init`: one that comes back as it was */
export async function addLibraryOverlay(engine: Engine, item: LibraryItem, init?: OverlayInit): Promise<OverlayItem> {
  const o = IMAGE_RE.test(item.name)
    ? await engine.addOverlay(item.name, await readLibraryImage(item.path, item.name), undefined, { clean: LOGO_RE.test(item.name), ...init })
    : await engine.addVideoOverlay(item.name, { kind: 'video', path: item.path }, undefined, init)
  libraryPaths.set(o.id, item.path)
  return o
}

export function addText(engine: Engine, text: string, opts?: { color?: string; maxWidth?: number }, init?: OverlayInit): OverlayItem {
  return engine.addTextOverlay(text, opts, undefined, { clean: true, ...init })
}

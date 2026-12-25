import type { EngineState } from '@engine/Engine'

/**
 * What the session snapshot leaves out or must not carry whole. Pure, so
 * check-phoneseq.mjs can walk it.
 */

/** Shader pictures of the restored session, still being read back from the library */
export interface PendingImages { shader: string; paths: Record<string, string> }

type ImageState = Pick<EngineState, 'customShader' | 'customImages' | 'customImageInputs' | 'customImagePaths'>

/**
 * The shader pictures as the snapshot keeps them: by path when they are in the
 * library, in base64 only when they are nowhere else, and only for the inputs
 * the shader on the wall has. A 3 MB photo used to take most of the storage
 * quota, and every other save then failed. A path still being read back stays:
 * a write in that moment must not forget the picture.
 */
export function sessionImages(s: ImageState, pending: PendingImages | null): Pick<ImageState, 'customImages' | 'customImagePaths'> {
  const inputs = s.customImageInputs ?? [], images = s.customImages ?? {}
  const paths: Record<string, string> = { ...s.customImagePaths }
  if (pending && pending.shader === s.customShader) {
    for (const [n, p] of Object.entries(pending.paths)) if (inputs.includes(n) && !images[n]) paths[n] = p
  }
  const inline = Object.entries(images).filter(([n]) => inputs.includes(n) && !paths[n])
  return {
    customImages: inline.length ? Object.fromEntries(inline) : undefined,
    customImagePaths: Object.keys(paths).length ? paths : undefined,
  }
}

/** The pictures a snapshot names by path without carrying them; null when there is nothing to read */
export function missingImages(saved: Partial<ImageState>): PendingImages | null {
  if (!saved.customShader || !saved.customImagePaths || typeof saved.customImagePaths !== 'object') return null
  const missing = Object.entries(saved.customImagePaths).filter(([n, p]) => typeof p === 'string' && p && !saved.customImages?.[n])
  return missing.length ? { shader: saved.customShader, paths: Object.fromEntries(missing) } : null
}

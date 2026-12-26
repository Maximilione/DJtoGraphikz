import { localStamp } from './reel'

/**
 * The one way to hand the user a file.
 *
 * Six copies of anchor + click() + revokeObjectURL used to live in App, the
 * preset panel and the shader editor. All of them revoked the URL right after
 * click(): Chromium starts the download asynchronously, so on a big blob (the
 * WebM of a set) the URL could be gone before the download began. The revoke
 * waits long enough for any download to start.
 */
export function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

/** `djtographikz-<timestamp>.<ext>` — file names that sort by time in a folder */
export function stampedName(ext: string): string {
  return `djtographikz-${localStamp(new Date())}.${ext}`
}

/**
 * A capture written to Download while it grows. `onError` runs once, at the
 * first write that fails; what was written until then stays on disk.
 */
export function growingFile(name: string, onError: () => void) {
  let failed = false
  const fail = (e: unknown) => {
    if (failed) return
    failed = true
    console.error('[rec]', e)
    onError()
  }
  // one link per chunk: arrayBuffer() is async and must not let a later chunk pass
  let tail = window.api.recOpen(name)
  tail.catch(fail)
  return {
    write(chunk: Blob) {
      tail = tail.then(async id => { await window.api.recChunk(id, await chunk.arrayBuffer()); return id })
      tail.catch(fail)
    },
    /** true when the whole capture is on disk */
    close: (): Promise<boolean> => tail.then(id => window.api.recClose(id)).then(() => true, e => { fail(e); return false }),
  }
}

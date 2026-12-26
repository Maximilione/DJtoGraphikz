import { localStamp } from './reel'
import { pushToast } from './components/Toasts/Toasts'

/**
 * The one way to hand the user a file.
 *
 * Six copies of anchor + click() + revokeObjectURL used to live in App, the
 * preset panel and the shader editor. All of them revoked the URL right after
 * click(): Chromium starts the download asynchronously, so on a big blob (the
 * WebM of a set) the URL could be gone before the download began. The revoke
 * waits for main to say how the download ended.
 *
 * Resolves true only once the file is on disk: that is when a caller may say
 * "salvato". A failed write is reported here; a cancelled dialog is not news.
 */
export function saveBlob(blob: Blob, name: string): Promise<boolean> {
  const url = URL.createObjectURL(blob)
  const saved = new Promise<boolean>(resolve => {
    const off = window.api.onDownloadDone((doneUrl, state) => {
      if (doneUrl !== url) return
      off()
      URL.revokeObjectURL(url)
      if (state === 'interrupted') pushToast(`Salvataggio non riuscito: ${name}. Controlla spazio e permessi della cartella`, url, undefined, 'err')
      resolve(state === 'completed')
    })
  })
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  return saved
}

/** `djtographikz-<timestamp>.<ext>` — file names that sort by time in a folder */
export function stampedName(ext: string): string {
  return `djtographikz-${localStamp(new Date())}.${ext}`
}

/** Chunks waiting for a slow disk, in bytes: they are in RAM */
export const QUEUE_MAX = 200e6

/**
 * A capture written to Download while it grows. `onError` runs once, at the
 * first write that fails; what was written until then stays on disk. `onBehind`
 * once too, when the disk is QUEUE_MAX behind: stop, what is queued is still written.
 */
export function growingFile(name: string, onError: () => void, onBehind: () => void) {
  let failed = false
  let queued = 0
  let behind = false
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
      queued += chunk.size
      tail = tail.then(async id => { await window.api.recChunk(id, await chunk.arrayBuffer()); queued -= chunk.size; return id })
      tail.catch(fail)
      if (queued > QUEUE_MAX && !behind && !failed) { behind = true; onBehind() }
    },
    /** true when the whole capture is on disk */
    close: (): Promise<boolean> => tail.then(id => window.api.recClose(id)).then(() => true, e => { fail(e); return false }),
  }
}

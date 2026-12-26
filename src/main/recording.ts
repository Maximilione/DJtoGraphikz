import { app, ipcMain, type BrowserWindow } from 'electron'
import { open, statfs, type FileHandle } from 'fs/promises'
import { join } from 'path'
import { logLine } from './debug-log'

/**
 * The recording of a set, written to Download while it is recorded. In the renderer
 * it lived in RAM until stop: a quit, a reload or a crash lost all of it, and
 * past 1.5 GB it had to stop by itself. The renderer sends one chunk at a time
 * and waits for it (growingFile in download.ts), so the order is the call order.
 */
export function setupRecording(win: BrowserWindow) {
  const files = new Map<number, FileHandle>()
  const release = (id: number) => {
    const file = files.get(id)
    files.delete(id)
    return file?.close()
  }

  ipcMain.handle('rec:open', async (_e, name: string) => {
    if (typeof name !== 'string' || !/^djtographikz-\d{4}-\d{2}-\d{2}T[\d-]+\.(mp4|webm)$/.test(name)) throw new Error('nome non valido')
    const file = await open(join(app.getPath('downloads'), name), 'wx')
    files.set(file.fd, file)
    return file.fd
  })
  ipcMain.handle('rec:chunk', async (_e, id: number, data: ArrayBuffer) => {
    const file = files.get(id)
    if (!file) throw new Error('registrazione già chiusa')
    try {
      await file.writeFile(new Uint8Array(data))   // on a handle: from where the last write ended
    } catch (e) {
      logLine('main/error', `registrazione interrotta: ${(e as Error).message}`)
      await release(id)?.catch(() => {})
      throw e
    }
  })
  ipcMain.handle('rec:close', (_e, id: number) => release(id))
  // Download can be on another disk than the user data (disk:free)
  ipcMain.handle('rec:free', async () => {
    const s = await statfs(app.getPath('downloads'))
    return s.bavail * s.bsize
  })

  // the recorder went away with its page: what is on disk stays, only the handle goes
  const releaseAll = () => { for (const id of [...files.keys()]) release(id)?.catch(() => {}) }
  win.webContents.on('did-navigate', releaseAll)
  win.webContents.on('render-process-gone', releaseAll)
  app.on('will-quit', releaseAll)
}

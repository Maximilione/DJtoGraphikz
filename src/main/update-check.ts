import { app, net, shell, ipcMain, BrowserWindow } from 'electron'

// ponytail: notification-only updates. Unsigned builds can't self-install on
// macOS anyway (signature validation), so the honest flow everywhere is:
// check GitHub → toast "nuova versione" → click apre la pagina release.

const RELEASES_API = 'https://api.github.com/repos/Maximilione/DJtoGraphikz/releases/latest'
const RELEASES_PAGE = 'https://github.com/Maximilione/DJtoGraphikz/releases/latest'
const CHECK_EVERY_MS = 6 * 3600_000
/** after a failed check: a set is shorter than six hours, the Wi-Fi comes up minutes after the app */
const RETRY_MS = 10 * 60_000

/** "v0.22.1-beta" → [0, 22, 1] for comparison */
function parseVer(v: string): number[] {
  const m = v.replace(/^v/, '').match(/^(\d+)\.(\d+)\.(\d+)/)
  return m ? [+m[1], +m[2], +m[3]] : [0, 0, 0]
}

export function isNewer(remote: string, local: string): boolean {
  const r = parseVer(remote)
  const l = parseVer(local)
  for (let i = 0; i < 3; i++) {
    if (r[i] > l[i]) return true
    if (r[i] < l[i]) return false
  }
  // same numbers: 1.0.0 is what the 1.0.0-beta users are waiting for
  return local.includes('-') && !remote.includes('-')
}

export function setupUpdateCheck(getControlWindow: () => BrowserWindow | null) {
  // dev builds run from source — checking would only nag (DJG_FORCE_UPDATE_CHECK for testing)
  if (!app.isPackaged && !process.env.DJG_FORCE_UPDATE_CHECK) return

  let notified = ''

  /** true when GitHub answered, new version or not */
  const check = async (): Promise<boolean> => {
    try {
      // a captive portal or a dead Wi-Fi left the request (and its socket) open for good
      const res = await net.fetch(RELEASES_API, { headers: { 'User-Agent': 'DJtoGraphikz' }, signal: AbortSignal.timeout(15_000) })
      if (!res.ok) return false
      const rel = await res.json() as { tag_name?: string }
      const tag = rel.tag_name || ''
      if (!tag || tag === notified || !isNewer(tag, app.getVersion())) return true
      notified = tag
      const win = getControlWindow()
      if (win && !win.isDestroyed()) win.webContents.send('update:available', { version: tag })
      console.log('[Update] nuova versione disponibile:', tag)
      return true
    } catch { return false /* offline in a club */ }
  }

  // The toast lives in the renderer: a console that reloads (crash recovery)
  // or finishes loading after the check lost it until the next version.
  getControlWindow()?.webContents.on('did-finish-load', () => {
    const win = getControlWindow()
    if (notified && win && !win.isDestroyed()) win.webContents.send('update:available', { version: notified })
  })

  // no browser, no handler for https: a rejection nobody caught
  ipcMain.on('update:open', () => { shell.openExternal(RELEASES_PAGE).catch(() => {}) })

  const loop = async () => { setTimeout(loop, await check() ? CHECK_EVERY_MS : RETRY_MS) }
  setTimeout(loop, 15_000) // not during boot jank
}

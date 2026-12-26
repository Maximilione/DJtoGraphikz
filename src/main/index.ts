import { app, BrowserWindow, dialog, ipcMain, Menu, powerSaveBlocker, protocol, screen, session, systemPreferences } from 'electron'
import { writeFileSync } from 'fs'

// Menu/dock/notifications name (the bold macOS menu-bar name in dev still reads
// "Electron" from the dev binary's Info.plist — the packaged app shows this)
app.setName('DJtoGraphikz')

// Chromium suspends an AudioContext created without a click, and a suspended
// context feeds the analyser silence while the media element happily plays on
// — which reads exactly like "the beat detection is broken". Nothing here is a
// web page that should be quiet until asked: the projector is the product.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')

// After a second crash of the GPU process (driver, heavy shader) Chromium blocks
// WebGL for the page: the context is lost and never restored, on the console and
// on every wall, until the app restarts. That guards a browser from hostile
// pages; here the content is ours. The switch lifts the separate cap on GPU
// crashes, after which there is no GPU process at all. The trade: a driver that
// always crashes may never get Chromium's software fallback.
app.disableDomainBlockingFor3DAPIs()
app.commandLine.appendSwitch('disable-gpu-process-crash-limit')
import { join } from 'path'
import { setupIpcHandlers } from './ipc-handlers'
import { publishOutput, setupRemoteServer } from './remote-server'
import { setupOscServer } from './osc-server'
import { setupProDjLink } from './prodjlink'
import { setupStagelinq } from './stagelinq'
import { setupRecording } from './recording'
import { setupBackup } from './backupStore'
import { setupUpdateCheck } from './update-check'
import { setupArtnet } from './artnet'
import { setupDebugLog, logWindow, logDisplayState, logLine } from './debug-log'
import { VIDEO_RE, SEQ_RE, IMAGE_RE } from '../shared/mediaFormats'
import { restoreFrames, type VideoDeck } from '../engine/videoDeck'
import { DEFAULT_OUTPUT as DEFAULT_CFG, HANG_GRACE_MS, LOST_KILL_FORGET_MS, LOST_PINGS, adoptsPlugged, compositionSize, hangVerdict, lostVerdict, movesTogether, pickDisplay, sanitizeOutputs, type OutputCfg } from '../shared/outputs'
import { stat } from 'fs/promises'
import { mediaResponse } from './mediaRange'

let controlWindow: BrowserWindow | null = null
let quitting = false

// One instance. A second double-click on the icon used to open a second
// analyser, a second projector on the same display and a remote server on the
// next port, while the phone stayed paired to the first. The release gate and
// the parallel smoke-test instances (DJG_VITE_PORT) are the exception.
// app.quit() before ready does not stop whenReady from firing: the second
// instance checks this there and builds nothing (no window, no socket).
const primaryInstance = !!process.env.DJG_SELFTEST || !!process.env.DJG_VITE_PORT || app.requestSingleInstanceLock()
if (!primaryInstance) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (controlWindow && !controlWindow.isDestroyed()) {
      if (controlWindow.isMinimized()) controlWindow.restore()
      controlWindow.focus()
    }
  })
}

// Windows may stop presenting a window another one covers (the DJ software over
// the console), and backgroundThrottling:false does not cover occlusion on
// every version. The control window is where audio:data for the projector is made.
if (process.platform === 'win32') app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion')

/**
 * One show, many walls.
 *
 * An output is a window on a display plus the part of the composition it
 * presents. The engine state travels to every output unchanged — it is the
 * show — while this is about the room: which screen, at what resolution, which
 * rectangle of the canvas, and how hard to drive it (a LED wall crushes blacks
 * and runs hot at full white).
 *
 * Plain JSON: `OutputCfg` and the rules that keep it sane are in
 * `src/shared/outputs.ts`, one copy for the renderer and for main.
 */

interface Output {
  id: number
  win: BrowserWindow
  cfg: OutputCfg
  /**
   * The display this output belongs to. Per output and not global: with one
   * projector a global was enough, with two the second one inherited the
   * first one's screen and both landed on the same wall.
   */
  displayId: number | null
  /** Projector screen unplugged mid-projection: put the projection back when it returns */
  lostDisplayId?: number
  /** The screen the list says while the window sits on the one it was moved to by hand */
  draggedFrom?: number | null
  /** Chromium reported the renderer unresponsive and it has not come back */
  hung?: boolean
  /** When the liveness ping still waiting for its answer was sent */
  pingAt?: number
  /** Pings in a row answered with the GPU context lost: alive, and painting nothing */
  lostPings?: number
  /** Hung again on the show it was already killed for: reported, not killed */
  hangWarned?: boolean
  /** Bumped by every setOutputFullscreen: the delayed bounds checks of an older call stand down */
  fsGen?: number
}

/** id 1 is the projector every existing feature (and the release gate) means. */
const PRIMARY = 1
const outputs = new Map<number, Output>()
/** The list the renderer last asked for: what "Riapri uscita" and a returning display rebuild from */
let wantedCfgs: OutputCfg[] = [DEFAULT_CFG]
/** Outputs on the list with no display to go on (unplugged, or another output is on it): the chip names them */
const waiting = new Set<number>()
/** Screens just plugged in that the projector may take in a moment: no other output picks them on its own */
const reserved = new Set<number>()

function primaryOutput(): Output | null {
  const o = outputs.get(PRIMARY)
  return o && !o.win.isDestroyed() ? o : null
}

function liveOutputs(): Output[] {
  return [...outputs.values()].filter(o => !o.win.isDestroyed())
}

/** Every output gets the show. Replaces the single `outputWindow?.send`. */
function broadcastOutputs(channel: string, ...args: unknown[]) {
  // 30Hz path (audio + state): iterate in place, no array per call
  for (const o of outputs.values()) if (!o.win.isDestroyed()) o.win.webContents.send(channel, ...args)
  // OBS / browsers on the LAN: same channels, same args, over SSE (I2)
  publishOutput(channel, ...args)
}

/**
 * Test card on the walls, asked by the console. Kept in memory only and dropped
 * with the console: a wall nobody can bring back to the show must not keep it.
 * To the windows and not through broadcastOutputs: a stream keeps the show.
 */
let testCard = false
function setTestCard(on: boolean) {
  if (on === testCard) return
  testCard = on
  logLine('output', `immagine di prova ${on ? 'accesa' : 'spenta'}`)
  for (const o of liveOutputs()) o.win.webContents.send('output:test-card', on ? o.id : null)
}

/**
 * What an output needs before its first frame: its slice, its resolution, the
 * last state and every overlay. Same for a window on did-finish-load and for a
 * browser that connects mid-set — one function, or the two drift.
 */
function replayShow(send: (channel: string, ...args: unknown[]) => void, cfg: OutputCfg) {
  // Its own slice first: an output that gets the show before it knows which
  // part of it to present shows the whole canvas for a frame.
  send('output:slice', cfg)
  send('output:set-resolution', cfg.width, cfg.height)
  if (lastEngineState) send('engine:state-update', lastEngineState)
  for (const data of overlays.values()) send('overlay:add', data)
}

// The display an output belongs to. Without this the window drifts: macOS
// resolves simpleFullScreen against the CURRENT screen, so toggling fullscreen
// eventually lands the output on the laptop and the projector goes black
// (seen in a session log: display 2 → 1050px → display 1 fullscreen).
// Never a display another output is on: the fallback used to be "the first
// screen that is not the laptop" for every output, so a second wall whose own
// screen was missing came up on top of the first (rules in pickDisplay).
const controlDisplayId = () => controlWindow && !controlWindow.isDestroyed()
  ? screen.getDisplayMatching(controlWindow.getBounds()).id : null

const flatDisplays = () => screen.getAllDisplays().map(d => ({ id: d.id, internal: d.internal, x: d.bounds.x, y: d.bounds.y }))
/** Displays another live output is on */
const ownedByOthers = (id: number) => liveOutputs().filter(o => o.id !== id).map(o => o.displayId)
/** The console's display and the ones configured for another output: never picked automatically */
const avoidFor = (id: number) => [controlDisplayId(), ...wantedCfgs.map((c, i) => i + 1 === id ? null : c.displayId)]

function pickOutputDisplay(id: number, wantedIds: (number | null)[]): Electron.Display | undefined {
  const picked = pickDisplay(
    flatDisplays(),
    wantedIds,
    ownedByOthers(id),
    id === PRIMARY ? avoidFor(id) : [...avoidFor(id), ...reserved],
    id === PRIMARY,
  )
  return screen.getAllDisplays().find(d => d.id === picked)
}

/** The projector, or a second wall on "Automatico": one with a screen of its own waits for that */
function adopts(o: Output, added: number): boolean {
  return (o.id === PRIMARY || o.cfg.displayId === null) && adoptsPlugged(added, flatDisplays(),
    // full screen over the console, for want of a wall, is not projecting
    { displayId: o.displayId, lostDisplayId: o.lostDisplayId, fullscreen: o.win.isAlwaysOnTop() && flatDisplays().some(d => d.id === o.displayId) },
    ownedByOthers(o.id), avoidFor(o.id))
}

/** A returning screen may come back after another one: its own output gets it first */
const ADOPT_DELAY_MS = 3000

function targetDisplay(o: Output) {
  return pickOutputDisplay(o.id, [o.displayId, o.cfg.displayId])
}

/**
 * Full-screen projection WITHOUT macOS fullscreen.
 *
 * Every black-projector report traced back to the fullscreen transition:
 * simpleFullScreen on a frameless window on a secondary display gives macOS a
 * window it may put on another Space, resize against the wrong screen, or stop
 * compositing — while the renderer happily keeps painting (the session logs
 * show frames advancing the whole time).
 *
 * A borderless window sized to the display and raised above the menu bar looks
 * identical on the projector and has none of that machinery.
 */
function setOutputFullscreen(o: Output, on: boolean) {
  const win = o.win
  // On "Automatico" the display it was on counts as configured: once that is
  // gone for good, full screen means any free one. Not when leaving projection:
  // the small window would go and take a screen.
  const own = targetDisplay(o) ?? (on && o.cfg.displayId === null ? pickOutputDisplay(o.id, [null]) : undefined)
  // A second wall with nowhere of its own stays a window: full screen on the
  // display it happens to sit on is full screen over another output.
  if (!own && on && o.id !== PRIMARY) {
    logLine('output', `uscita ${o.id}: nessuno schermo libero, resta in finestra`)
    return
  }
  // No display of its own (unplugged, single screen): work on the one it is
  // on, without claiming it — another output may be there.
  const d = own ?? screen.getDisplayMatching(win.getBounds())
  if (own) o.displayId = own.id
  const gen = o.fsGen = (o.fsGen ?? 0) + 1
  // never leave a stale macOS fullscreen state behind (older versions set it)
  if (win.isSimpleFullScreen()) win.setSimpleFullScreen(false)
  if (win.isFullScreen()) win.setFullScreen(false)

  if (on) {
    if (own) o.lostDisplayId = undefined   // projecting again (by hand or on return): nothing to restore
    win.setAlwaysOnTop(true, 'screen-saver')   // covers menu bar and Dock
    try { win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true }) } catch { /* not macOS */ }
    if (!win.isVisible()) win.showInactive()   // never re-show: that flashes
    // A normal-level window cannot sit under the menu bar, so at creation macOS
    // shrinks it (1080 -> 1050) and the projector keeps a strip of desktop on
    // top. Once the window is at screen-saver level it can cover the whole
    // display — but the level change needs a beat to take effect, so assert the
    // bounds again shortly after. Only when they actually differ: every
    // setBounds repaints the background black until the renderer presents,
    // which is the "flash then black" people report.
    const assertBounds = () => {
      // A later call (windowed again, or another display) owns the window now:
      // these timers used to pull it back to this call's display.
      if (win.isDestroyed() || o.fsGen !== gen) return
      const b = win.getBounds()
      if (b.x !== d.bounds.x || b.y !== d.bounds.y ||
          b.width !== d.bounds.width || b.height !== d.bounds.height) {
        win.setBounds(d.bounds)
      }
    }
    assertBounds()
    setTimeout(assertBounds, 120)
    setTimeout(() => {
      // closed or recreated within 500ms: getBounds on a destroyed window
      // throws, and that landed in the log as a false main/fatal
      if (win.isDestroyed() || o.fsGen !== gen) return
      assertBounds()
      logLine('output', `bounds finali ${JSON.stringify(win.getBounds())}`)
    }, 500)
  } else {
    win.setAlwaysOnTop(false)
    const w = Math.round(d.bounds.width * 0.6)
    const h = Math.round(d.bounds.height * 0.6)
    win.setBounds({ x: d.bounds.x + 40, y: d.bounds.y + 40, width: w, height: h })
  }
  logLine('output', `uscita ${o.id}: proiezione=${on} su display ${d.id} ${JSON.stringify(win.getBounds())}`)
}

/**
 * Esc: an output covering the console goes back to a window. With a single
 * screen (or a mirrored projector) full screen there is legitimate, but the
 * mouse could no longer reach the button that ends it. A wall on another
 * display is never touched.
 */
function uncoverConsole() {
  const over = liveOutputs().filter(o => o.win.isAlwaysOnTop() && screen.getDisplayMatching(o.win.getBounds()).id === controlDisplayId())
  for (const o of over) setOutputFullscreen(o, false)
  if (over.length) notifyOutputChanged()
}

/** Tell a window its display's refresh rate: the dynamic-resolution thresholds follow it */
function sendDisplayHz(win: BrowserWindow | null) {
  if (win && !win.isDestroyed()) win.webContents.send('output:display-hz', screen.getDisplayMatching(win.getBounds()).displayFrequency || 60)
}

/** Put each projector back if it wandered off its display */
function keepOutputOnItsDisplay() {
  sendDisplayHz(controlWindow)   // the console renders too: at 30 or 50 Hz its preview dropped to 30%
  for (const o of liveOutputs()) {
    sendDisplayHz(o.win)
    if (o.displayId === null) continue
    const current = screen.getDisplayMatching(o.win.getBounds()).id
    if (current === o.displayId) continue
    if (!o.win.isAlwaysOnTop()) {
      // A windowed output is where the user dragged it: that is its display
      // now (it used to snap back every 4s). Not while it waits for its own
      // screen to return, not onto a display another output is on, and not
      // the console's: full screen from there would cover the console.
      if (o.lostDisplayId === undefined && current !== controlDisplayId() &&
          !liveOutputs().some(x => x !== o && x.displayId === current)) {
        logLine('output', `uscita ${o.id} in finestra spostata sul display ${current}`)
        o.draggedFrom = o.cfg.displayId   // or the next trim tick would take it back there
        o.displayId = current
        notifyOutputChanged()
      }
      continue
    }
    const d = screen.getAllDisplays().find(x => x.id === o.displayId)
    if (!d) continue                   // that screen is gone: leave it alone
    logLine('output', `uscita ${o.id} finita sul display ${current}, riportata su ${d.id}`)
    setOutputFullscreen(o, true)
  }
}

// Cached for output-window replay: a late-loading or recreated output window
// gets the latest engine state + overlays instead of defaults.
let lastEngineState: unknown = null
const overlays = new Map<string, Record<string, unknown>>()

// A hung renderer is not a crashed one: nothing fires render-process-gone, the
// wall stays on its last frame and the window still counts as open, so neither
// the recovery nor "Riapri uscita" did anything. After the grace (a shader
// compile blocks the thread for seconds and is not a hang) the renderer is
// crashed on purpose, and the recovery for crashes takes it from there — once
// per show (see hangVerdict): the second time it is only reported.
/** Bumped whenever what replayShow hands an output changes */
let showRev = 0
/** The showRev each output id was last killed for hanging on: by id, the recreated window is a new Output */
const hangKilledAt = new Map<number, number>()
/** How many times each output id was killed for a lost GPU context, and when last (see lostVerdict) */
const lostKills = new Map<number, { n: number; at: number }>()

function onHang(o: Output, stuckMs: number) {
  if (quitting || o.win.isDestroyed()) return
  const verdict = hangVerdict(stuckMs, showRev, hangKilledAt.get(o.id))
  if (verdict === 'wait') return
  if (verdict === 'kill') {
    hangKilledAt.set(o.id, showRev)
    logLine('output/fatal', `uscita ${o.id}: renderer bloccato da piu' di ${HANG_GRACE_MS / 1000}s, lo riavvio`)
    try { o.win.webContents.forcefullyCrashRenderer() } catch { /* already gone */ }
    return
  }
  warnHung(o, 'di nuovo bloccata sullo stesso stato')
}

// The renderer answers but its context did not come back: the wall is on the
// "no signal" placard. A new renderer gets a new context.
function onLost(o: Output) {
  if (quitting || o.win.isDestroyed()) return
  const kills = lostKills.get(o.id)?.n ?? 0
  const verdict = lostVerdict(o.lostPings ?? 0, showRev, hangKilledAt.get(o.id), kills)
  if (verdict === 'wait') return
  if (verdict === 'kill') {
    hangKilledAt.set(o.id, showRev)
    lostKills.set(o.id, { n: kills + 1, at: Date.now() })
    logLine('output/fatal', `uscita ${o.id}: contesto GPU perso e non tornato, la riavvio`)
    try { o.win.webContents.forcefullyCrashRenderer() } catch { /* already gone */ }
    return
  }
  warnHung(o, 'contesto GPU di nuovo perso')
}

function warnHung(o: Output, why: string) {
  if (o.hangWarned) return
  o.hangWarned = true
  logLine('output/fatal', `uscita ${o.id}: ${why}, non la riavvio (cambia effetto o Riapri uscita)`)
  notifyOutputChanged()   // the console reads `hung` from output:info and says so
}

function hangOver(o: Output) {
  if (!o.hangWarned || o.lostPings) return   // answering again is not painting again
  o.hangWarned = false
  notifyOutputChanged()
}

// Chromium's own 'unresponsive' needs an input event to notice, and a
// projector gets none: ask each renderer for an answer and time it.
function pingOutputs() {
  const now = Date.now()
  for (const o of liveOutputs()) {
    const wc = o.win.webContents
    // a script sent while the page loads is answered after the load, however long that takes
    if (wc.isLoading()) { o.pingAt = undefined; continue }
    if (o.pingAt) { onHang(o, now - o.pingAt); continue }
    o.pingAt = now
    const back = (lost?: unknown) => {
      if (o.pingAt !== now) return
      o.pingAt = undefined
      if (lost === true) { o.lostPings = (o.lostPings ?? 0) + 1; onLost(o); return }
      o.lostPings = 0
      // healthy for a while, not just freshly restarted: a new count
      if (now - (lostKills.get(o.id)?.at ?? now) > LOST_KILL_FORGET_MS) lostKills.delete(o.id)
      hangOver(o)
    }
    // set by output-main before anything can fail there; true also when the engine never started
    wc.executeJavaScript(`window['djgContextLost']?.() === true`).then(back, () => back())
  }
}

const isHung = (o: Output) => !!o.hung || (o.lostPings ?? 0) >= LOST_PINGS || (!!o.pingAt && Date.now() - o.pingAt > 2000)

/** Renderer crash times per output id, for the recreate backoff */
const crashTimes = new Map<number, number[]>()
const CRASH_WINDOW_MS = 60_000
const CRASH_MAX = 4

/**
 * The release gate (scripts/check-output.py) launches the whole app. On the
 * machine someone is working on that meant windows jumping in front of them
 * and stealing the keyboard, several times per release — so under the self-test
 * every window comes up without focus and the app stays out of the Dock.
 */
const SELFTEST = !!process.env.DJG_SELFTEST

// True while the user has to decide: the caller must cancel the close or quit.
let closeConfirmed = false
let closeAsking = false
function askBeforeClosing(): boolean {
  if (SELFTEST || closeConfirmed || !controlWindow || !liveOutputs().some(o => o.win.isAlwaysOnTop())) return false
  if (closeAsking) return true
  closeAsking = true
  dialog.showMessageBox(controlWindow, {
    type: 'warning',
    message: 'Il proiettore è a schermo intero',
    detail: 'Chiudere la finestra di controllo spegne tutte le uscite.',
    buttons: ['Resta', 'Chiudi e spegni il proiettore'],
    defaultId: 0, cancelId: 0,
  }).then(r => {
    closeAsking = false
    if (r.response === 1) { closeConfirmed = true; app.quit() }
  }).catch(() => { closeAsking = false })
  return true
}

/**
 * Headless-ish tests: under the self-test every window is fully transparent,
 * click-through and unfocusable, so a 5-minute sweep no longer takes over a
 * screen. It stays on screen to the compositor (real GPU frames, no
 * occlusion throttling), the user just cannot see or touch it.
 * DJG_VISIBLE=1 brings the windows back for debugging.
 */
function ghost(win: BrowserWindow): void {
  if (!SELFTEST || process.env.DJG_VISIBLE === '1') return
  win.setOpacity(0)
  win.setIgnoreMouseEvents(true)
  win.setFocusable(false)
}

function createControlWindow(): BrowserWindow {
  // Open almost full screen on the built-in display, or the main one: not where
  // the pointer is, which may be the projector, and the output would then go
  // full screen over the console (work area: below the
  // menu bar and above the Dock). Not macOS fullscreen: no Space transition.
  // Under the self-test the old fixed size stays, the captures depend on it.
  const wa = (screen.getAllDisplays().find(d => d.internal) ?? screen.getPrimaryDisplay()).workArea
  const win = new BrowserWindow({
    ...(SELFTEST
      ? { width: 1280, height: 800 }
      : { x: wa.x, y: wa.y, width: wa.width, height: wa.height }),
    minWidth: 900,
    minHeight: 600,
    title: 'DJtoGraphikz',
    backgroundColor: '#0a0a0a',
    show: false,          // shown below: focused normally, inactive under test
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      // Keep audio/rendering alive when the control window loses focus
      backgroundThrottling: false,
    }
  })
  ghost(win)
  win.once('ready-to-show', () => {
    if (win.isDestroyed()) return
    if (SELFTEST) win.showInactive()
    else win.show()
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    win.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }

  // Open DevTools in dev mode
  if (process.env.ELECTRON_RENDERER_URL) {
    win.webContents.openDevTools({ mode: 'bottom' })
  }

  // Renderer warnings and errors: session log (and the terminal in dev)
  logWindow(win, 'control')

  // The control renderer makes audio:data and the state for every projector,
  // and runs the Auto VJ, MIDI and DMX: when it died, the walls froze on the
  // last frame until someone restarted the app mid-set. A reload brings it
  // back in a second or two (the look comes from the saved settings, the
  // outputs keep going on main's last state meanwhile). Repeats back off and
  // give up after a few in a minute, so a renderer that dies on load does not
  // spin.
  // A reloaded console starts with no overlays and does not know the old ids:
  // what main cached would stay on the walls with nothing able to remove it.
  let navigated = false
  win.webContents.on('did-navigate', () => {
    setTestCard(false)
    if (navigated) {
      for (const id of overlays.keys()) broadcastOutputs('overlay:remove', id)
      overlays.clear()
    }
    navigated = true
  })

  let reloads: number[] = []
  win.webContents.on('render-process-gone', (_e, d) => {
    setTestCard(false)
    if (quitting || d.reason === 'clean-exit' || win.isDestroyed()) return
    const now = Date.now()
    reloads = [...reloads.filter(t => now - t < 60_000), now]
    if (reloads.length > 3) {
      console.error(`[Main] control renderer: ${reloads.length} crash in 60s, non lo ricarico (${d.reason})`)
      // Async: a sync dialog blocks main, which relays state and audio to the walls
      if (!SELFTEST) void dialog.showMessageBox(win, {
        type: 'error',
        message: 'La console si è chiusa più volte di seguito',
        detail: 'Le uscite restano sull\'ultimo stato. Ricarica per riprovare.',
        buttons: ['Ricarica', 'Annulla'], defaultId: 0, cancelId: 1,
      }).then(r => {
        if (r.response === 0 && !quitting && !win.isDestroyed()) { reloads = []; win.webContents.reload() }
      })
      return
    }
    console.error(`[Main] control renderer gone (${d.reason}), ricarico tra ${500 * reloads.length}ms`)
    setTimeout(() => { if (!quitting && !win.isDestroyed()) win.webContents.reload() }, 500 * reloads.length)
  })

  return win
}

/**
 * The call that pins an output on every Space also turns the app into an
 * accessory: no Dock icon, no Cmd+Tab, no menu bar. It is kept, because it is
 * also what stops Cmd+H from hiding the walls, and the icon is asked back.
 * Once, after the last window: Electron ignores a hide that comes within a
 * second of a show, and the next output would be hideable.
 */
let dockTimer: NodeJS.Timeout | undefined
function showInDock() {
  if (SELFTEST) return
  clearTimeout(dockTimer)
  dockTimer = setTimeout(() => { void app.dock?.show() }, 1500)
}

/** `was`: the crashed output this one replaces, to come back on the display it was on */
function createOutputWindow(id: number, cfg: OutputCfg, was?: Output): Output | null {
  // The configured display wins; otherwise an external screen nobody else is
  // on, so a first run still finds the projector on its own.
  const externalDisplay = pickOutputDisplay(id, [was?.displayId ?? null, cfg.displayId])
  // Only the projector opens without a display (as a window, for dev): any
  // other output would be a second window over the first wall.
  if (!externalDisplay && id !== PRIMARY) {
    if (!waiting.has(id)) {
      waiting.add(id)
      logLine('output', `uscita ${id}: schermo ${cfg.displayId ?? 'automatico'} non collegato o gia' occupato, non la apro`)
      notifyOutputChanged()
    }
    return null
  }
  waiting.delete(id)

  const bounds = externalDisplay
    ? externalDisplay.bounds
    : { x: 100, y: 100, width: 1920, height: 1080 }

  const win = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    // Borderless window sized to the projector: no macOS fullscreen anywhere in
    // this app, so there is no transition that can strand or freeze the surface
    frame: false,
    backgroundColor: '#000000',
    show: false,          // shown inactive below: B, F and PANIC are keys of the console
    paintWhenInitiallyHidden: true,
    // macOS reserves the menu-bar strip on every display, shrinking the window
    // to 1050 of 1080 and leaving desktop visible at the top of the projection
    enableLargerThanScreen: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      // Never throttle the projector when it has no focus (it never has)
      backgroundThrottling: false,
    }
  })
  ghost(win)
  win.showInactive()

  const out: Output = { id, win, cfg, displayId: externalDisplay?.id ?? null, draggedFrom: was?.draggedFrom }
  outputs.set(id, out)

  // macOS gives each display its own Space: a projector window that lands on a
  // Space the monitor isn't showing looks exactly like "second screen black",
  // while the window still reports itself visible. Pin it everywhere.
  try {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  } catch { /* not macOS */ }
  showInDock()

  // If no external display, show as a regular window for dev.
  // We still wait for the first painted frame before raising the window, so the
  // projector never gets presented while it has nothing to show.
  if (!externalDisplay) {
    win.setSize(960, 540)
  } else {
    win.once('ready-to-show', () => {
      if (win.isDestroyed()) return
      // Going fullscreen before the renderer has painted its first frame is
      // exactly when the projector comes up black: the macOS fullscreen
      // transition catches a window that is not compositing yet. Wait for the
      // output renderer to report a real frame (with a safety timeout).
      // Whatever ends the wait — paint, timeout or the window dying first —
      // removes the listener and the timer: a window that died before its
      // first paint used to leave its listener on ipcMain for good, one more
      // per recreation, each run again on every later 'output:painted'.
      let entered = false
      let timer: NodeJS.Timeout | null = null
      const cleanup = () => {
        ipcMain.removeListener('output:painted', onPainted)
        if (timer) { clearTimeout(timer); timer = null }
      }
      const goFullscreen = () => {
        cleanup()
        if (entered || win.isDestroyed()) return
        entered = true
        setOutputFullscreen(out, true)
      }
      // `once` would be consumed by whichever output painted first, leaving the
      // others waiting on the 2.5s timeout — so match on the sender instead.
      const onPainted = (e: Electron.IpcMainEvent) => {
        if (!win.isDestroyed() && e.sender === win.webContents) goFullscreen()
      }
      ipcMain.on('output:painted', onPainted)
      timer = setTimeout(goFullscreen, 2500)
      win.once('closed', cleanup)
    })
  }

  if (process.env.ELECTRON_RENDERER_URL) {
    win.loadURL(`${process.env.ELECTRON_RENDERER_URL}/output.html`)
  } else {
    win.loadFile(join(__dirname, '../renderer/output.html'))
  }

  // Output renderer errors were invisible until now: without this, a broken
  // projector window fails silently and looks like "black screen"
  logWindow(win, 'output', id)

  // Initial-state handshake: replay cached engine state + overlays so the
  // projector never sits on defaults (output-main.ts subscribes at load)
  win.webContents.on('did-finish-load', () => {
    logDisplayState('output caricata', controlWindow, win)
    replayShow((channel, ...args) => win.webContents.send(channel, ...args), out.cfg)
    if (testCard) win.webContents.send('output:test-card', out.id)
    sendDisplayHz(win)
  })

  // Auto-recreate if the output renderer crashes mid-set. The first crash
  // comes back at once, as before; a renderer that dies while loading (OOM,
  // GPU driver, broken bundle) would otherwise spin create→crash→create at
  // full CPU and GPU, so repeats back off and stop after a few in a minute.
  // 'Riapri uscita' (output:reopen) is the retry.
  win.webContents.on('render-process-gone', (_e, details) => {
    console.error(`[Main] output ${out.id} renderer gone:`, details.reason)
    const id = out.id   // may have changed since: removeOutput
    if (outputs.get(id) === out) outputs.delete(id)
    win.destroy()
    if (quitting || !controlWindow) return
    const now = Date.now()
    const recent = [...(crashTimes.get(id) ?? []).filter(t => now - t < CRASH_WINDOW_MS), now]
    crashTimes.set(id, recent)
    if (recent.length > CRASH_MAX) {
      logLine('output/fatal', `uscita ${id}: ${recent.length} crash in ${CRASH_WINDOW_MS / 1000}s, non la ricreo (Riapri uscita per riprovare)`)
      notifyOutputChanged()
      return
    }
    const delay = (recent.length - 1) * 1000
    // Same id and same config: a crashed second wall comes back as itself,
    // on the display it was actually on.
    const recreate = () => {
      if (!quitting && controlWindow && !outputs.has(id) && id <= wantedCfgs.length) {   // or taken off the list meanwhile
        createOutputWindow(id, out.cfg, out)
      }
    }
    if (delay === 0) recreate()
    else setTimeout(recreate, delay)
  })

  let hangTimer: NodeJS.Timeout | null = null
  const stopHangTimer = () => { if (hangTimer) { clearTimeout(hangTimer); hangTimer = null } }
  win.webContents.on('unresponsive', () => {
    out.hung = true
    hangTimer ??= setTimeout(() => { hangTimer = null; onHang(out, HANG_GRACE_MS) }, HANG_GRACE_MS)
  })
  win.webContents.on('responsive', () => { out.hung = false; stopHangTimer(); hangOver(out) })

  win.on('closed', () => {
    stopHangTimer()
    if (outputs.get(out.id) === out) outputs.delete(out.id)
    notifyOutputChanged()
  })

  notifyOutputChanged()
  return out
}

/**
 * An output taken off the list: the ones after it scale down by one, windows
 * included. By position alone the last window closed instead, and the wall to
 * switch off stayed on with the next one's crop.
 */
function removeOutput(id: number) {
  const gone = outputs.get(id)
  for (const m of [outputs, crashTimes, hangKilledAt, lostKills] as Map<number, unknown>[]) {
    const rest = [...m].filter(([k]) => k !== id)
    m.clear()
    for (const [k, v] of rest) m.set(k > id ? k - 1 : k, v)
  }
  for (const [k, o] of outputs) o.id = k
  wantedCfgs = wantedCfgs.filter((_, i) => i + 1 !== id)
  waiting.clear()   // reconcile fills it again
  if (gone && !gone.win.isDestroyed()) gone.win.destroy()
}

/**
 * The renderer owns the list and hands it over whole; main makes the windows
 * match it. One door instead of add/remove/update, so a half-applied change
 * cannot leave a window nobody is tracking.
 */
function reconcileOutputs(list: OutputCfg[]) {
  const before = wantedCfgs
  const wanted = wantedCfgs = list.length ? list : [DEFAULT_CFG]
  for (const id of waiting) if (id > wanted.length) waiting.delete(id)
  // Close the extra ones first: the display one of them frees may be claimed
  // by an output below.
  for (const [id, o] of [...outputs]) {
    if (id > wanted.length) {
      outputs.delete(id)
      if (!o.win.isDestroyed()) o.win.destroy()
    }
  }
  // Who goes where, decided and assigned for everyone before any window moves:
  // a screen still marked as the neighbour's is refused.
  const moved = new Map<number, boolean>()   // id -> full screen on arrival
  const move = (o: Output, displayId: number, full: boolean) => { o.displayId = displayId; moved.set(o.id, full) }
  const moveToChosen = () => {
    const goes = movesTogether(flatDisplays(), wanted.map((cfg, i) => {
      const o = outputs.get(i + 1)
      return { id: i + 1, displayId: o?.displayId ?? null, wanted: cfg.displayId, draggedFrom: o?.draggedFrom }
    }))
    for (const [id, displayId] of goes) { const o = outputs.get(id); if (o) move(o, displayId, true) }
  }
  for (const o of liveOutputs()) if (before[o.id - 1]?.displayId !== wanted[o.id - 1].displayId) o.draggedFrom = undefined
  moveToChosen()
  // Placed on its own (at start, before the list said who goes where) on the
  // screen another output is configured for: leave it, if there is a free one.
  for (const o of liveOutputs()) {
    if (wanted[o.id - 1].displayId !== null || !wanted.some((c, j) => j !== o.id - 1 && c.displayId !== null && c.displayId === o.displayId)) continue
    const free = pickOutputDisplay(o.id, [null])
    if (free) move(o, free.id, o.win.isAlwaysOnTop())
  }
  moveToChosen()   // onto the screens just left
  wanted.forEach((cfg, i) => {
    const id = i + 1
    const o = outputs.get(id)
    if (!o || o.win.isDestroyed()) { createOutputWindow(id, cfg); return }
    const prev = o.cfg
    o.cfg = cfg
    o.win.webContents.send('output:slice', cfg)
    if (testCard) o.win.webContents.send('output:test-card', id)   // removeOutput may have renumbered it
    // a resize only when the size changed: the renderer sends the whole list
    // on every keystone or trim tick, and each one used to resize every window
    if (!prev || prev.width !== cfg.width || prev.height !== cfg.height) {
      o.win.webContents.send('output:set-resolution', cfg.width, cfg.height)
    }
    const full = moved.get(id)
    if (full !== undefined) setOutputFullscreen(o, full)
  })
  notifyOutputChanged()
}

// Control window keeps a status chip in sync (U1.3)
function notifyOutputChanged() {
  if (controlWindow && !controlWindow.isDestroyed()) {
    controlWindow.webContents.send('output:changed')
  }
}

// Recreate the projector on demand if the user closed it
function ensureOutputWindow(): Output {
  // never null for the projector: it opens as a window when it has no display
  return primaryOutput() ?? createOutputWindow(PRIMARY, wantedCfgs[0])!
}

/**
 * Video overlays stream from disk instead of being read into a Blob. Both
 * windows create their own <video> from the same path, so reading the file
 * meant two full copies in RAM — a 1GB clip took the renderer down mid-set.
 * Must be declared before the app is ready.
 * ponytail: no narrower guard than the video extension — the renderer can
 * already read any path through `asset:read-file`, so this adds no reach.
 * corsEnabled: without it recent Electron (44) refuses every fetch() of the scheme from
 * the packaged page (HAP clips, frame sequences); with it a <video> needs
 * crossOrigin, or its frames cannot be uploaded to WebGL.
 */
protocol.registerSchemesAsPrivileged([{
  scheme: 'djg-media',
  privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, corsEnabled: true },
}])

const VIDEO_EXT = VIDEO_RE
/** The dry-run audio the gate feeds the analyser; same door as video. */
const AUDIO_EXT = /\.(wav|mp3|m4a|aac|ogg|flac)$/i

app.whenReady().then(async () => {
  if (!primaryInstance) return
  setupDebugLog()

  // Without this a GPU crash leaves only "context LOST" in the session log, never the cause
  app.on('child-process-gone', (_e, d) => {
    if (quitting || d.reason === 'clean-exit') return
    logLine('main/error', `processo ${d.type} terminato: ${d.reason} (codice ${d.exitCode})`)
  })

  // A file dropped outside a drop zone navigates the window to file://...: the
  // console (engine, audio, MIDI, DMX) is gone with no crash to recover from.
  app.on('web-contents-created', (_e, wc) => {
    wc.on('will-navigate', (e, url) => { if (url !== wc.getURL()) e.preventDefault() })
    // from any window: the focus stays on the console, unless the output was clicked
    wc.on('before-input-event', (_ev, input) => { if (input.type === 'keyDown' && input.key === 'Escape') uncoverConsole() })
    wc.setWindowOpenHandler(() => ({ action: 'deny' }))
  })

  // Electron's own menu has Reload one key from R (audio, Auto VJ, MIDI and DMX
  // stop, overlays leave the walls) and Close, which shuts a focused output
  // without asking. Without a menu Windows and Linux keep copy and paste, macOS
  // does not. No "Hide": it could take the walls with it.
  if (app.isPackaged) {
    Menu.setApplicationMenu(process.platform !== 'darwin' ? null : Menu.buildFromTemplate([
      { label: 'DJtoGraphikz', submenu: [
        { role: 'about', label: 'Informazioni su DJtoGraphikz' },
        { type: 'separator' },
        { role: 'quit', label: 'Esci da DJtoGraphikz' },
      ] },
      { label: 'Modifica', submenu: [
        { role: 'undo', label: 'Annulla' },
        { role: 'redo', label: 'Ripeti' },
        { type: 'separator' },
        { role: 'cut', label: 'Taglia' },
        { role: 'copy', label: 'Copia' },
        { role: 'paste', label: 'Incolla' },
        { role: 'selectAll', label: 'Seleziona tutto' },
      ] },
    ]))
  }

  // Under the release gate: no Dock icon, no app switch. Launching normally
  // makes macOS bring the app to the front and take the keyboard away from
  // whoever is working on this machine.
  if (SELFTEST) app.dock?.hide()

  // A clip moved away or on a USB stick that was unplugged: every Range
  // request of the <video> rejected here as an unhandled error, now a 404
  protocol.handle('djg-media', async req => {
    try {
      const path = new URL(req.url).searchParams.get('p')
      // images too: the library thumbnails, which used to cross IPC whole
      if (!path || !(VIDEO_EXT.test(path) || AUDIO_EXT.test(path) || SEQ_RE.test(path) || IMAGE_RE.test(path))) return new Response('', { status: 400 })
      // regular files only: a device or a FIFO with a media name would never end
      const st = await stat(path)
      if (!st.isFile()) return new Response('', { status: 400 })
      // Range answered here: net.fetch(file://) ignored it (200, no length) and
      // the HAP probe, unable to size the clip, left deck B black on every video
      return mediaResponse(path, st.size, req.headers.get('range'))
    } catch {
      return new Response('', { status: 404 })
    }
  })

  // Self-test hook (DJG_SELFTEST=<file>): grabs what the projector is actually
  // painting and quits. Used by scripts/check-output.py as a release gate —
  // logs and frame counters proved not to be enough on their own.
  if (process.env.DJG_SELFTEST) {
    ipcMain.on('selftest:data', async (_e, buf: ArrayBuffer) => {
      try {
        // static import: the main process is V8 bytecode, and a vm-compiled
        // script has no dynamic import() (ERR_VM_DYNAMIC_IMPORT_CALLBACK_MISSING)
        writeFileSync(process.env.DJG_SELFTEST!, Buffer.from(buf))
        console.log('[SelfTest] frame del proiettore salvato:', buf.byteLength, 'byte')
        // The projector shot says the engine is alive; it says nothing about
        // the control window, which is where a CSS refactor breaks. capturePage
        // reads the window's own compositor, so it needs no screen-recording
        // permission and does not care what is on top of it.
        if (process.env.DJG_SELFTEST_UI && controlWindow && !controlWindow.isDestroyed()) {
          // Grow it first: capturePage only sees the viewport, and the sidebars
          // scroll — a screenful shows a third of the surface under review.
          const [w, h] = controlWindow.getContentSize()
          controlWindow.setContentSize(1400, 2000)   // macOS clamps to the screen
          // …so zoom out too: at 0.5 the viewport holds twice the CSS pixels,
          // which is what it takes to see a whole sidebar at once.
          controlWindow.webContents.setZoomFactor(Number(process.env.DJG_SELFTEST_UI_ZOOM) || 0.5)
          await new Promise(r => setTimeout(r, 500))
          const shot = await controlWindow.webContents.capturePage()
          writeFileSync(process.env.DJG_SELFTEST_UI, shot.toPNG())
          controlWindow.webContents.setZoomFactor(1)
          controlWindow.setContentSize(w, h)
          console.log('[SelfTest] finestra di controllo salvata')
          // How many controls does each mode actually put on screen? The audit
          // counted them by hand once (173 / 125 / 47); counting them in the
          // live DOM is the only way to know whether the redesign moved them.
          // It clicks through the three modes and puts the starting one back.
          if (process.env.DJG_SELFTEST_COUNT) {
            const counts = await controlWindow.webContents.executeJavaScript(`(async () => {
              const SEL = 'button, select, input, textarea, a[href], [role="button"]'
              const modes = [...document.querySelectorAll('button')]
                .filter(b => b.closest('.mode-switch'))
              // Clicking a mode persists it. Put the stored value back, or the
              // count leaves the app in whatever mode happened to be last.
              const KEY = 'djtographikz-ui-mode'
              const before = localStorage.getItem(KEY)
              const out = {}
              for (const m of modes) {
                m.click()
                await new Promise(r => setTimeout(r, 400))
                out[m.textContent.trim()] = document.querySelectorAll(SEL).length
              }
              if (before === null) localStorage.removeItem(KEY)
              else localStorage.setItem(KEY, before)
              return out
            })()`)
            console.log('[SelfTest] controlli per modalita\':', JSON.stringify(counts))
          }
        }
      } catch (err) { console.error('[SelfTest] salvataggio fallito:', err) }
      setTimeout(() => app.quit(), 300)
    })
    // Count from the moment the projector actually paints, not from app start:
    // the macOS microphone prompt can eat ten seconds before any window opens,
    // and the shot then landed before the output window had lived long enough
    // to log a single 5s heartbeat — which the gate reads as a failure.
    // A dry run (DJG_SELFTEST_AUDIO) needs the analyser to have heard enough
    // of the file before anyone reads the tempo off it — the BPM library alone
    // wants ten seconds to stabilise.
    const settleMs = Number(process.env.DJG_SELFTEST_DELAY_MS) || 8000
    const shoot = () => setTimeout(() => {
      const o = primaryOutput()
      if (o) o.win.webContents.send('selftest:shot')
      else { console.error('[SelfTest] nessuna finestra output'); app.quit() }
    }, settleMs)
    ipcMain.once('output:painted', shoot)
    setTimeout(() => { console.error('[SelfTest] timeout'); app.quit() }, settleMs + 40000)
  }
  // Grant microphone/audio permissions automatically in Electron
  // midiSysex: it is the name Electron asks for (33 and 44) on a plain requestMIDIAccess().
  // Left out, every request was refused and MIDI never worked, device or not.
  // clipboard-sanitized-write: the Copia buttons of the Remote window. Reading the clipboard stays refused.
  const allowed = ['media', 'mediaKeySystem', 'audioCapture', 'midi', 'midiSysex', 'clipboard-sanitized-write']
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(allowed.includes(permission))
  })

  session.defaultSession.setPermissionCheckHandler((_webContents, permission) => {
    return allowed.includes(permission)
  })

  // A reel (I4) saved on the Auto VJ's drop must not pop a save dialog over the
  // console mid-set: it goes straight to Downloads. Same for every timestamped
  // capture (screenshot, GIF); the recording of a set is written by recording.ts.
  // The named exports (presets, playlists, custom-shader.frag) keep the dialog.
  session.defaultSession.on('will-download', (_e, item, page) => {
    const name = item.getFilename()
    item.once('done', (_ev, state) => {
      if (state === 'interrupted') logLine('main/error', `salvataggio di ${name} non riuscito`)
      if (page && !page.isDestroyed()) page.send('download:done', item.getURL(), state)
    })
    if (/^djtographikz-(reel-)?\d{4}-\d{2}-\d{2}T/.test(name)) item.setSavePath(join(app.getPath('downloads'), name))
  })

  controlWindow = createControlWindow()
  // The projector comes up on defaults; the renderer sends the saved list of
  // outputs as soon as it has read it, and reconcile makes the rest.
  const primary = createOutputWindow(PRIMARY, DEFAULT_CFG)!

  logDisplayState('avvio', controlWindow, primary.win)
  // The renderer read the display list once at start: a projector plugged in
  // with the app open never showed up in the pickers until a restart.
  const notifyDisplaysChanged = () => {
    if (controlWindow && !controlWindow.isDestroyed()) controlWindow.webContents.send('displays:changed')
  }
  screen.on('display-added', (_e, added) => {
    logDisplayState('display collegato', controlWindow, primaryOutput()?.win ?? null)
    for (const o of liveOutputs()) {
      if (o.lostDisplayId !== added.id) continue
      o.lostDisplayId = undefined
      o.displayId = added.id
      setOutputFullscreen(o, true)
    }
    if (liveOutputs().some(o => adopts(o, added.id))) {
      reserved.add(added.id)
      setTimeout(() => {
        reserved.delete(added.id)
        if (quitting || !controlWindow) return
        // asked again: in the meantime the lost screen may be back, or the operator may have chosen
        const o = liveOutputs().sort((a, b) => a.id - b.id).find(o => adopts(o, added.id))
        if (o) {
          logLine('output', `uscita ${o.id}: il suo schermo non c'e', passo a quello appena collegato (${added.id})`)
          o.draggedFrom = undefined
          o.displayId = added.id   // the saved list is untouched: the chosen screen wins when it returns
          setOutputFullscreen(o, true)
        }
        reconcileOutputs(wantedCfgs)   // whoever was kept off this screen; notifies the console too
      }, ADOPT_DELAY_MS)
    }
    // an output that was waiting for this screen opens now
    reconcileOutputs(wantedCfgs)
    notifyDisplaysChanged()
  })
  // Projector unplugged: macOS drops the window on the laptop screen still at
  // screen-saver level, covering the console and its close dialog. Leave
  // projection so the console stays reachable.
  screen.on('display-removed', (_e, removed) => {
    logDisplayState('display scollegato', controlWindow, primaryOutput()?.win ?? null)
    for (const o of liveOutputs()) {
      if (o.displayId !== removed.id || !o.win.isAlwaysOnTop()) continue
      o.lostDisplayId = removed.id
      setOutputFullscreen(o, false)
    }
    notifyOutputChanged()
    notifyDisplaysChanged()
  })
  screen.on('display-metrics-changed', (_e, d, changed) => {
    logDisplayState('display cambiato', controlWindow, primaryOutput()?.win ?? null)
    keepOutputOnItsDisplay()
    // Same display, new size (projector renegotiating, scale changed): the
    // window kept the old one. Not for the Dock alone (workArea), and not in the
    // 4s guard: a size the system refuses would be asked for again for ever.
    if (!changed.includes('bounds') && !changed.includes('scaleFactor')) return
    for (const o of liveOutputs()) {
      if (o.win.isAlwaysOnTop() && screen.getDisplayMatching(o.win.getBounds()).id === d.id) setOutputFullscreen(o, true)
    }
  })
  // periodic guard: nothing else notices when macOS relocates the window
  setInterval(keepOutputOnItsDisplay, 4000)
  setInterval(pingOutputs, 4000)

  setupIpcHandlers(controlWindow, primary.win)
  setupRecording(controlWindow)
  setupBackup()
  // A browser gets the whole show at the size the projector draws it: OBS crops on
  // its side, and a LED-wall slice would be a surprise in a stream.
  // ponytail: replay only at connect — a resolution change mid-set reaches
  // the browser at its next reconnect, not live.
  setupRemoteServer(controlWindow, send => {
    replayShow(send, { ...DEFAULT_CFG, ...compositionSize(primaryOutput()?.cfg ?? DEFAULT_CFG) })
  })
  setupOscServer(controlWindow)
  setupProDjLink(controlWindow)
  setupStagelinq(controlWindow)
  setupUpdateCheck(() => controlWindow)
  setupArtnet()

  // macOS microphone access at OS level. Asked after the windows exist and
  // without waiting: at a first start (or after a TCC reset) the prompt used
  // to come before any window, and nothing was on the projector until it was
  // answered. The analyser's own recovery copes with a transient NotAllowed.
  if (process.platform === 'darwin') {
    const micStatus = systemPreferences.getMediaAccessStatus('microphone')
    console.log('[Main] macOS microphone access status:', micStatus)
    if (micStatus !== 'granted') {
      void systemPreferences.askForMediaAccess('microphone')
        .then(granted => console.log('[Main] macOS microphone permission granted:', granted))
    }
  }

  // Chromium keeps the display awake for a playing <video>, not for a WebGL
  // canvas: a DJ on controllers alone, no key or mouse for the OS timeout,
  // had the projector go to sleep with the laptop screen. Not under the gate.
  if (!SELFTEST) {
    const psb = powerSaveBlocker.start('prevent-display-sleep')
    // will-quit, not before-quit: a Cmd+Q answered with "Resta" (see the
    // 'close' handler) must not leave the projector free to sleep mid-show
    app.on('will-quit', () => { if (powerSaveBlocker.isStarted(psb)) powerSaveBlocker.stop(psb) })
  }

  // Forward engine state from control to output window (cache for replay).
  // The control window leaves the ISF images out while they do not change
  // (see sendState in App.tsx): the replay copy keeps the last ones it got,
  // so a window or a browser that connects later still gets the whole look.
  ipcMain.on('engine:state-update', (_event, state) => {
    const prev = lastEngineState as { customShader?: string; customImages?: unknown; videoDeck?: VideoDeck } | null
    const next = state as { customShader?: string; customImages?: unknown } | null
    lastEngineState = next && next.customShader && !next.customImages && prev?.customImages && prev.customShader === next.customShader
      ? { ...next, customImages: prev.customImages }
      : state
    // same for the frame lists of the deck B sequences
    const deck = (lastEngineState as { videoDeck?: VideoDeck } | null)?.videoDeck
    if (deck) lastEngineState = { ...(lastEngineState as object), videoDeck: restoreFrames(deck, prev?.videoDeck) }
    showRev++
    broadcastOutputs('engine:state-update', state)
  })

  // Forward audio data from control to output
  ipcMain.on('audio:data', (_event, data) => {
    broadcastOutputs('audio:data', data)
  })

  // Forward overlay operations from control to output (cache descriptors for replay)
  ipcMain.on('overlay:add', (_event, data) => {
    if (data?.id) overlays.set(data.id, data)
    showRev++
    broadcastOutputs('overlay:add', data)
  })
  ipcMain.on('overlay:remove', (_event, id) => {
    overlays.delete(id)
    showRev++
    broadcastOutputs('overlay:remove', id)
  })
  ipcMain.on('overlay:update', (_event, id, updates) => {
    const cached = overlays.get(id)
    if (cached) Object.assign(cached, updates)
    showRev++
    broadcastOutputs('overlay:update', id, updates)
  })

  // Cmd+W and Cmd+Q sit one key from the Q and W hotkeys, and closing the
  // console closes every wall: with a projector in fullscreen it asks first.
  // Async dialog: a sync one blocks main, which relays state and audio to
  // the outputs.
  controlWindow.on('close', e => { if (askBeforeClosing()) e.preventDefault() })

  controlWindow.on('closed', () => {
    controlWindow = null
    setTestCard(false)
    for (const o of liveOutputs()) o.win.close()
    outputs.clear()
  })

  // The renderer owns the list of outputs; this is the only way in.
  // Checked again here: every field ends up in a window size, a crop or a
  // shader uniform, and each entry is a window (8 at most).
  ipcMain.on('outputs:set', (_event, list: unknown, removed?: unknown) => {
    if (!Array.isArray(list)) return
    // `removed`: position of the entry just taken off. Never 0, the projector stays
    if (Number.isInteger(removed) && (removed as number) > 0 && list.length === wantedCfgs.length - 1) removeOutput((removed as number) + 1)
    reconcileOutputs(sanitizeOutputs(list))
  })

  ipcMain.on('outputs:test-card', (_event, on: unknown) => setTestCard(on === true))

  // Forward resolution change to the projector (the toolbar still drives it)
  ipcMain.on('output:set-resolution', (_event, w: number, h: number) => {
    ensureOutputWindow().win.webContents.send('output:set-resolution', w, h)
  })

  // Toggle output fullscreen. simpleFullScreen ONLY — it's instant on macOS and,
  // unlike the native one, doesn't fight the window state when toggled fast.
  ipcMain.on('output:toggle-fullscreen', (_event, id: number = PRIMARY) => {
    const o = id === PRIMARY ? ensureOutputWindow() : outputs.get(id)
    // lostDisplayId is cleared by setOutputFullscreen when projection really starts
    if (o && !o.win.isDestroyed()) setOutputFullscreen(o, !o.win.isAlwaysOnTop())
    notifyOutputChanged()   // the toolbar chip reads isAlwaysOnTop, set synchronously above
  })

  // Output window status for the control-window chip (U1.3)
  ipcMain.handle('output:info', () => {
    const o = primaryOutput()
    const win = o?.win
    /** Any wall, not just the projector: the others go on when it is closed */
    const anyFullscreen = liveOutputs().some(x => x.win.isAlwaysOnTop())
    if (!win || win.isDestroyed()) return { open: false, fullscreen: false, anyFullscreen, display: '' }
    const d = screen.getDisplayMatching(win.getBounds())
    const idx = screen.getAllDisplays().findIndex(x => x.id === d.id)
    return {
      open: true,
      fullscreen: win.isAlwaysOnTop(),
      anyFullscreen,
      display: d.label || `Display ${idx + 1}`,
      /** How many walls the show is on right now — the chip says "+N" */
      count: liveOutputs().length,
      /** Outputs on the list that have no display to open on */
      waiting: [...waiting],
      /** Outputs that stopped answering and are not being restarted (see hangVerdict) */
      hung: liveOutputs().filter(o => o.hangWarned).map(o => o.id),
    }
  })

  // "Riapri uscita": every output on the list that is closed, gave up after
  // its crashes or is hung comes back, with a clean crash count — the retry
  // used to hit the same backoff and stop at once, and skipped a hung window
  // because it still counted as open.
  ipcMain.on('output:reopen', () => {
    crashTimes.clear()
    hangKilledAt.clear()   // the operator's retry is a retry
    lostKills.clear()
    for (const o of liveOutputs()) {
      if (!isHung(o)) continue
      logLine('output', `uscita ${o.id}: bloccata, la ricreo`)
      outputs.delete(o.id)
      o.win.destroy()
    }
    reconcileOutputs(wantedCfgs)
  })

  // Soundcheck (P3): ask the projector for one frame's statistics and its pace.
  // The output renderer answers on 'output:probe-result' with the same id; a
  // renderer that never answers is itself the finding (null = no response).
  let probeSeq = 0
  ipcMain.handle('output:probe', () => {
    const o = primaryOutput()
    if (!o) return null
    const id = ++probeSeq
    return new Promise(resolve => {
      const done = (result: unknown) => { clearTimeout(timer); ipcMain.removeListener('output:probe-result', onResult); resolve(result) }
      const onResult = (_e: Electron.IpcMainEvent, rid: number, data: unknown) => { if (rid === id) done(data) }
      const timer = setTimeout(() => done(null), 5000)
      ipcMain.on('output:probe-result', onResult)
      o.win.webContents.send('output:probe', id)
    })
  })

  // Get available displays
  ipcMain.handle('displays:list', () => {
    const primaryId = screen.getPrimaryDisplay().id
    return screen.getAllDisplays().map((d, i) => ({
      id: d.id,
      label: `Display ${i + 1} (${d.size.width}x${d.size.height})`,
      bounds: d.bounds,
      primary: d.id === primaryId,
      internal: d.internal,
    }))
  })

  // Move output to specific display (exit fullscreen first: setBounds is a
  // no-op while fullscreen, the window would "move" to the same display)
  ipcMain.on('output:move-to-display', (_event, displayId: number, id: number = PRIMARY) => {
    const display = screen.getAllDisplays().find(d => d.id === displayId)
    const o = id === PRIMARY ? ensureOutputWindow() : outputs.get(id)
    if (!display || !o || o.win.isDestroyed()) return
    if (liveOutputs().some(x => x !== o && x.displayId === display.id)) {
      logLine('output', `uscita ${o.id}: il display ${display.id} e' gia' di un'altra uscita, non la sposto`)
      return
    }
    o.displayId = display.id
    setOutputFullscreen(o, true)
  })
})

// Asked here and not only in the window's close: app.quit() closes every window
// and a preventDefault on the control one would not spare the projector's.
app.on('before-quit', e => {
  if (askBeforeClosing()) { e.preventDefault(); return }
  quitting = true
})

app.on('window-all-closed', () => {
  app.quit()
})

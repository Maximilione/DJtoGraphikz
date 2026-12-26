import { contextBridge, ipcRenderer } from 'electron'
import { LIBRARY_EVENT } from '../shared/mediaFormats'

// here, where all the callers pass (panels, playlists, parameters): whoever lists the library reads it again
const changed = <T>(p: Promise<T>): Promise<T> => p.finally(() => window.dispatchEvent(new Event(LIBRARY_EVENT)))

const api = {
  // Media library (persistent under ~/.djtographikz/assets)
  librarySave: (name: string, dataUrl: string): Promise<{ name: string; path: string }> =>
    changed(ipcRenderer.invoke('library:save', name, dataUrl)),
  librarySaveCopy: (name: string, sourcePath: string): Promise<{ name: string; path: string }> =>
    changed(ipcRenderer.invoke('library:save-copy', name, sourcePath)),
  libraryList: (): Promise<{ name: string; path: string }[]> => ipcRenderer.invoke('library:list'),
  libraryDelete: (name: string): Promise<void> => changed(ipcRenderer.invoke('library:delete', name)),

  // Plugin dichiarativi (~/.djtographikz/plugins)
  listPlugins: (): Promise<import('../shared/plugins').LoadedPlugin[]> => ipcRenderer.invoke('plugins:list'),
  openPluginsFolder: (): Promise<void> => ipcRenderer.invoke('plugins:open-folder'),

  // ISF folder (~/.djtographikz/isf)
  listIsf: (): Promise<{ name: string; source: string }[]> => ipcRenderer.invoke('isf:list'),
  browseIsf: (force?: boolean): Promise<{ id: string; title: string; user: string; thumb: string; stars: number }[]> =>
    ipcRenderer.invoke('isf:browse', force),
  importIsfOnline: (id: string, title: string): Promise<{ name: string; source: string }> =>
    ipcRenderer.invoke('isf:import-online', id, title),
  /** `skipped`: "name (reason)" of each picked file that was left out */
  importIsfFile: (): Promise<{ items: { name: string; source: string }[]; skipped: string[] }> => ipcRenderer.invoke('isf:import-file'),

  // Asset operations
  importAssets: (): Promise<{ items: { name: string; ext: string; data: string }[]; skipped: string[] }> => ipcRenderer.invoke('asset:import'),
  pickSequence: (): Promise<{ name: string; dir: string; paths: string[]; note?: string } | null> => ipcRenderer.invoke('asset:pick-sequence'),
  /** The frames of every saved deck clip: main deletes the converted sequences nobody has used for 90 days */
  sweepSequences: (used: string[]): Promise<void> => ipcRenderer.invoke('asset:sweep-sequences', used),
  pickVideos: (): Promise<{ name: string; path: string }[]> => ipcRenderer.invoke('asset:pick-video'),
  pickModels: (): Promise<{ name: string; path: string }[]> => ipcRenderer.invoke('asset:pick-model'),
  pickImages: (): Promise<{ name: string; path: string }[]> => ipcRenderer.invoke('asset:pick-image'),
  readFile: (path: string): Promise<ArrayBuffer> => ipcRenderer.invoke('asset:read-file', path),

  // Update check (notification-only: unsigned builds can't self-install)
  onUpdateAvailable: (callback: (info: { version: string }) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, info: { version: string }) => callback(info)
    ipcRenderer.on('update:available', handler)
    return () => { ipcRenderer.removeListener('update:available', handler) }
  },
  openReleasesPage: () => ipcRenderer.send('update:open'),

  // How a download of this page ended; its blob URL tells one from another
  onDownloadDone: (callback: (url: string, state: 'completed' | 'cancelled' | 'interrupted') => void) => {
    const handler = (_e: Electron.IpcRendererEvent, url: string, state: 'completed' | 'cancelled' | 'interrupted') => callback(url, state)
    ipcRenderer.on('download:done', handler)
    return () => { ipcRenderer.removeListener('download:done', handler) }
  },

  // Recording, written to Download as it grows
  recOpen: (name: string): Promise<number> => ipcRenderer.invoke('rec:open', name),
  recChunk: (id: number, data: ArrayBuffer): Promise<void> => ipcRenderer.invoke('rec:chunk', id, data),
  /** Free bytes on the disk that holds Download */
  getRecFree: (): Promise<number> => ipcRenderer.invoke('rec:free'),
  recClose: (id: number): Promise<void> => ipcRenderer.invoke('rec:close', id),

  /**
   * A copy of the whole preparation (src/renderer/backup.ts), written by main:
   * 'manual' in Download, 'before' a restore and 'daily' in ~/.djtographikz/backup.
   * Returns the path once it is on disk, rejects otherwise.
   */
  saveBackup: (kind: 'manual' | 'before' | 'daily', text: string): Promise<string> => ipcRenderer.invoke('backup:save', kind, text),

  /** localStorage to disk now, instead of when Chromium gets round to it */
  flushStorage: () => ipcRenderer.send('storage:flush'),

  // Session log (bug reports without a terminal)
  getLogPath: (): Promise<string> => ipcRenderer.invoke('log:path'),
  openLogFolder: () => ipcRenderer.send('log:open'),
  logToFile: (tag: string, message: string) => ipcRenderer.send('log:renderer', tag, message),
  /**
   * One `[show]` line in the session log: what the show is doing right now.
   * Main writes one every 20s at most and drops the rest, so calling it more
   * often is harmless. Fields left out are not written.
   */
  logShow: (fields: {
    bpm?: number; bpmMode?: string; vj?: boolean; genre?: string
    phase?: string; audio?: string; step?: string | number
  }) => ipcRenderer.send('log:show', fields),
  /**
   * Writes `djtographikz-diagnostica-<data>.zip` in Downloads (this session's
   * log, the previous one, info.json), shows it in the file manager and
   * returns its path; null if it could not be written.
   */
  saveDiagnostics: (): Promise<string | null> => ipcRenderer.invoke('log:bundle'),
  getAppInfo: (): Promise<{ version: string; platform: string; arch: string }> => ipcRenderer.invoke('app:info'),
  /** THIRD_PARTY_LICENSES.txt in the system's reader; false if it could not be opened */
  openLicenses: (): Promise<boolean> => ipcRenderer.invoke('app:open-licenses'),
  notifyOutputPainted: () => ipcRenderer.send('output:painted'),
  /**
   * Release gate: the effect it wants verified, or ''. Read straight from the
   * environment the renderer inherits — an IPC message raced React mounting
   * and was delivered to nobody.
   */
  selfTestEffect: process.env.DJG_SELFTEST_EFFECT || '',
  /** Release gate: a custom shader's SOURCE, so a multi-pass import can be
   *  verified on the projector. The content rides the variable itself — the
   *  renderer cannot read files, and IPC raced React mounting. */
  selfTestShader: process.env.DJG_SELFTEST_SHADER || '',
  /** UI gate: which of the three modes to open in, so scripts/check-ui.py can
   *  photograph each one. Rides the environment for the same reason. */
  selfTestMode: process.env.DJG_SELFTEST_MODE || '',
  /** Dry run: an audio file to analyse instead of the input, for scripts/check-dryrun.py. */
  selfTestAudio: process.env.DJG_SELFTEST_AUDIO || '',
  /** Master camera as a JSON patch, so the gate can photograph a framed scene. */
  selfTestCamera: process.env.DJG_SELFTEST_CAMERA || '',
  /** Gate: crop the output window, so a shot can prove the slice really cuts. */
  selfTestSlice: process.env.DJG_SELFTEST_SLICE || '',
  /** Release sweep: walk every effect/post/chain and probe the projector after each (scripts/check-sweep.py) */
  selfTestSweep: process.env.DJG_SELFTEST_SWEEP || '',
  /** Any gate at all, also with none of the options above */
  selfTestOn: process.env.DJG_SELFTEST ? '1' : '',
  onSelfTestShot: (cb: () => void) => { ipcRenderer.on('selftest:shot', cb); return () => ipcRenderer.removeListener('selftest:shot', cb) },
  sendSelfTestData: (buf: ArrayBuffer) => ipcRenderer.send('selftest:data', buf),

  // ArtNet DMX (main wraps the values in ArtDMX packets)
  sendDmxFrame: (frame: { host: string; universe: number; iface?: string; values: number[] | Uint8Array }) =>
    ipcRenderer.send('dmx:frame', frame),
  // Pixel map: the frame sampled at the LED panel's resolution, one message per
  // frame, many universes — each a Uint8Array with a buffer of its own (see packUniverses)
  sendPixelMap: (msg: { host: string; protocol: 'artnet' | 'sacn'; iface?: string; frames: { universe: number; values: number[] | Uint8Array }[] }) =>
    ipcRenderer.send('pixelmap:frame', msg),

  // Soundcheck (P3): on-demand probes, one invoke each
  probeOutput: (): Promise<{ mean: number; std: number; bright: number; fps: number; hz: number; canvas: string; effect?: string; posts?: string[] } | null> =>
    ipcRenderer.invoke('output:probe'),
  /** Output window only: main asks for a frame's statistics */
  onOutputProbe: (callback: (id: number) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, id: number) => callback(id)
    ipcRenderer.on('output:probe', handler)
    return () => ipcRenderer.removeListener('output:probe', handler)
  },
  sendOutputProbe: (id: number, data: unknown) => ipcRenderer.send('output:probe-result', id, data),
  /** Network interfaces with an IPv4 address, for the DMX panel's "Interfaccia" menu */
  getDmxIfaces: (): Promise<{ name: string; address: string }[]> => ipcRenderer.invoke('dmx:ifaces'),
  probeDmx: (host: string, iface?: string): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke('dmx:probe', host, iface),
  getDiskFree: (): Promise<number> => ipcRenderer.invoke('disk:free'),

  // Web remote
  /** `urls`: every candidate address, the first one is `url` */
  getRemoteInfo: (): Promise<{ url: string; urls?: string[]; code: string; obsUrl: string; phones: number }> => ipcRenderer.invoke('remote:info'),
  resetRemote: (): Promise<{ code: string; obsUrl: string }> => ipcRenderer.invoke('remote:reset'),
  onRemoteCommand: (callback: (cmd: { type: string; value?: unknown; source?: string }) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, cmd: any) => callback(cmd)
    ipcRenderer.on('remote:cmd', handler)
    return () => { ipcRenderer.removeListener('remote:cmd', handler) }
  },
  // Catalogs + look bank pushed to the remote server (served at GET /defs)
  sendRemoteDefs: (defs: unknown) => ipcRenderer.send('remote:defs', defs),
  sendRemoteLooks: (looks: { index: number; name: string; thumb: string }[]) =>
    ipcRenderer.send('remote:looks', looks),
  sendRemoteThumbs: (thumbs: Record<string, string>) => ipcRenderer.send('remote:thumbs', thumbs),
  // AutoVJ status pushed by the renderer so the phone stays in sync
  sendRemoteVj: (vj: { enabled: boolean; genre: string }) => ipcRenderer.send('remote:vj', vj),
  // Sequence (scaletta) status for the phone: list + what is playing
  sendRemoteSeq: (seq: unknown) => ipcRenderer.send('remote:seq', seq),
  sendRemoteExt: (ext: unknown) => ipcRenderer.send('remote:ext', ext),

  // OSC listener: off by default, switched from the Remote window. port 0 = not listening
  getOsc: (): Promise<{ enabled: boolean; allow: string; port: number }> => ipcRenderer.invoke('osc:get'),
  setOsc: (next: { enabled?: boolean; allow?: string }): Promise<{ enabled: boolean; allow: string; port: number }> =>
    ipcRenderer.invoke('osc:set', next),

  // Pro DJ Link (CDJ tempo over the booth LAN) — off until the renderer asks
  setProLink: (on: boolean) => ipcRenderer.send('prolink:enable', on),
  // Denon players (StagelinQ): same events as Pro DJ Link below
  setStagelinq: (on: boolean) => ipcRenderer.send('stagelinq:enable', on),
  onProLinkBeat: (callback: (beat: { device: number; name: string; bpm: number; beatInBar: number; master?: boolean; lateMs?: number }) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, beat: any) => callback(beat)
    ipcRenderer.on('prolink:beat', handler)
    return () => { ipcRenderer.removeListener('prolink:beat', handler) }
  },
  onProLinkDevices: (callback: (devices: { device: number; name: string }[]) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, devices: any) => callback(devices)
    ipcRenderer.on('prolink:devices', handler)
    return () => { ipcRenderer.removeListener('prolink:devices', handler) }
  },
  // A new track (rekordbox id) on the followed deck — once per change, and once more when its title arrives
  onProLinkTrack: (callback: (track: { device: number; trackId: number; master: boolean; title?: string; artist?: string }) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, track: any) => callback(track)
    ipcRenderer.on('prolink:track', handler)
    return () => { ipcRenderer.removeListener('prolink:track', handler) }
  },
  // A port that would not bind: main has stopped the link and says so in full
  onProLinkError: (callback: (message: string) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, message: string) => callback(message)
    ipcRenderer.on('prolink:error', handler)
    return () => { ipcRenderer.removeListener('prolink:error', handler) }
  },

  // Output window status (U1.3)
  getOutputInfo: (): Promise<{ open: boolean; fullscreen: boolean; anyFullscreen?: boolean; display: string; count?: number; waiting?: number[]; hung?: number[] }> =>
    ipcRenderer.invoke('output:info'),
  reopenOutput: () => ipcRenderer.send('output:reopen'),
  onOutputChanged: (callback: () => void) => {
    const handler = () => callback()
    ipcRenderer.on('output:changed', handler)
    return () => { ipcRenderer.removeListener('output:changed', handler) }
  },

  // Display operations (id omitted = the projector, output 1)
  listDisplays: () => ipcRenderer.invoke('displays:list'),
  /** A display was plugged in or pulled: re-read listDisplays */
  onDisplaysChanged: (callback: () => void) => {
    const handler = () => callback()
    ipcRenderer.on('displays:changed', handler)
    return () => { ipcRenderer.removeListener('displays:changed', handler) }
  },
  moveOutputToDisplay: (displayId: number, id?: number) =>
    ipcRenderer.send('output:move-to-display', displayId, id),
  toggleOutputFullscreen: (id?: number) => ipcRenderer.send('output:toggle-fullscreen', id),

  // Multi-output: the renderer owns the list, main makes the windows match it
  // (`removed`: position of the output just taken off the list)
  setOutputs: (list: unknown[], removed?: number) => ipcRenderer.send('outputs:set', list, removed),
  /** Output window only: which rectangle of the show this wall presents */
  onOutputSlice: (callback: (cfg: unknown) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, cfg: unknown) => callback(cfg)
    ipcRenderer.on('output:slice', handler)
    return () => ipcRenderer.removeListener('output:slice', handler)
  },
  setOutputResolution: (w: number, h: number) => ipcRenderer.send('output:set-resolution', w, h),
  onOutputResolution: (callback: (w: number, h: number) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, w: number, h: number) => callback(w, h)
    ipcRenderer.on('output:set-resolution', handler)
    return () => ipcRenderer.removeListener('output:set-resolution', handler)
  },
  /** Test card on every output window; main keeps it only while the console lives */
  setTestCard: (on: boolean) => ipcRenderer.send('outputs:test-card', on),
  /** Output window only: its number, null = back to the show */
  onOutputTestCard: (callback: (n: number | null) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, n: number | null) => callback(n)
    ipcRenderer.on('output:test-card', handler)
    return () => ipcRenderer.removeListener('output:test-card', handler)
  },
  onOutputDisplayHz: (callback: (hz: number) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, hz: number) => callback(hz)
    ipcRenderer.on('output:display-hz', handler)
    return () => ipcRenderer.removeListener('output:display-hz', handler)
  },

  // Engine state sync (control → output)
  sendEngineState: (state: unknown) => ipcRenderer.send('engine:state-update', state),
  onEngineState: (callback: (state: unknown) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, state: unknown) => callback(state)
    ipcRenderer.on('engine:state-update', handler)
    return () => ipcRenderer.removeListener('engine:state-update', handler)
  },

  // Audio data sync (control → output)
  sendAudioData: (data: unknown) => ipcRenderer.send('audio:data', data),
  onAudioData: (callback: (data: unknown) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, data: unknown) => callback(data)
    ipcRenderer.on('audio:data', handler)
    return () => ipcRenderer.removeListener('audio:data', handler)
  },

  // Overlay sync (control → output)
  sendOverlayAdd: (data: { id: string; name: string; dataUrl: string; opacity: number; scale: number; offsetX: number; offsetY: number; visible: boolean; gifSync: string; displace: number; blend?: string; clean?: boolean; overBlack?: boolean; fade?: number; source?: unknown }) =>
    ipcRenderer.send('overlay:add', data),
  sendOverlayRemove: (id: string) => ipcRenderer.send('overlay:remove', id),
  sendOverlayUpdate: (id: string, updates: Record<string, unknown>) => ipcRenderer.send('overlay:update', id, updates),
  onOverlayAdd: (callback: (data: any) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, data: any) => callback(data)
    ipcRenderer.on('overlay:add', handler)
    return () => ipcRenderer.removeListener('overlay:add', handler)
  },
  onOverlayRemove: (callback: (id: string) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, id: string) => callback(id)
    ipcRenderer.on('overlay:remove', handler)
    return () => ipcRenderer.removeListener('overlay:remove', handler)
  },
  onOverlayUpdate: (callback: (id: string, updates: any) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, id: string, updates: any) => callback(id, updates)
    ipcRenderer.on('overlay:update', handler)
    return () => ipcRenderer.removeListener('overlay:update', handler)
  }
}

contextBridge.exposeInMainWorld('api', api)

export type ApiType = typeof api

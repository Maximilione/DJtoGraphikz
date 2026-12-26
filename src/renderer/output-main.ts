import { Engine } from '@engine/Engine'
import { frameStats, rafHz } from './soundcheck'
import type { ApiType } from '../preload/index'
import { decodeEvent } from '../shared/obsWire'

// Same net as main.tsx: what escapes goes to the log file, stack included
const logGlobal = (tag: string, msg: string) => {
  try { window.api?.logToFile?.(`output/${tag}`, msg) } catch { /* OBS or a plain browser, no bridge */ }
}
window.addEventListener('error', e => {
  const stack = e.error instanceof Error ? e.error.stack ?? '' : ''
  logGlobal('error', `${e.message} @ ${e.filename}:${e.lineno}:${e.colno}\n${stack}`)
})
window.addEventListener('unhandledrejection', e => {
  const r: unknown = e.reason
  logGlobal('unhandledrejection', r instanceof Error ? r.stack ?? r.message : String(r))
})

// Output window: same Engine as the control window, fed entirely over IPC —
// or, in OBS / a browser on the LAN (I2), over SSE from the remote server.
// Either way the show arrives on the same channels with the same arguments,
// so the transport is the only thing that differs: `api` below is the slice
// of the preload bridge this page listens on, and the browser gets it from
// an EventSource instead of ipcRenderer. One pipeline.
type FeedKeys = 'onEngineState' | 'onAudioData' | 'onOverlayAdd' | 'onOverlayRemove' | 'onOverlayUpdate' |
  'onOutputSlice' | 'onOutputResolution'
// same callbacks as the preload; the unsubscribe handle is never used here
type Feed = { [K in FeedKeys]: (cb: Parameters<ApiType[K]>[0]) => unknown }

function sseFeed(): Feed {
  const q = new URLSearchParams(location.search)
  // `feed=`: the server's origin when the page comes from the vite dev server
  const es = new EventSource(`${q.get('feed') || ''}/events?token=${encodeURIComponent(q.get('token') || '')}`)
  const on = (channel: string, cb: (...args: any[]) => void) => {
    const h = (e: Event) => cb(...decodeEvent((e as MessageEvent).data))
    es.addEventListener(channel, h)
    return () => es.removeEventListener(channel, h)
  }
  // EventSource reconnects on its own after a network blip, and every
  // connection gets the server's replay (last state, every overlay). From the
  // second 'open' on, the overlays of the old connection go first.
  let opens = 0
  es.addEventListener('open', () => { if (++opens > 1) feedReconnected() })
  return {
    onEngineState: cb => on('engine:state-update', cb),
    onAudioData: cb => on('audio:data', cb),
    onOverlayAdd: cb => on('overlay:add', cb),
    onOverlayRemove: cb => on('overlay:remove', cb),
    onOverlayUpdate: cb => on('overlay:update', cb),
    onOutputSlice: cb => on('output:slice', cb),
    onOutputResolution: cb => on('output:set-resolution', cb),
  }
}

const api: Feed = window.api ?? sseFeed()

const canvas = document.getElementById('output-canvas') as HTMLCanvasElement
// Without a GPU context (driver just gone) the constructor throws and nothing
// below runs: until it is through, the ping must read the context as lost, or
// main takes this black window for a healthy one.
;(window as any)['djgContextLost'] = () => true
const engine = new Engine(canvas, { remote: true })
if (window.api) engine.start()   // main sends the display's refresh rate
else {
  // OBS / browser: nobody tells the refresh rate, and an OBS source at 30 fps
  // read as a GPU at half speed. Timed on an empty page, before the engine
  // loads it. A hidden source gets no rAF: after a second it starts at 60.
  const ticks: number[] = []
  const go = () => { clearTimeout(limit); cancelAnimationFrame(raf); engine.setDisplayHz(rafHz(ticks), true); engine.start() }
  const limit = setTimeout(go, 1000)
  const tick = (ts: number) => { ticks.push(ts); raf = requestAnimationFrame(tick); if (ticks.length > 30) go() }
  let raf = requestAnimationFrame(tick)
}
// Main's liveness ping reads this. Quoted: the packaged renderer is obfuscated
;(window as any)['djgContextLost'] = () => engine.isContextLost()

// Release gate: hand back the real projector frame on request
window.api?.onSelfTestShot?.(() => {
  engine.screenshot().then(blob => {
    if (!blob) return
    blob.arrayBuffer().then(buf => window.api?.sendSelfTestData?.(buf))
  })
})

// Soundcheck (P3): one second of frames plus the luma of a reduced frame, the
// same numbers the release gate reads off the projector shot.
window.api?.onOutputProbe?.(async (id: number) => {
  const f0 = engine.frames
  const t0 = performance.now()
  // a frozen renderer never resolves a screenshot: that is the finding, not a hang
  const blob = await Promise.race([engine.screenshot(), new Promise<null>(r => setTimeout(() => r(null), 2000))])
  await new Promise(r => setTimeout(r, 1000))
  const fps = (engine.frames - f0) / ((performance.now() - t0) / 1000)
  let stats = { mean: 0, std: 0, bright: 0 }
  if (blob) {
    try {
      const bmp = await createImageBitmap(blob)
      const small = new OffscreenCanvas(64, 36)
      const ctx = small.getContext('2d')!
      ctx.drawImage(bmp, 0, 0, 64, 36)
      stats = frameStats(ctx.getImageData(0, 0, 64, 36).data)
      bmp.close()
    } catch (err) { console.error('[Soundcheck] frame illeggibile:', err) }
  }
  window.api?.sendOutputProbe?.(id, { ...stats, fps, hz: engine.displayHz, canvas: `${canvas.width}x${canvas.height}`, effect: engine.getCurrentEffect(), posts: engine.getActivePosts() })
})

// Tell main we are actually painting, so it can enter fullscreen safely
{
  let announced = false
  const announce = () => {
    if (announced) return
    announced = true
    window.api?.notifyOutputPainted?.()
  }
  const started = performance.now()
  const poll = setInterval(() => {
    const frames = engine.frames
    if (frames > 2 || performance.now() - started > 2000) { clearInterval(poll); announce() }
  }, 100)
}

// "No signal" placard: distinguishes a window that is present but idle from a
// window that never made it onto the projector at all.
const noSignal = document.getElementById('nosignal')
let lastFrames = -1
setInterval(() => {
  if (!noSignal) return
  const frames = engine.frames
  // Only a stalled renderer is a real "no signal": a projector painting the
  // current look receives no state updates at all when nothing changes, and
  // flagging that would put the placard on top of a working visual.
  const stalled = lastFrames >= 0 && frames === lastFrames
  lastFrames = frames
  // a lost GPU context keeps counting frames and paints none
  noSignal.classList.toggle('on', stalled || engine.isContextLost())
}, 2000)

// Heartbeat: a black projector must be explainable from the log alone
setInterval(() => {
  try {
    const placard = noSignal?.classList.contains('on') ? ' NOSIGNAL' : ''
    window.api?.logToFile?.('output/health', engine.health() + placard)
  } catch { /* no api */ }
}, 5000)

api.onEngineState((state: any) => engine.applyRemoteState(state))
api.onAudioData((data: any) => engine.setAudioData(data))

// Overlays by id as this window has them. Engine.addOverlay does not
// deduplicate: a replay after a reconnect used to add every overlay again —
// textures and decoded GIFs doubled on each one, the picture visibly stacked,
// and the ones removed while the link was down stayed.
// The value is the add's own data: identity tells a stale add from the current
// one, and updates that arrive while it decodes are merged into it.
const live = new Map<string, any>()
function feedReconnected() {
  for (const id of live.keys()) engine.removeOverlay(id)
  live.clear()
}

// The order of the adds is the z-order of the console, and an image or a GIF
// lands only once decoded: whatever is added meanwhile waits for it. Videos and
// webcams wait too but are not waited for, a camera can take seconds to open:
// they land on top and are moved to their place in `live`.
let decoding: Promise<unknown> = Promise.resolve()

api.onOverlayAdd((data: any) => {
  const hasId = typeof data?.id === 'string'
  if (hasId) {
    if (live.has(data.id)) engine.removeOverlay(data.id)   // an add for an id we have is a replace
    live.set(data.id, data)
  }
  const added = decoding.then(() => {
    if (hasId && live.get(data.id) !== data) return null   // removed or replaced before its turn
    return data.source?.kind === 'text'
      ? engine.addTextOverlay(data.source.text, data.source, data.id)
      : data.source?.kind === 'sequence'
        ? engine.addSequenceOverlay(data.name, data.source, data.id)
      : data.source
        ? engine.addVideoOverlay(data.name, data.source, data.id)
        : engine.addOverlay(data.name, data.dataUrl, data.id)
  })
  if (!data?.source) decoding = added.catch(() => { /* reported below */ })
  added.then(overlay => {
    if (!overlay) return
    // an add that finished after its remove or a reconnect is stale
    // shortcut: removeOverlay drops the first copy with this id, which may be the newer one; remove by object in Engine if params ever differ
    if (hasId && live.get(data.id) !== data) {
      engine.removeOverlay(overlay.id)
      if (!live.has(data.id)) return
      data = live.get(data.id)
    }
    if (hasId) {
      const order = [...live.keys()]
      engine.getOverlays().sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
    }
    engine.updateOverlay(overlay.id, {
      opacity: data.opacity, scale: data.scale,
      offsetX: data.offsetX, offsetY: data.offsetY,
      visible: data.visible, gifSync: data.gifSync ?? 'beat',
      displace: data.displace ?? 0,
      blend: data.blend ?? 'mix', clean: data.clean ?? false, overBlack: data.overBlack ?? false, fade: data.fade ?? 1,
      ...(data.source?.kind === 'sequence' && { seqFps: data.seqFps ?? data.source.fps, seqBeats: data.seqBeats ?? data.source.beats }),
    })
  }).catch(err => console.error('[Output] overlay add failed:', err))
})
api.onOverlayRemove((id: string) => { live.delete(id); engine.removeOverlay(id) })
api.onOverlayUpdate((id: string, updates: any) => {
  const data = live.get(id)
  if (data) Object.assign(data, updates)
  engine.updateOverlay(id, updates)
})

// Release gate: present only this rectangle, so the shot proves the crop runs
// instead of the log claiming it does.
if (window.api?.selfTestSlice) {
  try { engine.setSlice({ src: window.api.selfTestSlice.split(',').map(Number) }) }
  catch (err) { console.error('[SelfTest] slice illeggibile:', err) }
}

// Which part of the show this wall presents, and how hard to drive it. Not in
// the engine state on purpose: the state is the show, and every output gets it
// unchanged — this is the only thing that is per-window.
api.onOutputSlice((cfg: any) => {
  // main replays the real config on did-finish-load, i.e. after this module has
  // run — under the gate that would put the pinned crop straight back to full.
  if (window.api?.selfTestSlice) return
  if (cfg) engine.setSlice(cfg)
})

api.onOutputResolution((w: number, h: number) => {
  engine.setRenderSize(w, h)
  // the letterbox depends on the output aspect — recompute it
  window.dispatchEvent(new Event('resize'))
})
// Electron only: a stream wants the show, not the picture for lining up the projector
window.api?.onOutputTestCard?.((n: number | null) => engine.setTestCard(n))
// Electron only: browser/OBS outputs time it themselves before starting (see above)
window.api?.onOutputDisplayHz?.((hz: number) => engine.setDisplayHz(hz))

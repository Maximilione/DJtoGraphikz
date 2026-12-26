/**
 * DMX and pixel-map output, mounted once with the engine.
 *
 * The sender used to live in DmxPanel's effects, and DmxPanel is mounted in
 * Pro mode only: switching to Simple or Live froze the PARs on their last
 * colour, and the pixel map's cleanup left the GPU sampling for nobody. The
 * panel is now a view on the config; the config reaches the sender through
 * one window event, and a venue profile that rewrites the store rings the
 * same bell.
 */
import { useEffect } from 'react'
import type { Engine } from '@engine/Engine'
import { FlashGate } from '@engine/flashLimit'
import { readJson, writeJson } from './storage'
import { DMX_STORE_KEY } from './venues'
import { PIXEL_MAP_DEFAULTS, movedUniverse, packUniverses, sanitizePixelMap, type PixelMapConfig } from './pixelmap'
import { pushToast } from './components/Toasts/Toasts'
import { guardListener } from './safeListener'

// One simple fixture model covers the common club rig: RGB PAR with optional
// master dimmer channel before the RGB. More exotic rigs can offset with
// the base channel. ponytail: no fixture library — add if someone asks.
export interface DmxConfig {
  enabled: boolean
  host: string        // '' = broadcast
  /** network interface name ('en7') broadcast and multicast leave from; '' = the system's default route */
  iface: string
  universe: number
  fixtures: number    // how many identical fixtures in a row
  baseChannel: number // 1-based DMX address of the first fixture
  hasDimmer: boolean  // ch layout: [dimmer,] R, G, B
  dimmerSource: 'energy' | 'bass' | 'beat' | 'full'
  strobeOnBeat: boolean
  /** I6: the frame on a LED panel, stored with the DMX config so a venue profile carries it */
  pixelMap: PixelMapConfig
}

export const DMX_DEFAULTS: DmxConfig = {
  enabled: false, host: '', iface: '', universe: 0,
  fixtures: 4, baseChannel: 1, hasDimmer: true,
  dimmerSource: 'energy', strobeOnBeat: false,
  pixelMap: PIXEL_MAP_DEFAULTS,
}

/** Fired with the new config in `detail`, or without one when the store was rewritten from outside. */
export const DMX_CONFIG_EVENT = 'djg:dmx-config'

export function loadDmxConfig(): DmxConfig {
  const raw = readJson<Partial<DmxConfig>>(DMX_STORE_KEY, {})
  return { ...DMX_DEFAULTS, ...raw, iface: typeof raw.iface === 'string' ? raw.iface : '', pixelMap: sanitizePixelMap(raw.pixelMap) }
}

/**
 * The load of the sender. A saved universe that had to be moved (sACN has no
 * universe 0) is a panel now sending where no receiver listens: said once —
 * the moved number is saved, the next load finds what it sends on.
 */
function loadForSender(): DmxConfig {
  const cfg = loadDmxConfig()
  const was = movedUniverse(readJson<Partial<DmxConfig>>(DMX_STORE_KEY, {}).pixelMap, cfg.pixelMap)
  if (was !== null) {
    writeJson(DMX_STORE_KEY, cfg)
    pushToast(`Pixel map: l'universo ${was} non esiste in ${cfg.pixelMap.protocol === 'sacn' ? 'sACN' : 'ArtNet'}, ora trasmette dal ${cfg.pixelMap.universe} — controlla i ricevitori`,
      'pixelmap-universe', undefined, 'err')
  }
  return cfg
}

/**
 * Persists and hands the config to the sender in the same move, so the lights
 * follow the panel even when the quota refuses the write (the toast says so).
 */
export function saveDmxConfig(cfg: DmxConfig): boolean {
  const ok = writeJson(DMX_STORE_KEY, cfg)
  window.dispatchEvent(new CustomEvent<DmxConfig>(DMX_CONFIG_EVENT, { detail: cfg }))
  return ok
}

/** Something else rewrote the store (a venue profile): the sender re-reads it. */
export function notifyDmxConfigChanged(): void {
  window.dispatchEvent(new Event(DMX_CONFIG_EVENT))
}

/** Channels in one frame of the rig: from address 1 to the last fixture's last channel. */
const rigSize = (c: DmxConfig) => Math.min(512, Math.max(2, c.baseChannel - 1 + c.fixtures * (c.hasDimmer ? 4 : 3)))

/** Audio-reactive ArtNet DMX: palette colour on RGB PARs, energy on the dimmer. */
export function useDmxOutput(engine: Engine | null): void {
  useEffect(() => {
    if (!engine) return
    let cfg = loadForSender()
    let last = 0
    // one buffer, resized only when the rig changes: a fresh number[] a frame
    // was a clone per element over IPC and garbage at 30 Hz
    let values = new Uint8Array(0)
    // flash limiter: the same rule as the screens, on the one level the fixtures share
    const gate = new FlashGate(1), light = new Float32Array(1)
    let shown = 0, was = 0

    // 30Hz sender driven by the engine's audio frame (already ticking at 60)
    const unFrame = engine.onAudioFrame(guardListener('dmx', (beat) => {
      const c = cfg
      if (!c.enabled) return
      const now = performance.now()
      if (now - last < 33 && !beat) return
      const dt = (now - last) / 1000
      last = now

      // only palette colour 1 drives the fixtures
      const n = parseInt(engine.getCurrentColors()[0].slice(1), 16)
      const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255

      const audio = engine.getAudioLevels()
      const dim = c.dimmerSource === 'full' ? 1
        : c.dimmerSource === 'bass' ? audio.bass
        : c.dimmerSource === 'beat' ? audio.beatPulse
        : audio.energy
      const strobe = c.strobeOnBeat && beat ? 1 : 0
      let level = Math.min(1, Math.max(strobe, dim))
      if (engine.isFlashLimit()) {
        light[0] = level
        gate.step(light, now)
        const asked = level
        level = gate.allow(shown, was, asked, dt)
        shown = level
        was = asked
      }

      const chPerFixture = c.hasDimmer ? 4 : 3
      const size = rigSize(c)
      if (values.length !== size) values = new Uint8Array(size)
      else values.fill(0)
      for (let f = 0; f < c.fixtures; f++) {
        let ch = c.baseChannel - 1 + f * chPerFixture
        if (ch + chPerFixture > 512) break
        if (c.hasDimmer) {
          values[ch++] = Math.round(level * 255)
          values[ch++] = r; values[ch++] = g; values[ch++] = b
        } else {
          // no dimmer channel: bake the level into the colour
          values[ch++] = Math.round(r * level)
          values[ch++] = Math.round(g * level)
          values[ch++] = Math.round(b * level)
        }
      }
      // send() serializes synchronously: the buffer can be reused next frame
      window.api?.sendDmxFrame?.({ host: c.host, universe: c.universe, iface: c.iface, values })
    }))

    // pixel map: the engine samples the master frame, this packs and sends it
    let pmKey = ''
    let pmOn: { pm: PixelMapConfig; iface: string } | null = null   // what the panel is receiving now
    const applyPixelMap = () => {
      const pm = cfg.pixelMap
      const iface = cfg.iface
      const key = pm.enabled ? JSON.stringify(pm) + iface : ''
      if (key === pmKey) return
      pmKey = key
      // off, moved or shrunk: LEDs that get no more frames hold the last one,
      // so where they were listening gets one black frame first
      if (pmOn) {
        const was = pmOn.pm
        if (!pm.enabled || iface !== pmOn.iface || pm.host !== was.host || pm.protocol !== was.protocol
          || pm.universe !== was.universe || pm.cols * pm.rows < was.cols * was.rows) {
          window.api?.sendPixelMap?.({ host: was.host, protocol: was.protocol, iface: pmOn.iface,
            frames: packUniverses(new Uint8Array(was.cols * was.rows * 4), was) })
        }
      }
      pmOn = pm.enabled ? { pm, iface } : null
      if (!pm.enabled) { engine.setPixelMap(null); engine.onPixelFrame = null; return }
      engine.setPixelMap({ cols: pm.cols, rows: pm.rows, fps: pm.fps })
      engine.onPixelFrame = (rgba) => {
        window.api?.sendPixelMap?.({ host: pm.host, protocol: pm.protocol, iface, frames: packUniverses(rgba, pm) })
      }
    }
    applyPixelMap()

    const onConfig = (e: Event) => {
      const next = (e as CustomEvent<DmxConfig | undefined>).detail ?? loadForSender()
      // blackout when lights that were on stop being driven (off, another
      // destination, a shorter rig): one zero frame so they don't stay stuck
      // on, as long as the last one sent — no channel past the rig, that may be
      // someone else's, and nothing if none was ever sent. It used to go out at
      // every mount too — with DMX off, opening the app or loading a venue
      // blacked out whatever console shared the universe.
      if (cfg.enabled && (!next.enabled || next.host !== cfg.host || next.iface !== cfg.iface
        || next.universe !== cfg.universe || rigSize(next) < values.length)) {
        window.api?.sendDmxFrame?.({ host: cfg.host, universe: cfg.universe, iface: cfg.iface, values: new Uint8Array(values.length) })
      }
      cfg = next
      applyPixelMap()
    }
    window.addEventListener(DMX_CONFIG_EVENT, onConfig)
    return () => {
      window.removeEventListener(DMX_CONFIG_EVENT, onConfig)
      unFrame()
      // the cleanup used to leave the engine sampling for a receiver that was gone
      engine.onPixelFrame = null
      engine.setPixelMap(null)
    }
  }, [engine])
}

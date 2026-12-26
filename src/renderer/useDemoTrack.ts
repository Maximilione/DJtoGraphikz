import { useEffect, useMemo, useRef, useState } from 'react'
import type { Engine } from '@engine/Engine'
import type { AudioAnalyzer } from '@engine/audio/AudioAnalyzer'
import { inputName } from '../shared/audioInput'
import { audioErrorHelp } from './audioDevices'
import { pushToast } from './components/Toasts/Toasts'
import { DEMO_NAME, renderDemo, toWav } from './demoTrack'
import { loadAudioSettings, openSaved } from './useAudioRestore'

export type LoadFile = (f: File) => Promise<void>

interface DemoDeps {
  /** asked again when the track is ready: the show may have started meanwhile */
  allowed: () => boolean
  setVJ: (on: boolean) => void
  /** counts every command given to the Auto VJ, whoever gives it */
  vjTouches: () => number
  onPlaying: (on: boolean) => void
}

const SAMPLE_RATE = 44100

/** One play of the demo track, then everything as it was. No React in here, so check-demotrack.mjs can drive it. */
export function demoRun(a: AudioAnalyzer, d: DemoDeps) {
  let busy = false
  /** `back` starts the input that was on again, null if there was none; `touches` as the demo left the Auto VJ */
  let run: { back: (() => Promise<void>) | null; touches: number } | null = null
  /** opens the input of a venue profile loaded since the start: it wins over `back` */
  let room: (() => Promise<unknown>) | null = null
  const onAir = () => a.getSourceKind() === 'file' && a.getFileName() === DEMO_NAME

  /** The input in use now, to be taken up as at launch: a card that is busy or gone is waited for. */
  const inputNow = (): (() => Promise<void>) | null => {
    const saved = loadAudioSettings()
    // not getStatus(): an input still opening reads 'stopped' too. Stopped with `running` saved: at launch, about to be opened
    if ((a.isUserStopped() && !saved.running) || a.getSourceKind() === 'file') return null
    // on a fallback, or while opening, it is the saved choice that has to come back; the one being opened if none is saved
    const s = a.isRunning && a.fallbackFrom === null ? { deviceId: a.currentDeviceId, label: inputName(a.currentLabel) } : { deviceId: a.currentDeviceId, ...saved }
    return () => s.deviceId ? a.restore(s.deviceId, s.label) : a.start()
  }
  const close = (goBack: boolean) => {
    if (!run) return
    const { back, touches } = run
    run = null
    if (d.vjTouches() === touches) d.setVJ(false)
    if (goBack) {
      a.stop()
      ;(room ?? back)?.().catch(err => pushToast(audioErrorHelp(err, 'Audio non avviato'), 'demo-back', undefined, 'err'))
    }
    d.onPlaying(false)
  }

  return {
    /** `load` is the audio panel's own loadFile: a refused file is reported there */
    async start(load: LoadFile): Promise<void> {
      if (busy || run) return
      busy = true
      room = null
      try {
        const choices = a.choices
        const file = new File([await toWav(await renderDemo(SAMPLE_RATE), SAMPLE_RATE)], DEMO_NAME, { type: 'audio/wav' })
        // another source chosen, or Stop, while it was being made: that one wins
        if (a.choices !== choices || !d.allowed()) return
        run = { back: inputNow(), touches: -1 }
        d.setVJ(true)   // before the first kick, which already changes the scene
        run.touches = d.vjTouches()
        d.onPlaying(true)
        await load(file)
        if (onAir()) a.setLooping(false)   // once only, even if nobody looks at the clock
        else close(false)
      } finally { busy = false }
    },
    stop: () => close(true),
    /** A venue profile is in the store: useAudioRestore leaves the track alone, so its input is opened at the end.
     *  Call it right after the write: while a file plays, the saver sets `running` in there. */
    roomLoaded() {
      const s = loadAudioSettings()
      if (s.running && s.deviceId) room = () => openSaved(a, s)
    },
    /** a few times a second: over by the player's own clock, or another source has taken its place */
    tick() {
      if (!run || busy) return
      if (!onAir()) close(false)
      else if (a.getDuration() > 0 && a.getCurrentTime() >= a.getDuration() - 0.05) close(true)
    },
  }
}

export function useDemoTrack(engine: Engine | null, deps: DemoDeps) {
  const [playing, setPlaying] = useState(false)
  const now = useRef(deps)
  now.current = deps
  const run = useMemo(() => engine && demoRun(engine.audioAnalyzer, {
    allowed: () => now.current.allowed(),
    setVJ: on => now.current.setVJ(on),
    vjTouches: () => now.current.vjTouches(),
    onPlaying: on => { setPlaying(on); now.current.onPlaying(on) },
  }), [engine])
  useEffect(() => {
    if (!run || !playing) return
    const id = setInterval(run.tick, 250)
    return () => clearInterval(id)
  }, [run, playing])
  return { playing, start: run?.start, stop: run?.stop, roomLoaded: run?.roomLoaded }
}

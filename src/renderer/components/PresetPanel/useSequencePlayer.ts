// Sequence playback lives at App level: the phone (and OSC) must be able to run
// a sequence in Live mode too, where PresetPanel is not mounted. PresetPanel is
// only a view of this state plus the editor.
import { useState, useCallback, useEffect, useMemo, useRef } from 'react'
import { readJson, writeJson } from '../../storage'
import type { Engine } from '@engine/Engine'
import { migrateAll, nextIndex, manualStep, validSeqIndex, STORAGE_KEY_PLAYLISTS, type Sequence, type SequenceStep } from './sequences'
import { registerSeqHandlers, pushSeqStatus } from './seqRemote'
import { enterStep, clearStepOverlays } from './sequencePlayer'
import { readLibraryImage } from '../../overlayLibrary'
import { shouldIgnoreHotkey } from '../../hotkeys'
import { momentary } from '../../momentary'
import { guardListener } from '../../safeListener'
import { pushToast } from '../Toasts/Toasts'

let libraryPaths: Set<string> | null = null
/**
 * The reader every step graphic goes through: library files only, whatever
 * path the stored step carries. Setlists imported before paths were checked
 * (and plugins) can hold any path, and main would read whatever it was given.
 * A path the cached list does not know costs one fresh list — a file saved a
 * moment ago — and nothing more.
 */
export async function readStepImage(path: string, name: string): Promise<string> {
  if (!libraryPaths?.has(path)) libraryPaths = new Set((await window.api.libraryList()).map(f => f.path))
  if (!libraryPaths.has(path)) throw new Error(`fuori dalla libreria: ${name}`)
  return readLibraryImage(path, name)
}

const missingLogged = new Set<string>()
/** A step's picture that is not there any more: a toast each time, one log line per name (a looping playlist repeats it all night) */
export function reportMissingGraphic(name: string) {
  pushToast(`Grafica mancante: ${name}`, 'seq-missing', undefined, 'err')
  if (missingLogged.has(name)) return
  missingLogged.add(name)
  window.api?.logToFile?.('scaletta', `[Scaletta] grafica mancante: ${name}`)
}

function loadSequences(): Sequence[] {
  // migrate(): playlists saved before per-step holds existed still load
  return migrateAll(readJson<unknown[]>(STORAGE_KEY_PLAYLISTS, []))
}

export function useSequencePlayer(engine: Engine | null) {
  const [sequences, setSequences] = useState<Sequence[]>(loadSequences)
  const [playingSeq, setPlayingSeq] = useState<Sequence | null>(null)
  // One object, so whatever goes with the step ends with it: `held` is the step
  // on air as it was before Salva replaced the playlist, `keepLook` leaves the
  // look already on the wall alone when the step comes in
  const [pos, setPos] = useState<{ index: number; held?: SequenceStep; keepLook?: boolean }>({ index: 0 })
  const stepIndex = pos.index
  const [playing, setPlaying] = useState(false)
  const timerRef = useRef<number>(0)
  const beatCountRef = useRef(0)

  const step: SequenceStep | undefined = playingSeq ? pos.held ?? playingSeq.steps[stepIndex] : undefined
  // from the playlist as saved: a held step's number may be in the unit it had before
  const hold = playingSeq?.steps[stepIndex]?.hold ?? 0

  /** disk first, then the screen — false means nothing was written */
  const persist = useCallback((list: Sequence[]): boolean => {
    if (!writeJson(STORAGE_KEY_PLAYLISTS, list)) return false
    setSequences(list)
    return true
  }, [])

  const advance = useCallback(() => {
    // The next index is computed here, not inside the state updater: React may
    // run an updater more than once, and stopping playback from inside one made
    // the end of a sequence depend on how many times that happened
    setPos(p => {
      const n = nextIndex(p.index, playingSeq?.steps.length ?? 0, playingSeq?.loop ?? false)
      if (n < 0) {
        queueMicrotask(() => setPlaying(false))   // end of a non-looping run
        return p
      }
      return { index: n }
    })
  }, [playingSeq])

  const prev = useCallback(() => {
    setPos(p => ({ index: manualStep(p.index, playingSeq?.steps.length ?? 0, playingSeq?.loop ?? false, -1) }))
  }, [playingSeq])

  const next = useCallback(() => {
    setPos(p => ({ index: manualStep(p.index, playingSeq?.steps.length ?? 0, true, 1) }))  // manual skip always wraps
  }, [playingSeq])

  /** `keepLook`: the first step brings only its graphics, the look is already on the wall */
  const start = useCallback((seq: Sequence, from = 0, keepLook = false) => {
    if (seq.steps.length === 0) return
    // Beat and Canzone wait for the signal: with the audio off the playlist
    // sat on step 1 for ever, shown as playing. Said once, start not blocked.
    const a = engine?.audioAnalyzer
    // A clock counts only when the BPM mode follows it; Pro DJ Link names the song in any mode.
    const bpm = a?.getBpmMode()
    const signal = !a || a.isRunning || (bpm === 'midi' && a.hasMidiClock())
      || (seq.mode === 'track' ? a.hasProLink() : bpm === 'manual' || bpm === 'tap' || ((bpm === 'prodjlink' || bpm === 'stagelinq') && a.hasProLink()))
    if ((seq.mode === 'beats' || seq.mode === 'track') && !signal) {
      pushToast("Audio fermo: la scaletta non avanzerà finché non riparte. Usa N per forzare", 'seq-noaudio', undefined, 'err')
    }
    if (seq.mode === 'track') engine?.resetTrackChange()
    setPlayingSeq(seq)
    setPos({ index: from, keepLook })
    setPlaying(true)
  }, [engine])

  const stop = useCallback(() => {
    setPlaying(false)
    setPlayingSeq(null)
  }, [])

  /**
   * The running playlist was saved again from the editor: go on with the new
   * one. The step on air stays as it is until the next change, or saving would
   * redo its look on the wall; only its time starts over.
   */
  const replace = useCallback((old: Sequence, seq: Sequence) => {
    if (playingSeq !== old) return
    setPlayingSeq(seq)
    setPos(p => p.index < seq.steps.length
      ? { index: p.index, held: p.held ?? old.steps[p.index] }
      : { index: seq.steps.length - 1 })
  }, [playingSeq])

  // Timer advance — the hold belongs to the CURRENT step, so the interval is
  // re-armed on every step instead of running at one fixed rate
  useEffect(() => {
    if (!playing || !playingSeq || playingSeq.mode !== 'timer' || !step) return
    timerRef.current = window.setTimeout(advance, hold * 1000)
    return () => clearTimeout(timerRef.current)
  }, [playing, playingSeq, step, hold, advance])

  // Beat advance — counts beats up to this step's hold
  useEffect(() => {
    if (!playing || !playingSeq || playingSeq.mode !== 'beats' || !step || !engine) return
    beatCountRef.current = 0
    // Subscribe to the render loop — polling misses beats (the flag lives one frame).
    // Guarded: a step whose preset the engine refuses must not break the frame.
    return engine.onAudioFrame(guardListener('scaletta', beatDetected => {
      if (!beatDetected) return
      beatCountRef.current++
      if (beatCountRef.current < hold) return
      beatCountRef.current = 0
      advance()
    }))
  }, [playing, playingSeq, step, hold, engine, advance])

  // Track advance — one step per song, on Engine.onTrackChange
  useEffect(() => {
    if (!playing || !playingSeq || playingSeq.mode !== 'track' || !engine) return
    return engine.onTrackChange(() => advance())
  }, [playing, playingSeq, engine, advance])

  // Apply the step's look (and its transition, when it names one) and put its
  // graphics up; leaving the step — or stopping — takes them down again
  useEffect(() => {
    if (!playing || !engine || !step) return
    // a throw inside an effect unmounts the whole tree and disposes the
    // engine: a bad step skips its look, the sequence keeps walking
    try {
      if (!pos.keepLook) {
        momentary.forgetLooks()   // a look held across the step would bring the old one back on release
        engine.applyPreset(step.preset, step.transition)
      }
    } catch (e) {
      console.error('[Sequence] passo non applicabile', step.name, e)
    }
    let alive = true
    enterStep(engine, step, readStepImage, () => alive, reportMissingGraphic).catch(e => console.error('[Sequence] overlay', e))
    return () => {
      alive = false
      try { clearStepOverlays(engine) } catch (e) { console.error('[Sequence] overlay', e) }
    }
  }, [step, playing, engine])

  // N / Shift+N step the running sequence — the only way to move in 'manual'
  useEffect(() => {
    if (!playing) return
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.key.toLowerCase() !== 'n' || shouldIgnoreHotkey(e)) return
      if (e.shiftKey) prev(); else next()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [playing, prev, next])

  // Remote surfaces (phone, OSC) drive the same functions the buttons and N do.
  // A ref keeps the registered handlers current without re-registering each render.
  const remoteRef = useRef({ sequences, playingSeq, playing, start, stop, next, prev })
  remoteRef.current = { sequences, playingSeq, playing, start, stop, next, prev }
  useEffect(() => registerSeqHandlers({
    start: v => {
      const r = remoteRef.current
      const i = validSeqIndex(v, r.sequences.length)
      if (i < 0 || r.sequences[i].steps.length === 0) return
      if (r.playing && r.playingSeq === r.sequences[i]) return   // no double start
      r.start(r.sequences[i])
    },
    next: () => { if (remoteRef.current.playing) remoteRef.current.next() },
    prev: () => { if (remoteRef.current.playing) remoteRef.current.prev() },
    stop: () => { if (remoteRef.current.playing) remoteRef.current.stop() },
  }), [])

  // Status for the phone: list + what is playing, pushed on every change
  useEffect(() => {
    pushSeqStatus({
      available: true,
      list: sequences.map(s => ({ name: s.name, steps: s.steps.length })),
      playing: playing && !!playingSeq,
      index: stepIndex,
      total: playingSeq?.steps.length ?? 0,
      name: playingSeq?.name ?? '',
      stepName: playing ? (step?.name ?? '') : '',
    })
  }, [sequences, playing, playingSeq, stepIndex, step])

  // one object per change, not per render: App re-renders often (fps, BPM,
  // toasts) and a fresh object here re-rendered PresetPanel every time
  return useMemo(() => ({ sequences, persist, playingSeq, stepIndex, playing, step, start, stop, replace, next, prev }),
    [sequences, persist, playingSeq, stepIndex, playing, step, start, stop, replace, next, prev])
}

export type SequencePlayer = ReturnType<typeof useSequencePlayer>

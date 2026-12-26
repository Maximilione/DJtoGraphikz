import { useEffect } from 'react'
import { pushToast } from './components/Toasts/Toasts'
import type { Engine } from '@engine/Engine'
import type { AudioAnalyzer, BpmMode } from '@engine/audio/AudioAnalyzer'
import { readJson, writeJson } from './storage'
import { listAudioInputs, savedInput } from './audioDevices'
import { inputName } from '../shared/audioInput'
// one source of truth: a venue profile rewrites this very store (P2)
import { AUDIO_STORE_KEY } from './venues'
import { DEMO_NAME } from './demoTrack'

/** Written by the hook below; read by it at start, and by AudioPanel for its controls. */
export interface SavedAudioSettings {
  deviceId?: string
  /** name of that input: its id changes with the USB port. Absent in older saves. */
  label?: string
  bpmMode?: BpmMode
  manualBpm?: number
  sensitivity?: number
  inputGain?: number
  running?: boolean
}

export function loadAudioSettings(): SavedAudioSettings {
  // `?? {}` and not a `{}` fallback: older builds could store a literal `null`.
  return readJson<SavedAudioSettings | null>(AUDIO_STORE_KEY, null) ?? {}
}

/**
 * Each call saves what changed in the analyser since the last one, over what is
 * in the store: a profile just loaded into it is not overwritten by old values.
 */
function saveChanges(a: AudioAnalyzer, saved: SavedAudioSettings): () => void {
  let last = saved
  let lastInput = ''
  return () => {
    const now: SavedAudioSettings = {
      bpmMode: a.getBpmMode(),
      manualBpm: a.getManualBpm(),
      sensitivity: Math.round(a.getSensitivity() * 100) / 100,
      inputGain: a.getInputGain(),
      // "not stopped by the operator", not "running right now": a card that
      // dropped must not have the next launch come up with the audio off
      running: !a.isUserStopped(),
    }
    const patch: SavedAudioSettings = Object.fromEntries(
      Object.entries(now).filter(([k, v]) => v !== last[k as keyof SavedAudioSettings]))
    last = now
    // a start that is not a fallback is the choice; a fallback saved would move the next launch onto it
    const input = (a.isRunning && a.getSourceKind() === 'device' && a.fallbackFrom === null && a.currentDeviceId) || ''
    if (input && input !== lastInput) { patch.deviceId = input; patch.label = inputName(a.currentLabel) }
    lastInput = input
    if (Object.keys(patch).length) writeJson(AUDIO_STORE_KEY, { ...loadAudioSettings(), ...patch })
  }
}

/**
 * Open the saved input `s`; resolves true if it had to be started.
 *
 * Listing inputs can wait on the permission dialog: anyone who started or
 * stopped the analyser meanwhile (Onboarding, the Stop button) has the
 * last word, and so does whoever makes `stale` true.
 */
export async function openSaved(a: AudioAnalyzer, s: SavedAudioSettings, stale = () => false): Promise<boolean> {
  const gen = a.generation
  // The saved id can be the built-in mic from a rehearsal: choose again
  // from what is plugged in now, before starting on it. A saved input that is not
  // plugged in is asked for anyway: the analyser falls back, flags it and takes
  // it back when it shows up — picking the substitute here made it the choice.
  const inputs = await listAudioInputs().catch(() => [] as MediaDeviceInfo[])
  if (stale() || a.generation !== gen) return false
  const id = savedInput(inputs, s)
  if (a.currentDeviceId === id && a.isRunning) { a.acceptInput(); return false }
  await a.restore(id, id === s.deviceId ? s.label : undefined)
  return true
}

/**
 * A venue profile loaded while a file plays: its input `s` opens when the file
 * ends, is stopped or gives way to one that cannot be read. Called a few times a second, true = nothing more to wait for.
 */
function afterFile(a: AudioAnalyzer, s: SavedAudioSettings): () => boolean {
  // loaded while the demo plays: the demo opens the input itself (roomLoaded in useDemoTrack). Loaded before it, it is ours
  let demo = a.getFileName() === DEMO_NAME
  return () => {
    if (a.getSourceKind() === 'file') {
      demo &&= a.getFileName() === DEMO_NAME
      if (demo || a.isLooping() || !(a.getDuration() > 0 && a.getCurrentTime() >= a.getDuration() - 0.05)) return false
      a.stop()
    } else if (!a.fileRefused && (demo || !a.isUserStopped())) return true   // another input chosen meanwhile
    openSaved(a, s).catch(notOpened)
    return true
  }
}

function notOpened(err: unknown) {
  console.warn('[Audio] ripristino ingresso fallito:', err)
  // Live has no Audio panel: a grey dot was the only sign
  pushToast('Ingresso audio non avviato: controlla la scheda o il permesso microfono', 'audio-restore', undefined, 'err')
}

/**
 * Restore last session's audio: sensitivity, gain, BPM mode and tempo into
 * the analyser, and if audio was running on a saved device, start it again.
 *
 * Headless and mounted by App, in every layout. It used to be an effect of
 * AudioPanel, which Live mode does not mount: an app restarted in Live had no
 * beat, no BPM, a silent Auto VJ and dark DMX until Pro was opened once.
 *
 * `epoch` is bumped when a venue profile rewrites the store: the hook runs
 * again and moves the analyser to the profile's input. The condition is "not
 * running on that device", not "not running" — after a profile load the analyser
 * can be running already, on the previous room's sound card.
 *
 * Once the restore is settled it also saves what the operator changes, read
 * from the analyser: the phone, the tap key and the wizard change it with no
 * Audio panel mounted (Live, Simple with the music step closed).
 */
export function useAudioRestore(engine: Engine | null, epoch: number) {
  useEffect(() => {
    if (!engine) return
    const a = engine.audioAnalyzer
    const s = loadAudioSettings()
    // start() rebuilds the audio graph: the settings go in after it as well
    const apply = () => {
      a.setSensitivity(s.sensitivity ?? 0.5)
      a.setInputGain(s.inputGain ?? 1.0)
      a.setBpmMode(s.bpmMode ?? 'auto')
      a.setManualBpm(s.manualBpm ?? 128)
    }
    apply()
    // Live does not mount AudioPanel, whose effect was the only one to start the listener in main
    window.api?.setProLink?.(s.bpmMode === 'prodjlink')
    window.api?.setStagelinq?.(s.bpmMode === 'stagelinq')
    let stale = false
    let timer = 0
    // Not before the restore is done: an analyser still stopped would save running: false
    const watch = () => { if (!stale) timer = window.setInterval(saveChanges(a, s), 250) }
    const cleanup = () => { stale = true; clearInterval(timer) }
    // A file under analysis is not a room's sound card: switching to the
    // profile's input there would yank the track being tested. It opens after it.
    if (!s.running || !s.deviceId) { watch(); return cleanup }
    if (a.getSourceKind() === 'file') {
      watch()
      const step = afterFile(a, s)
      const wait = window.setInterval(() => { if (step()) clearInterval(wait) }, 250)
      return () => { clearInterval(wait); cleanup() }
    }
    // A newer run of this hook has the last word
    openSaved(a, s, () => stale).then(started => { if (started) apply() }).catch(notOpened).finally(watch)
    return cleanup
  }, [engine, epoch])
}

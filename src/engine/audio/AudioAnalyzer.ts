import { createRealtimeBpmAnalyzer } from 'realtime-bpm-analyzer'
import { BandHits } from './BandHits'
import { KeyDetector, type Key } from './KeyDetector'
import { BeatTracker } from './BeatTracker'
import { MidiClock } from './MidiClock'
import { ProDjLinkClock } from './ProDjLinkClock'
import { findExternal, findWanted, inputName, isBuiltInLabel, isVirtualCallLabel, restartPlan } from '../../shared/audioInput'

export interface AudioData {
  sub: number
  bass: number
  mid: number
  high: number
  presence: number
  energy: number
  /** bass and energy BEFORE the adaptive gain: byte/255 of the dB spectrum, never clipped.
   *  The gain pins `bass` at 1.0 on any loud track; the phase detector needs the unclipped level. */
  bassRaw: number
  energyRaw: number
  /** Per-band onset pulses (1 on transient, decaying) — kick / snare-synth / hats */
  bassHit: number
  midHit: number
  highHit: number
  bpm: number
  beatDetected: boolean
  /** 0..1 position inside the current beat (resynced on every detected beat) */
  beatPhase: number
  /** 0..1 position inside the current 4-beat bar */
  barPhase: number
  spectrum: Uint8Array
  /** Time-domain samples, 0..255 centred on 128 — the oscilloscope trace */
  waveform: Uint8Array
  /** Hz per spectrum bin, so consumers can map bins to frequencies */
  binHz: number
  /** musical key over the last ~8 s, null until there is enough harmony to name one */
  key: Key | null
}

const EMPTY_SPECTRUM = new Uint8Array(128)
const EMPTY_WAVEFORM = new Uint8Array(128).fill(128)
// The signal as the card gives it: the browser's voice processing would eat the music
const RAW = { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
/** An input that does not answer getUserMedia in this long is hung (a driver, a half-dead hub), not slow. */
const OPEN_TIMEOUT_MS = 8000
/** Side-opens of a wanted input per rolling minute: a flapping hub must not thrash the card. */
const PROBES_PER_MIN = 6

/**
 * 'midi' takes tempo and phase from a MIDI clock, 'prodjlink' from the Pioneer
 * decks on the booth LAN, 'stagelinq' from the Denon ones — those that are not a guess.
 */
export type BpmMode = 'auto' | 'manual' | 'tap' | 'midi' | 'prodjlink' | 'stagelinq'

/** Intervals behind the library's top tempo below which it is a fresh guess, not a reading. */
export const LIBRARY_MIN_COUNT = 8

/** Spectrum average (0..1, after the input gain) under which there is no music */
export const NOISE_GATE = 0.015
/** RMS of the input before the gain under which it is hiss whatever the gain: -64 dBFS */
export const GATE_FLOOR_RMS = 6.3e-4
/** RMS of the input before the gain over which it is music whatever the spectrum average says: -34 dBFS */
export const GATE_LOUD_RMS = 0.02

/**
 * Noise gate, one frame. Open when the spectrum the analysis works on has
 * something in it — the level after the gain, which is what "Guadagno" is for:
 * a quiet card at -55 dBFS with the gain at 4 is music and must open — and the
 * input itself is above the hiss floor, measured on the samples and divided by
 * the gain. (The floor used to be taken off the spectrum average in dB: bins
 * under the analyser's -90 dB floor read 0 and cannot be shifted back, so any
 * gain above 1 on a quiet input kept the gate shut and the app deaf.)
 * A loud input is music even when only a handful of bins carry it: the average is
 * over the whole spectrum, and a low-pass at 150 Hz or a sub on its own in a
 * breakdown read as silence.
 * Hysteresis on all: a level on the threshold switched the picture on and off
 * frame by frame.
 */
export function gateStep(open: boolean, rawEnergy: number, rmsPostGain: number, inputGain: number): boolean {
  const k = open ? 0.7 : 1
  return (rawEnergy >= NOISE_GATE * k || rmsPostGain > GATE_LOUD_RMS * k * inputGain)
    && rmsPostGain >= GATE_FLOOR_RMS * k * inputGain
}

export class AudioAnalyzer {
  private context: AudioContext | null = null
  private analyser: AnalyserNode | null = null
  private source: AudioNode | null = null
  /**
   * Where the signal comes from. A file is not a device: it cannot be yanked,
   * so none of the reconnection machinery applies to it, and it is the only
   * source you can rewind — which is the whole point of having it.
   */
  private sourceKind: 'device' | 'file' = 'device'
  private mediaEl: HTMLAudioElement | null = null
  private mediaUrl = ''
  private fileName = ''
  private gainNode: GainNode | null = null
  /** At 88.2 kHz and over a 2048-point bin spans several semitones: the key gets a longer FFT of its own */
  private keyAnalyser: AnalyserNode | null = null
  private keyData: Uint8Array<ArrayBuffer> = new Uint8Array(0)
  private stream: MediaStream | null = null
  /** A file has no stream of its own: made when a recording asks for one */
  private fileStream: MediaStreamAudioDestinationNode | null = null
  private recordListeners = new Set<() => void>()
  private freqData: Uint8Array<ArrayBuffer> = new Uint8Array(0)
  private waveData: Uint8Array<ArrayBuffer> = new Uint8Array(0)
  /** Float samples for the gate: the byte waveform is one step per -42 dBFS, a quiet input is all 128 */
  private gateBuf: Float32Array<ArrayBuffer> = new Float32Array(0)
  private running = false

  // realtime-bpm-analyzer
  private bpmAnalyzerNode: AudioWorkletNode | null = null
  private bpmAnalyzer: any = null

  // Beat detection lives in BeatTracker (pure DSP, unit-testable):
  // log-flux onsets, median+MAD threshold, PLL phase, own ACF tempo
  private tracker = new BeatTracker()
  private specBuf: Float32Array = new Float32Array(0)
  private sensitivity = 1.4

  // BPM from library
  private libraryBpm = 0
  private libraryConfidence = 0
  private libraryStable = false

  /**
   * Tempo off the wire. Lives here and not in the MIDI module because this is
   * where tempo and phase are decided; `midi.ts` only hands it bytes, and it
   * keeps working with no audio device at all — a cable and no line-in is a
   * real way to run a night.
   */
  readonly midiClock = new MidiClock()
  /** Same idea over the network: beats forwarded by main from the CDJs (App.tsx feeds it). */
  readonly proLink = new ProDjLinkClock()

  // BPM mode
  private bpmMode: BpmMode = 'auto'
  private manualBpm = 128
  private tapTimes: number[] = []

  // Input gain
  private inputGain = 1.0

  // Adaptive normalization — quiet tracks stay alive, loud ones stop clipping.
  // The peak decays per unit of time, not per call: at 144 Hz or under load the
  // levels every visual is scaled to must not change with the frame rate.
  private peakEnergy = 0.2
  private lastUpdateAt = 0
  private gateOpen = false
  // Scratch for the per-band flux the tracker fills each frame: no allocation in the hot path
  private readonly bandFlux = [0, 0, 0]
  private readonly bandFluxN = [0, 0, 0]

  private data: AudioData = {
    sub: 0, bass: 0, mid: 0, high: 0, presence: 0,
    energy: 0, bassRaw: 0, energyRaw: 0, bassHit: 0, midHit: 0, highHit: 0, key: null,
    bpm: 128, beatDetected: false, beatPhase: 0, barPhase: 0,
    spectrum: EMPTY_SPECTRUM, waveform: EMPTY_WAVEFORM, binHz: 21.5
  }

  // Per-band onset detection — same spectral-flux idea as the beat detector,
  // one rolling history per band so hats don't need kick-sized transients
  private bandHits = new BandHits()
  private keyDetector = new KeyDetector()
  private keyFrames = 0
  private lastKeyAt = 0

  get isRunning() { return this.running }
  /** Device the graph is actually on — a caller cannot tell from isRunning alone. */
  get currentDeviceId() { return this.lastDeviceId }
  /** Label of the track actually delivering audio ('' when none) — what the OS really opened. */
  get currentLabel() { return this.activeLabel }
  private activeLabel = ''
  private devChangeBound = false
  /**
   * Bumped by every start()/startFile()/stop(). An async start that finds it changed
   * after an await has been superseded (another start, or the user's Stop): it releases
   * what it opened and quits instead of resurrecting the graph.
   */
  private gen = 0
  get generation() { return this.gen }
  /** Sources chosen and stops from outside: unlike `generation`, a retry by itself does not count. */
  private picks = 0
  get choices() { return this.picks }
  /** Why automatic recovery gave up (permission denied), '' otherwise. */
  private fatal = ''
  get lastError() { return this.fatal }
  /** The last file chosen could not be read and there was no input to go back to: nothing plays, nobody asked for silence. */
  private refused = false
  get fileRefused() { return this.refused }

  /** The input last opened by its id, and its name: what a fallback has to find again. */
  private opened: { deviceId: string; label: string } | null = null
  /**
   * Set while the input in use is not the one that was chosen: the one that was lost.
   * Cleared when it is open again, and by start() — a start from outside is a new choice.
   */
  private wanted: { deviceId: string; label: string } | null = null
  /** Name of the chosen input we fell back from ('' if it was never read); null when not on a fallback. */
  get fallbackFrom(): string | null {
    return this.running && this.sourceKind === 'device' && this.wanted ? this.wanted.label : null
  }
  /** On a fallback that carries the lost input's own name (a twin interface): the banner can say so. */
  get fallbackSameName(): boolean {
    return this.fallbackFrom !== null && !!this.wanted?.label && this.wanted.label === inputName(this.activeLabel)
  }
  private lose(deviceId: string) {
    this.wanted ??= { deviceId, label: this.opened?.deviceId === deviceId ? this.opened.label : '' }
  }
  /**
   * Ids listed with the chosen input's own name while it was open: its siblings (two
   * identical interfaces). When the chosen one drops, a sibling is not it coming back.
   */
  private twins = new Set<string>()
  private sawList(ins: MediaDeviceInfo[]) {
    const o = this.opened
    if (this.wanted || !o || !o.label || o.deviceId !== this.lastDeviceId) return
    for (const d of ins) if (d.label === o.label && d.deviceId !== o.deviceId) this.twins.add(d.deviceId)
  }

  /** The operator says the input in use is the one meant: nothing lost is wanted back, the warning ends. */
  acceptInput(): void {
    if (!this.wanted) return
    this.wanted = null
    clearTimeout(this.probeTimer); this.probeTimer = 0
    this.twins.clear()
    console.warn(`[AudioAnalyzer] input in use: "${inputName(this.activeLabel) || '?'}" — accepted by the operator`)
  }

  /**
   * getUserMedia that cannot hang. A driver that never answers left the start
   * promise pending for good: no error, no retry, "reconnecting" all night.
   * `timed` is false while the permission prompt may be up (no labels yet) —
   * that wait is the user reading a dialog. A stream that arrives after the
   * timeout is released, nobody is waiting for it.
   */
  private getStream(constraints: MediaStreamConstraints, timed: boolean): Promise<MediaStream> {
    const p = navigator.mediaDevices.getUserMedia(constraints)
    if (!timed) return p
    return new Promise<MediaStream>((resolve, reject) => {
      let late = false
      const t = window.setTimeout(() => {
        late = true
        reject(new DOMException(`input not answering after ${OPEN_TIMEOUT_MS / 1000}s`, 'TimeoutError'))
      }, OPEN_TIMEOUT_MS)
      p.then(st => {
        if (late) { st.getTracks().forEach(tr => tr.stop()); return }
        clearTimeout(t); resolve(st)
      }, err => { clearTimeout(t); if (!late) reject(err) })
    })
  }

  private async inputs(): Promise<MediaDeviceInfo[]> {
    try {
      return (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput')
    } catch { return [] }
  }

  /** Where to go without a usable id: the lost input if it is back (same id, or same name), else an external card. */
  private bestInputId(ins: MediaDeviceInfo[], not?: string): string | undefined {
    ins = ins.filter(d => d.deviceId !== not)
    return ((this.wanted && findWanted(ins, this.wanted, this.twins)) || findExternal(ins))?.deviceId
  }

  /**
   * A card (re)appearing while we are on the room mic, or while recovering: go to it.
   * A hotplug fires devicechange in a burst; the ones that arrive while the cards are
   * being listed are folded into one re-read, so one hotplug is one restart, not three.
   */
  private devChangeBusy = false
  private devChangeDirty = false
  private onDeviceChange = async () => {
    this.probeFails = 0   // the cards changed: the backoff starts over (the per-minute cap still holds)
    if (this.devChangeBusy) { this.devChangeDirty = true; return }
    this.devChangeBusy = true
    try {
      do {
        this.devChangeDirty = false
        await this.handleDeviceChange()
      } while (this.devChangeDirty)
    } finally { this.devChangeBusy = false }
  }

  /** A devicechange that landed while an input was being opened: looked at once the open is done. */
  private devChangeMissed = false

  private async handleDeviceChange(): Promise<void> {
    if (this.userStopped || this.sourceKind === 'file') return
    const recovering = !!this.restartTimer
    // Mid-open (a card that drops for a second comes back right while the fallback
    // is being opened): this event used to be dropped, and no other one follows.
    if (!recovering && !this.running) { this.devChangeMissed = true; return }
    const gen = this.gen
    const ins = await this.inputs()
    if (this.userStopped) return
    // A start (the user's, or the restart) took over while the cards were being listed:
    // what was decided before it is void. Looked at again once that open is done.
    if (gen !== this.gen) { if (!this.running) this.devChangeMissed = true; return }
    this.sawList(ins)
    const onRoomMic = isBuiltInLabel(this.activeLabel)
    if (!recovering && !onRoomMic && !this.wanted) return
    // The lost input wins wherever we are; any other card only over the room mic
    const id = (this.wanted && findWanted(ins, this.wanted, this.twins)?.deviceId)
      || (recovering || onRoomMic ? findExternal(ins)?.deviceId : undefined)
    if (!id) return
    if (id === this.lastDeviceId && this.running) return   // already on it
    // Something is playing: it stays up until the other input is proven to open
    if (!recovering) { void this.probe(id, ins); return }
    console.warn('[AudioAnalyzer] input available again — switching to it')
    this.begin(id).then(() => { this.restartAttempts = 0 }).catch(err => {
      if (!this.giveUp(err)) this.scheduleRestart('switch failed')
    })
  }

  // A listed card is not an opening card: busy, or half-enumerated in the first second
  // after a re-plug. Going to it used to mean tearing down the input that works first,
  // and 61 s of silence when it would not open. It is opened BESIDE the running graph
  // and the analysis moves over only once its stream is live.
  private probeTimer = 0
  private probeFails = 0
  private probeTimes: number[] = []
  private probeGen = -1

  /**
   * Is anything coming in on this stream? Listened to for half a second beside
   * the running graph. A card that is merely plugged in (nothing playing yet, a
   * loopback nobody routes to) is not worth leaving a working input for.
   */
  /** Peak sample (0..1) a side-opened card must show to be taken for the one with the music: about -48 dBFS. */
  private readonly SIGNAL_MIN = 0.004
  private async hasSignal(ctx: AudioContext, stream: MediaStream, gen: number): Promise<boolean> {
    const src = ctx.createMediaStreamSource(stream)
    const an = ctx.createAnalyser()
    an.fftSize = 2048
    src.connect(an)
    const buf = new Float32Array(an.fftSize)
    let peak = 0
    try {
      for (let i = 0; i < 6 && gen === this.gen; i++) {
        an.getFloatTimeDomainData(buf)
        for (let k = 0; k < buf.length; k++) { const v = Math.abs(buf[k]); if (v > peak) peak = v }
        if (peak >= this.SIGNAL_MIN) return true
        await new Promise(r => window.setTimeout(r, 100))
      }
      return false
    } finally { src.disconnect() }
  }

  private probeLater(ms: number) {
    clearTimeout(this.probeTimer)
    this.probeTimer = window.setTimeout(() => { this.probeTimer = 0; void this.handleDeviceChange() }, ms)
  }

  private async probe(id: string, ins: MediaDeviceInfo[]): Promise<void> {
    if (this.probeGen === this.gen) return   // one at a time
    clearTimeout(this.probeTimer); this.probeTimer = 0
    const now = performance.now()
    this.probeTimes = this.probeTimes.filter(t => now - t < 60_000)
    if (this.probeTimes.length >= PROBES_PER_MIN) { this.probeLater(this.probeTimes[0] + 60_000 - now); return }
    this.probeTimes.push(now)
    const gen = this.probeGen = this.gen
    let stream: MediaStream
    try {
      stream = await this.getStream({ audio: { deviceId: { exact: id }, ...RAW } }, true)
    } catch (err) {
      if (gen !== this.gen) return
      this.probeGen = -1
      const name = (err as DOMException)?.name
      // A denied permission is not retried. Anything else is, on the restart's backoff,
      // for as long as the card stays listed — and the input in use is not touched.
      if (name === 'NotAllowedError' || name === 'SecurityError') return
      const plan = restartPlan(this.probeFails++)
      if (plan.log) console.warn(`[AudioAnalyzer] input listed but not opening (${name}) — staying on "${inputName(this.activeLabel) || '?'}", next try in ${plan.delayMs}ms`)
      this.probeLater(plan.delayMs)
      return
    }
    const ctx = this.context
    if (gen !== this.gen || !this.running || !ctx || (ctx.state as string) === 'closed' || !this.gainNode) {
      stream.getTracks().forEach(t => t.stop())
      if (gen === this.gen) this.probeGen = -1
      return
    }
    // The input the operator chose is taken back as it is. A card we only guessed
    // at (first external in the list) has to carry signal first: the working input
    // was dropped for an interface with nothing plugged in, and the night went silent.
    const guessed = !(this.wanted && findWanted(ins, this.wanted, this.twins)?.deviceId === id)
    if (guessed && !(await this.hasSignal(ctx, stream, gen))) {
      stream.getTracks().forEach(t => t.stop())
      if (gen !== this.gen) return
      this.probeGen = -1
      const plan = restartPlan(this.probeFails++)
      if (plan.log) console.warn(`[AudioAnalyzer] "${inputName(stream.getAudioTracks()[0]?.label ?? '') || '?'}" is silent — staying on "${inputName(this.activeLabel) || '?'}", next listen in ${plan.delayMs}ms`)
      this.probeLater(plan.delayMs)
      return
    }
    if (gen !== this.gen || !this.running || this.context !== ctx || !this.gainNode) {
      stream.getTracks().forEach(t => t.stop())
      if (gen === this.gen) this.probeGen = -1
      return
    }
    this.probeGen = -1
    // Same context, gain, analyser and trackers: only the source changes, so tempo,
    // beat phase and key carry over the swap (the level does not: resetLevels below).
    const old = this.stream
    this.source?.disconnect()
    this.stream = stream   // before stopping the old one: its onended looks at this
    old?.getTracks().forEach(t => t.stop())
    this.source = ctx.createMediaStreamSource(stream)
    this.source.connect(this.gainNode)
    for (const fn of this.recordListeners) fn()
    // the old track may have ended meanwhile: a live stream is in, no restart needed
    clearTimeout(this.restartTimer); this.restartTimer = 0; this.restartAttempts = 0
    this.probeFails = 0
    this.lastDeviceId = id
    this.resetLevels()   // tempo and phase carry over; the old input's level does not
    console.warn('[AudioAnalyzer] input available again — switched to it, analysis not restarted')
    this.noteInput(stream, ins)
  }

  /** What is playing, before the input gain, for whoever records it. Null while no input is open. */
  recordStream(): MediaStream | null {
    if (!this.running) return null
    if (this.sourceKind !== 'file') return this.stream
    if (!this.fileStream && this.context && this.source) {
      this.fileStream = this.context.createMediaStreamDestination()
      this.source.connect(this.fileStream)
    }
    return this.fileStream?.stream ?? null
  }

  /** `fn` runs each time recordStream() has something else to give. */
  onRecordStream(fn: () => void): () => void {
    this.recordListeners.add(fn)
    return () => { this.recordListeners.delete(fn) }
  }

  getStatus(): 'running' | 'reconnecting' | 'stopped' {
    if (this.restartTimer) return 'reconnecting'
    return this.running ? 'running' : 'stopped'
  }

  // Auto-recovery: the audio device can die under us (Bluetooth profile
  // switch, device unplug, Chromium "AudioContext encountered an error") —
  // without this the app silently stops reacting to the mic until restart.
  private lastDeviceId?: string
  private restartTimer = 0
  private restartAttempts = 0
  // start() calls stop() internally, so `running` can't gate restarts — this
  // flag distinguishes a user stop (no retry) from a recovery stop (retry)
  private userStopped = true

  private scheduleRestart(reason: string, delayMs = 1000) {
    if (this.userStopped || this.restartTimer) return
    // A file has no device to come back: restarting would re-open the mic.
    if (this.sourceKind === 'file') return
    if (restartPlan(this.restartAttempts).log) {
      console.warn(`[AudioAnalyzer] audio device lost (${reason}) — restarting in ${delayMs}ms`)
    }
    this.restartTimer = window.setTimeout(async () => {
      this.restartTimer = 0
      const gen = this.gen
      // After enough failures the remembered id is not the way back: one try on the default
      const plan = restartPlan(this.restartAttempts)
      if (plan.tryDefault && this.lastDeviceId) this.lose(this.lastDeviceId)
      // No remembered id (we fell back before): prefer the lost input, then a card, over the room mic
      const id = plan.tryDefault ? undefined : (this.lastDeviceId ?? this.bestInputId(await this.inputs()))
      // Stop (or another start) may have come in while the cards were being listed
      // (gen: a start() made during that wait is the user's choice, not ours to override)
      if (gen !== this.gen || this.userStopped || this.restartTimer) return
      this.begin(id)
        .then(() => { this.restartAttempts = 0 })
        .catch(err => {
          if (this.userStopped || this.giveUp(err)) return
          // A USB interface can take seconds to re-enumerate — keep trying
          // with backoff instead of going silent for the rest of the night
          this.restartAttempts++
          const next = restartPlan(this.restartAttempts)
          if (next.log) console.error('[AudioAnalyzer] restart failed (attempt ' + this.restartAttempts + '):', err)
          this.scheduleRestart('retry', next.delayMs)
        })
    }, delayMs)
  }

  /** Permission denied will not fix itself: stop retrying and keep the reason for the UI. */
  private giveUp(err: unknown): boolean {
    const name = (err as DOMException)?.name
    if (name !== 'NotAllowedError' && name !== 'SecurityError') return false
    console.error('[AudioAnalyzer] microphone access denied — automatic recovery stopped')
    this.fatal = `${name}: ${(err as Error)?.message ?? ''}`
    this.restartAttempts = 0
    return true
  }

  /** The input that was playing when the operator chose another source: a choice that fails goes back to it. */
  private lastGood: { id?: string; wanted: { deviceId: string; label: string } | null } | null = null
  /** Kept as it is while another choice is still opening: nothing plays then, and the card before both is still the way back. */
  private noteGood() {
    if (this.running && this.sourceKind === 'device') this.lastGood = { id: this.lastDeviceId, wanted: this.wanted }
    return this.lastGood
  }
  private async switchBack(prev: NonNullable<AudioAnalyzer['lastGood']>): Promise<void> {
    console.warn('[AudioAnalyzer] switch failed — back on the previous input')
    this.wanted = prev.wanted
    await this.begin(prev.id).catch(e2 => { if (!this.giveUp(e2)) this.scheduleRestart('switch back failed') })
  }

  async start(deviceId?: string): Promise<void> {
    this.picks++
    const prev = this.noteGood()
    // From outside (panel, restore, onboarding) this is a choice: nothing lost is wanted back
    this.wanted = null
    try {
      await this.begin(deviceId, false)
    } catch (err) {
      // The operator picked an input that will not open. The error still goes up
      // (the panel shows it), but the one that was working is not left torn down:
      // a wrong click in the menu used to cost the audio until the next Start.
      if (prev && prev.id !== deviceId) await this.switchBack(prev)
      throw err
    }
  }

  /**
   * start() for last session's input at launch: nobody is there to pick another one, so a card
   * that is busy or not plugged in yet is handled like one that drops during the night.
   * `label`: its saved name, to know it again if it is plugged in later under a new id.
   */
  async restore(deviceId: string, label = ''): Promise<void> {
    if (label) this.opened = { deviceId, label }
    if (this.running) return this.start(deviceId)   // a venue profile: start() knows the way back
    this.wanted = null
    try {
      await this.begin(deviceId)
    } catch (err) {
      if (!this.giveUp(err)) this.scheduleRestart('restore failed')
      throw err
    }
  }

  /** start() for the automatic paths (recovery, devicechange): keeps what was lost. */
  private async begin(deviceId?: string, auto = true): Promise<void> {
    this.halt()
    const gen = this.gen
    this.devChangeMissed = false
    this.userStopped = false
    this.fatal = ''
    this.lastDeviceId = deviceId
    if (!this.devChangeBound) {
      this.devChangeBound = true
      navigator.mediaDevices.addEventListener?.('devicechange', this.onDeviceChange)
    }
    const opened: MediaStream[] = []
    try {
      await this.open(deviceId, gen, st => { opened.push(st) }, auto)
    } catch (err) {
      // Superseded: whoever superseded us owns the graph now. Current: do not leave
      // a half-built graph (context, analyser) behind a failure.
      opened.forEach(o => o.getTracks().forEach(t => t.stop()))
      if (gen !== this.gen) return
      this.teardown()
      throw err
    }
    // Superseded while the last await was in flight: the stream we opened is ours to drop.
    if (gen !== this.gen) { opened.forEach(o => o.getTracks().forEach(t => t.stop())); return }
    this.lastGood = null
    // On a fallback: the lost input may be listed and just not opening yet — no devicechange will say when it does
    if (this.wanted) this.probeLater(restartPlan(0).delayMs)
    if (this.devChangeMissed) { this.devChangeMissed = false; void this.onDeviceChange() }
  }

  private async open(deviceId: string | undefined, gen: number, got: (s: MediaStream) => void, auto: boolean): Promise<void> {
    // no id = system default; when that is a call app's virtual mic (Teams, Zoom...)
    // opening it wakes the app's microphone, so take the first real input instead
    const stale = () => gen !== this.gen
    let ins = await this.inputs()
    if (stale()) return
    if (!deviceId) {
      if (ins[0] && isVirtualCallLabel(ins[0].label)) deviceId = ins.find(d => !isVirtualCallLabel(d.label))?.deviceId
    }
    // An id that is not in a readable list is gone: asking for it anyway costs about
    // a second of silence before the same answer. (No labels = no permission yet: not a list to trust.)
    const gone = !!deviceId && deviceId !== 'default' && deviceId !== 'communications'
      && ins.some(d => d.label) && !ins.some(d => d.deviceId === deviceId)

    // Native device rate — forcing 44100 on 48k hardware goes through a
    // resampler that is a known source of AudioContext device errors
    const context = new AudioContext()
    this.context = context
    context.onstatechange = () => {
      if (this.context !== context) return
      if (context.state === 'suspended' && this.running) {
        context.resume().catch(() => {})
      } else if ((context.state as string) === 'closed' && this.running) {
        this.scheduleRestart('context closed')
      }
    }

    if (context.state === 'suspended') {
      await context.resume()
      if (stale()) return
    }

    this.makeAnalyser()

    const raw = RAW
    // labels readable = permission already given: no dialog can be what we are waiting on
    const timed = ins.some(d => d.label)
    const constraints: MediaStreamConstraints = {
      audio: deviceId ? { deviceId: { exact: deviceId }, ...raw } : raw
    }

    let stream: MediaStream
    try {
      if (gone) throw new DOMException('not in the device list', 'NotFoundError')
      stream = await this.getStream(constraints, timed)
    } catch (err) {
      // name and message spelled out: the session log prints an Error object as "[object …]"
      if (!gone) console.error(`[AudioAnalyzer] getUserMedia failed: ${(err as Error)?.name}: ${(err as Error)?.message}`)
      // Stale deviceId (card replugged → new id): retrying the same exact id
      // loops forever. Fall back to the system default and forget the id.
      // A denied permission is not a stale id: no fallback, the error goes up.
      const name = (err as DOMException)?.name
      const idGone = name === 'OverconstrainedError' || name === 'NotFoundError'
      // On the automatic paths a card that is listed and will not open (busy, half-enumerated)
      // is no reason for silence either: retrying its id cost 1+2+4+8+16+30 s before the
      // default was tried. Fall back now; the probe brings it back when it opens.
      // From the panel the error still goes up: the operator asked for that input.
      const denied = name === 'NotAllowedError' || name === 'SecurityError'
      if (stale() || !deviceId || denied || !(idGone || auto)) throw err
      const why = idGone ? 'device id gone' : 'input not opening'
      // (an id we substituted for a call app's default was nobody's choice)
      if (deviceId === this.lastDeviceId) this.lose(deviceId)
      // The same card may be back under a new id, or another one plugged in: take it over the room mic
      if (!gone) ins = await this.inputs()
      const extId = this.bestInputId(ins, deviceId)
      let fallback: MediaStream | null = null
      if (extId && !stale()) {
        try {
          fallback = await this.getStream({ audio: { deviceId: { exact: extId }, ...raw } }, timed)
          got(fallback)
          if (!stale()) this.lastDeviceId = extId
          console.warn(`[AudioAnalyzer] ${why} — using the card found`)
        } catch (e2) { console.warn(`[AudioAnalyzer] card found failed: ${(e2 as Error)?.name}: ${(e2 as Error)?.message}`) }
      }
      if (stale()) return
      if (!fallback) {
        console.warn(`[AudioAnalyzer] ${why} — falling back to default input`)
        this.lastDeviceId = undefined
        fallback = await this.getStream({ audio: raw }, timed)
        got(fallback)
      }
      stream = fallback
    }
    got(stream)
    if (stale()) return   // start() drops the stream we opened
    this.stream = stream

    this.noteInput(stream, ins)

    this.source = context.createMediaStreamSource(stream)
    this.wireGraph(auto)

    console.log('[AudioAnalyzer] Started, sample rate:', context.sampleRate,
      'bins:', this.analyser?.frequencyBinCount)
  }

  /** A stream is in: its name, whether it is the chosen input or a fallback, the log line, the watch on its track. */
  private noteInput(stream: MediaStream, ins: MediaDeviceInfo[]): void {
    // Device yanked / OS revoked the track → recover instead of going silent
    const track = stream.getAudioTracks()[0]
    this.activeLabel = track?.label ?? ''
    const name = inputName(this.activeLabel)
    const id = this.lastDeviceId
    // Back on the lost input — by id, or by name: a new id that is the only candidate
    // (never a known twin), or the system default when no other input carries that name
    const w = this.wanted
    if (w && (id
      ? w.deviceId === id || findWanted(ins, w, this.twins)?.deviceId === id
      : !!w.label && w.label === name && ins.filter(d => d.label === name).length <= 1)) this.wanted = null
    if (id) {
      if (!this.wanted && this.opened?.deviceId !== id) this.twins.clear()
      this.opened = { deviceId: id, label: name }
    }
    this.sawList(ins)
    // warn, not log: the session log keeps warnings and up, and "which input was the
    // night on" is the one thing it could not answer. Names only, never ids.
    console.warn(`[AudioAnalyzer] input in use: "${name || '?'}" — `
      + (this.wanted ? `FALLBACK, lost "${this.wanted.label || '?'}"`
        + (this.wanted.label && this.wanted.label === name ? ' (same name, ambiguous: not taken for the lost one)' : '')
        : id ? 'chosen' : 'system default')
      + (isBuiltInLabel(this.activeLabel) ? ', built-in microphone' : ''))
    if (track) track.onended = () => { if (this.stream === stream) this.scheduleRestart('track ended') }
  }

  /**
   * Analyse a file instead of an input.
   *
   * Every bit of the beat, BPM and envelope work is only verifiable on a
   * night out, with a real set through a real line-in — which means it was
   * never verifiable at a desk. Drop an mp3 in and the same graph runs on it,
   * with a transport you can rewind.
   */
  async startFile(file: File): Promise<void> {
    this.picks++
    const prev = this.noteGood()
    this.halt()
    const gen = this.gen
    this.userStopped = false
    this.fatal = ''
    try {
      this.sourceKind = 'file'
      this.wanted = null
      this.fileName = file.name

      this.context = new AudioContext()
      if (this.context.state === 'suspended') await this.context.resume()
      if (gen !== this.gen) return
      this.makeAnalyser()

      this.mediaUrl = URL.createObjectURL(file)
      const el = new Audio(this.mediaUrl)
      el.crossOrigin = 'anonymous'
      el.loop = true
      this.mediaEl = el

      await new Promise<void>((resolve, reject) => {
        el.onloadedmetadata = () => resolve()
        el.onerror = () => reject(new Error(`Non riesco a leggere ${file.name}`))
      })

      if (gen !== this.gen) return
      this.source = this.context.createMediaElementSource(el)
      this.wireGraph()
      // You have to hear it: this is a rehearsal, not a measurement.
      this.gainNode!.connect(this.context.destination)

      await el.play()
      if (gen !== this.gen) return
      // A media element keeps playing on a suspended context, and the analyser
      // then reads pure silence — indistinguishable from broken beat detection.
      if (this.context.state !== 'running') {
        await this.context.resume().catch(() => {})
        if (gen !== this.gen) return
        if ((this.context.state as string) !== 'running') {
          console.warn('[AudioAnalyzer] AudioContext sospeso: l\'analisi leggera\' silenzio')
        }
      }
      console.log('[AudioAnalyzer] file:', file.name, `${el.duration.toFixed(1)}s`,
        'sample rate:', this.context.sampleRate)
      this.lastGood = null
    } catch (err) {
      // Superseded (Stop, or a second file chosen while this one loaded): the
      // graph belongs to whoever superseded us, and the user gets no false error.
      // Current: a file that will not play must not leave half a graph behind.
      if (gen !== this.gen) return
      this.teardown()
      // A photo dropped on the panel by mistake must not cost the live input
      if (prev) await this.switchBack(prev)
      else this.refused = true
      throw err
    }
  }

  /** The analyser settings, which are the same whatever feeds them. */
  private makeAnalyser(): void {
    const make = (fftSize: number) => {
      const an = this.context!.createAnalyser()
      an.fftSize = fftSize
      // Lower smoothing = better transient detection
      an.smoothingTimeConstant = 0.4
      an.minDecibels = -90
      an.maxDecibels = -10
      return an
    }
    this.analyser = make(2048)
    const octaves = Math.ceil(Math.log2(this.context!.sampleRate / 50000))
    this.keyAnalyser = octaves > 0 ? make(2048 * 2 ** octaves) : null
  }

  /**
   * gain → analyser, and the buffers that read them. Synchronous: bands, beats
   * and hits are live the moment the stream is in. The BPM library loads its
   * worklet in the background and joins the graph when it is ready — waiting
   * for that addModule used to hold the whole analysis back on every start and
   * every recovery, and a hung load left the audio dead.
   * `auto` = the app recovering an input, not the operator choosing one.
   */
  private wireGraph(auto = false): void {
    const gen = this.gen
    const ctx = this.context!
    // Add gain node for input amplification (useful for weak mic signals)
    this.gainNode = ctx.createGain()
    this.gainNode.gain.value = this.inputGain
    this.source!.connect(this.gainNode)
    this.gainNode.connect(this.analyser!)
    if (this.keyAnalyser) {
      this.gainNode.connect(this.keyAnalyser)
      this.keyData = new Uint8Array(this.keyAnalyser.frequencyBinCount)
    }

    this.freqData = new Uint8Array(this.analyser!.frequencyBinCount)
    this.waveData = new Uint8Array(this.analyser!.fftSize)
    this.gateBuf = new Float32Array(this.analyser!.fftSize)
    this.specBuf = new Float32Array(this.analyser!.frequencyBinCount)

    // Reset detection state. A card that dropped mid-set did not change the track:
    // the estimated tempo stays until the new one is sure (5.5 s, once spent on the
    // manual BPM). Only an estimate: in the other modes bpm() is somebody's number.
    this.tracker.reset(auto && this.bpmMode === 'auto' && this.tracker.externalIsGuess ? this.tracker.bpm() : 0)
    this.bandHits.reset()
    this.keyDetector.reset()
    this.data.key = null
    this.libraryBpm = 0
    this.libraryConfidence = 0
    this.libraryStable = false
    this.lastUpdateAt = 0
    this.resetLevels()
    this.running = true
    for (const fn of this.recordListeners) fn()

    void this.initBpmLibrary(gen, ctx)
  }

  /** Another input is another level: the peak everything is scaled to starts over, and the gate with it. */
  private resetLevels(): void {
    this.peakEnergy = 0.2
    this.gateOpen = false
  }

  /** realtime-bpm-analyzer, in parallel to the analyser. Optional: a failure is a warning. */
  private async initBpmLibrary(gen: number, ctx: AudioContext): Promise<void> {
    try {
      const created = await createRealtimeBpmAnalyzer(ctx, {
        continuousAnalysis: true,
        stabilizationTime: 10000,
      })
      // Stopped or restarted meanwhile: this graph is gone, and touching the
      // live one from here would reset its trackers mid-flight.
      if (gen !== this.gen || !this.gainNode) { try { created.stop() } catch (_) {} return }
      this.bpmAnalyzer = created
      this.bpmAnalyzerNode = created.node

      // Connect gain → bpmAnalyzer (parallel to analyser)
      this.gainNode.connect(this.bpmAnalyzerNode!)

      this.bpmAnalyzer.on('bpm', (data: any) => {
        if (data.bpm && data.bpm.length > 0) {
          const top = data.bpm[0]
          // A handful of intervals is the library starting over (it does every 10 s,
          // and after a mix): that number is not the stable one any more, and it used
          // to replace it while `libraryStable` stayed true for the rest of the night.
          if (top.count < LIBRARY_MIN_COUNT) {
            this.libraryStable = false
            this.libraryConfidence = Math.min(this.libraryConfidence, top.count / 25)
            if (this.libraryBpm > 0) return   // the last counted tempo stays on show until a new one is
          }
          this.libraryBpm = Math.round(top.tempo)
          // the library's own confidence is always 0 (v5.0.2 groupByTempo): use the interval count
          this.libraryConfidence = top.count > 20 ? 0.8 : top.count / 25
        }
      })

      // continuousAnalysis throws its peaks away every stabilizationTime: what it
      // called stable was about the audio before that
      this.bpmAnalyzer.on('analyzerReset', () => { this.libraryStable = false })

      this.bpmAnalyzer.on('bpmStable', (data: any) => {
        if (data.bpm && data.bpm.length > 0) {
          this.libraryBpm = Math.round(data.bpm[0].tempo)
          this.libraryConfidence = 1.0
          this.libraryStable = true
          console.log('[BPM] STABLE:', this.libraryBpm)
        }
      })

      this.bpmAnalyzer.on('error', (data: any) => {
        console.error('[BPM] error:', data.message)
      })

      console.log('[AudioAnalyzer] realtime-bpm-analyzer connected')
    } catch (err) {
      if (gen === this.gen) console.warn('[AudioAnalyzer] realtime-bpm-analyzer non disponibile, resta l\'ACF interno:', err)
    }
  }

  stop(): void {
    this.picks++
    this.lastGood = null
    this.halt()
  }

  /** stop() for whoever is about to open something else */
  private halt(): void {
    this.gen++
    this.userStopped = true
    this.refused = false
    clearTimeout(this.restartTimer)
    this.restartTimer = 0
    clearTimeout(this.probeTimer)
    this.probeTimer = 0
    this.probeFails = 0
    this.teardown()
  }

  /** Release everything the graph holds; says nothing about whether recovery may follow. */
  private teardown(): void {
    this.running = false
    if (this.context) this.context.onstatechange = null

    if (this.bpmAnalyzer) {
      try { this.bpmAnalyzer.stop() } catch (_) {}
      this.bpmAnalyzer = null
      this.bpmAnalyzerNode = null
    }

    this.gainNode?.disconnect()
    this.source?.disconnect()
    this.stream?.getTracks().forEach(t => t.stop())

    if (this.mediaEl) {
      this.mediaEl.pause()
      // Clearing src fires 'error' on an element still loading: that is us
      // tearing down, not a file that cannot be read.
      this.mediaEl.onerror = null
      this.mediaEl.onloadedmetadata = null
      this.mediaEl.src = ''
      this.mediaEl = null
    }
    // An object URL pins the whole file in memory until it is revoked, and a
    // set is 100 MB of wav.
    if (this.mediaUrl) { URL.revokeObjectURL(this.mediaUrl); this.mediaUrl = '' }
    this.fileName = ''
    this.activeLabel = ''
    this.sourceKind = 'device'
    if (this.context && this.context.state !== 'closed') {
      this.context.close().catch(() => {})
    }
    this.context = null
    this.analyser = null
    this.keyAnalyser = null
    this.source = null
    this.gainNode = null
    this.stream = null
    this.fileStream = null
    for (const fn of this.recordListeners) fn()
  }

  // ---- File transport ----
  // Only meaningful while a file is the source; all of it is a no-op otherwise,
  // so callers do not have to branch.

  /** 'device' or 'file' — what is feeding the analysis right now. */
  getSourceKind(): 'device' | 'file' { return this.sourceKind }
  getFileName(): string { return this.fileName }

  isPlaying(): boolean { return !!this.mediaEl && !this.mediaEl.paused }
  getDuration(): number { return this.mediaEl?.duration ?? 0 }
  getCurrentTime(): number { return this.mediaEl?.currentTime ?? 0 }
  isLooping(): boolean { return this.mediaEl?.loop ?? false }
  setLooping(on: boolean): void { if (this.mediaEl) this.mediaEl.loop = on }

  playPause(): void {
    const el = this.mediaEl
    if (!el) return
    if (el.paused) el.play().catch(err => console.warn('[AudioAnalyzer] play:', err))
    else el.pause()
  }

  /**
   * Jump to a point in seconds. The tempo estimator keeps a running history
   * that a jump invalidates — what it heard before the jump is not what plays
   * after it — so the estimate starts over.
   */
  seek(seconds: number): void {
    const el = this.mediaEl
    if (!el || !Number.isFinite(seconds)) return
    el.currentTime = Math.max(0, Math.min(el.duration || 0, seconds))
    this.resetBpm()
    this.tracker.reset()   // what was playing here is not what plays there: not even the tempo is kept
  }

  // ---- Public configuration ----

  setBpmMode(mode: BpmMode) {
    // Only on entering tap: Space, the phone and MIDI set the mode before
    // every tap(), so clearing here each time left one tap and never a tempo.
    if (mode === 'tap' && this.bpmMode !== 'tap') this.tapTimes = []
    this.bpmMode = mode
  }

  /** Stopped by the user (or never started), as opposed to lost and retrying */
  isUserStopped(): boolean { return this.userStopped }

  /** Is a MIDI clock actually ticking right now? (Offer the mode, or explain it.) */
  hasMidiClock(): boolean { return this.midiClock.read(performance.now()).running }

  /** Has one ever ticked this session? Used to point the user at the mode. */
  sawMidiClock(): boolean { return this.midiClock.seen }

  /** Is a player on the network (CDJ or Denon) beating at us right now? */
  hasProLink(): boolean { return this.proLink.read(performance.now()).running }

  /** Has one ever? */
  sawProLink(): boolean { return this.proLink.seen }

  /** The exact clock the mode follows, if the mode follows one. */
  private externalClock(): MidiClock | ProDjLinkClock | null {
    if (this.bpmMode === 'midi') return this.midiClock
    if (this.bpmMode === 'prodjlink' || this.bpmMode === 'stagelinq') return this.proLink
    return null
  }

  getBpmMode(): BpmMode { return this.bpmMode }

  /** Does the tempo come from the music or the cable, and not from the operator (manual, tap, or a clock mode with no clock yet)? */
  tempoIsMeasured(): boolean {
    if (this.bpmMode === 'auto') return true
    return (this.externalClock()?.read(performance.now()).bpm ?? 0) > 0
  }

  // Numbers from OSC, the phone and MIDI are not trusted: a NaN here would sit
  // in data.bpm and poison the PLL phase until the next reset.
  setManualBpm(bpm: number) {
    if (!Number.isFinite(bpm)) return
    this.manualBpm = Math.max(60, Math.min(300, bpm))
  }

  getManualBpm(): number { return this.manualBpm }

  /**
   * Half or double the tempo in use, as the operator's from here on. Out of range
   * nothing changes (false): cut to 60, half of 110 has nothing to do with the music.
   */
  scaleBpm(factor: number): boolean {
    const bpm = this.getEffectiveBpm() * factor
    // rounded: a detected 119.8 is a 120, and its half is the 60 the range starts from
    if (!(Math.round(bpm) >= 60 && Math.round(bpm) <= 300)) return false
    this.setBpmMode('manual')
    this.setManualBpm(bpm)
    return true
  }

  /** `now`: when it was hit, on the clock of whoever taps (a phone sends its own) */
  tap(now = performance.now()): number {
    const last = this.tapTimes[this.tapTimes.length - 1]
    // Over a second between hits is under 60 BPM, which is refused below: a pause,
    // so a new count. Averaged in, it left the tempo way off (108 on a 150).
    // Backwards by as much is another clock: a new count too.
    if (Math.abs(now - last) > 1100) this.tapTimes = []
    else if (now <= last) return 0   // overtaken on the wifi by the hit after it
    this.tapTimes.push(now)
    while (this.tapTimes.length > 1 && now - this.tapTimes[0] > 4000) {
      this.tapTimes.shift()
    }
    if (this.tapTimes.length > 16) this.tapTimes.shift()

    if (this.tapTimes.length >= 2) {
      const intervals: number[] = []
      for (let i = 1; i < this.tapTimes.length; i++) {
        intervals.push(this.tapTimes[i] - this.tapTimes[i - 1])
      }
      const avg = intervals.reduce((a, b) => a + b, 0) / intervals.length
      const bpm = 60000 / avg
      if (bpm >= 60 && bpm <= 300) {
        this.manualBpm = bpm   // decimals kept: see getEffectiveBpm
        this.snapToTap()
        return Math.round(bpm)
      }
    }
    return 0
  }

  /**
   * With no signal to lock onto, the hits are all there is to say where the beat
   * falls: the grid goes to the nearest one. A grid just short of the beat stops a
   * hair before it, so the next frame crosses it and the beat still fires.
   */
  private snapToTap(): void {
    if (this.analyser && this.running) {
      if (!this.gateOpen) this.tracker.snapToBeat()
      return
    }
    const d = this.data, pos = d.barPhase * 4, k = Math.floor(pos)
    d.barPhase = (pos - k >= 0.5 ? k + 1 - 1e-6 : k) / 4
    d.beatPhase = (d.barPhase * 4) % 1
  }

  setSensitivity(value: number) {
    // value 0..1 → multiplier 1.05..2.0 (higher sensitivity = lower multiplier)
    this.sensitivity = 1.05 + (1.0 - value) * 0.95
    this.tracker.sensitivity = this.sensitivity
    this.bandHits.sensitivity = this.sensitivity
  }

  getSensitivity(): number {
    return (2.0 - this.sensitivity) / 0.95
  }

  setInputGain(value: number) {
    if (!Number.isFinite(value)) return
    // the panel's slider runs 1..10; nothing saved or remote gets to go past it
    this.inputGain = Math.max(0, Math.min(10, value))
    if (this.gainNode) {
      this.gainNode.gain.value = this.inputGain
    }
  }

  getInputGain(): number { return this.inputGain }

  /** genre hint from AutoVJ: centers the tempo search prior */
  setTempoPrior(bpm: number) { if (Number.isFinite(bpm)) this.tracker.tempoPrior = Math.max(60, Math.min(220, bpm)) }

  getAutoBpm(): number { return this.libraryBpm }
  getBpmConfidence(): number { return this.libraryConfidence }
  isStable(): boolean { return this.libraryStable }

  /**
   * Start the estimate over (the panel's "Rileva di nuovo"). The number on show and the
   * grid are the tracker's: it forgets its window too, and goes on with the last
   * tempo until the new one is sure instead of falling on the manual one.
   */
  resetBpm(): void {
    this.tracker.reset(this.tracker.externalIsGuess ? this.tracker.bpm() : 0)
    this.libraryBpm = 0
    this.libraryConfidence = 0
    this.libraryStable = false
    if (this.bpmAnalyzer) {
      try { this.bpmAnalyzer.reset() } catch (_) {}
    }
  }

  // ---- Main update ----

  update(): AudioData {
    // A MIDI clock is worth following even with no audio device: the cable
    // carries tempo and phase, and everything beat-driven runs off those.
    if (!this.analyser || !this.running) {
      // No analysis (Stop, a device being reconnected, a card switch): the
      // levels fade out instead of freezing on the last frame — a kick stuck
      // on, or the energy pinned high, for the whole backoff is not "paused".
      const d = this.data
      // per 60 fps frame, scaled by the real frame time: the fade is as long at 30 Hz as at 144
      const nowIdle = performance.now()
      const dtMs = this.lastUpdateAt ? Math.min(100, nowIdle - this.lastUpdateAt) : 16.667
      this.lastUpdateAt = nowIdle
      const fade = Math.pow(0.9, dtMs / 16.667), hitFade = Math.pow(0.85, dtMs / 16.667)
      d.sub *= fade; d.bass *= fade; d.mid *= fade; d.high *= fade; d.presence *= fade
      d.energy *= fade
      // raw is the gated "is there music" signal: no analysis, no music
      d.bassRaw = 0; d.energyRaw = 0
      d.bassHit *= hitFade; d.midHit *= hitFade; d.highHit *= hitFade
      d.spectrum = EMPTY_SPECTRUM
      d.waveform = EMPTY_WAVEFORM
      const ext = this.externalClock()
      if (ext) {
        // a clock that stopped: its last tempo keeps the phase turning, no beats claimed
        if (!this.applyClock(ext) && d.bpm > 0) this.freeRun(d.bpm, dtMs, false)
      } else if (this.bpmMode === 'manual' || this.bpmMode === 'tap') {
        // The operator's tempo needs no input: with the card gone (or never
        // started) the beat froze, and everything beat-driven with it.
        d.bpm = this.manualBpm
        this.freeRun(this.manualBpm, dtMs, true)
      } else d.beatDetected = false
      return d
    }

    this.analyser.getByteFrequencyData(this.freqData)
    this.analyser.getByteTimeDomainData(this.waveData)

    const sr = this.context!.sampleRate
    const binCount = this.freqData.length
    const binHz = (sr / 2) / binCount

    // Frequency bands
    this.data.sub = this.bandAvg(20, 60, binHz)
    this.data.bass = this.bandAvg(60, 250, binHz)
    this.data.mid = this.bandAvg(500, 2000, binHz)
    this.data.high = this.bandAvg(4000, 8000, binHz)
    this.data.presence = this.bandAvg(8000, 20000, binHz)

    // Energy (weighted towards bass+sub for electronic music)
    let sum = 0, count = 0
    for (let i = 0; i < this.freqData.length; i++) {
      const weight = i < this.freqData.length / 4 ? 2.0 : 1.0
      sum += (this.freqData[i] / 255) * weight
      count += weight
    }
    const rawEnergy = sum / count
    const now = performance.now()

    // Adaptive normalization: track a slowly decaying peak and scale everything to it.
    // Quiet tracks don't look dead, loud ones don't sit pinned at 1.0.
    // 0.998 per 60 fps frame (half-life ~5.8 s), scaled by the real frame time.
    const dtF = this.lastUpdateAt ? Math.min(6, (now - this.lastUpdateAt) / 16.667) : 1
    this.lastUpdateAt = now
    this.peakEnergy = Math.max(rawEnergy, this.peakEnergy * Math.pow(0.998, dtF), 0.05)
    const gain = 1 / this.peakEnergy

    // Noise gate — below this the signal is room noise, not music (see gateStep).
    this.analyser.getFloatTimeDomainData(this.gateBuf)
    // Without the mean: a cheap card's DC offset is not sound, and it held the gate open on silence.
    const gateN = this.gateBuf.length
    let sq = 0, dc = 0
    for (let i = 0; i < gateN; i++) { const v = this.gateBuf[i]; sq += v * v; dc += v }
    this.gateOpen = gateStep(this.gateOpen, rawEnergy, Math.sqrt(Math.max(0, sq / gateN - (dc / gateN) ** 2)), this.inputGain)
    const gated = this.gateOpen ? 1 : 0

    this.data.bassRaw = gated * this.data.bass
    this.data.energyRaw = gated * rawEnergy
    const g = gated * gain
    this.data.sub = Math.min(1, this.data.sub * g)
    this.data.bass = Math.min(1, this.data.bass * g)
    this.data.mid = Math.min(1, this.data.mid * g)
    this.data.high = Math.min(1, this.data.high * g)
    this.data.presence = Math.min(1, this.data.presence * g)
    this.data.energy = Math.min(1, rawEnergy * g)

    // --- Beat tracking (BeatTracker: log-flux, PLL, ACF tempo) ---
    if (this.specBuf.length !== binCount) this.specBuf = new Float32Array(binCount)
    for (let i = 0; i < binCount; i++) this.specBuf[i] = this.freqData[i] / 255

    // the tracker free-runs on the best external tempo we have; its own ACF
    // estimate fills in while the library is still stabilizing
    // (a clock that stopped leaves its own last tempo to free-run on, not the
    // manual one: the phase kept turning at 128 under a deck that had sent 140)
    const clk = this.externalClock()
    const clkBpm = clk ? clk.read(now).bpm : 0
    this.tracker.externalIsGuess = this.bpmMode === 'auto'
    this.tracker.externalBpm = this.bpmMode === 'auto'
      ? (this.libraryStable ? this.libraryBpm : 0)
      : clkBpm > 0 ? clkBpm : this.manualBpm
    const bandFlux = this.bandFlux
    bandFlux[0] = bandFlux[1] = bandFlux[2] = 0
    const bt = this.tracker.update(this.specBuf, binHz, now, bandFlux, gated === 1)

    this.data.beatDetected = bt.beat
    this.data.beatPhase = bt.beatPhase
    this.data.barPhase = bt.barPhase
    // with an external clock applyClock() below sets the tempo, once
    if (!this.externalClock()) this.data.bpm = this.getEffectiveBpm()

    // Per-band hit pulses: adaptive threshold per band, decaying envelope
    const bandFluxN = this.bandFluxN
    // the bass by the width of a bin too: at 96 kHz half as many bins sit under 250 Hz
    bandFluxN[0] = bandFlux[0] / binCount * binHz / 23.4375; bandFluxN[1] = bandFlux[1] / binCount; bandFluxN[2] = bandFlux[2] / binCount
    const hits = this.bandHits.update(bandFluxN, gated, dtF)
    this.data.bassHit = hits[0]
    this.data.midHit = hits[1]
    this.data.highHit = hits[2]

    this.data.spectrum = this.freqData
    this.data.waveform = this.waveData
    this.data.binHz = binHz

    // key: chroma every frame, the 24-way correlation twice a second
    if (gated) {
      const dtKey = this.lastKeyAt ? Math.min(100, now - this.lastKeyAt) : 16
      if (this.keyAnalyser) {
        this.keyAnalyser.getByteFrequencyData(this.keyData)
        this.keyDetector.update(this.keyData, (sr / 2) / this.keyData.length, dtKey)
      } else this.keyDetector.update(this.freqData, binHz, dtKey)
      if (++this.keyFrames >= 30) { this.keyFrames = 0; this.data.key = this.keyDetector.estimate() }
    }
    this.lastKeyAt = now

    // The clock wins outright over the PLL: it is not an estimate, and pulling
    // an exact grid 35% towards whatever the hats just did can only make it
    // worse. The tracker still runs — the per-band hits above are its work.
    const ext = this.externalClock()
    if (ext) this.applyClock(ext)

    return this.data
  }

  /** No analysis to lock onto: the grid turns on the tempo alone, from where it was. */
  private freeRun(bpm: number, dtMs: number, beats: boolean): void {
    const d = this.data
    const bar = d.barPhase * 4 + (dtMs / 1000) * (bpm / 60)
    d.beatDetected = beats && Math.floor(bar) !== Math.floor(d.barPhase * 4)
    d.barPhase = (bar / 4) % 1
    d.beatPhase = bar % 1
  }

  /** Overwrite tempo and phase from the clock, when it is running (returns whether it is). */
  private applyClock(clock: MidiClock | ProDjLinkClock): boolean {
    const c = clock.read(performance.now())
    // Same rule as getEffectiveBpm, from the read we already have: a stopped
    // transport keeps the tempo it last sent.
    this.data.bpm = c.bpm > 0 ? c.bpm : this.manualBpm
    if (!c.running) {
      // Clock gone mid-set: keep the last tempo and stop claiming beats rather
      // than snapping the visuals back to whatever the microphone thinks.
      this.data.beatDetected = false
      return false
    }
    // A tempo without a position (no Start heard, ticks lost on the cable) is half
    // a clock: the tracker, already running on this tempo, knows where the beat is.
    // With no input analysed there is nothing better than the clock's own count.
    if (c.positioned === false && this.analyser && this.running) {
      clock.clearBeat()   // or it would fire stale once the position is known
      return true
    }
    this.data.beatPhase = c.beatPhase
    this.data.barPhase = c.barPhase
    this.data.beatDetected = c.beatDetected
    // This is the one caller per frame that consumes it; every other read of
    // the clock (the panel, getEffectiveBpm) is a peek.
    clock.clearBeat()
    return true
  }

  /** With its decimals: rounding is the reader's, a grid run on 140 under a 140.4 track drifts a beat every 2.5 min. */
  getEffectiveBpm(): number {
    switch (this.bpmMode) {
      case 'midi':
      case 'prodjlink':
      case 'stagelinq': {
        const c = this.externalClock()!.read(performance.now())
        // A stopped transport keeps the tempo it last sent: a DJ who hits stop
        // between tracks should not watch the visuals fall back to 128.
        return c.bpm > 0 ? c.bpm : this.manualBpm
      }
      case 'manual':
      case 'tap':
        return this.manualBpm
      case 'auto':
      default: {
        // the tempo the beat grid itself runs on (stable library and our ACF, reconciled
        // in BeatTracker.bpm()): the number on show and the grid cannot disagree.
        // Then whatever the library has so far, then the manual tempo.
        const t = this.tracker.externalIsGuess ? this.tracker.bpm() : 0
        if (t > 0) return t
        return this.libraryBpm > 0 ? this.libraryBpm : this.manualBpm
      }
    }
  }

  getData(): AudioData { return this.data }

  private bandAvg(lowHz: number, highHz: number, binHz: number): number {
    const lo = Math.max(0, Math.floor(lowHz / binHz))
    const hi = Math.min(Math.ceil(highHz / binHz), this.freqData.length - 1)
    if (hi <= lo) return 0
    let sum = 0
    for (let i = lo; i <= hi; i++) sum += this.freqData[i]
    return sum / ((hi - lo + 1) * 255)
  }
}

import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react'
import { writeJson } from '../../storage'
import { loadAudioSettings, type SavedAudioSettings } from '../../useAudioRestore'
import { pushToast } from '../Toasts/Toasts'
import { listAudioInputs, pickInput } from '../../audioDevices'
import { findExternal, isBuiltInLabel } from '../../../shared/audioInput'
import type { Engine } from '@engine/Engine'
import type { BpmMode } from '@engine/audio/AudioAnalyzer'
import type { Phase } from '@engine/AutoVJ'
import { PHASE_LABEL } from '../AutoVJ/AutoVJControl'
import { keyName } from '@engine/audio/KeyDetector'
import type { TrackChangeEvent } from '@engine/audio/TrackChange'
import { loadIdleSettings, saveIdleSettings, type IdleSettings } from '../../idle'
import { ALL_EFFECTS } from '../../catalog'
import { SliderRow } from '../SliderRow/SliderRow'
import { Panel } from '../Panel/Panel'
import { useVisibleInterval } from '../useVisibleInterval'
// one source of truth: a venue profile rewrites this very store (P2)
import { AUDIO_STORE_KEY } from '../../venues'
import { IconPause, IconPlay } from '../Icons/Icons'

interface AudioPanelProps {
  engine: Engine | null
  /** the Auto VJ's reading of the track; null when it is off */
  phase?: Phase | null
  /** 'simple': no outer Panel, one question and one button, the tuning folded */
  variant?: 'simple' | 'pro'
}

const BPM_MODES: { id: BpmMode; label: string; hint: string }[] = [
  { id: 'auto', label: 'Auto', hint: 'Rileva il BPM automaticamente dal segnale audio' },
  { id: 'tap', label: 'Tap', hint: 'Batti il tempo a mano con il pulsante TAP' },
  { id: 'manual', label: 'Manuale', hint: 'Imposta il BPM a mano' },
  { id: 'midi', label: 'MIDI', hint: 'Prende tempo e posizione nella battuta dal MIDI clock del mixer o del lettore — esatti, non stimati' },
  { id: 'prodjlink', label: 'Pro DJ Link', hint: 'Tempo e battuta dal lettore master Pioneer via rete (UDP 50000–50002): serve il computer collegato allo switch dei CDJ' },
]

/** 93.4 → "1:33". A transport with a raw seconds count is not a transport. */
function mmss(seconds: number): string {
  if (!isFinite(seconds) || seconds <= 0) return '0:00'
  const m = Math.floor(seconds / 60)
  const s = Math.floor(seconds % 60)
  return `${m}:${s.toString().padStart(2, '0')}`
}

const PHASES: Phase[] = ['break', 'build', 'groove', 'peak']

/** What went wrong with the input, and what to do about it — not the raw DOMException text. */
function audioErrorHelp(err: any, prefix: string): string {
  switch (err?.name) {
    case 'NotAllowedError': case 'SecurityError':
      return 'Accesso audio negato. Consenti il microfono a DJtoGraphikz in Impostazioni di Sistema > Privacy e sicurezza > Microfono, poi premi Riprova.'
    case 'NotFoundError': case 'OverconstrainedError':
      return 'Nessun ingresso audio trovato. Collega la scheda audio o il mixer e premi Riprova.'
    case 'NotReadableError':
      return 'L\'ingresso audio e\' occupato da un\'altra app. Chiudila (o scegli un altro dispositivo) e premi Riprova.'
    default:
      return `${prefix}: ${err?.message ?? err}. Premi Riprova.`
  }
}

const agoLabel = (ms: number) => ms < 60000 ? `${Math.max(0, Math.round(ms / 1000))} s fa` : `${Math.round(ms / 60000)} min fa`

// 64 bars a frame, each a fresh `hsl(...)` template string: ~3800 strings a
// second for a 60 px meter. One table, indexed by the byte the bar shows.
const BAR_COLORS: string[] = Array.from({ length: 256 }, (_, v) => {
  const val = v / 255
  return `hsl(${140 + val * 60}, 100%, ${40 + val * 30}%)`
})

/** the canvas cannot read var(--x): resolve the theme tokens once, so the
 *  spectrum follows the UI instead of the old neon #00ff88 */
let tokens: { bg: string; on: string; onRgb: string; dim: string } | null = null
function themeTokens() {
  if (tokens) return tokens
  const cs = getComputedStyle(document.documentElement)
  const get = (n: string, fb: string) => cs.getPropertyValue(n).trim() || fb
  const on = get('--accent', '#30D158')
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(on)
  const onRgb = m ? `${parseInt(m[1], 16)}, ${parseInt(m[2], 16)}, ${parseInt(m[3], 16)}` : '48, 209, 88'
  tokens = { bg: get('--bg0', '#000'), on, onRgb, dim: get('--text-secondary', '#AEAEB2') }
  return tokens
}

/** commit a number field on blur/Enter: typing "10" through a clamp at 3 used to snap on the "1" */
const blurOnEnter = (e: React.KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter') e.currentTarget.blur() }

function AudioPanelImpl({ engine, phase = null, variant = 'pro' }: AudioPanelProps) {
  const simple = variant === 'simple'
  const [idle, setIdle] = useState<IdleSettings>(loadIdleSettings)
  // pure updater; the write (and its listeners in App) run from an effect,
  // once per change, not twice under StrictMode
  const setIdleCfg = (patch: Partial<IdleSettings>) => setIdle(prev => ({ ...prev, ...patch }))
  const idleMounted = useRef(false)
  useEffect(() => {
    if (!idleMounted.current) { idleMounted.current = true; return }   // what was loaded needs no save
    saveIdleSettings(idle)
  }, [idle])
  // Persisted settings from the previous session — read once per mount
  const savedRef = useRef<SavedAudioSettings>(loadAudioSettings())
  const saved = savedRef.current
  /** live = ticking right now; seen = a clock arrived at some point this session */
  const [clock, setClock] = useState({ live: false, seen: false })
  const [link, setLink] = useState({ live: false, source: '', decks: '' })
  const [lastChange, setLastChange] = useState<TrackChangeEvent | null>(engine?.getLastTrackChange() ?? null)
  const [, tick] = useState(0)
  useEffect(() => {
    if (!engine) return
    setLastChange(engine.getLastTrackChange())
    const off = engine.onTrackChange(setLastChange)
    return off
  }, [engine])
  useVisibleInterval(() => tick(n => n + 1), engine ? 10000 : null)   // keeps "N min fa" honest
  /** file transport, polled with the rest of the panel */
  const [file, setFile] = useState({ name: '', playing: false, at: 0, len: 0, loop: true })
  const [dragOver, setDragOver] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [selectedDevice, setSelectedDevice] = useState<string>(saved.deviceId ?? '')
  // What is saved: the input the operator chose. The menu may show a fallback
  // (dropped card, saved id not plugged in); saving that moved the next launch onto it.
  const [preferred, setPreferred] = useState<string>(saved.deviceId ?? '')
  const [audioActive, setAudioActive] = useState(false)
  /** mirrors the analyser's "stopped by the operator": what `running` is saved from */
  const [userStopped, setUserStopped] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [bpmMode, setBpmMode] = useState<BpmMode>(saved.bpmMode ?? 'auto')

  // The network listener in main exists only while this mode is selected:
  // nothing binds UDP ports for a feature the user never turned on.
  useEffect(() => {
    const on = bpmMode === 'prodjlink'
    window.api.setProLink(on)
    if (!on) engine?.audioAnalyzer.proLink.reset()
  }, [bpmMode, engine])
  // main gave up on a port (taken, refused): the mode is selected but nothing listens
  useEffect(() => window.api.onProLinkError(m => setError(`Pro DJ Link non parte (${m}). Chiudi l'altro programma che usa la rete dei CDJ e riseleziona il modo.`)), [])
  const [manualBpm, setManualBpm] = useState(saved.manualBpm ?? 128)
  const [displayBpm, setDisplayBpm] = useState(128)
  const [sensitivity, setSensitivity] = useState(saved.sensitivity ?? 0.5)
  const [inputGain, setInputGain] = useState(saved.inputGain ?? 1.0)
  const [confidence, setConfidence] = useState(0)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const animFrameRef = useRef<number>(0)
  // The rAF chain keeps running with the closure it started with, so comparing
  // against the state variables here would compare against the values captured
  // on the first render forever. Refs are what the loop can actually see.
  const shownBpmRef = useRef(128)
  const shownConfRef = useRef(0)
  const beatFlashRef = useRef(0)
  // read inside the rAF loop, so a ref and not a closure over a stale prop
  const phaseRef = useRef<Phase | null>(phase)
  phaseRef.current = phase

  // A USB hub fires several devicechange events in a row and the answers can
  // land out of order: only the latest request may touch the state. The error
  // is cleared only by the user's own Riprova/Aggiorna — a devicechange used
  // to wipe the real reason the input was refused.
  const devicesReq = useRef(0)
  const refreshDevices = async (clearError = false) => {
    const my = ++devicesReq.current
    try {
      const audioInputs = await listAudioInputs()
      if (my !== devicesReq.current) return
      setDevices(audioInputs)
      // the saved input, unless it is the room mic and a sound card is plugged in
      if (audioInputs.length > 0) setSelectedDevice(prev => pickInput(audioInputs, prev))
      if (clearError) setError(null)
    } catch (err: any) {
      if (my !== devicesReq.current) return
      console.error('Failed to enumerate devices:', err)
      setError(audioErrorHelp(err, 'Non riesco a leggere gli ingressi audio'))
    }
  }
  const retryDevices = () => { void refreshDevices(true) }

  useEffect(() => {
    refreshDevices()
    // a card plugged in after the app is open — settled 200 ms, one refresh per burst
    const md = navigator.mediaDevices
    let t = 0
    const onChange = () => { clearTimeout(t); t = window.setTimeout(() => { void refreshDevices() }, 200) }
    md.addEventListener?.('devicechange', onChange)
    return () => { clearTimeout(t); devicesReq.current++; md.removeEventListener?.('devicechange', onChange) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Moving to a card that shows up while on the room mic (or while recovering) is
  // AudioAnalyzer's job — it listens to devicechange itself, panel mounted or not.
  // What the OS really opened (track label), and an external card we could use instead
  const [activeLabel, setActiveLabel] = useState('')
  // name of the chosen input the analyser fell back from ('' = never read), null when not on a fallback
  const [fallbackFrom, setFallbackFrom] = useState<string | null>(null)
  const externalCard = findExternal(devices)
  const onRoomMic = audioActive && !file.name && !!activeLabel && isBuiltInLabel(activeLabel) && !!externalCard

  // Push panel settings into the analyzer — needed on restore and after every
  // (re)start, since start() rebuilds the audio graph
  const applyAnalyzerSettings = () => {
    if (!engine) return
    engine.audioAnalyzer.setSensitivity(sensitivity)
    engine.audioAnalyzer.setInputGain(inputGain)
    engine.audioAnalyzer.setBpmMode(bpmMode)
    engine.audioAnalyzer.setManualBpm(manualBpm)
  }

  // Last session's settings and input are restored by App (useAudioRestore),
  // in every layout: this panel only shows what the analyser is doing.
  /** the input the analyser was last seen running on; the dropdown follows a real start, not a poll */
  const runningDeviceRef = useRef<string | undefined>(undefined)

  // Persist settings, settled 250 ms: "writes are rare" was not true of the
  // sensitivity and gain sliders, which emit one synchronous setItem per pixel
  // of a drag
  useEffect(() => {
    const t = window.setTimeout(() => {
      try {
        writeJson(AUDIO_STORE_KEY, ({
          deviceId: preferred,
          bpmMode,
          manualBpm,
          sensitivity,
          inputGain,
          // "not stopped by the operator", not "running right now": a card that
          // dropped (reconnecting, or given up on) saved false here, and the next
          // launch came up with the audio off. `audioActive` only times the write.
          running: engine ? !engine.audioAnalyzer.isUserStopped() : audioActive,
        }))
      } catch { /* private mode / quota — non-fatal */ }
    }, 250)
    return () => clearTimeout(t)
  }, [engine, preferred, bpmMode, manualBpm, sensitivity, inputGain, audioActive, userStopped])

  // Audio and BPM mode can change from outside this panel (onboarding, Space
  // hotkey) — keep local state in sync
  useVisibleInterval(() => {
      if (!engine) return
      const running = engine.audioAnalyzer.isRunning
      // a Stop from outside this panel (the phone, a hotkey) during a recovery changes nothing else the persist effect watches
      setUserStopped(engine.audioAnalyzer.isUserStopped())
      if (running !== audioActive) {
        setAudioActive(running)
        if (running) startDraw()
        else { cancelAnimationFrame(animFrameRef.current); clearSpectrum() }
      }
      // automatic recovery gave up (permission denied): say why instead of "Audio fermo"
      const fatal = engine.audioAnalyzer.lastError
      if (fatal && !engine.audioAnalyzer.isRunning) setError(prev => prev ?? audioErrorHelp({ name: fatal.split(':')[0], message: fatal.replace(/: $/, '') }, 'Errore audio'))
      const lbl = engine.audioAnalyzer.currentLabel
      setActiveLabel(prev => (prev === lbl ? prev : lbl))
      setFallbackFrom(engine.audioAnalyzer.fallbackFrom)
      // the restore in App (or Onboarding) may start on another input than the
      // saved one: the dropdown shows the device the music really comes in on
      const dev = engine.audioAnalyzer.currentDeviceId
      if (running && dev && dev !== runningDeviceRef.current) { runningDeviceRef.current = dev; setSelectedDevice(dev) }
      // a start that is not a fallback (Onboarding, restore, "Usa questo", the card over the room mic) is the choice
      if (running && dev && engine.audioAnalyzer.getSourceKind() === 'device' && engine.audioAnalyzer.fallbackFrom === null) setPreferred(dev)
      const m = engine.audioAnalyzer.getBpmMode()
      if (m !== bpmMode) setBpmMode(m)
      const mb = engine.audioAnalyzer.getManualBpm()
      if (mb !== manualBpm) setManualBpm(mb)
      // the phone sets it too: the slider and the saved settings follow
      const sv = Math.round(engine.audioAnalyzer.getSensitivity() * 100) / 100
      if (Math.abs(sv - sensitivity) > 0.005) setSensitivity(sv)
      const ck = engine.audioAnalyzer.hasMidiClock()
      const seen = engine.audioAnalyzer.sawMidiClock()
      setClock(c => (c.live === ck && c.seen === seen ? c : { live: ck, seen }))
      const pl = engine.audioAnalyzer.proLink
      const lk = { live: engine.audioAnalyzer.hasProLink(), source: pl.sourceLabel, decks: [...pl.devices].map(([n, name]) => `${name} #${n}`).join(', ') }
      setLink(l => (l.live === lk.live && l.source === lk.source && l.decks === lk.decks ? l : lk))
      // The readout is normally refreshed by the spectrum draw, which only
      // runs while audio does. A MIDI clock works with no audio at all, so
      // the number has to be kept alive from here too.
      if (ck || lk.live) {
        const b = Math.round(engine.audioAnalyzer.getEffectiveBpm())
        setDisplayBpm(d => (d === b ? d : b))
      }
      const a = engine.audioAnalyzer
      if (a.getSourceKind() === 'file') {
        // a fresh object every 500 ms re-rendered the panel even in pause
        const nf = {
          name: a.getFileName(), playing: a.isPlaying(),
          at: a.getCurrentTime(), len: a.getDuration(), loop: a.isLooping(),
        }
        setFile(f => (f.name === nf.name && f.playing === nf.playing && f.at === nf.at && f.len === nf.len && f.loop === nf.loop ? f : nf))
      } else if (file.name) {
        setFile({ name: '', playing: false, at: 0, len: 0, loop: true })
      }
  }, engine ? 500 : null)

  const loadFile = useCallback(async (f: File) => {
    if (!engine) return
    setError(null)
    try {
      await engine.audioAnalyzer.startFile(f)
      setAudioActive(true)
      startDraw()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Non riesco a leggere il file')
    }
  // startDraw is a stable closure over refs, not a dependency
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine])

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setDragOver(false)
    const f = e.dataTransfer.files?.[0]
    if (f) loadFile(f)
  }, [loadFile])

  // Detectors often lock onto half or double tempo on four-to-the-floor —
  // these snap the current BPM by the factor and hand control to manual mode
  const scaleBpm = useCallback((factor: number) => {
    if (!engine) return
    const current = engine.audioAnalyzer.getEffectiveBpm()
    const next = Math.round(Math.max(60, Math.min(300, current * factor)))
    // This leaves Auto. Neither the label nor the tooltip used to say so, and
    // the detector then stayed off for the rest of the set.
    const wasAuto = engine.audioAnalyzer.getBpmMode() === 'auto'
    engine.audioAnalyzer.setBpmMode('manual')
    engine.audioAnalyzer.setManualBpm(next)
    setBpmMode('manual')
    setManualBpm(next)
    if (wasAuto) pushToast(`BPM ${next} — rilevamento automatico disattivato`, 'bpm-manual')
  }, [engine])

  const startAudio = async () => {
    if (!engine) { setError('Engine non pronto'); return }
    try {
      setError(null)
      // The chosen input, not the one the menu sits on: after a fallback the menu
      // shows the substitute, and Stop → Start made it the choice (saved, and the
      // card that came back was never taken again). Listed: the usual pick (the room
      // mic still gives way to a card). Not plugged in: asked for anyway, the
      // analyser falls back and takes it back when it shows up.
      const id = !preferred ? selectedDevice
        : devices.some(d => d.deviceId === preferred) ? pickInput(devices, preferred) : preferred
      await engine.audioAnalyzer.start(id || undefined)
      applyAnalyzerSettings()
      setAudioActive(true)
      startDraw()
    } catch (err: any) {
      console.error('Failed to start audio:', err)
      setError(audioErrorHelp(err, 'Errore audio'))
    }
  }

  const stopAudio = () => {
    if (!engine) return
    engine.audioAnalyzer.stop()
    setAudioActive(false)
    cancelAnimationFrame(animFrameRef.current)
    clearSpectrum()
  }

  const handleBpmMode = useCallback((mode: BpmMode) => {
    if (!engine) return
    engine.audioAnalyzer.setBpmMode(mode)
    setBpmMode(mode)
  }, [engine])

  const handleManualBpm = useCallback((val: number) => {
    if (!engine) return
    const bpm = Math.max(60, Math.min(300, val))
    engine.audioAnalyzer.setManualBpm(bpm)
    setManualBpm(bpm)
  }, [engine])

  const handleTap = useCallback(() => {
    if (!engine) return
    const result = engine.audioAnalyzer.tap()
    if (result > 0) {
      setManualBpm(result)
    }
  }, [engine])

  const handleSensitivity = useCallback((val: number) => {
    if (!engine) return
    engine.audioAnalyzer.setSensitivity(val)
    setSensitivity(val)
  }, [engine])

  const handleInputGain = useCallback((val: number) => {
    if (!engine) return
    engine.audioAnalyzer.setInputGain(val)
    setInputGain(val)
  }, [engine])

  // a stopped analysis left the last frame up, bars high and 'Beat: YES'
  const clearSpectrum = () => {
    const c = canvasRef.current   // the panel may be collapsed: no canvas
    if (!c) return
    const ctx = c.getContext('2d')!
    ctx.fillStyle = themeTokens().bg
    ctx.fillRect(0, 0, c.width, c.height)
  }

  const drawSpectrum = () => {
    if (!engine) return
    // Panel collapsed: the canvas is unmounted, but the loop must survive or
    // BPM and confidence freeze on the last value once it is opened again.
    if (!canvasRef.current) { animFrameRef.current = requestAnimationFrame(drawSpectrum); return }
    const ctx = canvasRef.current.getContext('2d')!
    const w = canvasRef.current.width
    const h = canvasRef.current.height
    // getFrequencyData() re-reads the analyser into the same buffer that
    // update() already filled this frame — read the frame we have instead
    const audioData = engine.audioAnalyzer.getData()
    const data = audioData.spectrum

    const tk = themeTokens()
    ctx.fillStyle = tk.bg
    ctx.fillRect(0, 0, w, h)

    if (data) {
      const barCount = 64
      const step = Math.max(1, Math.floor(data.length / barCount))
      const barW = w / barCount

      ctx.globalAlpha = 0.45   // green text over green bars was 1.1:1 with the music loud
      for (let i = 0; i < barCount; i++) {
        const byte = data[i * step]
        const barH = byte / 255 * h
        ctx.fillStyle = BAR_COLORS[byte]
        ctx.fillRect(i * barW, h - barH, barW - 1, barH)
      }
      ctx.globalAlpha = 1

      // Beat flash overlay
      if (audioData.beatDetected) beatFlashRef.current = 1.0
      if (beatFlashRef.current > 0.05) {
        ctx.fillStyle = `rgba(${tk.onRgb}, ${beatFlashRef.current * 0.25})`
        ctx.fillRect(0, 0, w, h)
        beatFlashRef.current *= 0.85
      }

      // Update display BPM (throttle to avoid 60fps React re-renders)
      const roundedBpm = Math.round(audioData.bpm)
      const conf = engine.audioAnalyzer.getBpmConfidence()
      if (roundedBpm !== shownBpmRef.current) {
        shownBpmRef.current = roundedBpm
        setDisplayBpm(roundedBpm)
      }
      if (Math.abs(conf - shownConfRef.current) > 0.05) {
        shownConfRef.current = conf
        setConfidence(conf)
      }

      ctx.fillStyle = tk.on
      ctx.font = '11px monospace'
      ctx.fillText(`Energia: ${(audioData.energy * 100).toFixed(0)}%`, 4, 12)   // the BPM is in the title above
      ctx.textAlign = 'right'   // right-hand column hugs the edge instead of running past it
      ctx.fillText(`Bassi: ${(audioData.bass * 100).toFixed(0)}%`, w - 4, 12)
      ctx.fillText(`Beat ${audioData.beatDetected ? '●' : '–'}`, w - 4, 24)
      if (audioData.key) ctx.fillText(`Tonalità: ${keyName(audioData.key)} ${(audioData.key.confidence * 100).toFixed(0)}%`, w - 4, 36)
      ctx.textAlign = 'left'

      // the Auto VJ's phase lamps, bottom row: what the machine hears the
      // track doing — pausa / salita / groove / picco
      if (phaseRef.current) {
        let x = 4
        for (const ph of PHASES) {
          const on = ph === phaseRef.current
          ctx.fillStyle = on ? tk.on : tk.dim   // spente in grigio leggibile (era bianco al 28%, ~2.4:1)
          ctx.fillText(on ? `● ${PHASE_LABEL[ph]}` : `○ ${PHASE_LABEL[ph]}`, x, h - 5)
          x += ctx.measureText(`● ${PHASE_LABEL[ph]}`).width + 8
        }
      }
    }

    animFrameRef.current = requestAnimationFrame(drawSpectrum)
  }
  // The one entry point to the draw loop. drawSpectrum() was called directly
  // from three places, each starting a new rAF chain while animFrameRef kept
  // only the last id: a race between the 500 ms poll and startAudio, or
  // "Torna al vivo" with audio already on, left two or more chains drawing at
  // 60 fps on the UI thread, and Stop cancelled just one of them.
  const startDraw = () => {
    cancelAnimationFrame(animFrameRef.current)
    animFrameRef.current = requestAnimationFrame(drawSpectrum)
  }
  useEffect(() => () => cancelAnimationFrame(animFrameRef.current), [])

  const effectOptions = useMemo(() => ALL_EFFECTS.map(fx => <option key={fx.id} value={fx.id}>{fx.label}</option>), [])

  // The blocks, named once and laid out twice: Simple asks one question and
  // folds the rest; Pro puts the signal first and the setup in a <details>.
  const startStop = (full: boolean) => (
    <button
      className={`btn ${audioActive ? '' : 'btn-primary'}${full ? ' audio-go' : ''}`}
      onClick={audioActive ? stopAudio : startAudio}
      title={audioActive ? 'Ferma l\'analisi audio' : 'Avvia l\'analisi audio'}
      style={{ flex: 1 }}
    >
      {simple ? (audioActive ? 'Ferma ascolto' : 'Ascolta la musica') : (audioActive ? 'Ferma audio' : 'Avvia audio')}
    </button>
  )
  const refreshBtn = (
    <button className="btn" onClick={retryDevices} title="Aggiorna la lista dei dispositivi">Aggiorna</button>
  )
  const errorBlock = (
    <>
        {error && !file.name && (
          <div className="u-error u-col" style={{ gap: 'var(--s2)' }} role="alert">
            <span>{error}</span>
            <button className="btn btn-sm" onClick={async () => { await refreshDevices(true); if (!audioActive) await startAudio() }} style={{ alignSelf: 'flex-start' }}>Riprova</button>
          </div>
        )}
    </>
  )
  const statusRow = (
    <>
        {/* what is on right now, before any control */}
        <div className="u-row" style={{ minWidth: 0 }}>
          <div className={`status-dot ${audioActive ? 'on' : 'off'}`} />
          <span className="u-hint" style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            color: audioActive ? 'var(--text-primary)' : undefined }}>
            {!audioActive ? 'Audio fermo'
              : file.name ? `In ascolto: ${file.name}`
              : `In ascolto: ${activeLabel || devices.find(d => d.deviceId === selectedDevice)?.label || 'ingresso audio'}`}
          </span>
        </div>
        {onRoomMic && externalCard && (
          <div className="u-row" style={{ gap: 'var(--s2)', minWidth: 0 }}>
            <span className="u-hint" style={{ minWidth: 0, flex: 1 }}>Stai usando il microfono di sistema.</span>
            <button className="btn btn-sm" title={externalCard.label} onClick={() => {
              setSelectedDevice(externalCard.deviceId); setPreferred(externalCard.deviceId)
              engine?.audioAnalyzer.start(externalCard.deviceId).catch(err => setError(audioErrorHelp(err, 'Errore audio')))
            }}>Usa {externalCard.label.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*$/i, '')}</button>
          </div>
        )}

    </>
  )
  const fileBlock = (
          <div className="sub-card u-col" style={{ gap: 'var(--s2)' }}>
            <div className="u-row">
              <span className="cat-label" style={{ margin: 0, flex: 1, minWidth: 0,
                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                Prova a secco · {file.name}
              </span>
              <button
                className="btn btn-ghost btn-sm"
                onClick={startAudio}
                title="Chiudi il file e riprende l'ascolto dal vivo"
              >
                Torna al vivo
              </button>
            </div>
            <div className="u-row">
              <button
                className="btn btn-primary btn-sm"
                onClick={() => { engine?.audioAnalyzer.playPause(); setFile(f => ({ ...f, playing: !f.playing })) }}
                title={file.playing ? 'Pausa' : 'Riproduci'}
                style={{ width: '52px' }}
              >
                {file.playing ? <IconPause size={14} /> : <IconPlay size={14} />}
              </button>
              <input
                type="range"
                min={0} max={Math.max(1, file.len)} step={0.1}
                value={file.at}
                title="Scorri nel brano — il rilevamento del tempo riparte da capo"
                onChange={e => {
                  const t = parseFloat(e.target.value)
                  engine?.audioAnalyzer.seek(t)
                  setFile(f => ({ ...f, at: t }))
                }}
                style={{ flex: 1, minWidth: 0, '--p': `${file.len > 0 ? Math.min(100, (file.at / file.len) * 100) : 0}%` } as React.CSSProperties}
              />
              <span className="u-value" style={{ width: '74px', flexShrink: 0 }}>
                {mmss(file.at)} / {mmss(file.len)}
              </span>
            </div>
            <button
              type="button"
              aria-pressed={file.loop}
              className={`row-item${file.loop ? ' active' : ''}`}
              onClick={() => { engine?.audioAnalyzer.setLooping(!file.loop); setFile(f => ({ ...f, loop: !f.loop })) }}
              title="Ricomincia da capo alla fine del brano"
            >
              <div className={`toggle${file.loop ? ' active' : ''}`} />
              <span className="row-title">Ripeti</span>
            </button>
          </div>
  )
  const deviceSelect = (
        <div>
          <div className="label">{simple ? 'Da dove arriva la musica?' : `Dispositivo (${devices.length} trovati)`}</div>
          <select
            value={selectedDevice}
            onChange={e => {
              const id = e.target.value
              const was = { selected: selectedDevice, preferred }
              setSelectedDevice(id); setPreferred(id)
              // with the audio on, the menu said B while the analysis stayed on A
              if (audioActive) engine?.audioAnalyzer.start(id).catch(err => {
                setError(audioErrorHelp(err, 'Errore audio'))
                // the analyser went back to the input that was playing: the menu and the saved choice follow it
                setSelectedDevice(engine.audioAnalyzer.currentDeviceId ?? was.selected); setPreferred(was.preferred)
              })
            }}
            title="Sorgente audio da analizzare"
            style={{ width: '100%' }}
          >
            {devices.length === 0 && (
              <option value="">Nessun dispositivo audio</option>
            )}
            {devices.map(d => (
              <option key={d.deviceId} value={d.deviceId}>
                {d.label || `Ingresso audio ${d.deviceId.slice(0, 8)}`}
              </option>
            ))}
          </select>
          {/* The menu already sits on the fallback input: picking it again fires no change,
              and Stop/Start was the only way to say "yes, this one" */}
          {fallbackFrom !== null && (
            <div className="u-row" style={{ gap: 'var(--s2)', minWidth: 0, marginTop: 'var(--s2)' }}>
              <span className="u-hint" style={{ minWidth: 0, flex: 1 }}>
                {fallbackFrom ? `Ripiego: «${fallbackFrom}» non è disponibile.` : 'Ripiego: l’ingresso scelto non è disponibile.'}
              </span>
              <button
                className="btn btn-sm"
                title="Conferma l’ingresso in uso come quello scelto: l’avviso si chiude e l’app non torna più da sola a quello perso"
                onClick={() => { engine?.audioAnalyzer.acceptInput(); setFallbackFrom(null) }}
              >Usa questo</button>
            </div>
          )}
        </div>
  )
  const fileButtons = (
    <>
        <button
          className={simple ? 'btn btn-ghost' : 'btn btn-sm'}
          onClick={() => fileInputRef.current?.click()}
          title="Analizza un mp3 o un wav al posto dell'ingresso: la prova a secco di beat, BPM e reattività senza serata"
        >
          {simple ? 'Niente mixer? Prova con un brano…' : 'Prova a secco con un file…'}
        </button>
        <div className="u-hint">Oppure trascina qui un brano.</div>
        <input
          ref={fileInputRef}
          type="file"
          accept="audio/*"
          hidden
          onChange={e => { const f = e.target.files?.[0]; if (f) loadFile(f); e.target.value = '' }}
        />
    </>
  )
  const gainBlock = (
    <>
        {/* Input Gain — amplify weak mic signals */}
        {audioActive && (
          <div>
            <SliderRow
              label="Gain ingresso" suffix="x"
              value={inputGain} min={1} max={10} step={0.5}
              title="Amplifica i segnali deboli (es. microfono lontano)"
              onChange={handleInputGain}
            />
          </div>
        )}

    </>
  )
  const spectrum = (
    <>
        {/* Spectrum visualizer */}
        <canvas
          ref={canvasRef}
          width={270}
          height={60}
          style={{
            width: '100%',
            height: '60px',
            borderRadius: '4px',
            background: 'var(--bg-primary)'
          }}
        />

    </>
  )
  const sensBlock = (
    <>
        {/* Beat Sensitivity */}
        <SliderRow
          label="Sensibilità beat" percent
          labelTitle="Da poco sensibile (solo colpi netti) a molto sensibile (scatta facilmente)"
          title="Quanto facilmente scatta il rilevamento del beat"
          value={sensitivity} min={0} max={1} step={0.05}
          onChange={handleSensitivity}
        />

    </>
  )
  const bpmBlock = (
    <>
        {/* BPM Section */}
        <div>
          <div className="cat-label" style={{ display: 'flex', alignItems: 'baseline', gap: '4px' }}>
            BPM
            <span style={{
              marginLeft: '8px',
              fontSize: '14px',
              fontWeight: 700,
              color: 'var(--text-primary)',
              fontFamily: 'var(--font-mono)',
            }}>
              {bpmMode === 'manual' || bpmMode === 'tap' ? manualBpm : (audioActive || clock.seen || link.live) ? displayBpm : '—'}
            </span>
            {bpmMode === 'auto' && audioActive && confidence > 0 && (
              <span className="u-hint" style={{
                marginLeft: '6px',
                color: confidence > 0.5 ? 'var(--accent)' : 'var(--text-muted)',
              }}>
                {confidence > 0.5 ? 'agganciato' : 'rilevo…'}
              </span>
            )}
            <span style={{ flex: 1 }} />
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => scaleBpm(0.5)}
              title="Dimezza il BPM e passa a manuale — il rilevamento automatico si ferma"
             aria-label="Dimezza il BPM e passa a manuale">
              ×½
            </button>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => scaleBpm(2)}
              title="Raddoppia il BPM e passa a manuale — il rilevamento automatico si ferma"
             aria-label="Raddoppia il BPM e passa a manuale">
              ×2
            </button>
          </div>

          {/* Mode selector */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginBottom: '6px' }}>
            {BPM_MODES.map(mode => (
              <button
                key={mode.id}
                aria-pressed={bpmMode === mode.id}
                className={`pill${bpmMode === mode.id ? ' active' : ''}`}
                title={mode.hint}
                onClick={() => handleBpmMode(mode.id)}
              >
                {mode.label}
              </button>
            ))}
          </div>

          {/* What the clock is actually doing — the mode is useless without it */}
          {bpmMode === 'midi' && (
            <div className="u-hint" style={{ marginBottom: '4px' }}>
              {clock.live
                ? 'MIDI clock agganciato — tempo e posizione nella battuta arrivano dal cavo'
                : clock.seen
                  ? 'Clock fermo — tengo l\'ultimo tempo ricevuto'
                  : 'Nessun clock ricevuto: attiva l\'invio del MIDI clock sul mixer o sul lettore'}
            </div>
          )}
          {bpmMode === 'prodjlink' && (
            <div className="u-hint" style={{ marginBottom: '4px' }}>
              {link.live
                ? `Agganciato a ${link.source} — tempo e battuta arrivano dalla rete`
                : link.decks
                  ? `Lettori in rete: ${link.decks} — nessun beat (lettore fermo?)`
                  : 'Nessun lettore visto: collega il computer allo switch dei CDJ, stessa rete dei lettori'}
            </div>
          )}
          <div className="u-hint" style={{ marginBottom: '4px' }} title="Quando il rilevatore ha sentito passare a un altro brano: dal lettore (Pro DJ Link) o dall'audio (tempo, tonalità, drop dopo una pausa)">
            Ultimo cambio canzone: {lastChange ? `${agoLabel(performance.now() - lastChange.at)} (${lastChange.reason})` : '—'}
          </div>
          {bpmMode !== 'midi' && clock.seen && (
            <div className="u-hint" style={{ marginBottom: '4px' }}>
              Arriva un MIDI clock: con <strong>MIDI</strong> il tempo è esatto invece che stimato.
            </div>
          )}

          {/* Tap button */}
          {bpmMode === 'tap' && (
            <button
              className="btn btn-primary"
              onClick={handleTap}
              title="Batti il tempo: un click per ogni beat"
              style={{
                width: '100%',
                padding: '12px',
                fontSize: '14px',
                fontWeight: 700,
                marginBottom: '4px',
              }}
            >
              TAP ({manualBpm} BPM)
            </button>
          )}

          {/* Manual BPM input */}
          {bpmMode === 'manual' && (
            <div className="u-row">
              <button
                className="btn btn-secondary"
                onClick={() => handleManualBpm(manualBpm - 1)}
                title="Diminuisci il BPM di 1"
                style={{ padding: '4px 10px', fontSize: '14px', fontWeight: 700 }}
               aria-label="Diminuisci il BPM di 1">
                -
              </button>
              {/* committed on blur/Enter: per keystroke, "1" of "128" sent 60 and an
                  empty field sent 128 to the engine, mid-set */}
              <input
                type="number"
                min={60} max={300}
                key={manualBpm}
                defaultValue={manualBpm}
                title="BPM manuale (60-300)"
                onBlur={e => { const n = parseInt(e.target.value); if (n >= 60 && n <= 300) handleManualBpm(n) }}
                onKeyDown={blurOnEnter}
                style={{
                  flex: 1,
                  minWidth: 0,
                  fontSize: '14px',
                  fontWeight: 700,
                  textAlign: 'center',
                  fontFamily: 'var(--font-mono)',
                }}
              />
              <button
                className="btn btn-secondary"
                onClick={() => handleManualBpm(manualBpm + 1)}
                title="Aumenta il BPM di 1"
                style={{ padding: '4px 10px', fontSize: '14px', fontWeight: 700 }}
               aria-label="Aumenta il BPM di 1">
                +
              </button>
            </div>
          )}

          {/* Auto mode info + reset */}
          {bpmMode === 'auto' && (
            <div className="u-row">
              <div className="u-hint" style={{ flex: 1 }}>
                {!audioActive ? 'Avvia l\'audio per rilevare il BPM' : null}
              </div>
              {audioActive && (
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => engine?.audioAnalyzer.resetBpm()}
                  title="Rileva di nuovo il BPM (usa al cambio traccia)"
                >
                  Rileva di nuovo
                </button>
              )}
            </div>
          )}
        </div>

    </>
  )
  const idleBlock = (
    <>
        {/* S5: what the wall does when the music stops and the Auto VJ is off */}
        {/* not a .slider-row: its labels are a fixed 74px each, and four of them
            plus a number field and a select do not fit a 260px column */}
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 'var(--s2)', minWidth: 0 }} title="Con l'Auto VJ spento: dopo questi secondi senza musica l'uscita sfuma su questo effetto, e torna da sola quando la musica riparte">
          <label className="check-row" style={{ minHeight: 28 }}>
            <input type="checkbox" checked={idle.enabled} onChange={e => setIdleCfg({ enabled: e.target.checked })} />
            <span className="label">Se silenzio per</span>
          </label>
          <input type="number" min={3} max={120} key={idle.seconds} defaultValue={idle.seconds} style={{ width: 48 }}
            onBlur={e => setIdleCfg({ seconds: Math.max(3, Math.min(120, +e.target.value | 0)) })}
            onKeyDown={blurOnEnter} aria-label="Secondi di silenzio" />
          <span className="label">s →</span>
          <select style={{ flex: '1 1 90px', minWidth: 0 }} value={idle.effect} onChange={e => setIdleCfg({ effect: e.target.value as IdleSettings['effect'] })} aria-label="Effetto durante il silenzio">
            {effectOptions}
          </select>
          <span className="u-hint" style={{ flexBasis: '100%' }}>Solo con Auto VJ e scaletta spenti</span>
        </div>
    </>
  )
  const dropProps = {
    className: `u-col${dragOver ? ' drag-over' : ''}`,
    onDragOver: (e: React.DragEvent) => { e.preventDefault(); setDragOver(true) },
    onDragLeave: () => setDragOver(false),
    onDrop,
  }

  if (simple) {
    return (
      <div {...dropProps}>
        {errorBlock}
        {statusRow}
        {file.name ? fileBlock : (
          <>
            {deviceSelect}
            {startStop(true)}
            {fileButtons}
          </>
        )}
        {spectrum}
        <Panel id="audio-tuning" title="Regolazioni audio" defaultCollapsed>
          <div className="u-col">
            {gainBlock}
            {sensBlock}
            {bpmBlock}
            {idleBlock}
            {refreshBtn}
          </div>
        </Panel>
      </div>
    )
  }

  return (
    <Panel id="audio" title="Ingresso audio">
      <div {...dropProps}>
        {errorBlock}
        {statusRow}
        {!file.name && startStop(true)}
        {spectrum}
        {sensBlock}
        {gainBlock}
        {bpmBlock}
        {file.name ? fileBlock : (
          /* open while the input is off; closes by itself once the music runs, then it is the user's */
          <details className="audio-fold" open={!audioActive || undefined}>
            <summary>Ingresso e prova a secco</summary>
            <div className="u-col">
              {deviceSelect}
              {refreshBtn}
              {fileButtons}
            </div>
          </details>
        )}
        <details className="audio-fold">
          <summary>Fine musica</summary>
          {idleBlock}
        </details>
      </div>
    </Panel>
  )
}

/** Memoised: App re-renders on every slider tick and remote command; this panel depends on the engine and the phase only. */
export const AudioPanel = React.memo(AudioPanelImpl)

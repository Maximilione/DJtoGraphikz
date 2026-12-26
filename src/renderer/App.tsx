import './styles/features.css'
import { withoutSentFrames } from '@engine/videoDeck'
import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react'
import { AudioPanel } from './components/AudioPanel/AudioPanel'
import { Splitter, resetSize } from './components/Splitter/Splitter'
import { Toasts, pushToast } from './components/Toasts/Toasts'
import { RecTime } from './components/RecTime/RecTime'
import { useVisibleInterval } from './components/useVisibleInterval'
import { encodeGif, gifTiming, barsSeconds } from './gifEncoder'
import { EffectPanel } from './components/EffectPanel/EffectPanel'
import { AutoVJPanel } from './components/AutoVJPanel/AutoVJPanel'
import { OverlayPanel } from './components/OverlayPanel/OverlayPanel'
import { PresetPanel } from './components/PresetPanel/PresetPanel'
import { seqCommand } from './components/PresetPanel/seqRemote'
import { useSequencePlayer, readStepImage } from './components/PresetPanel/useSequencePlayer'
import type { Sequence } from './components/PresetPanel/sequences'
import { ShaderEditor } from './components/ShaderEditor/ShaderEditor'
import { DeckPanel } from './components/DeckPanel/DeckPanel'
import { SimplePanel } from './components/SimplePanel/SimplePanel'
import { SimpleDeck, type SimpleTab } from './components/SimplePanel/SimpleDeck'
import { demoOffered, flowState, type SimpleFlow } from './simpleFlow'
import { useDemoTrack } from './useDemoTrack'
import { seedFactoryLooks } from './factoryLooks'
import { LookBank } from './components/LookBank/LookBank'
import { MidiPanel } from './components/MidiPanel/MidiPanel'
import { MappingPanel } from './components/MappingPanel/MappingPanel'
import { CameraPanel, ImpactPanel } from './components/CameraPanel/CameraPanel'
import { DmxPanel } from './components/DmxPanel/DmxPanel'
import { VenuePanel } from './components/VenuePanel/VenuePanel'
import { OutputsPanel, useOutputs } from './components/OutputsPanel/OutputsPanel'
import { FlashLimitBadge, flashLimitText } from './components/FlashLimitBadge'
import { Onboarding, type OnboardingResult } from './components/Onboarding/Onboarding'
import { RemoteModal } from './components/RemoteModal/RemoteModal'
import { Soundcheck } from './components/Soundcheck/Soundcheck'
import { HelpMenu } from './components/Help/HelpMenu'
import { CheatSheet } from './components/Help/CheatSheet'
import { FlashNotice } from './components/Help/FlashNotice'
import { FLASH_NOTICE_KEY, flashNoticeDue } from './components/Help/noticeRule'
import { QuickGuide } from './components/Help/QuickGuide'
import { IconCamera, IconRecord, IconStop, IconPhone, IconFullscreen, IconHelp, IconLogo, IconMonitor, IconMonitorOff, IconChevronDown, IconChevronUp, IconNext, IconPrev, IconWarning } from './components/Icons/Icons'
import { Engine, BLEND_MODES, type EffectId, type PostId, type EngineState, type TransitionType, type Preset } from '@engine/Engine'
import { AutoVJ, GENRE_CONFIGS, type Genre, type Phase } from '@engine/AutoVJ'
import { MINE_NOT_EXCLUDED, PHASE_LABEL, type VJStatus } from './components/AutoVJ/AutoVJControl'
import { getVjPrefs, onVjPrefs, paceLabel, pickGenre, proposedGenre, setExcluded, setKeepColors, setPace, useVjPrefs } from './vjPrefs'
import { ALL_EFFECTS, GENRES, POST_CATEGORIES, TRANSITIONS, effectLabel, postLabel } from './catalog'
import { SOURCE_META } from './components/ParamControls/ParamControls'
import { allThumbs, onThumbs } from './fxThumbs'
import { getFavs, setPickContext } from './fxPicks'
import { allPalettes, cycleFollower, onPalettes } from './palettes'
import { addFromPhone, phoneLibrary } from './phoneOverlays'
import { overlayRules } from './overlayRules'
import { describeWall, startOverlayKeep } from './overlayKeep'
import { remoteHoldKey, sanitizeCmd, stepPalette, type Known } from './phoneCmd'
import { isfLibrary, onIsfLibrary, refreshIsfLibrary } from './isfLibrary'
import { applyScene, sceneLabel } from './vjScene'
import { VjClips, type ClipDeck, type ClipMove } from './vjClips'
import { AUDIO_SOURCES } from '@engine/EffectParams'
import { loadUserScenes, saveUserScenes, sceneFromLook, userScenesByGenre, getOnlyMine, setOnlyMine, USER_SCENES_EVENT } from './userScenes'
import { useAudioRestore, loadAudioSettings } from './useAudioRestore'
import { audioErrorHelp, listAudioInputs, savedInput } from './audioDevices'
import { isBuiltInLabel } from '../shared/audioInput'
import { selectGivesBack, shouldIgnoreHotkey } from './hotkeys'
import { momentary, intensityHit, intensityRelease, postUndo } from './momentary'
import { IdleWatch, loadIdleSettings, onIdleSettings } from './idle'
import { runSweep } from './sweep'
import { RecordTap } from '@engine/audio/RecordTap'
import { NO_MUSIC, useRecording } from './useRecording'
import { useTestCard } from './useTestCard'
import { dropMp4, recordExt, recordOptions, recordedBlob, withRecordType } from './recording'
import { ReelBuffer, cropRect, reelFileName, loadReelSettings, onReelSettings, CHUNK_MS, DROP_DELAY_MS, REEL_FPS, type ReelLap, type ReelSettings } from './reel'
import { getLook, SAVE_LOOK_EVENT } from './looks'
import { sessionImages, sessionDrive, missingImages, parseResume, takeResume, saveResume, diedBefore, lookOf, type LookBefore, type PendingImages } from './sessionResume'
import { dailyBackup } from './backup'
import { readJson, writeJson, writeJsonText, writeString, readString } from './storage'
import { midi } from './midi'
import { gamepad } from './gamepad'
import { PanelBoundary } from './components/PanelBoundary/PanelBoundary'
import { saveBlob, stampedName } from './download'
import { useDmxOutput, notifyDmxConfigChanged } from './useDmxOutput'
import { magicMap, pickEffect } from './autoMapping'
import { AUDIO_STORE_KEY, DMX_STORE_KEY, parseRes, type Venue } from './venues'
import { compositionSize, migrateKeystone, type OutputCfg } from './outputs'

type UIMode = 'simple' | 'pro' | 'live'
type WallState = 'air' | 'black' | 'frozen' | 'off'
// A healthy wall carries no tag: only the states that need the operator's eye are named.
const WALL_LABEL: Record<Exclude<WallState, 'air'>, string> = { black: 'BLACK', frozen: 'FREEZE', off: 'ANTEPRIMA' }
const MODE_KEY = 'djtographikz-ui-mode'
/** A running input silent for this long is a fault to point at (Pro, Live); shorter is a breakdown or a mix. */
const SILENT_INPUT_MS = 15_000
const ONBOARDED_KEY = 'djtographikz-onboarded'
const SETTINGS_KEY = 'djtographikz-settings'
const PREVIEW_COMPACT_KEY = 'djtographikz-preview-compact-v2'
const BEATFLASH_KEY = 'djtographikz-beatflash'

// Hotkey maps: 1-0 = ten fixed effects (the first ten of the old panel order:
// regrouping the catalog must not move muscle memory), QWER = common post toggles
const HOTKEY_EFFECTS: EffectId[] = ['tunnel', 'kaleidoscope', 'voronoi', 'sacred', 'mandala', 'hexagons', 'rings', 'moire', 'neonpoly', 'truchet']
const HOTKEY_POSTS: Record<string, PostId> = { q: 'bloom', w: 'feedback', e: 'chromatic', r: 'rgb-split' }

// Catalog for the phone remote: derived from the one catalog, never re-typed.
// The Record type still makes tsc fail here if a PostId is added or removed.
const REMOTE_POSTS: { id: PostId; label: string }[] =
  POST_CATEGORIES.flatMap(c => c.effects.map(fx => ({ id: fx.id, label: fx.label })))
const TRANSITION_TYPES: Record<TransitionType, true> = {
  crossfade: true, 'wipe-left': true, 'wipe-down': true, radial: true, dissolve: true,
}

// What a remote command may name; anything else is dropped before the engine
// ponytail: a lost release ends here, not at the end of the set; a phone still holding renews it (holdAlive)
const REMOTE_HOLD_MAX_MS = 60_000
const remoteHolds = new Map<string, ReturnType<typeof setTimeout>>()

const KNOWN: Known = {
  effects: new Set(ALL_EFFECTS.map(fx => fx.id)),
  posts: new Set(REMOTE_POSTS.map(p => p.id)),
  transitions: new Set(Object.keys(TRANSITION_TYPES)),
  blendModes: new Set(BLEND_MODES),
  genres: new Set(Object.keys(GENRE_CONFIGS)),
  sources: new Set(AUDIO_SOURCES),
}

// What was running when this window crashed, read when the page loads: an
// effect would read it twice under StrictMode. Never under the release gate.
const selfTest = Object.entries(window.api ?? {}).some(([k, v]) => k.startsWith('selfTest') && !!v)
let resumeRaw = selfTest ? null : takeResume()
const crashed = !selfTest && diedBefore()
const flashNoticeAtStart = flashNoticeDue(readString(FLASH_NOTICE_KEY), selfTest, resumeRaw !== null)
/** A console that dies again before this did not come back well: that crash resumes nothing */
const RESUME_AFTER_MS = 60_000

// Short Italian verb for external-command toasts (U1.4)
function cmdToastLabel(type: string, v: any): string {
  switch (type) {
    case 'effect': return `Effetto ${effectLabel(v)}`
    case 'post': return `Post ${postLabel(v)}`
    case 'postClear': return 'Post FX rimossi'
    case 'palette': return 'Palette'
    case 'crossfade': return `Crossfade ${Math.round(v * 100)}%`
    case 'deckB': return `Deck B ${effectLabel(v)}`
    case 'brightness': return `Master ${Math.round(v * 100)}%`
    case 'blackout': return v ? 'Blackout ON' : 'Blackout OFF'
    case 'freeze': return v ? 'Freeze ON' : 'Freeze OFF'
    case 'autovj': return v === '__toggle__' ? 'AutoVJ' : v ? 'AutoVJ ON' : 'AutoVJ OFF'
    case 'genre': return `Genere ${GENRES.find(g => g.id === v)?.label ?? v}`
    case 'motionBlur': return `Motion blur ${Math.round(v * 100)}%`
    case 'look': return `Look ${Number(v) + 1}`
    case 'seqStart': return `Scaletta ${Number(v) + 1}`
    case 'seqNext': return 'Scaletta avanti'
    case 'seqPrev': return 'Scaletta indietro'
    case 'seqStop': return 'Scaletta stop'
    case 'tap': return 'Tap BPM'
    case 'panic': return 'PANIC'
    case 'panicUndo': return 'PANIC annullato'
    case 'paletteStep': return 'Palette ' + (v > 0 ? 'avanti' : 'indietro')
    case 'bpmMode': return `BPM ${v}`
    case 'bpmScale': return v < 1 ? 'BPM x1/2' : 'BPM x2'
    case 'bpmSet': return `BPM ${Math.round(v)}`
    case 'videoDeck': return 'Video deck'
    case 'cycle': return 'Cicla palette'
    case 'overlay': return 'Overlay'
    case 'overlayText': return `Scritta «${v.text}»`
    case 'overlayLibrary': return `Logo ${v}`
    case 'overlayRemove': return 'Tolto'
    case 'shader': return `Shader ${v}`
    case 'onlyMine': return v ? 'Solo mie scene ON' : 'Solo mie scene OFF'
    case 'saveScene': return 'Scena salvata'
    case 'beatRoll': return v ? `Beat-roll 1/${v}` : 'Beat-roll spento'
    case 'intensityHit': return 'Intensità'
    case 'vjNext': return 'Prossima scena'
    case 'vjInclude': return `${effectLabel(v)} torna nell'Auto VJ`
    case 'keepColors': return v ? 'Colori fissi' : 'Colori dell\'Auto VJ'
    case 'vjPace': return `Cambi: ${paceLabel(v).toLowerCase()}`
    case 'vjHold': return v === '__toggle__' ? 'Tieni scena' : v ? 'Tieni scena ON' : 'Tieni scena OFF'
    case 'magicMap': return 'Magic Mapping'
    case 'transitionBeatSync': return v ? 'Transizione a tempo ON' : 'Transizione a tempo OFF'
    case 'colorSpeed': return 'Velocità cambio colore'
    case 'impact': return 'Impatto'
    case 'sensitivity': return `Sensibilità audio ${Math.round(v * 100)}%`
    default: return type
  }
}

function loadSettings(): Partial<EngineState> | null {
  try {
    const raw = readString(SETTINGS_KEY)
    return raw ? JSON.parse(raw) : null
  } catch { return null }
}

// Commands that change nothing the phone's "ext" block shows (BPM mode,
// scenes, overlays): a slider stream from the phone or a MIDI knob used to
// rebuild and stringify it after every one of them, up to 60 times a second.
// The 1 s tick stays as the safety net.
const EXT_STABLE = new Set([
  'param', 'paramMap', 'postAmount', 'postMove', 'grade', 'motionBlur', 'intensity', 'lineBoost',
  'presence', 'camera', 'blendMode', 'maskSoft', 'brightness', 'crossfade', 'palette', 'transitionDuration',
  'colorSpeed', 'impact', 'transitionBeatSync',
])

/**
 * The FPS counter as a leaf. Its setState used to live in App, so the whole
 * tree — every panel, none of them memoised — re-rendered once a second on
 * the thread that paints the preview. The engine already calls its frame
 * listeners once per rendered frame, so it counts those: one chain, and the
 * number means what it says.
 */
function FpsLabel({ engine }: { engine: Engine | null }) {
  const [fps, setFps] = useState(0)
  useEffect(() => {
    if (!engine) return
    let frames = 0
    let lastTime = performance.now()
    return engine.onAudioFrame(() => {
      frames++
      const now = performance.now()
      if (now - lastTime < 1000) return
      setFps(frames)
      frames = 0
      lastTime = now
    })
  }, [engine])
  // a healthy number has no colour: the colour is for when something is wrong
  const color = fps > 55 ? 'var(--text-muted)' : fps > 30 ? 'var(--warning)' : 'var(--danger)'
  return <span style={{ color }}>{fps} FPS</span>
}

export function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [engine, setEngine] = useState<Engine | null>(null)
  const seqPlayer = useSequencePlayer(engine)
  // a playlist drives the wall on purpose: the idle fade must not take it over
  const seqPlayingRef = useRef(false); seqPlayingRef.current = seqPlayer.playing
  const engineRef = React.useRef<Engine | null>(null)
  engineRef.current = engine
  const [bpm, setBpm] = useState(0)
  /** Intensity macro, 0..1 — one fader instead of five sliders, key I */
  const [intensity, setIntensity] = useState(0)
  /** Beat-roll division latched by , . / — 0 = off. Mirrors engine.getBeatRoll() for the bottom bar. */
  const [beatRoll, setBeatRollUi] = useState(0)
  /**
   * The outputs of the show. The projector is outputs[0]: the toolbar edits
   * that one, the Uscite panel edits them all, and both go through the same
   * store — two doors onto one truth was how the display picker came to forget
   * what it had been told.
   */
  const [outputs, setOutputs] = useOutputs()
  const primaryOut = outputs[0]
  const [testCard, setTestCard] = useTestCard(outputs, selfTest)
  /** Which output the Mapping panel is aligning; the preview shows its corners. */
  const [mappingOut, setMappingOut] = useState(0)
  // removing an output leaves the choice past the end of the list
  const mappingSel = Math.min(mappingOut, outputs.length - 1)
  const outputRes = `${primaryOut.width}x${primaryOut.height}`
  /** The preview shows the whole scene, also when the projector takes a part of it. */
  const sceneSize = compositionSize(primaryOut)
  const [brightness, setBrightness] = useState(1)
  // Last master the room actually saw: Ripristina goes back there, not to 100%.
  // Only once it has settled for a second: the steps of a pull down to zero are not a level to go back to.
  const lastMasterRef = useRef(1)
  useEffect(() => {
    if (brightness < 0.05) return
    const t = setTimeout(() => { lastMasterRef.current = brightness }, 1000)
    return () => clearTimeout(t)
  }, [brightness])
  const [blackout, setBlackout] = useState(false)
  const [frozen, setFrozen] = useState(false)
  // Mirrors for the hotkeys: they read and write these synchronously in the
  // keydown, instead of inside a setState updater that React runs later (and
  // twice under StrictMode, registering the momentary release twice).
  const blackoutRef = useRef(blackout); blackoutRef.current = blackout
  const frozenRef = useRef(frozen); frozenRef.current = frozen
  const intensityRef = useRef(intensity); intensityRef.current = intensity
  const brightnessRef = useRef(brightness); brightnessRef.current = brightness

  // UI mode + onboarding
  const [mode, setMode] = useState<UIMode>(() => {
    // a stale or hand-edited value used to go straight into the layout
    const saved = window.api?.selfTestMode || readString(MODE_KEY)
    return saved === 'pro' || saved === 'live' || saved === 'simple' ? saved : 'simple'
  })
  const [showRemote, setShowRemote] = useState(false)
  const [showSoundcheck, setShowSoundcheck] = useState(false)
  // No wizard: Simple mode is the path (1 Musica, 2 Stile, 3 Via) and the
  // first picture is the app itself. The factory looks are seeded here, before
  // LookBank mounts and reads the bank. The old wizard stays in the help menu.
  const [showOnboarding, setShowOnboarding] = useState(() => {
    if (!readString(ONBOARDED_KEY)) { seedFactoryLooks(); writeString(ONBOARDED_KEY, '1') }
    return false
  })
  /** the Look Bank slot recalled last, by click, key, pad, phone or OSC (-1: none) */
  const [lastLook, setLastLook] = useState(-1)
  const lastLookRef = useRef(lastLook); lastLookRef.current = lastLook
  /** which tab is open under the preview in Simple */
  const [simpleTab, setSimpleTab] = useState<SimpleTab>('look')
  // Simple's "ti sento": the frame listener below stamps a ref whenever there
  // is signal; this reads it at 2 Hz and changes state only when the word changes.
  const lastSoundRef = useRef(-Infinity)
  const [flow, setFlow] = useState<SimpleFlow>('fermo')
  /** music came in from a real input at least once in this session: no demo track any more */
  const heardInputRef = useRef(false)
  const [heardInput, setHeardInput] = useState(false)
  /** the input is running and has been silent for SILENT_INPUT_MS: the banner outside Simple */
  const [silentInput, setSilentInput] = useState(false)
  const [, setLogoOnBlack] = useState(false)
  const runningSinceRef = useRef(-1)

  // U2.1/U2.2 — menu aiuto + overlay scorciatoie/guida
  const [showHelpMenu, setShowHelpMenu] = useState(false)
  const [showCheatSheet, setShowCheatSheet] = useState(false)
  const [showQuickGuide, setShowQuickGuide] = useState(false)
  /** the flashing-lights notice: at start it has to be accepted, from the help menu it is only read */
  const [flashNotice, setFlashNotice] = useState<'start' | 'help' | null>(flashNoticeAtStart ? 'start' : null)

  // Preview riducibile: compatta la striscia video, i pannelli prendono spazio
  const [previewCompact, setPreviewCompact] = React.useState(() => readString(PREVIEW_COMPACT_KEY) !== '0')
  const togglePreviewCompact = React.useCallback(() => {
    // espandi/riduci decide di nuovo l'altezza: vale piu' di un trascinamento vecchio
    resetSize('--h-stage')
    setPreviewCompact(c => {
      writeString(PREVIEW_COMPACT_KEY, c ? '0' : '1')
      return !c
    })
  }, [])

  // U4.2 — flash del bordo preview sul beat (opt-in, persistito)
  const [beatFlash, setBeatFlash] = useState(() => readString(BEATFLASH_KEY) === '1')
  const beatFlashRef = useRef<HTMLDivElement>(null)

  // AutoVJ lives here so Simple and Pro views share one instance. Lazy: the
  // argument of useRef is evaluated on every render, so `useRef(new AutoVJ())`
  // built one per render and threw it away.
  const vjRef = useRef<AutoVJ>(null!)
  // the look the idle-on-silence faded away from; a ref so toggleVJ can drop it too
  const idleBeforeRef = useRef<LookBefore | null>(null)
  /** A1: Intensity and push as the user left them when the Auto VJ took over; put back when it lets go */
  const preDriveRef = useRef<{ intensity: number; push: number } | null>(null)
  if (!vjRef.current) {
    vjRef.current = new AutoVJ()
    // Only AutoVJPanel handed the user scenes over, and it mounts in Pro only:
    // an app started in Simple or Live ran on factory scenes, "Solo le mie" ignored.
    vjRef.current.setUserScenes(userScenesByGenre(loadUserScenes()), getOnlyMine())
    // off, this only says which genre the panels and the phone show; toggleVJ makes it a choice
    const last = proposedGenre()
    if (last) vjRef.current.setGenre(last)
  }
  // the user's clips under the Auto VJ: the rule decides, the engine shows
  const [vjClips] = useState(() => new VjClips())
  const runClip = useCallback((m: ClipMove | null) => {
    if (m) engineRef.current?.setClipShow(m.on, m.seconds, m.on ? m.clip : undefined)
  }, [])
  const vjPrefs = useVjPrefs()
  useEffect(() => {
    // a shader missing a moment ago (the library still loading, a file just imported) gets another chance
    const offLib = onIsfLibrary(() => vjRef.current.retryRefused())
    // not from the render: an exclusion must be in before the skip() that follows it
    const apply = () => { const p = getVjPrefs(); vjRef.current.setExcluded(p.excluded); vjRef.current.setPace(p.pace); runClip(vjClips.setMode(p.clips)) }
    apply()
    const offPrefs = onVjPrefs(apply)
    return () => { offLib(); offPrefs() }
  }, [])
  // Pro: gli FX stanno sotto il Look Bank; sotto 1100px tornano nella sidebar
  const [wide, setWide] = useState(() => window.matchMedia('(min-width: 1100px)').matches)
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1100px)')
    const on = () => setWide(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  const fxCenter = mode === 'pro' && wide
  const [vjEnabled, setVjEnabled] = useState(false)
  const [vjGenre, setVjGenre] = useState<Genre>(() => vjRef.current.getGenre())
  const [vjStatus, setVjStatus] = useState<VJStatus>({ effect: null, label: '', mine: false, count: 0, phase: 'groove' })
  // while one of the user's clips covers the scene, every «ora:» says so
  const [clipOn, setClipOn] = useState(false)
  const shownStatus = useMemo(() => clipOn ? { ...vjStatus, label: vjStatus.label ? `clip su ${vjStatus.label}` : 'la tua clip' } : vjStatus, [clipOn, vjStatus])
  const lastGenre = proposedGenre(vjPrefs)
  // hold: picture stays put, phase detection keeps running underneath — the
  // on/off toggle was the only way to pin a look, and it also surrendered
  // phase-driven palette/post automation and reset scheduling memory
  const [vjHeld, setVjHeld] = useState(false)

  // Displays for the output-monitor picker
  const [displays, setDisplays] = useState<{ id: number; label: string; primary: boolean }[]>([])
  /**
   * P2 — bumped when a venue profile rewrites the audio/DMX stores. Both panels
   * read their store once, at mount; remounting them is the whole re-read.
   * ponytail: a store-change event would be tidier, for two readers it is not worth it.
   */
  const [panelEpoch, setPanelEpoch] = useState(0)

  // U1.2 — beat dot (flashed via direct DOM mutation, no setState per frame) + audio status
  const beatDotRef = useRef<HTMLSpanElement>(null)
  const [audioStatus, setAudioStatus] = useState<'running' | 'reconnecting' | 'stopped'>('stopped')
  /** standing warning while the input in use is not the chosen one ('' = none) */
  const [audioFallback, setAudioFallback] = useState('')
  // a lost WebGL context froze the preview with one line in the console; the Engine handles the restore
  const [gpuLost, setGpuLost] = useState(false)

  // Main comes up with one output on defaults; the saved list is the truth.
  useEffect(() => { try { window.api?.setOutputs?.(outputs) } catch (_) {} }, [])

  // U1.3 — output window status chip
  const [outputInfo, setOutputInfo] = useState<{ open: boolean; fullscreen: boolean; anyFullscreen?: boolean; display: string; count?: number; waiting?: number[]; hung?: number[] } | null>(null)
  const refreshOutputInfo = useCallback(() => {
    window.api?.getOutputInfo?.().then(info => {
      setOutputInfo(info)
      // hung on the show it was already restarted for: main no longer kills it (a loop), the operator decides
      if (info.hung?.length) {
        pushToast(`Uscita ${info.hung.join(', ')} bloccata: non risponde. Cambia effetto o riaprila`, 'output-hung',
          { label: 'Riapri uscita', fn: () => window.api?.reopenOutput?.() }, 'err')
      }
    }).catch(() => {})
  }, [])

  useEffect(() => {
    if (!canvasRef.current) return

    const canvas = canvasRef.current
    const onLost = () => setGpuLost(true), onRestored = () => setGpuLost(false)
    canvas.addEventListener('webglcontextlost', onLost)
    canvas.addEventListener('webglcontextrestored', onRestored)
    const eng = new Engine(canvas)
    const offHz = window.api?.onOutputDisplayHz?.(hz => eng.setDisplayHz(hz))
    // a look's shader pictures come back from the library, through the same library-only reader as step graphics
    eng.readImage = readStepImage
    // the engine drops the freeze by itself when a lost context comes back
    const offFrozen = eng.onState(s => { setFrozen(!!s.frozen); setClipOn(!!s.clipShow?.on) })
    // Persistence debounced: a synchronous localStorage write per emitted state
    // (~16/s while dragging a remote slider) blocks the render thread
    let persistTimer = 0
    // The snapshot carries paramDefs, every effect's params and any ISF image
    // inputs as base64. Dragging a slider emits one per frame, so
    // sending each one structured-clones megabytes at 60Hz to main and on to
    // the output window. 30Hz, same rate as the audio push: leading edge so a
    // look change lands at once, trailing flush so the last value is never lost.
    let ipcTimer = 0
    let lastSent = 0
    let pending: EngineState | null = null
    // The ISF image inputs are the same strings snapshot after snapshot while
    // the shader stays (the engine hands out its own map), yet each send
    // cloned them to main and on to every output and browser. They go once,
    // and again only when one changes: applyRemoteState leaves the images
    // alone when the field is absent, and main puts them back into the copy
    // it replays to a window or a browser that connects later.
    let sentImgs: Record<string, string> | undefined
    let sentShader: string | undefined
    // same for the frame lists of the deck B sequences
    let sentFrames: (string[] | undefined)[] | undefined
    const sendState = () => {
      ipcTimer = 0
      lastSent = performance.now()
      let out = pending
      const imgs = out?.customImages
      if (out && imgs && sentImgs && out.customShader === sentShader) {
        const keys = Object.keys(imgs)
        if (keys.length === Object.keys(sentImgs).length && keys.every(k => imgs[k] === sentImgs![k])) {
          const { customImages, ...rest } = out
          void customImages
          out = rest as EngineState
        } else {
          sentImgs = { ...imgs }
        }
      } else {
        sentImgs = imgs ? { ...imgs } : undefined
        sentShader = out?.customShader
      }
      if (out?.videoDeck) {
        const frames = out.videoDeck.clips.map(c => c.frames)
        out = { ...out, videoDeck: withoutSentFrames(out.videoDeck, sentFrames) }
        sentFrames = frames
      }
      try { window.api?.sendEngineState(out) } catch (_) {}
    }
    let lastSnap = ''
    // blackout/frozen excluded on restore. This is the biggest writer in the
    // app — base64 images included — so it is the one that fills the quota and
    // makes every other save fail. Many state changes serialize to the same
    // string (a slider back where it was, applyRemoteState): the synchronous MB
    // setItem is skipped for those.
    let latest: EngineState | null = null
    let pendingImages: PendingImages | null = null
    let lastWrite = performance.now()
    let idleQueued = false
    const flush = () => {
      persistTimer = 0
      idleQueued = false
      if (latest === null) return
      // the calm look of the idle is nobody's choice: closed in the silence after
      // the last track, the app must come back with the look from before it
      const before = idleBeforeRef.current
      if (before && !latest.customShader && latest.activeEffect === idleFx) latest = { ...latest, ...before }
      // paramDefs, the audio readings, the running transition and the Auto VJ's clip are never
      // read back by applySettings: out of the file, and out of the compare —
      // with `energy` in it no two snapshots were ever the same string
      const { paramDefs, energy, beatPulse, bpm, transition, clipShow, ...persist } = latest
      void clipShow; void paramDefs; void energy; void beatPulse; void bpm; void transition
      const snap = JSON.stringify({ ...persist, ...sessionDrive(latest, preDriveRef.current), ...sessionImages(latest, pendingImages) })
      latest = null
      lastWrite = performance.now()
      if (snap === lastSnap) return
      if (writeJsonText(SETTINGS_KEY, snap)) lastSnap = snap
    }
    eng.onStateChange = (state) => {
      pending = state
      // another shader came up, or the input got a picture from elsewhere: the
      // restored one is not wanted any more (the idle only borrows the wall: its shader comes back)
      if (pendingImages) {
        if (state.customShader !== pendingImages.shader && (state.customShader || !idleBeforeRef.current)) pendingImages = null
        else for (const n of Object.keys(pendingImages.paths)) if (state.customImages?.[n]) delete pendingImages.paths[n]
      }
      const wait = 33 - (performance.now() - lastSent)
      if (wait <= 0) {
        if (ipcTimer) clearTimeout(ipcTimer)
        sendState()
      } else if (!ipcTimer) {
        ipcTimer = window.setTimeout(sendState, wait)
      }
      // Debounced 400 ms after the last change, but never later than 5 s after
      // the previous write: a trailing-only timer re-armed by every emit (a
      // long drag, the Auto VJ) could go minutes without touching disk, and a
      // crash in that window lost the look. The write itself waits for an idle
      // slot so the MB serialization does not land inside a frame.
      latest = state
      clearTimeout(persistTimer)
      const whenIdle = () => {
        if (idleQueued) return
        idleQueued = true
        if ('requestIdleCallback' in window) requestIdleCallback(flush, { timeout: 1000 })
        else flush()
      }
      // the 5 s fallback waits for an idle slot too: it used to serialize the
      // MB inside whichever frame happened to emit (a drag, an Auto VJ cut)
      if (performance.now() - lastWrite > 5000) { whenIdle(); return }
      persistTimer = window.setTimeout(whenIdle, 400)
    }
    eng.onDeckClipError = path => {
      pushToast(`Clip non leggibile: ${path.split(/[\\/]/).pop()}`, 'deck-clip-err', undefined, 'err')
      runClip(vjClips.failed(path))
    }
    eng.onDeckHand = () => vjClips.hand()
    eng.onMediaError = name => pushToast(`Non riesco a caricare ${name}`, undefined, undefined, 'err')
    // the last look must survive a close: flush on the way out
    window.addEventListener('pagehide', flush)
    eng.start()

    // Restore last session's look. A corrupt or stale snapshot used to throw
    // here, before setEngine and before the cleanup was registered: an app
    // with no engine, at every start, until the user cleared the data by hand.
    const saved = loadSettings()
    // a BLACK that was on when the console crashed: before the look, so the
    // first state the outputs hear is already black
    if (parseResume(resumeRaw, KNOWN.genres, [])?.blackout) { eng.setBlackout(true); setBlackout(true) }
    if (saved) {
      try {
        eng.applySettings(saved)
        // The snapshot names the shader's pictures by path: read them back. One
        // that cannot be read stays pending, so its path is still in the next snapshot.
        const images = missingImages(saved)
        if (images && eng.getCustomShaderSource() === images.shader) {
          pendingImages = images
          for (const [name, path] of Object.entries(images.paths)) {
            readStepImage(path, name)
              .then(url => { if (!disposed && pendingImages === images && images.paths[name]) eng.setCustomImage(name, url, path) })
              .catch(e => console.warn('[Settings] immagine dello shader non riletta:', name, e))
          }
        }
        if (typeof saved.brightness === 'number') setBrightness(saved.brightness)
        setIntensity(eng.getIntensity())   // the engine restores it; the fader started at 0 and the I key read that
        if (!selfTest) {
          dailyBackup()   // only of data that has just proved readable
          const deck = eng.getVideoDeck()
          requestIdleCallback(() => { void window.api?.sweepSequences?.(deck.clips.flatMap(c => c.frames ?? [])) }, { timeout: 60_000 })
        }
      } catch (err) {
        console.error('[Settings] ripristino fallito:', err)
        window.api?.logToFile?.('settings', `[Settings] ripristino fallito: ${err instanceof Error ? err.stack ?? err.message : String(err)}`)
        // a copy instead of a delete: the look stays recoverable by hand
        try {
          const raw = readString(SETTINGS_KEY)
          if (raw) writeString(`${SETTINGS_KEY}-broken`, raw)
          localStorage.removeItem(SETTINGS_KEY)
        } catch { /* storage blocked: nothing to park */ }
        pushToast('Look della sessione precedente non leggibile: ripartito dai default', 'settings-restore', undefined, 'err')
      }
    }

    // Release gate: pin the effect it asked for (DJG_SELFTEST_EFFECT), or the
    // custom shader source it handed over (DJG_SELFTEST_SHADER)
    try {
      if (window.api?.selfTestShader) eng.setCustomShader(window.api.selfTestShader)
      else if (window.api?.selfTestEffect) eng.setEffect(window.api.selfTestEffect as any)
    } catch (err) { console.error('[SelfTest] effetto/shader non applicabile:', err) }

    // Release sweep: every effect, post and Auto VJ post chain, probed on the projector
    let sweepTimer = 0
    if (window.api?.selfTestSweep) sweepTimer = window.setTimeout(() => { void runSweep(eng) }, 4000)

    // Gate: frame the scene, so a screenshot can prove the camera pass runs.
    if (window.api?.selfTestCamera) {
      try { eng.setCamera(JSON.parse(window.api.selfTestCamera)) }
      catch (err) { console.error('[SelfTest] camera illeggibile:', err) }
    }

    // Dry run under the gate: analyse a file instead of opening the mic, so a
    // script can assert on what the beat and BPM machinery actually reports.
    // The renderer cannot read a path — it goes through the same djg-media
    // protocol the video overlays already use.
    // StrictMode mounts effects twice in dev, and the second mount is the one
    // that survives: without clearing this the first engine's timer keeps
    // reporting on an analyser that was already disposed, i.e. silence.
    let dryRunTimer = 0
    // The timer is created inside a promise that resolves long after the
    // StrictMode cleanup has already run, so clearing it there is not enough:
    // the dead mount has to know it is dead before it starts anything.
    let disposed = false
    const dryRun = window.api?.selfTestAudio
    if (dryRun) {
      fetch(`djg-media://f?p=${encodeURIComponent(dryRun)}`)
        .then(r => r.blob())
        // a mount already disposed must not start a file on a dead analyser
        .then(b => disposed ? undefined : eng.audioAnalyzer.startFile(new File([b], dryRun.split('/').pop() || 'prova.wav')))
        .then(() => {
          if (disposed) return
          // One line a second, so the check can read the tempo the analysis
          // settled on instead of guessing when it was ready.
          let beats = 0
          const a = eng.audioAnalyzer
          eng.onAudioFrame(hit => { if (hit) beats++ })
          dryRunTimer = window.setInterval(() => {
            const d = a.getData()
            // Through the log bridge, not console.log: the session log keeps
            // warnings and up on purpose, and this has to survive to the file
            // for the check to read it — the same door output/health uses.
            window.api?.logToFile?.('dryrun',
              `[DryRun] t=${a.getCurrentTime().toFixed(1)}s bpm=${d.bpm}`
              + ` conf=${a.getBpmConfidence().toFixed(2)} beats=${beats}`
              + ` energy=${d.energy.toFixed(2)} bass=${d.bass.toFixed(2)}`)
          }, 1000)
        })
        .catch(err => {
          console.error('[DryRun] non riesco ad aprire', dryRun, err)
          window.api?.logToFile?.('dryrun', `[DryRun] fallito: ${err}`)
        })
    }

    // Wire AutoVJ → engine
    const vj = vjRef.current
    const clipDeck = (): ClipDeck => {
      if (!vj.isEnabled() || vj.isHeld() || eng.getBlendMode() !== 'mix' || eng.getCrossfade() > 0.05) return null
      const d = eng.getVideoDeck()
      return { paths: d.clips.map(c => c.path), clip: d.clip }
    }
    vj.onSceneChange = (scene, cut, phase) => {
      // one state change for the whole scene: effect + a setter per param used
      // to emit ~10 snapshots in the same frame, each one re-rendering panels
      let applied = false
      eng.batch(() => { applied = applyScene(eng, scene, cut) })
      if (!applied) return false
      setVjStatus(prev => ({ effect: scene.shader ? null : scene.effect, label: sceneLabel(scene), mine: !!vj.getCurrentScene()?.mine, count: prev.count + 1, phase }))
      runClip(vjClips.scene(phase, cut.seconds, clipDeck()))
      // the drop is the hard cut into peak — the reel (I4) may want it
      if (phase === 'peak' && cut.seconds === 0) reelRef.current?.drop()
      return true
    }
    vj.onPostChange = (posts, amounts) => eng.setActivePosts(posts, amounts)
    vj.onPhaseChange = (phase) => { setVjStatus(prev => ({ ...prev, phase })); runClip(vjClips.phase(phase, clipDeck())) }
    // A1: the phase sets Intensity and the camera push-in; a hand on them wins until the next phase
    vj.onDriveChange = (d) => { eng.setIntensity(d.intensity); setIntensity(d.intensity); eng.setCamera({ push: d.push }) }
    vj.onPaletteChange = (colors) => { if (!getVjPrefs().keepColors) eng.setColors(colors[0], colors[1], colors[2]) }
    // Idle on silence (S5): with the Auto VJ off, N seconds of nothing fade
    // the wall to a calm look and the music brings the old one back. The Auto
    // VJ handles silence itself (it is a break there), so it is left alone.
    let idleSettings = loadIdleSettings()
    const idle = new IdleWatch(idleSettings.seconds)
    // An effect picked by hand in the silence belongs to the user: room noise
    // (talk, a door) ended the idle and 12s later it faded the pick away again.
    // The pick holds the idle off until real music has played for MUSIC_MS.
    const MUSIC_MS = 8000
    let lastFx: string | null = null        // look seen last frame, or put up by the idle itself
    let idleFx: EffectId | null = null      // effect the idle itself faded to
    let userHold = false
    // The gate shuts between two kicks of a quiet track: only a longer gap starts the count again.
    let musicSince = -1
    // The same from a real input only, for the demo track: a word or a door is not music.
    let inputSince = -1
    const KICK_GAP_MS = 800
    const fadeTo = (effect: EffectId, seconds: number) => {
      lastFx = idleFx = effect
      const prevType = eng.getTransitionType(), prevSeconds = eng.getTransitionDuration()
      eng.setTransitionType('crossfade'); eng.setTransitionDuration(seconds)
      eng.setEffect(effect, { immediate: true })   // queued, it would start with the user's transition instead of this fade
      eng.setTransitionType(prevType); eng.setTransitionDuration(prevSeconds)
    }
    // getCurrentEffect() stays on the stock effect under a custom shader: the source tells the look
    const onAir = () => eng.getCustomShaderSource() || eng.getCurrentEffect()
    const bringBack = () => {
      const look = idleBeforeRef.current
      idleBeforeRef.current = null
      // only if nobody changed the picture in the meantime
      if (!look || onAir() !== idleFx) return
      // not applyPreset: it would undo the post, palette and grade touched in the silence
      if (look.customShader && eng.setCustomShader(look.customShader, look.customParams, look.customImageInputs)) lastFx = look.customShader
      else fadeTo(look.activeEffect, 1.5)
    }
    const unIdle = onIdleSettings(s => {
      // idle switched off while the wall IS idle: bring the picture back, or
      // the calm look stays up for the rest of the night.
      if (!s.enabled && idle.isIdle()) bringBack()
      idleSettings = s
      idle.setSeconds(s.seconds)
      if (!s.enabled) { idle.reset(); idleBeforeRef.current = null }
    })
    const setFade = (id: string, fade: number) => eng.updateOverlay(id, { fade })
    let listenerErrorAt = -Infinity
    const unsubscribe = eng.onAudioFrame((beat, energy, bass, barPhase, bassRaw, energyRaw, key) => {
      // The engine runs its listeners without isolating them: a throw here
      // (a user scene the Auto VJ cannot apply) used to skip the rest of
      // renderFrame on every frame until the cause went away — frozen preview.
      try {
        const heardAt = performance.now()
        const input = eng.audioAnalyzer.getSourceKind() === 'device'
        if (heardAt - lastSoundRef.current > KICK_GAP_MS) musicSince = inputSince = -1
        if (!input) inputSince = -1
        if (energyRaw > 0) {
          lastSoundRef.current = heardAt
          if (musicSince < 0) musicSince = heardAt
          if (input && inputSince < 0) inputSince = heardAt
          if (input && heardAt - inputSince >= MUSIC_MS) heardInputRef.current = true
        }
        // one emit for the whole cut: drive, palette, scene and posts sent apart reached the projector 33 ms from each other
        eng.batch(() => vj.update({ beat, energy, bass, barPhase, bassRaw, energyRaw, key }))
        eng.notePhase(vj.getPhase())   // the track-change detector reads it after this listener
        overlayRules.step(heardAt, vj.getPhase(), barPhase, eng.getOverlays(), setFade)
        // the release sweep sets effects itself and measures them: idle must not move the picture under it.
        // The watch is reset while it is not in charge: a silence from minutes ago
        // must not count the moment the Auto VJ is switched off.
        // lastFx is forgotten too: effects changed meanwhile by the Auto VJ/sequence are not a hand pick (N5).
        if (!idleSettings.enabled || vj.isEnabled() || seqPlayingRef.current || window.api?.selfTestSweep) { idle.reset(); idleBeforeRef.current = null; lastFx = null; return }
        // a pick waiting for the beat counts from the click, not from when it goes on air
        const cur = eng.getPendingEffect() ?? onAir()
        if (lastFx !== null && cur !== lastFx) { userHold = true; idleBeforeRef.current = null }
        lastFx = cur
        if (userHold && energyRaw > 0 && heardAt - musicSince >= MUSIC_MS) userHold = false
        if (userHold) { idle.reset(); return }
        const ev = idle.update(energyRaw > 0, performance.now())
        if (ev) window.api?.logToFile?.('idle', `[Idle] ${ev} effect=${eng.getCurrentEffect()}`)
        if (ev === 'enter' && cur !== idleSettings.effect) {
          // `pending` is the last state emitted: the shader's fields are gone from the engine once the fade starts
          idleBeforeRef.current = pending ? lookOf(pending) : { activeEffect: eng.getCurrentEffect() }
          fadeTo(idleSettings.effect, 3)
        } else if (ev === 'exit') bringBack()
      } catch (e) {
        const now = performance.now()
        if (now - listenerErrorAt < 5000) return   // one line every 5 s, not one per frame
        listenerErrorAt = now
        console.error('[AutoVJ/idle]', e)
        window.api?.logToFile?.('autovj', `[AutoVJ/idle] ${e instanceof Error ? e.stack ?? e.message : String(e)}`)
      }
    })

    // Push catalogs to the phone remote (served at GET /defs, version added server-side),
    // again whenever the palettes change (a user palette, a plugin switched on or off)
    const pushDefs = () => { try {
      window.api?.sendRemoteDefs({
        effects: ALL_EFFECTS.map(fx => ({ id: fx.id, label: fx.label, category: fx.category })),
        posts: REMOTE_POSTS,
        palettes: allPalettes(),
        genres: GENRES.map(g => ({ id: g.id, label: g.label })),
        blendModes: BLEND_MODES,
        // the phone shows these: labels travel with the ids, never re-typed there
        blendLabels: { 'split-v': 'split V', 'split-h': 'split O', radial: 'radiale', luma: 'luma', audio: 'audio', difference: 'diff' },
        transitionTypes: TRANSITIONS.map(t => ({ id: t.id, label: t.label })),
        paramSourceLabels: Object.fromEntries(AUDIO_SOURCES.map(s => [s, s === 'none' ? 'Audio: no' : SOURCE_META[s].label])),
      })
    } catch (_) {} }
    pushDefs()
    const unDefs = onPalettes(pushDefs)

    setEngine(eng)
    return () => {
      clearTimeout(ipcTimer)
      clearTimeout(persistTimer)
      flush()
      window.removeEventListener('pagehide', flush)
      disposed = true
      canvas.removeEventListener('webglcontextlost', onLost)
      canvas.removeEventListener('webglcontextrestored', onRestored)
      clearTimeout(sweepTimer)
      clearInterval(dryRunTimer)
      unsubscribe()
      offFrozen()
      offHz?.()
      unIdle()
      unDefs()
      vj.onSceneChange = null
      vj.onPostChange = null
      vj.onPaletteChange = null
      vj.onPhaseChange = null
      vj.onDriveChange = null
      eng.dispose()
      setEngine(null)
    }
  }, [])

  // A webcam unplugged or a video gone mid-show: the engine says so, the wall just loses the layer
  useEffect(() => {
    const onOverlayLost = (e: Event) => {
      const { name, kind } = (e as CustomEvent<{ name: string; kind: 'webcam' | 'video' | 'sequence' }>).detail
      pushToast(kind === 'webcam'
        ? `Webcam scollegata: ${name}. Ricollegala e aggiungi di nuovo l'overlay`
        : `${kind === 'sequence' ? 'Sequenza' : 'Video'} non più leggibile: ${name}`, `overlay-lost-${name}`, undefined, 'err')
    }
    window.addEventListener('djg:overlay-lost', onOverlayLost)
    return () => window.removeEventListener('djg:overlay-lost', onOverlayLost)
  }, [])

  // Effect thumbnails to the phone grid: once now, then on every capture
  // (debounced — a fresh session captures one per effect change)
  useEffect(() => {
    let t = 0
    const push = () => { try { window.api?.sendRemoteThumbs(allThumbs()) } catch (_) {} }
    push()
    const off = onThumbs(() => { clearTimeout(t); t = window.setTimeout(push, 2000) })
    return () => { off(); clearTimeout(t) }
  }, [])

  // "Adatti ora" row of the effect grid follows the genre and the live phase
  useEffect(() => { setPickContext(vjGenre, vjStatus.phase) }, [vjGenre, vjStatus.phase])

  // Enumerate displays for the monitor picker: at mount and on every hotplug
  useEffect(() => {
    const read = () => { window.api?.listDisplays().then((list: any[]) => setDisplays(list)).catch(() => {}) }
    read()
    return window.api?.onDisplaysChanged?.(read)
  }, [])

  // Update check: main pings GitHub, we show a toast with a download link.
  // The toast lasts 5 s and comes once: the version stays in Strumenti.
  const [newVersion, setNewVersion] = useState('')
  useEffect(() => {
    return window.api?.onUpdateAvailable?.(({ version }) => {
      setNewVersion(version)
      pushToast(`Nuova versione ${version} disponibile`, 'update', {
        label: 'Scarica',
        fn: () => window.api?.openReleasesPage?.(),
      })
    })
  }, [])

  // U1.2 — flash the beat dot on beatDetected: direct DOM animation on the
  // ref, no setState per frame. The Web Animations API instead of the
  // `void el.offsetWidth` restart trick: that was a forced synchronous layout
  // of the whole control window inside the engine's frame, on every beat.
  useEffect(() => {
    if (!engine) return
    return engine.onAudioFrame((beat) => {
      const el = beatDotRef.current
      if (!beat || !el) return
      el.animate(
        [{ transform: 'scale(1.5)', boxShadow: '0 0 10px var(--accent)' }, { transform: 'scale(1)', boxShadow: 'none' }],
        { duration: 250, easing: 'ease-out' },
      )
    })
  }, [engine])

  // U4.2 — flash sul bordo della preview a ogni beat: stessa tecnica del beat
  // dot (l'opacita' di base, 0, e' nel CSS)
  useEffect(() => {
    if (!engine || !beatFlash) return
    return engine.onAudioFrame((beat) => {
      const el = beatFlashRef.current
      if (!beat || !el) return
      el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, easing: 'ease-out' })
    })
  }, [engine, beatFlash])

  // U1.2 — poll audio status: 'reconnecting' shows the banner, a user stop is fine
  useVisibleInterval(() => {
    if (!engine) return
    setAudioStatus(engine.audioAnalyzer.getStatus())
    // The night of the three drops ran four hours on a fallback input and nothing said so
    const lost = engine.audioAnalyzer.fallbackFrom
    const now = engine.audioAnalyzer.currentLabel
    setAudioFallback(lost === null ? '' :
      `${lost ? `Ingresso audio perso: «${lost}»` : 'L’ingresso audio scelto non è disponibile'}. In ascolto da «${now || 'ingresso predefinito'}»`
      + `${engine.audioAnalyzer.fallbackSameName ? ' (un’altra scheda con lo stesso nome, non quella scelta)' : ''}`
      + `${isBuiltInLabel(now) ? ' (microfono del computer: segue il rumore della sala, non il mixer)' : ''} — torna da solo appena ricompare`)
    setBpm(Math.round(engine.audioAnalyzer.getData().bpm) || 0)
  }, engine ? 1000 : null)
  // One line every 30 s so the night's log can say what was playing: BPM, Auto VJ
  // phase, the audio input in use, the setlist step. Main refuses more than one per 20 s.
  const showRef = useRef({ vjEnabled, vjGenre, phase: vjStatus.phase, seq: seqPlayer.playing ? `${seqPlayer.stepIndex + 1}/${seqPlayer.playingSeq?.steps.length ?? 0}` : '' })
  showRef.current = { vjEnabled, vjGenre, phase: vjStatus.phase, seq: seqPlayer.playing ? `${seqPlayer.stepIndex + 1}/${seqPlayer.playingSeq?.steps.length ?? 0}` : '' }
  useEffect(() => {
    if (!engine) return
    const id = setInterval(() => {
      const a = engine.audioAnalyzer
      if (a.getStatus() !== 'running') return
      const c = showRef.current
      window.api?.logShow?.({
        bpm: Math.round(a.getData().bpm) || 0, bpmMode: a.getBpmMode(), vj: c.vjEnabled, genre: c.vjGenre,
        phase: c.phase, audio: a.currentLabel || 'predefinito', ...(c.seq ? { step: c.seq } : {}),
      })
    }, 30000)
    return () => clearInterval(id)
  }, [engine])
  useVisibleInterval(() => {
    if (!engine) return
    const a = engine.audioAnalyzer
    const quietMs = performance.now() - lastSoundRef.current
    const next = flowState(a.getStatus() === 'running', quietMs)
    setFlow(prev => (prev === next ? prev : next))
    setHeardInput(heardInputRef.current)
    // Pro and Live had no word for "running, and nothing comes in": a cable out
    // or the wrong input looked like a working one all night. Simple says it on
    // the preview after 4 s; here a banner, later (a breakdown or the gap between
    // two tracks is not a fault) and never for a file on pause.
    // (counted from the start of the input too: before the first sound `quietMs` is infinite)
    if (next === 'fermo') runningSinceRef.current = -1
    else if (runningSinceRef.current < 0) runningSinceRef.current = performance.now()
    const dead = next === 'silenzio' && Math.min(quietMs, performance.now() - runningSinceRef.current) >= SILENT_INPUT_MS
      && !(a.getSourceKind() === 'file' && !a.isPlaying())
    setSilentInput(prev => (prev === dead ? prev : dead))
    setLogoOnBlack(engine.hasOverBlack())
  }, engine ? 500 : null)

  // The control engine follows the projector's size from wherever it is set
  // (toolbar, Uscite panel, a venue): the Uscite panel used to change the
  // projector alone and the preview kept the old aspect.
  useEffect(() => {
    if (!engine) return
    engine.setRenderSize(sceneSize.width, sceneSize.height)
    requestAnimationFrame(() => window.dispatchEvent(new Event('resize')))   // preview re-letterboxes
  }, [engine, sceneSize.width, sceneSize.height])

  // The engine sizes the preview on the window resize event only; the box it
  // sits in changes with the mode, the drawer, the compact toggle and the Live
  // grid. One observer on that box fires the same event for all of them.
  useEffect(() => {
    const box = canvasRef.current?.parentElement
    if (!engine || !box) return
    const ro = new ResizeObserver(() => window.dispatchEvent(new Event('resize')))
    ro.observe(box)
    return () => ro.disconnect()
  }, [engine])

  // U1.3 — output window status: on mount + whenever main signals a change
  useEffect(() => {
    refreshOutputInfo()
    return window.api?.onOutputChanged?.(refreshOutputInfo)
  }, [refreshOutputInfo])

  const screenshot = useCallback(async () => {
    if (!engine) return
    let blob: Blob | null
    try { blob = await engine.screenshot() }
    catch (e) { pushToast(`Screenshot non riuscito: ${(e as Error).message}`, 'shot', undefined, 'err'); return }
    if (!blob) return
    if (await saveBlob(blob, stampedName('png'))) pushToast('Screenshot salvato in Download', 'shot')
  }, [engine])

  const { recording, toggleRecording } = useRecording(canvasRef, engineRef)

  // GIF export: N seconds (or N bars at the current BPM) of the preview, looped, no dependencies
  const [gifMenu, setGifMenu] = useState(false)
  const [gifBusy, setGifBusy] = useState<string | null>(null)
  const [gifOpt, setGifOpt] = useState({ secs: 5, width: 480, bars: false })
  // the guard is a ref, not the state: two quick clicks read the same stale
  // closure and started two captures
  const gifRunning = useRef(false)
  const startGif = useCallback(async () => {
    const eng = engineRef.current
    if (!eng || gifRunning.current) return
    gifRunning.current = true
    setGifMenu(false)
    const bpmNow = eng.audioAnalyzer.getEffectiveBpm()
    const useBars = gifOpt.bars && bpmNow > 0
    // bars mode: 1 bar at 60-200 BPM is 1.2-4 s; 2 bars when that is under 3 s, so the loop is not a blink
    const bars = useBars ? (barsSeconds(1, bpmNow) < 3 ? 2 : 1) : 0
    const seconds = useBars ? barsSeconds(bars, bpmNow) : gifOpt.secs
    const fps = 15
    const { frames: total, delayCs } = gifTiming(seconds, fps)
    const src0 = canvasRef.current
    if (!src0) { gifRunning.current = false; return }
    const w = Math.min(gifOpt.width, src0.width)
    const h = Math.max(1, Math.round(w * src0.height / src0.width))
    const cv = document.createElement('canvas')
    cv.width = w; cv.height = h
    const ctx = cv.getContext('2d', { willReadFrequently: true })!
    const frames: { data: Uint8ClampedArray }[] = []
    setGifBusy('GIF 0%')
    // progress in 10% steps: a setState per captured frame re-rendered the
    // whole App up to ~75 times, on the engine's render path
    let shown = 0
    const progress = (pct: number) => {
      const q = Math.floor(pct / 10) * 10
      if (q !== shown) { shown = q; setGifBusy(`GIF ${q}%`) }
    }
    const startedAt = performance.now()
    try {
      await new Promise<void>((resolve, reject) => {
        // an engine that stops emitting frames (lost context, dispose) must
        // not leave the button at "GIF n%" for ever
        const timeout = window.setTimeout(() => { off(); reject(new Error('nessun frame dal motore')) }, seconds * 3000 + 2000)
        const off = eng.onFrameRendered(canvas => {
          // frame k is due at k/total of the span: pace by clock, not by render count
          if (frames.length > (performance.now() - startedAt) / (seconds * 1000) * total) return
          ctx.drawImage(canvas, 0, 0, w, h)
          frames.push({ data: ctx.getImageData(0, 0, w, h).data })
          progress(frames.length / total * 50)
          if (frames.length >= total) { clearTimeout(timeout); off(); resolve() }
        })
      })
      const bytes = await encodeGif(frames, {
        width: w, height: h, delayCs, dither: true,
        onProgress: (d, t) => progress(50 + d / t * 50),
      })
      void saveBlob(new Blob([bytes as BlobPart], { type: 'image/gif' }), stampedName('gif')).then(ok => ok && pushToast(`GIF salvata · ${seconds.toFixed(1)} s${useBars ? ` (${bars} ${bars === 1 ? 'battuta' : 'battute'} a ${Math.round(bpmNow)} BPM)` : ''} · ${w}×${h} · ${(bytes.length / 1048576).toFixed(1)} MB`, 'gif'))
    } catch (e) {
      pushToast(`GIF non riuscita: ${(e as Error).message}`, 'gif', undefined, 'err')
    } finally {
      gifRunning.current = false
      setGifBusy(null)
    }
  }, [gifOpt])

  // I4 — reel: the last 15–30 s of the preview in 9:16, armed in the Outputs
  // panel, saved by V, the toolbar chip or (opt-in) the Auto VJ's drop. The
  // policy is in reel.ts; here only the 9:16 canvas and the two recorders.
  const [reelArmed, setReelArmed] = useState(false)
  const reelRef = useRef<{ save: () => void; drop: () => void } | null>(null)
  useEffect(() => {
    if (!engine) return
    let cur: ReelSettings | null = null
    let teardown: (() => void) | null = null
    const arm = (s: ReelSettings) => {
      teardown?.(); teardown = null; reelRef.current = null; setReelArmed(false)
      if (!s.enabled) return
      const W = s.height * 9 / 16, H = s.height
      const canvas = document.createElement('canvas')
      canvas.width = W; canvas.height = H
      const ctx = canvas.getContext('2d', { alpha: false })   // with alpha, VP9 encodes a second stream for it
      if (!ctx) return
      // captureStream samples the canvas at REEL_FPS: copying the full-size
      // WebGL frame into it on every rendered frame (60+) threw half the
      // copies away, on the render path
      let lastDraw = 0
      const minDt = 1000 / REEL_FPS - 2
      const unFrame = engine.onFrameRendered(src => {
        const t = performance.now()
        if (t - lastDraw < minDt) return
        lastDraw = t
        const [sx, sy, sw, sh] = cropRect(src.width, src.height)
        ctx.drawImage(src, sx, sy, sw, sh, 0, 0, W, H)
      })
      const stream = canvas.captureStream(REEL_FPS)
      const tap = s.audio ? RecordTap.open(engine.audioAnalyzer) : null
      if (tap) stream.addTrack(tap.track)
      else if (s.audio) pushToast(NO_MUSIC, 'reel', undefined, 'err')
      const buf = new ReelBuffer<Blob>()
      const recs: (MediaRecorder | null)[] = [null, null]
      let pending: ReelLap<Blob> | null = null
      let warned = false
      const download = (lap: ReelLap<Blob>) => {
        const secs = Math.round((performance.now() - lap.startedAt) / 1000)
        const name = reelFileName(new Date(), recordExt(lap.chunks[0].type))
        void recordedBlob(lap.chunks).then(blob => saveBlob(blob, name))
          .then(ok => ok && pushToast(`Reel salvato · ${secs} s · ${W}×${H}`, 'reel'))
      }
      const tick = () => {
        const now = performance.now()
        for (const slot of buf.due(now)) {
          const old = recs[slot]
          try { if (old && old.state !== 'inactive') old.stop() } catch { /* already gone */ }
          // a recorder per lap: the old one's last chunk lands in its own lap.
          // In a setInterval a throw here repeated every second and the reel
          // silently stopped saving: one toast, and the slot stays empty.
          try {
            const rec = withRecordType(!!tap, type => {
              const r = new MediaRecorder(stream, recordOptions(type, 8_000_000))
              r.start(CHUNK_MS)
              return r
            })
            const lap = buf.started(slot, now)
            rec.ondataavailable = e => {
              if (e.data.size > 0) lap.chunks.push(e.data)
              if (pending === lap) { pending = null; download(lap) }
            }
            // an MP4 that fails once running: the lap starts again, on WebM
            rec.onerror = () => { if (dropMp4(rec.mimeType) && buf.laps[slot] === lap) buf.laps[slot] = null }
            recs[slot] = rec
          } catch (e) {
            recs[slot] = null
            if (!warned) {
              warned = true
              console.error('[reel]', e)
              pushToast('Reel: registratore non disponibile', 'reel', undefined, 'err')
            }
          }
        }
      }
      tick()
      const timer = window.setInterval(tick, CHUNK_MS)
      let dropTimer = 0
      const save = () => {
        const best = buf.best(performance.now())
        if (!best) { pushToast('Reel: ancora niente in memoria', 'reel'); return }
        // the second in progress comes too: requestData flushes it, the handler saves
        pending = buf.laps[best.slot]
        recs[best.slot]?.requestData()
      }
      const drop = () => {
        if (!cur?.onDrop) return
        clearTimeout(dropTimer)
        dropTimer = window.setTimeout(save, DROP_DELAY_MS)
      }
      reelRef.current = { save, drop }
      setReelArmed(true)
      teardown = () => {
        clearInterval(timer); clearTimeout(dropTimer); pending = null
        for (const r of recs) if (r && r.state !== 'inactive') r.stop()
        stream.getTracks().forEach(t => t.stop())
        tap?.close()
        unFrame()
      }
    }
    // a checkbox must not throw away 30 s of buffer: rebuild only when the file changes
    const apply = (s: ReelSettings) => {
      const rebuild = !cur || cur.enabled !== s.enabled || cur.height !== s.height || cur.audio !== s.audio
      cur = s
      if (rebuild) arm(s)
    }
    apply(loadReelSettings())
    const un = onReelSettings(apply)
    return () => { un(); teardown?.(); reelRef.current = null }
  }, [engine])
  // Not while REC runs: its track would change size mid-file.
  useEffect(() => { if (!recording) engine?.setPreviewFullRes(reelArmed) }, [engine, reelArmed, recording])

  // A palette removed from the grid (or a plugin switched off) leaves the
  // running colour cycle at once. Here and not in the Effects panel: the cycle
  // runs in the engine whether that panel is open or not.
  useEffect(() => {
    if (!engine) return
    const follow = cycleFollower()
    return onPalettes(() => {
      const cycle = engine.getCyclePalettes()
      const next = follow(cycle)
      if (next === cycle) return
      engine.setCyclePalettes(next)
      if (next.length < 2 && engine.isCycleEnabled()) pushToast('Ciclo colori fermo: scegli almeno 2 palette', 'cycle-min', undefined, 'err')
    })
  }, [engine])

  /** every command given to the Auto VJ: the demo track switches it off only if nobody touched it */
  const vjTouchesRef = useRef(0)
  /** vjTouchesRef as the demo track left it: while they are equal the Auto VJ is on for the demo, not for a show */
  const vjByDemoRef = useRef(-1)
  // `demo`: on for the demo track, with the genre on show — that is not a genre chosen by the user
  const toggleVJ = useCallback((on: boolean, demo = false) => {
    vjTouchesRef.current++
    vjByDemoRef.current = on && demo ? vjTouchesRef.current : -1
    const eng = engineRef.current
    const last = demo ? null : proposedGenre()
    if (on && last) changeVJGenre(last)   // like last time, from any surface
    if (eng && on && !vjRef.current.isEnabled()) preDriveRef.current = { intensity: eng.getIntensity(), push: eng.getCamera().push }
    const was = vjRef.current.isEnabled()
    vjRef.current.setEnabled(on)
    if (!on) runClip(vjClips.stop(eng?.getTransitionDuration()))   // with the effect picked by hand, not after it
    if (eng && !on && preDriveRef.current) {
      const p = preDriveRef.current
      eng.setIntensity(p.intensity); setIntensity(p.intensity); eng.setCamera({ push: p.push })
      preDriveRef.current = null
    }
    setVjEnabled(on)
    idleBeforeRef.current = null   // a look remembered before the toggle is not the one to restore after it
    if (on && !was) setVjStatus({ effect: null, label: '', mine: false, count: 0, phase: vjRef.current.getPhase() })
    // held is meaningless with the Auto VJ off; don't carry it into the next enable
    if (!on) { vjRef.current.setHeld(false); setVjHeld(false) }
    // Keep the phone remote honest — hotkeys/effect cmds disable AutoVJ silently
    try { window.api?.sendRemoteVj({ enabled: on, genre: vjRef.current.getGenre() }) } catch (_) {}
  }, [])

  const toggleVJHold = useCallback((held: boolean) => {
    vjTouchesRef.current++
    vjRef.current.setHeld(held)
    if (held) runClip(vjClips.stop())
    setVjHeld(held)
  }, [])

  const nextVJScene = useCallback(() => { vjTouchesRef.current++; engineRef.current?.batch(() => vjRef.current.skip()) }, [])

  // The effect named by the button that was pressed, on air or not any more
  const excludeFromVJ = useCallback((id: EffectId) => {
    const cur = vjRef.current.getCurrentScene()
    const onAir = !!cur && !cur.scene.shader && cur.scene.effect === id
    if (onAir && cur.mine) { pushToast(MINE_NOT_EXCLUDED, 'vj-exclude'); return }
    setExcluded(id, true)
    pushToast(`${effectLabel(id)} non torna più nell'Auto VJ`, `vj-exclude-${id}`, { label: 'Annulla', fn: () => setExcluded(id, false) })
    if (onAir) nextVJScene()
  }, [nextVJScene])

  // Call it before toggleVJ(false), which spends all of this: what puts the
  // Auto VJ back as it was, for a held key or pad that gets released. Undefined
  // if it was off. TIENI goes on first: enabled without it, the Auto VJ writes
  // the phase's Intensity and camera push over the ones being held.
  const captureVJ = useCallback(() => {
    const vj = vjRef.current, eng = engineRef.current
    if (!vj.isEnabled()) return undefined
    const held = vj.isHeld(), intensity = eng?.getIntensity() ?? 0, push = eng?.getCamera().push ?? 0
    return () => {
      if (vj.isEnabled()) return
      if (held) toggleVJHold(true)
      toggleVJ(true)
      if (held && eng) { eng.setIntensity(intensity); setIntensity(intensity); eng.setCamera({ push }) }
    }
  }, [toggleVJ, toggleVJHold])

  // A pick from the Pro grid or a Look Bank click takes over from the Auto VJ,
  // as 1-0, the phone, MIDI and the Simple grid already did: otherwise the
  // next scene replaced it and the click looked broken.
  // Returns what puts it back, for a held look that gets released.
  const onManual = useCallback(() => {
    const restore = captureVJ()
    if (!restore) return undefined
    toggleVJ(false)
    pushToast('Auto VJ spento: scelta manuale', 'vj-manual', { label: 'Riattiva', fn: restore })
    return restore
  }, [toggleVJ, captureVJ])

  // The genre is not saved as a choice: at every start the Auto VJ shows the
  // last one used (hard-tekno if there is none) and proposes it, see
  // proposedGenre. The tempo search stays on its neutral prior (126) until a
  // genre is really picked, here or in the onboarding, or the Auto VJ is
  // switched on, which accepts the proposal.
  const changeVJGenre = useCallback((g: Genre) => {
    vjTouchesRef.current++
    pickGenre(g)
    vjRef.current.setGenre(g)
    // the genre is the best tempo hint we have — center the BPM search on it
    engineRef.current?.audioAnalyzer.setTempoPrior(GENRE_CONFIGS[g].preferredBpm)
    setVjGenre(g)
    try { window.api?.sendRemoteVj({ enabled: vjRef.current.isEnabled(), genre: g }) } catch (_) {}
  }, [])

  // P2 — "posti": snapshot of the room, not of the show.
  const captureVenue = useCallback((name: string): Venue | null => {
    if (!engine) return null
    return {
      name,
      // outputRes/displayId describe the projector and stay for profiles saved
      // before multi-output existed; `outputs` is the whole room.
      outputRes,
      displayId: primaryOut.displayId,
      outputs,
      // output 1's corners, kept so a profile still validates as before
      keystone: primaryOut.keystone,
      brightness,
      audio: readJson(AUDIO_STORE_KEY, null),
      dmx: readJson(DMX_STORE_KEY, null),
    }
  }, [engine, outputRes, outputs, primaryOut, brightness])

  const applyVenue = useCallback((v: Venue) => {
    if (!engine) return
    // A profile saved before multi-output has only the projector: rebuild the
    // one-output list from it rather than making the old field a second truth.
    // One saved between multi-output and per-output keystone has outputs
    // without corners: the global ones it carries become output 1's.
    const res = parseRes(v.outputRes)
    const list = migrateKeystone(v.outputs ?? [{
      displayId: v.displayId, width: res?.[0] ?? 1920, height: res?.[1] ?? 1080,
      src: [0, 0, 1, 1], gamma: 1, brightness: 1,
    }], v.keystone)
    // A screen that is not plugged in tonight is dropped: sending an output to
    // a display id that is gone puts the show on nothing.
    const missing = list.filter(o => o.displayId !== null && !displays.some(d => d.id === o.displayId))
    setOutputs(list.map(o => missing.includes(o) ? { ...o, displayId: null } : o))

    engine.setBrightness(v.brightness); setBrightness(v.brightness)
    if (v.audio != null) { writeJson(AUDIO_STORE_KEY, v.audio); demo.roomLoaded?.() }
    if (v.dmx != null) { writeJson(DMX_STORE_KEY, v.dmx); notifyDmxConfigChanged() }
    setPanelEpoch(e => e + 1)
    pushToast(`Posto "${v.name}" caricato${missing.length ? ` (${missing.length} schermo/i non collegati)` : ''}`)
  }, [engine, displays, setOutputs])

  // U1.1 — PANIC: back to a clean, visible baseline in one gesture.
  // The current effect stays on purpose: switching it mid-panic is more jarring.
  // Undo: a P one key from [ wipes a post chain built by hand. The snapshot
  // survives a double P (the reflex in a panic), or the second one would
  // save the clean state and there would be nothing to go back to.
  const panicUndo = useRef<{
    at: number; preset: Preset; vj: boolean; held: boolean; intensity: number; push: number; roll: number
    brightness: number; blackout: boolean; frozen: boolean
    seq: { list: Sequence; step: number } | null
    /** Intensity and push the user had before the Auto VJ: toggleVJ(false) spends them */
    preDrive: { intensity: number; push: number } | null
  } | null>(null)
  const panicUndoFn = useRef<() => void>(() => {})
  const seqNow = useRef(seqPlayer)
  seqNow.current = seqPlayer
  // One click between Prec and Succ. Not inside stop(): PANIC has its own undo,
  // the phone asks twice.
  const stopSeq = useCallback(() => {
    const { playingSeq: seq, stepIndex, stop } = seqNow.current
    stop()
    if (seq) pushToast('Scaletta fermata', 'seq-stop', { label: 'Riprendi', fn: () => seqNow.current.start(seq, stepIndex) })
  }, [])
  const panic = useCallback(() => {
    if (!engine) return
    const now = performance.now()
    if (!panicUndo.current || now - panicUndo.current.at > 5000) {
      const s = seqNow.current
      panicUndo.current = {
        at: now, preset: engine.createPreset('prima del panic'),
        vj: vjRef.current.isEnabled(), held: vjRef.current.isHeld(),
        intensity: intensityRef.current, push: engine.getCamera().push, roll: engine.getBeatRoll() as 0 | 4 | 8 | 16,
        brightness: engine.getBrightness(), blackout: engine.isBlackout(), frozen: engine.isFrozen(),
        seq: s.playing && s.playingSeq ? { list: s.playingSeq, step: s.stepIndex } : null,
        preDrive: preDriveRef.current,
      }
    }
    const u = panicUndo.current
    // whatever is held right now is forgotten, not undone: its release (or the
    // phone's 60 s timer) would put the dirty picture back after the PANIC
    momentary.clear()
    setTestCard(false)   // not undone either: the walls go back to the show
    toggleVJ(false)   // first: letting go puts back the pre-Auto-VJ Intensity, the reset below must win
    engine.setActivePosts([])
    engine.setCrossfade(0)
    engine.setMotionBlur(0)
    engine.setBrightness(1); setBrightness(1)
    engine.setBlackout(false); setBlackout(false)
    engine.setFreeze(false); setFrozen(false)
    // intensity and a latched beat-roll are often the very cause of a dirty
    // picture; a running playlist would re-dirty it at the next step
    engine.setIntensity(0); setIntensity(0)
    engine.setBeatRoll(0); setBeatRollUi(0)
    seqPlayer.stop()
    // the toast's Annulla and the phone's ANNULLA: once, whichever comes first
    panicUndoFn.current = () => {
        if (panicUndo.current !== u) return
        engine.applyPreset(u.preset)
        engine.setIntensity(u.intensity); setIntensity(u.intensity)
        engine.setBeatRoll(u.roll as 0 | 4 | 8 | 16); setBeatRollUi(u.roll)
        engine.setBrightness(u.brightness); setBrightness(u.brightness)
        engine.setBlackout(u.blackout); setBlackout(u.blackout)
        engine.setFreeze(u.frozen); setFrozen(u.frozen)
        if (u.vj) {
          if (u.held) toggleVJHold(true)   // before, as in captureVJ
          toggleVJ(true)
          // it has just taken the Auto VJ's own Intensity for the user's
          if (u.preDrive) preDriveRef.current = u.preDrive
          if (u.held) engine.setCamera({ push: u.push })
        }
        if (u.seq) seqNow.current.start(u.seq.list, u.seq.step, true)   // its look is the one just put back
        panicUndo.current = null   // spent: a later P must snapshot afresh
    }
    pushToast(`PANIC · post, crossfade, intensità e beat-roll azzerati${u.brightness < 1 ? ', master al 100%' : ''}${u.vj ? ', Auto VJ spento' : ''}${u.seq ? ', scaletta fermata' : ''}`, 'panic-undo', {
      label: 'Annulla',
      fn: () => panicUndoFn.current(),
    })
  }, [engine, toggleVJ, toggleVJHold, seqPlayer.stop, setTestCard])

  // One word for the state of the wall, on the preview's frame and tag. The
  // output window closed means the preview is only a preview: saying IN ONDA
  // would be false. Black also with the master at zero, as the banner does.
  const wallState: WallState = !outputInfo?.open ? 'off' : blackout || brightness < 0.05 ? 'black' : frozen ? 'frozen' : 'air'

  // read live: the state only brings the change here when BLACK is already on
  const logoOnBlack = blackout && brightness >= 0.05 && !!engine?.hasOverBlack()

  const changeMode = useCallback((m: UIMode) => {
    setMode(m)
    writeString(MODE_KEY, m)
  }, [])

  const finishOnboarding = useCallback(async (result: OnboardingResult | null) => {
    writeString(ONBOARDED_KEY, '1')
    setShowOnboarding(false)
    if (!result || !engine) return
    changeVJGenre(result.genre)
    if (result.autoVJ) toggleVJ(true)
    try {
      await engine.audioAnalyzer.start(result.deviceId || undefined)
    } catch (err) {
      console.error('[App] onboarding audio start failed:', err)
      pushToast(`${audioErrorHelp(err, 'Audio non avviato')} L'ingresso si sceglie nel pannello Audio, in Simple e in Pro.`, 'onboarding-audio', undefined, 'err')
    }
  }, [engine, changeVJGenre, toggleVJ])

  // DMX PARs and pixel map follow the show in every mode, not only with the Pro panel mounted
  useDmxOutput(engine)
  // Last session's input and analyser settings come back in every mode too:
  // this lived in AudioPanel, which Live mode never mounts, so an app
  // restarted in Live sat silent with default settings
  useAudioRestore(engine, panelEpoch)

  const show = { vjOn: vjEnabled, seqPlaying: seqPlayer.playing, projecting: !!outputInfo?.anyFullscreen }
  const canDemo = demoOffered({ heardInput, ...show })
  const demo = useDemoTrack(engine, {
    // already asked for: only a show may stop it now, not what the microphone hears meanwhile
    allowed: () => demoOffered({ heardInput: false, ...show }),
    setVJ: on => toggleVJ(on, true),
    vjTouches: () => vjTouchesRef.current,
    onPlaying: on => {
      if (on) return
      // what was heard was the demo: the input still has to prove itself
      lastSoundRef.current = -Infinity
      runningSinceRef.current = -1
      setFlow('fermo')
    },
  })

  // Tap tempo from Space, the phone and MIDI: leaving auto detection is said once
  const tapBpm = useCallback((at?: number) => {
    const a = engine?.audioAnalyzer
    if (!a) return
    if (a.getBpmMode() === 'auto') pushToast('Tap: rilevamento automatico disattivato', 'bpm-manual')
    a.setBpmMode('tap')
    a.tap(at)
  }, [engine])

  // Live performance hotkeys:
  // B blackout · F freeze · [ ] master · 1-0 effects · QWER post toggles · Space tap BPM
  // Every one of those latches on a tap and is momentary on a hold — see momentary.ts.
  useEffect(() => {
    if (!engine) return
    // Shift can change e.key between down and up; e.code does not
    const downAs = new Map<string, string>()
    const onKey = (e: KeyboardEvent) => {
      if (shouldIgnoreHotkey(e)) return

      const k = e.key.toLowerCase()

      // Auto-repeat would re-press a key that is already down and overwrite
      // the state captured to go back to — and holding B should not strobe
      // the blackout either.
      if (e.repeat || momentary.isDown(k)) return
      downAs.set(e.code, k)

      // The engine is driven in the keydown itself, through the mirror refs:
      // inside a setState updater React ran it later, and twice under
      // StrictMode — so the momentary release was registered twice and dev and
      // prod behaved differently on the most critical gesture of the night.
      if (k === 'b') {
        const prev = blackoutRef.current
        blackoutRef.current = !prev
        engine.setBlackout(!prev); setBlackout(!prev)
        momentary.press(k, () => { blackoutRef.current = prev; engine.setBlackout(prev); setBlackout(prev) }, 'blackout')
      } else if (k === 'f') {
        const prev = frozenRef.current
        frozenRef.current = !prev
        engine.setFreeze(!prev); setFrozen(!prev)
        momentary.press(k, () => { frozenRef.current = prev; engine.setFreeze(prev); setFrozen(prev) }, 'freeze')
      } else if (k === 'i') {
        // The macro as a key: held it is momentary, tapped it latches — the
        // same rule as everything else. A fader you have to find in the dark
        // is not a fader you will use.
        const prev = intensityRef.current
        const next = intensityHit(prev)
        intensityRef.current = next
        engine.setIntensity(next); setIntensity(next)
        momentary.press(k, () => { const back = intensityRelease(engine.getIntensity(), prev); intensityRef.current = back; engine.setIntensity(back); setIntensity(back) }, 'intensity')
      } else if (k === ',' || k === '.' || (!e.shiftKey && (k === '/' || e.code === 'Slash'))) {
        // Beat-roll: the clocks loop over a quarter, an eighth or a sixteenth
        // of a beat. Held it stutters while you hold; tapped it latches, and
        // the same key taps it off. On IT/DE layouts Shift+7 is '/', the same
        // key that recalls look 7: the physical key next to '.' (e.code Slash,
        // '-' on IT) is the sixteenth there, Shift excluded.
        const division = k === ',' ? 4 : k === '.' ? 8 : 16
        const prev = engine.getBeatRoll() as 0 | 4 | 8 | 16
        engine.setBeatRoll(prev === division ? 0 : division)
        setBeatRollUi(engine.getBeatRoll())
        momentary.press(k, () => { engine.setBeatRoll(prev); setBeatRollUi(engine.getBeatRoll()) }, 'roll')
      } else if (k === 'p') {
        panic()
      } else if (k === 'v') {
        if (reelRef.current) reelRef.current.save()
        else pushToast('Reel spento — attivalo in PRO, pannello Uscite', 'reel')
      } else if (e.key === '?') {
        // U2.2 — Shift+/ apre/chiude direttamente la cheat sheet
        setShowCheatSheet(prev => !prev)
      } else if (e.key === '[' || e.key === ']') {
        const v = e.key === '[' ? Math.max(0, brightnessRef.current - 0.05) : Math.min(1, brightnessRef.current + 0.05)
        brightnessRef.current = v
        engine.setBrightness(v); setBrightness(v)
      } else if (!e.shiftKey && k >= '0' && k <= '9') {
        // Shift+digit is the Look Bank's, and it handles its own hold.
        const idx = k === '0' ? 9 : parseInt(k) - 1
        const effect = HOTKEY_EFFECTS[idx]
        if (effect) {
          const before = engine.getCurrentEffect()
          // the effect's name does not say that a custom shader was on top of it
          const custom = engine.isUsingCustomShader() ? engine.createPreset('prima') : null
          // "held = momentary, let go and it comes back": the Auto VJ too
          const restoreVj = captureVJ()
          toggleVJ(false)
          pickEffect(engine, effect)
          momentary.press(k, () => {
            if (custom) {
              // the look of now with the shader of before: posts and colours changed meanwhile stay
              const now = engine.createPreset('ora')
              const { customShader, customParams, customImageInputs, customImagePaths } = custom
              const params = custom.effectParams?.__custom__
              engine.applyPreset({ ...now, customShader, customParams, customImageInputs, customImagePaths,
                effectParams: { ...now.effectParams, ...(params ? { __custom__: params } : {}) } })
            } else engine.setEffect(before)
            restoreVj?.()
          }, 'scene')
        }
      } else if (k in HOTKEY_POSTS) {
        const id = HOTKEY_POSTS[k]
        const undo = postUndo(engine, id)
        engine.togglePost(id)
        momentary.press(k, undo, `post:${id}`)
      } else if (k === ' ') {
        e.preventDefault()
        tapBpm()
      }
    }

    // Hold it and it is momentary; tap it and it latches. One key, both.
    const onKeyUp = (e: KeyboardEvent) => {
      const k = downAs.get(e.code) ?? e.key.toLowerCase()
      downAs.delete(e.code)
      momentary.release(k)
    }
    // A keyup that never arrives (the window lost focus mid-hold) would leave
    // the key logically down for ever, and the next press would be ignored.
    const onBlur = () => { momentary.clear(k => !k.includes(':') || k.startsWith('look:')); downAs.clear() }

    window.addEventListener('keydown', onKey)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
      momentary.clear()
    }
  }, [engine, toggleVJ, captureVJ, panic, tapBpm])

  // Focus left on a clicked control made the hotkeys deaf: B after the master
  // fader did nothing, and Space re-pressed the BLACK or PANIC just clicked
  // (a focused button owns Space, see hotkeys.ts). A mouse click gives the
  // focus back; a keyboard activation (detail 0, :focus-visible) keeps it, so
  // Tab navigation still works. Capture: React stops some clicks bubbling.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.detail === 0) return
      const btn = (e.target as HTMLElement | null)?.closest?.('button, summary')
      if (btn instanceof HTMLElement && btn === document.activeElement) btn.blur()
      // a checkbox owns Space too; a click on its label focuses it only after
      // this capture listener, hence the deferred read
      setTimeout(() => {
        const a = document.activeElement
        if (a instanceof HTMLInputElement && (a.type === 'checkbox' || a.type === 'radio')) a.blur()
      }, 0)
    }
    // a select keeps the focus after a pick and a digit then type-aheads it
    const onChange = (e: Event) => {
      const el = e.target
      if (el instanceof HTMLSelectElement && !el.matches(':focus-visible')) el.blur()
    }
    // nor when it closes without a pick, which fires no change: see selectGivesBack
    let clicked: HTMLSelectElement | null = null
    const onDown = (e: MouseEvent) => { clicked = e.target instanceof HTMLSelectElement ? e.target : null }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab') clicked = null
      else if (selectGivesBack(e, clicked)) { e.preventDefault(); clicked?.blur() }
    }
    window.addEventListener('mousedown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('click', onClick, true)
    window.addEventListener('change', onChange, true)
    return () => {
      window.removeEventListener('mousedown', onDown, true)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('click', onClick, true)
      window.removeEventListener('change', onChange, true)
    }
  }, [])

  // What the phone shows beyond the engine snapshot: BPM mode, Auto VJ scenes,
  // loaded overlays. Pushed on change (1s tick + after every command).
  const phoneExtSig = useRef('')
  const pushPhoneExt = useCallback(() => {
    if (!engine) return
    const vj = vjRef.current
    const genre = vj.getGenre()
    const onAir = vj.getCurrentScene()?.scene
    const isf = isfLibrary().ok
    const src = engine.getCustomShaderSource()
    const ext = {
      bpmMode: engine.audioAnalyzer.getBpmMode(),
      manualBpm: Math.round(engine.audioAnalyzer.getManualBpm()),
      phase: PHASE_LABEL[vj.getPhase()],
      onlyMine: getOnlyMine(),
      scenes: loadUserScenes().filter(sc => sc.genre === genre).length,
      favs: getFavs(),
      audio: engine.audioAnalyzer.getStatus(),
      vjHeld: vj.isHeld(),
      vjFx: onAir && !onAir.shader ? onAir.effect : null,
      vjMine: !!vj.getCurrentScene()?.mine,
      keepColors: getVjPrefs().keepColors,
      vjPace: getVjPrefs().pace,
      roll: engine.getBeatRoll(),
      flash: flashLimitText(engine),
      sens: Math.round(engine.audioAnalyzer.getSensitivity() * 100) / 100,
      overlays: engine.getOverlays().filter(o => !o.id.startsWith('seq:')).slice(0, 24)
        .map(o => ({ id: o.id, name: o.name.slice(0, 40), visible: o.visible, opacity: Math.round(o.opacity * 100) / 100 })),
      overBlack: engine.hasOverBlack(),
      library: phoneLibrary(),
      // the ISF library by file name, and the one on the wall if it is one of them
      shaders: isf.map(f => f.name),
      shader: src ? isf.find(f => f.frag === src)?.name ?? null : null,
    }
    const sig = JSON.stringify(ext)
    if (sig === phoneExtSig.current) return
    phoneExtSig.current = sig
    try { window.api?.sendRemoteExt(ext) } catch (_) {}
  }, [engine])
  useEffect(() => {
    if (!engine) return
    // deliberately NOT gated on document.visibilityState like the other
    // polls below: the phone remote is meant to keep working while the
    // control window is minimized or backgrounded (that's the point of a
    // remote), so pausing this one on hide would silently break it
    refreshIsfLibrary()   // the effect panel, mounted only in some layouts, refreshes it after an import
    pushPhoneExt()
    const t = window.setInterval(pushPhoneExt, 1000)
    return () => clearInterval(t)
  }, [engine, pushPhoneExt])
  // at once, not at the next tick: the phone excludes the effect it was told is on air
  useEffect(() => { pushPhoneExt() }, [pushPhoneExt, vjStatus.effect, vjStatus.mine, vjPrefs])

  // Shared command dispatch — phone remote, OSC (via remote:cmd) and MIDI all
  // land here so every surface drives the engine identically
  // A look, the Auto VJ switch and TIENI return what puts the Auto VJ (and the mark on the look's pad) back, for a pad (MIDI, gamepad) that holds them.
  const dispatchCmd = useCallback((raw: { type: string; value?: unknown; source?: string; hold?: string; session?: string }): (() => void) | undefined => {
    if (!engine) return
    // phone, OSC and MIDI can send anything: nothing unvalidated reaches the engine
    const cmd = sanitizeCmd(raw, KNOWN)
    if (!cmd) return
    const v = cmd.value as any
    const lookWas = lastLookRef.current

    // The phone sends a press and a release, so a look or a post-FX held with
    // a thumb behaves like a held key. `hold` names the press; `release`
    // undoes it if it lasted.
    if (cmd.type === 'release') {
      const key = remoteHoldKey(v, cmd.session)
      clearTimeout(remoteHolds.get(key)); remoteHolds.delete(key); momentary.release(key, cmd.heldMs); return
    }
    // A phone that dies mid-hold never sends the release, and the strobe
    // stays on the wall. The phone retries it; past this the app lets go.
    const armHoldTimeout = (key: string) => {
      clearTimeout(remoteHolds.get(key))
      remoteHolds.set(key, setTimeout(() => { remoteHolds.delete(key); momentary.release(key) }, REMOTE_HOLD_MAX_MS))
    }
    // Renews only, never presses again: after a PANIC nothing is held, and the black must not come back
    if (cmd.type === 'holdAlive') {
      const key = remoteHoldKey(v, cmd.session)
      if (momentary.isDown(key)) armHoldTimeout(key)
      return
    }
    // Same source LookBank reads. This used to re-read the raw key by hand, so a
    // change to the key or the shape broke the phone and MIDI triggers in silence.
    // An empty slot is nothing to hold and nothing to confirm.
    const look = cmd.type === 'look' ? getLook(v)?.preset : null
    if (cmd.type === 'look' && !look) return
    if (cmd.hold) {
      const key = remoteHoldKey(cmd.hold, cmd.session)
      armHoldTimeout(key)
      if (cmd.type === 'look') {
        const before = engine.createPreset('prima del richiamo')
        const restoreVj = captureVJ()
        momentary.press(key, () => {
          setLastLook(lookWas)
          engine.applyPreset(before)
          restoreVj?.()
        }, 'look')
      } else if (cmd.type === 'post') {
        const id = v as PostId
        momentary.press(key, postUndo(engine, id), `post:${id}`)
      } else if (cmd.type === 'blackout') {
        // the same undo as the B key: back to what was on before the press
        const prev = blackoutRef.current
        momentary.press(key, () => { blackoutRef.current = prev; engine.setBlackout(prev); setBlackout(prev) }, 'blackout')
      } else if (cmd.type === 'freeze') {
        const prev = frozenRef.current
        momentary.press(key, () => { frozenRef.current = prev; engine.setFreeze(prev); setFrozen(prev) }, 'freeze')
      } else if (cmd.type === 'intensityHit') {
        const prev = engine.getIntensity()
        momentary.press(key, () => { const back = intensityRelease(engine.getIntensity(), prev); intensityRef.current = back; engine.setIntensity(back); setIntensity(back) }, 'intensity')
      } else if (cmd.type === 'beatRoll') {
        const prev = engine.getBeatRoll() as 0 | 4 | 8 | 16
        momentary.press(key, () => { engine.setBeatRoll(prev); setBeatRollUi(engine.getBeatRoll()) }, 'roll')
      }
    }

    let restoreVj: (() => void) | undefined
    switch (cmd.type) {
        case 'panic': panic(); break
        case 'panicUndo': panicUndoFn.current(); break
        case 'effect': toggleVJ(false); pickEffect(engine, v); break
        case 'shader': {
          // only a shader of the loaded library, as the effect panel offers them
          const fx = isfLibrary().ok.find(f => f.name === v)
          if (!fx) return
          if (!engine.setCustomShader(fx.frag, fx.params, fx.imageInputs, true)) {
            pushToast(`Shader "${fx.name}": ${engine.getLastShaderError() || 'errore'}`, 'isf-phone', undefined, 'err')
            return
          }
          toggleVJ(false)
          break
        }
        case 'post': engine.togglePost(v); break
        case 'postClear': engine.setActivePosts([]); break
        case 'palette': engine.setColors(v[0], v[1], v[2]); break
        case 'crossfade': engine.setCrossfade(v); break
        case 'deckB': engine.setDeckBEffect(v); break
        case 'brightness': setBrightness(v); engine.setBrightness(v); break
        case 'blackout': blackoutRef.current = !!v; setBlackout(!!v); engine.setBlackout(!!v); break
        case 'freeze': frozenRef.current = !!v; setFrozen(!!v); engine.setFreeze(!!v); break
        case 'autovj': {
          // a look picked meanwhile may have switched it off already
          restoreVj = captureVJ() ?? (() => { if (vjRef.current.isEnabled()) toggleVJ(false) })
          toggleVJ(v === '__toggle__' ? !vjRef.current.isEnabled() : !!v)
          break
        }
        case 'genre': changeVJGenre(v); break
        case 'postAmount': engine.setPostAmount(v.id, v.value); break
        case 'postMove': engine.movePost(v.id, v.delta); break
        case 'grade': engine.setGrade({ [v.key]: v.value }); break
        case 'motionBlur': engine.setMotionBlur(v); break
        case 'intensity': setIntensity(v); engine.setIntensity(v); break
        case 'lineBoost': engine.setLineBoost(v); break
        case 'presence': engine.setPresence(v); break
        case 'camera': engine.setCamera(v); break
        case 'cameraReset': engine.resetCamera(); break
        case 'blendMode': engine.setBlendMode(v); break
        case 'maskSoft': engine.setMaskSoft(v); break
        case 'param': engine.setParamValue(v.key, v.value); break
        case 'paramMap': engine.setParamMapping(v.key, v.source, v.depth, v.lfoRate); break
        case 'transitionType': engine.setTransitionType(v); break
        case 'transitionDuration': engine.setTransitionDuration(v); break
        case 'look': {
          restoreVj = captureVJ()
          toggleVJ(false)
          engine.applyPreset(look!)
          setLastLook(v)
          const backVj = restoreVj
          restoreVj = () => { backVj?.(); setLastLook(lookWas) }
          break
        }
        case 'seqStart': case 'seqNext': case 'seqPrev': case 'seqStop': seqCommand(cmd.type, v); break
        case 'paletteStep': {
          const p = stepPalette(allPalettes(), engine.createPreset('').colors, v)
          if (p) engine.setColors(p.colors[0], p.colors[1], p.colors[2])
          break
        }
        case 'bpmMode': engine.audioAnalyzer.setBpmMode(v); break
        case 'bpmScale': {
          // a detector locked on half/double tempo: same snap as the audio panel
          if (!engine.audioAnalyzer.scaleBpm(v)) { pushToast('BPM fuori da 60-300: invariato', 'bpmScale'); return }
          break
        }
        case 'bpmSet': engine.audioAnalyzer.setBpmMode('manual'); engine.audioAnalyzer.setManualBpm(v); break
        case 'videoDeck': {
          const patch = { ...v }
          if (patch.clip !== undefined && patch.clip >= engine.getVideoDeck().clips.length) delete patch.clip
          engine.setVideoDeck(patch)
          break
        }
        case 'cycle': {
          // the cycle needs two palettes at least: with none chosen it walks them all
          if (v.enabled && engine.getCyclePalettes().length < 2) engine.setCyclePalettes(allPalettes().map(p => p.colors))
          if (v.intervalMs !== undefined) engine.setCycleInterval(v.intervalMs)
          if (v.beatSync !== undefined) engine.setCycleBeatSync(v.beatSync)
          if (v.beatsPerSwitch !== undefined) engine.setCycleBeatsPerSwitch(v.beatsPerSwitch)
          if (v.enabled !== undefined) engine.setCycleEnabled(v.enabled)
          break
        }
        case 'overlay': {
          if (!engine.getOverlays().some(o => o.id === v.id)) break   // gone since the last poll
          engine.updateOverlay(v.id, { ...(v.visible !== undefined ? { visible: v.visible } : {}), ...(v.opacity !== undefined ? { opacity: v.opacity } : {}) })
          break
        }
        // a logo decodes first: the word, and the phone's list, come when it is up
        case 'overlayText': case 'overlayLibrary':
          addFromPhone(engine, cmd.type, cmd.type === 'overlayText' ? v.text : v).then(added => {
            if (!added) return
            if (cmd.source) pushToast(`${cmdToastLabel(cmd.type, v)} · ${cmd.source}`, cmd.type)
            pushPhoneExt()
          }, (err: Error) => pushToast(err.message, 'overlay-phone', undefined, 'err'))
          return
        case 'overlayRemove':
          // a playlist's graphics are its own to take down
          if (v.startsWith('seq:') || !engine.getOverlays().some(o => o.id === v)) return
          engine.removeOverlay(v)
          break
        case 'onlyMine': {
          setOnlyMine(!!v)
          vjRef.current.setUserScenes(userScenesByGenre(loadUserScenes()), !!v)
          window.dispatchEvent(new Event(USER_SCENES_EVENT))
          break
        }
        case 'saveScene': {
          const vj = vjRef.current
          const scene = sceneFromLook(engine, vj.getGenre(), vj.getPhase())
          if (typeof scene === 'string') { pushToast(scene, 'save-scene', undefined, 'err'); return }
          const list = [...loadUserScenes(), scene]
          if (!saveUserScenes(list)) {
            // not on disk = not a scene; the quota toast speaks once a minute, this one every time
            pushToast('Scena non salvata: spazio esaurito', 'save-scene', undefined, 'err')
            return
          }
          vj.setUserScenes(userScenesByGenre(list), getOnlyMine())
          window.dispatchEvent(new Event(USER_SCENES_EVENT))
          break
        }
        case 'tap': tapBpm(v); break
        // the I key, from the phone: full, or off if it was already full
        case 'intensityHit': {
          const next = intensityHit(engine.getIntensity())
          intensityRef.current = next; engine.setIntensity(next); setIntensity(next)
          break
        }
        // the , . / keys: the same division again taps it off
        case 'beatRoll': engine.setBeatRoll(engine.getBeatRoll() === v ? 0 : v); setBeatRollUi(engine.getBeatRoll()); break
        case 'vjNext':
          if (!vjRef.current.isEnabled() || vjRef.current.isHeld()) return   // nothing happened, nothing to say
          nextVJScene(); break
        case 'vjExclude': excludeFromVJ(v); break
        case 'vjInclude': setExcluded(v, false); break
        case 'keepColors': setKeepColors(v); break
        case 'vjPace': setPace(v); break
        case 'vjHold': {
          const was = vjRef.current.isHeld()
          if (!vjRef.current.isEnabled()) break
          restoreVj = () => { if (vjRef.current.isEnabled()) toggleVJHold(was) }
          toggleVJHold(v === '__toggle__' ? !was : !!v)
          break
        }
        // it says itself how it went
        case 'reelSave':
          if (reelRef.current) reelRef.current.save()
          else pushToast('Reel spento: accendilo in Uscite', 'reel')
          return
        case 'magicMap': magicMap(engine); break
        case 'transitionBeatSync': engine.setTransitionBeatSync(!!v); break
        case 'colorSpeed': engine.setColorTransitionSpeed(v); break
        case 'impact': engine.setImpact(v); break
        case 'sensitivity': engine.audioAnalyzer.setSensitivity(v); break
        // LookBank makes the thumbnail and keeps the bank; an empty slot only, the phone never overwrites
        case 'lookSave': window.dispatchEvent(new CustomEvent(SAVE_LOOK_EVENT, { detail: v })); break
    }
    // U1.4 — toast for external surfaces (phone/OSC). MIDI cmds arrive without
    // source and stay silent: MIDI is the operator's own hands.
    // Keyed on cmd.type so a slider stream collapses into one updating toast.
    // lookSave has no word here: LookBank saves later, and says itself how it went; so does vjExclude, with its Annulla
    if (cmd.source && cmd.type !== 'lookSave' && cmd.type !== 'vjExclude') pushToast(`${cmdToastLabel(cmd.type, cmd.type === 'beatRoll' ? engine.getBeatRoll() : v)} · ${cmd.source}`, cmd.type)
    if (!EXT_STABLE.has(cmd.type)) pushPhoneExt()
    return restoreVj
  }, [engine, pushPhoneExt, toggleVJ, toggleVJHold, captureVJ, changeVJGenre, nextVJScene, excludeFromVJ, panic, tapBpm])

  // The Auto VJ and a playlist would fight for the wall: the playlist wins,
  // when it starts and if the Auto VJ is turned on under it, from any surface.
  useEffect(() => {
    if (seqPlayer.playing && vjRef.current.isEnabled()) {
      toggleVJ(false)
      pushToast('Auto VJ spento: guida la scaletta', 'vj-seq')
    }
  }, [seqPlayer.playing, vjEnabled, toggleVJ])

  // The graphics that come back by themselves, once the settings are in. Before
  // the effect below, which uses up the record of the crash.
  useEffect(() => {
    if (!engine || selfTest) return
    const wall = parseResume(resumeRaw, KNOWN.genres, [])?.overlays ?? []
    return startOverlayKeep(engine, crashed ? wall.filter(o => typeof o !== 'string') : null, crashed && resumeRaw === null)
  }, [engine])

  // Back from a crash: main reloaded this window by itself, and whoever was
  // driving the wall picks up from there. Then the record is kept for the next one.
  useEffect(() => {
    if (!engine || selfTest) return
    const r = parseResume(resumeRaw, KNOWN.genres, seqNow.current.sequences)
    resumeRaw = null
    if (r) {
      if (r.vj) {
        if (r.vj.picked || r.vj.genre !== vjRef.current.getGenre()) changeVJGenre(r.vj.genre as Genre)
        setKeepColors(!!r.vj.keepColors); setPace(r.vj.pace ?? 1)
        if (r.vj.held) toggleVJHold(true)   // before, as in captureVJ
        toggleVJ(true)
        if (r.vj.pre) preDriveRef.current = r.vj.pre
      }
      if (r.seq) seqNow.current.start(seqNow.current.sequences[r.seq.index], r.seq.step)
      const back = [r.vj && 'Auto VJ', r.seq && `scaletta "${r.seq.name}"`, r.blackout && 'blackout', r.overlays.some(o => typeof o !== 'string') && 'grafiche'].filter(Boolean)
      const lost = r.overlays.filter(o => typeof o === 'string')
      const said = [back.length && `Ripresi: ${back.join(', ')}`, lost.length && `Overlay tolti dal muro, da rimettere: ${lost.join(', ')}`].filter(Boolean).join('. ')
      pushToast(`Console ripartita dopo un errore. ${said}`, 'resume', undefined, 'err')
      window.api?.logToFile?.('resume', `[Resume] ${said}`)
    }
    // main keeps the last status across a reload: with nothing resumed the phone would go on showing the Auto VJ on
    try { window.api?.sendRemoteVj({ enabled: vjRef.current.isEnabled(), genre: vjRef.current.getGenre() }) } catch (_) {}
    const upSince = performance.now()
    let black = engine.isBlackout()
    const id = setInterval(() => {
      // a BLACK held down is not a choice to keep: until the release the last settled value counts
      black = engine.isBlackout() && (black || !momentary.anyDown())
      if (performance.now() - upSince < RESUME_AFTER_MS) return
      const s = seqNow.current, vj = vjRef.current
      let index = s.playing && s.playingSeq ? s.sequences.indexOf(s.playingSeq) : -1
      // saved from the editor while it plays: another object, the same name
      if (index < 0 && s.playing) index = s.sequences.findIndex(q => q.name === s.playingSeq?.name)
      saveResume({
        vj: vj.isEnabled() && vjByDemoRef.current !== vjTouchesRef.current ? { genre: vj.getGenre(), picked: getVjPrefs().genrePicked, held: vj.isHeld(), pre: preDriveRef.current, keepColors: getVjPrefs().keepColors, pace: getVjPrefs().pace } : null,
        seq: index >= 0 ? { index, name: s.sequences[index].name, step: s.stepIndex } : null,
        blackout: black,
        // the setlist puts its own back
        overlays: describeWall(engine),
      })
    }, 1000)
    return () => clearInterval(id)
  }, [engine, changeVJGenre, toggleVJ, toggleVJHold])

  // A controller whose cable drops goes quiet with no word anywhere but the
  // MIDI panel, collapsed and Pro-only. The bottom bar is in every mode.
  const [midiLost, setMidiLost] = useState('')
  useEffect(() => {
    const check = () => {
      setMidiLost(midi.lostNames.join(', '))   // same string = no re-render
    }
    const off = midi.onChange(check)
    check()
    return off
  }, [])

  // MIDI and gamepad start with the engine, whatever the layout. They used to
  // start in MidiPanel's effect — mounted in Pro mode only — so a show run in
  // Live (or the default Simple) had dead controllers until Pro was opened
  // once, and after leaving Pro they kept a dispatch from a stale closure.
  // The ref keeps the dispatch current without restarting anything.
  const dispatchRef = useRef(dispatchCmd)
  dispatchRef.current = dispatchCmd
  useEffect(() => {
    if (!engine) return
    const d = (c: { type: string; value?: unknown }) => dispatchRef.current(c)
    void midi.start(engine, d, () => ({ autovj: vjRef.current.isEnabled(), vjhold: vjRef.current.isHeld() }))
    gamepad.start(engine, d)
    const stop = () => midi.stop()
    window.addEventListener('pagehide', stop)
    return () => { window.removeEventListener('pagehide', stop); stop() }
  }, [engine])

  // Phone remote / OSC → engine (commands arrive from the main process)
  useEffect(() => {
    if (!engine) return
    return window.api.onRemoteCommand(dispatchCmd)
  }, [engine, dispatchCmd])

  // Pro DJ Link beats → the analyzer's clock (main only listens while the mode is on)
  useEffect(() => {
    if (!engine) return
    const offBeat = window.api.onProLinkBeat(b => engine.audioAnalyzer.proLink.onBeat(b, performance.now()))
    const offDevices = window.api.onProLinkDevices(d => engine.audioAnalyzer.proLink.setDevices(d))
    const offTrack = window.api.onProLinkTrack(t => engine.noteProLinkTrack(t.trackId))
    return () => { offBeat(); offDevices(); offTrack() }
  }, [engine])

  // main gave up on a port, said once: here and not only in AudioPanel, which Live does not mount.
  // Apart from the effect above: AudioPanel can turn the listener on before the engine is there.
  useEffect(() => window.api.onProLinkError(m => pushToast(
    `Pro DJ Link non parte (${m}). Chiudi l'altro programma che usa la rete dei CDJ e riseleziona il modo.`, 'prolink-error', undefined, 'err')), [])

  // Strumenti menu: closes on Esc and on a click outside (the GIF menu never did)
  const [toolsOpen, setToolsOpen] = useState(false)
  /** the scaletta picked in the Live Regia, before it starts */
  const [liveSeq, setLiveSeq] = useState(0)
  // the list can shrink in Pro after the pick: the menu, the button and the start read the same row
  const liveIdx = Math.min(liveSeq, Math.max(0, seqPlayer.sequences.length - 1))
  const toolsRef = useRef<HTMLSpanElement>(null)
  // The focus inside the menu goes back to its button: on <body>, Space would
  // tap the tempo. Called before opening a modal, which gives it back there too.
  const closeTools = useCallback(() => {
    const box = toolsRef.current
    if (box?.contains(document.activeElement)) box.querySelector('button')?.focus()
    setToolsOpen(false)
    setGifMenu(false)
  }, [])
  useEffect(() => {
    if (!toolsOpen) return
    const onDown = (e: MouseEvent) => { if (!toolsRef.current?.contains(e.target as Node)) { setToolsOpen(false); setGifMenu(false) } }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeTools() }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [toolsOpen, closeTools])

  // The pieces that move between the top bar (Simple, Pro) and the Live rail:
  // one handler each, rendered in exactly one place per mode. beatDotRef is a
  // single ref, so the tempo block is mounted once.
  const tempo = (
    <span className="tb-tempo">
      <span
        ref={beatDotRef}
        className={`beat-dot${audioStatus === 'running' ? '' : ' beat-dot-off'}`}
        title={audioStatus === 'running' ? 'Audio attivo — lampeggia sul beat' : audioStatus === 'reconnecting' ? 'Audio perso — riconnessione…' : 'Audio fermo'}
      />
      <span className="tb-bpm" title="BPM rilevato (la modalità BPM si cambia da Regolazioni audio, in Simple o Pro)">
        <b className={audioStatus === 'running' && bpm > 0 ? '' : 'is-empty'}>{audioStatus === 'running' && bpm > 0 ? bpm : '—'}</b> BPM
      </span>
    </span>
  )
  const faders = (
    <>
      <label className="fader" title="Intensità: un comando invece di cinque cursori — a zero la scena è quella che hai impostato (I)">
        <span className="deck-label">Intensità</span>
        <input
          className="tb-master"
          type="range" min={0} max={1} step={0.01}
          value={intensity}
          style={{ '--p': `${intensity * 100}%` } as React.CSSProperties}
          onChange={e => {
            const v = parseFloat(e.target.value)
            setIntensity(v)
            engine?.setIntensity(v)
          }}
        />
        <span className="fader-value">{Math.round(intensity * 100)}%</span>
      </label>
      <label className="fader" title="Luminosità master ([ / ])">
        <span className="deck-label">Master</span>
        <input
          className="tb-master"
          type="range" min={0} max={1} step={0.01}
          value={brightness}
          style={{ '--p': `${brightness * 100}%` } as React.CSSProperties}
          onChange={e => {
            const v = parseFloat(e.target.value)
            setBrightness(v)
            engine?.setBrightness(v)
          }}
        />
        <span className="fader-value">{Math.round(brightness * 100)}%</span>
      </label>
    </>
  )
  const safety = (
    <>
      <button
        className={`btn btn-emg btn-black${blackout ? ' on' : ''}`}
        onClick={() => { const v = !blackout; setBlackout(v); engine?.setBlackout(v) }}
        aria-pressed={blackout}
        title="Blackout (B)"
      >
        BLACK<kbd className="emg-key" aria-hidden="true">B</kbd>
      </button>
      <button
        className={`btn btn-emg btn-freeze${frozen ? ' on' : ''}`}
        onClick={() => { const v = !frozen; setFrozen(v); engine?.setFreeze(v) }}
        aria-pressed={frozen}
        title="Freeze (F)"
      >
        FREEZE<kbd className="emg-key" aria-hidden="true">F</kbd>
      </button>
      <button
        className="btn btn-emg btn-panic"
        onClick={panic}
        title="PANIC — azzera post, crossfade, motion blur, intensità, beat-roll, blackout e freeze, porta il master al 100%, ferma scaletta e Auto VJ (P)"
      >
        PANIC<kbd className="emg-key" aria-hidden="true">P</kbd>
      </button>
    </>
  )
  const recButton = (
    <button
      className={`btn btn-sm${recording ? ' btn-danger' : mode === 'live' ? '' : ' btn-icon'}`}
      onClick={toggleRecording}
      title={recording ? 'Ferma e salva la registrazione' : 'Registra la preview in Download'}
      aria-label={recording ? 'Ferma e salva la registrazione' : 'Registra la preview in Download'}>
      {recording ? <><IconStop /> REC <RecTime /></> : <><IconRecord />{mode === 'live' ? ' Registra' : ''}</>}
    </button>
  )

  // in the title too: on a narrow bar the chip is only its icon
  const outputLabel = outputInfo
    ? `Output · ${outputInfo.display}${outputInfo.fullscreen ? ' · FS' : ''}${(outputInfo.count ?? 1) > 1 ? ` +${(outputInfo.count ?? 1) - 1}` : ''}`
    : ''

  return (
    <div className={`app-layout mode-${mode}`}>
      {/* modals get a boundary each, like the panels: a throw in one must not take App (and the engine) down */}
      {flashNotice && <PanelBoundary name="Luci lampeggianti"><FlashNotice first={flashNotice === 'start'} onClose={() => setFlashNotice(null)} /></PanelBoundary>}
      {showOnboarding && !flashNotice && <PanelBoundary name="Configurazione"><Onboarding onDone={finishOnboarding} /></PanelBoundary>}
      {showRemote && <PanelBoundary name="Remote"><RemoteModal onClose={() => setShowRemote(false)} /></PanelBoundary>}
      {showSoundcheck && (
        <PanelBoundary name="Soundcheck">
          <Soundcheck engine={engine} outputRes={outputRes} onClose={() => setShowSoundcheck(false)} />
        </PanelBoundary>
      )}
      {showHelpMenu && (
        <PanelBoundary name="Aiuto">
          <HelpMenu
            engine={engine}
            outputs={outputs}
            showOn={vjEnabled || seqPlayer.playing || recording || !!outputInfo?.anyFullscreen}
            onShortcuts={() => { setShowHelpMenu(false); setShowCheatSheet(true) }}
            onGuide={() => { setShowHelpMenu(false); setShowQuickGuide(true) }}
            onOnboarding={() => { setShowHelpMenu(false); setShowOnboarding(true) }}
            onFlashNotice={() => { setShowHelpMenu(false); setFlashNotice('help') }}
            onClose={() => setShowHelpMenu(false)}
          />
        </PanelBoundary>
      )}
      {showCheatSheet && <PanelBoundary name="Scorciatoie"><CheatSheet onClose={() => setShowCheatSheet(false)} /></PanelBoundary>}
      {showQuickGuide && <PanelBoundary name="Guida"><QuickGuide onClose={() => setShowQuickGuide(false)} /></PanelBoundary>}

      {/* Top bar: one row. Identity · mode · faders · BLACK FREEZE PANIC · output · tools.
          In Live the faders and the trio live in the rail on the right and the
          tools fold into the Strumenti menu, so nothing moves during a set. */}
      <div className="top-bar">
        <div className="tb-group">
          <span className="tb-eye"><IconLogo /></span>
          <h1 className="title">DJtoGraphikz</h1>
          {mode !== 'live' && tempo}
        </div>

        {/* Simple / Pro / Live switch */}
        <div className="tb-group">
          <div className="mode-switch">
            <button
              className={mode === 'simple' ? 'active' : ''}
              aria-pressed={mode === 'simple'}
              onClick={() => changeMode('simple')}
              title="Modalità Simple — controlli essenziali"
            >
              Simple
            </button>
            <button
              className={mode === 'pro' ? 'active' : ''}
              aria-pressed={mode === 'pro'}
              onClick={() => changeMode('pro')}
              title="Modalità Pro — tutti i pannelli"
            >
              Pro
            </button>
            <button
              className={mode === 'live' ? 'active' : ''}
              aria-pressed={mode === 'live'}
              onClick={() => changeMode('live')}
              title="Modalità Live — preview, Look Bank e regia (tempo, Auto VJ, scalette)"
            >
              Live
            </button>
          </div>
        </div>

        {mode !== 'live' && (
          <>
            <div className="tb-group tb-faders">{faders}</div>
            <div className="tb-group tb-safety">{safety}</div>
          </>
        )}
        {seqPlayer.playing && seqPlayer.playingSeq && mode !== 'live' && (
          // a playlist started from the phone drove the wall with no trace in Simple
          <button
            className="btn btn-sm"
            style={{ maxWidth: 180 }}
            onClick={stopSeq}
            title="Ferma la scaletta"
          >
            <IconStop size={12} /><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{seqPlayer.playingSeq.name} {seqPlayer.stepIndex + 1}/{seqPlayer.playingSeq.steps.length}</span>
          </button>
        )}

        <div className="spacer" />

        <div className="tb-group tb-right">
          {/* foto / registra / telefono: in barra solo se c'e' posto, altrimenti
              dentro Strumenti (CSS .tb-quick / .tb-menu-quick) — mai sopra PANIC */}
          {mode !== 'live' && (
            <span className="tb-quick">
              <button className="btn btn-sm btn-icon" onClick={screenshot} title="Screenshot PNG" aria-label="Screenshot PNG">
                <IconCamera />
              </button>
              {!recording && recButton}
              <button className="btn btn-sm btn-icon" onClick={() => setShowRemote(true)} title="Remote dal telefono (QR + codice)" aria-label="Remote dal telefono (QR + codice)">
                <IconPhone />
              </button>
            </span>
          )}
          {recording && recButton}
          {outputInfo && (outputInfo.open ? ((outputInfo.count ?? 1) < outputs.length ? (
            // a secondary wall that closed or crashed out: main recreates the missing ones on the list.
            // In place of the chip, which clips its content
            <button className="btn btn-sm output-reopen" onClick={() => window.api?.reopenOutput?.()}
              title={`${outputInfo.waiting?.length
                ? `Uscita ${outputInfo.waiting.join(', ')}: schermo non collegato o già usato da un'altra uscita`
                : "Un'uscita secondaria è chiusa — riaprila"} (${outputLabel})`}>
              Riapri uscite
            </button>
          ) : (
            <span className="chip output-chip" title={outputLabel}>
              <IconMonitor size={14} />
              <span className="output-chip-name">{outputLabel}</span>
            </span>
          )) : (
            <button
              className="btn btn-sm output-reopen"
              onClick={() => window.api?.reopenOutput?.()}
              title="La finestra di output è chiusa — riaprila"
            >
              <IconMonitor size={14} />
              Riapri output
            </button>
          ))}
          <span className="tb-tools" ref={toolsRef}>
            <button
              className={`btn btn-sm${toolsOpen ? ' active' : ''}`}
              onClick={() => setToolsOpen(o => !o)}
              aria-expanded={toolsOpen}
              title="Strumenti: foto, registrazione, GIF, reel, telefono, soundcheck, uscita"
            >
              {gifBusy ?? 'Strumenti'} <IconChevronDown size={12} />
            </button>
            {toolsOpen && (
              <div className="tb-menu">
                <span className={`tb-menu-quick${mode === 'live' ? ' always' : ''}`}>
                  <button className="btn btn-sm" onClick={screenshot} title="Screenshot PNG"><IconCamera /> Foto</button>
                  {!recording && (
                    <button className="btn btn-sm" onClick={toggleRecording} title="Registra la preview in Download"><IconRecord /> Registra</button>
                  )}
                  <button className="btn btn-sm" onClick={() => { closeTools(); setShowRemote(true) }} title="Remote dal telefono (QR + codice)"><IconPhone /> Telefono</button>
                </span>
                <button className="btn btn-sm" disabled={!!gifBusy}
                  onClick={() => setGifMenu(m => !m)}
                  title="Esporta una GIF in loop dalla preview"
                  aria-expanded={gifMenu}>
                  {gifBusy ?? 'GIF…'}
                </button>
                {gifMenu && (
                  <div className="tb-menu-sub">
                    <label>Durata
                      <select value={gifOpt.secs} disabled={gifOpt.bars && bpm > 0}
                        onChange={e => setGifOpt(o => ({ ...o, secs: +e.target.value }))}>
                        {[3, 5, 8].map(s => <option key={s} value={s}>{s} s</option>)}
                      </select>
                    </label>
                    <label>Larghezza
                      <select value={gifOpt.width} onChange={e => setGifOpt(o => ({ ...o, width: +e.target.value }))}>
                        {[320, 480, 640].map(s => <option key={s} value={s}>{s} px</option>)}
                      </select>
                    </label>
                    <label title={bpm > 0 ? 'Cattura 1-2 battute esatte al BPM corrente: il loop non scatta' : 'BPM non rilevato: usa i secondi'}>
                      <input type="checkbox" checked={gifOpt.bars} disabled={!(bpm > 0)}
                        onChange={e => setGifOpt(o => ({ ...o, bars: e.target.checked }))} />
                      Loop a battuta
                    </label>
                    <button className="btn btn-sm btn-primary" onClick={() => { closeTools(); startGif() }}>Cattura GIF</button>
                  </div>
                )}
                {reelArmed && (
                  <button className="btn btn-sm" onClick={() => reelRef.current?.save()}
                    title="Reel armato: salva gli ultimi 15–30 s in 9:16 (V)">
                    <span style={{ color: 'var(--state-on)' }}>●</span> Salva reel
                  </button>
                )}
                <button className="btn btn-sm" onClick={() => { closeTools(); setTestCard(false); setShowSoundcheck(true) }} title="Soundcheck: ingresso, proiettore, fps, DMX, telefono e disco in pochi secondi">
                  Soundcheck
                </button>
                {newVersion && (
                  <button className="btn btn-sm" onClick={() => { closeTools(); window.api?.openReleasesPage?.() }}
                    title="Apre la pagina di download nel browser">
                    Nuova versione {newVersion}: scarica
                  </button>
                )}
                {displays.length > 1 && (
                  <label>Output su
                    <select
                      className="tb-select"
                      value={primaryOut.displayId ?? ''}
                      onChange={e => {
                        const id = parseInt(e.target.value)
                        if (!isNaN(id)) setOutputs(outputs.map((o, i) => i === 0 ? { ...o, displayId: id } : o))
                      }}
                      title="Sposta la finestra di output su un display"
                    >
                      <option value="" disabled>Output su…</option>
                      {primaryOut.displayId !== null && !displays.some(d => d.id === primaryOut.displayId) && <option value={primaryOut.displayId}>Schermo non collegato</option>}
                      {displays.map(d => (
                        <option key={d.id} value={d.id}>{d.label}{d.primary ? ' (primario)' : ''}</option>
                      ))}
                    </select>
                  </label>
                )}
                <label>Risoluzione
                  <select
                    className="tb-select"
                    value={outputRes}
                    onChange={e => {
                      const [w, h] = e.target.value.split('x').map(Number)
                      setOutputs(outputs.map((o, i) => i === 0 ? { ...o, width: w, height: h } : o))
                    }}
                    title="Risoluzione di uscita del proiettore"
                  >
                    <option value="1280x720">720p</option>
                    <option value="1920x1080">1080p</option>
                    <option value="2560x1440">1440p</option>
                    <option value="3840x2160">4K</option>
                    {/* the Uscite panel allows any size — never show a wrong value here */}
                    {!['1280x720', '1920x1080', '2560x1440', '3840x2160'].includes(outputRes) && (
                      <option value={outputRes}>{outputRes}</option>
                    )}
                  </select>
                </label>
                <button
                  className="btn btn-sm"
                  onClick={() => {
                    window.api?.toggleOutputFullscreen()
                    // fullscreen flips have no dedicated event — re-read after the switch
                    setTimeout(refreshOutputInfo, 400)
                  }}
                  title="Fullscreen della finestra di output. Se copre la console, Esc la riporta in finestra">
                  <IconFullscreen /> Fullscreen output
                </button>
              </div>
            )}
          </span>
          <button
            className="btn btn-sm btn-icon"
            onClick={() => { refreshOutputInfo(); setShowHelpMenu(v => !v) }}
            title="Aiuto — scorciatoie, guida, configurazione (?)"
           aria-label="Aiuto — scorciatoie, guida, configurazione (?)">
            <IconHelp />
          </button>
        </div>
      </div>

      {/* Banners: one stack. Static in Simple and Pro; in Live it floats over
          the monitor, so pads and rail never move while something is wrong. */}
      <div className="banner-stack" role="alert">
      {gpuLost && <div className="audio-banner"><IconWarning size={14} />Preview persa (contesto grafico), ripristino in corso… controlla anche il proiettore</div>}
      {/* U1.2 — slim static banner: layout shifts once, no overlay on the preview */}
      {audioStatus === 'reconnecting' && (
        <div className="audio-banner"><IconWarning size={14} />Audio perso — riconnessione in corso…</div>
      )}
      {demo.playing && (
        <div className="audio-banner" style={{ justifyContent: 'space-between' }}>
          Stai ascoltando il brano demo
          <button className="btn btn-sm" onClick={demo.stop} title="Ferma il brano demo e torna all'ingresso di prima">Ferma</button>
        </div>
      )}
      {/* a standing condition, so a banner and not a toast; clears by itself when the input is back */}
      {audioFallback && <div className="audio-banner"><IconWarning size={14} />{audioFallback}</div>}
      {/* Simple says it on the preview itself */}
      {mode !== 'simple' && silentInput && audioStatus === 'running' && (
        <div className="audio-banner">
          <IconWarning size={14} />Nessun segnale da «{engine?.audioAnalyzer.currentLabel || engine?.audioAnalyzer.getFileName() || 'ingresso audio'}» — controlla il cavo, il volume in uscita dal mixer o l’ingresso scelto
        </div>
      )}
      {/* Live has no Audio panel: an input that never came up (permission,
          card busy) had only a grey dot. A stop by the user is not a condition. */}
      {mode === 'live' && engine && audioStatus === 'stopped' && !engine.audioAnalyzer.isUserStopped() && (
        <div className="audio-banner" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--s5)' }}>
          <span className="u-row" style={{ gap: 'var(--s2)' }}><IconWarning size={14} />Audio fermo{engine.audioAnalyzer.lastError ? `. ${audioErrorHelp({ name: engine.audioAnalyzer.lastError.split(':')[0], message: engine.audioAnalyzer.lastError }, 'Errore audio')} Premi Riprova.` : ''}</span>
          <button className="btn btn-sm" onClick={() => {
            const a = engine.audioAnalyzer, s = loadAudioSettings()
            // start() rebuilds the graph: the saved settings go back in after it
            listAudioInputs().catch(() => [] as MediaDeviceInfo[]).then(inputs => a.start(savedInput(inputs, s) || undefined)).then(() => {
              a.setSensitivity(s.sensitivity ?? 0.5); a.setInputGain(s.inputGain ?? 1)
              a.setBpmMode(s.bpmMode ?? 'auto'); a.setManualBpm(s.manualBpm ?? 128)
            }).catch(err => pushToast(audioErrorHelp(err, 'Audio non avviato'), 'audio-retry', undefined, 'err'))
          }}>Riprova</button>
        </div>
      )}

      {testCard && (
        <div className="audio-banner" style={{ justifyContent: 'space-between' }}>
          <span className="u-row" style={{ gap: 'var(--s2)' }}><IconWarning size={14} />Immagine di prova in onda</span>
          <button className="btn btn-sm" onClick={() => setTestCard(false)} title="Riporta lo show su tutte le uscite">Togli</button>
        </div>
      )}

      {/* The projector must never be black without saying why: a blackout left
          on (or the master pulled down) looked exactly like a broken output. */}
      {(blackout || brightness < 0.05) && !testCard && (   // the card is on the wall also in BLACK
        <div className="black-banner">
          <span>
            <IconMonitorOff size={16} /> <strong>PROIETTORE NERO</strong> — {blackout ? `blackout attivo (tasto B)${logoOnBlack ? ', resta visibile il logo' : ''}` : 'master a 0%'}
          </span>
          <button
            className="btn btn-sm"
            onClick={() => {
              if (blackout) { setBlackout(false); engine?.setBlackout(false) }
              if (brightness < 0.05) {
                // a ~0.4 s ramp to the last master: a dark room is never slammed to full
                // from the engine: React is still at 0 mid-ramp, and a second click went back to black
                const from = engine?.getBrightness() ?? brightness, to = lastMasterRef.current, t0 = performance.now()
                const step = (now: number) => {
                  const k = Math.min(1, (now - t0) / 400), v = from + (to - from) * k
                  // the engine ramps per frame; React hears only the end (was ~24 App renders)
                  engine?.setBrightness(v)
                  if (k < 1) requestAnimationFrame(step)
                  else setBrightness(to)
                }
                requestAnimationFrame(step)
              }
            }}
          >
            Ripristina
          </button>
        </div>
      )}
      </div>

      {/* Main layout — U4.1: in live niente sidebar, solo preview + Look Bank */}
      <div className={`main-area${mode === 'live' ? ' live-layout' : ''}`}>
        {/* Left sidebar */}
        {mode !== 'live' && (
        <div className={`sidebar${mode === 'simple' ? ' sidebar-wide' : ''}`}>
          {/* one PanelBoundary per panel: a panel that throws must not unmount App, which owns the engine */}
          {mode === 'simple' ? (
            <PanelBoundary name="Semplice">
              <SimplePanel
                vjEnabled={vjEnabled}
                vjGenre={vjGenre}
                vjStatus={shownStatus}
                vjHeld={vjHeld}
                onVJToggle={toggleVJ}
                onVJGenre={changeVJGenre}
                onVJHold={toggleVJHold}
                onVJNext={nextVJScene}
                onVJExclude={excludeFromVJ}
                flow={flow}
                demo={demo.playing}
                bpm={bpm}
                audio={
                  <PanelBoundary key={panelEpoch} name="Audio">
                    <AudioPanel engine={engine} phase={vjEnabled ? vjStatus.phase : null} variant="simple" onDemo={canDemo ? demo.start : undefined} />
                  </PanelBoundary>
                }
              />
            </PanelBoundary>
          ) : (
            <>
              <PanelBoundary key={panelEpoch} name="Audio">
                <AudioPanel engine={engine} phase={vjEnabled ? vjStatus.phase : null} onDemo={canDemo ? demo.start : undefined} />
              </PanelBoundary>
              {!fxCenter && <PanelBoundary name="Effetti"><EffectPanel engine={engine} onManual={onManual} /></PanelBoundary>}
              <PanelBoundary name="Auto VJ">
                <AutoVJPanel
                  engine={engine}
                  vj={vjRef.current}
                  vjEnabled={vjEnabled}
                  vjGenre={vjGenre}
                  vjStatus={shownStatus}
                  vjHeld={vjHeld}
                  onToggle={toggleVJ}
                  onGenre={changeVJGenre}
                  onHold={toggleVJHold}
                  onNext={nextVJScene}
                  onExclude={excludeFromVJ}
                />
              </PanelBoundary>
            </>
          )}
        </div>
        )}
        {mode === 'pro' && (
          <Splitter name="--w-left" target=".mode-pro .sidebar" axis="x" min={220}
            max={() => Math.min(560, window.innerWidth * 0.3)} label="Larghezza della colonna sinistra" />
        )}

        {/* Center — Preview (+ deck crossfader in pro, Look Bank in live) */}
        <div className={`center-area${fxCenter ? ' center-fx-on' : ''}`}>
          {/* always present (display:contents outside the Pro bench): the canvas never remounts, the WebGL context lives */}
          <div className="stage-row">
          <div className={`preview-container${previewCompact && mode !== 'live' ? ' compact' : ''}`}
               data-wall={wallState}
               style={{ '--out-aspect': `${sceneSize.width} / ${sceneSize.height}` } as React.CSSProperties}>
            <canvas ref={canvasRef} className="preview-canvas" />
            {mode !== 'live' && (
              <button
                className="btn preview-toggle"
                onClick={togglePreviewCompact}
                title={previewCompact ? 'Espandi la preview' : 'Riduci la preview (i pannelli prendono lo spazio)'}
              >
                {previewCompact ? <><IconChevronUp size={12} /> espandi</> : <><IconChevronDown size={12} /> riduci</>}
              </button>
            )}
            {/* U4.2 — bordo che lampeggia sul beat (opacity via DOM diretto) */}
            <div ref={beatFlashRef} className="beat-flash" />
            {mode === 'simple' && flow !== 'sento' && (
              // over the control canvas only: the DOM never reaches the output, a screenshot or a recording
              <span className="preview-note">{flow === 'fermo' ? 'Audio fermo: premi Ascolta la musica' : 'Silenzio: fai partire un brano'}</span>
            )}
            <span className="preview-label">
              {wallState !== 'air' && <span className={`air-tag ${wallState}`}>{WALL_LABEL[wallState]}{wallState === 'black' && logoOnBlack && ' + logo'}</span>}
              {outputInfo?.open ? outputInfo.display : 'proiettore non collegato'}
            </span>
          </div>
          {fxCenter && (
            <Splitter name="--w-preview" target=".center-fx-on .preview-container" axis="x" min={200}
              max={() => (document.querySelector('.center-fx-on .stage-row')?.clientWidth ?? 1200) - 240}
              label="Larghezza della preview" />
          )}
          {mode === 'simple' && (
            <SimpleDeck engine={engine} vjEnabled={vjEnabled} onVJToggle={toggleVJ} tab={simpleTab} onTab={setSimpleTab} />
          )}
          {engine && (
            // mounted in every mode, hidden under the other Simple tabs: it keeps the Shift+1-0 listener
            <div className="live-lookbank" hidden={mode === 'simple' && simpleTab !== 'look'}>
              <PanelBoundary name="Look Bank"><LookBank engine={engine} onManual={onManual} last={lastLook} setLast={setLastLook} bare={mode !== 'pro'} compactEmpty={mode === 'simple'} /></PanelBoundary>
            </div>
          )}
          </div>
          {fxCenter && (
            <Splitter name="--h-stage" target=".center-fx-on .stage-row" axis="y" min={160}
              max={() => Math.round(window.innerHeight * 0.6)} label="Altezza di preview e Look Bank" />
          )}
          {mode === 'pro' && <PanelBoundary name="Deck"><DeckPanel engine={engine} /></PanelBoundary>}
          {fxCenter && <div className="center-fx"><PanelBoundary name="Effetti"><EffectPanel engine={engine} onManual={onManual} /></PanelBoundary></div>}
          {mode === 'live' && (
            <>
              {/* Regia: who is driving the wall — tempo, Auto VJ, scaletta. Same
                  data the top bar and the panels already have, nothing new at audio rate. */}
              <div className="live-director">
                <div className="ld-row ld-tempo">
                  <span className="ld-label">Tempo</span>
                  {tempo}
                </div>
                <div className="ld-row">
                  <span className="ld-label">Auto VJ</span>
                  <div className="u-row">
                    <button
                      className={`btn ${vjEnabled ? 'btn-primary' : ''}`}
                      style={{ flex: 1 }}
                      onClick={() => toggleVJ(!vjEnabled)}
                      aria-pressed={vjEnabled}
                      title={vjEnabled ? 'Auto VJ acceso: clic per spegnerlo' : 'Auto VJ spento: clic per riaccenderlo'}
                    >
                      {vjEnabled ? 'Acceso' : 'Spento'}
                    </button>
                    <button
                      className={`btn${vjHeld ? ' is-armed' : ''}`}
                      disabled={!vjEnabled}
                      onClick={() => toggleVJHold(!vjHeld)}
                      aria-pressed={vjHeld}
                      title="Tiene fermo il look attuale — fasi e palette continuano a seguire la musica sotto"
                    >
                      {vjHeld ? 'Riprendi' : 'Tieni'}
                    </button>
                    <button
                      className="btn"
                      disabled={!vjEnabled || vjHeld}
                      onClick={nextVJScene}
                      aria-label="Prossima scena"
                      title="Prossima scena: cambia subito, senza aspettare la fine della frase"
                    >
                      Prossima
                    </button>
                  </div>
                  <div className="u-hint ld-now">
                    {vjEnabled ? `${PHASE_LABEL[vjStatus.phase]} · ora: ${shownStatus.label || '—'}` : lastGenre ? `Riparte da ${GENRE_CONFIGS[lastGenre].label}` : 'Comandi tu'}
                  </div>
                </div>
                <div className="ld-row">
                  <span className="ld-label">Scaletta</span>
                  <select
                    value={seqPlayer.playing && seqPlayer.playingSeq ? seqPlayer.sequences.indexOf(seqPlayer.playingSeq) : liveIdx}
                    onChange={e => setLiveSeq(+e.target.value)}
                    disabled={seqPlayer.playing}
                    title="Scaletta da avviare"
                  >
                    {seqPlayer.sequences.length === 0 && <option value={-1}>Nessuna scaletta</option>}
                    {seqPlayer.sequences.map((sq, i) => <option key={i} value={i}>{sq.name} · {sq.steps.length}</option>)}
                  </select>
                  <div className="u-row">
                    <button className="btn" disabled={!seqPlayer.playing} onClick={seqPlayer.prev} title="Passo precedente" aria-label="Passo precedente"><IconPrev size={14} /></button>
                    <button
                      className={`btn${seqPlayer.playing ? ' btn-primary' : ''}`}
                      style={{ flex: 1 }}
                      disabled={!seqPlayer.playing && !seqPlayer.sequences[liveIdx]}
                      onClick={() => seqPlayer.playing ? stopSeq() : seqPlayer.start(seqPlayer.sequences[liveIdx])}
                      title={seqPlayer.playing ? 'Ferma la scaletta' : 'Avvia la scaletta (spegne l\'Auto VJ)'}
                    >
                      {seqPlayer.playing && seqPlayer.playingSeq ? `Ferma · ${seqPlayer.stepIndex + 1}/${seqPlayer.playingSeq.steps.length}` : 'Avvia'}
                    </button>
                    <button className="btn" disabled={!seqPlayer.playing} onClick={seqPlayer.next} title="Passo successivo" aria-label="Passo successivo"><IconNext size={14} /></button>
                  </div>
                </div>
              </div>
              {/* Rail: faders and the trio in the same corner at every window size */}
              <div className="live-rail">
                <div className="live-faders">{faders}</div>
                <div className="live-safety">{safety}</div>
              </div>
            </>
          )}
        </div>

        {/* Right sidebar — pro only */}
        {mode === 'pro' && (
          // A rail of tabs with one drawer: the ten headers are always in view, the
          // open panel's body is the drawer on their left. Order follows the show:
          // what goes on the wall, how it reacts, where it comes out.
          <>
          <Splitter name="--w-drawer" target=".sidebar-right .panel-body" axis="x" dir={-1} min={240}
            max={() => Math.min(680, window.innerWidth * 0.3)}
            label="Larghezza del pannello di destra" className="splitter-drawer" />
          <div className="sidebar-right">
            <div className="rail-label">Scena</div>
            <PanelBoundary name="Overlay"><OverlayPanel engine={engine} onManual={onManual} /></PanelBoundary>
            <PanelBoundary name="Scalette"><PresetPanel engine={engine} player={seqPlayer} onManual={onManual} /></PanelBoundary>
            <PanelBoundary name="Shader"><ShaderEditor engine={engine} onManual={onManual} /></PanelBoundary>
            <div className="rail-label">Reazione</div>
            <PanelBoundary name="Impatto"><ImpactPanel engine={engine} /></PanelBoundary>
            <PanelBoundary name="Camera"><CameraPanel engine={engine} /></PanelBoundary>
            <div className="rail-label">Impianto</div>
            <PanelBoundary name="Uscite"><OutputsPanel engine={engine} displays={displays} outputs={outputs} onChange={setOutputs} /></PanelBoundary>
            <PanelBoundary name="Mapping">
              <MappingPanel engine={engine} outputs={outputs} onChange={setOutputs}
                selected={mappingSel} onSelect={setMappingOut}
                testCard={testCard} onTestCard={setTestCard} showRunning={vjEnabled || seqPlayer.playing} />
            </PanelBoundary>
            <PanelBoundary key={panelEpoch} name="DMX"><DmxPanel engine={engine} /></PanelBoundary>
            <PanelBoundary name="MIDI"><MidiPanel engine={engine} /></PanelBoundary>
            <PanelBoundary name="Posti"><VenuePanel capture={captureVenue} apply={applyVenue} /></PanelBoundary>
          </div>
          </>
        )}
      </div>

      {/* Bottom status bar */}
      <div className="bottom-bar">
        <FpsLabel engine={engine} />
        <span>|</span>
        <span>{outputRes}</span>
        <FlashLimitBadge engine={engine} />
        {blackout && <><span>|</span><span style={{ color: 'var(--danger)' }}>BLACKOUT</span></>}
        {frozen && <><span>|</span><span style={{ color: 'var(--state-frozen)' }}>FREEZE</span></>}
        {beatRoll > 0 && <><span>|</span><span style={{ color: 'var(--warning)' }}>ROLL 1/{beatRoll}</span></>}
        {recording && <><span>|</span><span style={{ color: 'var(--danger)' }}>REC</span></>}
        {midiLost && <><span>|</span><span style={{ color: 'var(--warning)' }}>MIDI scollegato: {midiLost}</span></>}
        <div className="spacer" />
        <label className="beatflash-toggle tb-extra" title="Flash del bordo preview a ogni beat">
          <input
            type="checkbox"
            checked={beatFlash}
            onChange={e => {
              setBeatFlash(e.target.checked)
              writeString(BEATFLASH_KEY, e.target.checked ? '1' : '0')
            }}
          />
          flash beat
        </label>
        <span className="bb-keys tb-extra" title="Scorciatoie da tastiera">B blackout · F freeze · P panic · [ ] master · 1-0 effetti · QWER post · I intensità · Space tap · tieni premuto = momentaneo</span>
      </div>

      <Toasts />
    </div>
  )
}

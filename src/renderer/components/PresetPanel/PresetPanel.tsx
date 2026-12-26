import React, { useState, useCallback, useEffect, useRef } from 'react'
import { readJson, writeJson } from '../../storage'
import { TRANSITIONS } from '../../catalog'
import type { Engine, Preset, EffectId, TransitionType } from '@engine/Engine'
import { presetShapeOk } from '@engine/EffectParams'
import { loadLooks, makeThumb, type SavedLook } from '../../looks'
import {
  migrateAll, migrate, clampHold, moveStep, totalHold, indexAfterRemoval, indexAfterInsert,
  packSequences, readBundle, usedMedia, localizeSequences, missingImages, nextTask, MEDIA_CAP_BYTES, BUNDLE_FILE_CAP_BYTES, type LibraryFile,
  usesHold, HOLD_LIMITS, MODE_LABELS, type Sequence, type SequenceStep, type SequenceMode, type StepOverlay,
} from './sequences'
import { readStepImage, reportMissingGraphic, type SequencePlayer } from './useSequencePlayer'
import { PluginPanel } from './PluginPanel'
import { applyPresetChecked } from './pluginApply'
import { enterStep, clearStepOverlays, paramsFromScreen } from './sequencePlayer'
import { IMAGE_RE } from '../OverlayPanel/OverlayPanel'
import type { LibraryItem } from '../../overlayLibrary'
import { pushToast } from '../Toasts/Toasts'
import { Panel } from '../Panel/Panel'
import { effectLabel } from '../../catalog'
import { SliderRow } from '../SliderRow/SliderRow'
import { saveBlob } from '../../download'
import { IconArrowDown, IconArrowUp, IconClose, IconDuplicate, IconEdit, IconPlay, IconStop } from '../Icons/Icons'

interface PresetPanelProps {
  engine: Engine | null
  player: SequencePlayer
  /** a pick by hand takes the wall from the Auto VJ */
  onManual?: () => void
}


const STORAGE_KEY_PRESETS = 'djtographikz-presets'
const MEDIA_CAP_MB = MEDIA_CAP_BYTES / (1024 * 1024)

/**
 * readBundle in a worker: the window keeps painting while a big export is
 * parsed. A worker that cannot start falls back to reading it here.
 * Rejects on a file that is not JSON.
 */
function unpackInWorker(file: File): ReturnType<typeof readBundle> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./unpack.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<{ ok: Awaited<ReturnType<typeof readBundle>> | null }>) => {
      worker.terminate()
      if (e.data.ok) resolve(e.data.ok)
      else reject(new Error('File non leggibile'))
    }
    worker.onmessageerror = () => { worker.terminate(); reject(new Error('File non leggibile')) }
    worker.onerror = (e) => { e.preventDefault(); worker.terminate(); readBundle(file).then(resolve, reject) }
    worker.postMessage(file)
  })
}

/**
 * A preset as this app writes it. An imported file used to be checked on its
 * first element only and saved whole: one entry without colors crashed the
 * list's render (p.colors.map) — and, already persisted, crashed it again at
 * every start. Engine.applyPreset reads colors[0] too.
 */
const isPreset = (p: any): p is Preset =>
  !!p && typeof p === 'object' && typeof p.name === 'string' && typeof p.effect === 'string'
  && presetShapeOk(p)

function loadPresets(): Preset[] {
  const raw = readJson<unknown>(STORAGE_KEY_PRESETS, [])
  return Array.isArray(raw) ? raw.filter(isPreset) : []
}

/**
 * Returns false when the write did not happen. Presets carry custom shaders and
 * every effect's params, so the quota is a real limit — and the caller must not
 * put the preset on screen until this says yes.
 */
function savePresetsToStorage(presets: Preset[]): boolean {
  return writeJson(STORAGE_KEY_PRESETS, presets)
}

// The draft lives in this panel, which Pro alone mounts: a hop to Live to
// check the wall threw the unsaved playlist away. Module memory, no storage.
// shortcut: lost on restart, by design (quota); persist to disk if asked for.
let kept: { draft: Sequence; index: number } | null = null

// each removal has its own toast and its own undo: the row below slides under
// the pointer, and a key made of the index merged two deletions into one
let removals = 0

function PresetPanelImpl({ engine, player, onManual }: PresetPanelProps) {
  const { sequences, persist, playingSeq, stepIndex, playing, step, stop: stopSequence, replace, next: seqNext, prev: seqPrev } = player
  const [tab, setTab] = useState<'presets' | 'playlist' | 'plugin'>('presets')

  // Presets
  const [presets, setPresets] = useState<Preset[]>(loadPresets)
  const [presetName, setPresetName] = useState('')
  // the undo toasts read the list as it is when clicked, not as it was when
  // the toast was made: a preset saved in between used to be undone with it
  const presetsRef = useRef(presets)
  presetsRef.current = presets
  const sequencesRef = useRef(sequences)
  sequencesRef.current = sequences

  // Sequences (saved) + the one open in the editor
  const [draft, setDraft] = useState<Sequence>(() => kept?.draft ?? ({
    name: '', steps: [], loop: true, mode: 'timer', defaultHold: 8,
  }))
  // index into `sequences` when the draft came from a saved one — that is what
  // makes Salva overwrite instead of piling up a new copy every time
  const [editingIndex, setEditingIndex] = useState(() => kept && kept.index < sequences.length ? kept.index : -1)
  useEffect(() => { kept = { draft, index: editingIndex } }, [draft, editingIndex])

  // Looks available as sources for new steps
  const [looks, setLooks] = useState<(SavedLook | null)[]>(loadLooks)
  const [showLookPicker, setShowLookPicker] = useState(false)

  // Step graphics editor: which step has its picker open, the image library,
  // the text being typed, and which step is on screen as a trial
  const [pickerFor, setPickerFor] = useState(-1)
  const [library, setLibrary] = useState<LibraryItem[]>([])
  const [stepText, setStepText] = useState('')
  const [stepTextColor, setStepTextColor] = useState('#ffffff')
  const [trialStep, setTrialStep] = useState(-1)

  const dragFrom = useRef(-1)
  const [dragOver, setDragOver] = useState(-1)

  // Save preset
  const savePreset = useCallback(() => {
    if (!engine || !presetName.trim()) return
    const preset = engine.createPreset(presetName.trim())
    const next = [...presets, preset]
    // disk first: the list must not show a preset that never reached storage
    if (!savePresetsToStorage(next)) return
    setPresets(next)
    setPresetName('')
    pushToast(`Preset "${preset.name}" salvato`, 'preset-save', undefined, 'ok')
  }, [engine, presetName, presets])

  // Apply preset — a preset from an older build or a hand-edited file can be
  // refused by the engine: that is a toast, not a dead panel
  const applyPreset = useCallback((preset: Preset) => {
    if (!engine) return
    const error = applyPresetChecked(engine, preset, onManual)
    if (error) pushToast(`Preset non applicabile: ${error}`, 'preset-apply', undefined, 'err')
  }, [engine, onManual])

  // Delete preset
  const deletePreset = useCallback((index: number) => {
    const removed = presets[index]
    const next = presets.filter((_, i) => i !== index)
    if (!savePresetsToStorage(next)) return
    setPresets(next)
    // A preset carries the whole engine state, custom shader included, and it
    // used to vanish with no confirmation and no way back.
    pushToast(`Preset "${removed?.name ?? ''}" eliminato`, `preset-del-${++removals}`, {
      label: 'Annulla',
      fn: () => {
        const cur = presetsRef.current
        const at = Math.min(index, cur.length)
        const back = [...cur.slice(0, at), removed, ...cur.slice(at)]
        if (savePresetsToStorage(back)) { presetsRef.current = back; setPresets(back) }
      },
    })
  }, [presets])

  // Export all presets as JSON file
  const exportPresets = useCallback(() => {
    saveBlob(new Blob([JSON.stringify(presets, null, 2)], { type: 'application/json' }), 'djtographikz-presets.json')
    const n = missingImages(presets, new Set())
    if (n) pushToast(`Preset esportati; ${n} con immagini non incluse nel file: per portarle con sé, esportali in una scaletta`, 'preset-export', undefined, 'err')
  }, [presets])

  // Import presets from JSON file
  const importPresets = useCallback(() => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.json'
    input.onchange = async () => {
      const file = input.files?.[0]
      if (!file) return
      let raw: unknown
      try {
        raw = JSON.parse(await file.text())
      } catch {
        pushToast('File non leggibile', 'preset-import', undefined, 'err')
        return
      }
      const ok = (Array.isArray(raw) ? raw : []).filter(isPreset)
      if (!ok.length) {
        pushToast('Nessun preset valido nel file', 'preset-import', undefined, 'err')
        return
      }
      // a library that cannot be read costs the warning, not the import
      const library: LibraryFile[] | null = await window.api.libraryList().catch(() => null)
      const noImage = library ? missingImages(ok, new Set(library.map(f => f.path))) : 0
      const merged = [...presetsRef.current, ...ok]
      if (!savePresetsToStorage(merged)) return
      setPresets(merged)
      const skipped = (Array.isArray(raw) ? raw.length : 0) - ok.length
      pushToast(`${ok.length} preset importati${skipped ? ` (${skipped} scartati)` : ''}${noImage ? `; ${noImage} con immagini che qui mancano` : ''}`, 'preset-import', undefined, noImage ? 'err' : 'ok')
    }
    input.click()
  }, [])

  // ---- Sequence editor ----

  const addStep = useCallback((name: string, preset: Preset, thumb?: string) => {
    setDraft(d => ({
      ...d,
      steps: [...d.steps, { name, preset, thumb, hold: d.defaultHold }],
    }))
  }, [])

  /** Add the look currently on screen, capturing a thumbnail for it */
  const addCurrentLook = useCallback(async () => {
    if (!engine) return
    const name = `Passo ${draft.steps.length + 1}`
    const preset = engine.createPreset(name)
    // a failed thumbnail is a step without a picture, not a missing step
    let thumb: string | undefined
    try { thumb = await makeThumb(engine) } catch { thumb = undefined }
    addStep(name, preset, thumb)
  }, [engine, draft.steps.length, addStep])

  const updateStep = useCallback((i: number, patch: Partial<SequenceStep>) => {
    setDraft(d => ({ ...d, steps: d.steps.map((s, j) => (j === i ? { ...s, ...patch } : s)) }))
  }, [])

  // Removing or replacing the step on trial left its graphics on the wall
  // with no ■ to take them down. Only while no playlist runs: the phone can
  // start one with trialStep still set, and its overlays are 'seq:' too.
  const playingRef = useRef(playing); playingRef.current = playing
  const trialRef = useRef(trialStep); trialRef.current = trialStep
  // which trial is the current one: a GIF still decoding when its trial ends
  // came up on the wall afterwards, with no ■ left to take it down
  const trialGen = useRef(0)
  const endTrial = useCallback(() => {
    trialGen.current++
    if (trialRef.current >= 0 && engine && !playingRef.current) clearStepOverlays(engine)
    setTrialStep(-1)
  }, [engine])
  useEffect(() => { if (playing) { trialGen.current++; setTrialStep(-1) } }, [playing])
  useEffect(() => () => {
    trialGen.current++
    if (trialRef.current >= 0 && engine && !playingRef.current) clearStepOverlays(engine)
    trialRef.current = -1   // the editor's undo toast outlives the panel
  }, [engine])
  // trialStep and pickerFor are positions: steps that move, or another draft,
  // would leave them on the wrong step
  const stepsMoved = useCallback(() => { setPickerFor(-1); endTrial() }, [endTrial])
  const reorder = (from: number, to: number) => {
    if (from < 0 || from === to) return
    stepsMoved()
    setDraft(d => ({ ...d, steps: moveStep(d.steps, from, to) }))
  }

  // an export or import in progress: one at a time, and the buttons say so
  const [transfer, setTransfer] = useState<'' | 'export' | 'import'>('')
  const transferRef = useRef(false)

  const removeStep = useCallback((i: number) => {
    stepsMoved()
    setDraft(d => ({ ...d, steps: d.steps.filter((_, j) => j !== i) }))
  }, [stepsMoved])

  const duplicateStep = useCallback((i: number) => {
    stepsMoved()
    setDraft(d => ({ ...d, steps: [...d.steps.slice(0, i + 1), { ...d.steps[i] }, ...d.steps.slice(i + 1)] }))
  }, [stepsMoved])

  // ---- Step graphics ----

  const addStepOverlay = useCallback((i: number, ov: StepOverlay) => {
    setDraft(d => ({
      ...d,
      steps: d.steps.map((s, j) => (j === i ? { ...s, overlays: [...(s.overlays ?? []), ov] } : s)),
    }))
  }, [])

  const removeStepOverlay = useCallback((i: number, k: number) => {
    setDraft(d => ({
      ...d,
      steps: d.steps.map((s, j) => (j === i ? { ...s, overlays: (s.overlays ?? []).filter((_, m) => m !== k) } : s)),
    }))
  }, [])

  const openPicker = useCallback((i: number) => {
    setPickerFor(p => (p === i ? -1 : i))
    window.api?.libraryList().then(l => setLibrary(l.filter(x => IMAGE_RE.test(x.name)))).catch(() => {})
  }, [])

  /** A library image/GIF → step graphic, with the on-screen params if it is already up */
  const graphicFromLibrary = useCallback((i: number, item: LibraryItem) => {
    addStepOverlay(i, {
      kind: /\.gif$/i.test(item.name) ? 'gif' : 'image',
      name: item.name, path: item.path,
      ...paramsFromScreen(engine?.getOverlays() ?? [], item.name),
    })
  }, [engine, addStepOverlay])

  /** Files from disk go through the library first, so the step points at a path that survives restarts */
  const graphicFromFile = useCallback(async (i: number) => {
    const res = await window.api?.importAssets()
    if (res?.skipped.length) pushToast(`Non importati: ${res.skipped.join(', ')}`, undefined, undefined, 'err')
    if (!res?.items.length) return
    for (const a of res.items) {
      try {
        graphicFromLibrary(i, await window.api.librarySave(a.name, a.data))
      } catch {
        pushToast(`Non riesco a salvare ${a.name}`, undefined, undefined, 'err')
      }
    }
    setLibrary((await window.api?.libraryList() ?? []).filter(x => IMAGE_RE.test(x.name)))
  }, [graphicFromLibrary])

  const graphicFromText = useCallback((i: number) => {
    const text = stepText.trim()
    if (!text) return
    addStepOverlay(i, {
      kind: 'text', name: text, text, color: stepTextColor,
      ...paramsFromScreen(engine?.getOverlays() ?? [], text),
    })
    setStepText('')
  }, [engine, stepText, stepTextColor, addStepOverlay])

  /** Show one step — look and graphics — without running the sequence; press again to take it down */
  const tryStep = useCallback((i: number) => {
    const st = draft.steps[i]
    if (!engine || !st) return
    const gen = ++trialGen.current
    if (trialStep === i) {
      clearStepOverlays(engine)
      setTrialStep(-1)
      return
    }
    onManual?.()   // before the look: letting go puts back the user's Intensity and camera push
    try {
      engine.applyPreset(st.preset, st.transition)
      enterStep(engine, st, readStepImage, () => trialGen.current === gen, reportMissingGraphic)
    } catch (e) {
      pushToast(`Passo non applicabile: ${(e as Error).message}`, 'step-try', undefined, 'err')
      return
    }
    setTrialStep(i)
  }, [engine, draft.steps, trialStep, onManual])

  /** Switching unit re-clamps every hold — 60s is fine, 60 beats is not always */
  const setMode = useCallback((mode: SequenceMode) => {
    setDraft(d => ({
      ...d,
      mode,
      defaultHold: clampHold(d.defaultHold, mode),
      steps: d.steps.map(s => ({ ...s, hold: clampHold(s.hold, mode) })),
    }))
  }, [])

  // Svuota and ✎ threw a whole draft away with one click, next to 'Salva come nuova'
  const offerDraftUndo = useCallback(() => {
    // the playlist, not its index: one deleted meanwhile shifts the others
    const prev = draft, src = sequences[editingIndex]
    if (prev.steps.length === 0) return
    pushToast('Editor sostituito', 'seq-draft', { label: 'Annulla', fn: () => { stepsMoved(); setDraft(prev); setEditingIndex(src ? sequencesRef.current.indexOf(src) : -1) } })
  }, [draft, editingIndex, sequences, stepsMoved])

  const newDraft = useCallback(() => {
    stepsMoved()
    offerDraftUndo()
    setDraft({ name: '', steps: [], loop: true, mode: 'timer', defaultHold: 8 })
    setEditingIndex(-1)
  }, [stepsMoved, offerDraftUndo])

  // the draft as ✎ opened it: a second press must not offer back an untouched one
  // in place of the edits the first press replaced
  const openedRef = useRef<Sequence | null>(null)
  /** Open a saved sequence in the editor — the whole point of this rewrite */
  const editSequence = useCallback((i: number) => {
    stepsMoved()
    if (i !== editingIndex || draft !== openedRef.current) offerDraftUndo()
    setDraft(openedRef.current = migrate(sequences[i]))
    setEditingIndex(i)
  }, [sequences, draft, editingIndex, stepsMoved, offerDraftUndo])

  const saveDraft = useCallback((asNew = false) => {
    const name = draft.name.trim()
    if (!name || draft.steps.length === 0) return
    const seq = { ...draft, name }
    if (!asNew && editingIndex >= 0) {
      if (!persist(sequences.map((s, i) => (i === editingIndex ? seq : s)))) return
      replace(sequences[editingIndex], seq)
      pushToast(`Scaletta "${name}" aggiornata`, undefined, undefined, 'ok')
    } else {
      if (!persist([...sequences, seq])) return
      setEditingIndex(sequences.length)
      pushToast(`Scaletta "${name}" salvata`, undefined, undefined, 'ok')
    }
  }, [draft, editingIndex, sequences, persist, replace])

  // ---- Playback ----

  const startSequence = useCallback((seq: Sequence) => {
    player.start(seq)
    setTrialStep(-1)   // the first step's enter replaces whatever was on trial
  }, [player.start])

  const deleteSequence = useCallback((i: number) => {
    const removed = sequences[i]
    if (playingSeq === sequences[i]) stopSequence()
    const next = sequences.filter((_, j) => j !== i)
    if (!persist(next)) return
    setEditingIndex(indexAfterRemoval(editingIndex, i))   // only now: a refused write removed nothing
    pushToast(`Scaletta "${removed?.name ?? ''}" eliminata (${removed?.steps.length ?? 0} passi)`,
      `seq-del-${++removals}`, {
        label: 'Annulla',
        fn: () => {
          const cur = sequencesRef.current
          const at = Math.min(i, cur.length)
          const back = [...cur.slice(0, at), removed, ...cur.slice(at)]
          if (!persist(back)) return
          sequencesRef.current = back   // two undos in a row, from Live: this panel no longer renders
          // the open one shifts back too, or Salva would write over its neighbour;
          // `kept` as well, the toast outlives the panel when the mode changes
          setEditingIndex(e => indexAfterInsert(e, at))
          if (kept) kept = { ...kept, index: indexAfterInsert(kept.index, at) }
        },
      })
  }, [sequences, playingSeq, editingIndex, stopSequence, persist])

  /**
   * Images and GIFs of the steps travel inside the file (S12); see packSequences.
   * Both ways the work is done a slice at a time: this window also analyses the
   * audio and runs the Auto VJ, and an export in one go stuttered the show.
   */
  const exportSequences = useCallback(async () => {
    if (transferRef.current) return
    transferRef.current = true
    setTransfer('export')
    try {
      const library: LibraryFile[] = await window.api.libraryList()
      const { parts, embedded, skipped, outside } = await packSequences(sequences, path => window.api.readFile(path), {
        library,
        onProgress: (done, total) => pushToast(`Esportazione: grafica ${done} di ${total}…`, 'seq-export'),
      })
      const notes = [
        skipped.length ? `${skipped.length} non incluse (oltre ${MEDIA_CAP_MB} MB o non leggibili): ${skipped.join(', ')}` : '',
        outside ? `${outside} fuori dalla libreria, non incluse` : '',
      ].filter(Boolean)
      void saveBlob(new Blob(parts, { type: 'application/json' }), 'djtographikz-scalette.json').then(ok => {
        if (!ok) return
        if (notes.length) pushToast(`Scalette esportate con ${embedded} grafiche; ${notes.join('; ')}`, 'seq-export', undefined, 'err')
        else pushToast(embedded ? `Scalette esportate con ${embedded} grafiche` : 'Scalette esportate', 'seq-export', undefined, 'ok')
      })
    } catch (e) {
      pushToast(`Esportazione non riuscita: ${(e as Error).message}`, 'seq-export', undefined, 'err')
    } finally {
      transferRef.current = false
      setTransfer('')
    }
  }, [sequences])

  const importSequences = useCallback(() => {
    if (transferRef.current) return
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.json'
    input.onchange = async () => {
      const file = input.files?.[0]
      if (!file || transferRef.current) return
      // before reading it: a file this big cannot be one of ours
      if (file.size > BUNDLE_FILE_CAP_BYTES) {
        pushToast(`File troppo grande: oltre ${Math.round(BUNDLE_FILE_CAP_BYTES / (1024 * 1024))} MB`, 'seq-import', undefined, 'err')
        return
      }
      transferRef.current = true
      setTransfer('import')
      // what this import wrote: taken back if the setlists cannot be stored
      const created: string[] = []
      try {
        pushToast('Importazione: lettura del file…', 'seq-import')
        const { sequences: imported, media, refused, badSteps } = await unpackInWorker(file)
        if (!imported.length) {
          pushToast('Nessuna scaletta nel file', 'seq-import', undefined, 'err')
          return
        }
        // the pictures the steps use go into the local library; main picks the
        // name (never over a file of the user's) and says where each one landed
        const library: LibraryFile[] = await window.api.libraryList()
        const used = usedMedia(imported)
        const wanted = [...media].filter(([key]) => used.has(key))
        const saved = new Map<string, string>()
        let failed = 0
        for (let n = 0; n < wanted.length; n++) {
          const [key, dataUrl] = wanted[n]
          pushToast(`Importazione: grafica ${n + 1} di ${wanted.length}…`, 'seq-import')
          try {
            const item: LibraryItem & { created?: boolean } = await window.api.librarySave(key, dataUrl)
            saved.set(key, item.path)
            if (item.created) created.push(item.name)
          } catch {
            failed++
          }
          await nextTask()
        }
        const local = localizeSequences(imported, saved, new Set(library.map(f => f.path)))
        // after the awaits: the list may have changed while the files were written
        if (!persist([...sequencesRef.current, ...local.sequences])) {
          for (const name of created.splice(0)) await window.api.libraryDelete(name).catch(() => {})
          pushToast('Scalette non importate: non c\'è spazio per salvarle. Nessun file aggiunto alla libreria', 'seq-import', undefined, 'err')
          return
        }
        created.length = 0
        const lost = refused.length + failed
        const notes = [
          local.repointed ? `${local.repointed} grafiche ripristinate dal file` : '',
          local.kept ? `${local.kept} già nella libreria` : '',
          local.dropped ? `${local.dropped} grafiche scartate (non incluse nel file, o con un percorso fuori dalla libreria)` : '',
          badSteps ? `${badSteps} passi scartati (non validi)` : '',
          lost ? `${lost} file rifiutati (non immagini, oltre ${MEDIA_CAP_MB} MB o non salvabili)` : '',
        ].filter(Boolean)
        pushToast(`${imported.length} scalette importate${notes.length ? `: ${notes.join('; ')}` : ''}`, 'seq-import', undefined, local.dropped || badSteps || lost ? 'err' : 'ok')
      } catch {
        for (const name of created) await window.api.libraryDelete(name).catch(() => {})
        pushToast('File non leggibile', 'seq-import', undefined, 'err')
      } finally {
        transferRef.current = false
        setTransfer('')
      }
    }
    input.click()
  }, [persist])

  return (
    <Panel id="presets" title="Scalette" defaultCollapsed group="right" active={playing}>
      <div className="u-col" style={{ gap: '10px' }}>
        {/* Tab switcher */}
        <div style={{ display: 'flex', gap: '4px' }}>
          <button aria-pressed={tab === 'presets'} className={`pill${tab === 'presets' ? ' active' : ''}`} title="Mostra i preset salvati" onClick={() => setTab('presets')}>
            Preset ({presets.length})
          </button>
          <button aria-pressed={tab === 'playlist'} className={`pill${tab === 'playlist' ? ' active' : ''}`} title="Mostra le scalette" onClick={() => setTab('playlist')}>
            Scalette ({sequences.length})
          </button>
          <button aria-pressed={tab === 'plugin'} className={`pill${tab === 'plugin' ? ' active' : ''}`} title="Plugin di terze parti (solo dati)" onClick={() => setTab('plugin')}>
            Plugin
          </button>
        </div>

        {tab === 'plugin' && <PluginPanel engine={engine} onManual={onManual} sequences={sequences} persist={persist} />}

        {tab === 'presets' && (
          <div className="u-col">
            {/* Save current as preset */}
            <div style={{ display: 'flex', gap: '4px' }}>
              <input
                type="text"
                value={presetName}
                onChange={e => setPresetName(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') { savePreset(); e.currentTarget.blur() } }}
                placeholder="Nome preset…"
                title="Nome del preset da salvare"
                style={{ flex: 1, minWidth: 0 }}
              />
              <button className="btn btn-secondary" title="Salva lo stato corrente come preset" onClick={savePreset} disabled={!presetName.trim()}>
                Salva
              </button>
            </div>

            {/* Preset list */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', maxHeight: '200px', overflowY: 'auto' }}>
              {presets.map((p, i) => (
                <div key={i} className="row-item" style={{ cursor: 'default' }}>
                  {/* Color dots */}
                  <div style={{ display: 'flex', gap: '2px', flexShrink: 0 }}>
                    {p.colors.map((c, j) => (
                      <div key={j} style={{
                        width: '8px', height: '8px', borderRadius: '2px', background: c,
                      }} />
                    ))}
                  </div>
                  <span className="row-title" title={`${p.name} · ${effectLabel(p.effect as EffectId)}`} style={{ color: 'var(--text-primary)', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {p.name}
                  </span>
                  <button className="btn btn-secondary btn-sm" onClick={() => applyPreset(p)} title="Applica preset" aria-label="Applica preset">
                    <IconPlay size={12} />
                  </button>
                  <button className="btn btn-secondary btn-sm" onClick={() => {
                    addStep(p.name, p)
                    setTab('playlist')
                  }} title="Aggiungi alla scaletta aperta nell'editor" aria-label="Aggiungi alla scaletta aperta nell'editor">
                    +
                  </button>
                  <button className="btn btn-secondary btn-sm" style={{ color: 'var(--danger)' }} onClick={() => deletePreset(i)} title="Elimina preset" aria-label="Elimina preset">
                    ×
                  </button>
                </div>
              ))}
              {presets.length === 0 && (
                <div className="u-hint" style={{ textAlign: 'center', padding: 'var(--s2)' }}>
                  Nessun preset salvato
                </div>
              )}
            </div>

            {/* Import / Export */}
            <div style={{ display: 'flex', gap: '4px' }}>
              <button className="btn btn-secondary" style={{ flex: 1 }} title="Importa preset da file JSON" onClick={importPresets}>Importa</button>
              <button className="btn btn-secondary" style={{ flex: 1 }} title="Esporta i preset in un file JSON" onClick={exportPresets} disabled={presets.length === 0}>Esporta</button>
            </div>
          </div>
        )}

        {tab === 'playlist' && (
          <div className="u-col">
            {/* Now playing */}
            {playing && playingSeq && step && (
              <div className="active-banner" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                <div className="active-banner-label">In riproduzione: {playingSeq.name}</div>
                <div style={{ fontSize: 'var(--fs-xs)', color: 'var(--text-primary)', marginTop: '3px' }}>
                  {stepIndex + 1}/{playingSeq.steps.length}: {step.name}
                  {usesHold(playingSeq.mode) && <span className="u-hint"> · {playingSeq.steps[stepIndex]?.hold}{HOLD_LIMITS[playingSeq.mode].unit}</span>}
                  {step.overlays?.length ? <span className="u-hint"> · {step.overlays.length} grafiche</span> : null}
                </div>
                {playingSeq.mode === 'track' && (
                  <div className="u-hint" style={{ marginTop: '2px' }}>
                    in attesa del cambio canzone… (lettore in rete o audio; Succ / N per forzare)
                  </div>
                )}
                {playingSeq.mode === 'manual' && (
                  <div className="u-hint" style={{ marginTop: '2px' }}>avanza con Succ / N, indietro con Prec / Shift+N</div>
                )}
                {/* the most pressed control of a running set: big, and Stop kept away from Succ */}
                <div style={{ display: 'flex', gap: '4px', marginTop: '6px' }}>
                  <button className="btn btn-secondary" style={{ flex: 1, minHeight: 36 }} title="Passo precedente" onClick={seqPrev}>Prec</button>
                  <button className="btn btn-secondary" style={{ flex: 1, minHeight: 36 }} title="Passo successivo" onClick={seqNext}>Succ</button>
                  <button className="btn btn-secondary btn-sm" style={{ color: 'var(--danger)', marginLeft: 'var(--s6)' }} title="Ferma la scaletta" onClick={stopSequence}>Stop</button>
                </div>
              </div>
            )}

            {/* Saved sequences */}
            <div className="cat-label" style={{ marginTop: '4px' }}>
              Scalette salvate
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', maxHeight: '150px', overflowY: 'auto' }}>
              {sequences.map((seq, i) => (
                <div key={i} className={`row-item${playing && playingSeq === seq ? ' active' : ''}`} style={{ cursor: 'default' }}>
                  <span className="row-title" title={seq.name} style={{ color: 'var(--text-primary)', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {seq.name}
                  </span>
                  <span className="row-sub" style={{ flexShrink: 0 }}>
                    {seq.steps.length} passi · {usesHold(seq.mode) ? `${totalHold(seq)}${HOLD_LIMITS[seq.mode].unit}` : MODE_LABELS[seq.mode].toLowerCase()}
                  </span>
                  <button className="btn btn-secondary btn-sm" onClick={() => startSequence(seq)} disabled={playing && playingSeq === seq} title="Avvia la scaletta" aria-label="Avvia la scaletta"><IconPlay size={12} /></button>
                  <button className="btn btn-secondary btn-sm" onClick={() => editSequence(i)} title="Apri nell'editor" aria-label="Apri nell'editor"><IconEdit size={14} /></button>
                  <button className="btn btn-secondary btn-sm" style={{ color: 'var(--danger)' }} onClick={() => deleteSequence(i)} title="Elimina la scaletta" aria-label="Elimina la scaletta"><IconClose size={14} /></button>
                </div>
              ))}
              {sequences.length === 0 && (
                <div className="u-hint" style={{ textAlign: 'center', padding: 'var(--s2)' }}>
                  Nessuna scaletta salvata
                </div>
              )}
            </div>

            {/* ---- Editor ---- */}
            <div className="cat-label">
              {editingIndex >= 0 ? `Modifica: ${sequences[editingIndex]?.name ?? ''}` : 'Nuova scaletta'}
            </div>

            {/* Steps */}
            {draft.steps.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', maxHeight: '260px', overflowY: 'auto' }}>
                {draft.steps.map((st, i) => (
                  <div
                    key={i}
                    draggable
                    // a press on a field must select text or move the slider, not drag the row
                    onPointerDownCapture={e => { e.currentTarget.draggable = !(e.target as HTMLElement).closest('input, select, textarea') }}
                    onDragStart={() => { dragFrom.current = i }}
                    onDragOver={e => { e.preventDefault(); setDragOver(i) }}
                    onDragLeave={() => setDragOver(-1)}
                    onDrop={e => {
                      e.preventDefault()
                      reorder(dragFrom.current, i)
                      dragFrom.current = -1
                      setDragOver(-1)
                    }}
                    onDragEnd={() => { dragFrom.current = -1; setDragOver(-1) }}
                    className="u-col"
                    style={{
                      gap: '3px', padding: '4px 6px', borderRadius: 'var(--r-sm)',
                      background: 'var(--bg1)', cursor: 'grab',
                      outline: dragOver === i ? '1px solid var(--accent)' : 'none',
                    }}
                  >
                    <div className="u-row" style={{ gap: '5px' }}>
                      <span className="u-hint" style={{ width: '14px', flexShrink: 0 }}>{i + 1}.</span>
                      {st.thumb
                        ? <img src={st.thumb} alt="" style={{ width: '32px', height: '18px', borderRadius: '2px', objectFit: 'cover', flexShrink: 0 }} />
                        : (
                          <div style={{ display: 'flex', gap: '1px', flexShrink: 0 }}>
                            {st.preset.colors.map((c, j) => (
                              <div key={j} style={{ width: '6px', height: '18px', borderRadius: '1px', background: c }} />
                            ))}
                          </div>
                        )}
                      <input
                        type="text"
                        value={st.name}
                        onChange={e => updateStep(i, { name: e.target.value })}
                        title="Nome del passo"
                        style={{ flex: 1, minWidth: 0, fontSize: 'var(--fs-xs)' }}
                      />
                      <button aria-pressed={trialStep === i} className={`btn btn-sm${trialStep === i ? ' is-armed' : ' btn-ghost'}`} title={trialStep === i ? 'Togli le grafiche della prova (il look resta)' : 'Prova: mostra look e grafica di questo passo in uscita, senza avviare la scaletta'} onClick={() => tryStep(i)} disabled={playing} aria-label="Prova questo passo">{trialStep === i ? <IconStop size={12} /> : 'Prova'}</button>
                      {/* riordino senza mouse: il drag era l'unico modo */}
                      <button className="btn btn-ghost btn-sm" title="Sposta su" aria-label="Sposta il passo su" disabled={i === 0}
                        onClick={() => reorder(i, i - 1)}><IconArrowUp size={14} /></button>
                      <button className="btn btn-ghost btn-sm" title="Sposta giù" aria-label="Sposta il passo giù" disabled={i === draft.steps.length - 1}
                        onClick={() => reorder(i, i + 1)}><IconArrowDown size={14} /></button>
                      <button className="btn btn-ghost btn-sm" title="Duplica il passo" onClick={() => duplicateStep(i)} aria-label="Duplica il passo"><IconDuplicate size={14} /></button>
                      <button className="btn btn-ghost btn-sm danger" title="Togli il passo" onClick={() => removeStep(i)} aria-label="Togli il passo"><IconClose size={14} /></button>
                    </div>
                    <div className="u-row" style={{ gap: '5px' }}>
                      <span className="u-hint" style={{ width: '14px', flexShrink: 0 }} />
                      {usesHold(draft.mode) ? (
                        <>
                          <span className="u-hint" style={{ flexShrink: 0 }}>tieni</span>
                          <input
                            type="range"
                            min={HOLD_LIMITS[draft.mode].min}
                            max={HOLD_LIMITS[draft.mode].max}
                            step={1}
                            value={st.hold}
                            title={draft.mode === 'timer' ? 'Secondi su questo passo' : 'Beat su questo passo'}
                            onChange={e => updateStep(i, { hold: clampHold(parseInt(e.target.value), draft.mode) })}
                            style={{ flex: 1, minWidth: 0, '--p': `${((st.hold - HOLD_LIMITS[draft.mode].min) / (HOLD_LIMITS[draft.mode].max - HOLD_LIMITS[draft.mode].min)) * 100}%` } as React.CSSProperties}
                          />
                          <span className="u-value" style={{ width: '32px', flexShrink: 0 }}>
                            {st.hold}{HOLD_LIMITS[draft.mode].unit}
                          </span>
                        </>
                      ) : (
                        <span className="u-hint" style={{ flex: 1 }}>
                          {draft.mode === 'track' ? 'fino alla prossima canzone' : 'fino a Succ / N'}
                        </span>
                      )}
                      <select
                        value={st.transition ?? ''}
                        title="Transizione con cui entrare in questo passo"
                        onChange={e => updateStep(i, { transition: (e.target.value || undefined) as TransitionType | undefined })}
                        style={{ fontSize: 'var(--fs-xs)', flex: '0 1 96px', minWidth: 0 }}
                      >
                        <option value="">transizione: come impostata</option>
                        {TRANSITIONS.map(t => (
                          <option key={t.id} value={t.id}>{t.label}</option>
                        ))}
                      </select>
                    </div>
                    {/* Graphics: the images / GIFs / text that come up with this step */}
                    <div className="u-row" style={{ gap: '5px', alignItems: 'flex-start' }}>
                      <span className="u-hint" style={{ width: '14px', flexShrink: 0 }} />
                      <span className="u-hint" style={{ flexShrink: 0 }}>grafica</span>
                      <div className="seq-chips">
                        {(st.overlays ?? []).map((ov, k) => (
                          <span key={k} className="chip seq-chip" title={ov.kind === 'text' ? `Testo: ${ov.text}` : ov.path ?? ov.name}>
                            <span>{ov.kind === 'text' ? '"' + ov.name + '"' : ov.name}</span>
                            <button className="btn btn-ghost btn-sm danger" title="Togli questa grafica dal passo" aria-label="Togli questa grafica dal passo" onClick={() => removeStepOverlay(i, k)}><IconClose size={14} /></button>
                          </span>
                        ))}
                        {!st.overlays?.length && <span className="u-hint">nessuna</span>}
                      </div>
                      <button className="btn btn-ghost btn-sm" aria-expanded={pickerFor === i} title="Aggiungi una grafica a questo passo" aria-label="Aggiungi una grafica a questo passo" onClick={() => openPicker(i)}>＋</button>
                    </div>
                    {pickerFor === i && (
                      <div className="u-col seq-picker">
                        <div className="u-row" style={{ gap: '4px' }}>
                          <input
                            type="text"
                            value={stepText}
                            onChange={e => setStepText(e.target.value)}
                            onKeyDown={e => e.key === 'Enter' && graphicFromText(i)}
                            placeholder="Testo…"
                            title="Testo che compare con questo passo (Invio per aggiungere)"
                            style={{ flex: 1, minWidth: 0, fontSize: 'var(--fs-xs)' }}
                          />
                          <input type="color" value={stepTextColor} onChange={e => setStepTextColor(e.target.value)} title="Colore del testo" style={{ width: '26px', padding: 0 }} />
                          <button className="btn btn-secondary btn-sm" title="Aggiungi il testo al passo" onClick={() => graphicFromText(i)} disabled={!stepText.trim()}>Testo</button>
                          <button className="btn btn-secondary btn-sm" title="Scegli un file PNG/JPG/GIF/WebP: finisce anche nella libreria" onClick={() => graphicFromFile(i)}>File…</button>
                        </div>
                        {library.map(item => (
                          <button key={item.path} type="button" className="btn media-lib-item" title={`Aggiungi "${item.name}" al passo`} onClick={() => graphicFromLibrary(i, item)}>
                            <span className="media-lib-name">{item.name}</span>
                            <span className="media-badge">{/\.gif$/i.test(item.name) ? 'GIF' : 'IMG'}</span>
                          </button>
                        ))}
                        {library.length === 0 && <span className="u-hint">Libreria vuota: importa un file o aggiungi un testo</span>}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {draft.steps.length === 0 && (
              <div className="u-hint" style={{ textAlign: 'center', padding: '4px' }}>
                Aggiungi il look sullo schermo, uno dal Look Bank, o premi + su un preset
              </div>
            )}

            {/* Add steps */}
            <div style={{ display: 'flex', gap: '4px' }}>
              <button className="btn btn-secondary" style={{ flex: 1 }} title="Aggiunge quello che si vede adesso, con la sua miniatura" onClick={addCurrentLook} disabled={!engine}>
                + look corrente
              </button>
              <button className="btn btn-secondary" style={{ flex: 1 }} title="Scegli da quelli salvati nel Look Bank" onClick={() => {
                setLooks(loadLooks())
                setShowLookPicker(v => !v)
              }}>
                + dal Look Bank
              </button>
            </div>

            {showLookPicker && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '3px' }}>
                {looks.map((l, i) => l && (
                  <button
                    key={i}
                    className="btn btn-secondary"
                    title={`Aggiungi "${l.name}" alla scaletta`}
                    onClick={() => { addStep(l.name, l.preset, l.thumb); setShowLookPicker(false) }}
                    style={{ padding: '2px', height: '34px', overflow: 'hidden' }}
                  >
                    {l.thumb
                      ? <img src={l.thumb} alt={l.name} style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: '2px' }} />
                      : <span style={{ fontSize: 'var(--fs-xs)' }}>{l.name}</span>}
                  </button>
                ))}
                {looks.every(l => !l) && (
                  <div className="u-hint" style={{ gridColumn: '1 / -1', textAlign: 'center', padding: '4px' }}>
                    Look Bank vuoto
                  </div>
                )}
              </div>
            )}

            {/* Advance mode + default hold + loop */}
            <div className="label">Avanzamento</div>
            <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
              {(Object.keys(MODE_LABELS) as SequenceMode[]).map(m => (
                <button key={m} aria-pressed={draft.mode === m} className={`pill${draft.mode === m ? ' active' : ''}`} onClick={() => setMode(m)} title={
                  m === 'timer' ? 'Le durate sono in secondi'
                    : m === 'beats' ? 'Le durate sono in beat, agganciate alla musica'
                      : m === 'track' ? 'Un passo per canzone: avanza quando il DJ cambia traccia'
                        : 'Avanza solo con Succ / N'
                }>
                  {MODE_LABELS[m]}
                </button>
              ))}
              <button aria-pressed={draft.loop} className={`pill${draft.loop ? ' active' : ''}`} style={{ marginLeft: 'auto' }} title="Alla fine ricomincia da capo" onClick={() => setDraft(d => ({ ...d, loop: !d.loop }))}>
                Loop
              </button>
            </div>
            {usesHold(draft.mode) && (
              <SliderRow
                label="Durata nuovi" suffix={HOLD_LIMITS[draft.mode].unit}
                value={draft.defaultHold}
                min={HOLD_LIMITS[draft.mode].min}
                max={HOLD_LIMITS[draft.mode].max}
                step={1}
                title="Durata data ai passi aggiunti da qui in avanti"
                onChange={v => setDraft(d => ({ ...d, defaultHold: clampHold(v, d.mode) }))}
              />
            )}

            {draft.steps.length > 0 && (
              <div className="u-hint" style={{ textAlign: 'right' }}>
                {draft.steps.length} passi{usesHold(draft.mode) ? ` · durata totale ${totalHold(draft)}${HOLD_LIMITS[draft.mode].unit}` : ''}
              </div>
            )}

            {/* Save */}
            <div style={{ display: 'flex', gap: '4px' }}>
              <input
                type="text"
                value={draft.name}
                onChange={e => setDraft(d => ({ ...d, name: e.target.value }))}
                onKeyDown={e => { if (e.key === 'Enter') { saveDraft(); e.currentTarget.blur() } }}
                placeholder="Nome scaletta…"
                title="Nome della scaletta"
                style={{ flex: 1, minWidth: 0 }}
              />
              <button className="btn btn-secondary" title={editingIndex >= 0 ? 'Salva sopra questa scaletta' : 'Salva la scaletta'} onClick={() => saveDraft()} disabled={!draft.name.trim() || draft.steps.length === 0}>
                Salva
              </button>
            </div>
            <div style={{ display: 'flex', gap: '4px' }}>
              <button className="btn btn-secondary" style={{ flex: 1 }} title="Salva come una scaletta nuova, lasciando intatta quella aperta" onClick={() => saveDraft(true)} disabled={!draft.name.trim() || draft.steps.length === 0}>
                Salva come nuova
              </button>
              <button className="btn btn-secondary" style={{ flex: 1 }} title="Svuota l'editor: la scaletta salvata resta" onClick={newDraft} disabled={draft.steps.length === 0 && !draft.name}>
                Svuota
              </button>
            </div>

            {/* Import / Export */}
            <div style={{ display: 'flex', gap: '4px' }}>
              <button className="btn btn-secondary" style={{ flex: 1 }} title="Importa scalette da file JSON: le grafiche contenute nel file tornano nella libreria di questo computer" onClick={importSequences} disabled={!!transfer}>{transfer === 'import' ? 'Importo…' : 'Importa'}</button>
              <button className="btn btn-secondary" style={{ flex: 1 }} title={`Esporta le scalette in un file JSON, con dentro immagini e GIF dei passi (fino a ${MEDIA_CAP_MB} MB l'una). I video non sono inclusi: restano come percorso su questo computer`} onClick={exportSequences} disabled={sequences.length === 0 || !!transfer}>{transfer === 'export' ? 'Esporto…' : 'Esporta'}</button>
            </div>
          </div>
        )}
      </div>
    </Panel>
  )
}

/** Memoised: App re-renders on every Intensita'/Master tick; the props are stable (player from useMemo). */
export const PresetPanel = React.memo(PresetPanelImpl)

import React, { useState, useCallback, useRef } from 'react'
import { createPortal } from 'react-dom'
import { Splitter } from '../Splitter/Splitter'
import { addUserPalette, allPalettes, onPalettes, paletteIndexOf, paletteMover, selectionFollower, userPalettes } from '../../palettes'
import { DEFAULT_GRADE, type Engine, type EffectId, type PostId, type TransitionType, type Grade } from '@engine/Engine'
import type { EffectParam } from '@engine/EffectParams'
import { loadISF } from '@engine/IsfLoader'
import { ParamControls } from '../ParamControls/ParamControls'
import { pickEffect } from '../../autoMapping'
import { useFxThumbs } from '../../fxThumbs'
import { IsfBrowser } from './IsfBrowser'
import { EffectGrid } from '../EffectGrid/EffectGrid'
import { PaletteGrid, warnDesaturated, warnPaletteLimit } from '../PaletteGrid/PaletteGrid'
import { SliderRow } from '../SliderRow/SliderRow'
import { pushToast } from '../Toasts/Toasts'
import { POST_CATEGORIES, EFFECT_COUNT, TRANSITIONS, effectLabel, postLabel } from '../../catalog'

interface EffectPanelProps {
  engine: Engine | null
  /** A pick by hand: App switches the Auto VJ off, as 1-0 and the phone do */
  onManual?: () => void
}


function sameIds(a: Set<PostId>, b: PostId[]): boolean {
  return a.size === b.length && b.every(id => a.has(id))
}

function sameChain(a: { id: PostId; amount: number }[], b: { id: PostId; amount: number }[]): boolean {
  return a.length === b.length && a.every((p, i) => p.id === b[i].id && p.amount === b[i].amount)
}

function sameGrade(a: Grade, b: Grade): boolean {
  return (Object.keys(b) as (keyof Grade)[]).every(k => a[k] === b[k])
}

// Parsed ISF, keyed on file name and source: refreshIsf used to re-parse the
// whole ~/.djtographikz/isf synchronously at mount and after every import,
// hundreds of files with a library pulled from the online index.
const isfCache = new Map<string, { source: string; res: ReturnType<typeof loadISF> }>()



// the custom swatch is not in the palette list, so it cannot collide with the
// user's own palettes that follow the factory ones
const CUSTOM_INDEX = -1

// Sub-sections as tabs
type Section = 'fx' | 'post' | 'color'

function EffectPanelImpl({ engine, onManual }: EffectPanelProps) {
  const [section, setSection] = useState<Section>('fx')
  const [activeEffect, setActiveEffect] = useState<EffectId>('tunnel')
  const [activePosts, setActivePosts] = useState<Set<PostId>>(new Set(['bloom']))
  const [postChain, setPostChain] = useState<{ id: PostId; amount: number }[]>([{ id: 'bloom', amount: 1 }])
  const [grade, setGradeState] = useState<Grade>({ ...DEFAULT_GRADE })
  const [activeColorPreset, setActiveColorPreset] = useState(0)
  const [customColors, setCustomColors] = useState<[string, string, string]>(['#ff0000', '#00ff00', '#0000ff'])
  const [transitionSpeed, setTransitionSpeed] = useState(0.5)
  const [search, setSearch] = useState('')

  // Transition state
  const [transitionType, setTransitionType] = useState<TransitionType>('crossfade')
  const [transitionDuration, setTransitionDuration] = useState(0.8)
  const [transitionBeatSync, setTransitionBeatSync] = useState(false)

  // ISF library (~/.djtographikz/isf)
  const [isfEffects, setIsfEffects] = useState<{ name: string; frag: string; params: EffectParam[]; imageInputs: string[] }[]>([])
  const [isfFailed, setIsfFailed] = useState<string[]>([])
  // The shader on the wall, from the snapshot: setCustomShader leaves
  // currentEffect alone, so the banner and the grid said "Tunnel" while an ISF,
  // the editor's code or a look's shader was on the projector. The ISF name is
  // derived from the source, so it survives a remount and clears when the
  // editor or a look applies another shader.
  const [customSrc, setCustomSrc] = useState('')
  const [customImageInputs, setCustomImageInputs] = useState<string[]>([])
  const customOn = !!customSrc
  const isfActive = customOn ? isfEffects.find(f => f.frag === customSrc)?.name ?? null : null
  // crossfader hard on B: a grid click changes deck A, which is not visible
  const [onB, setOnB] = useState(false)
  const [isfError, setIsfError] = useState<string | null>(null)

  // Cycling state
  const [cycleEnabled, setCycleEnabled] = useState(false)
  const [cycleBeatSync, setCycleBeatSync] = useState(false)
  const [cycleInterval, setCycleInterval] = useState(8)
  const [cycleBeats, setCycleBeats] = useState(16)
  const [cycleSelection, setCycleSelection] = useState<Set<number>>(() => new Set(allPalettes().map((_, i) => i)))

  // activeColorPreset and cycleSelection are positions in allPalettes():
  // adding or removing a palette shifts them, so follow each one by its colours
  const activeColorRef = useRef(activeColorPreset)
  activeColorRef.current = activeColorPreset
  const cycleSelRef = useRef(cycleSelection)
  cycleSelRef.current = cycleSelection
  React.useEffect(() => {
    let prev = allPalettes()
    const follow = selectionFollower()
    return onPalettes(() => {
      const old = prev, now = allPalettes()
      prev = now
      const active = activeColorRef.current
      // on Custom the colours on screen decide: "Annulla" on the palette that was active lights its tile again
      const idx = paletteMover(old, now)(active, engine?.getCurrentColors())
      // the active palette was removed: its colours are still on screen, as the custom ones
      if (idx < 0 && old[active]) setCustomColors(old[active].colors)
      // the refs too: a second change can arrive before the next render
      setActiveColorPreset(activeColorRef.current = idx < 0 ? CUSTOM_INDEX : idx)
      // outside the updater: the follower remembers, and StrictMode runs updaters twice
      setCycleSelection(cycleSelRef.current = follow(cycleSelRef.current))
    })
  }, [engine])

  // Sync from engine on mount (boot restore may not emit), then subscribe:
  // state changes come from ANY surface (phone remote, AutoVJ, hotkeys, presets)
  React.useEffect(() => {
    if (!engine) return
    const syncColors = (colors: [string, string, string]) => {
      const idx = paletteIndexOf(colors)
      if (idx >= 0) {
        setActiveColorPreset(idx)
      } else {
        // ponytail: mid-lerp colors can land here and repaint the custom swatch — cosmetic only
        setActiveColorPreset(CUSTOM_INDEX)
        // a fresh array per emit is a render of the whole panel per emit
        setCustomColors(prev => prev[0] === colors[0] && prev[1] === colors[1] && prev[2] === colors[2] ? prev : colors)
      }
    }
    setActiveEffect(engine.getCurrentEffect())
    setActivePosts(new Set(engine.getActivePosts()))
    setPostChain(engine.getPostChain())
    setGradeState(engine.getGrade())
    syncColors(engine.getCurrentColors())
    setTransitionType(engine.getTransitionType())
    setTransitionDuration(engine.getTransitionDuration())
    setTransitionBeatSync(engine.isTransitionBeatSync())
    setTransitionSpeed(engine.getColorTransitionSpeed())
    setCycleEnabled(engine.isCycleEnabled())
    setCycleBeatSync(engine.isCycleBeatSync())
    setCycleInterval(Math.round(engine.getCycleInterval() / 1000))
    setCycleBeats(engine.getCycleBeatsPerSwitch())
    setCustomSrc(engine.getCustomShaderSource())
    setCustomImageInputs(engine.getCustomImageInputs())
    setOnB(engine.getCrossfade() >= 0.999)
    // the engine restores its cycle list; the grid showed every palette lit
    const cyc = engine.getCyclePalettes().map(c => c.join())
    if (cyc.length >= 2) {
      const sel = new Set(allPalettes().map((p, i) => cyc.includes(p.colors.join()) ? i : -1).filter(i => i >= 0))
      if (sel.size >= 2) setCycleSelection(sel)
    }
    return engine.onState(state => {
      setActiveEffect(state.activeEffect)
      // new Set / getPostChain() return fresh identities every time, so setting
      // them unconditionally re-rendered this whole panel — 35 effect buttons
      // with their thumbnails — on every emitted state
      setActivePosts(prev => sameIds(prev, state.activePost) ? prev : new Set(state.activePost))
      const chain = engine.getPostChain()
      setPostChain(prev => sameChain(prev, chain) ? prev : chain)
      // state.grade is a new object on every snapshot: same guard as the chain
      if (state.grade) setGradeState(prev => sameGrade(prev, state.grade!) ? prev : state.grade!)
      syncColors(state.colors)
      if (state.transitionType) setTransitionType(state.transitionType)
      if (state.transitionDuration !== undefined) setTransitionDuration(state.transitionDuration)
      if (state.transitionBeatSync !== undefined) setTransitionBeatSync(state.transitionBeatSync)
      if (state.colorSpeed !== undefined) setTransitionSpeed(state.colorSpeed)
      if (state.cycle) {
        setCycleEnabled(state.cycle.enabled)
        setCycleBeatSync(state.cycle.beatSync)
        setCycleInterval(Math.round(state.cycle.intervalMs / 1000))
        setCycleBeats(state.cycle.beatsPerSwitch)
      }
      setCustomSrc(state.customShader ?? '')
      setCustomImageInputs(prev => { const n = state.customImageInputs ?? []; return prev.length === n.length && prev.every((x, i) => x === n[i]) ? prev : n })
      if (state.crossfade !== undefined) setOnB(state.crossfade >= 0.999)
    })
  }, [engine])

  // Thumbnails: capture from the live engine ~1.5s after each effect change
  useFxThumbs(engine, activeEffect)

  // ISF library: read ~/.djtographikz/isf, parse each file (once per source,
  // see isfCache). Two refreshes in flight used to land in either order.
  const isfReq = useRef(0)
  const refreshIsf = useCallback(() => {
    const my = ++isfReq.current
    window.api?.listIsf?.()
      .then(files => {
        if (my !== isfReq.current) return
        const ok: { name: string; frag: string; params: EffectParam[]; imageInputs: string[] }[] = []
        const failed: string[] = []
        for (const f of files) {
          try {
            let c = isfCache.get(f.name)
            if (!c || c.source !== f.source) {
              c = { source: f.source, res: loadISF(f.source, f.name) }
              isfCache.set(f.name, c)
            }
            const res = c.res
            if ('error' in res) failed.push(f.name)
            else ok.push({ name: f.name, frag: res.fragment, params: res.params, imageInputs: res.imageInputs })
          } catch {
            failed.push(f.name)
          }
        }
        setIsfEffects(ok)
        setIsfFailed(failed)
      })
      .catch(() => { /* IPC unavailable (old preload) — section stays hidden */ })
  }, [])
  React.useEffect(() => {
    refreshIsf()
    return () => { isfReq.current++ }   // a response for an unmounted panel is dropped
  }, [refreshIsf])

  // Import result (from file picker or online browser): refresh the list,
  // report parse errors right away instead of a silent "ignorato" at next boot
  const [isfBrowserOpen, setIsfBrowserOpen] = useState(false)
  const onIsfImported = useCallback((name: string, source: string) => {
    const res = loadISF(source, name)
    if ('error' in res) {
      pushToast(`"${name}": ${res.error}`, `isf-err-${name}`, undefined, 'err')
    } else {
      pushToast(`Shader "${name}" importato`, `isf-ok-${name}`, undefined, 'ok')
    }
    refreshIsf()
  }, [refreshIsf])

  const importIsfFiles = useCallback(async () => {
    try {
      const files = await window.api.importIsfFile()
      if (files.length === 0) return
      for (const f of files) onIsfImported(f.name, f.source)
    } catch (e: any) {
      pushToast(`Import fallito: ${e?.message || e}`, 'isf-import-err', undefined, 'err')
    }
  }, [onIsfImported])

  // ISF image inputs: pick a picture, feed it to the shader as a texture
  const pickIsfImage = useCallback((inputName: string) => {
    if (!engine) return
    const inp = document.createElement('input')
    inp.type = 'file'
    inp.accept = 'image/*'
    inp.onchange = () => {
      const file = inp.files?.[0]
      if (!file) return
      const reader = new FileReader()
      reader.onload = async () => {
        const url = String(reader.result)
        // into the media library: a look then keeps the picture by path, and a setlist export carries it
        const path = await window.api?.librarySave?.(file.name, url).then(i => i.path, () => undefined)
        engine.setCustomImage(inputName, url, path)
        if (path) pushToast(`Immagine assegnata a "${inputName}"`, `isf-img-${inputName}`, undefined, 'ok')
        else pushToast(`Immagine assegnata a "${inputName}", ma non salvata nella libreria: i look non la ricorderanno`, `isf-img-${inputName}`, undefined, 'err')
      }
      reader.readAsDataURL(file)
    }
    inp.click()
  }, [engine])


  const selectEffect = useCallback((id: EffectId) => {
    if (!engine) return
    onManual?.()
    pickEffect(engine, id)
    setActiveEffect(id)
  }, [engine, onManual])

  const selectIsf = useCallback((fx: { name: string; frag: string; params: EffectParam[]; imageInputs: string[] }) => {
    if (!engine) return
    onManual?.()
    if (engine.setCustomShader(fx.frag, fx.params, fx.imageInputs)) {
      setIsfError(null)
    } else {
      setIsfError(engine.getLastShaderError() || 'errore sconosciuto')
    }
  }, [engine, onManual])

  const togglePost = useCallback((id: PostId) => {
    if (!engine) return
    engine.togglePost(id)
    setActivePosts(new Set(engine.getActivePosts()))
    setPostChain(engine.getPostChain())
  }, [engine])

  const movePost = useCallback((id: PostId, delta: number) => {
    if (!engine) return
    engine.movePost(id, delta)
    setPostChain(engine.getPostChain())
  }, [engine])

  const setPostAmount = useCallback((id: PostId, amount: number) => {
    if (!engine) return
    engine.setPostAmount(id, amount)
    setPostChain(engine.getPostChain())
  }, [engine])

  const updateGrade = useCallback((patch: Partial<Grade>) => {
    if (!engine) return
    engine.setGrade(patch)
    setGradeState(engine.getGrade())
  }, [engine])

  const selectColorPreset = useCallback((idx: number) => {
    if (!engine) return
    if (idx === CUSTOM_INDEX) {
      engine.setColors(...customColors)
    } else {
      engine.setColors(...allPalettes()[idx].colors)
    }
    warnDesaturated(engine.getGrade().saturation, () => updateGrade({ saturation: DEFAULT_GRADE.saturation }))
    setActiveColorPreset(idx)
    // the cycle would quietly replace the pick at its next turn
    if (cycleEnabled) pushToast('Ciclo palette attivo: cambierà al prossimo giro', 'cycle-pick', { label: 'Ferma ciclo', fn: () => engine.setCycleEnabled(false) })
  }, [engine, customColors, cycleEnabled, updateGrade])

  const updateCustomColor = useCallback((index: 0 | 1 | 2, color: string) => {
    if (!engine) return
    const next: [string, string, string] = [...customColors]
    next[index] = color
    setCustomColors(next)
    if (activeColorPreset === CUSTOM_INDEX) {
      engine.setColors(...next)
    }
  }, [engine, customColors, activeColorPreset])

  const handleTransitionSpeed = useCallback((val: number) => {
    if (!engine) return
    engine.setColorTransitionSpeed(val)
    setTransitionSpeed(val)
  }, [engine])

  // Cycling handlers
  const toggleCycle = useCallback(() => {
    if (!engine) return
    const next = !cycleEnabled
    setCycleEnabled(next)
    if (next) {
      const palettes = allPalettes()
        .filter((_, i) => cycleSelection.has(i))
        .map(p => p.colors)
      if (palettes.length < 2) {
        setCycleEnabled(false)
        engine.setCycleEnabled(false)
        pushToast('Scegli almeno 2 palette per il ciclo', 'cycle-min', undefined, 'err')
        return
      }
      engine.setCyclePalettes(palettes)
      engine.setCycleEnabled(true)
    } else {
      engine.setCycleEnabled(false)
    }
  }, [engine, cycleEnabled, cycleSelection])

  const toggleCyclePreset = useCallback((idx: number) => {
    // computed outside the updater: StrictMode runs updaters twice, and a toast in there would show twice
    const next = new Set(cycleSelection)
    if (next.has(idx)) next.delete(idx); else next.add(idx)
    if (engine && cycleEnabled) {
      const palettes = allPalettes()
        .filter((_, i) => next.has(i))
        .map(p => p.colors)
      if (palettes.length >= 2) engine.setCyclePalettes(palettes)
      else pushToast('Scegli almeno 2 palette per il ciclo', 'cycle-min', undefined, 'err')
    }
    setCycleSelection(next)
  }, [engine, cycleEnabled, cycleSelection])

  const handleCycleBeatSync = useCallback((val: boolean) => {
    if (!engine) return
    setCycleBeatSync(val)
    engine.setCycleBeatSync(val)
  }, [engine])

  const handleCycleInterval = useCallback((val: number) => {
    if (!engine) return
    setCycleInterval(val)
    engine.setCycleInterval(val * 1000)
  }, [engine])

  const handleCycleBeats = useCallback((val: number) => {
    if (!engine) return
    setCycleBeats(val)
    engine.setCycleBeatsPerSwitch(val)
  }, [engine])

  // Filter effects by search
  const searchLower = search.toLowerCase()

  return (
    <div className="panel fx-panel" style={{ padding: 0 }}>
      {/* Section tabs — always visible */}
      <div className="tab-bar fx-sticky-tabs">
        {[
          { id: 'fx' as Section, label: 'Effetti', count: EFFECT_COUNT, on: false, hint: `${EFFECT_COUNT} effetti` },
          // lit only when filters are running: that is the number worth a glance
          { id: 'post' as Section, label: `Post FX`, count: activePosts.size, on: activePosts.size > 0, hint: `${activePosts.size} filtri attivi` },
          { id: 'color' as Section, label: 'Colori', count: cycleEnabled ? '↻' : null, on: cycleEnabled, hint: 'Ciclo palette attivo' },
        ].map(tab => (
          <button
            key={tab.id}
            className={`tab${section === tab.id ? ' active' : ''}`}
            onClick={() => setSection(tab.id)}
            title={`Mostra sezione ${tab.label}`}
          >
            {tab.label}
            {(tab.id === 'fx' || tab.on) && <span className={`tab-count${tab.on ? ' on' : ''}`} title={tab.hint}>{tab.count}</span>}
          </button>
        ))}
        {section === 'fx' && (
          <>
            {/* Search */}
            <div className="u-row fx-search">
              <input
                type="text"
                value={search}
                onChange={e => setSearch(e.target.value)}
                onKeyDown={e => { if (e.key === 'Escape') { setSearch(''); e.currentTarget.blur() } }}
                placeholder="Cerca effetti…"
                title="Filtra gli effetti per nome"
                style={{ flex: 1, minWidth: 0, fontSize: 'var(--fs-xs)' }}
              />
              {search && (
                <button className="btn btn-sm" onClick={() => setSearch('')} title="Cancella la ricerca" aria-label="Cancella la ricerca">×</button>
              )}
            </div>

            {/* Active effect indicator */}
            <div className="active-banner">
              <span className="active-banner-label" style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {isfActive ? isfActive.replace(/\.(fs|frag|glsl)$/i, '') : customOn ? 'Shader custom' : effectLabel(activeEffect)}{onB ? ' · nascosto, crossfader su B' : ''}
              </span>
            </div>
          </>
        )}
      </div>

      <div className="fx-body">
        {/* ====== EFFECTS TAB ====== */}
        {section === 'fx' && (
          <div className="u-col fx-cols">
            <Splitter name="--w-params" target=".fx-panel .fx-params" axis="x" dir={-1} min={260} max={680}
              label="Larghezza dei parametri" className="splitter-params" />
            <div className={`fx-params u-col${search ? ' searching' : ''}`}>
            {/* Per-effect params + audio mapping */}
            <ParamControls engine={engine} key={activeEffect} />

            {/* Transition settings */}
            <div className="sub-card">
              <div className="cat-label">Transizione</div>
              {/* Type selector */}
              <div style={{ display: 'flex', gap: '3px', marginBottom: '4px', flexWrap: 'wrap' }}>
                {TRANSITIONS.map(t => (
                  <button
                    key={t.id}
                    className={`pill${transitionType === t.id ? ' active' : ''}`}
                    title={`Transizione ${t.label} al cambio effetto`}
                    onClick={() => {
                      setTransitionType(t.id)
                      engine?.setTransitionType(t.id)
                    }}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              {/* Duration */}
              <SliderRow
                label="Durata" suffix="s"
                value={transitionDuration} min={0} max={3} step={0.1}
                title="Durata della transizione in secondi"
                onChange={v => { setTransitionDuration(v); engine?.setTransitionDuration(v) }}
              />
              {/* Beat sync */}
              <button type="button" aria-pressed={transitionBeatSync}
                className={`row-item${transitionBeatSync ? ' active' : ''}`}
                onClick={() => {
                  const v = !transitionBeatSync
                  setTransitionBeatSync(v)
                  engine?.setTransitionBeatSync(v)
                }}
                title="La transizione parte sul prossimo beat"
                style={{ marginTop: '2px' }}
              >
                <div className={`toggle${transitionBeatSync ? ' active' : ''}`} />
                <span className="u-hint" style={transitionBeatSync ? { color: 'var(--text-primary)' } : undefined}>
                  Attendi il beat
                </span>
              </button>
            </div>

            </div>
            <div className="fx-lib u-col">
            {/* Categories — the one shared grid */}
            <EffectGrid activeId={customOn ? null : activeEffect} onPick={selectEffect} search={search} />

            {/* ISF library — shaders from ~/.djtographikz/isf */}
            <div>
              <div className="cat-label">ISF</div>
              <div style={{ display: 'flex', gap: 6, marginBottom: 6, flexWrap: 'wrap' }}>
                <button className="btn" onClick={() => setIsfBrowserOpen(true)}>Sfoglia online…</button>
                <button className="btn" onClick={importIsfFiles}>Importa file…</button>
              </div>
              {(isfEffects.length > 0 || isfFailed.length > 0) && (
              <div>
                {isfEffects.length > 0 && (
                  <div className="fx-grid">
                    {isfEffects
                      .filter(fx => !search || fx.name.toLowerCase().includes(searchLower))
                      .map(fx => {
                        const isActive = isfActive === fx.name
                        return (
                          <button
                            key={fx.name}
                            onClick={() => selectIsf(fx)}
                            title={`Shader ISF: ${fx.name}`}
                            className={`fx-btn fx-btn-isf${isActive ? ' active' : ''}`}
                           >
                            <span className="fx-ico">ƒ</span>
                            <span className="fx-name">
                              {fx.name.replace(/\.(fs|frag|glsl)$/i, '')}
                            </span>
                          </button>
                        )
                      })}
                  </div>
                )}
                {isfError && (
                  <div className="u-hint" style={{ color: 'var(--danger)', marginTop: '3px' }}>
                    Shader non valido: {isfError}
                  </div>
                )}
                {isfFailed.length > 0 && (
                  <div className="u-hint" title={isfFailed.join(', ')} style={{ marginTop: '3px' }}>
                    {isfFailed.length} shader ignorati (non-generator o rotti)
                  </div>
                )}
                <div className="u-hint" style={{ marginTop: '3px', fontFamily: 'var(--font-mono)' }}>
                  Cartella: ~/.djtographikz/isf
                </div>
              </div>
              )}
              {/* image inputs of whatever shader is on: an ISF, a Shadertoy with iChannel, a look's shader */}
              {customOn && customImageInputs.length > 0 && (
                <div style={{ marginTop: 6 }}>
                  {customImageInputs.map(inp => (
                    <button key={inp} className="btn" style={{ marginRight: 6, marginBottom: 4 }} onClick={() => pickIsfImage(inp)}>
                      🖼 {inp}…
                    </button>
                  ))}
                </div>
              )}
            </div>
            {isfBrowserOpen && (
              // portal: a fixed modal inside the container-type strip stays trapped in it
              createPortal(<IsfBrowser onClose={() => setIsfBrowserOpen(false)} onImported={onIsfImported} />, document.body)
            )}
            </div>
          </div>
        )}

        {/* ====== POST FX TAB ====== */}
        {section === 'post' && (
          <div className="u-col">
            {/* Active chain — order and wet/dry both change the look a lot */}
            {postChain.length > 0 && (
              <div className="active-banner" style={{ flexDirection: 'column', alignItems: 'stretch', gap: '3px' }}>
                <div className="active-banner-label">Ordine dei filtri (dall'alto in basso)</div>
                {postChain.map((entry, i) => (
                  <SliderRow
                    key={entry.id}
                    label={`${i + 1} · ${postLabel(entry.id)}`}
                    value={entry.amount} min={0} max={1} step={0.05} percent
                    title="Quanto si sente il filtro"
                    onChange={v => setPostAmount(entry.id, v)}
                  >
                    <span className="chain-ctl">
                      <button className="btn btn-ghost btn-sm" title="Sposta su nella catena" onClick={() => movePost(entry.id, -1)} disabled={i === 0} aria-label="Sposta su nella catena">↑</button>
                      <button className="btn btn-ghost btn-sm" title="Sposta giù nella catena" onClick={() => movePost(entry.id, 1)} disabled={i === postChain.length - 1} aria-label="Sposta giù nella catena">↓</button>
                      <button className="btn btn-ghost btn-sm danger" title="Disattiva effetto" onClick={() => togglePost(entry.id)} aria-label="Disattiva effetto">×</button>
                    </span>
                  </SliderRow>
                ))}
              </div>
            )}

            {POST_CATEGORIES.map(cat => (
              <div key={cat.name}>
                <div className="cat-label">{cat.name}</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                  {cat.effects.map(fx => {
                    const isActive = activePosts.has(fx.id)
                    return (
                      <button type="button" aria-pressed={isActive}
                        key={fx.id}
                        className={`row-item${isActive ? ' active' : ''}`}
                        onClick={() => togglePost(fx.id)}
                        title={`${isActive ? 'Disattiva' : 'Attiva'} ${fx.label}`}
                       >
                        <span style={{ fontSize: '13px', lineHeight: 1, flexShrink: 0, opacity: isActive ? 1 : 0.4 }}>
                          {fx.icon}
                        </span>
                        <div className={`toggle${isActive ? ' active' : ''}`} />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div className="row-title">{fx.label}</div>
                          <div className="row-sub">{fx.desc}</div>
                        </div>
                      </button>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* ====== COLORS TAB ====== */}
        {section === 'color' && (
          <div className="u-col" style={{ gap: '10px' }}>
            {/* Palette grid */}
            <div>
              <div className="cat-label">Palette</div>
              <PaletteGrid isActive={i => activeColorPreset === i} onPick={selectColorPreset} />
            </div>

            {/* Custom palette */}
            <div>
              <button
                className={`pill${activeColorPreset === CUSTOM_INDEX ? ' active' : ''}`}
                onClick={() => selectColorPreset(CUSTOM_INDEX)}
                title="Palette personalizzata: scegli i tre colori"
                style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
              >
                <div style={{ display: 'flex', gap: '2px' }}>
                  {customColors.map((c, j) => (
                    <div key={j} style={{ width: '12px', height: '12px', borderRadius: '2px', background: c }} />
                  ))}
                </div>
                Custom
              </button>
              {activeColorPreset === CUSTOM_INDEX && (
                <div style={{ display: 'flex', gap: '4px', marginTop: '4px' }}>
                  {(['C1', 'C2', 'C3'] as const).map((label, i) => (
                    <div key={label} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px' }}>
                      <input
                        type="color"
                        value={customColors[i]}
                        title={`Colore ${i + 1} della palette custom`}
                        onChange={e => updateCustomColor(i as 0 | 1 | 2, e.target.value)}
                      />
                      <span className="u-hint">{label}</span>
                    </div>
                  ))}
                  <button className="btn btn-sm" style={{ alignSelf: 'center' }} title="Salva questi tre colori tra le tue palette"
                    onClick={() => {
                      warnPaletteLimit()
                      selectColorPreset(addUserPalette({ label: `Mia ${userPalettes().length + 1}`, colors: customColors }))
                      pushToast('Palette salvata', 'pal-save', undefined, 'ok')
                    }}>
                    Salva palette
                  </button>
                </div>
              )}
            </div>

            {/* Transition speed */}
            <SliderRow
              label="Velocità cambio"
              value={transitionSpeed} min={0} max={1} step={0.05}
              title="Velocità della transizione colore"
              onChange={handleTransitionSpeed}
            />

            {/* Master colour grade — the pass that makes it look graded, not raw */}
            <div>
              <div className="cat-label">Regolazione colore</div>
              {([
                { key: 'exposure' as const, label: 'Esposizione', min: 0.2, max: 2, step: 0.05 },
                { key: 'contrast' as const, label: 'Contrasto', min: 0.5, max: 2, step: 0.05 },
                { key: 'saturation' as const, label: 'Saturazione', min: 0, max: 2, step: 0.05 },
                { key: 'lift' as const, label: 'Neri', min: 0, max: 0.3, step: 0.01, hint: 'Alza il livello dei neri' },
                { key: 'vignette' as const, label: 'Vignetta', min: 0, max: 1.5, step: 0.05 },
              ] as { key: keyof Grade; label: string; min: number; max: number; step: number; hint?: string }[]).map(g => (
                <SliderRow
                  key={g.key} label={g.label} labelTitle={g.hint} reset={DEFAULT_GRADE[g.key]}
                  value={grade[g.key]} min={g.min} max={g.max} step={g.step}
                  onChange={v => updateGrade({ [g.key]: v })}
                />
              ))}
            </div>

            {/* Palette Cycling */}
            <div>
              <div className="cat-label">Ciclo palette</div>
              <button type="button" aria-pressed={cycleEnabled}
                className={`row-item${cycleEnabled ? ' active' : ''}`}
                onClick={toggleCycle}
                title="Cambia palette automaticamente a tempo o a beat"
                style={{ marginBottom: '4px' }}
              >
                <div className={`toggle${cycleEnabled ? ' active' : ''}`} />
                <span className="u-hint" style={cycleEnabled ? { color: 'var(--text-primary)' } : undefined}>
                  Cambio automatico
                </span>
              </button>

              <div style={{ display: 'flex', gap: '3px', marginBottom: '4px' }}>
                <button className={`pill${!cycleBeatSync ? ' active' : ''}`} title="Cambio palette a intervalli di tempo" onClick={() => handleCycleBeatSync(false)}>Timer</button>
                <button className={`pill${cycleBeatSync ? ' active' : ''}`} title="Cambio palette sincronizzato ai beat" onClick={() => handleCycleBeatSync(true)}>Beat</button>
              </div>

              <SliderRow
                label={cycleBeatSync ? 'Ogni (beat)' : 'Intervallo'}
                suffix={cycleBeatSync ? '' : 's'}
                value={cycleBeatSync ? cycleBeats : cycleInterval}
                min={cycleBeatSync ? 1 : 2}
                max={cycleBeatSync ? 64 : 30}
                step={1}
                onChange={v => cycleBeatSync ? handleCycleBeats(v) : handleCycleInterval(v)}
              />

              <div className="u-hint">Palette nel ciclo</div>
              <PaletteGrid
                size="sm"
                isActive={i => cycleSelection.has(i)}
                onPick={toggleCyclePreset}
                title={(i, label) => `${cycleSelection.has(i) ? 'Escludi' : 'Includi'} ${label} nel ciclo`}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

/** Memoised: App re-renders on every slider tick and remote command; this panel only depends on the engine. */
export const EffectPanel = React.memo(EffectPanelImpl)

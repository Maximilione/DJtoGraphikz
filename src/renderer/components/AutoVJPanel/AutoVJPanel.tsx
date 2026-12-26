import { memo, useEffect, useState } from 'react'
import { GENRE_CONFIGS, phraseBars, type AutoVJ, type Genre, type Phase } from '@engine/AutoVJ'
import type { EffectId, Engine } from '@engine/Engine'
import { AutoVJControl, PHASE_LABEL, phaseTitle, type VJStatus } from '../AutoVJ/AutoVJControl'
import { Panel } from '../Panel/Panel'
import { effectLabel, postLabel } from '../../catalog'
import { pushToast } from '../Toasts/Toasts'
import { loadUserScenes, saveUserScenes, sceneFromLook, userScenesByGenre, getOnlyMine, setOnlyMine, USER_SCENES_EVENT, type UserScene } from '../../userScenes'
import { sceneLabel } from '../../vjScene'
import { CLIP_MODES, type ClipMode } from '../../vjClips'
import { setClips, setExcluded, useVjPrefs } from '../../vjPrefs'
import { IconClose } from '../Icons/Icons'

// The AutoVJ instance lives in App (shared with Simple mode); this panel is just its Pro-view controls.
interface AutoVJPanelProps {
  engine: Engine | null
  vj: AutoVJ
  vjEnabled: boolean
  vjGenre: Genre
  vjStatus: VJStatus
  vjHeld: boolean
  onToggle: (on: boolean) => void
  onGenre: (g: Genre) => void
  onHold: (held: boolean) => void
  onNext: () => void
  onExclude: (id: EffectId) => void
}



function AutoVJPanelImpl({ engine, vj, vjEnabled, vjGenre, vjStatus, vjHeld, onToggle, onGenre, onHold, onNext, onExclude }: AutoVJPanelProps) {
  const { excluded, pace, clips } = useVjPrefs()
  const [hasClips, setHasClips] = useState(false)
  const config = GENRE_CONFIGS[vjGenre]
  const [mine, setMine] = useState<UserScene[]>(loadUserScenes)
  const [onlyMine, setOnlyMineState] = useState<boolean>(getOnlyMine)
  const [savePhase, setSavePhase] = useState<Phase | ''>('')

  useEffect(() => {
    if (!engine) return
    setHasClips(engine.getVideoDeck().clips.length > 0)
    return engine.onState(s => setHasClips(!!s.videoDeck?.clips.length))
  }, [engine])

  // the phone can save a scene or flip the flag while this panel is open
  useEffect(() => {
    const reload = () => { setMine(loadUserScenes()); setOnlyMineState(getOnlyMine()) }
    window.addEventListener(USER_SCENES_EVENT, reload)
    return () => window.removeEventListener(USER_SCENES_EVENT, reload)
  }, [])

  // the Auto VJ reads them from here, on every change and at mount
  useEffect(() => { vj.setUserScenes(userScenesByGenre(mine), onlyMine) }, [vj, mine, onlyMine])

  // From the stored list, not from `mine` of this render: a scene the phone
  // saved a moment ago, before the event re-read it here, was overwritten.
  const addCurrent = () => {
    if (!engine) return
    const phase = savePhase || vjStatus.phase
    const scene = sceneFromLook(engine, vjGenre, phase)
    if (typeof scene === 'string') { pushToast(scene, 'save-scene', undefined, 'err'); return }
    const next = [...loadUserScenes(), scene]
    // disk first: a scene shown as saved with the quota full was gone at restart
    if (saveUserScenes(next)) setMine(next)
  }
  const remove = (id: string) => {
    const all = loadUserScenes()
    const removed = all.find(m => m.id === id)
    if (!removed) return   // the phone may have changed the list meanwhile
    const next = all.filter(m => m.id !== id)
    if (!saveUserScenes(next)) return
    setMine(next)
    // a scene captured live on a look that will not come back
    pushToast('Scena rimossa', `scene-del-${id}`, { label: 'Annulla', fn: () => { const back = [...loadUserScenes(), removed]; if (saveUserScenes(back)) setMine(back) } })
  }
  const toggleOnlyMine = (on: boolean) => { setOnlyMineState(on); setOnlyMine(on) }
  const mineHere = mine.filter(m => m.genre === vjGenre)

  return (
    <Panel id="autovj" title="Auto VJ">
      <div className="u-col">
        <AutoVJControl
          enabled={vjEnabled} genre={vjGenre} status={vjStatus}
          onToggle={onToggle} onGenre={onGenre}
          held={vjHeld} onHold={onHold}
          onNext={onNext} onExclude={onExclude}
        />

        {hasClips && (
          <label className="u-col" style={{ gap: 4 }}>
            <span className="label">Usa le mie clip</span>
            <select style={{ width: '100%' }} value={clips} onChange={e => setClips(e.target.value as ClipMode)}
              title="Le clip del deck B a tutto schermo mentre l'Auto VJ guida. Se tocchi il deck B, il crossfader o la fusione, comandi tu fino alla prossima fase">
              {CLIP_MODES.map(m => <option key={m.mode} value={m.mode}>{m.label}</option>)}
            </select>
          </label>
        )}

        {excluded.length > 0 && (
          <div className="u-col" style={{ gap: 4 }}>
            <div className="cat-label">Esclusi dall'Auto VJ</div>
            <ul style={{ margin: 0, paddingLeft: 0, listStyle: 'none' }}>
              {excluded.map(id => (
                <li key={id} className="u-row" style={{ minHeight: 28 }}>
                  <span style={{ flex: 1, minWidth: 0, fontSize: 'var(--fs-xs)' }}>{effectLabel(id)}</span>
                  <button type="button" className="btn btn-sm" onClick={() => setExcluded(id, false)} aria-label={`Rimetti ${effectLabel(id)} nell'Auto VJ`} title="Rimetti nell'Auto VJ"><IconClose size={14} /></button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* The user's own scenes for this genre */}
        <div className="u-col" style={{ gap: 4 }}>
          {/* titled, with the count elsewhere: a genre change made the list vanish as if lost */}
          <div className="cat-label">Le mie scene · {config.label}{mine.length > mineHere.length ? ` (${mine.length - mineHere.length} in altri generi)` : ''}</div>
          <div className="u-col" style={{ gap: 4 }}>
            <select style={{ width: '100%' }} value={savePhase} onChange={e => setSavePhase(e.target.value as Phase | '')} title="In quale momento del pezzo va questa scena">
              <option value="">fase: {PHASE_LABEL[vjStatus.phase]} (attuale)</option>
              {(['break', 'build', 'groove', 'peak'] as Phase[]).map(ph => <option key={ph} value={ph}>{phaseTitle(ph)}</option>)}
            </select>
            <button type="button" className="btn" onClick={addCurrent} disabled={!engine}
              title="Salva l'effetto corrente con parametri, mapping audio e post-FX come scena di questo genere. Uno shader importato entra sempre con un taglio netto; sul drop, solo se è già andato in onda da quando l'app è aperta">
              + Look corrente come scena
            </button>
          </div>
          {mineHere.length > 0 && (
            <>
              <label className="u-row" style={{ cursor: 'pointer', minHeight: 28 }}
                title="Sul drop uno shader importato entra solo se è già andato in onda da quando l'app è aperta: se al picco hai solo shader nuovi, resta l'immagine di prima fino al cambio seguente">
                <input type="checkbox" checked={onlyMine} onChange={e => toggleOnlyMine(e.target.checked)} />
                <span className="label">Usa solo le mie, nelle fasi dove ne ho</span>
              </label>
              <ul style={{ margin: 0, paddingLeft: 0, listStyle: 'none' }}>
                {mineHere.map(m => (
                  <li key={m.id} className="u-row" style={{ minHeight: 28 }}>
                    <span style={{ flex: 1, minWidth: 0, fontSize: 'var(--fs-xs)', overflowWrap: 'anywhere' }}>{sceneLabel(m)} · {PHASE_LABEL[m.phase]}{m.posts.length ? ` · ${m.posts.map(postLabel).join('+')}` : ''}</span>
                    <button type="button" className="btn btn-sm" onClick={() => remove(m.id)} aria-label={`Rimuovi la scena ${m.name}`} title="Rimuovi"><IconClose size={14} /></button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>

        {/* Genre info */}
        <details className="u-hint">
          <summary style={{ cursor: 'pointer', marginBottom: '4px' }} title="Dettagli della configurazione del genere">
            Configurazione {config.label}
          </summary>
          <div style={{ paddingLeft: '6px', lineHeight: '1.6' }}>
            {(['break', 'build', 'groove', 'peak'] as Phase[]).map(ph => (
              <div key={ph}>
                <span style={{ color: 'var(--text-primary)' }}>{phaseTitle(ph)}:</span>{' '}
                {config.scenes.filter(sc => sc.phase === ph).map(sc => effectLabel(sc.effect)).join(', ')}
              </div>
            ))}
            <div>
              <span style={{ color: 'var(--text-primary)' }}>Frase:</span>{' '}
              {phraseBars(config, 'groove', pace)} battute nel groove, {phraseBars(config, 'peak', pace)} al picco, {phraseBars(config, 'break', pace)} in pausa
            </div>
            <div>
              <span style={{ color: 'var(--text-primary)' }}>Cambio:</span>{' '}
              {config.cut.seconds}s sul groove · 2.5s verso la pausa · taglio secco sul drop
            </div>
            {/* Palette swatches */}
            <div style={{ display: 'flex', gap: '4px', marginTop: '3px' }}>
              {config.palettes.map((pal, i) => (
                <div key={i} style={{ display: 'flex', gap: '1px' }}>
                  {pal.map((c, j) => (
                    <div key={j} style={{ width: '8px', height: '8px', borderRadius: '1px', background: c }} />
                  ))}
                </div>
              ))}
            </div>
          </div>
        </details>
      </div>
    </Panel>
  )
}

/** Memoised: App re-renders on every fader tick; every prop here is stable or state. */
export const AutoVJPanel = memo(AutoVJPanelImpl)

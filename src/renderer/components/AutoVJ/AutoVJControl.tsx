import { useRef } from 'react'
import { GENRE_CONFIGS, type Genre, type Phase } from '@engine/AutoVJ'
import { GENRES } from '../../catalog'
import type { EffectId } from '@engine/Engine'
import { IconNext, IconPause, IconPlay } from '../Icons/Icons'
import { PACES, proposedGenre, setKeepColors, setPace, useVjPrefs } from '../../vjPrefs'

export interface VJStatus {
  /** what the Auto VJ has put on air; null until its first change */
  effect: EffectId | null
  /** the scene's name for the screen; '' until then */
  label: string
  /** one of the user's own scenes */
  mine: boolean
  count: number
  phase: Phase
}

interface AutoVJControlProps {
  enabled: boolean
  genre: Genre
  status: VJStatus
  onToggle: (on: boolean) => void
  onGenre: (g: Genre) => void
  /** picture stays put, phase detection keeps tracking the music underneath */
  held: boolean
  onHold: (held: boolean) => void
  onNext: () => void
  onExclude: (id: EffectId) => void
}

/**
 * The one Auto VJ control.
 *
 * There were two: Simple mode drew a big `.simple-autovj` button and a bare
 * `<select>` of genre names, while the Auto VJ panel drew a `.row-item` toggle
 * and ten `.row-item` buttons carrying the descriptions. Same two decisions —
 * on or off, which genre — in two markups, with the descriptions in only one
 * of them. The list of ten became a select that carries the descriptions, so
 * both modes say the same thing and Pro spends one control where it spent ten.
 */
/** The phase names, once. Everything that shows a phase reads them from here. */
export const PHASE_LABEL: Record<Phase, string> = { break: 'pausa', build: 'salita', groove: 'groove', peak: 'picco' }
/** "Pausa": the same word where it opens a line */
export const phaseTitle = (ph: Phase) => PHASE_LABEL[ph][0].toUpperCase() + PHASE_LABEL[ph].slice(1)

export const MINE_NOT_EXCLUDED = 'È una tua scena: toglila dal pannello Auto VJ'

/**
 * "Non mostrarlo più": the opposite of "Tieni", so small and at the bottom of
 * both cards, away from it. One line whatever it says: the scene can change
 * under the pointer, and the buttons above must not move.
 */
export function VJExclude({ status, onExclude }: { status: VJStatus; onExclude: (id: EffectId) => void }) {
  const { excluded } = useVjPrefs()
  // the effect shown when the button went down, not the one that came in before it went up
  const pressed = useRef<EffectId | null>(null)
  const already = !!status.effect && !status.mine && excluded.includes(status.effect)
  const text = status.mine ? MINE_NOT_EXCLUDED : already ? 'Già escluso: non tornerà' : 'Non mostrarlo più'
  return (
    <button type="button" className="btn btn-ghost btn-sm vj-exclude"
      disabled={!status.effect || status.mine || already}
      onPointerDown={() => { pressed.current = status.effect }}
      onClick={e => { const id = e.detail ? pressed.current : status.effect; if (id) onExclude(id) }}
      title={status.mine ? MINE_NOT_EXCLUDED : 'L\'Auto VJ non sceglie più questo effetto. Resta nella griglia, nei look e nelle scalette'}
    ><span>{text}</span></button>
  )
}

export function AutoVJControl({ enabled, genre, status, onToggle, onGenre, held, onHold, onNext, onExclude }: AutoVJControlProps) {
  const prefs = useVjPrefs()
  const last = proposedGenre(prefs)
  return (
    <>
      <button type="button" aria-pressed={enabled}
        className={`row-item${enabled ? ' active' : ''}`}
        onClick={() => onToggle(!enabled)}
        title="Cambia effetti, post-FX e colori da solo, a tempo di musica"
      >
        <div className={`toggle${enabled ? ' active' : ''}`} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="row-title">{enabled ? 'Auto VJ attivo' : 'Auto VJ'}</div>
          {/* one line, no count: wrapping moved 'Ferma qui' under the pointer as scenes changed */}
          <div className="row-sub" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {enabled
              ? `${PHASE_LABEL[status.phase]} · ora: ${status.label || '—'}`
              : last ? `Riparte da ${GENRE_CONFIGS[last].label}` : 'Fa tutto da solo, a tempo di musica'}
          </div>
        </div>
      </button>
      {enabled && (
        <button type="button" className="btn btn-primary" disabled={held} onClick={onNext}
          title="Cambia subito, senza aspettare la fine della frase">
          <IconNext size={12} /> Prossima scena
        </button>
      )}
      {enabled && (
        <button type="button" aria-pressed={held}
          className={`btn btn-sm${held ? ' is-armed' : ''}`}
          onClick={() => onHold(!held)}
          title="Tiene fermo il look attuale — fasi e palette continuano a seguire la musica sotto, pronte a ripartire"
        >
          {held ? <><IconPlay size={12} /> Riprendi</> : <><IconPause size={12} /> Ferma qui</>}
        </button>
      )}
      <select
        className="vj-genre"
        value={genre}
        onChange={e => onGenre(e.target.value as Genre)}
        title="Genere musicale — imposta effetti, colori e velocità"
      >
        {GENRES.map(g => (
          <option key={g.id} value={g.id}>{g.label} — {g.desc.toLowerCase()}</option>
        ))}
      </select>
      <div className="u-row vj-pace" role="group" aria-label="Cambi">
        <span className="label">Cambi</span>
        {PACES.map(p => (
          <button key={p.pace} type="button" className={`pill${prefs.pace === p.pace ? ' active' : ''}`} aria-pressed={prefs.pace === p.pace}
            onClick={() => setPace(p.pace)} title="Quanto dura una scena. Il drop taglia sempre subito">{p.label}</button>
        ))}
      </div>
      <label className="u-row" style={{ cursor: 'pointer', minHeight: 28 }}
        title="L'Auto VJ cambia effetti ma non la palette. Look e ciclo palette continuano a cambiarla.">
        <input type="checkbox" checked={prefs.keepColors} onChange={e => setKeepColors(e.target.checked)} />
        <span className="label">Tieni questi colori</span>
      </label>
      {enabled && <VJExclude status={status} onExclude={onExclude} />}
    </>
  )
}

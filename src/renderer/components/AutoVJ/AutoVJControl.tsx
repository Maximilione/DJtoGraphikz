import type { Genre, Phase } from '@engine/AutoVJ'
import { GENRES, effectLabel } from '../../catalog'
import type { EffectId } from '@engine/Engine'
import { IconPause, IconPlay } from '../Icons/Icons'

interface AutoVJControlProps {
  enabled: boolean
  genre: Genre
  status: { current: string; count: number; phase: Phase }
  onToggle: (on: boolean) => void
  onGenre: (g: Genre) => void
  /** picture stays put, phase detection keeps tracking the music underneath */
  held?: boolean
  onHold?: (held: boolean) => void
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

export function AutoVJControl({ enabled, genre, status, onToggle, onGenre, held = false, onHold }: AutoVJControlProps) {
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
              ? `${PHASE_LABEL[status.phase]} · ora: ${status.current ? effectLabel(status.current as EffectId) : '—'}`
              : 'Fa tutto da solo, a tempo di musica'}
          </div>
        </div>
      </button>
      {enabled && onHold && (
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
    </>
  )
}

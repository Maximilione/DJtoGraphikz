import { useEffect, useRef, useState } from 'react'
import { MAX_USER, addUserPalette, allPalettes, isUserPalette, onPalettes, pixelsFromImageFile, removeUserPalette, userPalettes } from '../../palettes'
import { paletteFromPixels } from '../../paletteFromImage'
import { pushToast } from '../Toasts/Toasts'

interface PaletteGridProps {
  isActive: (i: number) => boolean
  onPick: (i: number) => void
  /** Tooltip for slot `i`; defaults to the palette's name. */
  title?: (i: number, label: string) => string
  /** sm = the cycle chooser, md = the Effetti panel, lg = Simple mode. */
  size?: 'sm' | 'md' | 'lg'
}

/**
 * The one grid of palettes.
 *
 * There were three: the Effetti panel drew sixteen buttons with names under
 * the swatches, the palette-cycle chooser drew the same sixteen smaller and
 * faded, and Simple mode drew them again with its own `.simple-palette` class
 * — three grid templates written inline, three swatch sizes, one list.
 *
 * The last slot takes a picture (Q2): drop the club's flyer or logo on it, or
 * click it to choose a file, and its colours become a palette of yours.
 */
/** addUserPalette drops the oldest beyond MAX_USER: say so before it happens */
export function warnPaletteLimit() {
  const u = userPalettes()
  if (u.length >= MAX_USER) pushToast(`Limite ${MAX_USER} palette: rimossa la più vecchia (${u[0].label})`, 'pal-limit')
}

/**
 * Saturation at 0 in Regolazione colore greys every palette out: the pick
 * lands (the colours do change) but the wall stays black and white, and the
 * setting persists across sessions. Say so at the moment a palette is picked.
 */
export function warnDesaturated(saturation: number, restore: () => void) {
  if (saturation < 0.2) pushToast('Saturazione a zero: la palette resta in bianco e nero', 'pal-desat', { label: 'Ripristina', fn: restore })
}

// each removal has its own toast and its own undo
let removals = 0

export function PaletteGrid({ isActive, onPick, title, size = 'md' }: PaletteGridProps) {
  const [, bump] = useState(0)
  useEffect(() => onPalettes(() => bump(n => n + 1)), [])
  const [over, setOver] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const palettes = allPalettes()

  const fromFile = async (file: File | undefined) => {
    if (!file) return   // a cancelled dialog is not an error
    if (!file.type.startsWith('image/')) { pushToast('Nessuna palette da questo file', 'palette-img', undefined, 'err'); return }
    try {
      const colors = paletteFromPixels(await pixelsFromImageFile(file))
      if (!colors) { pushToast('Nessuna palette da questo file', 'palette-img', undefined, 'err'); return }
      warnPaletteLimit()
      const idx = addUserPalette({ label: file.name.replace(/\.[^.]+$/, '').slice(0, 14) || 'Mia', colors })
      onPick(idx)
    } catch {
      // an unreadable file used to be an unhandled rejection and no feedback
      pushToast('Immagine non leggibile', 'palette-img', undefined, 'err')
    }
  }

  return (
    <div className={`pal-grid pal-grid-${size}`}>
      {palettes.map((preset, i) => {
        const active = isActive(i)
        const mine = isUserPalette(i)
        const remove = () => {
          const undo = removeUserPalette(i)
          if (!undo) return
          pushToast(`Palette ${preset.label} rimossa`, `pal-del-${++removals}`, { label: 'Annulla', fn: () => {
            // back at its old place; full again in the meantime: say so rather than push out another one
            if (undo() < 0) pushToast(`Limite ${MAX_USER} palette: ${preset.label} non ripristinata`, 'pal-undo', undefined, 'err')
          } })
        }
        return (
          <button
            key={`${i}-${preset.label}`}
            type="button"
            aria-pressed={active}
            className={`btn pal-btn${active ? ' active' : ''}`}
            onClick={() => onPick(i)}
            // not in the cycle chooser: its tooltip says Includi/Escludi, no word of removal
            onContextMenu={mine && size !== 'sm' ? (e => { e.preventDefault(); remove() }) : undefined}
            onKeyDown={mine && size !== 'sm' ? (e => {
              // Delete only: Backspace is what a hand presses by reflex, thinking it is in a text field
              if (e.key !== 'Delete' || e.repeat) return
              e.preventDefault()
              remove()
            }) : undefined}
            title={title ? title(i, preset.label) : preset.plugin ? `Palette ${preset.label} (plugin)` : mine ? `Palette ${preset.label} (tua — tasto destro o Canc per rimuoverla)` : `Palette ${preset.label}`}
          >
            <span className="pal-swatches">
              {preset.colors.map((c, j) => <span key={j} className="pal-sw" style={{ background: c }} />)}
            </span>
            {size === 'md' && <span className="pal-name">{preset.label}</span>}
          </button>
        )
      })}
      {size !== 'sm' && (
        <button
          type="button"
          className={`btn pal-btn pal-drop${over ? ' drag-over' : ''}`}
          title="Trascina qui il flyer o il logo del locale, o clicca per scegliere un'immagine: i suoi colori diventano una palette"
          onClick={() => fileRef.current?.click()}
          onDragOver={e => { e.preventDefault(); setOver(true) }}
          onDragLeave={() => setOver(false)}
          onDrop={e => { e.preventDefault(); setOver(false); void fromFile(e.dataTransfer.files[0]) }}
        >
          <span className="pal-swatches" aria-hidden="true"><span className="pal-sw" style={{ background: 'transparent', border: '1px dashed currentColor' }} /></span>
          {size === 'md' && <span className="pal-name">+ immagine</span>}
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={e => { void fromFile(e.target.files?.[0]); e.target.value = '' }} />
        </button>
      )}
    </div>
  )
}

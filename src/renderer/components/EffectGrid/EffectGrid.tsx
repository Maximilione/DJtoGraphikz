import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type FocusEvent } from 'react'
import type { EffectId } from '@engine/Engine'
import { ALL_EFFECTS, EFFECT_CATEGORIES, EFFECT_PALETTE_USE } from '../../catalog'
import { getThumb, onThumbs, thumbBackground } from '../../fxThumbs'
import { PHASE_LABEL } from '../AutoVJ/AutoVJControl'
import { getFavs, getPhase, getRecent, isFav, onPicks, suggestedNow, toggleFav } from '../../fxPicks'
import { IconStar } from '../Icons/Icons'

interface EffectGridProps {
  activeId: EffectId | null
  onPick: (id: EffectId) => void
  /** 'lg' is the Simple-mode grid: taller rows, bigger icon, no ellipsis games */
  size?: 'sm' | 'lg'
  /** substring filter on label or id; empty shows everything */
  search?: string
}

/**
 * The one grid of effects.
 *
 * There used to be two: the Pro panel drew 46 buttons with `.fx-btn`/`.fx-ico`
 * and the Simple panel drew the same 46 with `.simple-fx`/`.fx-icon` — two
 * markup trees, two class families, and two class names one letter apart. They
 * had already drifted (only one of them had live thumbnails on the buttons),
 * which is what a second copy always does.
 *
 * Memoised: the parent re-renders on every engine emit, and 46 buttons with
 * thumbnails are the most expensive thing in the sidebar. Being memoised, it
 * no longer re-renders with the parent when a thumbnail lands: it listens for
 * them itself.
 */
// Folded categories survive a tab switch (the panel unmounts the grid).
const folded = new Set<string>()

const matches = (fx: { label: string; id: string }, q: string) => fx.label.toLowerCase().includes(q) || fx.id.includes(q)

const BY_ID = new Map(ALL_EFFECTS.map(fx => [fx.id, fx]))
const SUGGESTED_MAX = 6
const FAV_ROW = 'Preferiti'

export const EffectGrid = memo(function EffectGrid({ activeId, onPick, size = 'sm', search = '' }: EffectGridProps) {
  const [, force] = useState(0)
  useEffect(() => onThumbs(() => force(n => n + 1)), [])
  useEffect(() => onPicks(() => force(n => n + 1)), [])
  // "Adatti ora" follows the music: when the focused effect leaves the row the
  // focus fell to <body>, and Space there taps the tempo. Its first one takes it.
  const suggested = useRef<HTMLDivElement>(null)
  const focused = useRef<Element | null>(null)
  useLayoutEffect(() => {
    if (!focused.current || focused.current.isConnected) return
    focused.current = null
    if (document.activeElement === document.body) suggested.current?.querySelector('button')?.focus()
  })
  const q = search.trim().toLowerCase()
  // the filter was computed twice per render (once for "no results", once per category)
  const shownByCat = useMemo(
    () => EFFECT_CATEGORIES.map(cat => (q ? cat.effects.filter(fx => matches(fx, q)) : cat.effects)),
    [q],
  )

  const button = (fx: { id: EffectId; label: string; icon: string }, row = '') => {
    const isActive = activeId === fx.id
    const thumb = getThumb(fx.id)
    const pal = EFFECT_PALETTE_USE[fx.id]
    const fav = isFav(fx.id)
    return (
      <button
        key={row + fx.id}
        aria-pressed={isActive}
        onClick={() => onPick(fx.id)}
        onContextMenu={e => { e.preventDefault(); toggleFav(fx.id) }}
        // S for stella: free among the global hotkeys, and stopped here so a
        // future global S cannot fire together with it
        onKeyDown={e => {
          if (e.key.toLowerCase() !== 's' || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return
          e.stopPropagation()
          // un-starring inside the favourites row removes this very button: the
          // focus would fall to <body> and the next key would be a global hotkey
          if (fav && row === FAV_ROW) {
            const b = e.currentTarget
            const to = b.nextElementSibling ?? b.previousElementSibling
              ?? b.closest('.fx-quick')?.nextElementSibling?.querySelector('button, summary')
            if (to instanceof HTMLElement) to.focus()
          }
          toggleFav(fx.id)
        }}
        className={`fx-btn${size === 'lg' ? ' fx-btn-lg' : ''}${isActive ? ' active' : ''}${thumb ? ' fx-thumb' : ''}`}
        title={`Effetto ${fx.label}${pal ? ` — usa ${pal === 1 ? 'un solo colore' : 'due colori'} della palette` : ''} · tasto destro o S: ${fav ? 'togli dai' : 'aggiungi ai'} preferiti`}
        style={thumb ? { background: thumbBackground(thumb, isActive) } : undefined}
      >
        <span className="fx-name">{fx.label}</span>
        {fav && <span className="fx-fav" role="img" aria-label="preferito"><IconStar size={10} /></span>}
        {pal && <span className="fx-pal" role="img" aria-label={`${pal} ${pal === 1 ? 'colore' : 'colori'}`}>{Array.from({ length: pal }, (_, k) => <i key={k} />)}</span>}
      </button>
    )
  }

  // Quick rows: hidden while searching (the search is already the quick way).
  // "Adatti ora" follows the phase, which moves with the music even with the
  // Auto VJ off: 3 to 29 effects per phase made the grid below jump under the
  // pointer. Capped at SUGGESTED_MAX and padded with hidden buttons, so the
  // row keeps its height; the user's own lists come first.
  const quick = q ? [] : ([
    [FAV_ROW, FAV_ROW, getFavs(), false],
    ['Recenti', 'Recenti', getRecent(), false],
    // a fixed key: with the phase in it every change remounted the whole row
    ['Adatti', `Adatti ora · ${PHASE_LABEL[getPhase()]}`, suggestedNow().slice(0, SUGGESTED_MAX), true],
  ] as [string, string, EffectId[], boolean][]).filter(([, , ids]) => ids.length > 0)
  const quickRows = quick.map(([key, name, ids, pad]) => (
    <div key={key} className="fx-quick"
      {...(pad && {
        ref: suggested,
        onFocus: (e: FocusEvent<HTMLElement>) => { focused.current = e.target },
        onBlur: () => { focused.current = null },
      })}>
      <div className="cat-label">{name}</div>
      <div className={`fx-grid${size === 'lg' ? ' fx-grid-lg' : ''}`}>
        {ids.map(id => BY_ID.get(id)).filter(fx => !!fx).map(fx => button(fx!, key))}
        {pad && Array.from({ length: SUGGESTED_MAX - ids.length }, (_, i) => (
          <div key={`pad${i}`} className="fx-btn" style={{ visibility: 'hidden' }} aria-hidden="true" />
        ))}
      </div>
    </div>
  ))

  if (q && shownByCat.every(list => list.length === 0)) {
    return <div className="u-hint">Nessun effetto di serie per «{search.trim()}»</div>
  }

  // One click to a category (the wide Pro bench only; hidden elsewhere by CSS):
  // open it and scroll it to the top of the list.
  const jump = (name: string) => {
    folded.delete(name)
    force(n => n + 1)
    requestAnimationFrame(() => document.getElementById(`fxcat-${name}`)?.scrollIntoView({ block: 'start' }))
  }
  const jumpRow = size === 'sm' && !q && (
    <div className="fx-jump">
      {EFFECT_CATEGORIES.map(cat => (
        <button key={cat.name} className="pill" onClick={() => jump(cat.name)} title={`Vai a ${cat.name}`}>{cat.name}</button>
      ))}
    </div>
  )

  return (
    <>
      {jumpRow}
      {quickRows}
      {EFFECT_CATEGORIES.map((cat, ci) => {
        const shown = shownByCat[ci]
        if (shown.length === 0) return null
        const grid = (
          <div className={`fx-grid${size === 'lg' ? ' fx-grid-lg' : ''}`}>
              {shown.map(fx => button(fx))}
          </div>
        )
        // Simple mode: always open, no folding to get lost in
        if (size === 'lg') return <div key={cat.name}><div className="cat-label">{cat.name}</div>{grid}</div>
        const activeHere = cat.effects.find(fx => fx.id === activeId)
        return (
          <details
            key={cat.name} id={`fxcat-${cat.name}`} className="fx-cat"
            open={!!q || !folded.has(cat.name)}
            onToggle={e => {
              if (q) return // a search forces every match open: not the user's choice
              const open = (e.currentTarget as HTMLDetailsElement).open
              if (open !== folded.has(cat.name)) return // already so: the toggle fired at mount, or by our own render
              if (open) folded.delete(cat.name); else folded.add(cat.name)
              // the browser folded it, React still believes `open`: without a
              // render the jump buttons and the search could not open it again
              force(n => n + 1)
            }}
          >
            <summary>
              {cat.name} <span className="fx-cat-n">{shown.length}</span>
              {activeHere && <span className="fx-cat-on">● {activeHere.label}</span>}
            </summary>
            {grid}
          </details>
        )
      })}
    </>
  )
})

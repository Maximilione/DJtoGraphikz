import React, { useState, useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { shouldIgnoreHotkey } from '../../hotkeys'
import { momentary } from '../../momentary'
import type { Engine } from '@engine/Engine'
import { pushToast } from '../Toasts/Toasts'
import { loadLooks, persistLooks, makeThumb, SLOTS, SAVE_LOOK_EVENT, LOOKS_SEEDED_EVENT, type SavedLook } from '../../looks'
import { Panel } from '../Panel/Panel'
import { IconClose, IconEdit } from '../Icons/Icons'

/** Focus on the pad of slot `i`, look or empty */
const focusSlot = (grid: Element | null, i: number) => {
  let el = grid?.querySelectorAll<HTMLElement>(':scope > .look-slot')[i]
  // Simple hides every empty pad after the first: focus() on one of those does nothing
  if (el?.offsetParent === null) el = grid?.querySelector<HTMLElement>('.look-slot.empty') ?? el
  ;(el?.matches('button') ? el : el?.querySelector<HTMLElement>('.look-hit'))?.focus()
}

/** bare: the grid alone, no Panel — Live and Simple draw it full height. A Panel folded in Pro
 *  used to take the looks away from Live as well, body unmounted. */
function LookBankImpl({ engine, onManual, last, setLast, bare, compactEmpty }: {
  engine: Engine
  onManual?: () => (() => void) | undefined
  /** the last pad recalled, from any surface (-1: none): stays marked, honestly named — nothing knows whether it is still on the wall */
  last: number
  setLast: React.Dispatch<React.SetStateAction<number>>
  bare?: boolean
  compactEmpty?: boolean
}) {
  // Simple: one empty slot is enough to show the gesture; the other fourteen were a wall of '+'
  const [showAll, setShowAll] = useState(false)
  const [looks, setLooks] = useState<(SavedLook | null)[]>(loadLooks)
  // What the triggers and the undo toasts read: the state as it is now, not
  // the render they were created in. With `looks` in their deps the window
  // keydown listener was removed and re-added on every save, rename or swap.
  const looksRef = useRef(looks)
  looksRef.current = looks
  const [active, setActive] = useState(-1)
  const activeTimer = useRef(0)
  // U3.3 — inline rename + drag&drop reorder
  const [renaming, setRenaming] = useState(-1)
  const [renameText, setRenameText] = useState('')
  const [dragOver, setDragOver] = useState(-1)
  const dragFrom = useRef(-1)
  const gridRef = useRef<HTMLDivElement>(null)
  /** slot to focus once the bank just committed is drawn, -1: none */
  const refocus = useRef(-1)
  /** colors of a look overwritten → colors of the one put over it, when both saves share one 'Annulla': how it still finds the slot */
  const savedOver = useRef(new WeakMap<object, [string, string, string]>())

  /**
   * Disk first, then screen. The writes and the toasts used to sit inside the
   * setLooks updaters, which React runs during render and twice under
   * StrictMode: double toasts, double 100-200 KB writes.
   *
   * A pad that turns from look to empty or back is another element: reached
   * from the keyboard it hands the focus on, or the next Space would tap the
   * tempo. undone: the slot an 'Annulla' puts back, its toast goes away too.
   */
  const commit = useCallback((next: (SavedLook | null)[], undone = -1): boolean => {
    if (!persistLooks(next)) {
      pushToast('Spazio esaurito: il Look Bank non è stato salvato', 'look-quota', undefined, 'err')
      return false
    }
    const grid = gridRef.current
    const focused = grid && document.querySelector('button:focus-visible')
    refocus.current = !focused ? -1 : focused.closest('.toast') ? undone
      : [...grid.querySelectorAll(':scope > .look-slot')].findIndex(s => s.contains(focused))
    looksRef.current = next
    setLooks(next)
    return true
  }, [])

  // not in a frame callback: a save draws after an await, and the frame could come first
  useLayoutEffect(() => {
    if (refocus.current >= 0 && document.activeElement === document.body) focusSlot(gridRef.current, refocus.current)
    refocus.current = -1
  }, [looks])

  // Mirror filled slots (thumbs included) to the phone remote — on mount and
  // on change, settled 250 ms: a reorder is several swaps in a row, and each
  // one used to send sixteen thumbnails over IPC
  useEffect(() => {
    const t = window.setTimeout(() => {
      try {
        window.api?.sendRemoteLooks(
          looks.flatMap((l, index) => (l ? [{ index, name: l.name, thumb: l.thumb }] : []))
        )
      } catch (_) {}
    }, 250)
    return () => clearTimeout(t)
  }, [looks])

  const saveLook = useCallback(async (i: number) => {
    const preset = engine.createPreset(`Look ${i + 1}`)
    const thumb = await makeThumb(engine)
    // read AFTER the await: another save could have landed meanwhile
    const cur = looksRef.current
    const previous = cur[i]
    const next = [...cur]
    next[i] = { name: previous?.name ?? preset.name, preset, thumb }
    if (!commit(next)) return
    if (previous) {
      // Overwriting was the one destructive path with no way back, while
      // DELETING a look has had undo all along.
      const shared = pushToast(`Look ${i + 1} sovrascritto`, `look-save-${i}`, {
        label: 'Annulla',
        fn: () => {
          const back = [...looksRef.current]
          // the look just saved may have been moved: colors is the one object a swap and a rename both keep.
          // Or saved over again: a second save in the same toast keeps this undo, the one to the original
          let at = -1
          for (let c: typeof preset.colors | undefined = preset.colors; at < 0 && c; c = savedOver.current.get(c)) at = back.findIndex(l => l?.preset.colors === c)
          if (at < 0) at = back[i] ? back.findIndex(l => !l) : i
          if (at < 0) { pushToast('Look Bank pieno: look non ripristinato', 'look-back', undefined, 'err'); return }
          back[at] = previous
          if (commit(back, at) && at !== i) pushToast(`Look ripristinato nello slot ${at + 1}`, 'look-back', undefined, 'ok')
        },
      }, 'ok')
      // with a toast of its own the look put over has its own undo, and the older one must not erase it
      if (shared && previous.preset.colors) savedOver.current.set(previous.preset.colors, preset.colors)
    } else {
      pushToast(`Look ${i + 1} salvato`, `look-save-${i}`, undefined, 'ok')
    }
  }, [engine, commit])

  // A save asked by the phone (long press on an empty pad): only into an
  // empty slot, a look on the bank is never overwritten from the room
  useEffect(() => {
    const onSave = (e: Event) => {
      const i = (e as CustomEvent<number>).detail
      if (!Number.isInteger(i) || i < 0 || i >= looksRef.current.length) return
      if (looksRef.current[i]) pushToast(`Look ${i + 1} già occupato: non salvato`, `look-save-${i}`, undefined, 'err')
      else void saveLook(i)
    }
    window.addEventListener(SAVE_LOOK_EVENT, onSave)
    return () => window.removeEventListener(SAVE_LOOK_EVENT, onSave)
  }, [saveLook])

  useEffect(() => {
    const onSeeded = () => setLooks(loadLooks())
    window.addEventListener(LOOKS_SEEDED_EVENT, onSeeded)
    return () => window.removeEventListener(LOOKS_SEEDED_EVENT, onSeeded)
  }, [])

  const deleteLook = useCallback((i: number) => {
    const removed = looksRef.current[i]
    const next = [...looksRef.current]
    next[i] = null
    if (!commit(next)) return
    setLast(l => (l === i ? -1 : l))
    if (removed) {
      // U3.4 — undo: put the captured look back in its slot
      pushToast(`Look ${i + 1} eliminato`, `look-del-${i}`, {
        label: 'Annulla',
        fn: () => {
          // the slot may have been filled meanwhile: that look is not ours to erase
          const back = [...looksRef.current]
          const at = back[i] ? back.findIndex(l => !l) : i
          if (at < 0) { pushToast('Look Bank pieno: look non ripristinato', 'look-back', undefined, 'err'); return }
          back[at] = removed
          if (commit(back, at) && at !== i) pushToast(`Look ripristinato nello slot ${at + 1}`, 'look-back', undefined, 'ok')
        },
      })
    }
  }, [commit, setLast])

  const renameLook = useCallback((i: number, name: string) => {
    const trimmed = name.trim()
    if (!trimmed) return
    const next = [...looksRef.current]
    const l = next[i]
    if (!l) return
    next[i] = { ...l, name: trimmed, preset: { ...l.preset, name: trimmed } }
    commit(next)
  }, [commit])

  const swapLooks = useCallback((a: number, b: number) => {
    if (a === b || a < 0 || b < 0) return
    const next = [...looksRef.current]
    ;[next[a], next[b]] = [next[b], next[a]]
    if (commit(next)) setLast(l => (l === a ? b : l === b ? a : l))
  }, [commit, setLast])

  const trigger = useCallback((i: number) => {
    const look = looksRef.current[i]
    if (!look) return
    const restoreVj = onManual?.()   // a recalled look takes over from the Auto VJ, as the phone's look does
    engine.applyPreset(look.preset)
    setActive(i)
    setLast(i)
    clearTimeout(activeTimer.current)
    activeTimer.current = window.setTimeout(() => setActive(prev => (prev === i ? -1 : prev)), 600)
    return restoreVj
  }, [engine, onManual, setLast])
  useEffect(() => () => clearTimeout(activeTimer.current), [])

  // Shift+1..9, Shift+0 → slots 1-10. e.code so shifted symbol layouts don't break.
  useEffect(() => {
    const slotOf = (e: KeyboardEvent) => {
      const m = /^Digit(\d)$/.exec(e.code)
      if (!m) return -1
      return m[1] === '0' ? 9 : parseInt(m[1]) - 1
    }
    const onKey = (e: KeyboardEvent) => {
      if (!e.shiftKey) return
      if (shouldIgnoreHotkey(e)) return
      const i = slotOf(e)
      if (i < 0 || !looksRef.current[i]) return
      e.preventDefault()
      if (e.repeat || !engine || momentary.isDown(`look:${i}`)) return
      // Held, this is momentary — and going back means restoring the look that
      // was on screen, which is not the same as recalling a different slot.
      const before = engine.createPreset('prima del richiamo')
      const lastWas = last
      const restoreVj = trigger(i)
      momentary.press(`look:${i}`, () => { engine.applyPreset(before); restoreVj?.(); setLast(lastWas) }, 'look')
    }
    // Shift can come up before the digit does, so the release is read off
    // e.code alone and never off shiftKey.
    const onKeyUp = (e: KeyboardEvent) => {
      const i = slotOf(e)
      if (i >= 0) momentary.release(`look:${i}`)
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('keyup', onKeyUp)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('keyup', onKeyUp)
    }
  }, [trigger, engine, last, setLast])

  const commitRename = useCallback(() => {
    if (renaming >= 0) renameLook(renaming, renameText)
    setRenaming(-1)
  }, [renaming, renameText, renameLook])

  // Drag&drop: drop on any slot swaps positions (empty slots included → move)
  const dropHandlers = (i: number) => ({
    onDragOver: (e: React.DragEvent) => { e.preventDefault(); setDragOver(i) },
    onDragLeave: () => setDragOver(prev => (prev === i ? -1 : prev)),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault()
      setDragOver(-1)
      if (dragFrom.current < 0) return
      swapLooks(dragFrom.current, i)
      dragFrom.current = -1
    },
  })

  const grid = (
      <div
        ref={gridRef}
        className={`look-bank-grid${compactEmpty && !showAll ? ' compact-empty' : ''}`}
        // Enter held down: the focus follows the pad, so the repeat would save over the look
        // just deleted, or recall the one just saved and turn the Auto VJ off
        onKeyDownCapture={e => { if (e.repeat && e.key === 'Enter') { e.preventDefault(); e.stopPropagation() } }}
      >
        {bare && looks.every(l => !l) && (
          <p className="look-empty-hint">Nessun look salvato. Tocca un pad per salvare quello che vedi in anteprima.</p>
        )}
        {looks.map((look, i) => look ? (
          <div
            key={i}
            className={`look-slot${active === i ? ' active' : ''}${last === i ? ' last' : ''}${dragOver === i ? ' drag-over' : ''}`}
            draggable={renaming !== i}
            onDragStart={() => { dragFrom.current = i }}
            // a cancelled drag left the old index behind: the next drop from
            // outside (a file, another panel) swapped looks nobody dragged
            onDragEnd={() => { dragFrom.current = -1; setDragOver(-1) }}
            {...dropHandlers(i)}
          >
            {/* The slot is a drag target and a stacking context, so it cannot
                itself be the button — it holds one. This covers the whole
                tile; the thumbnail, number and name let clicks through. */}
            <button
              type="button"
              className="btn look-hit"
              title={`${look.name} — click: applica · Shift+click o Shift+Invio: sovrascrivi · trascina o Alt+frecce per riordinare${i < 10 ? ` · Shift+${(i + 1) % 10} (tieni premuto: momentaneo)` : ''}`}
              aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight Alt+ArrowUp Alt+ArrowDown"
              // detail > 1: second click of a double, it would overwrite what the first just saved
              onClick={e => { if (!e.shiftKey) trigger(i); else if (e.detail < 2) saveLook(i) }}
              onKeyDown={e => {
                // riordino da tastiera: il drag era l'unico modo
                if (!e.altKey) return
                const grid = e.currentTarget.closest('.look-bank-grid')
                if (!grid) return
                // colonne vere della griglia (Simple e' auto-fill: 2, 4, 6...)
                const cols = Math.max(1, getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length)
                const d = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols }[e.key]
                if (d === undefined) return
                e.preventDefault(); e.stopPropagation()
                const slots = grid.querySelectorAll<HTMLElement>(':scope > .look-slot')
                // mai dentro uno slot nascosto (Simple compatto): il look sparirebbe
                let j = i + d
                while (j >= 0 && j < slots.length && slots[j].offsetParent === null) j += Math.sign(d)
                if (j < 0 || j >= slots.length) return
                swapLooks(i, j)
                // il fuoco segue il look spostato
                requestAnimationFrame(() => focusSlot(grid, j))
              }}
            />
            {look.thumb ? <img src={look.thumb} alt="" />
              : <span className="look-fill" style={{ background: `linear-gradient(135deg, ${look.preset.colors.join(', ')})` }} />}
            <span className="look-num" title={last === i ? 'Ultimo richiamato' : undefined}>{i + 1}</span>
            {renaming === i ? (
              <input
                className="look-rename"
                type="text"
                aria-label={`Nome del look ${i + 1}`}
                value={renameText}
                autoFocus
                onChange={e => setRenameText(e.target.value)}
                onClick={e => e.stopPropagation()}
                onBlur={commitRename}
                onKeyDown={e => {
                  if (e.key === 'Enter') commitRename()
                  if (e.key === 'Escape') setRenaming(-1)
                  // the field goes away: on the body, the next Space would tap the tempo
                  if (e.key === 'Enter' || e.key === 'Escape') requestAnimationFrame(() => focusSlot(gridRef.current, i))
                  e.stopPropagation()
                }}
              />
            ) : (
              <span className="look-name">{look.name}</span>
            )}
            {renaming !== i && (
              <button
                className="btn btn-ghost btn-sm look-edit"
                title="Rinomina look"
                onClick={() => { setRenameText(look.name); setRenaming(i) }}
               aria-label="Rinomina look">
                <IconEdit size={14} />
              </button>
            )}
            <button
              className="btn btn-ghost btn-sm danger look-del"
              title="Elimina look"
              onClick={e => { if (e.detail < 2) deleteLook(i) }}
             aria-label="Elimina look">
              <IconClose size={14} />
            </button>
          </div>
        ) : (
          <button
            key={i}
            type="button"
            className={`btn look-slot empty${dragOver === i ? ' drag-over' : ''}`}
            title="Salva il look corrente"
            // after 'Elimina look' this button takes the place of the X: a double click there saved into the slot
            onClick={e => { if (e.detail < 2) saveLook(i) }}
            {...dropHandlers(i)}
          >
            <span className="look-num">{i + 1}</span>
          </button>
        ))}
        {compactEmpty && looks.some(l => !l) && (
          <button className="btn btn-ghost btn-sm look-showall" onClick={() => setShowAll(v => !v)}>
            {showAll ? 'Nascondi gli slot vuoti' : 'Mostra tutti gli slot'}
          </button>
        )}
      </div>
  )
  return bare ? grid : <Panel id="looks" title="Look Bank">{grid}</Panel>
}

/** Memoised: App re-renders on every slider tick and remote command; this panel only depends on the engine. */
export const LookBank = React.memo(LookBankImpl)

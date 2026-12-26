import React, { useState, useRef, useCallback, useEffect } from 'react'

interface NumberInputProps {
  value: number
  min: number
  max: number
  step: number
  onChange: (value: number) => void
  suffix?: string
  /** spoken name: role=spinbutton needs one (SliderRow passes its label) */
  label?: string
  /** What the value belongs to: a text typed for one is not committed to another that took its place meanwhile */
  owner?: string
}

/**
 * Compact numeric input with:
 * - Click to show editable text field
 * - Arrow keys for nudging (step, shift+step*10)
 * - Mouse wheel to adjust
 * - Displays formatted value normally
 */
export function NumberInput({
  value, min, max, step, onChange, suffix = '', label, owner,
}: NumberInputProps) {
  const [editing, setEditing] = useState(false)
  const [editText, setEditText] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  // Escape unmounts the input while it has the focus: the blur that follows
  // used to commit the very text Escape was cancelling
  const cancelled = useRef(false)
  // the text the field opened with: `value` may move while the user types
  const openedWith = useRef('')
  const openedFor = useRef(owner)
  // opened with Enter: closing gives the focus back to the control. After a
  // double-click it must not, or B, F and P would stay deaf (hotkeys.ts)
  const byKeyboard = useRef(false)

  const clamp = useCallback((v: number) => {
    return Math.min(max, Math.max(min, Math.round(v / step) * step))
  }, [min, max, step])

  // Start editing on double-click, or on Enter
  const startEdit = useCallback((keyboard: boolean) => {
    cancelled.current = false
    byKeyboard.current = keyboard
    openedFor.current = owner
    openedWith.current = formatValue(value, step)
    setEditText(openedWith.current)
    setEditing(true)
  }, [value, step, owner])

  // Commit edit
  const commitEdit = useCallback(() => {
    if (cancelled.current) return
    // the Italian keypad writes the decimal as a comma: '0,8' was read as 0
    const parsed = parseFloat(editText.replace(',', '.'))
    // Not on the step grid of the arrows: with 0..3 in steps of 0.03, a typed 1
    // reached the engine as 0.99. Left as it opened, it changes nothing.
    if (!isNaN(parsed) && editText !== openedWith.current && owner === openedFor.current) {
      onChange(Math.min(max, Math.max(min, step >= 1 ? Math.round(parsed) : parsed)))
    }
    setEditing(false)
  }, [editText, onChange, min, max, step, owner])

  // Focus input when editing starts
  useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus()
      inputRef.current.select()
    }
  }, [editing])

  // Arrow key nudge
  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (editing) {
      if (e.key !== 'Enter' && e.key !== 'Escape') return
      e.preventDefault()
      if (e.key === 'Enter') commitEdit()
      else setEditing(false)
      cancelled.current = true   // nothing left for the blur that follows to commit
      if (byKeyboard.current) containerRef.current?.focus()
      return
    }

    // Enter is the keyboard twin of the double-click: same action, other device
    if (e.key === 'Enter') { e.preventDefault(); startEdit(true); return }

    const mult = e.shiftKey ? 10 : 1
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      onChange(clamp(value + step * mult))
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      onChange(clamp(value - step * mult))
    }
  }, [editing, value, step, onChange, clamp, commitEdit, startEdit])

  // Mouse wheel — only when focused (click first), otherwise the sidebar
  // couldn't scroll past any of these values. Registered once: the handler
  // reads the latest props through a ref, where a handler closed over
  // `value` was removed and re-added on every emit of the engine.
  const latest = useRef({ value, step, onChange, clamp })
  latest.current = { value, step, onChange, clamp }
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (document.activeElement !== el) return
      e.preventDefault()
      const { value, step, onChange, clamp } = latest.current
      // macOS turns Shift+wheel into a horizontal scroll: deltaY is 0 there
      const d = e.deltaY || (e.shiftKey ? e.deltaX : 0)
      if (!d) return
      const delta = d < 0 ? step : -step
      const mult = e.shiftKey ? 10 : 1
      onChange(clamp(value + delta * mult))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  return (
    <div
      ref={containerRef}
      className="num-input"
      onKeyDown={handleKeyDown}
      tabIndex={0}
      role="spinbutton"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={`${formatValue(value, step)}${suffix}`}
    >
      {editing ? (
        <input
          ref={inputRef}
          className="num-edit"
          aria-label={label}
          type="text"
          value={editText}
          onChange={e => setEditText(e.target.value)}
          onBlur={commitEdit}
          // the container has the same handler: without this Enter bubbled
          // up and committed twice (two onChange to the engine)
          onKeyDown={e => { handleKeyDown(e); e.stopPropagation() }}
        />
      ) : (
        <span
          className="num-value"
          onDoubleClick={() => startEdit(false)}
          title="Invio o doppio-click per scrivere · frecce o rotella per regolare"
        >
          {formatValue(value, step)}{suffix}
        </span>
      )}
    </div>
  )
}

function formatValue(value: number, step: number): string {
  if (step >= 1) return Math.round(value).toString()
  const decimals = Math.max(0, -Math.floor(Math.log10(step)))
  return value.toFixed(decimals)
}

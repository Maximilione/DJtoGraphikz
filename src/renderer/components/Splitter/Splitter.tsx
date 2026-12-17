import React from 'react'
import { readJson, writeJson } from '../../storage'

/**
 * A draggable edge that resizes one region of the layout.
 *
 * The size lives in a CSS custom property on <html> (e.g. --w-left), which the
 * stylesheet reads with its own default as fallback: no React state, no
 * re-render while dragging, and a reset is just removing the property.
 * Sizes persist across launches; a double-click puts the default back.
 */
const KEY = 'djtographikz-layout'
const root = document.documentElement
const sizes: Record<string, number> = readJson<Record<string, number>>(KEY, {}, false)
for (const [k, v] of Object.entries(sizes)) {
  if (k.startsWith('--') && Number.isFinite(v)) root.style.setProperty(k, `${v}px`)
}

export function resetSize(name: string): void {
  if (!(name in sizes)) return
  delete sizes[name]
  root.style.removeProperty(name)
  writeJson(KEY, sizes)
}

interface Props {
  /** the CSS custom property this edge drives */
  name: string
  /** the element whose current size is the starting point of a drag */
  target: string
  axis: 'x' | 'y'
  /** +1: dragging right/down makes the target bigger; -1: the opposite */
  dir?: 1 | -1
  min: number
  max: number | (() => number)
  label: string
  className?: string
}

export function Splitter({ name, target, axis, dir = 1, min, max, label, className = '' }: Props) {
  const ref = React.useRef<HTMLDivElement>(null)
  // a handle unmounted mid-drag (mode switch) gets no pointerup: end it here,
  // or is-resizing-x stays on <body> with its global cursor
  const endDrag = React.useRef<(() => void) | null>(null)
  React.useEffect(() => () => endDrag.current?.(), [])
  React.useEffect(() => {
    const t = requestAnimationFrame(() => { const c = current(); if (c !== null) announce(Math.round(c)) })
    return () => cancelAnimationFrame(t)
  }, [])   // eslint-disable-line react-hooks/exhaustive-deps
  const maxNow = () => Math.max(min, typeof max === 'function' ? max() : max)
  // aria-valuenow/min/max: a focusable separator must say how big it is
  const announce = (px: number, hi = maxNow()) => {
    const el = ref.current
    if (!el) return
    el.setAttribute('aria-valuemin', String(min))
    el.setAttribute('aria-valuemax', String(Math.round(hi)))
    el.setAttribute('aria-valuenow', String(px))
  }
  const set = (v: number, hi = maxNow()) => {
    const px = Math.round(Math.max(min, Math.min(hi, v)))
    root.style.setProperty(name, `${px}px`)
    sizes[name] = px
    announce(px, hi)
  }
  const current = () => {
    const el = document.querySelector<HTMLElement>(target)
    if (!el) return null
    const r = el.getBoundingClientRect()
    return axis === 'x' ? r.width : r.height
  }
  const commit = () => {
    writeJson(KEY, sizes)
    // canvases and grids that size themselves on resize
    window.dispatchEvent(new Event('resize'))
  }

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    const start = current()
    if (start === null) return
    e.preventDefault()
    const handle = e.currentTarget
    const p0 = axis === 'x' ? e.clientX : e.clientY
    handle.setPointerCapture(e.pointerId)
    document.body.classList.add(`is-resizing-${axis}`)
    // max read once per drag, and one style write per frame: writing a :root
    // property restyles the whole document, and max() reads layout — per
    // pointermove that was a forced layout on every event, next to the preview
    const hi = maxNow()
    let pos = p0
    endDrag.current = () => up()
    let raf = 0
    const move = (ev: PointerEvent) => {
      pos = axis === 'x' ? ev.clientX : ev.clientY
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; set(start + dir * (pos - p0), hi) })
    }
    const up = () => {
      endDrag.current = null
      if (raf) { cancelAnimationFrame(raf); raf = 0; set(start + dir * (pos - p0), hi) }
      handle.removeEventListener('pointermove', move)
      handle.removeEventListener('pointerup', up)
      handle.removeEventListener('pointercancel', up)
      handle.removeEventListener('lostpointercapture', up)
      document.body.classList.remove(`is-resizing-${axis}`)
      commit()
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', up)
    handle.addEventListener('pointercancel', up)
    handle.addEventListener('lostpointercapture', up, { once: true })
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    const keys = axis === 'x' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown']
    const i = keys.indexOf(e.key)
    if (i < 0) return
    const start = current()
    if (start === null) return
    e.preventDefault()
    set(start + dir * (i === 0 ? -16 : 16))
    commit()
  }

  return (
    <div
      ref={ref}
      onFocus={() => { const c = current(); if (c !== null) announce(Math.round(c)) }}
      className={`splitter splitter-${axis} ${className}`}
      role="separator"
      aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'}
      aria-label={label}
      title={`${label}: trascina per ridimensionare, doppio clic per ripristinare`}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      onDoubleClick={() => {
        resetSize(name); window.dispatchEvent(new Event('resize'))
        const c = current(); if (c !== null) announce(Math.round(c))
      }}
    />
  )
}

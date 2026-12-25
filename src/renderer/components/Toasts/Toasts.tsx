import React, { useEffect, useState } from 'react'

// Tiny module-level toast bus: pushToast() works from anywhere (no context,
// no store) and the single <Toasts /> instance subscribes.
//
// The audit counted four ways of telling the user something and called them a
// repeated pattern. They are four different jobs, and the boundary is written
// here so a fifth does not grow:
//
//   toast       something just happened, it is over, and it may be undoable
//   page banner a condition that is true right now and blocks the show —
//               audio lost, projector black (`App.tsx`, `.audio-banner`,
//               `.black-banner`); it stays until the condition ends
//   inline `.u-error`  a condition attached to one panel's own input: the
//               audio device was refused, the shader will not compile
//   status pill live state, not a message — it never announces, it just reads
//
// A transient event is never a banner, and a standing condition is never a
// toast: a toast that has already faded cannot tell you why the projector is
// black.
export type ToastAction = { label: string; fn: () => void }
/**
 * Every toast used to look identical — the same green left border whether a
 * preset had been saved or had failed to save. A success state that cannot be
 * told apart from a failure is not a success state.
 */
export type ToastLevel = 'info' | 'ok' | 'err'
type Toast = { id: number; key: string; msg: string; ts: number; level: ToastLevel; action?: ToastAction }

const DISMISS_MS = 2500
const ACTION_DISMISS_MS = 5000 // undo toasts stay long enough to be clicked
const COLLAPSE_MS = 1500
const MAX_TOASTS = 4

let nextId = 1
let toasts: Toast[] = []
let listener: ((t: Toast[]) => void) | null = null
const timers = new Map<number, number>()

function remove(id: number) {
  // a toast pushed out by slice(-MAX) or closed by its button still had a
  // timer: it fired later for an id already gone and re-rendered for nothing
  const h = timers.get(id)
  if (h !== undefined) clearTimeout(h)
  timers.delete(id)
  const next = toasts.filter(t => t.id !== id)
  if (next.length === toasts.length) return
  toasts = next
  listener?.(toasts)
}

// key collapses identical consecutive toasts (sliders): same key within
// COLLAPSE_MS updates the existing toast in place instead of stacking.
// action (U3.4): shows an underlined button, toast becomes clickable and
// lives 5s instead of 2.5s.
export function pushToast(msg: string, key = msg, action?: ToastAction, level: ToastLevel = 'info') {
  const now = Date.now()
  // an error read off the mixer, not the screen, needs the longer life too
  const dismissMs = action || level === 'err' ? ACTION_DISMISS_MS : DISMISS_MS
  const existing = toasts.find(t => t.key === key && now - t.ts < COLLAPSE_MS)
  if (existing) {
    existing.msg = msg
    existing.ts = now
    existing.action = action
    existing.level = level
    clearTimeout(timers.get(existing.id))
    timers.set(existing.id, window.setTimeout(() => remove(existing.id), dismissMs))
    toasts = [...toasts]
  } else {
    const t: Toast = { id: nextId++, key, msg, ts: now, level, action }
    const all = [...toasts, t]
    toasts = all.slice(-MAX_TOASTS)
    for (const old of all.slice(0, all.length - toasts.length)) {
      clearTimeout(timers.get(old.id))
      timers.delete(old.id)
    }
    timers.set(t.id, window.setTimeout(() => remove(t.id), dismissMs))
  }
  listener?.(toasts)
}

export function Toasts() {
  const [list, setList] = useState<Toast[]>(toasts)
  useEffect(() => {
    listener = setList
    setList(toasts) // one pushed between the first render and this effect had no listener
    return () => { if (listener === setList) listener = null }
  }, [])
  return (
    <div className="toast-stack" role="status" aria-live="polite">
      {list.map(t => (
        <div key={t.id} className={`toast toast-${t.level}${t.action ? ' toast-action' : ''}`}>
          {t.msg}
          {t.action && (
            <button
              className="btn btn-ghost btn-sm toast-action"
              onClick={() => { t.action?.fn(); remove(t.id) }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  )
}

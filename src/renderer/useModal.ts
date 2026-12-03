import { useEffect, useRef } from 'react'

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'

/**
 * The one keyboard contract of every modal and of the help menu.
 *
 * Seven components each carried their own copy of "Escape closes" and none of
 * them did the rest: focus stayed on the page behind, Tab walked the controls
 * under the backdrop, and closing left the focus nowhere.
 *
 * Put the returned ref on the box (it needs `tabIndex={-1}`): on open the
 * focus moves into it — an `autoFocus` child that already took it keeps it —
 * Tab and Shift+Tab stay inside, Escape (or `alsoCloseOn`) closes, and on
 * close the focus goes back where it was.
 *
 * The global hotkeys are silenced separately, by `aria-modal` in hotkeys.ts.
 *
 * shortcut: one modal at a time, two open together would both answer Escape
 * and fight over Tab — add a stack when a modal can open another.
 */
export function useModal<T extends HTMLElement>(onClose: () => void, alsoCloseOn?: string) {
  const ref = useRef<T>(null)
  const close = useRef(onClose)
  close.current = onClose

  useEffect(() => {
    const box = ref.current
    if (!box) return
    const before = document.activeElement
    if (!box.contains(before)) {
      box.style.outline = 'none'   // the ring belongs to the controls, not to the card
      box.focus()
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === alsoCloseOn) {
        e.preventDefault()
        close.current()
        return
      }
      if (e.key !== 'Tab') return
      const items = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)]
      if (items.length === 0) { e.preventDefault(); box.focus(); return }
      const first = items[0], last = items[items.length - 1]
      const at = document.activeElement
      // a mouse click blurs the button it lands on (App.tsx): the focus is
      // then on <body>, outside the box, and Tab must come back in
      const outside = !box.contains(at)
      if (e.shiftKey ? (outside || at === box || at === first) : (outside || at === last)) {
        e.preventDefault()
        ;(e.shiftKey ? last : first).focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      if (before instanceof HTMLElement && before !== document.body && before.isConnected) before.focus()
    }
  }, [alsoCloseOn])

  return ref
}

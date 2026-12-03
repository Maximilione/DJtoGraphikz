import { useEffect, useRef, useState } from 'react'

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
 * A toast's action ("Annulla") is drawn outside every box: while one is on
 * screen its button is the last stop of the Tab cycle, so Shift+Tab from the
 * top of the modal reaches it in one press.
 *
 * Modals stack (`?` opens the cheat sheet over the help menu): only the
 * topmost answers Escape and Tab.
 *
 * The global hotkeys are silenced separately, by `aria-modal` in hotkeys.ts.
 */
const stack: HTMLElement[] = []

/**
 * Where Tab goes from `at`: `undefined` leaves it to the browser (inside the
 * box its own order is right), otherwise the element to focus. `inBox` are the
 * box's tab stops, `extra` the toast actions after them; `at` is `null` when
 * the focus is on the box itself or anywhere outside both (a mouse click blurs
 * the button it lands on, App.tsx: the focus is then on <body>).
 */
export function tabTarget<E>(inBox: E[], extra: E[], at: E | null, inside: boolean, shift: boolean): E | undefined {
  const items = [...inBox, ...extra]
  const i = at === null ? -1 : items.indexOf(at)
  const edge = shift ? inBox[0] : inBox[inBox.length - 1]
  if (inside && at !== edge) return undefined
  const n = items.length
  return items[i < 0 ? (shift ? n - 1 : 0) : (i + (shift ? n - 1 : 1)) % n]
}

export function useModal<T extends HTMLElement>(onClose: () => void, alsoCloseOn?: string) {
  const ref = useRef<T>(null)
  const close = useRef(onClose)
  close.current = onClose
  // Read while rendering, before anything of the modal is in the page: React
  // focuses an `autoFocus` child when it commits it, which is before any
  // effect of this component, and the opener was then already lost.
  const [atRender] = useState(() => document.activeElement)
  const opener = useRef<Element | null>(null)

  useEffect(() => {
    const box = ref.current
    if (!box) return
    const now = document.activeElement
    // The opener may be closing in this same commit (a help-menu item that
    // opens the cheat sheet): then it is whoever that menu gave the focus back to.
    if (!opener.current) opener.current = atRender?.isConnected ? atRender : box.contains(now) ? null : now
    if (!box.contains(now)) {
      box.style.outline = 'none'   // the ring belongs to the controls, not to the card
      box.focus()
    }
    stack.push(box)

    const onKey = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== box) return
      if (e.key === 'Escape' || e.key === alsoCloseOn) {
        e.preventDefault()
        close.current()
        return
      }
      if (e.key !== 'Tab') return
      const inBox = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)]
      const extra = [...document.querySelectorAll<HTMLElement>('.toast-stack button')]
      const at = document.activeElement as HTMLElement | null
      const inside = !!at && at !== box && box.contains(at)
      const to = tabTarget(inBox, extra, inside || (at && extra.includes(at)) ? at : null, inside, e.shiftKey)
      if (inside && !to) return
      e.preventDefault()
      ;(to ?? box).focus()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      stack.splice(stack.indexOf(box), 1)
      // only when the box has really left the page: StrictMode runs this once
      // on a modal that stays open, and its autoFocus child must keep the focus
      const back = opener.current
      if (!box.isConnected && back instanceof HTMLElement && back !== document.body && back.isConnected) back.focus()
    }
  }, [alsoCloseOn, atRender])

  return ref
}

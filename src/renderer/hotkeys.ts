/**
 * The one guard that decides whether a global hotkey may fire.
 *
 * It used to be written twice — App.tsx and LookBank.tsx — with the same three
 * holes in both, which is what duplicated logic does:
 *
 * - `<button>` was not excluded, so pressing Space with a button focused ran
 *   the BPM tap (which calls preventDefault) instead of pressing the button.
 *   In a dark room, tabbing to PANIC and hitting Space tapped the tempo.
 * - NumberInput's container is a `<div tabIndex={0}>`, not an INPUT. With it
 *   focused — the documented way to use its wheel and arrows — a digit changed
 *   the live effect, `B` blacked out the projector and `F` froze it.
 * - `isContentEditable` was never checked.
 * - an open modal was not checked either: reading the cheat sheet with the
 *   focus on the page, `B` blacked out the projector behind it and a digit
 *   changed the effect. Escape is not a hotkey: useModal.ts closes the modal.
 */
export function shouldIgnoreHotkey(e: KeyboardEvent): boolean {
  if (document.querySelector('[aria-modal="true"]')) return true

  // a synthetic event on window/document has no element target: nothing to
  // inspect, and `hasAttribute` below would throw inside the global listener
  const el = e.target

  // Cmd+P (print) ran PANIC, Cmd+B the blackout, Cmd+V saved a reel. Ctrl
  // alone is filtered too; Ctrl+Alt is AltGr on Windows, where [ ] (the
  // master) live on Italian keyboards. Before the element check: a focused
  // SVG corner handle is not an HTMLElement.
  if (e.metaKey || (e.ctrlKey && !e.altKey)) return true

  if (!(el instanceof HTMLElement)) return false

  const tag = el.tagName
  if (tag === 'INPUT') {
    const t = (el as HTMLInputElement).type
    // A slider keeps the focus after a drag and that is the commonest gesture
    // of the night: B, F and P must still work from there. No hotkey uses the
    // arrows, Home/End or PgUp/PgDn, the only keys a range owns.
    if (t === 'range') return false
    // a checkbox, radio or colour owns only its activation keys, like a button
    if (t === 'checkbox' || t === 'radio' || t === 'color') return e.key === ' ' || e.key === 'Enter'
    return true
  }
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (el.isContentEditable) return true

  // A focusable that is not a button owns the plain keys: the user is inside a
  // control, not driving the show.
  if (tag !== 'BUTTON' && el.hasAttribute('tabindex')) return true

  // A focused button owns its own activation keys, and only those — `B` and
  // `F` must still black out and freeze with a button focused.
  if (tag === 'BUTTON' && (e.key === ' ' || e.key === 'Enter')) return true

  return false
}

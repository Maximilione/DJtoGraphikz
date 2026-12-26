import { useCallback, useEffect, useState } from 'react'
import { pushToast } from './components/Toasts/Toasts'
import type { OutputCfg } from './outputs'

export const TEST_CARD_MAX_MS = 15 * 60_000

/**
 * The test card on every output. Only this window's memory: a reload starts
 * without it, and main takes it off the walls by itself. Forgotten on, it goes
 * after 15 minutes without a change to the outputs (corners included).
 */
export function useTestCard(outputs: OutputCfg[], selfTest: boolean): [on: boolean, set: (on: boolean) => void] {
  const [on, setOn] = useState(false)
  const set = useCallback((next: boolean) => {
    if (next && selfTest) return
    setOn(next)
    try { window.api?.setTestCard?.(next) } catch (_) {}
  }, [selfTest])
  useEffect(() => {
    if (!on) return
    const t = setTimeout(() => {
      set(false)
      pushToast('Immagine di prova tolta: 15 minuti senza modifiche', 'test-card')
    }, TEST_CARD_MAX_MS)
    return () => clearTimeout(t)
  }, [on, outputs, set])
  return [on, set]
}

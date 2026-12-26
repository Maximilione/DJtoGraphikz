import React, { useEffect, useState } from 'react'
import type { Engine } from '@engine/Engine'

/** What the flash limiter is doing, for the bottom bar and the phone; '' when there is nothing to say. */
export const flashLimitText = (engine: Engine): string =>
  !engine.isFlashLimit() ? 'Limitatore spento' : engine.isFlashLimiting() ? 'Lampi limitati' : ''

export function FlashLimitBadge({ engine }: { engine: Engine | null }) {
  const [text, setText] = useState('')
  useEffect(() => {
    if (!engine) return
    const read = () => setText(flashLimitText(engine))
    read()
    const t = window.setInterval(read, 500)
    return () => clearInterval(t)
  }, [engine])
  if (!engine || !text) return null
  return <><span>|</span><span style={engine.isFlashLimit() ? undefined : { color: 'var(--warning)' }}>{text}</span></>
}

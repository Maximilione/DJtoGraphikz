import React, { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Engine } from '@engine/Engine'
import { useModal } from '../../useModal'

/** The only switch of the flash limiter. Turning it off asks first. */
export function FlashLimitRow({ engine }: { engine: Engine | null }) {
  const [on, setOn] = useState(() => engine?.isFlashLimit() ?? true)
  const [asking, setAsking] = useState(false)
  useEffect(() => {
    if (!engine) return
    setOn(engine.isFlashLimit())
    return engine.onState(s => setOn(s.flashLimit !== false))
  }, [engine])

  return (
    <>
      <label className="check-row">
        <input type="checkbox" checked={on} disabled={!engine} aria-describedby="flash-limit-hint"
          onChange={() => { if (on) setAsking(true); else engine?.setFlashLimit(true) }} />
        <span className="label">Limitatore dei lampi</span>
      </label>
      <div className="u-hint" id="flash-limit-hint">
        Oltre 3 lampi al secondo ne lascia passare solo alcuni e smorza gli altri, su schermi e luci.
        Riduce il rischio, non lo elimina. L'indicatore guarda l'anteprima.
      </div>
      {asking && createPortal(
        <ConfirmOff onKeep={() => setAsking(false)}
          onOff={() => { engine?.setFlashLimit(false); setAsking(false) }} />, document.body)}
    </>
  )
}

function ConfirmOff({ onKeep, onOff }: { onKeep: () => void; onOff: () => void }) {
  const dialog = useModal<HTMLDivElement>(onKeep)
  return (
    <div className="onboarding-backdrop" onClick={onKeep}>
      <div ref={dialog} tabIndex={-1} className="onboarding-card" role="alertdialog" aria-modal="true"
        aria-labelledby="flash-off-title" aria-describedby="flash-off-text" onClick={e => e.stopPropagation()}>
        <h2 id="flash-off-title">Spegnere il limitatore dei lampi?</h2>
        <p className="onboarding-hint" id="flash-off-text">
          I visual e le luci collegate potranno superare le soglie usate dall'app. Aumenta il rischio di
          crisi epilettiche nel pubblico. Fallo solo se conosci il contenuto e hai predisposto le misure
          necessarie.
        </p>
        <div className="u-row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-primary" autoFocus onClick={onKeep}>Tieni acceso</button>
          <button className="btn btn-secondary" onClick={onOff}>Spegni il limitatore</button>
        </div>
      </div>
    </div>
  )
}

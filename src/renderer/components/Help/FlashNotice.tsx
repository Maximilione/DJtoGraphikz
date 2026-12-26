import React, { useState } from 'react'
import { useModal } from '../../useModal'
import { writeString } from '../../storage'
import { FLASH_NOTICE_KEY, FLASH_NOTICE_VERSION } from './noticeRule'

interface FlashNoticeProps {
  /** at start: only the ticked box and "Continua" close it; from the help menu it is just text */
  first: boolean
  onClose: () => void
}

const pStyle: React.CSSProperties = { color: 'var(--text-primary)', margin: 0 }

/**
 * The photosensitivity notice. The show keeps running underneath.
 * `data-emergency-keys` lets B, F and P through the hotkey guard (hotkeys.ts).
 */
export function FlashNotice({ first, onClose }: FlashNoticeProps) {
  const [read, setRead] = useState(false)
  const dialog = useModal<HTMLDivElement>(first ? () => {} : onClose)

  return (
    <div className="onboarding-backdrop" onClick={first ? undefined : onClose}>
      <div ref={dialog} tabIndex={-1} className="onboarding-card" role="dialog" aria-modal="true" data-emergency-keys
        aria-labelledby="flash-notice-title" aria-describedby="flash-notice-text"
        onClick={e => e.stopPropagation()} style={{ width: 560 }}>
        <h2 id="flash-notice-title">Attenzione: luci lampeggianti</h2>
        <div id="flash-notice-text" className="onboarding-hint u-col" style={{ gap: 'var(--s4)' }}>
          <p style={pStyle}>
            Questa app produce lampi, strobo e motivi ad alto contrasto. Possono provocare crisi epilettiche in
            persone fotosensibili, anche se non ne hanno mai avute.
          </p>
          <p style={pStyle}>
            Non usarla e non guardare i visual se tu o qualcuno presente avete avuto crisi o siete sensibili alle
            luci, senza prima parlarne con un medico.
          </p>
          <p style={pStyle}>
            Fermati subito in caso di vertigini, vista alterata, contrazioni, confusione o perdita di coscienza.
            Premi B per lo schermo nero, spegni le altre luci e chiedi aiuto medico.
          </p>
          <p style={pStyle}>
            In pubblico avvisa le persone all'ingresso. Tieni acceso il limitatore dei lampi: riduce i lampi ma non
            elimina il rischio.
          </p>
        </div>
        {first && (
          <label className="onboarding-check">
            <input type="checkbox" checked={read} onChange={e => setRead(e.target.checked)} />
            Ho letto l'avviso e so come fermare i visual.
          </label>
        )}
        <div className="onboarding-footer">
          {first && <button className="btn btn-secondary" onClick={() => window.close()}>Esci</button>}
          <div style={{ flex: 1 }} />
          {first ? (
            <button className="btn btn-primary" disabled={!read}
              onClick={() => { writeString(FLASH_NOTICE_KEY, FLASH_NOTICE_VERSION); onClose() }}>
              Continua
            </button>
          ) : <button className="btn btn-primary" onClick={onClose}>Chiudi</button>}
        </div>
      </div>
    </div>
  )
}

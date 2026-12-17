import { pushToast } from '../Toasts/Toasts'
import React from 'react'
import { useModal } from '../../useModal'

interface HelpMenuProps {
  onShortcuts: () => void
  onGuide: () => void
  onOnboarding: () => void
  onClose: () => void
}

/** Small help dropdown anchored top-right, below the top bar. Click-outside closes. */
export function HelpMenu({ onShortcuts, onGuide, onOnboarding, onClose }: HelpMenuProps) {
  const menu = useModal<HTMLDivElement>(onClose)

  return (
    <div className="help-scrim" onClick={onClose}>
      <div
        ref={menu}
        tabIndex={-1}
        className="tb-menu help-menu"
        role="dialog"
        aria-modal="true"
        aria-label="Aiuto"
        onClick={e => e.stopPropagation()}
      >
        <button
          className="btn btn-sm"
          onClick={onShortcuts}
        >
          Scorciatoie <kbd className="help-key">?</kbd>
        </button>
        <button
          className="btn btn-sm"
          onClick={onGuide}
        >
          Guida rapida
        </button>
        <button
          className="btn btn-sm"
          onClick={onOnboarding}
        >
          Rifai configurazione
        </button>
        <button
          className="btn btn-sm"
          onClick={() => { window.api?.openLogFolder?.(); onClose() }}
          title="Apre la cartella con il log della sessione — allegalo a una segnalazione"
        >
          Apri log della sessione
        </button>
        <button
          className="btn btn-sm"
          onClick={async () => {
            onClose()
            const path = await window.api?.saveDiagnostics?.()
            pushToast(path ? 'Pacchetto diagnostico salvato in Download' : 'Pacchetto diagnostico non riuscito', 'diag', undefined, path ? undefined : 'err')
          }}
          title="Salva in Download uno zip con i log di questa sessione e della precedente, senza nomi utente né codici — è quello da mandare con una segnalazione"
        >
          Salva pacchetto diagnostico
        </button>
      </div>
    </div>
  )
}

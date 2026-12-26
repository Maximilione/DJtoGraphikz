import { pushToast } from '../Toasts/Toasts'
import React, { useEffect, useState } from 'react'
import type { Engine } from '@engine/Engine'
import type { OutputCfg } from '../../outputs'
import { lastSoundcheck } from '../../soundcheck'
import { useModal } from '../../useModal'
import { BackupItems } from './BackupItems'
import { supportText } from './support'

interface HelpMenuProps {
  engine: Engine | null
  outputs: OutputCfg[]
  /** Auto VJ, setlist, recording or a wall in full screen: no restore now */
  showOn: boolean
  onShortcuts: () => void
  onGuide: () => void
  onOnboarding: () => void
  onFlashNotice: () => void
  onClose: () => void
}

/** Copied before the zip is written: saving it opens the file manager, and a window without the focus cannot write the clipboard. */
async function copyFacts(engine: Engine | null, outputs: OutputCfg[]): Promise<boolean> {
  try {
    const a = engine?.audioAnalyzer
    await navigator.clipboard.writeText(supportText({
      app: await window.api.getAppInfo(), outputs, checks: lastSoundcheck.rows,
      input: { running: !!a?.isRunning, kind: a?.getSourceKind() ?? 'device', label: a?.currentLabel ?? '' },
    }))
    return true
  } catch (e) {
    console.warn('[Aiuto] dati per la richiesta non copiati:', e)
    return false
  }
}

/** Small help dropdown anchored top-right, below the top bar. Click-outside closes. */
export function HelpMenu({ engine, outputs, showOn, onShortcuts, onGuide, onOnboarding, onFlashNotice, onClose }: HelpMenuProps) {
  const menu = useModal<HTMLDivElement>(onClose)
  const [version, setVersion] = useState('')
  useEffect(() => { window.api?.getAppInfo?.().then(i => setVersion(i.version)).catch(() => {}) }, [])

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
        <div className="help-group" role="group" aria-labelledby="help-learn">
          <div className="help-title" id="help-learn">Impara</div>
          <button className="btn btn-sm" onClick={onShortcuts}>
            Scorciatoie <kbd className="help-key">?</kbd>
          </button>
          <button className="btn btn-sm" onClick={onGuide}>
            Guida rapida
          </button>
          <button className="btn btn-sm" onClick={onOnboarding}>
            Rifai configurazione
          </button>
          <button className="btn btn-sm" onClick={onFlashNotice}>
            Luci lampeggianti
          </button>
        </div>
        <BackupItems showOn={showOn} />
        <div className="help-group" role="group" aria-labelledby="help-support">
          <div className="help-title" id="help-support">Assistenza</div>
          <button
            className="btn btn-sm"
            onClick={async () => {
              onClose()
              const copied = await copyFacts(engine, outputs)
              const path = await window.api?.saveDiagnostics?.()
              pushToast(!path ? 'Pacchetto diagnostico non riuscito'
                : copied ? 'Pacchetto salvato in Download, dati copiati: incollali nella richiesta'
                : 'Pacchetto diagnostico salvato in Download', 'diag', undefined, path ? undefined : 'err')
            }}
            title="Salva in Download uno zip con i log di questa sessione e della precedente, senza nomi utente né codici, e copia i dati da incollare nella richiesta"
          >
            Salva pacchetto diagnostico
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
              if (!await window.api?.openLicenses?.()) pushToast('Il file delle licenze non si apre', 'licenses', undefined, 'err')
            }}
            title="Apre le licenze dei componenti di altri autori"
          >
            Licenze
          </button>
          <div className="help-version">DJtoGraphikz {version}</div>
        </div>
      </div>
    </div>
  )
}

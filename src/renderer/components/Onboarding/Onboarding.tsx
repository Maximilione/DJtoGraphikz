import React, { useCallback, useEffect, useState } from 'react'
import { audioErrorHelp, listAudioInputs, pickInput } from '../../audioDevices'
import { GENRE_CONFIGS, type Genre } from '@engine/AutoVJ'
import { seedFactoryLooks } from '../../factoryLooks'
import { LOOKS_SEEDED_EVENT } from '../../looks'
import { useModal } from '../../useModal'
import { IconCheck, IconPlay } from '../Icons/Icons'

export interface OnboardingResult {
  deviceId: string
  genre: Genre
  autoVJ: boolean
}

interface OnboardingProps {
  onDone: (result: OnboardingResult | null) => void  // null = skipped
}

/** First-launch wizard: device → genre → look bank → go. Never shown again after done/skip. */
export function Onboarding({ onDone }: OnboardingProps) {
  const [step, setStep] = useState(0)
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [deviceId, setDeviceId] = useState('')
  const [genre, setGenre] = useState<Genre>('acid-techno')
  const [autoVJ, setAutoVJ] = useState(true)
  const [error, setError] = useState<string | null>(null)

  /**
   * Every way out of the wizard seeds the factory looks. Only the final
   * "INIZIA" used to, so pressing "Salta" left the Look Bank empty forever
   * while the quick guide kept promising "9 look di fabbrica" — the wizard
   * never comes back, so the promise could never be kept.
   * seedFactoryLooks() is a no-op when the bank already holds anything.
   */
  const finish = useCallback((result: OnboardingResult | null) => {
    if (seedFactoryLooks()) window.dispatchEvent(new Event(LOOKS_SEEDED_EVENT))
    onDone(result)
  }, [onDone])

  // Escape skips the wizard, as "Salta" does
  const dialog = useModal<HTMLDivElement>(() => finish(null))

  useEffect(() => {
    (async () => {
      try {
        const inputs = await listAudioInputs()
        setDevices(inputs)
        if (inputs.length > 0) setDeviceId(pickInput(inputs))
      } catch (err: any) {
        setError(audioErrorHelp(err, 'Impossibile accedere all\'audio'))
      }
    })()
  }, [])

  const steps = ['Audio', 'Stile', 'Look', 'Via!']
  const last = steps.length - 1

  return (
    <div className="onboarding-backdrop">
      <div ref={dialog} tabIndex={-1} className="onboarding-card" role="dialog" aria-modal="true" aria-label="Configurazione iniziale">
        {/* Step indicator */}
        <div className="onboarding-steps">
          {steps.map((label, i) => (
            <div key={label} className={`onboarding-step${i === step ? ' active' : ''}${i < step ? ' done' : ''}`}>
              <span className="dot">{i < step ? <IconCheck size={12} /> : i + 1}</span>
              {label}
            </div>
          ))}
        </div>

        {step === 0 && (
          <>
            <h2>Da dove arriva la musica?</h2>
            <p className="onboarding-hint">
              Line-in dal mixer, microfono del laptop o cavo audio virtuale. Si cambia quando vuoi.
            </p>
            {error && <div className="onboarding-error">{error}</div>}
            <select
              value={deviceId}
              onChange={e => setDeviceId(e.target.value)}
              className="onboarding-select"
              aria-label="Ingresso audio"
            >
              {devices.length === 0 && <option value="">Nessun dispositivo trovato</option>}
              {devices.map(d => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || `Ingresso audio ${d.deviceId.slice(0, 8)}`}
                </option>
              ))}
            </select>
          </>
        )}

        {step === 1 && (
          <>
            <h2>Che musica suoni stasera?</h2>
            <p className="onboarding-hint">
              Il genere imposta effetti, colori e ritmo dei cambi. Modificabile in ogni momento.
            </p>
            <div className="onboarding-genres">
              {(Object.entries(GENRE_CONFIGS) as [Genre, typeof GENRE_CONFIGS[Genre]][]).map(([id, cfg]) => (
                <button
                  key={id}
                  aria-pressed={genre === id}
                  className={`btn onboarding-genre${genre === id ? ' active' : ''}`}
                  onClick={() => setGenre(id)}
                >
                  <div className="genre-label">{cfg.label}</div>
                  <div className="genre-swatches">
                    {cfg.palettes[0].map((c, j) => (
                      <span key={j} style={{ background: c }} />
                    ))}
                  </div>
                </button>
              ))}
            </div>
            <label className="onboarding-check">
              <input type="checkbox" checked={autoVJ} onChange={e => setAutoVJ(e.target.checked)} />
              Auto VJ: effetti e colori cambiano da soli, a tempo di musica
            </label>
          </>
        )}

        {step === 2 && (
          <>
            <h2>Il tuo primo look</h2>
            <p className="onboarding-hint">
              Il Look Bank ha 16 slot: click su uno vuoto salva quello che vedi, click su uno pieno
              lo richiama, <b>Shift+click</b> lo sovrascrive. <b>Shift+1-0</b> richiama i primi dieci.
              <br /><br />
              Trovi già <b>9 look di fabbrica</b> pronti negli slot 1-9: parti da lì e sovrascrivili quando vuoi.
            </p>
          </>
        )}

        {step === 3 && (
          <>
            <h2>Tutto pronto</h2>
            <p className="onboarding-hint">
              Collega il proiettore o un secondo schermo: l'output va in fullscreen da solo.
              <br /><br />
              Scorciatoie: <b>B</b> blackout · <b>F</b> freeze · <b>P</b> panic · <b>[</b> / <b>]</b> luminosità · <b>?</b> aiuto
            </p>
            <div className="onboarding-summary">
              <div><span>Audio</span>{devices.find(d => d.deviceId === deviceId)?.label || 'Default'}</div>
              <div><span>Genere</span>{GENRE_CONFIGS[genre].label}</div>
              <div><span>Auto VJ</span>{autoVJ ? 'Attivo' : 'Spento'}</div>
            </div>
          </>
        )}

        {/* Footer buttons */}
        <div className="onboarding-footer">
          <button className="btn btn-secondary btn-sm" onClick={() => finish(null)}>
            Salta
          </button>
          <div style={{ flex: 1 }} />
          {step > 0 && (
            <button className="btn btn-secondary" onClick={() => setStep(step - 1)}>
              Indietro
            </button>
          )}
          {step < last ? (
            <button className="btn btn-primary" onClick={() => setStep(step + 1)}>
              Avanti
            </button>
          ) : (
            <button
              className="btn btn-primary onboarding-start"
              onClick={() => finish({ deviceId, genre, autoVJ })}
            >
              <IconPlay size={14} /> INIZIA
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

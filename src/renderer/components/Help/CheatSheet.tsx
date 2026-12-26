import React from 'react'
import { useModal } from '../../useModal'

interface CheatSheetProps {
  onClose: () => void
}

const KEYBOARD: [string, string][] = [
  ['B', 'blackout'],
  ['F', 'freeze'],
  ['P', 'panic (si torna indietro con Annulla nel toast)'],
  ['[ ]', 'master'],
  ['Space', 'tap BPM'],
  ['1-0', 'effetti: Tunnel, Kaleido, Voronoi, Sacred, Mandala, Hex, Rings, Moiré, Neon, Truchet'],
  ['Q/W/E/R', 'post: Bloom · Feedback · Chromatic · RGB Split'],
  ['I', 'intensità (tieni = momentanea)'],
  [', . /', 'beat-roll 1/4 1/8 1/16 (tieni = momentaneo; su tastiera IT il 1/16 è il tasto -)'],
  ['Shift+1-0', 'look'],
  ['Shift+Invio', 'su un look a fuoco: lo sovrascrive'],
  ['S', 'su un effetto a fuoco: preferito'],
  ['Canc', 'su una tua palette a fuoco: la rimuove'],
  ['V', 'reel: salva gli ultimi 15–30 s in 9:16 (da attivare prima in PRO > Uscite)'],
  ['N / Shift+N', 'scaletta: passo avanti / indietro'],
  ['?', 'aiuto'],
  ['Tieni premuto', 'B, F, 1-0, Q/W/E/R, I, beat-roll e look sono momentanei: molli e torna com\'era'],
]

const MOUSE: [string, string][] = [
  ['Shift+click slot', 'sovrascrivi look'],
  ['Matita sullo slot', 'rinomina il look'],
  ['Rotella su un valore', 'regola (dopo click)'],
]

const PHONE: [string, string][] = [
  ['Telefono in alto', 'QR + codice per il telefono'],
  ['Dito tenuto', 'momentaneo su look e post-FX'],
]

function Section({ title, rows }: { title: string; rows: [string, string][] }) {
  return (
    <div>
      <h3 style={{ color: 'var(--text-primary)', fontSize: 13, margin: '0 0 8px' }}>
        {title}
      </h3>
      <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '6px 14px', alignItems: 'baseline' }}>
        {rows.map(([key, desc]) => (
          <React.Fragment key={key}>
            <b style={{ color: 'var(--text-primary)', whiteSpace: 'nowrap' }}>{key}</b>
            <span style={{ color: 'var(--text-secondary)' }}>{desc}</span>
          </React.Fragment>
        ))}
      </div>
    </div>
  )
}

/** Full-screen hotkey cheat sheet. Closes on click, Escape or `?`. */
export function CheatSheet({ onClose }: CheatSheetProps) {
  const dialog = useModal<HTMLDivElement>(onClose, '?')

  return (
    <div className="onboarding-backdrop" onClick={onClose}>
      <div ref={dialog} tabIndex={-1} className="onboarding-card" role="dialog" aria-modal="true" aria-label="Scorciatoie" style={{ width: 640, maxWidth: '90vw' }} onClick={e => e.stopPropagation()}>
        <h2>Scorciatoie</h2>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24, marginTop: 16 }}>
          <Section title="Tastiera" rows={KEYBOARD} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            <Section title="Mouse" rows={MOUSE} />
            <Section title="Telefono" rows={PHONE} />
          </div>
        </div>
        <p style={{ color: 'var(--text-muted)', fontSize: 12, marginTop: 20, marginBottom: 0 }}>
          Click, Esc o ? per chiudere
        </p>
      </div>
    </div>
  )
}

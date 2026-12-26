import React, { useEffect, useState } from 'react'
import type { Engine } from '@engine/Engine'
import { useModal } from '../../useModal'
import { loadDmxConfig } from '../../useDmxOutput'
import {
  INPUT_WINDOW_S, judgeDisk, judgeDmx, judgeFps, judgeInput, judgeLights, judgeOutput, judgeRemote, lastSoundcheck, worst, type Row,
} from '../../soundcheck'
import { IconCheck, IconClose, IconWarning } from '../Icons/Icons'

interface SoundcheckProps {
  engine: Engine | null
  /** the projector resolution the fps row is measured at, e.g. "1920x1080" */
  outputRes: string
  onClose: () => void
}

const NAMES: Record<string, string> = {
  input: 'Ingresso audio', output: 'Finestra di output', fps: 'Frame rate',
  dmx: 'ArtNet / DMX', remote: 'Remote dal telefono', disk: 'Spazio disco',
}
const ORDER = Object.keys(NAMES)

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

/** One pass of every check; each row lands as soon as its measurement is in. */
function runSoundcheck(engine: Engine, outputRes: string, onRow: (row: Row) => void): () => void {
  let cancelled = false
  const put = (row: Row) => { if (!cancelled) onRow(row) }
  const quiet = <T,>(p: Promise<T>): Promise<T | null> => p.catch(() => null)

  // 1 + 3: listen for INPUT_WINDOW_S seconds, summing the time with signal,
  // and count the frames the control window renders meanwhile.
  let signalMs = 0
  let last = performance.now()
  const unsub = engine.onAudioFrame((_b, _e, _bass, _bar, _bassRaw, energyRaw) => {
    const now = performance.now()
    if (energyRaw > 0) signalMs += Math.min(100, now - last)
    last = now
  })
  const f0 = engine.frames
  const t0 = performance.now()
  let outputFps: number | null = null
  let outputHz: number | undefined

  // 2: the projector answers with a frame's statistics and its own pace
  const outputDone = Promise.all([
    quiet(window.api.getOutputInfo()),
    quiet(window.api.probeOutput()),
  ]).then(([info, probe]) => {
    outputFps = probe?.fps ?? null
    outputHz = probe?.hz
    put(judgeOutput(!!info?.open, probe))
  })

  // 4: a packet down the ArtNet socket, the way the frames of the PARs and of
  // the pixel map leave: to the configured node, or out of the chosen interface
  const dmx = loadDmxConfig()
  const pm = dmx.pixelMap.enabled ? dmx.pixelMap : null
  Promise.all([
    quiet(window.api.probeDmx(dmx.host, dmx.iface)),
    pm ? quiet(window.api.probeDmx(pm.host, dmx.iface)) : null,
  ]).then(([par, map]) => put(judgeLights(judgeDmx(dmx.enabled, dmx.host, par), pm, map, dmx.enabled)))
  // 5 + 6
  quiet(window.api.getRemoteInfo()).then(info => put(judgeRemote(info)))
  quiet(window.api.getDiskFree()).then(free => put(judgeDisk(free)))

  sleep(INPUT_WINDOW_S * 1000).then(async () => {
    unsub()
    const controlFps = (engine.frames - f0) / ((performance.now() - t0) / 1000)
    put(judgeInput(signalMs / 1000, engine.audioAnalyzer.isRunning))
    await outputDone
    put(judgeFps(controlFps, outputFps, outputRes, engine.displayHz, outputHz))
  })

  return () => { cancelled = true; unsub() }
}

/** Soundcheck (P3): the pre-show list, green or red, in a few seconds. */
export function Soundcheck({ engine, outputRes, onClose }: SoundcheckProps) {
  const [rows, setRows] = useState<Record<string, Row>>({})
  const [pass, setPass] = useState(0)

  useEffect(() => {
    if (!engine) return
    setRows({})
    return runSoundcheck(engine, outputRes, row => setRows(prev => ({ ...prev, [row.id]: row })))
  }, [engine, pass])

  const dialog = useModal<HTMLDivElement>(onClose)

  const done = ORDER.every(id => rows[id])
  useEffect(() => { if (done) lastSoundcheck.rows = ORDER.map(id => rows[id]) }, [done, rows])
  const overall = done ? worst(ORDER.map(id => rows[id])) : null
  // a glyph besides the colour: red and green alone did not read from a step away, nor for everyone
  const SC_GLYPH: Record<string, [React.ReactNode, string]> = { ok: [<IconCheck size={14} />, 'ok'], warn: [<IconWarning size={14} />, 'attenzione'], err: [<IconClose size={14} />, 'errore'], pending: ['…', 'in corso'] }

  return (
    <div className="onboarding-backdrop" onClick={onClose}>
      <div ref={dialog} tabIndex={-1} className="onboarding-card soundcheck" role="dialog" aria-modal="true" aria-label="Soundcheck" onClick={e => e.stopPropagation()}>
        <h2>Soundcheck</h2>
        <p className="onboarding-hint">
          {overall === null ? `Ascolto l'ingresso per ${INPUT_WINDOW_S} secondi e interrogo proiettore, rete e disco…`
            : overall === 'ok' ? 'Tutto verde: si può partire.'
            : overall === 'warn' ? 'Si parte, ma guarda le righe gialle.'
            : 'C\'è qualcosa da sistemare prima di partire.'}
        </p>
        <ul className="sc-list">
          {ORDER.map(id => {
            const row = rows[id]
            return (
              <li key={id} className="sc-row">
                <span className={`sc-dot ${row?.status ?? 'pending'}`} role="img" aria-label={SC_GLYPH[row?.status ?? 'pending'][1]}>{SC_GLYPH[row?.status ?? 'pending'][0]}</span>
                <span className="sc-name">{row?.name ?? NAMES[id]}</span>
                <span className="sc-detail">{row?.detail ?? '…'}</span>
              </li>
            )
          })}
        </ul>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button className="btn btn-secondary btn-sm" disabled={!done} onClick={() => setPass(p => p + 1)} title="Rifai tutti i controlli">
            Ripeti
          </button>
          <button className="btn btn-primary btn-sm" onClick={onClose} title="Chiudi la finestra">Chiudi</button>
        </div>
      </div>
    </div>
  )
}

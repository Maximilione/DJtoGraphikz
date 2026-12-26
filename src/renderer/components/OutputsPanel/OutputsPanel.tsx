import React, { useCallback, useEffect, useRef, useState } from 'react'
import type { Engine } from '@engine/Engine'
import { Panel } from '../Panel/Panel'
import { FlashLimitRow } from './FlashLimitRow'
import { SliderRow } from '../SliderRow/SliderRow'
import { pushToast } from '../Toasts/Toasts'
import { readJson, writeJson } from '../../storage'
import { loadReelSettings, saveReelSettings, type ReelSettings } from '../../reel'
import {
  DEFAULT_OUTPUT, MIN_SIDE, OUTPUTS_KEY, PIXEL_BUDGET, migrateKeystone, sanitizeOutputs, totalPixels,
  type OutputCfg,
} from '../../outputs'

/** Same key App persists the session snapshot under — read here only for the one-off migration. */
const SETTINGS_KEY = 'djtographikz-settings'

function loadOutputs(): OutputCfg[] {
  const raw = readJson<unknown>(OUTPUTS_KEY, null)
  // Pre-I7 the keystone was global and rode the session snapshot; the snapshot
  // is rewritten without it within a second of boot, so the move has to be
  // saved now or last night's alignment is gone on the next start.
  // The snapshot is the biggest blob in the store (base64 images): it is only
  // parsed while the migration can still apply — a saved list whose first
  // output already carries the field never needs it again.
  const first = Array.isArray(raw) ? raw[0] : null
  const migrated = !!first && typeof first === 'object' && 'keystone' in first
  const legacy = migrated ? undefined : readJson<any>(SETTINGS_KEY, null)?.keystone
  const list = migrateKeystone(raw, legacy)
  if (Array.isArray(legacy)) writeJson(OUTPUTS_KEY, list)
  return list
}

/** Saves and tells main in one move. Main hears about it even when the write
 * is refused (quota full): the UI already shows the change, and the projector
 * must follow it — only the next launch loses it. Null when not saved. */
function saveOutputs(list: OutputCfg[], removed?: number): OutputCfg[] | null {
  const clean = sanitizeOutputs(list)
  const saved = writeJson(OUTPUTS_KEY, clean)
  try { window.api?.setOutputs?.(clean, removed) } catch { /* no api under a test page */ }
  return saved ? clean : null
}

interface OutputsPanelProps {
  engine: Engine | null
  displays: { id: number; label: string; primary: boolean }[]
  /** so the toolbar and this panel never show two different truths */
  outputs: OutputCfg[]
  onChange: ChangeOutputs
}

const PRESETS: [string, number, number][] = [
  ['720p', 1280, 720], ['1080p', 1920, 1080], ['1440p', 2560, 1440], ['4K', 3840, 2160],
]

/** Common LED-wall crops, expressed as a slice of the composition. */
const CROPS: [string, [number, number, number, number]][] = [
  ['Tutto', [0, 0, 1, 1]],
  ['Metà sx', [0, 0, 0.5, 1]],
  ['Metà dx', [0.5, 0, 0.5, 1]],
  ['Striscia alta', [0, 0.66, 1, 0.34]],
  ['Striscia bassa', [0, 0, 1, 0.34]],
  // three walls side by side: the only crop nothing in the UI could produce
  ['Terzo sx', [0, 0, 1 / 3, 1]],
  ['Terzo centro', [1 / 3, 0, 1 / 3, 1]],
  ['Terzo dx', [2 / 3, 0, 1 / 3, 1]],
]

const sameCrop = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]) < 0.005)

// makes every undo toast its own: the same key within 1.5 s would replace the first
let removals = 0

/** Multi-output: one window per wall, each with its own crop, screen and trim. */
export function OutputsPanel({ engine, displays, outputs, onChange }: OutputsPanelProps) {
  const [open, setOpen] = useState(0)

  const set = (i: number, patch: Partial<OutputCfg>) =>
    onChange(outputs.map((o, k) => (k === i ? { ...o, ...patch } : o)))

  const add = () => {
    if (outputs.length >= 8) return
    onChange([...outputs, { ...DEFAULT_OUTPUT }])
    setOpen(outputs.length)
  }

  const remove = (i: number) => {
    // Output 1 is the projector every other feature means — it cannot go.
    if (i === 0) return
    const removed = outputs[i]
    onChange(outputs.filter((_, k) => k !== i), i)
    setOpen(0)
    pushToast(`Uscita ${i + 1} rimossa`, `out-del-${++removals}`, {
      label: 'Annulla',
      // same place as before: the position is the number of the output
      fn: () => onChange(list => {
        if (list.length < 8) return [...list.slice(0, i), removed, ...list.slice(i)]
        pushToast('Ci sono già 8 uscite: non ripristinata', 'out-back', undefined, 'err')
        return list
      }),
    })
  }

  const heavy = totalPixels(outputs) > PIXEL_BUDGET

  // I4: the reel is an output too — the one for the phone
  const [reel, setReel] = useState<ReelSettings>(loadReelSettings)
  const setReelCfg = (patch: Partial<ReelSettings>) => { const next = { ...reel, ...patch }; saveReelSettings(next); setReel(next) }

  return (
    <Panel id="outputs" title="Uscite" defaultCollapsed group="right" active={outputs.length > 1}>
      <div className="u-col" style={{ gap: 8 }}>
        <FlashLimitRow engine={engine} />
        <div className="u-hint">
          Una finestra per muro. Un muro LED col suo processore è un display come gli altri:
          scegli lo schermo, la risoluzione vera del pannello e che pezzo della scena mostra.
        </div>
        {heavy && (
          <div className="u-hint" style={{ color: 'var(--warning)' }}>
            Attenzione: ogni uscita è un render completo. Con questi pixel totali una GPU da
            portatile non regge 60 fps — abbassa la risoluzione di un'uscita.
          </div>
        )}

        <div className="u-row" style={{ gap: 4, flexWrap: 'wrap' }}>
          {outputs.map((o, i) => (
            <button key={i} className={`btn btn-sm ${i === open ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setOpen(i)}
              title={`Uscita ${i + 1} — ${o.width}×${o.height}`}>
              {i === 0 ? 'Proiettore' : `Uscita ${i + 1}`}
            </button>
          ))}
          <button className="btn btn-secondary btn-sm" onClick={add} disabled={outputs.length >= 8}
            title="Aggiungi un'uscita">+</button>
        </div>

        {outputs[open] && (() => {
          const o = outputs[open]
          return (
            <div className="u-col" style={{ gap: 8 }}>
              <div className="slider-row">
                <span className="label">Schermo</span>
                <select aria-label="Schermo dell'uscita" value={o.displayId ?? ''} style={{ flex: 1 }}
                  onChange={e => {
                    const id = parseInt(e.target.value)
                    set(open, { displayId: isNaN(id) ? null : id })
                  }}>
                  <option value="">Automatico</option>
                  {o.displayId !== null && !displays.some(d => d.id === o.displayId) && <option value={o.displayId}>Schermo non collegato</option>}
                  {displays.map(d => (
                    <option key={d.id} value={d.id}>{d.label}{d.primary ? ' (primario)' : ''}</option>
                  ))}
                </select>
              </div>

              {/* Committed on blur/Enter, not per keystroke: the sanitizer clamps
                  the width to MIN_SIDE, so typing the "1" of "1920" used to snap to
                  it and send every intermediate size to the output window. */}
              <div className="slider-row">
                <span className="label">Risoluzione</span>
                <input aria-label="Larghezza in pixel" type="number" min={MIN_SIDE} max={7680} step={2} key={`w${open}-${o.width}`} defaultValue={o.width}
                  onBlur={e => { const n = parseInt(e.target.value, 10); if (Number.isFinite(n) && n !== o.width) set(open, { width: n }); e.target.value = String(o.width) }}
                  onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} style={{ width: 72 }} />
                <span className="label">×</span>
                <input aria-label="Altezza in pixel" type="number" min={MIN_SIDE} max={4320} step={2} key={`h${open}-${o.height}`} defaultValue={o.height}
                  onBlur={e => { const n = parseInt(e.target.value, 10); if (Number.isFinite(n) && n !== o.height) set(open, { height: n }); e.target.value = String(o.height) }}
                  onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} style={{ width: 72 }} />
              </div>
              <div className="u-row" style={{ gap: 4, flexWrap: 'wrap' }}>
                {PRESETS.map(([label, w, h]) => (
                  <button key={label} className={`btn btn-sm ${o.width === w && o.height === h ? 'btn-primary' : 'btn-secondary'}`}
                    onClick={() => set(open, { width: w, height: h })}
                    title={`${w}×${h}`}>{label}</button>
                ))}
              </div>

              <div className="slider-row">
                <span className="label">Mostra</span>
                <select aria-label="Parte dell'immagine da mostrare" style={{ flex: 1 }}
                  value={CROPS.findIndex(([, c]) => sameCrop(c, o.src))}
                  onChange={e => {
                    const c = CROPS[+e.target.value]
                    if (c) set(open, { src: [...c[1]] as OutputCfg['src'] })
                  }}>
                  {CROPS.map(([label], i) => <option key={label} value={i}>{label}</option>)}
                  {!CROPS.some(([, c]) => sameCrop(c, o.src)) && <option value={-1}>Personalizzato</option>}
                </select>
              </div>

              <SliderRow label="Gamma" value={o.gamma} min={0.4} max={2.4} step={0.05}
                labelTitle="Correzione dei mezzitoni per questa uscita: 1 = neutro"
                onChange={v => set(open, { gamma: v })} />
              <SliderRow label="Luminosità massima" value={o.brightness} min={0} max={1} step={0.01} percent
                labelTitle="Luminosità massima di questa uscita — il LED schiaccia i neri e a bianco pieno è inguardabile"
                title="Luminosità massima di questa uscita — il LED schiaccia i neri e a bianco pieno è inguardabile"
                onChange={v => set(open, { brightness: v })} />

              <div className="u-row" style={{ gap: 4 }}>
                <button className="btn btn-secondary btn-sm"
                  onClick={() => window.api?.toggleOutputFullscreen?.(open + 1)}
                  title="Proiezione a tutto schermo di questa uscita. Se copre la console, Esc la riporta in finestra">Tutto schermo</button>
                {open > 0 && (
                  <button className="btn btn-secondary btn-sm" onClick={() => remove(open)}
                    title="Chiudi questa uscita">Rimuovi</button>
                )}
              </div>
            </div>
          )
        })()}

        <div className="slider-row" title="Tiene in memoria gli ultimi 30 s della preview ritagliati 9:16. V, il chip Reel in alto o (se attivo) il drop dell'Auto VJ salvano gli ultimi 15–30 s, pronti da postare">
          <label className="check-row">
            <input type="checkbox" checked={reel.enabled} onChange={e => setReelCfg({ enabled: e.target.checked })} />
            <span className="label">Reel 9:16</span>
          </label>
          <select value={reel.height} onChange={e => setReelCfg({ height: +e.target.value === 1920 ? 1920 : 1280 })} aria-label="Risoluzione del reel">
            <option value={1280}>720×1280</option>
            <option value={1920}>1080×1920</option>
          </select>
          <label className="check-row">
            <input type="checkbox" checked={reel.onDrop} disabled={!reel.enabled} onChange={e => setReelCfg({ onDrop: e.target.checked })} />
            <span className="label">anche sul drop</span>
          </label>
          <label className="check-row" title="Registra l'ingresso che l'app sta ascoltando. Se è un microfono registra anche le voci. I social possono bloccare i brani protetti. Vale per il reel e per il pulsante Registra: una registrazione già partita non cambia">
            <input type="checkbox" checked={reel.audio} onChange={e => setReelCfg({ audio: e.target.checked })} />
            <span className="label">Con la musica</span>
          </label>
        </div>
      </div>
    </Panel>
  )
}

/** A new list, or how to make it from the current one: for what runs later than its render, like an undo toast. `removed`: position of the output just taken off. */
export type ChangeOutputs = (next: OutputCfg[] | ((cur: OutputCfg[]) => OutputCfg[]), removed?: number) => void

/**
 * Reads the saved list once, and keeps main in step with every change.
 *
 * The React state follows at once; the synchronous write and the IPC are
 * throttled to ~30 Hz, leading and trailing (same shape as sendState in App).
 * A keystone drag is pointermove at up to 240 Hz, the Gamma and Luminosità massima sliders
 * one event per pixel: each used to be a setItem plus an IPC round trip that
 * resized the output windows. The last value always lands.
 */
export function useOutputs(): [OutputCfg[], ChangeOutputs] {
  const [outputs, setOutputs] = useState<OutputCfg[]>(loadOutputs)
  const latest = useRef<OutputCfg[] | null>(null)
  const removedAt = useRef<number | undefined>(undefined)
  const timer = useRef(0)
  const lastSave = useRef(0)
  const current = useRef(outputs)

  const flush = () => {
    timer.current = 0
    const list = latest.current
    if (!list) return
    latest.current = null
    const removed = removedAt.current
    removedAt.current = undefined
    lastSave.current = performance.now()
    // the state is already on screen: a refused write has to be said out loud
    if (!saveOutputs(list, removed)) pushToast('Uscite non salvate: spazio esaurito', 'outputs-quota', undefined, 'err')
  }
  // the last change of a drag is never lost: flush on unmount and on close
  useEffect(() => {
    window.addEventListener('pagehide', flush)
    return () => { clearTimeout(timer.current); flush(); window.removeEventListener('pagehide', flush) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // stable identity: it reaches the Outputs panel and the mapping tools as a
  // prop, and a new function per App render re-rendered them all
  const change = useCallback<ChangeOutputs>((next, removed) => {
    // main closes that very window: it must know the list the position refers
    // to, and hear of the removal before any later change
    if (removed !== undefined) { clearTimeout(timer.current); flush(); removedAt.current = removed }
    const clean = sanitizeOutputs(typeof next === 'function' ? next(current.current) : next)
    setOutputs(clean)
    if (clean.length > 1 && clean.length !== current.current.length) pushToast(`${clean.length} uscite attive`, 'outputs-count')
    current.current = clean
    latest.current = clean
    const wait = removed !== undefined ? 0 : 33 - (performance.now() - lastSave.current)
    if (wait <= 0) { clearTimeout(timer.current); flush() }
    else if (!timer.current) timer.current = window.setTimeout(flush, wait)
    // flush reads refs only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return [outputs, change]
}

import React, { useState, useCallback, useEffect, useRef } from 'react'
import type { Engine, OverlayItem, OverlayBlend, GifSyncMode } from '@engine/Engine'
import { SliderRow } from '../SliderRow/SliderRow'
import { pushToast } from '../Toasts/Toasts'
import { Panel } from '../Panel/Panel'
import { GifStill } from './GifStill'
import { readJson } from '../../storage'
import { migrateAll, sequencesUsing, STORAGE_KEY_PLAYLISTS } from '../PresetPanel/sequences'
import { IMAGE_RE, MODEL_RE } from '../../../shared/mediaFormats'
import { SEQ_DEFAULT_FPS, SEQ_BEAT_CHOICES } from '../../../shared/imageSequence'
import { addLibraryOverlay, addNewImage, addText as addTextOverlay, libraryPathOf, readLibraryImage, type LibraryItem } from '../../overlayLibrary'
import { isKeepable, isKept, KEEP_MAX, setKept } from '../../overlayKeep'
import { overlayRules, WHEN, type When } from '../../overlayRules'
import { useVisibleInterval } from '../useVisibleInterval'
import { IconClose, IconCube, IconFrames, IconImage, IconVideo, IconWebcam } from '../Icons/Icons'

interface OverlayPanelProps {
  engine: Engine | null
  /** a pick by hand takes the wall from the Auto VJ */
  onManual?: () => void
}

const SYNC_MODES: { id: GifSyncMode; label: string }[] = [
  { id: 'beat', label: 'Beat' },
  { id: 'bpm', label: 'BPM' },
  { id: 'free', label: 'Free' },
]

const BLENDS: OverlayBlend[] = ['mix', 'add', 'screen']

/** What the folded «Altro» of a card holds that is not the usual, in a word */
const moreSummary = (o: OverlayItem) => [
  o.blend && o.blend !== 'mix' && o.blend,
  o.clean && 'sopra gli effetti',
  o.clean && o.overBlack && 'resta con BLACK',
  isKept(o.id) && "si ricarica all'avvio",
].filter(Boolean).join(', ')

function mediaBadge(overlay: OverlayItem): string {
  if (overlay._isGif) return 'GIF'
  if (overlay.source?.kind === 'webcam') return 'WEBCAM'
  if (overlay.source?.kind === 'text') return 'TXT'
  if (overlay._isVideo) return 'VIDEO'
  if (overlay._seq) return 'SEQ'
  return 'IMG'
}

export { IMAGE_RE }

/**
 * Library thumbnails come straight from disk over djg-media, the door the
 * video overlays and the sequences already stream through: no file crosses
 * IPC, no Blob or object URL in the renderer, and Chromium fetches and decodes
 * only the rows on screen (`loading="lazy"`), off the UI thread. Every row
 * used to read its whole file over IPC — tens of MB and a full GIF decode on
 * the live thread for a 40 px picture.
 * ponytail: a 114x64 thumbnail cached on disk by main (nativeImage) would make
 * this a few KB per row instead of the file.
 */
const thumbUrl = (path: string) => `djg-media://f/?p=${encodeURIComponent(path)}`

/** The overlay is up, but its copy in the library is not: tomorrow it will not be there */
const notSaved = (name: string, err: Error) =>
  pushToast(`${name} caricato ma non salvato nella libreria: ${err.message}`, undefined, undefined, 'err')

/**
 * What a card shows. The engine edits an overlay in place, so comparing the
 * items missed a change made on the phone: the switch stayed on for a layer
 * already hidden, and the click to hide it showed it again.
 */
const cardSig = (list: OverlayItem[]) => list.map(o =>
  [o.id, o.visible, o.opacity, o.scale, o.offsetX, o.offsetY, o.displace, o.gifSync, o.seqFps, o.seqBeats, o.blend, o.clean, o.overBlack, overlayRules.whenOf(o.id), o.fade === 0, isKept(o.id), libraryPathOf(o.id)].join('|')).join('\n')

function OverlayPanelImpl({ engine, onManual }: OverlayPanelProps) {
  const [overlays, setOverlays] = useState<OverlayItem[]>([])
  // When multiple cameras exist we show an inline picker instead of adding blindly
  // A big GIF or a long video takes seconds to decode: say so instead of
  // looking frozen. Same idiom as IsfBrowser — disable and swap the label.
  const [busy, setBusy] = useState<'img' | 'video' | 'seq' | null>(null)
  // apart from `busy`: the permission prompt can stay up for as long as it likes
  const [camBusy, setCamBusy] = useState(false)
  const [webcamChoices, setWebcamChoices] = useState<MediaDeviceInfo[] | null>(null)
  const [webcamError, setWebcamError] = useState<string | null>(null)
  const [library, setLibrary] = useState<LibraryItem[]>([])
  const [textValue, setTextValue] = useState('')
  const [textColor, setTextColor] = useState('#ffffff')

  const shownSig = useRef('')
  const refresh = useCallback(() => {
    if (!engine) return
    const cur = engine.getOverlays()
    shownSig.current = cardSig(cur)
    setOverlays([...cur])
  }, [engine])
  // The list used to start empty and change only after this panel's own
  // actions: overlays added by a preset, the phone or a playlist step before
  // the mount never showed. Synced at mount, then a light poll on what
  // the cards show, so unchanged lists cost no render.
  useEffect(() => { refresh() }, [refresh])
  useVisibleInterval(() => {
    if (engine && cardSig(engine.getOverlays()) !== shownSig.current) refresh()
  }, engine ? 1000 : null)

  const loadLibrary = useCallback(async () => {
    try {
      setLibrary(await window.api?.libraryList() ?? [])
    } catch { /* library folder unreadable: just show nothing */ }
  }, [])

  // The library IS the persistence: nothing auto-loads at boot, re-adding is one tap
  useEffect(() => { loadLibrary() }, [loadLibrary])

  // The pickers reject too (dialog torn down, IPC gone): the await sits
  // inside the try, and the busy flag is cleared in a finally so a failure
  // never leaves the three buttons disabled.
  const importImage = useCallback(async () => {
    if (!engine) return
    setBusy('img')
    try {
      const res = await window.api?.importAssets()
      if (res?.skipped.length) pushToast(`Non importati: ${res.skipped.join(', ')}`, undefined, undefined, 'err')
      for (const asset of res?.items ?? []) {
        // a corrupt image rejects; without this the failure is a silent
        // unhandled rejection and the user sees nothing happen
        try {
          await addNewImage(engine, asset.name, asset.data, err => notSaved(asset.name, err))
        } catch (err) {
          console.error('[Overlay] import immagine fallito:', err)
          pushToast(`Non riesco a caricare ${asset.name}`, undefined, undefined, 'err')
        }
      }
    } catch (err) {
      console.error('[Overlay] import immagine fallito:', err)
      pushToast(`Import non riuscito: ${(err as Error).message}`, 'overlay-import', undefined, 'err')
    } finally {
      setBusy(null)
      refresh()
      loadLibrary()
    }
  }, [engine, refresh, loadLibrary])

  const importVideo = useCallback(async () => {
    if (!engine) return
    setBusy('video')
    try {
      const files = await window.api?.pickVideos()
      if (!files || files.length === 0) return
      for (const f of files) {
        // rejects if the file moved or the drive was unplugged since the pick
        try {
          await engine.addVideoOverlay(f.name, { kind: 'video', path: f.path })
          await window.api?.librarySaveCopy(f.name, f.path).catch(err => notSaved(f.name, err))
        } catch (err) {
          console.error('[Overlay] import video fallito:', err)
          pushToast(`Non riesco a caricare ${f.name}`, undefined, undefined, 'err')
        }
      }
    } catch (err) {
      console.error('[Overlay] import video fallito:', err)
      pushToast(`Import non riuscito: ${(err as Error).message}`, 'overlay-import', undefined, 'err')
    } finally {
      setBusy(null)
      refresh()
      loadLibrary()
    }
  }, [engine, refresh, loadLibrary])

  const importSequence = useCallback(async () => {
    if (!engine) return
    setBusy('seq')
    try {
      const seq = await window.api?.pickSequence()
      if (!seq) return
      if (seq.note) pushToast(seq.note, undefined, undefined, seq.paths.length ? undefined : 'err')
      if (!seq.paths.length) return
      await engine.addSequenceOverlay(seq.name, { kind: 'sequence', paths: seq.paths, fps: SEQ_DEFAULT_FPS, beats: 0 })
    } catch (err) {
      console.error('[Overlay] import sequenza fallito:', err)
      pushToast(`Non riesco a caricare la sequenza: ${(err as Error).message}`, 'overlay-import', undefined, 'err')
    } finally {
      setBusy(null)
      refresh()
    }
  }, [engine, refresh])

  const addFromLibrary = useCallback(async (item: LibraryItem) => {
    if (!engine) return
    // busy: a big GIF decodes for seconds and a second click added a twin
    setBusy(IMAGE_RE.test(item.name) ? 'img' : 'video')
    try {
      if (MODEL_RE.test(item.name)) {
        // a 3D model is not an overlay: it becomes the `mesh` effect's model
        onManual?.()
        await engine.setMeshModelFile({ name: item.name, path: item.path })
        engine.setEffect('mesh')
        pushToast(`Effetto Mesh: ${item.name}`, 'mesh-model')
      } else {
        await addLibraryOverlay(engine, item)
      }
      refresh()
    } catch (err) {
      console.error('[Library] add failed:', err)
      pushToast(`Non riesco a caricare ${item.name}`, undefined, undefined, 'err')
    } finally {
      setBusy(null)
    }
  }, [engine, refresh, onManual])

  const deleteFromLibrary = useCallback(async (item: LibraryItem) => {
    // Removes from the library only — active overlays stay on screen.
    // U3.4 — undo: images/GIFs are small, capture the bytes BEFORE deleting
    // and re-save on Annulla. Videos can be huge: no undo, plain toast.
    // ponytail: video undo would mean buffering GB in RAM — re-import is one tap
    let dataUrl: string | null = null
    if (IMAGE_RE.test(item.name)) {
      try {
        dataUrl = await readLibraryImage(item.path, item.name)
      } catch { /* unreadable — fall through to delete without undo */ }
    }
    // The two cases are not the same thing and must not say the same thing:
    // an image can be put back, a video is gone from disk for good. The
    // confirmation is the row's own second tap (LibraryRow): window.confirm
    // froze this renderer, which feeds audio and state to the projectors.
    try {
      await window.api?.libraryDelete(item.name)
    } catch (err) {
      pushToast(`Non riesco a cancellare ${item.name}: ${(err as Error).message}`, `lib-del-${item.name}`, undefined, 'err')
      return
    }
    engine?.forgetImagePath(item.path)
    loadLibrary()
    const n = sequencesUsing(migrateAll(readJson<unknown[]>(STORAGE_KEY_PLAYLISTS, [])), item.path)
    const used = n ? `, usato da ${n} ${n === 1 ? 'scaletta' : 'scalette'}` : ''
    if (dataUrl) {
      const saved = dataUrl
      // the bytes live only in this closure: a failed restore offers another go
      const restore = async () => {
        try {
          await window.api?.librarySave(item.name, saved)
        } catch (err) {
          pushToast(`Ripristino di ${item.name} non riuscito: ${(err as Error).message}`, `lib-del-${item.name}`, { label: 'Riprova', fn: restore }, 'err')
        }
        loadLibrary()
      }
      pushToast(`"${item.name}" rimosso dalla libreria${used}`, `lib-del-${item.name}`, {
        label: 'Annulla',
        fn: restore,
      })
    } else {
      pushToast(`"${item.name}" cancellato dal disco${used}`, `lib-del-${item.name}`, undefined, 'err')
    }
  }, [engine, loadLibrary])

  const addText = useCallback(() => {
    if (!engine) return
    const text = textValue.trim()
    if (!text) return
    addTextOverlay(engine, text, { color: textColor })
    setTextValue('')
    refresh()
  }, [engine, textValue, textColor, refresh])

  const addWebcamDevice = useCallback(async (deviceId?: string, label?: string) => {
    if (!engine) return
    setWebcamChoices(null)
    setWebcamError(null)
    setCamBusy(true)
    try {
      await engine.addVideoOverlay(label || 'Webcam', { kind: 'webcam', deviceId })
      refresh()
    } catch (err) {
      const name = err instanceof DOMException ? err.name : ''
      setWebcamError(
        name === 'NotAllowedError'
          ? 'Permesso webcam negato. Controlla le impostazioni di sistema.'
          : 'Webcam non disponibile o già in uso.'
      )
    } finally {
      setCamBusy(false)
    }
  }, [engine, refresh])

  const onWebcamClick = useCallback(async () => {
    setWebcamError(null)
    setCamBusy(true)
    try {
      const devices = await navigator.mediaDevices.enumerateDevices()
      const cams = devices.filter(d => d.kind === 'videoinput')
      if (cams.length > 1) {
        setWebcamChoices(cams)
      } else {
        // 0 or 1 device: let getUserMedia pick the default (and surface its error)
        await addWebcamDevice()
      }
    } catch {
      setWebcamError('Impossibile elencare le webcam.')
    } finally {
      setCamBusy(false)
    }
  }, [addWebcamDevice])

  const removeOverlay = useCallback((id: string) => {
    if (!engine) return
    engine.removeOverlay(id)
    refresh()
  }, [engine, refresh])

  const updateOverlay = useCallback((id: string, updates: Parameters<Engine['updateOverlay']>[1]) => {
    if (!engine) return
    engine.updateOverlay(id, updates)
    refresh()
  }, [engine, refresh])

  return (
    <Panel id="media" title="Media" defaultCollapsed group="right">
      <div className="u-col">
        <div className="media-add">
          <button onClick={importImage} disabled={busy !== null} title="Importa un'immagine o una GIF come overlay">
            {busy === 'img' ? 'Carico…' : <><IconImage size={14} /> Immagine/GIF</>}
          </button>
          <button onClick={importVideo} disabled={busy !== null} title="Importa un video come overlay">
            {busy === 'video' ? 'Carico…' : <><IconVideo size={14} /> Video</>}
          </button>
          <button onClick={importSequence} disabled={busy !== null} title="Importa una cartella di frame numerati (PNG/JPG/WebP/AVIF, con alpha) come overlay animato">
            {busy === 'seq' ? 'Carico…' : <><IconFrames size={14} /> Sequenza</>}
          </button>
          <button onClick={onWebcamClick} disabled={camBusy} title="Aggiungi la webcam come overlay">
            {camBusy ? 'Apro…' : <><IconWebcam size={14} /> Webcam</>}
          </button>
        </div>

        {webcamChoices && (
          <div className="media-device-pick">
            <div className="label">Scegli la webcam</div>
            {webcamChoices.map((cam, i) => (
              <button
                key={cam.deviceId || i}
                onClick={() => addWebcamDevice(cam.deviceId || undefined, cam.label || undefined)}
              >
                {cam.label || `Camera ${i + 1}`}
              </button>
            ))}
            <button className="btn btn-ghost btn-sm" onClick={() => setWebcamChoices(null)}>
              Annulla
            </button>
          </div>
        )}

        {webcamError && <div className="media-error">{webcamError}</div>}

        <div className="media-text-row">
          <input
            type="text"
            placeholder="Testo overlay…"
            title="Testo da mostrare sopra i visual (Invio per aggiungere)"
            value={textValue}
            onChange={e => setTextValue(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') { addText(); e.currentTarget.blur() } }}   /* the hotkeys come back after Invio */
          />
          <input
            type="color"
            value={textColor}
            onChange={e => setTextColor(e.target.value)}
            title="Colore testo"
          />
          <button onClick={addText} disabled={!textValue.trim()} title="Aggiungi il testo come overlay">Aggiungi</button>
        </div>

        {library.length > 0 && (
          <div className="media-library">
            <div className="label">Libreria</div>
            {library.map(item => (
              <LibraryRow
                key={item.path}
                item={item}
                disabled={busy !== null}
                onAdd={() => addFromLibrary(item)}
                onDelete={() => deleteFromLibrary(item)}
              />
            ))}
          </div>
        )}

        {overlays.length === 0 && (
          <div className="media-empty">
            {library.length ? 'Nessun media in onda. Tocca un file della Libreria.' : "Nessun media. Aggiungi un'immagine, un video o la webcam."}
          </div>
        )}

        {overlays.map(overlay => (
          <div key={overlay.id} className="media-card">
            <div className="media-card-header">
              <button type="button" aria-pressed={overlay.visible}
                className={`btn media-toggle${overlay.visible ? ' on' : ''}`}
                onClick={() => updateOverlay(overlay.id, { visible: !overlay.visible })}
                title={overlay.visible ? 'Nascondi' : 'Mostra'}
              />
              <span className="media-name">{overlay.name}</span>
              <span className="media-badge">{mediaBadge(overlay)}</span>
              <RemoveButton onRemove={() => removeOverlay(overlay.id)} />
            </div>

            {overlay.dataUrl ? (
              overlay._isGif
                ? <GifStill className="media-thumb" src={overlay.dataUrl} />
                : <img className="media-thumb" src={overlay.dataUrl} />
            ) : overlay._video ? (
              <VideoThumb video={overlay._video} />
            ) : null}

            {!overlay.id.startsWith('seq:') && (
              <div>
                <div className="label">Quando</div>
                <div className="u-row">
                  <select aria-label="Quando" title="Quando si vede da solo. Interruttore e opacità restano tuoi"
                    style={{ minWidth: 0 }} value={overlayRules.whenOf(overlay.id)}
                    onChange={e => { overlayRules.set(overlay.id, e.target.value as When, performance.now()); refresh() }}>
                    {WHEN.map(w => <option key={w.id} value={w.id}>{w.label}</option>)}
                  </select>
                  {overlay.visible && overlay.fade === 0 && <span className="u-hint" style={{ whiteSpace: 'nowrap' }}>in attesa</span>}
                </div>
              </div>
            )}

            {/* GIF Sync Mode — only for GIFs */}
            {overlay._isGif && (
              <div>
                <div className="label">GIF Sync</div>
                <div className="media-seg">
                  {SYNC_MODES.map(mode => (
                    <button
                      key={mode.id}
                      className={overlay.gifSync === mode.id ? 'active' : ''}
                      title={mode.id === 'beat' ? 'GIF avanza sul beat' : mode.id === 'bpm' ? 'GIF sincronizzata al BPM' : 'GIF a velocità propria'}
                      onClick={() => updateOverlay(overlay.id, { gifSync: mode.id })}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {overlay._seq && (
              <>
                <SliderRow
                  label={`FPS (${overlay._seq.count} frame)`}
                  value={overlay.seqFps ?? SEQ_DEFAULT_FPS}
                  min={1} max={120} step={1}
                  onChange={v => updateOverlay(overlay.id, { seqFps: v })}
                />
                <div>
                  <div className="label">Loop</div>
                  <select
                    value={overlay.seqBeats ?? 0}
                    title="Durata di un giro della sequenza: libera (a FPS) o agganciata al beat"
                    onChange={e => updateOverlay(overlay.id, { seqBeats: parseInt(e.target.value, 10) })}
                  >
                    {SEQ_BEAT_CHOICES.map(n => <option key={n} value={n}>{n === 0 ? 'libero (FPS)' : `${n} ${n === 1 ? 'battuta' : 'battute'}`}</option>)}
                  </select>
                </div>
              </>
            )}

            <SliderRow
              label="Opacità"
              value={overlay.opacity}
              min={0} max={1} step={0.05}
              onChange={v => updateOverlay(overlay.id, { opacity: v })}
            />

            <SliderRow
              label="Scala"
              value={overlay.scale}
              min={0.05} max={2} step={0.05}
              onChange={v => updateOverlay(overlay.id, { scale: v })}
            />

            <SliderRow
              label="Offset X"
              value={overlay.offsetX}
              min={-0.5} max={0.5} step={0.01}
              onChange={v => updateOverlay(overlay.id, { offsetX: v })}
            />

            <SliderRow
              label="Offset Y"
              value={overlay.offsetY}
              min={-0.5} max={0.5} step={0.01}
              onChange={v => updateOverlay(overlay.id, { offsetY: v })}
            />

            {/* Displacement: the overlay warps the visuals instead of covering them */}
            <SliderRow
              label="Displace" labelTitle={overlay.clean ? 'Non agisce con «Sopra gli effetti»' : "L'overlay deforma i visual invece di coprirli"}
              disabled={overlay.clean}
              value={overlay.displace}
              min={0} max={0.5} step={0.01}
              onChange={v => updateOverlay(overlay.id, { displace: v })}
            />

            <details className="audio-fold">
              <summary>Altro{moreSummary(overlay) && <span className="u-hint" style={{ marginLeft: 'var(--s3)' }}>{moreSummary(overlay)}</span>}</summary>
              <div className="u-col">
                <div>
                  <div className="label">Fusione</div>
                  <select aria-label="Fusione" value={overlay.blend ?? 'mix'} onChange={e => updateOverlay(overlay.id, { blend: e.target.value as OverlayBlend })}>
                    {BLENDS.map(b => <option key={b} value={b}>{b}</option>)}
                  </select>
                  <div className="u-hint">Con screen o add il fondo nero sparisce. Su scene chiare meglio screen.</div>
                </div>
                <div>
                  <label className="check-row">
                    <input type="checkbox" checked={!!overlay.clean} onChange={e => updateOverlay(overlay.id, { clean: e.target.checked })} />
                    <span className="label">Sopra gli effetti</span>
                  </label>
                  <div className="u-hint">Il logo non viene deformato da camera e post-FX</div>
                </div>
                {overlay.clean && (
                  <div>
                    <label className="check-row">
                      <input type="checkbox" checked={!!overlay.overBlack} onChange={e => updateOverlay(overlay.id, { overBlack: e.target.checked })} />
                      <span className="label">Resta con BLACK</span>
                    </label>
                    <div className="u-hint">Con BLACK il muro è nero ma questo resta visibile. Per il nero totale porta il master a zero.</div>
                  </div>
                )}
                {isKeepable(overlay) && (
                  <div>
                    <label className="check-row">
                      <input type="checkbox" checked={isKept(overlay.id)} disabled={!isKept(overlay.id) && !overlay.source && !libraryPathOf(overlay.id)}
                        onChange={e => {
                          if (engine && !setKept(engine, overlay.id, e.target.checked)) pushToast(`All'avvio si ricaricano al massimo ${KEEP_MAX} grafiche: togline una`, 'overlay-fissi', undefined, 'err')
                          refresh()
                        }} />
                      <span className="label">Ricarica all'avvio</span>
                    </label>
                    <div className="u-hint">{overlay.source || libraryPathOf(overlay.id) ? "Torna da solo quando riapri l'app, com'è adesso" : 'Non è nella libreria: aggiungila da lì'}</div>
                  </div>
                )}
              </div>
            </details>
          </div>
        ))}
      </div>
    </Panel>
  )
}

/** An action with no undo asks with a second tap on the same button, armed for 3 s; a double click does not count. */
export function useSecondTap(action: () => void): [armed: boolean, tap: () => void] {
  const [armed, setArmed] = useState(0)
  const armTimer = useRef(0)
  useEffect(() => () => clearTimeout(armTimer.current), [])
  return [armed > 0, () => {
    const now = performance.now()
    if (armed) {
      if (now - armed < 400) return
      clearTimeout(armTimer.current); setArmed(0); action(); return
    }
    setArmed(now)
    armTimer.current = window.setTimeout(() => setArmed(0), 3000)
  }]
}

/** Takes a layer off the wall, with every adjustment made on it */
function RemoveButton({ onRemove }: { onRemove: () => void }) {
  const [armed, tap] = useSecondTap(onRemove)
  const label = armed ? 'Tocca ancora: toglie il media, senza annulla' : 'Rimuovi media'
  return (
    <button className={`btn btn-ghost btn-sm danger${armed ? ' active' : ''}`} onClick={tap} title={label} aria-label={label}>
      {armed ? 'Sicuro?' : 'x'}
    </button>
  )
}

/** One saved asset: click = add as overlay, ✕ = delete from disk. */
function LibraryRow({ item, disabled, onAdd, onDelete }: {
  item: LibraryItem
  disabled?: boolean
  onAdd: () => void
  onDelete: () => void
}) {
  const isImage = IMAGE_RE.test(item.name)
  const isModel = MODEL_RE.test(item.name)
  // a file that will not decode (moved, corrupt) shows the icon, not a broken image
  const [broken, setBroken] = useState(false)
  // no undo for a video, a model, an unreadable image
  const [armed, tap] = useSecondTap(onDelete)
  const del = !isImage || broken ? tap : onDelete

  return (
    <div className="media-lib-row">
      <button type="button" className="btn media-lib-item" onClick={onAdd} disabled={disabled}
        title={isModel ? "Usa come modello dell'effetto Mesh (cambia l'effetto in onda)" : 'Aggiungi come overlay'}>
        {isImage && !broken
          ? /\.gif$/i.test(item.name)
            ? <GifStill className="media-lib-thumb" src={thumbUrl(item.path)} onError={() => setBroken(true)} />
            : <img className="media-lib-thumb" src={thumbUrl(item.path)} loading="lazy" decoding="async" alt="" onError={() => setBroken(true)} />
          : <span className="media-lib-icon" aria-hidden="true">{isImage ? <IconImage size={18} /> : isModel ? <IconCube size={18} /> : <IconVideo size={18} />}</span>}
        <span className="media-lib-name">{item.name}</span>
        <span className="media-badge">{isImage ? (/\.gif$/i.test(item.name) ? 'GIF' : 'IMG') : isModel ? '3D' : 'VIDEO'}</span>
      </button>
      <button className={`btn btn-ghost btn-sm danger${armed ? ' active' : ''}`} onClick={del}
        title={armed ? 'Tocca ancora: cancella dal disco, senza annulla' : 'Cancella dalla libreria'} aria-label="Cancella dalla libreria">
        {armed ? 'Sicuro?' : <IconClose size={14} />}
      </button>
    </div>
  )
}

/** Live thumbnail for video/webcam overlays, redrawn at ~2fps. */
function VideoThumb({ video }: { video: HTMLVideoElement }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const draw = () => {
      const canvas = canvasRef.current
      // readyState < 2: no frame decoded yet, drawImage would throw/blank
      if (!canvas || video.readyState < 2) return
      canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height)
    }
    draw()
  }, [video])
  // ponytail: 2fps preview is plenty for a 64px thumbnail; paused while the window is hidden
  useVisibleInterval(() => {
    const canvas = canvasRef.current
    if (!canvas || video.readyState < 2) return
    canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height)
  }, 500)

  return <canvas ref={canvasRef} className="media-thumb" width={114} height={64} />
}

/** Memoised: App re-renders on every slider tick and remote command; this panel only depends on the engine. */
export const OverlayPanel = React.memo(OverlayPanelImpl)

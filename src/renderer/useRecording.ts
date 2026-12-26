import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import type { Engine } from '@engine/Engine'
import { RecordTap } from '@engine/audio/RecordTap'
import { growingFile, stampedName } from './download'
import { dropMp4, isMp4, mp4Size, recordExt, recordOptions, withRecordType } from './recording'
import { loadReelSettings } from './reel'
import { DISK_MIN_GB } from './soundcheck'
import { pushToast } from './components/Toasts/Toasts'

export const NO_MUSIC = 'Registro senza musica: ingresso audio non disponibile'
const DISK_EVERY_MS = 30_000

/** Not measurable is not full: the write itself says when it is. */
const diskLow = () => window.api.getRecFree().then(b => b < DISK_MIN_GB * 1e9, () => false)

/** The preview on a canvas that never changes size: an H.264 file breaks if the picture does halfway. */
function steadyCopy(engine: Engine, preview: HTMLCanvasElement) {
  const canvas = document.createElement('canvas')
  const [W, H] = mp4Size(preview.width, preview.height)
  canvas.width = W; canvas.height = H
  const ctx = canvas.getContext('2d', { alpha: false })!
  let last = 0
  const off = engine.onFrameRendered(src => {
    const t = performance.now()
    if (t - last < 10) return   // a 120 Hz screen: every other frame, the file has 60
    last = t
    const k = Math.min(W / src.width, H / src.height)
    const w = Math.ceil(src.width * k), h = Math.ceil(src.height * k)
    ctx.fillRect(0, 0, W, H)   // bars only if the shape of the output changed meanwhile
    ctx.drawImage(src, (W - w) >> 1, (H - h) >> 1, w, h)
  })
  return { canvas, off }
}

/** The recording of the night: preview and music, in Download, written as it goes. */
export function useRecording(canvasRef: RefObject<HTMLCanvasElement | null>, engineRef: RefObject<Engine | null>) {
  const [recording, setRecording] = useState(false)
  const stopRef = useRef<(() => void) | null>(null)
  const starting = useRef(false)

  const toggleRecording = useCallback(async () => {
    if (stopRef.current) { stopRef.current(); return }
    if (starting.current) return
    starting.current = true
    const low = await diskLow()
    starting.current = false
    const preview = canvasRef.current, engine = engineRef.current
    if (!preview || !engine) return
    if (low) { pushToast(`Registrazione non avviata: servono almeno ${DISK_MIN_GB} GB liberi per la cartella Download`, 'rec', undefined, 'err'); return }

    const withMusic = loadReelSettings().audio
    const tap = withMusic ? RecordTap.open(engine.audioAnalyzer) : null
    let copy: ReturnType<typeof steadyCopy> | null = null
    let video: MediaStreamTrack | null = null
    const dropVideo = () => { copy?.off(); copy = null; video?.stop() }
    let rec: MediaRecorder
    try {
      rec = withRecordType(!!tap, type => {
        dropVideo()
        if (isMp4(type)) copy = steadyCopy(engine, preview)
        video = (copy?.canvas ?? preview).captureStream(60).getVideoTracks()[0]
        const r = new MediaRecorder(new MediaStream(tap ? [video, tap.track] : [video]), recordOptions(type, 12_000_000))
        r.start(1000) // 1s chunks on disk
        return r
      })
    } catch (e) {
      dropVideo(); tap?.close()
      pushToast(`Registrazione non avviata: ${(e as Error).message}`, 'rec', undefined, 'err')
      return
    }

    // why it stopped by itself, if it did
    let why = ''
    const stop = (reason = '') => {
      why ||= reason
      clearInterval(diskTimer)
      if (stopRef.current === byHand) { stopRef.current = null; setRecording(false) }
      try { rec.stop() } catch { /* already inactive */ }
    }
    const byHand = () => stop()
    const diskTimer = window.setInterval(() => {
      void diskLow().then(l => { if (l) stop('Registrazione fermata: poco spazio su disco') })
    }, DISK_EVERY_MS)
    const file = growingFile(stampedName(recordExt(rec.mimeType)),
      () => {
        stop()
        pushToast('Registrazione interrotta: controlla spazio e permessi della cartella Download', 'rec', undefined, 'err')
      },
      () => stop('Registrazione fermata: il disco è troppo lento'))
    rec.ondataavailable = e => { if (e.data.size > 0) file.write(e.data) }
    rec.onerror = () => { dropMp4(rec.mimeType); stop('Registrazione interrotta: premi di nuovo Registra') }
    rec.onstop = async () => {
      stop()   // the recorder can end on its own
      dropVideo(); tap?.close()
      if (await file.close()) pushToast(why ? `${why}. File salvato` : 'Registrazione salvata in Download', 'rec', undefined, why ? 'err' : undefined)
    }
    stopRef.current = byHand
    setRecording(true)
    if (withMusic && !engine.audioAnalyzer.recordStream()) pushToast(NO_MUSIC, 'rec', undefined, 'err')
  }, [canvasRef, engineRef])

  // a recording still running at unmount is saved, not leaked
  useEffect(() => () => stopRef.current?.(), [])

  return { recording, toggleRecording }
}

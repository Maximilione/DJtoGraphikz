/**
 * Soundcheck (P3): the pure part. What each measurement means lives here, in
 * one place, so scripts/check-soundcheck.mjs can pin the thresholds without
 * opening a window. The modal only measures and calls these.
 */

export type Status = 'ok' | 'warn' | 'err'

export interface Row {
  id: string
  name: string
  status: Status
  /** one short line, Italian, what the operator reads */
  detail: string
}

/** The last finished soundcheck of this session, for the support text */
export const lastSoundcheck: { rows: Row[] } = { rows: [] }

/** Seconds of audio the soundcheck listens for, and how many must carry signal */
export const INPUT_WINDOW_S = 6
export const INPUT_MIN_S = 3
export const DISK_MIN_GB = 2
// share of the display's refresh rate: 50 and 30 fps at 60 Hz
export const FPS_OK = 50 / 60
export const FPS_WARN = 0.5
// Same thresholds as scripts/check-output.py: the release gate and the in-app
// check must agree on what "black" and "uniform" mean.
export const FRAME_BLACK = 0.008
export const FRAME_FLAT = 0.01

export interface FrameStats { mean: number; std: number; bright: number }

/** What the output window answers to a probe: one frame's luma plus its pace */
export interface OutputProbe extends FrameStats {
  fps: number
  /** refresh rate of its display, 24-60 */
  hz: number
  canvas: string
  /** what the output's own Engine has on: read by the sweep */
  effect?: string
  posts?: string[]
}

/** Refresh rate behind a run of requestAnimationFrame timestamps (median interval); 60 when there are too few. */
export function rafHz(ticks: number[]): number {
  const gaps = ticks.slice(1).map((t, i) => t - ticks[i]).sort((a, b) => a - b)
  return gaps.length < 5 ? 60 : 1000 / gaps[gaps.length >> 1]
}

/** Luma mean/std and lit fraction of an rgba buffer; row order does not matter. */
export function frameStats(rgba: ArrayLike<number>): FrameStats {
  const n = rgba.length >> 2
  if (!n) return { mean: 0, std: 0, bright: 0 }
  let sum = 0, sq = 0, lit = 0
  for (let i = 0; i < rgba.length; i += 4) {
    const l = (0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2]) / 255
    sum += l
    sq += l * l
    if (l > 0.08) lit++
  }
  const mean = sum / n
  return { mean, std: Math.sqrt(Math.max(0, sq / n - mean * mean)), bright: lit / n }
}

export function judgeInput(signalS: number, running = true): Row {
  const s = Math.min(INPUT_WINDOW_S, signalS)
  return {
    id: 'input', name: 'Ingresso audio',
    status: s >= INPUT_MIN_S ? 'ok' : s > 0 ? 'warn' : 'err',
    detail: s > 0
      ? `segnale per ${s.toFixed(1)} s su ${INPUT_WINDOW_S}`
      // an input that is off is not a cable problem
      : !running ? 'audio fermo: avvialo prima del controllo (Semplice o Pro)'
      : 'nessun segnale: controlla sorgente e Gain ingresso nel pannello Ingresso audio. Vedi Aiuto, Guida rapida, Collegare la musica',
  }
}

export function judgeOutput(open: boolean, probe: OutputProbe | null): Row {
  const row = (status: Status, detail: string): Row => ({ id: 'output', name: 'Finestra di output', status, detail })
  if (!open) return row('err', 'chiusa: riaprila dalla barra in alto')
  if (!probe) return row('err', 'aperta ma non risponde')
  if (probe.fps <= 0) return row('err', `immagine ferma (${probe.canvas})`)
  if (probe.mean < FRAME_BLACK) return row('err', 'immagine nera: blackout o luminosità a zero?')
  if (probe.std < FRAME_FLAT) return row('err', 'immagine uniforme, nessun contenuto')
  return row('ok', `disegna a ${probe.canvas} · luce ${(probe.mean * 100).toFixed(0)}% · pixel accesi ${(probe.bright * 100).toFixed(0)}%`)
}

function fpsStatus(fps: number, hz: number): Status {
  return fps >= hz * FPS_OK ? 'ok' : fps >= hz * FPS_WARN ? 'warn' : 'err'
}

/** One row for both windows, each against its own display; the worse one sets the colour. */
export function judgeFps(controlFps: number, outputFps: number | null, res: string, controlHz = 60, outputHz = 60): Row {
  const statuses = [fpsStatus(controlFps, controlHz)]
  if (outputFps !== null) statuses.push(fpsStatus(outputFps, outputHz))
  const parts = [`controllo ${Math.round(controlFps)} fps`]
  if (outputFps !== null) parts.push(`output ${Math.round(outputFps)} fps`)
  return { id: 'fps', name: `Frame rate a ${res}`, status: worstStatus(statuses), detail: parts.join(' · ') }
}

export function judgeDmx(enabled: boolean, host: string, res: { ok: boolean; error?: string } | null): Row {
  const target = host.trim() || 'broadcast'
  const where = enabled ? `verso ${target}` : `DMX spento · rete verso ${target}`
  return {
    id: 'dmx', name: 'ArtNet / DMX',
    status: res?.ok ? 'ok' : enabled ? 'err' : 'warn',
    detail: res?.ok ? `pacchetto inviato ${where}` : `invio fallito ${where}${res?.error ? ` (${res.error})` : ''}`,
  }
}

/**
 * The pixel map next to the PARs: its own destination, its own packet. The probe
 * is an ArtPoll, so for sACN it says the network works, not the multicast.
 */
export function judgeLights(par: Row, pm: { host: string; protocol: string } | null, res: { ok: boolean; error?: string } | null, parOn: boolean): Row {
  if (!pm) return par
  const row = judgeDmx(true, pm.host, res)
  const detail = `pixel map: ${row.detail}${pm.protocol === 'sacn' && row.status === 'ok' ? ', sACN provato solo come rete' : ''}`
  return parOn ? { ...row, status: worst([par, row]), detail: `PAR: ${par.detail} · ${detail}` } : { ...row, detail }
}

export const NO_NETWORK_HINT = 'Nessuna rete: collega il computer al wifi o a un hotspot, poi riapri'

/**
 * No network a phone can be on: 127.0.0.1 is the fallback with no interface,
 * 169.254.x first in the list means only the cable to the CDJs is up.
 */
export const noPhoneNetwork = (url: string): boolean => /\/\/(127|169\.254)\./.test(url)

export function judgeRemote(info: { url: string } | null): Row {
  const local = !!info?.url && noPhoneNetwork(info.url)
  return {
    id: 'remote', name: 'Remote dal telefono',
    status: !info?.url ? 'err' : local ? 'warn' : 'ok',
    detail: !info?.url ? 'server remoto non attivo' : local ? NO_NETWORK_HINT : info.url,
  }
}

export function judgeDisk(freeBytes: number | null): Row {
  if (freeBytes === null || !isFinite(freeBytes)) return { id: 'disk', name: 'Spazio disco', status: 'warn', detail: 'non misurabile' }
  const gb = freeBytes / 1e9
  return {
    id: 'disk', name: 'Spazio disco',
    status: gb >= DISK_MIN_GB ? 'ok' : 'err',
    detail: gb >= DISK_MIN_GB ? `${gb.toFixed(1)} GB liberi` : `${gb.toFixed(1)} GB liberi: sotto ${DISK_MIN_GB} GB le registrazioni possono fallire`,
  }
}

/** The colour of the whole list: red if anything is red, then yellow, then green. */
export function worst(rows: Row[]): Status { return worstStatus(rows.map(r => r.status)) }

function worstStatus(s: Status[]): Status {
  return s.includes('err') ? 'err' : s.includes('warn') ? 'warn' : 'ok'
}

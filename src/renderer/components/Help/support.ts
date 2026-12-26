import type { Row, Status } from '../../soundcheck'
import { isBuiltInLabel } from '../../../shared/audioInput'

export interface SupportFacts {
  app: { version: string; platform: string; arch: string }
  outputs: readonly { width: number; height: number }[]
  input: { running: boolean; kind: 'device' | 'file'; label: string }
  /** rows of the last finished soundcheck, empty if none */
  checks: readonly Row[]
}

const SYSTEM: Record<string, string> = { darwin: 'macOS', win32: 'Windows', linux: 'Linux' }
const RESULT: Record<Status, string> = { ok: 'ok', warn: 'attenzione', err: 'errore' }

/**
 * What goes with a support request. It gets pasted in public places: only the
 * kind of input, never its label, and the outcome of each check, never its
 * detail (addresses are in there).
 */
export function supportText({ app, outputs, input, checks }: SupportFacts): string {
  const kind = !input.running ? 'fermo' : input.kind === 'file' ? 'file' : isBuiltInLabel(input.label) ? 'interno' : 'esterno'
  return [
    `DJtoGraphikz ${app.version}`,
    `Sistema: ${SYSTEM[app.platform] ?? app.platform} ${app.arch}`,
    `Uscite: ${outputs.map(o => `${o.width}x${o.height}`).join(', ')}`,
    `Ingresso audio: ${kind}`,
    ...(checks.length ? [`Ultimo soundcheck: ${checks.map(r => `${r.name} ${RESULT[r.status]}`).join(', ')}`] : []),
  ].join('\n')
}

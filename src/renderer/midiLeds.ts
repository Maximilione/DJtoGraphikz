import type { MidiBinding } from './midi'

// Which LED messages a controller needs. Pure: no ports, no engine, so
// check-midileds.mjs can walk it.

export interface LedState {
  blackout: boolean; freeze: boolean; autovj: boolean; vjhold: boolean
  /** the beat-roll division on air, 0 for none */
  roll: number
  /** the Look Bank, empty slots as null */
  looks: readonly unknown[]
}
/** `name`: without the prefix Windows adds, as bindings hold it */
export interface LedPort { id: string; name: string }
export interface LedMsg { port: LedPort; kind: 'cc' | 'note'; ch: number; num: number; on: boolean }
/** What each LED was last told, by port and message */
export type LedSent = ReadonlyMap<string, LedMsg>

/** Undefined for a command with nothing to show */
function lit(id: string, s: LedState): boolean | undefined {
  if (id === 'blackout' || id === 'freeze' || id === 'autovj' || id === 'vjhold') return s[id]
  if (id.startsWith('roll:')) return s.roll === Number(id.slice(5))
  if (id.startsWith('look:')) return !!s.looks[Number(id.slice(5))]
  return undefined
}

/**
 * The messages that bring the LEDs from `sent` to `state`, and the next `sent`.
 * A port missing from `ports` is forgotten: when it comes back it gets everything again.
 * `state` null: only switches off what we had switched on.
 */
export function ledMessages(bindings: Record<string, MidiBinding>, state: LedState | null, ports: LedPort[], sent: LedSent): { msgs: LedMsg[]; sent: LedSent } {
  const next = new Map<string, LedMsg>(), msgs: LedMsg[] = []
  if (state) for (const id in bindings) {
    const on = lit(id, state)
    if (on === undefined) continue
    const { kind, ch, num, port: name } = bindings[id]
    for (const port of ports) {
      if (name && name !== port.name) continue
      const key = `${port.id}|${kind}:${ch}:${num}`, m = { port, kind, ch, num, on }
      if (sent.get(key)?.on !== on) msgs.push(m)
      next.set(key, m)
    }
  }
  // a binding removed or moved, or the final switch-off
  for (const [key, m] of sent) if (m.on && !next.has(key) && ports.some(p => p.id === m.port.id)) msgs.push({ ...m, on: false })
  return { msgs, sent: next }
}

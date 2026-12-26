import type { Engine } from '@engine/Engine'
import { readJson, writeJson } from './storage'
import { getLook } from './looks'
import { pushToast } from './components/Toasts/Toasts'
import { momentary } from './momentary'
import { MIDI_TARGETS, type Dispatch, type MidiTarget } from './midi'
import { GamepadTracker, bindingKey, type GpBinding, type GpEvent, type GpFrame } from './gamepadLogic'

// Gamepad as a VJ pad: same targets, same hold = momentary as MIDI. Bindings
// are by button/axis index, whichever pad sends them. The rAF loop runs only
// while at least one pad is connected.

const STORAGE_KEY = 'djtographikz-gamepad'
const TRIGGER_GROUPS = new Set(['Trigger', 'Look Bank'])
const isTrigger = (t: MidiTarget) => TRIGGER_GROUPS.has(t.group)

class GamepadEngine {
  private bindings: Record<string, GpBinding> = {}
  private reverse = new Map<string, MidiTarget>()
  private learnTarget: string | null = null
  private listeners = new Set<() => void>()
  private dispatch: Dispatch | null = null
  private engine: Engine | null = null
  private tracker = new GamepadTracker()
  private raf = 0
  private started = false

  lastMessage = ''
  padNames: string[] = []
  supported = typeof navigator !== 'undefined' && 'getGamepads' in navigator

  constructor() {
    this.bindings = Object.fromEntries(Object.entries(readJson<Record<string, GpBinding>>(STORAGE_KEY, {})).filter(([, b]) => b && typeof b === 'object'))
    this.rebuildReverse()
  }

  start(engine: Engine, dispatch: Dispatch) {
    this.engine = engine
    this.dispatch = dispatch
    if (!this.supported || this.started) { this.notify(); return }
    this.started = true
    window.addEventListener('gamepadconnected', this.onConnect)
    window.addEventListener('gamepaddisconnected', this.onDisconnect)
    this.refresh()
  }

  private pads(): Gamepad[] {
    return Array.from(navigator.getGamepads?.() ?? []).filter((p): p is Gamepad => !!p)
  }

  private onConnect = () => this.refresh()
  private onDisconnect = (e: GamepadEvent) => {
    this.tracker.drop(e.gamepad.index)
    // a cable that comes out mid-hold never sends the release: the strobe
    // would stay on the wall
    momentary.releaseWhere('pad:')
    this.refresh()
  }

  /** names + start/stop the loop: nothing runs without a pad */
  private refresh() {
    const pads = this.pads()
    this.padNames = pads.map(p => p.id)
    if (pads.length && !this.raf) this.raf = requestAnimationFrame(this.tick)
    if (!pads.length && this.raf) { cancelAnimationFrame(this.raf); this.raf = 0 }
    this.notify()
  }

  private tick = () => {
    this.raf = 0
    const pads = this.pads()
    if (!pads.length) { this.refresh(); return }
    // re-armed in `finally`: a throw in a dispatch used to stop the polling
    // in silence until the next gamepadconnected
    try {
      for (const p of pads) {
        const f: GpFrame = { buttons: p.buttons.map(b => b.value), axes: [...p.axes] }
        const events = this.tracker.poll(p.index, f)
        if (!events.length) continue
        if (this.learnTarget) {
          const target = MIDI_TARGETS.find(t => t.id === this.learnTarget)
          const b = this.tracker.learnCandidate(p.index, f, events, !!target && isTrigger(target))
          if (b) {
            // as in midi.ts: setBinding steals the button from its old target, say so
            const id = this.learnTarget
            const prev = MIDI_TARGETS.find(t => t.id !== id && this.bindings[t.id] && bindingKey(this.bindings[t.id]) === bindingKey(b))
            if (prev) pushToast(`${gpBindingLabel(b)} spostato da ${prev.label}`, 'gp-steal')
            this.learnTarget = null
            this.setBinding(id, b)
          }
          // while learning nothing reaches the show: a stick short of
          // LEARN_TRAVEL used to fall through and drive the existing bindings.
          // The panel's readout still shows what was touched.
          for (const e of events) if (e.pressed) this.showPressed(e)
          continue
        }
        for (const e of events) this.handle(e)
      }
    } catch (err) {
      console.error('[gamepad] tick', err)
    } finally {
      this.raf = requestAnimationFrame(this.tick)
    }
  }

  /** the panel re-renders on notify: only when the text actually changed */
  private showPressed(e: GpEvent) {
    const msg = `${e.kind === 'btn' ? 'Pulsante' : 'Asse'} ${e.num}`
    if (msg !== this.lastMessage) { this.lastMessage = msg; this.notify() }
  }

  private handle(e: GpEvent) {
    const key = bindingKey(e)
    if (e.pressed) this.showPressed(e)
    const target = this.reverse.get(key)
    if (!target || !this.dispatch || !this.engine) return
    const engine = this.engine, dispatch = this.dispatch
    if (isTrigger(target)) {
      if (e.released) { momentary.release(`pad:${key}`); return }
      if (!e.pressed) return
      const cmd = target.toCmd(1, engine)
      if (!cmd) return
      if (target.hold === 'preset' && !getLook(cmd.value as number)) return   // empty slot, as in midi.ts
      let restoreVj: ReturnType<Dispatch>
      if (target.hold === 'preset') {
        const before = engine.createPreset('prima del richiamo')
        momentary.press(`pad:${key}`, () => { engine.applyPreset(before); restoreVj?.() }, 'look')
      } else if (target.hold === 'toggle') {
        // back to the state found at press time, as in midi.ts
        momentary.press(`pad:${key}`, () => {
          if (typeof cmd.value === 'boolean') dispatch({ type: cmd.type, value: !cmd.value })
          else restoreVj?.()
        }, typeof cmd.value === 'boolean' ? cmd.type : 'scene')
      } else if (target.hold === 'restore') {
        const back = target.capture!(engine)
        momentary.press(`pad:${key}`, () => { const c = back(); if (c) dispatch(c) }, target.changes)
      }
      restoreVj = dispatch(cmd)
    } else {
      const cmd = target.toCmd(e.value, engine)
      if (cmd) dispatch(cmd)
    }
  }

  learn(targetId: string) { this.learnTarget = targetId; this.notify() }
  cancelLearn() { this.learnTarget = null; this.notify() }
  learning(): string | null { return this.learnTarget }
  getBinding(id: string): GpBinding | undefined { return this.bindings[id] }

  clearBinding(id: string) { delete this.bindings[id]; this.persist(); this.rebuildReverse(); this.notify() }
  setBinding(id: string, b: GpBinding) {
    // one button, one target: the reverse map keeps one, the other would show as bound and never fire
    for (const [k, o] of Object.entries(this.bindings)) if (k !== id && bindingKey(o) === bindingKey(b)) delete this.bindings[k]
    this.bindings[id] = b
    this.persist(); this.rebuildReverse(); this.notify()
  }
  clearAll() { this.bindings = {}; this.persist(); this.rebuildReverse(); this.notify() }

  onChange(fn: () => void): () => void { this.listeners.add(fn); return () => { this.listeners.delete(fn) } }

  private rebuildReverse() {
    this.reverse.clear()
    for (const t of MIDI_TARGETS) {
      const b = this.bindings[t.id]
      if (b) this.reverse.set(bindingKey(b), t)
    }
  }
  private persist() { writeJson(STORAGE_KEY, this.bindings) }
  private notify() { for (const fn of this.listeners) fn() }
}

export const gamepad = new GamepadEngine()

export function gpBindingLabel(b: GpBinding | undefined): string {
  if (!b) return '—'
  return `${b.kind === 'btn' ? 'Pulsante' : 'Asse'} ${b.num}`
}

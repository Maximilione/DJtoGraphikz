import type { Engine } from '@engine/Engine'
import { MIDI_CLOCK, MIDI_CONTINUE, MIDI_SONG_POSITION, MIDI_START, MIDI_STOP } from '@engine/audio/MidiClock'
import { readJson, writeJson } from './storage'
import { pushToast } from './components/Toasts/Toasts'
import { getLook, loadLooks } from './looks'
import { ledMessages, type LedSent } from './midiLeds'
import { intensityRelease, momentary } from './momentary'
import { POST_CATEGORIES } from './catalog'

// Web MIDI learn — bindings route through the same dispatchCmd used by the
// phone remote and OSC, so MIDI can drive everything those can.

/** `port`: name of the input it was learned on. Bindings saved without one answer to any port. */
export interface MidiBinding { kind: 'cc' | 'note'; ch: number; num: number; port?: string }
/** Would one message fire both? */
const sameInput = (a: MidiBinding, b: MidiBinding) =>
  a.kind === b.kind && a.ch === b.ch && a.num === b.num && (!a.port || !b.port || a.port === b.port)
const reverseKey = (b: MidiBinding) => `${b.port ?? ''}|${b.kind}:${b.ch}:${b.num}`
type Cmd = { type: string; value?: unknown }
/** What comes back undoes the command's side effects (a look switches the Auto VJ off), for a pad let go. */
export type Dispatch = (cmd: Cmd) => void | (() => void)

export interface MidiTarget {
  id: string
  label: string
  group: string
  /** v is 0..1 for continuous input; 1 on note-on / CC press for triggers */
  toCmd: (v: number, engine: Engine) => Cmd | null
  /**
   * What a *held* note or pad does when it is let go, past the hold
   * threshold — a quick tap always latches.
   *
   * `'toggle'` goes back to the state found at press time, whatever another
   * surface did meanwhile. `'preset'` restores the look that was on
   * screen, because recalling a slot is not undone by recalling it again.
   * Left out, the trigger has no momentary behaviour: tapping the tempo twice
   * is not the opposite of tapping it once.
   *
   * `'restore'` puts back a value that is not on/off: `capture` below reads it.
   */
  hold?: 'toggle' | 'preset' | 'restore'
  /** For `'restore'`, called before the press: at release it gives the command that puts the value back, or null if it is there already */
  capture?: (engine: Engine) => () => Cmd | null
  /** For `'restore'`: what the press changes, see Momentary.press */
  changes?: 'roll' | 'intensity'
}

/** The command turns off the division that is already on, and has no 0: going back to none is sending the one of now. */
const captureRoll = (engine: Engine) => {
  const before = engine.getBeatRoll()
  return () => {
    const now = engine.getBeatRoll()
    return now === before ? null : { type: 'beatRoll', value: before || now }
  }
}
const captureIntensity = (engine: Engine) => {
  const before = engine.getIntensity()
  return () => {
    const now = engine.getIntensity(), back = intensityRelease(now, before)
    return now === back ? null : { type: 'intensity', value: back }
  }
}

// Derived from the one catalog: the hand-typed list had drifted three posts
// behind. Bindings are stored by target id (`wet:<post>`), so order is free.
const POSTS = POST_CATEGORIES.flatMap(c => c.effects.map(fx => fx.id))

export const MIDI_TARGETS: MidiTarget[] = [
  { id: 'master', label: 'Master', group: 'Mix', toCmd: v => ({ type: 'brightness', value: v }) },
  { id: 'crossfade', label: 'Crossfade A/B', group: 'Mix', toCmd: v => ({ type: 'crossfade', value: v }) },
  { id: 'motionblur', label: 'Motion blur', group: 'Mix', toCmd: v => ({ type: 'motionBlur', value: v }) },
  { id: 'intensity', label: 'Intensità', group: 'Mix', toCmd: v => ({ type: 'intensity', value: v }) },
  // Camera: 0..1 scaled to each control's real range, like the grade above
  { id: 'cam:zoom', label: 'Camera zoom', group: 'Camera', toCmd: v => ({ type: 'camera', value: { zoom: 0.2 + v * 3.8 } }) },
  { id: 'cam:rotation', label: 'Camera rotazione', group: 'Camera', toCmd: v => ({ type: 'camera', value: { rotation: v * 360 - 180 } }) },
  { id: 'cam:panx', label: 'Camera pan X', group: 'Camera', toCmd: v => ({ type: 'camera', value: { panX: v * 2 - 1 } }) },
  { id: 'cam:pany', label: 'Camera pan Y', group: 'Camera', toCmd: v => ({ type: 'camera', value: { panY: v * 2 - 1 } }) },
  { id: 'cam:tile', label: 'Camera mosaico', group: 'Camera', toCmd: v => ({ type: 'camera', value: { tile: 1 + Math.round(v * 7) } }) },
  { id: 'cam:push', label: 'Camera spinta', group: 'Camera', toCmd: v => ({ type: 'camera', value: { push: v } }) },
  { id: 'cam:reset', label: 'Camera azzera', group: 'Trigger', toCmd: () => ({ type: 'cameraReset' }) },
  ...POSTS.map(p => ({
    id: `wet:${p}`, label: `Wet ${p}`, group: 'Post FX',
    toCmd: (v: number) => ({ type: 'postAmount', value: { id: p, value: v } }),
  })),
  // Grade: incoming 0..1 scaled to each control's real range (like OSC)
  { id: 'grade:exposure', label: 'Exposure', group: 'Grade', toCmd: v => ({ type: 'grade', value: { key: 'exposure', value: v * 2 } }) },
  { id: 'grade:contrast', label: 'Contrast', group: 'Grade', toCmd: v => ({ type: 'grade', value: { key: 'contrast', value: v * 2 } }) },
  { id: 'grade:saturation', label: 'Saturation', group: 'Grade', toCmd: v => ({ type: 'grade', value: { key: 'saturation', value: v * 2 } }) },
  { id: 'grade:lift', label: 'Lift', group: 'Grade', toCmd: v => ({ type: 'grade', value: { key: 'lift', value: v - 0.5 } }) },
  { id: 'grade:vignette', label: 'Vignette', group: 'Grade', toCmd: v => ({ type: 'grade', value: { key: 'vignette', value: v } }) },
  // Triggers / toggles
  { id: 'tap', label: 'Tap BPM', group: 'Trigger', toCmd: () => ({ type: 'tap' }) },
  { id: 'blackout', label: 'Blackout', group: 'Trigger', hold: 'toggle', toCmd: (_v, e) => ({ type: 'blackout', value: !e.isBlackout() }) },
  { id: 'freeze', label: 'Freeze', group: 'Trigger', hold: 'toggle', toCmd: (_v, e) => ({ type: 'freeze', value: !e.isFrozen() }) },
  { id: 'autovj', label: 'Auto VJ', group: 'Trigger', hold: 'toggle', toCmd: () => ({ type: 'autovj', value: '__toggle__' }) },
  // no hold: PANIC has no inverse
  { id: 'panic', label: 'Panic', group: 'Trigger', toCmd: () => ({ type: 'panic' }) },
  ...Array.from({ length: 16 }, (_, i) => ({
    id: `look:${i}`, label: `Look ${i + 1}`, group: 'Look Bank', hold: 'preset' as const,
    toCmd: () => ({ type: 'look', value: i }),
  })),
  { id: 'vjhold', label: 'Tieni scena', group: 'Trigger', hold: 'toggle', toCmd: () => ({ type: 'vjHold', value: '__toggle__' }) },
  { id: 'vjnext', label: 'Prossima scena', group: 'Trigger', toCmd: () => ({ type: 'vjNext' }) },
  { id: 'seq:next', label: 'Scaletta avanti', group: 'Trigger', toCmd: () => ({ type: 'seqNext' }) },
  { id: 'seq:prev', label: 'Scaletta indietro', group: 'Trigger', toCmd: () => ({ type: 'seqPrev' }) },
  ...[4, 8, 16].map(n => ({
    id: `roll:${n}`, label: `Beat-roll 1/${n}`, group: 'Trigger', hold: 'restore' as const, changes: 'roll' as const,
    capture: captureRoll, toCmd: () => ({ type: 'beatRoll', value: n }),
  })),
  { id: 'pal:next', label: 'Palette dopo', group: 'Trigger', toCmd: () => ({ type: 'paletteStep', value: 1 }) },
  { id: 'pal:prev', label: 'Palette prima', group: 'Trigger', toCmd: () => ({ type: 'paletteStep', value: -1 }) },
  { id: 'hit', label: 'Colpo di intensità', group: 'Trigger', hold: 'restore', changes: 'intensity', capture: captureIntensity, toCmd: () => ({ type: 'intensityHit' }) },
  { id: 'reel', label: 'Salva reel', group: 'Trigger', toCmd: () => ({ type: 'reelSave' }) },
]

const STORAGE_KEY = 'djtographikz-midi'
const LED_KEY = 'djtographikz-midi-led'
const LED_OUT_KEY = 'djtographikz-midi-led-out'
const LED_EVERY_MS = 100
/** A controller that sends back what it receives does it within this */
const ECHO_MS = 50
const TRIGGER_GROUPS = new Set(['Trigger', 'Look Bank'])
/** What the clock parser reads: only these are filtered by port. */
const TRANSPORT = new Set([MIDI_CLOCK, MIDI_START, MIDI_CONTINUE, MIDI_STOP, MIDI_SONG_POSITION])
/** The clock's port quiet for this long: another one may take over. */
const CLOCK_PORT_MS = 1500
/** The two halves of a 14-bit CC arrive within this. */
const CC_PAIR_MS = 20
const isTrigger = (t: MidiTarget) => TRIGGER_GROUPS.has(t.group)

/** Windows numbers a device moved to another USB socket ("2- Name"): same device. */
const deviceName = (portName: string) => portName.replace(/^\d+- /, '')

class MidiEngine {
  private access: MIDIAccess | null = null
  private bindings: Record<string, MidiBinding> = {}
  private reverse = new Map<string, MidiTarget>()
  private learnTarget: string | null = null
  private listeners = new Set<() => void>()
  private dispatch: Dispatch | null = null
  private engine: Engine | null = null
  /** last value per port and trigger binding, for CC-as-button edge detection */
  private lastCcValue = new Map<string, number>()
  /** the last CC received, whatever its value */
  private lastCc: { portId: string; ch: number; num: number; at: number } | null = null
  /** a clock has ticked at least once — notify the UI the first time only */
  private clockSeen = false
  /** the one port the clock is read from (null: none yet), and its last F8 or Start */
  private clockPort: string | null = null
  private clockPortAt = 0
  /** song position sent by a port not followed, with no tick of its own since */
  private songPos = new Map<string, [number, number]>()
  private notifyQueued = false
  private warned = false

  lastMessage = ''
  deviceNames: string[] = []
  /** ports connected earlier in the session and gone now */
  lostNames: string[] = []
  /** device name -> most of them connected at once */
  private seenNames = new Map<string, number>()
  supported = typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator

  constructor() {
    this.bindings = Object.fromEntries(Object.entries(readJson<Record<string, MidiBinding>>(STORAGE_KEY, {})).filter(([, b]) => b && typeof b === 'object'))
    this.rebuildReverse()
  }

  /** `vj`: the Auto VJ's switches, for the LEDs: the engine does not know them */
  async start(engine: Engine, dispatch: Dispatch, vj?: () => { autovj: boolean; vjhold: boolean }) {
    this.engine = engine
    this.dispatch = dispatch
    this.vj = vj ?? null
    if (!this.supported || this.access) { this.armLeds(); this.notify(); return }
    try {
      this.access = await navigator.requestMIDIAccess()
      const wireAll = () => {
        this.deviceNames = []
        this.access!.inputs.forEach(input => {
          // Chromium keeps unplugged ports in the map, state 'disconnected':
          // the panel must list what is here, not what was.
          if (input.state === 'connected') {
            this.deviceNames.push(input.name || 'MIDI in')
            input.onmidimessage = this.onMessage
          } else if (input.onmidimessage) {
            // Only as it goes: a gone port stays in the map, and this runs on every
            // event of the others. The note-off of a pad held on it never comes, and
            // a CC left "pressed" would swallow the first press after the replug.
            input.onmidimessage = null
            momentary.releaseWhere(`midi:${input.id}:`)
            for (const k of [...this.lastCcValue.keys()]) if (k.startsWith(`${input.id}:`)) this.lastCcValue.delete(k)
            this.songPos.delete(input.id)
            if (input.id === this.clockPort) this.clockPortAt = -Infinity
          }
        })
        const here = new Map<string, number>()
        for (const n of this.deviceNames.map(deviceName)) here.set(n, (here.get(n) ?? 0) + 1)
        for (const [n, c] of here) this.seenNames.set(n, Math.max(c, this.seenNames.get(n) ?? 0))
        this.lostNames = [...this.seenNames].filter(([n, c]) => (here.get(n) ?? 0) < c).map(([n]) => n)
        // now, not at the next turn: a port gone and back in between has to be told everything again
        if (this.ledTimer) this.updateLeds()
        this.notify()
      }
      this.access.onstatechange = wireAll
      wireAll()
      this.armLeds()
    } catch (e) {
      console.warn('[MIDI] access denied/unavailable:', e)
      this.supported = false
      this.notify()
    }
  }

  /** The engine is gone or the window is closing: no commands, and no LED left on. */
  stop() {
    this.engine = null
    this.armLeds()
  }

  ledsOn = readJson<unknown>(LED_KEY, false) === true
  private vj: (() => { autovj: boolean; vjhold: boolean }) | null = null
  private ledTimer: ReturnType<typeof setInterval> | undefined
  private ledSent: LedSent = new Map()
  /** when each "on" left, by device name and message */
  private ledOnAt = new Map<string, number>()
  private ledWarned = false

  /** input name -> name of the output its LEDs are on, for a controller that calls them differently */
  private ledOut = readJson<Record<string, string> | null>(LED_OUT_KEY, null) ?? {}

  private outputPorts() {
    return [...this.access?.outputs.values() ?? []].filter(o => o.state === 'connected').map(o => ({ id: o.id, name: deviceName(o.name ?? ''), out: o }))
  }

  /** The controllers here whose LEDs have no output of the same name, or one picked by hand. */
  ledChoices(): { input: string; output: string; outputs: string[] }[] {
    const outputs = [...new Set(this.outputPorts().map(o => o.name))]
    return [...new Set(this.deviceNames.map(deviceName))]
      .filter(n => outputs.length && (n in this.ledOut || !outputs.includes(n)))
      .map(input => ({ input, output: this.ledOut[input] ?? '', outputs }))
  }

  /** `output` empty: back to the one of the same name */
  setLedOutput(input: string, output: string) {
    const on = this.ledsOn
    this.ledsOn = false
    this.armLeds()   // off on the old output first: nobody would do it later
    const { [input]: _, ...rest } = this.ledOut
    this.ledOut = output ? { ...rest, [input]: output } : rest
    writeJson(LED_OUT_KEY, this.ledOut)
    this.ledsOn = on
    this.armLeds()
    this.notify()
  }

  setLeds(on: boolean) {
    this.ledsOn = on
    writeJson(LED_KEY, on)
    this.armLeds()
    this.notify()
  }

  private armLeds() {
    const run = this.ledsOn && !!this.engine && !!this.access
    if (run === !!this.ledTimer) return
    if (run) this.ledTimer = setInterval(this.updateLeds, LED_EVERY_MS)
    else { clearInterval(this.ledTimer); this.ledTimer = undefined }
    this.updateLeds()
  }

  private updateLeds = () => {
    if (!this.access) return
    const e = this.ledTimer ? this.engine : null
    const state = e && {
      blackout: e.isBlackout(), freeze: e.isFrozen(), roll: e.getBeatRoll(),
      autovj: false, vjhold: false, ...this.vj?.(),
      looks: Object.keys(this.bindings).some(id => id.startsWith('look:')) ? loadLooks() : [],
    }
    const outputs = this.outputPorts()
    // an output goes by the name of its input, the one bindings hold
    const names = [...new Set(this.deviceNames.map(deviceName))]
    const ports = outputs.flatMap(o => names.filter(n => (this.ledOut[n] ?? n) === o.name).map(name => ({ id: o.id, name })))
    const { msgs, sent } = ledMessages(this.bindings, state, ports, this.ledSent)
    this.ledSent = sent
    for (const { port, kind, ch, num, on } of msgs) {
      if (on) this.ledOnAt.set(reverseKey({ kind, ch, num, port: port.name }), performance.now())
      try {
        outputs.find(o => o.id === port.id)!.out.send([(kind === 'cc' ? 0xb0 : 0x90) | ch, num, on ? 127 : 0])
      } catch (err) {
        if (this.ledWarned) continue
        this.ledWarned = true
        console.warn('[MIDI] LED', err)
        pushToast(`${port.name}: i LED non rispondono`, 'midi-led', undefined, 'err')
      }
    }
  }

  /**
   * An exception in a command, a preset or the clock parser must not escape
   * onmidimessage: it would repeat on every message, hundreds a second during
   * a fader sweep, and flood the global error handler mid-show.
   */
  private onMessage = (e: MIDIMessageEvent) => {
    try { this.handle(e) } catch (err) { this.warnOnce(err) }
  }

  private warnOnce(err: unknown) {
    if (this.warned) return
    this.warned = true
    console.warn('[MIDI] handler error', err)
  }

  /**
   * Two ports sending clock (mixer and DJ software, one device with two ports)
   * used to interleave their ticks: double tempo, or none. The first F8 or
   * Start picks the source; another port gets in once that one is quiet or gone.
   * Resuming mid-track, its song position comes before the first tick: kept until then.
   */
  private fromClockPort(port: string, raw: number, at: number, d1: number, d2: number): boolean {
    const claims = raw === MIDI_CLOCK || raw === MIDI_START
    if (port !== this.clockPort) {
      // nobody followed yet: a song position ahead of the first tick still counts
      if (!claims && this.clockPort === null) return true
      if (raw === MIDI_SONG_POSITION) this.songPos.set(port, [d1, d2])
      if (!claims) return false
      const pos = this.songPos.get(port)
      this.songPos.delete(port)      // good for the very next tick only
      if (this.clockPort !== null) {
        if (at - this.clockPortAt < CLOCK_PORT_MS) return false
        // only here: the same port after a pause keeps the tempo it last sent
        const clock = this.engine!.audioAnalyzer.midiClock
        clock.reset()
        if (pos) clock.onByte(MIDI_SONG_POSITION, at, ...pos)
      }
      this.clockPort = port
    }
    if (claims) this.clockPortAt = at
    return true
  }

  private handle(e: MIDIMessageEvent) {
    const data = e.data
    if (!data || data.length < 1) return

    // System Realtime and System Common first: the clock is a **one-byte**
    // message, so the old `data.length < 2` guard dropped every tick before
    // anything could look at it. Its status byte is whole — no channel nibble
    // — and it must never reach learn mode or a binding.
    const raw = data[0]
    if (raw >= 0xf0) {
      if (this.engine) {
        // The port's own timestamp is measured closer to the wire than the
        // moment this callback got scheduled; fall back when it is absent.
        const at = e.timeStamp || performance.now()
        if (TRANSPORT.has(raw) && !this.fromClockPort((e.target as MIDIInput | null)?.id ?? '', raw, at, data[1] ?? 0, data[2] ?? 0)) return
        this.engine.audioAnalyzer.midiClock.onByte(raw, at, data[1] ?? 0, data[2] ?? 0)
        if (raw === MIDI_CLOCK && !this.clockSeen) {
          this.clockSeen = true
          this.notify()          // the panel can now offer the MIDI tempo mode
        }
      }
      return
    }

    if (data.length < 2) return
    const status = data[0] & 0xf0
    const ch = data[0] & 0x0f
    const num = data[1]
    let kind: 'cc' | 'note'
    let value: number
    if (status === 0xb0) { kind = 'cc'; value = (data[2] ?? 0) / 127 }
    else if (status === 0x90 && (data[2] ?? 0) > 0) { kind = 'note'; value = 1 }
    else if (status === 0x80 || status === 0x90) { kind = 'note'; value = 0 } // note-off
    else return

    // Bindings hold the name (the id can change between sessions), presses the id
    // (two identical devices share the name).
    const portId = (e.target as MIDIInput | null)?.id ?? ''
    const port = deviceName((e.target as MIDIInput | null)?.name ?? '') || undefined

    const at = e.timeStamp || performance.now()

    // Our own LED message sent back by the controller is not a finger: it would
    // toggle the command, light the LED again, and so on. Presses only: a release
    // dropped here would leave the pad down, and the black could come back.
    const lit = value > 0 && data[2] === 127 ? this.ledOnAt.get(reverseKey({ kind, ch, num, port })) : undefined
    if (lit !== undefined && at >= lit && at - lit <= ECHO_MS) return

    const msg = `${kind.toUpperCase()} ${num} ch${ch + 1}`
    const changed = msg !== this.lastMessage
    this.lastMessage = msg

    // A 14-bit fader sends CC n, then its low byte on n+32. Leaving zero, the first
    // value above 0 is the low byte: learn n, or the target sweeps 0..1 over and over.
    const prevCc = this.lastCc
    if (kind === 'cc') this.lastCc = { portId, ch, num, at }
    const lowByte = kind === 'cc' && num >= 32 && num < 64 && prevCc?.num === num - 32
      && prevCc.portId === portId && prevCc.ch === ch && at - prevCc.at <= CC_PAIR_MS

    // Learn mode: bind and consume. setBinding steals the message from any
    // other target in silence: say so, or the Blackout stops answering mid-show.
    if (this.learnTarget && value > 0) {
      const b: MidiBinding = { kind, ch, num: lowByte ? num - 32 : num, port }
      const prevId = Object.keys(this.bindings).find(id => id !== this.learnTarget && sameInput(this.bindings[id], b))
      const prevLabel = prevId && MIDI_TARGETS.find(t => t.id === prevId)?.label
      if (prevLabel) pushToast(`${bindingLabel(b)} spostato da ${prevLabel}`, 'midi-steal')
      this.setBinding(this.learnTarget, b)
      this.learnTarget = null
      this.notify()
      return
    }

    const target = this.reverse.get(reverseKey({ kind, ch, num, port })) ?? this.reverse.get(reverseKey({ kind, ch, num }))
    // the panel shows the last message: a fader sweep repeats the same one
    if (changed) this.notify()
    if (!target || !this.dispatch || !this.engine) return

    if (isTrigger(target)) {
      // Notes fire on note-on; CC-as-button fires crossing up through 0.5
      const bkey = `${portId}:${kind}:${ch}:${num}`
      const prev = this.lastCcValue.get(bkey) ?? 0
      this.lastCcValue.set(bkey, value)
      const pressed = kind === 'note' ? value === 1 : prev <= 0.5 && value > 0.5
      const released = kind === 'note' ? value === 0 : prev > 0.5 && value <= 0.5

      // A pad let go past the hold threshold undoes what pressing it did.
      // Note-off used to be dropped here, which is why holding a pad and
      // letting go left the strobe on.
      if (released) { momentary.release(`midi:${bkey}`) ; return }
      if (!pressed) return

      const cmd = target.toCmd(1, this.engine)
      if (!cmd) return
      // an empty slot changes nothing: letting go must not put back an old picture
      if (target.hold === 'preset' && !getLook(cmd.value as number)) return
      let restoreVj: ReturnType<Dispatch>
      if (target.hold === 'preset') {
        const before = this.engine.createPreset('prima del richiamo')
        const engine = this.engine
        momentary.press(`midi:${bkey}`, () => {
          try { engine.applyPreset(before); restoreVj?.() } catch (err) { this.warnOnce(err) }
        }, 'look')
      } else if (target.hold === 'toggle') {
        const dispatch = this.dispatch
        // the value sent is the opposite of what was there; the Auto VJ sends
        // none, and App hands back its own way out
        momentary.press(`midi:${bkey}`, () => {
          try {
            if (typeof cmd.value === 'boolean') dispatch({ type: cmd.type, value: !cmd.value })
            else restoreVj?.()
          } catch (err) { this.warnOnce(err) }
        }, typeof cmd.value === 'boolean' ? cmd.type : 'scene')
      } else if (target.hold === 'restore') {
        const dispatch = this.dispatch, back = target.capture!(this.engine)
        momentary.press(`midi:${bkey}`, () => { const c = back(); if (c) dispatch(c) }, target.changes)
      }
      restoreVj = this.dispatch(cmd)
    } else {
      // Faders: notes act as 0/1 switches, CC passes through. A sweep is
      // hundreds of messages a second and every one rebuilt the engine
      // snapshot: the last value per target goes once per frame. Timer, not
      // rAF: macOS pauses rAF for a window under the DJ software.
      // CC 64 is the centre detent: exactly 0.5, or the camera never gets back to 0°.
      const d = data[2] ?? 0
      this.faderPending.set(target, kind === 'note' ? value : d <= 64 ? d / 128 : 0.5 + (d - 64) / 126)
      if (!this.faderTimer) this.faderTimer = window.setTimeout(this.flushFaders, 16)
    }
  }

  private faderPending = new Map<MidiTarget, number>()
  private faderTimer = 0
  private flushFaders = () => {
    this.faderTimer = 0
    const batch = [...this.faderPending]
    this.faderPending.clear()
    if (!this.engine || !this.dispatch) return
    for (const [target, value] of batch) {
      try {
        const cmd = target.toCmd(value, this.engine)
        if (cmd) this.dispatch(cmd)
      } catch (err) { this.warnOnce(err) }
    }
  }

  /** Has any port sent a clock tick this session? */
  hasClock(): boolean { return this.clockSeen }

  learn(targetId: string) { this.learnTarget = targetId; this.notify() }
  cancelLearn() { this.learnTarget = null; this.notify() }
  learning(): string | null { return this.learnTarget }

  getBinding(targetId: string): MidiBinding | undefined { return this.bindings[targetId] }

  clearBinding(targetId: string) {
    delete this.bindings[targetId]
    this.persist()
    this.rebuildReverse()
    this.notify()
  }

  // U3.4 — restore a binding removed by mistake (undo toast)
  setBinding(targetId: string, b: MidiBinding) {
    // One message, one target: a second target learned on the same CC would
    // show as bound in the panel and never fire (the reverse map keeps one).
    for (const [id, o] of Object.entries(this.bindings)) {
      if (id !== targetId && sameInput(o, b)) delete this.bindings[id]
    }
    this.bindings[targetId] = b
    this.persist()
    this.rebuildReverse()
    this.notify()
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn)
    return () => { this.listeners.delete(fn) }
  }

  private rebuildReverse() {
    this.reverse.clear()
    // a rebound CC starts from "not pressed": the old edge state is not its
    this.lastCcValue.clear()
    for (const t of MIDI_TARGETS) {
      const b = this.bindings[t.id]
      if (b) this.reverse.set(reverseKey(b), t)
    }
  }

  private persist() {
    writeJson(STORAGE_KEY, this.bindings)
  }

  /**
   * At most one UI update per frame. The only listener re-renders the whole
   * MidiPanel; a fader sweep is hundreds of messages a second on the same
   * thread as the render loop. backgroundThrottling is off in main, so rAF
   * keeps running with the window hidden.
   */
  private notify() {
    if (this.notifyQueued || this.listeners.size === 0) return
    this.notifyQueued = true
    const flush = () => { this.notifyQueued = false; for (const fn of this.listeners) fn() }
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(flush)
    else setTimeout(flush, 16)
  }
}

export const midi = new MidiEngine()

export function bindingLabel(b: MidiBinding | undefined): string {
  if (!b) return '—'
  return `${b.kind === 'cc' ? 'CC' : 'Note'} ${b.num} ch${b.ch + 1}`
}

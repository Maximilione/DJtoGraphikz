// AudioAnalyzer recovery with stubbed browser APIs: Stop is final, no concurrent-start leaks,
// permission denied is not retried, devicechange does not storm (src/engine/audio/AudioAnalyzer.ts)
import { build } from 'esbuild'
import { pathToFileURL } from 'node:url'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import assert from 'node:assert/strict'
import { audioContextOn, lowpass, noise, setLevel, track } from './stub-analyser.mjs'
// private dir: two worktrees running this at once used to overwrite each other's bundle
const BUNDLE = join(mkdtempSync(join(tmpdir(), 'djg-aa-')), 'aa.mjs')
process.on('exit', () => rmSync(dirname(BUNDLE), { recursive: true, force: true }))
await build({ entryPoints: ['src/engine/audio/AudioAnalyzer.ts'], bundle: true, format: 'esm', outfile: BUNDLE, logLevel: 'error',
  alias: { 'realtime-bpm-analyzer': new URL('./stub-bpm.mjs', import.meta.url).pathname } })
const realST = globalThis.setTimeout
const tick = (ms = 0) => new Promise(r => realST(r, ms))
let ctxs = [], streams = [], gum = [], devices = [], gumImpl, level = 0.5
const listeners = {}
const timers = []   // fake restart timers: run on demand
const mkNode = () => ({ connect() {}, disconnect() {}, gain: {} })
class AC {
  constructor() { this.state = 'running'; this.sampleRate = 48000; ctxs.push(this) }
  resume() { return Promise.resolve() }
  close() { this.state = 'closed'; return Promise.resolve() }
  // `level`: the peak sample a side-opened card shows (the signal check before a switch)
  createAnalyser() { return { ...mkNode(), frequencyBinCount: 1024, fftSize: 2048, getFloatTimeDomainData: b => { for (let i = 0; i < b.length; i++) b[i] = i & 1 ? -level : level },
    getByteFrequencyData() {}, getByteTimeDomainData() {} } }
  createGain() { return mkNode() }
  createMediaStreamSource() { return mkNode() }
}
globalThis.AudioContext = AC
globalThis.window = globalThis
let timerId = 0
globalThis.window.setTimeout = (fn, ms) => { fn.ms = ms; fn.id = ++timerId; timers.push(fn); return fn.id }
// a cleared timer never fires: without this a cancelled retry would still sit in the list
globalThis.clearTimeout = id => { const i = timers.findIndex(f => f.id === id); if (i >= 0) timers.splice(i, 1) }
const mkStream = label => {
  const t = { label, readyState: 'live', stopped: false, stop() { this.stopped = true } }
  const s = { getAudioTracks: () => [t], getTracks: () => [t], t }
  streams.push(s); return s
}
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { mediaDevices: {
  addEventListener: (n, f) => { (listeners[n] ??= []).push(f) },
  removeEventListener() {},
  enumerateDevices: async () => devices,
  getUserMedia: c => { gum.push(c); return gumImpl(c) },
} } })
const { AudioAnalyzer } = await import(pathToFileURL(BUNDLE).href)
const reset = () => { listeners.devicechange = []; ctxs = []; streams = []; gum = []; timers.length = 0; devices = []; gumImpl = async () => mkStream('USB Audio CODEC') }
const err = name => Object.assign(new Error(name), { name })
const open = () => ctxs.filter(c => c.state !== 'closed').length
const live = () => streams.filter(s => !s.t.stopped).length
const devchange = async () => { for (const f of listeners.devicechange ?? []) await f(); await tick() }

// 1. two overlapping starts: one graph, one live stream, old context closed
reset(); let a = new AudioAnalyzer(); let release
gumImpl = () => new Promise(r => { release = () => r(mkStream('A')) })
const p1 = a.start('x'); await tick()
const first = release
gumImpl = async () => mkStream('B')
await a.start('y'); first(); await p1; await tick()
assert.equal(open(), 1, 'overlapping starts: one open context')
assert.equal(live(), 1, 'overlapping starts: one live stream')
assert.equal(a.currentLabel, 'B')

// 2. Stop while a start is in flight: stays stopped, nothing leaks
reset(); a = new AudioAnalyzer(); let rel2
gumImpl = () => new Promise(r => { rel2 = () => r(mkStream('A')) })
const p3 = a.start('x'); await tick(); a.stop(); rel2(); await p3; await tick()
assert.equal(a.isRunning, false); assert.equal(open(), 0); assert.equal(live(), 0)

// 3. permission denied: error to the caller, no fallback to the default, no leaked context, no timer
reset(); a = new AudioAnalyzer(); gumImpl = async () => { throw err('NotAllowedError') }
await assert.rejects(a.start('x'), { name: 'NotAllowedError' })
assert.equal(gum.length, 1, 'no fallback to the default on a denied permission')
assert.equal(open(), 0, 'failed start closes its context'); assert.equal(timers.length, 0)

// 4. stale id falls back to the default (not a permission problem)
reset(); a = new AudioAnalyzer(); let n = 0
gumImpl = async () => { if (n++ === 0) throw err('OverconstrainedError'); return mkStream('Default') }
await a.start('gone'); assert.equal(a.isRunning, true); assert.equal(a.currentDeviceId, undefined)

// 5. track ended -> restart scheduled; denial during recovery gives up for good
reset(); a = new AudioAnalyzer(); await a.start('x')
streams[0].t.onended(); assert.equal(timers.length, 1); assert.equal(a.getStatus(), 'reconnecting')
gumImpl = async () => { throw err('NotAllowedError') }
await timers.shift()(); await tick()
assert.equal(timers.length, 0, 'denied: no retry'); assert.ok(a.lastError.startsWith('NotAllowedError'))

// 6. a failing recovery backs off and retries, but not once the user pressed Stop
reset(); a = new AudioAnalyzer(); await a.start('x'); gumImpl = async () => { throw err('NotReadableError') }
streams[0].t.onended(); await timers.shift()(); await tick()
assert.equal(timers.length, 1, 'retry scheduled'); assert.equal(open(), 0, 'failed attempts leave no context')
assert.equal(a.choices, 1, 'a retry is not a choice'); assert.equal(a.isUserStopped(), false)
a.stop(); assert.equal(a.choices, 2); assert.equal(a.getStatus(), 'stopped'); timers.length = 0
a.scheduleRestart('t'); assert.equal(timers.length, 0, 'user stopped: no restart')

// 7. Stop while the restart lists the cards: nothing is opened
reset(); a = new AudioAnalyzer(); await a.start(undefined); const g0 = gum.length
a.scheduleRestart('t'); const run = timers.shift(); a.stop(); await run(); await tick()
assert.equal(gum.length, g0, 'restart after Stop must not open the input')

// 8. devicechange: ignored after Stop; room mic -> card once; on the card nothing; enumerate throwing is harmless
reset(); a = new AudioAnalyzer(); devices = [{ kind: 'audioinput', deviceId: 'u', label: 'Focusrite USB Audio' }]
gumImpl = async () => mkStream('MacBook Pro Microphone'); await a.start(undefined)
a.stop(); const g1 = gum.length; await devchange(); assert.equal(gum.length, g1, 'stopped: devicechange ignored')
await a.start(undefined); const g2 = gum.length; gumImpl = async () => mkStream('Focusrite USB Audio')
await devchange(); assert.equal(gum.length, g2 + 1); assert.equal(a.currentLabel, 'Focusrite USB Audio')
await devchange(); assert.equal(gum.length, g2 + 1, 'on the card: no restart storm')
assert.equal(open(), 1); assert.equal(live(), 1)
navigator.mediaDevices.enumerateDevices = async () => { throw err('x') }
await devchange()
// bluetooth headset is not "the room mic": no forced switch away from it
reset(); a = new AudioAnalyzer(); devices = [{ kind: 'audioinput', deviceId: 'u', label: 'Focusrite USB Audio' }]
navigator.mediaDevices.enumerateDevices = async () => devices
gumImpl = async () => mkStream('AirPods Pro'); await a.start(undefined); const g3 = gum.length
await devchange(); assert.equal(gum.length, g3, 'headset: no forced switch')

// 9. the chosen card drops and comes back. Fallback is flagged and logged by name; the return clears it.
const dev = (deviceId, label) => ({ kind: 'audioinput', deviceId, label })
const MIC = dev('m', 'MacBook Pro Microphone'), CARD = dev('c', 'Scarlett 2i2 USB')
const warns = []; console.warn = (...x) => { warns.push(x.join(' ')) }; console.error = console.warn
// getUserMedia as the list says: an id that is not listed is refused, no id is the first entry
const byList = async c => {
  const id = c.audio.deviceId?.exact
  const d = id ? devices.find(x => x.deviceId === id) : devices[0]
  if (!d) throw err('OverconstrainedError')
  return mkStream(d.label)
}
const drop = async () => {   // on CARD, the card is pulled: track ended, restart, fallback to the room mic
  reset(); warns.length = 0; a = new AudioAnalyzer(); devices = [MIC, CARD]; gumImpl = byList
  await a.start('c'); assert.equal(a.fallbackFrom, null, 'on the chosen input: no warning')
  devices = [MIC]; streams.at(-1).t.onended(); await timers.shift()(); await tick()
  assert.equal(a.currentLabel, 'MacBook Pro Microphone'); assert.equal(a.fallbackFrom, 'Scarlett 2i2 USB', 'fallback names what was lost')
}
await drop()
assert.ok(!gum.some((c, i) => i > 0 && c.audio.deviceId?.exact === 'c'), 'an id gone from the list is not asked for again')
assert.ok(warns.some(w => /input in use: "MacBook Pro Microphone" — FALLBACK, lost "Scarlett 2i2 USB", built-in/.test(w)), 'the log says which input and why')
assert.ok(warns.some(w => /input in use: "Scarlett 2i2 USB" — chosen$/.test(w)))
assert.ok(!warns.some(w => /"c"|exact/.test(w)), 'no deviceId in the log')
// same id back: one restart, warning gone, a second devicechange does nothing
devices = [MIC, CARD]; let g9 = gum.length
await devchange(); assert.equal(gum.length, g9 + 1); assert.equal(a.currentLabel, 'Scarlett 2i2 USB')
assert.equal(a.currentDeviceId, 'c'); assert.equal(a.fallbackFrom, null, 'back: the warning clears')
await devchange(); await devchange(); assert.equal(gum.length, g9 + 1, 'back on it: no storm')
assert.equal(open(), 1); assert.equal(live(), 1)
// new id, same label (USB re-enumeration)
await drop(); devices = [MIC, dev('c2', 'Scarlett 2i2 USB')]; g9 = gum.length
await devchange(); assert.equal(a.currentDeviceId, 'c2'); assert.equal(a.fallbackFrom, null)
await devchange(); assert.equal(gum.length, g9 + 1, 'new id: no storm')
// still gone: devicechange for something else (a headset) does not restart anything
await drop(); devices = [MIC, dev('bt', 'AirPods Pro')]; g9 = gum.length
await devchange(); await devchange(); assert.equal(gum.length, g9, 'card still gone: no restart'); assert.equal(a.fallbackFrom, 'Scarlett 2i2 USB')
// the user picks another input by hand during the fallback: the card coming back does not take it away
const OTHER = dev('o', 'DJM-900NXS2')
await drop(); devices = [MIC, OTHER]; await a.start('o'); assert.equal(a.fallbackFrom, null, 'a choice by hand ends the fallback')
devices = [MIC, OTHER, CARD]; g9 = gum.length
await devchange(); assert.equal(gum.length, g9, 'hand pick is not overridden'); assert.equal(a.currentLabel, 'DJM-900NXS2')
// fallback on another card (not the room mic): the chosen one still wins when it is back
reset(); a = new AudioAnalyzer(); devices = [MIC, CARD, OTHER]; gumImpl = byList; await a.start('o')
devices = [MIC, CARD]; streams.at(-1).t.onended(); await timers.shift()(); await tick()
assert.equal(a.currentLabel, 'Scarlett 2i2 USB'); assert.equal(a.fallbackFrom, 'DJM-900NXS2')
devices = [MIC, CARD, OTHER]; await devchange(); assert.equal(a.currentLabel, 'DJM-900NXS2'); assert.equal(a.fallbackFrom, null)
// the card comes back while the fallback is still being opened: that devicechange is not lost
reset(); a = new AudioAnalyzer(); devices = [MIC, CARD]; gumImpl = byList; await a.start('c')
let relMic; gumImpl = c => c.audio.deviceId ? byList(c) : new Promise(r => { relMic = () => r(mkStream('MacBook Pro Microphone')) })
devices = [MIC]; streams.at(-1).t.onended(); const rst = timers.shift()(); await tick()
devices = [MIC, CARD]; await devchange(); relMic(); await rst; await tick(); await tick()
assert.equal(a.currentLabel, 'Scarlett 2i2 USB', 'devicechange during the open is honoured'); assert.equal(a.fallbackFrom, null)
assert.equal(open(), 1); assert.equal(live(), 1)
// Stop during a fallback: no warning, and a card coming back opens nothing
await drop(); a.stop(); assert.equal(a.fallbackFrom, null); devices = [MIC, CARD]; g9 = gum.length
await devchange(); assert.equal(gum.length, g9, 'stopped: the returning card is ignored')
// the error line carries name and message, not "[object …]"
reset(); warns.length = 0; a = new AudioAnalyzer(); gumImpl = async () => { throw err('NotReadableError') }
await assert.rejects(a.start('x')); assert.ok(warns.some(w => w.includes('getUserMedia failed: NotReadableError: NotReadableError')))

// 10. the lost card is LISTED again but will not open (busy, half-enumerated after a re-plug):
// the fallback keeps playing untouched, the card is retried beside it, and taken when it opens
let bad = new Set(), badName = 'NotReadableError', clock = 0
performance.now = () => clock
const flaky = async c => { if (bad.has(c.audio.deviceId?.exact)) throw err(badName); return byList(c) }
const runProbe = async () => { const t = timers.shift(); clock += t.ms; await t(); await tick(); return t.ms }
for (badName of ['NotReadableError', 'NotFoundError']) {
  await drop(); timers.length = 0; gumImpl = flaky; bad = new Set(['c'])
  const mic = streams.at(-1), ctx0 = ctxs.at(-1), nCtx = ctxs.length
  devices = [MIC, CARD]; g9 = gum.length; await devchange()
  assert.equal(gum.length, g9 + 1, 'one side-open of the returning card')
  assert.equal(a.isRunning, true); assert.equal(a.getStatus(), 'running', badName + ': no reconnecting state, no silence')
  assert.equal(mic.t.stopped, false, 'the fallback stream is not touched'); assert.equal(a.currentLabel, 'MacBook Pro Microphone')
  assert.equal(ctxs.length, nCtx, 'no new audio graph'); assert.equal(a.fallbackFrom, 'Scarlett 2i2 USB')
  const delays = []
  for (let i = 0; i < 7; i++) { assert.equal(timers.length, 1, 'one retry pending, never two'); delays.push(await runProbe()) }
  assert.deepEqual(delays, [1000, 2000, 4000, 8000, 16000, 30000, 30000], 'bounded backoff')
  assert.equal(mic.t.stopped, false); assert.equal(a.isRunning, true); assert.equal(live(), 1, 'failed tries leak no stream')
  // it opens at last: switched over on the same graph, old stream released, warning gone
  bad = new Set(); await runProbe()
  assert.equal(a.currentLabel, 'Scarlett 2i2 USB'); assert.equal(a.currentDeviceId, 'c'); assert.equal(a.fallbackFrom, null)
  assert.equal(ctxs.length, nCtx, 'the swap keeps the context (tempo, phase, levels carry over)'); assert.equal(ctx0.state, 'running')
  assert.equal(mic.t.stopped, true); assert.equal(open(), 1); assert.equal(live(), 1); assert.equal(timers.length, 0, 'no timer left')
  // the swapped-in track is watched like any other
  streams.at(-1).t.onended(); assert.equal(a.getStatus(), 'reconnecting'); a.stop()
}
// the card unlisted again while a retry is pending: the retry finds nothing and the loop ends
await drop(); timers.length = 0; gumImpl = flaky; bad = new Set(['c']); devices = [MIC, CARD]; await devchange()
devices = [MIC]; g9 = gum.length; await runProbe(); assert.equal(gum.length, g9); assert.equal(timers.length, 0, 'gone again: nothing to retry')
// a denied permission on the side-open is not retried, and the fallback stays up
await drop(); timers.length = 0; gumImpl = flaky; bad = new Set(['c']); badName = 'NotAllowedError'; devices = [MIC, CARD]; await devchange()
assert.equal(timers.length, 0, 'denied: no retry'); assert.equal(a.isRunning, true); assert.equal(a.lastError, ''); badName = 'NotReadableError'
// Stop with a retry pending: final
await drop(); timers.length = 0; gumImpl = flaky; bad = new Set(['c']); devices = [MIC, CARD]; await devchange()
const pend = timers.shift(); a.stop(); g9 = gum.length; bad = new Set(); await pend(); await tick()
assert.equal(gum.length, g9, 'Stop is final for the retry too'); assert.equal(a.isRunning, false); assert.equal(open(), 0); assert.equal(live(), 0)
// Stop while the side-open is in flight: the stream it gets is released
await drop(); timers.length = 0; let relCard
gumImpl = () => new Promise(r => { relCard = () => r(mkStream('Scarlett 2i2 USB')) }); devices = [MIC, CARD]
const dc = devchange(); await tick(); a.stop(); relCard(); await dc; await tick()
assert.equal(a.isRunning, false); assert.equal(open(), 0); assert.equal(live(), 0, 'no stream leaked by a superseded side-open')

// 11. flapping hub: a devicechange every second with a card that never opens — at most 6 opens per minute, fallback untouched
await drop(); timers.length = 0; gumImpl = flaky; bad = new Set(['c']); devices = [MIC, CARD]; clock += 120_000
const micF = streams.at(-1), t0 = clock; g9 = gum.length
for (let i = 0; i < 59; i++) { await devchange(); clock += 1000 }
assert.equal(gum.length - g9, 6, 'flapping hub: 6 opens in the first minute, not 59')
assert.equal(micF.t.stopped, false); assert.equal(a.getStatus(), 'running'); assert.ok(timers.length <= 1)
clock = t0 + 61_000; await devchange(); assert.equal(gum.length - g9, 7, 'the window slides: tries resume')
a.stop()

// 12. the restart itself meets a listed card that will not open: fallback at once, not 1+2+4+8+16+30 s on its id
reset(); warns.length = 0; a = new AudioAnalyzer(); devices = [MIC, CARD]; gumImpl = flaky; bad = new Set(); await a.start('c')
bad = new Set(['c']); streams.at(-1).t.onended(); assert.equal((await runProbe()), 1000)
assert.equal(a.isRunning, true); assert.equal(a.currentLabel, 'MacBook Pro Microphone'); assert.equal(a.fallbackFrom, 'Scarlett 2i2 USB')
assert.equal(a.getStatus(), 'running', 'no restart loop on the dead id')
bad = new Set(); const nC = ctxs.length; await runProbe()   // no devicechange needed: the retry finds it
assert.equal(a.currentLabel, 'Scarlett 2i2 USB'); assert.equal(a.fallbackFrom, null); assert.equal(ctxs.length, nC); assert.equal(open(), 1); assert.equal(live(), 1)
// ...while from the panel the same failure is still an error (the operator asked for that input)
bad = new Set(['c']); await assert.rejects(a.start('c'), { name: 'NotReadableError' }); bad = new Set()

// 13. two identical interfaces: the twin is used as a fallback but never passed off as the chosen one
const A = dev('a', 'USB Audio CODEC'), B = dev('b', 'USB Audio CODEC')
const twins = async () => { reset(); warns.length = 0; a = new AudioAnalyzer(); devices = [MIC, A, B]; gumImpl = byList; await a.start('a')
  devices = [MIC, B]; streams.at(-1).t.onended(); await timers.shift()(); await tick() }
await twins()
assert.equal(a.currentDeviceId, 'b'); assert.equal(a.fallbackFrom, 'USB Audio CODEC', 'twin: the warning stays'); assert.equal(a.fallbackSameName, true)
assert.ok(warns.some(w => /input in use: "USB Audio CODEC" — FALLBACK, lost "USB Audio CODEC" \(same name, ambiguous/.test(w)), 'the log says the match is ambiguous')
await devchange(); assert.equal(a.fallbackFrom, 'USB Audio CODEC', 'a devicechange does not adopt the twin either')
devices = [MIC, A, B]; await devchange()
assert.equal(a.currentDeviceId, 'a', 'the real one is taken back'); assert.equal(a.fallbackFrom, null); assert.equal(open(), 1); assert.equal(live(), 1)
// the twin plugged in AFTER the start is known too (the list is read on devicechange)
reset(); a = new AudioAnalyzer(); devices = [MIC, A]; gumImpl = byList; await a.start('a')
devices = [MIC, A, B]; await devchange()
devices = [MIC, B]; streams.at(-1).t.onended(); await timers.shift()(); await tick()
assert.equal(a.currentDeviceId, 'b'); assert.equal(a.fallbackFrom, 'USB Audio CODEC', 'late twin: not adopted')
// the real one back under a new id, next to the known twin: it is the only candidate
devices = [MIC, B, dev('a2', 'USB Audio CODEC')]; await devchange()
assert.equal(a.currentDeviceId, 'a2'); assert.equal(a.fallbackFrom, null)
// on the room mic, two unknown ids with the lost name: a guess, so neither is taken as "the lost one"
await drop(); devices = [MIC, dev('x', 'Scarlett 2i2 USB'), dev('y', 'Scarlett 2i2 USB')]; await devchange()
assert.equal(a.fallbackFrom, 'Scarlett 2i2 USB', 'ambiguous return: still a fallback')
assert.equal(a.currentLabel, 'Scarlett 2i2 USB', 'a card still beats the room mic'); assert.equal(open(), 1); assert.equal(live(), 1)

// 14. a restart timer that is listing the cards must not override a start() the user made meanwhile
reset(); a = new AudioAnalyzer(); devices = [MIC, CARD]; gumImpl = byList; await a.start(undefined)
const realEnum = navigator.mediaDevices.enumerateDevices; let relEnum
streams.at(-1).t.onended(); const t14 = timers.shift()
navigator.mediaDevices.enumerateDevices = () => new Promise(r => { relEnum = () => r(devices) })
const run14 = t14(); await tick()
navigator.mediaDevices.enumerateDevices = realEnum
await a.start('m'); g9 = gum.length; relEnum(); await run14; await tick(); await tick()
assert.equal(gum.length, g9, 'stale restart timer opens nothing'); assert.equal(a.currentDeviceId, 'm'); assert.equal(a.currentLabel, 'MacBook Pro Microphone')
assert.equal(open(), 1); assert.equal(live(), 1)
// same for a devicechange that was listing the cards
await drop(); navigator.mediaDevices.enumerateDevices = () => new Promise(r => { relEnum = () => r(devices) })
devices = [MIC, CARD]; const dc14 = devchange(); await tick()
navigator.mediaDevices.enumerateDevices = realEnum
await a.start('m'); g9 = gum.length; relEnum(); await dc14; await tick()
assert.equal(gum.length, g9, 'stale devicechange opens nothing'); assert.equal(a.currentDeviceId, 'm')

// 15. the operator accepts the fallback input: warning gone, and the lost card coming back changes nothing
await drop(); timers.length = 0; a.acceptInput()
assert.equal(a.fallbackFrom, null, 'accepted: no warning'); assert.equal(a.isRunning, true); assert.equal(a.currentLabel, 'MacBook Pro Microphone')
assert.ok(warns.some(w => /input in use: "MacBook Pro Microphone" — accepted by the operator/.test(w)))
await twins(); a.acceptInput(); assert.equal(a.fallbackFrom, null)
devices = [MIC, A, B]; g9 = gum.length; await devchange(); await devchange()
assert.equal(gum.length, g9, 'accepted: the lost twin coming back is not taken'); assert.equal(a.currentDeviceId, 'b'); assert.equal(timers.length, 0, 'accepted: the pending retry is cancelled'); a.stop()
// 16. N12: the saved card is not plugged in at launch. The restore asks for its id anyway: the
// analyser falls back, says so (fallbackFrom not null, so the panel keeps the saved id) and takes it back
reset(); warns.length = 0; a = new AudioAnalyzer(); devices = [MIC]; gumImpl = byList
await a.start('c'); assert.equal(a.isRunning, true); assert.equal(a.currentLabel, 'MacBook Pro Microphone')
assert.equal(a.fallbackFrom, '', 'saved input missing at start: a fallback, not a new choice')
devices = [MIC, CARD]; await devchange()
assert.equal(a.currentDeviceId, 'c', 'the saved card plugged in later is taken'); assert.equal(a.fallbackFrom, null); a.stop()

// 17. on the room mic, a card is plugged in with nothing playing on it (or a loopback nobody routes to):
// listened to beside the mic, found silent, not taken; taken when it carries signal
reset(); warns.length = 0; timers.length = 0; a = new AudioAnalyzer(); devices = [MIC]; gumImpl = byList; await a.start(undefined)
const mic17 = streams.at(-1); devices = [MIC, CARD]; level = 0; g9 = gum.length
await devchange()
for (let i = 0; i < 6; i++) { const t = timers.shift(); assert.equal(t.ms, 100, 'listening, 100 ms at a time'); await t(); await tick() }
assert.equal(gum.length, g9 + 1, 'the card was opened beside the mic'); assert.equal(a.currentLabel, 'MacBook Pro Microphone', 'a silent card is not taken')
assert.equal(mic17.t.stopped, false, 'the working input is untouched'); assert.equal(live(), 1, 'the silent side stream is released')
assert.ok(warns.some(w => /"Scarlett 2i2 USB" is silent — staying on "MacBook Pro Microphone"/.test(w)))
assert.equal(timers.length, 1, 'one listen again later'); level = 0.5; await runProbe()
assert.equal(a.currentLabel, 'Scarlett 2i2 USB', 'signal on the card: taken'); assert.equal(open(), 1); assert.equal(live(), 1)
// the input the operator chose and lost is taken back silent or not
await drop(); timers.length = 0; level = 0; devices = [MIC, CARD]; await devchange()
assert.equal(a.currentLabel, 'Scarlett 2i2 USB', 'the chosen card comes back without a signal check'); assert.equal(a.fallbackFrom, null); level = 0.5

// 18. a switch by hand to an input that will not open: the error goes up, the input that was playing is back
reset(); warns.length = 0; a = new AudioAnalyzer(); devices = [MIC, CARD, dev('o', 'DJM-900NXS2')]; gumImpl = flaky; bad = new Set(); await a.start('c')
bad = new Set(['o']); await assert.rejects(a.start('o'), { name: 'NotReadableError' }); bad = new Set()
assert.equal(a.isRunning, true, 'failed switch: audio still running'); assert.equal(a.currentDeviceId, 'c'); assert.equal(a.currentLabel, 'Scarlett 2i2 USB')
assert.equal(a.fallbackFrom, null); assert.equal(open(), 1); assert.equal(live(), 1)
// nothing was playing: nothing to go back to, just the error
reset(); a = new AudioAnalyzer(); devices = [MIC, CARD]; gumImpl = flaky; bad = new Set(['c'])
await assert.rejects(a.start('c'), { name: 'NotReadableError' }); assert.equal(a.isRunning, false); bad = new Set()

// 19. getUserMedia that never answers (a hung driver): 8 s, then an error like any other —
// the recovery falls back instead of waiting on it all night
reset(); warns.length = 0; timers.length = 0; a = new AudioAnalyzer(); devices = [MIC, CARD]; gumImpl = byList; await a.start('c')
gumImpl = c => (c.audio.deviceId?.exact === 'c' ? new Promise(() => {}) : byList(c))
streams.at(-1).t.onended(); const restart19 = timers.shift()(); await tick()
const hang = timers.shift(); assert.equal(hang.ms, 8000, 'the open is timed'); hang(); await restart19; await tick()
assert.equal(a.isRunning, true, 'hung card: the recovery went on to another input'); assert.equal(a.currentLabel, 'MacBook Pro Microphone')
assert.equal(a.fallbackFrom, 'Scarlett 2i2 USB'); a.stop()
// from the panel it is an error, not a start that never ends
reset(); timers.length = 0; a = new AudioAnalyzer(); devices = [MIC, CARD]; gumImpl = () => new Promise(() => {})
const p19 = a.start('c'); await tick(); timers.shift()(); await assert.rejects(p19, { name: 'TimeoutError' }); assert.equal(open(), 0)
// no labels = the permission dialog may be up: that wait is not timed
reset(); timers.length = 0; a = new AudioAnalyzer(); devices = [dev('m', '')]; let rel19
gumImpl = () => new Promise(r => { rel19 = () => r(mkStream('MacBook Pro Microphone')) })
const q19 = a.start(undefined); await tick(); assert.equal(timers.length, 0, 'no timeout under the permission prompt'); rel19(); await q19
assert.equal(a.isRunning, true); a.stop()

// 20. manual and tap tempo need no input: with the graph down the beat keeps turning
reset(); a = new AudioAnalyzer(); a.setBpmMode('manual'); a.setManualBpm(120)
let beats20 = 0, last20 = 0, back20 = 0
for (let i = 0; i < 300; i++) { clock += 1000 / 60; const d = a.update(); if (d.beatDetected) beats20++; if (d.beatPhase < last20 - 0.5) back20++; last20 = d.beatPhase }
assert.ok(beats20 >= 9 && beats20 <= 11, `manual 120 BPM, no input, 5 s: 10 beats, got ${beats20}`); assert.equal(back20, beats20, 'the phase wraps once per beat')
assert.equal(a.update().bpm, 120)
// auto has nothing to run on: no beats invented
a.setBpmMode('auto'); beats20 = 0; for (let i = 0; i < 120; i++) { clock += 1000 / 60; if (a.update().beatDetected) beats20++ }
assert.equal(beats20, 0, 'auto with no input claims no beats')
// a MIDI clock that stops leaves ITS tempo to the phase, not the manual one
a.setBpmMode('midi'); a.setManualBpm(128)
for (let i = 0; i < 96; i++) { clock += 60000 / (140 * 24); a.midiClock.onByte(0xf8, clock) }
assert.ok(Math.abs(a.update().bpm - 140) < 1e-6); clock += 2000   // silence: the clock is gone
const ph0 = a.update().barPhase; let ph1; for (let i = 0; i < 30; i++) { clock += 60000 / 140 / 30; ph1 = a.update() }
assert.ok(Math.abs(((ph1.barPhase - ph0 + 1) % 1) - 0.25) < 0.01, 'one beat at 140 later the bar moved a quarter'); assert.equal(ph1.beatDetected, false, 'a stopped clock claims no beats')
assert.ok(Math.abs(ph1.bpm - 140) < 1e-6)

// 21. the noise gate against the one it replaced. Pink noise through a model of
// the AnalyserNode (Blackman, 2048-point FFT, 0.4 smoothing, -90..-10 dB bytes),
// a quiet input lifted with "Guadagno". `main` is the gate before the audit
// (spectrum average >= 0.015 after the gain), `dB` the audit's first try (gain
// taken off that average in dB: shut on every quiet input with gain above 1).
// The rule: where main opened on an input from -50 to -60 dBFS, this one opens.
{
  const { gateStep, NOISE_GATE } = await import(pathToFileURL(BUNDLE).href)
  const N = 2048, HALF = N / 2, SR = 48000, FPS = 60
  const win = Float64Array.from({ length: N }, (_, i) => 0.42 - 0.5 * Math.cos(2 * Math.PI * i / N) + 0.08 * Math.cos(4 * Math.PI * i / N))
  const re = new Float64Array(N), im = new Float64Array(N)
  const fft = x => {
    for (let i = 0; i < N; i++) { re[i] = x[i] * win[i]; im[i] = 0 }
    for (let i = 1, j = 0; i < N; i++) { let b = N >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { const t = re[i]; re[i] = re[j]; re[j] = t } }
    for (let len = 2; len <= N; len <<= 1) for (let i = 0; i < N; i += len) for (let k = 0; k < len / 2; k++) {
      const c = Math.cos(-2 * Math.PI * k / len), s = Math.sin(-2 * Math.PI * k / len), p = i + k, q = p + len / 2
      const tr = re[q] * c - im[q] * s, ti = re[q] * s + im[q] * c
      re[q] = re[p] - tr; im[q] = im[p] - ti; re[p] += tr; im[p] += ti
    }
  }
  const pink = dbfs => {   // Paul Kellet's filter on seeded white noise, scaled to the RMS asked for
    let seed = 7, b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, sq = 0
    const o = new Float64Array(SR * 2)
    for (let i = 0; i < o.length; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0; const w = seed / 2147483648 - 1
      b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852
      b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898
      o[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362; b6 = w * 0.115926; sq += o[i] * o[i]
    }
    const k = 10 ** (dbfs / 20) / Math.sqrt(sq / o.length)
    return o.map(v => v * k)
  }
  /** Share of the frames each gate is open on, after the smoothing has settled */
  const gates = (dbfs, gain) => {
    const pcm = dbfs === -Infinity ? new Float64Array(SR * 2) : pink(dbfs), sm = new Float64Array(HALF)
    let open = false, n = 0, main = 0, dB = 0, now = 0
    for (let f = 0; f * SR / FPS + N <= pcm.length; f++) {
      const x = pcm.subarray(Math.floor(f * SR / FPS), Math.floor(f * SR / FPS) + N).map(v => v * gain)
      fft(x)
      let sum = 0, count = 0, sq = 0
      for (let i = 0; i < HALF; i++) {
        sm[i] = 0.4 * sm[i] + 0.6 * Math.hypot(re[i], im[i]) / N
        const byte = Math.max(0, Math.min(255, Math.floor(255 * (20 * Math.log10(sm[i] || 1e-12) + 90) / 80)))
        const w = i < HALF / 4 ? 2 : 1; sum += byte / 255 * w; count += w
      }
      for (const v of x) sq += v * v
      const rawEnergy = sum / count
      open = gateStep(open, rawEnergy, Math.sqrt(sq / N), gain)
      if (f < 10) continue
      n++; if (rawEnergy >= NOISE_GATE) main++; if (rawEnergy - 20 * Math.log10(gain) / 80 >= NOISE_GATE) dB++; if (open) now++
    }
    return { main: main / n, dB: dB / n, now: now / n }
  }
  const pct = v => `${Math.round(v * 100)}%`.padStart(4)
  let lost = 0
  for (const dbfs of [-50, -55, -60]) for (const gain of [1, 2, 4, 10]) {
    const g = gates(dbfs, gain)
    console.log(`  gate, rosa ${dbfs} dBFS x${String(gain).padEnd(2)}: main ${pct(g.main)}  dB ${pct(g.dB)}  ora ${pct(g.now)}`)
    if (g.main > 0 && g.dB === 0) lost++
    // main flickering on its threshold counts as open: the hysteresis holds it
    assert.ok(g.now >= g.main, `${dbfs} dBFS x${gain}: main apriva sul ${pct(g.main)} dei frame, ora ${pct(g.now)}`)
    if (g.main === 1) assert.equal(g.now, 1, `${dbfs} dBFS x${gain}: aperto senza buchi`)
  }
  assert.ok(lost >= 6, 'il modello vede la regressione: il gate in dB chiudeva dove main apriva')
  // what stays out: nothing at all, and the hiss of a card with nothing plugged in — at any gain
  for (const [dbfs, gain] of [[-Infinity, 1], [-Infinity, 10], [-80, 1], [-70, 1], [-80, 10], [-70, 10]]) {
    assert.equal(gates(dbfs, gain).now, 0, `${dbfs} dBFS x${gain} resta chiuso`)
  }
  // and at gain 1 nothing opens that main kept shut
  for (const dbfs of [-50, -55, -60, -65]) { const g = gates(dbfs, 1); assert.ok(g.main > 0 || g.now === 0, `${dbfs} dBFS x1: chiuso come su main`) }
  // hysteresis: opens at the threshold, holds down to 70% of it
  assert.equal(gateStep(false, NOISE_GATE * 0.8, 0.01, 1), false); assert.equal(gateStep(true, NOISE_GATE * 0.8, 0.01, 1), true); assert.equal(gateStep(true, NOISE_GATE * 0.6, 0.01, 1), false)
  // gain at 0 is the operator muting the input: shut, and no division by zero
  assert.equal(gateStep(false, 0, 0, 0), false)
}

// 22. gate shut (channel muted, cable out) with the input open: the operator's tempo keeps
// turning as it does with no input at all; Auto has no tempo of its own and stays still
for (const [mode, bpm, min, max] of [['manual', 150, 24, 26], ['tap', 150, 24, 26], ['auto', 150, 0, 0]]) {
  reset(); level = 0; a = new AudioAnalyzer(); await a.start(undefined); a.setBpmMode(mode); a.setManualBpm(bpm)
  let beats = 0, still = true, wraps = 0, last = 0
  for (let i = 0; i < 600; i++) {
    clock += 1000 / 60; const d = a.update()
    if (d.beatDetected) beats++
    if (d.barPhase !== 0) still = false
    if (d.barPhase < last) wraps++
    last = d.barPhase
  }
  assert.ok(beats >= min && beats <= max, `${mode}, ingresso muto per 10 s: ${beats} battiti, attesi ${min}-${max}`)
  assert.equal(still, mode === 'auto', `${mode}, ingresso muto: fase ${still ? 'ferma' : 'in moto'}`)
  if (mode !== 'auto') assert.equal(wraps, 6, 'una battuta ogni quattro battiti')
  a.stop()
}
level = 0.5

// 23. a MIDI clock that never sent Start: its tempo, but not its beat, once the input is analysed.
// Muted input, so the grid free-runs from where it is: any jump would be the clock's phase
reset(); level = 0; a = new AudioAnalyzer(); await a.start(undefined); a.setBpmMode('midi')
const tick23 = 60000 / (140 * 24), ticks23 = n => { let d; for (let i = 0; i < n; i++) { clock += tick23; a.midiClock.onByte(0xf8, clock); d = a.update() } return d }
ticks23(24)
let prev23 = a.data.barPhase, d23
for (let i = 0; i < 96; i++) {
  d23 = ticks23(1)
  assert.ok(Math.abs(((d23.barPhase - prev23 + 1) % 1) - 1 / 96) < 1e-3, 'la griglia del tracker non viene sovrascritta')
  prev23 = d23.barPhase
}
assert.ok(Math.abs(d23.bpm - 140) < 0.5); assert.equal(a.midiClock.read(clock).beatDetected, false, 'nessun battito del clock tenuto in sospeso')
assert.ok(Math.abs(a.midiClock.read(clock).barPhase - d23.barPhase) > 0.001, 'il caso distingue le due fasi')
a.midiClock.onByte(0xfa, clock); d23 = ticks23(7)
assert.ok(Math.abs(d23.barPhase - 6 / 96) < 1e-6, 'dopo Start la fase e\' quella del clock')
// no input: the clock is all there is, positioned or not
a.stop(); a.midiClock.reset(); d23 = ticks23(31)
assert.ok(Math.abs(d23.barPhase - 30 / 96) < 1e-6, 'senza ingresso audio la fase resta quella del clock'); level = 0.5

// 24. tap: four hits, a pause to listen, four more. The pause is not an interval of the tempo
reset(); a = new AudioAnalyzer(); a.setBpmMode('tap')
const taps = []; for (let i = 0; i < 8; i++) { clock += i === 4 ? 1500 : 400; taps.push(a.tap()) }
assert.deepEqual(taps, [0, 150, 150, 150, 0, 150, 150, 150]); assert.ok(Math.abs(a.getManualBpm() - 150) < 1e-6)
clock += 5000; a.tap(); clock += 1000; assert.equal(a.tap(), 60, 'il minimo, 60 BPM, si batte ancora')
// with nothing to lock onto (no input, or the gate shut) the grid goes where the hits fall, on
// the tempo hit with its decimals: whatever the phase it starts from, one beat a hit, on the hit
for (const muted of [false, true]) for (const head of [0, 0.3, 0.5, 0.8]) {
  reset(); level = 0; a = new AudioAnalyzer(); if (muted) await a.start(undefined)
  a.setBpmMode('tap'); a.setManualBpm(140.4)
  const per = 60000 / 140.4, t0 = clock + 2000, hits = []
  a.data.barPhase = head / 4; a.tracker.phase = head
  let next = 0, sum = 0
  while (next < 24) {
    clock += 1000 / 60
    while (next < 24 && t0 + next * per <= clock) { const c = clock; clock = t0 + next * per; a.tap(); clock = c; next++ }
    if (a.update().beatDetected && next >= 3) { const x = (clock - t0) / per; hits.push(x); sum += Math.abs(x - Math.round(x)) * per }
  }
  const where = `${muted ? 'gate chiuso' : 'senza ingresso'}, fase di partenza ${head}`
  assert.ok(sum / hits.length < 17, `${where}: battiti a ${(sum / hits.length).toFixed(0)} ms dai tocchi`)
  assert.ok(Math.abs(hits.length - 21) <= 1, `${where}: ${hits.length} battiti su 21 tocchi`)
  assert.ok(Math.abs(a.getManualBpm() - 140.4) < 0.01, 'il tempo battuto tiene i decimali')
  a.stop()
}
level = 0.5
// x1/2 and x2: decimals kept, and out of 60-300 nothing changes (half of 110 used to become 60)
a = new AudioAnalyzer(); a.setManualBpm(143)
assert.equal(a.scaleBpm(0.5), true); assert.equal(a.getManualBpm(), 71.5); assert.equal(a.getBpmMode(), 'manual'); a.scaleBpm(2); assert.equal(a.getManualBpm(), 143)
a.setBpmMode('tap'); a.setManualBpm(110); assert.equal(a.scaleBpm(0.5), false); assert.equal(a.getManualBpm(), 110); assert.equal(a.getBpmMode(), 'tap', 'fuori scala: resta tutto com\'era')
a.setManualBpm(160); assert.equal(a.scaleBpm(2), false); assert.equal(a.getManualBpm(), 160)
a.setManualBpm(119.8); assert.equal(a.scaleBpm(0.5), true, 'la metà di un 120 rilevato a 119,8 è 60'); assert.equal(a.getManualBpm(), 60)
// from the phone, with the finger's own time: the last packet 80 ms late no longer makes 128 a 121,
// a hit overtaken by the next is dropped, and another clock (Space, a second phone) starts a new count
reset(); a = new AudioAnalyzer(); a.setBpmMode('tap')
const at = [0, 1, 2, 3].map(i => 9e6 + i * 468.75)
for (const t of at) { clock += t === at[3] ? 548 : 468; a.tap(t) }
assert.ok(Math.abs(a.getManualBpm() - 128) < 1e-6); assert.equal(a.tap(at[2]), 0); assert.ok(Math.abs(a.getManualBpm() - 128) < 1e-6)
assert.equal(a.tap(), 0); clock += 400; assert.equal(a.tap(), 150)

// 25. the card drops with Auto locked on 150.4: the tempo survives the automatic restart (it used
// to fall on the manual 128 for the 5.5 s the estimate takes), and only that one
const locked = async () => {
  reset(); a = new AudioAnalyzer(); devices = [MIC, CARD]; gumImpl = byList; await a.start('c'); a.update()
  a.tracker.acfBpm = a.tracker.heldBpm = 150.4; a.tracker.acfConfidence = 0.9
}
const near150 = m => assert.ok(Math.abs(a.update().bpm - 150.4) < 1e-6, `${m}: ${a.getData().bpm}`)
await locked(); near150('agganciato')
streams.at(-1).t.onended(); await timers.shift()(); await tick(); near150('dopo la caduta della scheda')
assert.equal(a.tracker.acfConfidence, 0, 'le prove della stima ripartono comunque')
streams.at(-1).t.onended(); gumImpl = async () => { throw err('NotReadableError') }
await timers.shift()(); await tick(); gumImpl = byList; assert.equal(a.isRunning, false)
await timers.shift()(); await tick(); assert.equal(a.isRunning, true); near150('dopo un tentativo fallito e una seconda caduta')
await a.start('c'); assert.equal(a.update().bpm, 128, 'start() dell\'operatore riparte da capo')
// "Rileva di nuovo": the tracker forgets too (the number and the grid are its own), with no hole in the
// tempo; a jump in a file is other music, and not even the tempo is kept
await locked(); near150('prima di Rileva di nuovo'); a.tracker.gridPos = 900; a.resetBpm(); near150('dopo Rileva di nuovo')
assert.ok(a.tracker.acfConfidence === 0 && a.tracker.gridPos < 10, 'la finestra della stima riparte')
a.mediaEl = { currentTime: 0, duration: 100, pause() {} }; a.seek(5); assert.equal(a.update().bpm, 128, 'dopo un salto nel file il tempo riparte da capo'); a.stop()
// in Manual the number is the operator's, not an estimate to carry over
await locked(); a.setBpmMode('manual'); a.setManualBpm(100); a.update()
streams.at(-1).t.onended(); await timers.shift()(); await tick()
a.setBpmMode('auto'); a.setManualBpm(128); assert.equal(a.update().bpm, 128, 'il tempo manuale non passa per stimato')
a.stop()

// 26. the whole class on real samples (scripts/stub-analyser.mjs): what the gate and the hits make of a mix
const listen = async (pcm, sr, gain = 1) => {
  reset(); const st = { pos: 0, gain }; globalThis.AudioContext = audioContextOn(pcm, sr, st)
  a = new AudioAnalyzer(); a.setInputGain(gain); await a.start('x')
  let frames = 0, open = 0, kicks = 0, prev = 0
  for (let f = 0; f * sr / 60 < pcm.length; f++) {
    clock += 1000 / 60; st.pos = Math.floor(f * sr / 60); const d = a.update()
    if (f < 60) { prev = d.bassHit; continue }
    frames++; if (d.energyRaw > 0) open++
    if (d.bassHit > 0.84 && prev <= 0.84) kicks++
    prev = d.bassHit
  }
  const key = a.getData().key
  a.stop(); globalThis.AudioContext = AC
  return { open: open / frames, kicks, key }
}
// a low-pass closed on a track at full level, a sub on its own: loud, in a dozen bins out of 1024
for (const sr of [48000, 96000]) for (const hz of [150, 250]) {
  const r = await listen(lowpass(setLevel(track(sr, 3, 140), -15), sr, hz), sr)
  assert.equal(r.open, 1, `passa-basso a ${hz} Hz, ${sr} Hz: gate aperto sul ${Math.round(r.open * 100)}% dei frame`)
}
const sub26 = db => setLevel(Float64Array.from({ length: 48000 * 3 }, (_, i) => Math.sin(2 * Math.PI * 50 * i / 48000)), db)
assert.equal((await listen(sub26(-20), 48000)).open, 1, 'sub da solo a -20 dBFS: e\' musica')
assert.equal((await listen(sub26(-43), 48000)).open, 0, 'ronzio a -43 dBFS: resta chiuso')
// a DC offset is not sound: neither the hiss floor nor the loud branch may hear it
const hiss26 = setLevel(noise(48000 * 3), -70)
for (const [dc, gain] of [[0.00316, 10], [0.05, 1]]) assert.equal((await listen(hiss26.map(v => v + dc), 48000, gain)).open, 0, `continua ${dc} con guadagno ${gain}: gate chiuso`)
// kick over a held bassline: the hits used to miss nearly all of them (0 of 23 here)
for (const sr of [44100, 48000, 96000]) {
  const r = await listen(setLevel(track(sr, 11, 140, { bass: 0.12 }), -15), sr)
  assert.ok(r.kicks >= 19 && r.kicks <= 27, `cassa su basso tenuto a ${sr} Hz: ${r.kicks} colpi su 23`)
}
assert.equal((await listen(setLevel(track(48000, 11, 140, { kick: 0 }), -15), 48000)).kicks, 0, 'basso tenuto senza cassa: nessun colpo')
{ const { kicks } = await listen(setLevel(noise(48000 * 11), -15), 48000); assert.ok(kicks <= 4, `solo rumore: ${kicks} colpi in 10 s`) }
// the key at 96 kHz: a bin twice as wide put nearly everything on F#, A#m or E. Same chords, same answer as at 48
const chords27 = (sr, tonic) => setLevel(Float64Array.from({ length: sr * 8 }, (_, i) => {
  const t = i / sr, chord = [[0, 4, 7], [5, 9, 12], [9, 12, 16], [7, 11, 14]][Math.floor(t / 2) % 4]
  const note = (semi, amp) => { let v = 0; for (let h = 1; h <= 5; h++) v += amp / h * Math.sin(2 * Math.PI * 440 * 2 ** ((48 + tonic + semi - 69) / 12) * h * t); return v }
  return note(chord[0] - 12, 1) + chord.reduce((v, semi) => v + note(semi, 0.5), 0)
}), -15)
for (const tonic of [2, 6, 7]) {
  const [lo, hi] = [(await listen(chords27(48000, tonic), 48000)).key, (await listen(chords27(96000, tonic), 96000)).key]
  assert.deepEqual([hi.tonic, hi.mode], [lo.tonic, lo.mode], `tonalita' a 96 kHz diversa da quella a 48 (tonica ${tonic})`)
}

// 28. a choice that fails goes back to the input that played, also when another choice was still opening
const flaky28 = async c => { const id = c.audio.deviceId?.exact; if (id === 'busy') throw err('NotReadableError'); return byList(c) }
const onCard = async () => { reset(); a = new AudioAnalyzer(); devices = [MIC, CARD, dev('busy', 'Occupata')]; gumImpl = flaky28; await a.start('c') }
await onCard()
const slow28 = a.start('m')   // the first switch is still opening when the second is made
await assert.rejects(a.start('busy'), { name: 'NotReadableError' }); await slow28; await tick()
assert.equal(a.getStatus(), 'running'); assert.equal(a.currentDeviceId, 'c', 'due cambi rapidi: si torna alla scheda che suonava')
assert.equal(open(), 1); assert.equal(live(), 1); assert.equal(a.lastGood, null)
// Stop is final: a failure after it does not bring anything back
await onCard(); a.stop(); await assert.rejects(a.start('busy')); assert.equal(a.getStatus(), 'stopped', 'dopo Stop non si torna a niente')
// a file that cannot be read, left on the panel by mistake: the live input comes back
globalThis.URL.createObjectURL = () => 'blob:x'; globalThis.URL.revokeObjectURL = () => {}
globalThis.Audio = class { pause() {} play() { return Promise.resolve() } set onerror(f) { if (f) queueMicrotask(f) } }
await onCard(); await assert.rejects(a.startFile({ name: 'foto.pdf' }), /foto\.pdf/)
assert.equal(a.getStatus(), 'running'); assert.equal(a.getSourceKind(), 'device'); assert.equal(a.currentDeviceId, 'c', 'file illeggibile: torna l\'ingresso di prima')
assert.equal(open(), 1); assert.equal(live(), 1)
// on a fallback, the lost card is still wanted after the round trip
await drop(); await assert.rejects(a.startFile({ name: 'foto.pdf' })); assert.equal(a.fallbackFrom, 'Scarlett 2i2 USB', 'la scheda persa resta attesa')
a.stop(); await assert.rejects(a.startFile({ name: 'foto.pdf' })); assert.equal(a.getStatus(), 'stopped')

// 29. whose tempo is it: the operator's number must not reach the track-change detector as a reading
reset(); a = new AudioAnalyzer(); assert.equal(a.tempoIsMeasured(), true)
for (const m of ['manual', 'tap', 'midi', 'prodjlink']) { a.setBpmMode(m); assert.equal(a.tempoIsMeasured(), false, `${m} senza clock`) }
a.setBpmMode('midi'); for (let i = 0; i < 48; i++) { clock += 60000 / (140 * 24); a.midiClock.onByte(0xf8, clock) }
assert.equal(a.tempoIsMeasured(), true, 'clock MIDI in arrivo')

// 30. useAudioRestore (the real hook, React and toasts stubbed): it saves what changes in the
// analyser with no Audio panel mounted — the phone, the wizard, the tap key in Live
const HOOK = join(dirname(BUNDLE), 'hook.mjs')
await build({ entryPoints: ['src/renderer/useAudioRestore.ts'], bundle: true, format: 'esm', outfile: HOOK, logLevel: 'error',
  plugins: [{ name: 'no-ui', setup(b) {
    b.onResolve({ filter: /^react$|\/Toasts$/ }, x => ({ path: x.path, namespace: 'stub' }))
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const useEffect = f => globalThis.effect(f), useRef = c => ({ current: c }), pushToast = m => globalThis.toasts.push(m)' }))
  } }] })
const { useAudioRestore } = await import(pathToFileURL(HOOK).href)
let store = {}, polls = [], unmount
globalThis.localStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v }, removeItem: k => { delete store[k] } }
globalThis.toasts = []
globalThis.effect = f => { unmount = f() }
globalThis.setInterval = fn => { polls.push(fn); return polls.length }
globalThis.clearInterval = id => { if (id) polls[id - 1] = () => {} }
const saved = () => JSON.parse(store['djtographikz-audio'] ?? '{}')
const save = v => { store['djtographikz-audio'] = JSON.stringify(v) }
const poll = () => { for (const f of polls) f() }
const mount = async (an, epoch = 0) => { unmount?.(); useAudioRestore({ audioAnalyzer: an }, epoch); await tick(5) }
const boot = async (s, list = [MIC, CARD]) => {   // the app opens with `s` in the store
  unmount?.(); unmount = undefined; reset(); polls = []; toasts.length = 0; a = new AudioAnalyzer()
  devices = list; gumImpl = byList; store = {}; if (s) save(s)
  await mount(a)
}
// first launch: the input is saved from the analyser, and the next launch starts on it
await boot(null); await a.start('c'); poll()
assert.equal(saved().deviceId, 'c', 'primo avvio: ingresso salvato senza pannello'); assert.equal(saved().running, true)
await boot(saved()); assert.equal(a.isRunning, true, 'al riavvio riparte'); assert.equal(a.currentDeviceId, 'c')
// phone / tap in Live
a.setBpmMode('manual'); a.setManualBpm(150); a.setSensitivity(0.8); a.setInputGain(3); poll()
assert.deepEqual([saved().bpmMode, saved().manualBpm, saved().sensitivity, saved().inputGain], ['manual', 150, 0.8, 3])
await boot(saved()); assert.deepEqual([a.getBpmMode(), a.getManualBpm()], ['manual', 150], 'il BPM a mano torna al riavvio')
// only what changed is written: a choice made in the menu with the audio off stays
a.stop(); poll(); assert.equal(saved().running, false)
save({ ...saved(), deviceId: 'm' }); a.setSensitivity(0.2); poll()
assert.equal(saved().deviceId, 'm', 'la scelta fatta ad audio fermo non viene riscritta')
// a fallback is not the choice, and a drop is not a Stop
await boot({ deviceId: 'c', running: true }); devices = [MIC]
streams.at(-1).t.onended(); poll(); assert.equal(saved().running, true, 'scheda caduta: non e\' uno Stop')
await timers.find(t => t.ms === 1000)(); await tick(); poll()
assert.equal(a.currentLabel, MIC.label); assert.equal(saved().deviceId, 'c', 'il ripiego non viene salvato come scelta')
// nothing is written while the restore is still opening the input
let opened26; reset(); polls = []; unmount(); a = new AudioAnalyzer(); devices = [MIC, CARD]; save({ deviceId: 'c', running: true, bpmMode: 'tap' })
gumImpl = () => new Promise(r => { opened26 = () => r(mkStream('Scarlett 2i2 USB')) })
await mount(a); poll(); assert.deepEqual(saved(), { deviceId: 'c', running: true, bpmMode: 'tap' })
opened26(); await tick(5); poll(); assert.equal(saved().running, true); assert.equal(saved().bpmMode, 'tap')
// 31. the restore at launch fails: it goes on trying, like a card that drops during the night
await boot({ deviceId: 'c', running: true }, [])   // no input at all yet
assert.equal(a.getStatus(), 'reconnecting'); assert.equal(toasts.length, 1, 'l\'errore si dice comunque')
devices = [CARD]; await devchange()
assert.equal(a.getStatus(), 'running', 'scheda accesa dopo l\'avvio: ripresa'); assert.equal(a.currentLabel, CARD.label); assert.equal(a.fallbackFrom, null)
const busy27 = async () => { throw err('NotReadableError') }
unmount(); reset(); polls = []; a = new AudioAnalyzer(); devices = [CARD]; gumImpl = busy27; save({ deviceId: 'c', running: true })
await mount(a); assert.equal(a.getStatus(), 'reconnecting', 'scheda occupata all\'avvio')
gumImpl = byList; await devchange(); assert.equal(a.getStatus(), 'running', 'scheda liberata: ripresa')
unmount(); reset(); polls = []; a = new AudioAnalyzer(); devices = [CARD]; gumImpl = async () => { throw err('NotAllowedError') }
await mount(a); assert.equal(a.getStatus(), 'stopped', 'permesso negato: non si insiste'); assert.ok(a.lastError)
// 32. a venue profile on the same card: started if the audio is off, accepted if it was the fallback
const CARD2 = dev('d', 'Behringer UMC202HD')
await boot({ deviceId: 'c', running: true }); a.stop(); save({ deviceId: 'c', running: true })
await mount(a, 1); assert.equal(a.isRunning, true, 'Posto sulla stessa scheda ad audio fermo: parte')
devices = [MIC, CARD2]; streams.at(-1).t.onended(); await timers.find(t => t.ms === 1000)(); await tick()
assert.equal(a.currentDeviceId, 'd'); assert.equal(a.fallbackFrom, CARD.label)
save({ deviceId: 'd', running: true }); await mount(a, 2)
assert.equal(a.fallbackFrom, null, 'il Posto usa la scheda di ripiego: e\' quella scelta')
devices = [MIC, CARD, CARD2]; await devchange(); assert.equal(a.currentDeviceId, 'd', 'la scheda di prima torna: si resta su quella del Posto')
// 32b. a venue profile loaded while a file plays: its input opens when the file ends or is stopped
for (const end of [an => an.stop(), an => { an.mediaEl.loop = false; an.mediaEl.currentTime = 10 }]) {
  await boot({ deviceId: 'm', running: true })
  const file = (name = 'mio.mp3') => { a.halt(); a.userStopped = false; a.sourceKind = 'file'; a.fileName = name; a.running = true; a.mediaEl = { loop: true, currentTime: 9.99, duration: 10, paused: false, pause() {} } }
  file(); save({ deviceId: 'c', running: true }); await mount(a, 1); poll(); await tick(5)
  assert.equal(a.getSourceKind(), 'file', 'finche\' suona, o gira in tondo, non si tocca')
  end(a); poll(); await tick(5)
  assert.deepEqual([a.isRunning, a.currentDeviceId], [true, 'c'], 'finito il file: ingresso del Posto')
  a.stop(); poll(); await tick(5); assert.equal(a.isRunning, false, 'una volta sola: lo Stop dopo ferma davvero')
  file(); await mount(a, 2); await a.start('m'); poll(); await tick(5); assert.equal(a.currentDeviceId, 'm', 'un altro ingresso scelto a mano vince')
  file(); save({ deviceId: 'c', running: false }); await mount(a, 3); a.stop(); poll(); await tick(5); assert.equal(a.isRunning, false, 'Posto con l\'audio spento')
  file('Brano dimostrativo.wav'); save({ deviceId: 'c', running: true }); await mount(a, 4); poll(); a.stop(); poll(); await tick(5); assert.equal(a.isRunning, false, 'il brano demo apre da se\'')
  a.stop(); file(); save({ deviceId: 'c', running: true }); await mount(a, 7); poll(); file('Brano dimostrativo.wav'); poll(); await tick(5)
  assert.equal(a.getSourceKind(), 'file', 'Posto caricato prima del brano demo: la demo suona fino in fondo'); a.stop(); poll(); await tick(5)
  assert.deepEqual([a.isRunning, a.currentDeviceId], [true, 'c'], 'poi si apre l\'ingresso del Posto')
  // a file dropped over it by mistake: nothing plays and nobody chose another input
  for (const [n, name] of [[5, 'mio.mp3'], [6, 'Brano dimostrativo.wav']]) {
    file(name); save({ deviceId: 'c', running: true }); await mount(a, n); poll(); await assert.rejects(a.startFile({ name: 'foto.pdf' })); poll(); await tick(5)
    assert.deepEqual([a.isRunning, a.currentDeviceId], [true, 'c'], `${name}, poi un file illeggibile: ingresso del Posto`)
  }
}
// 33. the card comes back at launch on another USB port, with a new id: found by its saved name
await boot(null); await a.start('c'); poll(); assert.equal(saved().label, CARD.label, 'il nome si salva con l\'id')
const moved = dev('c9', CARD.label), chosen = saved()
await boot(chosen, [MIC, CARD2, moved])
assert.equal(a.currentDeviceId, 'c9', 'la scheda scelta, non la prima esterna'); assert.equal(a.fallbackFrom, null, 'nessun avviso')
poll(); assert.equal(saved().deviceId, 'c9', 'il nuovo id e\' quello salvato')
await boot(chosen, [MIC]); assert.equal(a.fallbackFrom, CARD.label, 'scollegata all\'avvio: l\'avviso la nomina')
devices = [MIC, CARD2, moved]; await devchange(); assert.equal(a.currentDeviceId, 'c9', 'collegata dopo, con un id nuovo: ripresa'); assert.equal(a.fallbackFrom, null)
// two cards with that name are a guess; a store without the name works as before
await boot(chosen, [MIC, moved, dev('c8', CARD.label)]); assert.equal(a.fallbackFrom, CARD.label)
await boot({ deviceId: 'c', running: true }, [MIC, moved]); assert.equal(a.currentDeviceId, 'c9'); assert.equal(a.fallbackFrom, '')
a.stop(); unmount()
// 34. whoever records follows the input: drop, fallback, swap back without a restart, Stop
reset(); a = new AudioAnalyzer(); devices = [MIC, CARD]; gumImpl = byList
let heard = []; const offRec = a.onRecordStream(() => heard.push(a.recordStream()?.t.label ?? null))
assert.equal(a.recordStream(), null)
await a.start('c'); assert.equal(heard.at(-1), CARD.label)
devices = [MIC]; streams.at(-1).t.onended(); heard = []; await timers.find(t => t.ms === 1000)(); await tick()
assert.deepEqual(heard, [null, MIC.label], 'silenzio, poi il ripiego')
devices = [MIC, CARD]; await devchange(); await tick()
assert.equal(heard.at(-1), CARD.label, 'scambio a caldo'); assert.equal(a.recordStream(), a.stream)
a.stop(); assert.equal(heard.at(-1), null); assert.equal(a.recordStream(), null)
offRec(); const h34 = heard.length; await a.start('c'); assert.equal(heard.length, h34); a.stop()
console.log('audio recovery ok')

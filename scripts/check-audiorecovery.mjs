// AudioAnalyzer recovery with stubbed browser APIs: Stop is final, no concurrent-start leaks,
// permission denied is not retried, devicechange does not storm (src/engine/audio/AudioAnalyzer.ts)
import { build } from 'esbuild'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
await build({ entryPoints: ['src/engine/audio/AudioAnalyzer.ts'], bundle: true, format: 'esm', outfile: '/tmp/djg-aa.mjs', logLevel: 'error',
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
  createAnalyser() { return { ...mkNode(), frequencyBinCount: 1024, fftSize: 2048, getFloatTimeDomainData: b => b.fill(level),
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
const { AudioAnalyzer } = await import(pathToFileURL('/tmp/djg-aa.mjs').href)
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
a.stop(); assert.equal(a.getStatus(), 'stopped'); timers.length = 0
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
assert.equal(a.update().bpm, 140); clock += 2000   // silence: the clock is gone
const ph0 = a.update().barPhase; let ph1; for (let i = 0; i < 30; i++) { clock += 60000 / 140 / 30; ph1 = a.update() }
assert.ok(Math.abs(((ph1.barPhase - ph0 + 1) % 1) - 0.25) < 0.01, 'one beat at 140 later the bar moved a quarter'); assert.equal(ph1.beatDetected, false, 'a stopped clock claims no beats')
assert.equal(ph1.bpm, 140)
console.log('audio recovery ok')

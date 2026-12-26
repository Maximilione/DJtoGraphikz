#!/usr/bin/env node
/**
 * The demo track: a valid file, the same every time, made without holding the
 * window up — and one the Auto VJ really follows. It is written to disk and
 * replayed through check-phases.mjs (no ffmpeg): break, build, drop and peak
 * on time, one drop only, 150 BPM. If the phases do not fire, this FAILS.
 *     node scripts/check-demotrack.mjs
 */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { build } from 'esbuild'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const bundle = await build({ entryPoints: [join(REPO, 'src/renderer/demoTrack.ts')], bundle: true, format: 'esm', write: false, platform: 'neutral' })
const { renderDemo, toWav, DEMO_BARS, DEMO_BPM, DEMO_CUES } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'))
const SR = 44100

// ---- the samples ----
// longest: the stretch between two pauses, in ms
let since = 0, longest = 0
const realTimeout = globalThis.setTimeout
globalThis.setTimeout = (fn, ms, ...a) => {
  longest = Math.max(longest, performance.now() - since)
  return realTimeout(() => { since = performance.now(); fn(...a) }, ms)
}
const make = async () => {
  since = performance.now(); longest = 0
  const pcm = await renderDemo(SR), wav = await toWav(pcm, SR)
  return { pcm, wav, longest: Math.max(longest, performance.now() - since) }
}
const runs = [await make(), await make(), await make()]
// the best of them: another process taking the CPU is not ours to answer for. On a
// slow CI runner three are not enough; a stretch that never pauses is long in all of them
const best = () => Math.min(...runs.map(r => r.longest))
while (best() >= 8 && runs.length < 15) runs.push(await make())
globalThis.setTimeout = realTimeout
const { pcm, wav } = runs[0]
const bars = DEMO_BARS.groove + DEMO_BARS.break + DEMO_BARS.build + DEMO_BARS.peak
assert.equal(pcm.length, bars * 4 * 60 / DEMO_BPM * SR, 'battute intere')
assert.ok(Math.abs(DEMO_CUES.end - pcm.length / SR) < 1e-9)
let top = 0
for (const v of pcm) { assert.ok(Number.isFinite(v)); top = Math.max(top, Math.abs(v)) }
const dB = 20 * Math.log10(top)
assert.ok(Math.abs(dB + 3) < 0.01, `picco ${dB.toFixed(2)} dBFS`)
assert.ok(Math.abs(pcm[pcm.length - 1]) < 0.001, 'finisce in dissolvenza')
const b = Buffer.from(wav)
assert.deepEqual([b.toString('latin1', 0, 4), b.readUInt32LE(4), b.toString('latin1', 8, 16), b.readUInt16LE(20), b.readUInt16LE(22), b.readUInt32LE(24), b.readUInt32LE(28), b.readUInt16LE(32), b.readUInt16LE(34), b.toString('latin1', 36, 40), b.readUInt32LE(40)],
  ['RIFF', b.length - 8, 'WAVEfmt ', 1, 1, SR, SR * 2, 2, 16, 'data', b.length - 44])
assert.equal(b.length, 44 + pcm.length * 2)
for (const r of runs) assert.ok(b.equals(Buffer.from(r.wav)), 'sempre gli stessi byte')
const held = best()
assert.ok(held < 8, `la finestra resta ferma ${held.toFixed(1)} ms`)
console.log(`OK: ${DEMO_CUES.end} s, ${bars} battute, picco ${dB.toFixed(1)} dBFS, blocco piu' lungo ${held.toFixed(1)} ms`)

// ---- one play, then everything as it was: a fake analyser and its clock ----
const stubs = { react: 'export const useEffect = 0, useMemo = 0, useRef = 0, useState = 0', Toasts: 'export const pushToast = (...a) => globalThis.toasts.push(a[0])' }
const hook = await build({
  entryPoints: [join(REPO, 'src/renderer/useDemoTrack.ts')], bundle: true, format: 'esm', write: false, platform: 'neutral',
  plugins: [{ name: 'stub', setup(b) {
    b.onResolve({ filter: /^react$|\/Toasts$/ }, a => ({ path: a.path.split('/').pop(), namespace: 'stub' }))
    b.onLoad({ filter: /.*/, namespace: 'stub' }, a => ({ contents: stubs[a.path] }))
  } }],
})
globalThis.toasts = []
// the room's own list of inputs, for a venue profile
Object.defineProperty(globalThis, 'navigator', { value: { mediaDevices: { enumerateDevices: async () => ['usb:Scheda', 'club:Mixer del club'].map(d => ({ kind: 'audioinput', deviceId: d.split(':')[0], label: d.split(':')[1] })) } } })
globalThis.localStorage = { setItem() {}, removeItem() {} }
const { demoRun } = await import('data:text/javascript;base64,' + Buffer.from(hook.outputFiles[0].text).toString('base64'))
const SAVED = { deviceId: 'mixer', label: 'Mixer' }
function rig({ input = null, fallbackFrom = null, stopped = !input, opening = undefined, saved = SAVED } = {}) {
  localStorage.getItem = () => JSON.stringify(saved)
  const log = []
  let file = '', touches = 0
  const a = {
    choices: 0, generation: 0, currentDeviceId: input ?? opening, currentLabel: 'Default - Scheda', fallbackFrom, isRunning: !!input, time: 0, loop: true,
    isUserStopped: () => stopped, getSourceKind: () => file ? 'file' : 'device', getFileName: () => file,
    getCurrentTime: () => a.time, getDuration: () => file ? 48 : 0, setLooping: on => { a.loop = on },
    stop() { a.choices++; stopped = true; file = ''; a.isRunning = false; log.push('fermo') },
    async restore(id, label) { a.isRunning = true; log.push(`ingresso ${id} (${label})`) },
    async start() { a.isRunning = true; log.push('ingresso predefinito') },
    play(name) { a.choices++; stopped = false; file = name; a.isRunning = true; a.time = 0 },
  }
  const vj = { on: false, set(on) { touches++; vj.on = on; log.push(on ? 'VJ acceso' : 'VJ spento') } }
  const r = { log, a, vj, allowed: true, playing: [], load: async f => a.play(f.name) }
  r.demo = demoRun(a, { allowed: () => r.allowed, setVJ: vj.set, vjTouches: () => touches, onPlaying: on => r.playing.push(on) })
  return r
}
{
  let r = rig({ input: 'usb' })
  await Promise.all([r.demo.start(r.load), r.demo.start(r.load)])   // the second tap is ignored
  assert.deepEqual([r.log, r.playing, r.a.loop], [['VJ acceso'], [true], false])
  r.a.time = 47.8; r.demo.tick()
  assert.equal(r.playing.length, 1, 'suona fino in fondo')
  r.a.time = 48; r.demo.tick(); r.demo.tick()
  assert.deepEqual([r.log, r.playing], [['VJ acceso', 'VJ spento', 'fermo', 'ingresso usb (Scheda)'], [true, false]], 'un giro solo, poi l\'ingresso di prima')

  r = rig(); await r.demo.start(r.load); r.demo.stop()
  assert.deepEqual(r.log, ['VJ acceso', 'VJ spento', 'fermo'], 'senza ingresso prima resta fermo')

  r = rig({ input: 'webcam', fallbackFrom: 'Mixer' }); await r.demo.start(r.load); r.demo.stop()
  assert.equal(r.log.at(-1), 'ingresso mixer (Mixer)', 'da un ripiego torna l\'ingresso scelto')

  // an input still opening is not "no input": a slow card, or the launch still listing the inputs
  for (const opts of [{ stopped: false }, { saved: { ...SAVED, running: true } }]) {
    r = rig(opts); await r.demo.start(r.load); r.demo.stop()
    assert.equal(r.log.at(-1), 'ingresso mixer (Mixer)', 'l\'ingresso che si stava aprendo torna')
  }
  r = rig({ stopped: false, opening: 'usb', saved: {} }); await r.demo.start(r.load); r.demo.stop()
  assert.match(r.log.at(-1), /^ingresso usb/, 'aperto per la prima volta, non ancora salvato')

  // a venue profile loaded during the track: its input is opened at the end, not the one before
  const CLUB = { deviceId: 'club', label: 'Mixer del club', running: true }
  const load = (r, audio, later = {}) => {
    localStorage.getItem = () => JSON.stringify(audio); r.demo.roomLoaded()
    localStorage.getItem = () => JSON.stringify({ ...audio, ...later })   // what the saver writes while the file plays
  }
  const settle = () => new Promise(r => setTimeout(r, 5))
  for (const end of [r => r.demo.stop(), r => { r.a.time = 48; r.demo.tick() }]) for (const input of ['usb', null]) {
    r = rig({ input }); await r.demo.start(r.load); load(r, CLUB); end(r); await settle()
    assert.deepEqual(r.log, ['VJ acceso', 'VJ spento', 'fermo', 'ingresso club (Mixer del club)'], 'il Posto caricato durante la demo resta')
  }
  r = rig({ input: 'usb' }); await r.demo.start(r.load); load(r, CLUB); load(r, { ...SAVED, deviceId: 'usb', running: true }); r.demo.stop(); await settle()
  assert.match(r.log.at(-1), /^ingresso usb/, 'Annulla sul Posto: torna quello di prima')
  r = rig({ input: 'usb' }); await r.demo.start(r.load); load(r, { ...CLUB, running: false }, { running: true }); r.demo.stop(); await settle()
  assert.equal(r.log.at(-1), 'ingresso usb (Scheda)', 'un Posto con l\'audio spento non cambia ingresso, come senza demo')
  r = rig({ input: 'usb' }); await r.demo.start(r.load); load(r, CLUB); r.demo.stop(); r.a.generation++; await settle()
  assert.equal(r.log.at(-1), 'fermo', 'chi sceglie altro mentre si elencano gli ingressi vince')
  r = rig({ input: 'usb' }); r.demo.roomLoaded(); load(r, CLUB); await r.demo.start(r.load); r.demo.stop(); await settle()
  assert.equal(r.log.at(-1), 'ingresso usb (Scheda)', 'un Posto caricato prima della demo non conta')

  r = rig(); await r.demo.start(r.load); r.vj.set(true); r.demo.stop()
  assert.equal(r.vj.on, true, 'un Auto VJ toccato resta acceso')

  r = rig(); await r.demo.start(r.load); r.a.play('mio.mp3'); r.demo.tick()
  assert.deepEqual([r.log, r.playing], [['VJ acceso', 'VJ spento'], [true, false]], 'un altro file la chiude senza fermarlo')

  r = rig({ input: 'usb' }); await r.demo.start(async () => {})   // refused: loadFile says why, the analyser goes back by itself
  assert.deepEqual([r.log, r.playing, r.vj.on], [['VJ acceso', 'VJ spento'], [true, false], false])

  for (const meanwhile of [r => r.a.play('mio.mp3'), r => r.a.stop(), r => { r.allowed = false }]) {
    r = rig(); const made = r.demo.start(r.load); meanwhile(r); await made
    assert.deepEqual([r.log.filter(l => l !== 'fermo'), r.playing], [[], []], 'cambiato qualcosa mentre si preparava: non parte')
  }
  r = rig(); await r.demo.start(async f => { r.a.play(f.name); r.demo.stop() })
  assert.deepEqual([r.playing, r.vj.on, r.a.isRunning], [[true, false], false, false], 'Ferma mentre si apre')
  assert.deepEqual(toasts, [])
  console.log('OK: un giro solo, ingresso e Auto VJ tornano come prima')
}

// ---- what the Auto VJ hears ----
const out = mkdtempSync(join(tmpdir(), 'djg-demotrack-'))
const run = promisify(execFile)
/** `lead`: seconds of silence before it — in the app the Auto VJ has been listening to nothing until the click */
async function replay(genre, lead, prior) {
  const file = join(out, `${genre}-${lead}-${prior}.wav`), csv = file + '.csv', cues = file + '.cues'
  writeFileSync(file, await toWav(Float32Array.from({ length: lead * SR + pcm.length }, (_, i) => pcm[i - lead * SR] ?? 0), SR))
  writeFileSync(cues, `0:${lead + DEMO_CUES.break} break\n0:${lead + DEMO_CUES.drop} drop\n`)
  // a PATH with no ffmpeg on it: the WAV must be read without
  const { stdout } = await run(process.execPath, [join(REPO, 'scripts/check-phases.mjs'), file, '--genre', genre, '--cues', cues, '--csv', csv, ...(prior ? ['--tempoPrior', prior] : [])], { env: { ...process.env, PATH: out }, maxBuffer: 1 << 24 })
  const changes = []
  let was = ''
  for (const line of readFileSync(csv, 'utf8').trim().split('\n').slice(1)) {
    const cells = line.split(','), phase = cells.at(-1), t = Number(cells[0]) - lead
    if (phase !== was && t > 0) changes.push({ t, phase })
    was = phase
  }
  const say = `${genre}${prior ? `, tempo atteso ${prior}` : ''}, silenzio ${lead} s: ${changes.map(c => `${c.t.toFixed(1)} ${c.phase}`).join(', ')}`
  const bpm = Number(/tempo stimato (\d+) BPM/.exec(stdout)[1])
  const [, drops, breaks] = /(\d+) drop \(taglio secco\), (\d+) entrate in pausa/.exec(stdout).map(Number)
  assert.match(stdout, /2\/2 cue colti/, say)
  assert.ok(Math.abs(bpm - DEMO_BPM) <= 1, `${say}; ${bpm} BPM`)
  const near = (phase, want) => {
    const c = changes.find(c => c.phase === phase && c.t > DEMO_CUES.break)
    assert.ok(c && Math.abs(c.t - want) <= 2, `${phase} atteso a ${want.toFixed(1)} s — ${say}`)
    return c.t
  }
  // the detector's own waits: 3.2 s without a kick is a break, 4 s of break before a build
  const heard = near('break', DEMO_CUES.break + 3.2)
  const build = near('build', Math.max(DEMO_CUES.build, heard + 4))
  const peak = near('peak', DEMO_CUES.drop)
  assert.ok(heard < build && build < peak && peak < 25, say)
  assert.equal(changes.filter(c => c.t > peak + 0.5 && c.t < DEMO_CUES.end - DEMO_BARS.fade * 1.6 && c.phase !== 'peak').length, 0, `il picco tiene — ${say}`)
  // the entry into the break always changes scene; out of silence the first kick is a drop too
  assert.equal(breaks, lead ? 2 : 1, say)
  assert.equal(drops, lead ? 2 : 1, say)
  console.log(`OK: ${say}; ${bpm} BPM`)
}
try {
  await Promise.all(['hard-tekno', 'minimal-hypnotic', 'trance'].map(async g => { await replay(g, 0); await replay(g, 10); await replay(g, 10, '126') }))   // 126: no genre picked yet, as in the app
} finally { rmSync(out, { recursive: true, force: true }) }

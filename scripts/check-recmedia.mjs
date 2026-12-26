#!/usr/bin/env node
/**
 * Do the recording and the reel make files that open? The real hook, the real
 * AudioAnalyzer and the real MediaRecorder of the app's own Electron, in one
 * hidden, muted window (not the app: no Dock icon, no focus, no audio device;
 * the inputs are oscillators). Chrome has other codecs, so it proves nothing
 * here. Each file is opened again in a <video> and its sound decoded. ~50 s.
 *
 *     node scripts/check-recmedia.mjs
 */
import { build } from 'esbuild'
import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { cleanTmp } from './clean-tmp.mjs'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const T = mkdtempSync(join(tmpdir(), 'djg-recmedia-'))
const at = f => JSON.stringify(join(REPO, f))

writeFileSync(join(T, 'harness.ts'), `
import { AudioAnalyzer } from ${at('src/engine/audio/AudioAnalyzer')}
import { RecordTap } from ${at('src/engine/audio/RecordTap')}
import { useRecording } from ${at('src/renderer/useRecording')}
import { withRecordType, recordExt, recordOptions, recordedBlob, isMp4 } from ${at('src/renderer/recording')}
import { finishWebm, WebmIndexer } from ${at('src/shared/webm')}
import { createElement } from ${at('node_modules/react')}
import { createRoot } from ${at('node_modules/react-dom/client')}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const fails: string[] = [], notes: string[] = []
let n = 0
const ok = (cond: unknown, what: string) => { n++; if (!cond) fails.push(what) }

// ---- inputs: two oscillators behind getUserMedia
const synth = new AudioContext()
const TONES: Record<string, number> = { a: 440, b: 1760 }
const opened: MediaStream[] = []
Object.defineProperty(navigator.mediaDevices, 'enumerateDevices', { value: async () => Object.keys(TONES).map(deviceId => ({ kind: 'audioinput', deviceId, label: 'Scheda ' + deviceId })) })
Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { value: async (c: any) => {
  const osc = new OscillatorNode(synth, { frequency: TONES[c.audio.deviceId.exact] }), dest = synth.createMediaStreamDestination()
  osc.connect(dest); osc.start(); opened.push(dest.stream)
  return dest.stream
} })

// ---- preview: a colour that says when it was drawn, on a canvas that changes size
const preview = document.createElement('canvas')
preview.width = 641; preview.height = 361
const ctx = preview.getContext('2d')!
let colour = '#ff0000'
const frameCbs = new Set<(c: HTMLCanvasElement) => void>()
setInterval(() => {
  ctx.fillStyle = colour; ctx.fillRect(0, 0, preview.width, preview.height)
  ctx.fillStyle = '#fff'; ctx.fillRect(performance.now() / 10 % preview.width, 0, 20, 20)
  for (const fn of frameCbs) fn(preview)
}, 16)
const audio = new AudioAnalyzer()
const engine: any = { audioAnalyzer: audio, onFrameRendered: (fn: any) => { frameCbs.add(fn); return () => frameCbs.delete(fn) } }

// ---- main process, in RAM
type File = { name: string; chunks: ArrayBuffer[]; sizes: number[]; t0: number; closed: boolean }
let files: File[] = []
let free = 50e9
;(window as any).api = {
  getRecFree: async () => free,
  recOpen: async (name: string) => files.push({ name, chunks: [], sizes: [], t0: performance.now(), closed: false }) - 1,
  recChunk: async (id: number, d: ArrayBuffer) => { files[id].chunks.push(d); files[id].sizes.push(Math.round(performance.now() - files[id].t0)) },
  recClose: async (id: number) => { files[id].closed = true },
}

let hook: any
const Probe = () => { hook = useRecording({ current: preview } as any, { current: engine }); return null }
const root = createRoot(document.body.appendChild(document.createElement('div')))
root.render(createElement(Probe))

/** Opens it as a player would: seconds, size, colour at a time; and the loudest of the two tones at a time. */
async function open(parts: BlobPart[], type: string) {
  const blob = new Blob(parts, { type })
  const v = document.createElement('video'); v.muted = true
  v.src = URL.createObjectURL(blob)
  await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('non si apre: ' + v.error?.message)); setTimeout(() => rej(new Error('non si apre: tempo scaduto')), 5000) })
  const headerSecs = v.duration
  const seek = (t: number) => new Promise<void>((res, rej) => { v.onseeked = () => res(); v.currentTime = t; setTimeout(() => rej(new Error('seek fermo a ' + t)), 5000) })
  if (!isFinite(v.duration)) await seek(1e6)
  const secs = isFinite(v.duration) ? v.duration : v.currentTime
  const colourAt = async (t: number) => {
    await seek(t); await sleep(50)
    const c = new OffscreenCanvas(64, 36).getContext('2d')!; c.drawImage(v, 0, 0, 64, 36)
    const p = c.getImageData(32, 25, 1, 1).data
    return p[0] > 150 && p[1] < 100 ? 'rosso' : p[1] > 100 && p[0] < 100 ? 'verde' : 'altro ' + [...p]
  }
  const size = v.videoWidth + 'x' + v.videoHeight
  const pcm = await synth.decodeAudioData(await blob.arrayBuffer()).catch(() => null)
  const toneAt = (t: number) => {
    if (!pcm) return 'nessuna traccia'
    const d = pcm.getChannelData(0), i0 = Math.round(t * pcm.sampleRate), N = 4096
    if (i0 + N > d.length) return 'oltre la fine'
    const power = (f: number) => { let re = 0, im = 0; for (let i = 0; i < N; i++) { const w = 2 * Math.PI * f * i / pcm.sampleRate; re += d[i0 + i] * Math.cos(w); im += d[i0 + i] * Math.sin(w) } return Math.hypot(re, im) / N }
    const [a, b] = [power(440), power(1760)]
    return Math.max(a, b) < 0.01 ? 'silenzio' : a > b ? 'a' : 'b'
  }
  return { secs, headerSecs, size, colourAt, toneAt, audioSecs: pcm?.duration ?? 0, kb: Math.round(blob.size / 1024) }
}
const near = (x: number, y: number, tol: number) => Math.abs(x - y) <= tol

const realSupported = MediaRecorder.isTypeSupported.bind(MediaRecorder)
const mp4Here = realSupported('video/mp4;codecs=avc1.64002A,mp4a.40.2')
const last = () => files[files.length - 1]
const settled = async () => { for (let i = 0; i < 100 && !last().closed; i++) await sleep(50) }

/** One recording as in a night: the drawer opens and the canvas changes size, the card drops and another one takes over. */
async function night(ext: string) {
  MediaRecorder.isTypeSupported = t => (ext === 'mp4' || !isMp4(t)) && realSupported(t)
  colour = '#ff0000'; preview.width = 641; preview.height = 361
  await audio.start('a')
  await hook.toggleRecording()
  await sleep(2500)
  ok(hook.recording, ext + ': stato «in corso»')
  preview.width = 960; preview.height = 540; colour = '#00c000'
  await sleep(500)
  audio.stop(); await sleep(700); await audio.start('b')
  await sleep(2800)
  const f = last(), cut = f.chunks.slice()   // what a crash here would leave
  notes.push(ext + ': pezzi su disco a ms ' + f.sizes.join(' '))
  await hook.toggleRecording(); await settled()
  ok(f.closed && !hook.recording, ext + ': file chiuso')
  ok(f.name.endsWith('.' + ext), ext + ': nome ' + f.name)
  ok(frameCbs.size === 0, ext + ': copia della preview non staccata')
  const type = 'video/' + ext
  // what main leaves on disk (src/main/recording.ts, played whole in check-webm.mjs)
  const v = await open(ext === 'webm' ? [finishWebm(f.chunks.map(c => new Uint8Array(c))) as BlobPart] : f.chunks, type)
  ok(near(v.headerSecs, v.secs, 0.2), ext + ': durata in testa ' + v.headerSecs)
  notes.push(ext + ': ' + v.secs.toFixed(2) + ' s, in testa ' + v.headerSecs + ', ' + v.size + ', audio ' + v.audioSecs.toFixed(2) + ' s, ' + v.kb + ' KB')
  ok(near(v.secs, 6.5, 0.6), ext + ': dura ' + v.secs)
  ok(near(v.audioSecs, v.secs, 0.4), ext + ': audio di ' + v.audioSecs + ' s su ' + v.secs)
  if (ext === 'mp4') ok(v.size === '640x360' || v.size === '642x362', 'mp4: misura ' + v.size)
  ok(await v.colourAt(1) === 'rosso', ext + ': immagine a 1 s: ' + await v.colourAt(1))
  ok(await v.colourAt(5.5) === 'verde', ext + ': immagine dopo il cambio di misura: ' + await v.colourAt(5.5))
  ok(v.toneAt(1.5) === 'a', ext + ': suono a 1,5 s: ' + v.toneAt(1.5))
  ok(v.toneAt(3.35) === 'silenzio', ext + ': scheda caduta: ' + v.toneAt(3.35))
  ok(v.toneAt(5.5) === 'b', ext + ': suono della scheda nuova: ' + v.toneAt(5.5))
  const cutWebm = () => { const w = new WebmIndexer(); return cut.map(c => w.push(new Uint8Array(c)) as BlobPart) }   // room left in the header, never filled in
  const c = await open(ext === 'webm' ? cutWebm() : cut, type)
  notes.push(ext + ' troncato: ' + c.secs.toFixed(2) + ' s')
  ok(c.secs > 4 && c.audioSecs > 4, ext + ': file di un crash, ' + c.secs + ' s')
}

/** The reel: two recorders on one stream, the first saved halfway through its lap without stopping it. */
async function reel(ext: string) {
  MediaRecorder.isTypeSupported = t => (ext === 'mp4' || !isMp4(t)) && realSupported(t)
  const cv = document.createElement('canvas'); cv.width = 720; cv.height = 1280
  const c2 = cv.getContext('2d', { alpha: false })!
  const off = engine.onFrameRendered((src: any) => c2.drawImage(src, 0, 0, 720, 1280))
  const tap = RecordTap.open(audio)!
  const stream = cv.captureStream(30); stream.addTrack(tap.track)
  const start = () => withRecordType(true, type => {
    const chunks: Blob[] = [], rec = new MediaRecorder(stream, recordOptions(type, 8_000_000))
    rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data) }
    rec.start(1000)
    return { rec, chunks }
  })
  const one = start(); await sleep(2000)
  const two = start(); await sleep(3300)
  const flushed = new Promise(r => one.rec.addEventListener('dataavailable', r, { once: true }))
  one.rec.requestData(); await flushed
  ok(recordExt(one.chunks[0].type) === ext, 'reel ' + ext + ': tipo del pezzo ' + one.chunks[0].type)
  const v = await open([await recordedBlob(one.chunks)], one.chunks[0].type)
  ok(near(v.headerSecs, v.secs, 0.2), 'reel ' + ext + ': durata in testa ' + v.headerSecs)
  notes.push('reel ' + ext + ' a 5,3 s di giro: ' + v.secs.toFixed(2) + ' s, in testa ' + v.headerSecs + ', ' + v.size + ', audio ' + v.audioSecs.toFixed(2))
  ok(v.secs > 5.3 - (ext === 'mp4' ? 1.3 : 0.6) && v.secs < 5.9, 'reel ' + ext + ': dura ' + v.secs)
  ok(v.size === '720x1280', 'reel ' + ext + ': ' + v.size)
  ok(await v.colourAt(3.8) === 'verde' && v.toneAt(3.8) === 'b', 'reel ' + ext + ': immagine o suono a 3,8 s')
  two.rec.stop(); one.rec.stop(); await sleep(300)
  ok((await open(two.chunks, two.chunks[0].type)).secs > 2.5, 'reel ' + ext + ': il secondo registratore')
  stream.getTracks().forEach(t => t.stop()); tap.close(); off()
}

/** half a second of 440 Hz, looped by the analyser */
const wav = () => {
  const N = 24000, b = new DataView(new ArrayBuffer(44 + N * 2)), s = (o: number, t: string) => [...t].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)))
  s(0, 'RIFF'); b.setUint32(4, 36 + N * 2, true); s(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true)
  b.setUint32(24, 48000, true); b.setUint32(28, 96000, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); s(36, 'data'); b.setUint32(40, N * 2, true)
  for (let i = 0; i < N; i++) b.setInt16(44 + i * 2, 16000 * Math.sin(2 * Math.PI * 440 * i / 48000), true)
  return new File([b], 'prova.wav', { type: 'audio/wav' })
}

;(async () => {
  try {
    await sleep(200)
    for (const ext of mp4Here ? ['webm', 'mp4'] : ['webm']) { await night(ext); await reel(ext) }

    // --- started with no input at all: the file has its sound track, and the music from when it comes
    audio.stop()
    await hook.toggleRecording(); await sleep(2000)
    await audio.startFile(wav()); await sleep(2500)
    await hook.toggleRecording(); await settled()
    { const f = last(), v = await open(f.chunks, 'video/' + f.name.split('.').pop())
      ok(near(v.secs, 4.5, 0.7), 'senza ingresso: dura ' + v.secs)
      ok(v.toneAt(1) === 'silenzio' && v.toneAt(v.audioSecs - 0.8) === 'a', 'senza ingresso, poi un file: ' + v.toneAt(1) + ', ' + v.toneAt(v.audioSecs - 0.8)) }
    audio.stop()

    // --- no room
    free = 1e9
    { const k = files.length; await hook.toggleRecording(); ok(files.length === k && !hook.recording, 'disco pieno: partita lo stesso') }
    free = 50e9

    // --- MP4 promised and refused: WebM, and MP4 not asked for again
    if (mp4Here) {
      MediaRecorder.isTypeSupported = realSupported
      const Real = MediaRecorder, asked: string[] = []
      ;(window as any).MediaRecorder = class extends Real {
        constructor(s: MediaStream, o: any) { asked.push(o.mimeType); if (isMp4(o.mimeType)) throw new Error('rifiutato'); super(s, o) }
      }
      for (let i = 0; i < 2; i++) {
        await hook.toggleRecording(); await sleep(1200)
        await hook.toggleRecording(); await settled()
        ok(last().name.endsWith('.webm'), 'MP4 rifiutato: ' + last().name)
      }
      ok(asked.filter(isMp4).length === 1, 'MP4 richiesto ' + asked.filter(isMp4).length + ' volte')
      ok((await open(last().chunks, 'video/webm')).size === preview.width + 'x' + preview.height, 'WebM di riserva')
      ok(frameCbs.size === 0, 'MP4 rifiutato: copia della preview non staccata')
      ;(window as any).MediaRecorder = Real
    }

    // --- the console closes while recording: the file is finished
    await hook.toggleRecording(); await sleep(1500)
    root.unmount(); await settled()
    ok(last().closed && last().chunks.length > 0, 'smontaggio: file non chiuso')
    ;(window as any).__done = { n, fails, notes, mp4Here }
  } catch (e: any) {
    ;(window as any).__done = { n, fails: [...fails, 'eccezione: ' + (e?.stack || e)], notes, mp4Here }
  }
  console.log('PROBE_DONE')
})()
`)
writeFileSync(join(T, 'index.html'), '<!doctype html><html><body><script src="bundle.js"></script></body></html>')
writeFileSync(join(T, 'main.cjs'), `
const { app, BrowserWindow } = require('electron')
const fs = require('fs'), path = require('path')
app.dock?.hide()
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 340, height: 220, show: false, paintWhenInitiallyHidden: true,
    webPreferences: { backgroundThrottling: false } })
  win.webContents.setAudioMuted(true)
  win.webContents.on('console-message', ({ message: msg }) => {
    if (process.env.DEBUG) console.log(msg)
    if (msg === 'PROBE_DONE') win.webContents.executeJavaScript('JSON.stringify(window.__done)').then(j => {
      fs.writeFileSync(process.env.OUT, j); app.quit() })
  })
  setTimeout(() => app.quit(), 120000)
  await win.loadFile(path.join(__dirname, 'index.html'))
})
`)

await build({ entryPoints: [join(T, 'harness.ts')], bundle: true, format: 'iife', outfile: join(T, 'bundle.js'), logLevel: 'warning',
  jsx: 'automatic', tsconfig: join(REPO, 'tsconfig.web.json') })

const out = join(T, 'r.json')
let res
try {
  await new Promise(resolve => {
    // NODE_OPTIONS from the shell (e.g. --openssl-legacy-provider) makes Electron refuse to start
    const p = spawn(join(REPO, 'node_modules/.bin/electron'), [join(T, 'main.cjs'), `--user-data-dir=${join(T, 'profile')}`],
      { env: { ...process.env, NODE_OPTIONS: '', OUT: out }, stdio: process.env.DEBUG ? 'inherit' : 'ignore' })
    p.on('exit', resolve)
  })
  res = JSON.parse(readFileSync(out, 'utf8'))
} catch {
  console.error('check:recmedia — la finestra non ha dato un risultato (DEBUG=1 per i log)')
  process.exit(1)
} finally {
  cleanTmp(T)
}
for (const l of res.notes) console.log(' ', l)
if (!res.mp4Here) console.warn('  nota: questo Electron non scrive MP4 su questo sistema, provato solo WebM')
if (res.fails.length) {
  for (const f of res.fails) console.error('  FAIL', f)
  process.exit(1)
}
console.log(`check:recmedia OK — ${res.n} controlli`)

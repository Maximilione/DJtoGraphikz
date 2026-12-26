#!/usr/bin/env node
/**
 * The engine's state doors, on the real Engine in one hidden Electron window
 * (not the app: no Dock icon, no focus, no audio device — same harness as
 * check-palette-use). Each case is something that froze or desynced the
 * projector: malformed effectParams, an effect id off the prototype, a scene
 * whose params landed on the outgoing effect, a transition read live, a look
 * that changed post/colours without telling the output, a lost GL context.
 * ~30 s.
 *
 *     yarn check:enginestate
 */
import { build } from 'esbuild'
import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const T = mkdtempSync(join(tmpdir(), 'djg-engstate-'))

writeFileSync(join(T, 'harness.ts'), `
import { Engine } from ${JSON.stringify(join(REPO, 'src/engine/Engine'))}

const mk = () => {
  const canvas = document.createElement('canvas')
  canvas.width = 320; canvas.height = 180
  canvas.style.width = '320px'; canvas.style.height = '180px'
  document.body.appendChild(canvas)
  return canvas
}
const canvas = mk()
const eng: any = new Engine(canvas)
// no beat ever: a queued effect stays queued until the 2 s fallback
const d = eng.audioAnalyzer.update()
eng.audioAnalyzer.update = () => Object.assign(d, { bass: 0.5, mid: 0.5, high: 0.4, energy: 0.5, bassRaw: 0.5, energyRaw: 0.5, bpm: 128, beatDetected: false })
let emits = 0, last: any = null
eng.onStateChange = (s: any) => { emits++; last = s }
eng.setTransitionDuration(0)
eng.start()

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const fails: string[] = []
let hapSkipped = false
let n = 0
const ok = (cond: unknown, what: string) => { n++; if (!cond) fails.push(what) }
const frames = async () => { const f = eng.frames; await sleep(300); return eng.frames - f }
/** Mean RGB of the next frame drawn */
async function grab() {
  const bmp = await createImageBitmap(await eng.screenshot())
  const x = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d')!
  x.drawImage(bmp, 0, 0)
  const px = x.getImageData(0, 0, bmp.width, bmp.height).data, m = [0, 0, 0]
  for (let i = 0; i < px.length; i += 4) for (let k = 0; k < 3; k++) m[k] += px[i + k]
  return m.map(v => Math.round(v / (px.length / 4)))
}
const look = (over: object = {}) => ({ name: 'x', effect: 'plasma', post: ['bloom'], colors: ['#ff0000', '#00ff00', '#0000ff'], ...over })

;(async () => {
  try {
    await sleep(300)
    // --- a library file deleted while its picture is on air: kept by content, not by a dead path
    eng.customImagePaths = { a: '/lib/x.png', b: '/lib/y.png' }
    { const e0 = emits
      eng.forgetImagePath('/lib/z.png')
      ok(emits === e0, 'forgetImagePath: file estraneo, stato emesso lo stesso')
      eng.forgetImagePath('/lib/x.png')
      ok(emits > e0 && JSON.stringify(eng.customImagePaths) === '{"b":"/lib/y.png"}', 'forgetImagePath: percorso cancellato ancora in uso') }
    eng.customImagePaths = {}
    // --- A4: malformed effectParams through the three doors, frames keep coming
    const bad = { tunnel: 'rotto', plasma: { speed: { value: 1 }, reactivity: { value: 1, source: 7, depth: 'x' }, zoom: null }, __custom__: [1] }
    eng.applyPreset(look({ effectParams: bad }))
    ok(eng.getCurrentEffect() === 'plasma', 'applyPreset: effetto')
    ok(await frames() > 3, 'applyPreset con effectParams malformati ferma i frame')
    ok(eng.getParamState('speed').source === 'none', 'voce senza source non e\\' diventata none')
    eng.applySettings({ activeEffect: 'tunnel', effectParams: bad })
    ok(await frames() > 3, 'applySettings con effectParams malformati ferma i frame')
    const out: any = new Engine(mk(), { remote: true })
    out.applyRemoteState({ ...last, activeEffect: 'plasma', effectParams: bad })
    let threw = ''
    try { out.renderFrame() } catch (e: any) { threw = String(e?.message || e) }
    ok(!threw, 'applyRemoteState con effectParams malformati: ' + threw)
    // a hand-edited bucket that slipped past: effParamValue must not throw either
    eng.paramState.tunnel = { speed: { value: 1 }, reactivity: { value: 1, source: 3, depth: 1 } }
    ok(await frames() > 3, 'source non stringa nel bucket ferma i frame')

    // --- effect ids off the table's prototype
    const before = eng.getCurrentEffect(), deckB = eng.getDeckBEffect()
    for (const id of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) { eng.setEffect(id); eng.setDeckBEffect(id) }
    ok(eng.getCurrentEffect() === before && eng.getDeckBEffect() === deckB, 'un id del prototipo e\\' passato')
    eng.applyRecommendedMapping('constructor')
    ok(await frames() > 3, 'id del prototipo ferma i frame')

    // --- beat sync: queued by hand, immediate for the Auto VJ / idle
    eng.setEffect('tunnel', { immediate: true })
    eng.setTransitionBeatSync(true)
    eng.setEffect('plasma')
    ok(eng.getCurrentEffect() === 'tunnel', 'con il beat sync la scelta a mano non e\\' in coda')
    eng.setEffect('rings', { immediate: true })
    ok(eng.getCurrentEffect() === 'rings', 'immediate non salta la coda')
    eng.setParamValue('speed', 2.5)
    ok(eng.createPreset('p').effectParams.rings?.speed?.value === 2.5, 'il parametro della scena non e\\' sull\\'effetto nuovo')
    await sleep(2300)
    ok(eng.getCurrentEffect() === 'rings', 'l\\'effetto in coda di prima e\\' partito dopo')

    // --- applyPreset while the effect is only queued: the output hears about post and colours now
    let e0 = emits
    eng.applyPreset(look({ effect: 'tunnel', post: ['bloom', 'mirror'] }))
    ok(eng.getCurrentEffect() === 'rings', 'applyPreset con beat sync: doveva restare in coda')
    ok(emits > e0 && last.activePost.includes('mirror'), 'applyPreset con effetto in coda non emette')
    eng.setTransitionBeatSync(false)
    eng.setEffect('tunnel')

    // --- a look is one state change: an intermediate emit is the new look's posts on the old effect
    eng.setTransitionDuration(0.3)
    const seen: string[] = []
    const off = eng.onState((s: any) => seen.push(s.activeEffect + ' ' + s.crossfade + ' ' + s.grade.contrast))
    eng.applyPreset(look({ effect: 'rings', post: ['invert'], grade: { contrast: 1.3 }, deckBEffect: 'plasma', crossfade: 0.3 }))
    ok(String(seen) === 'rings 0.3 1.3', 'un look, emit: ' + seen.join(' | '))
    seen.length = 0
    eng.applyPreset(look({ effect: 'rings', crossfade: 0 }))
    ok(seen.length === 1, 'look richiamato a transizione in corso: ' + seen.length + ' emit')
    off(); eng.setTransitionDuration(0); eng.setEffect('tunnel')

    // --- an effect queued for the beat, then a look that keeps the one on air: the look wins
    eng.setTransitionBeatSync(true)
    eng.setEffect('plasma')
    eng.applyPreset(look({ effect: 'tunnel' }))
    await sleep(2300)
    ok(eng.getCurrentEffect() === 'tunnel', 'l\\'effetto in coda ha scavalcato il look: ' + eng.getCurrentEffect())
    eng.setTransitionBeatSync(false)

    // --- applyPreset whose custom shader does not compile still emits
    e0 = emits
    eng.applyPreset(look({ post: ['invert'], customShader: 'void main() { questo non compila ', customParams: [] }))
    ok(!eng.isUsingCustomShader(), 'lo shader rotto e\\' andato in onda')
    ok(emits > e0 && last.activePost.includes('invert'), 'applyPreset con shader rotto non emette')

    // --- transition captured at start: the Auto VJ's cut survives the restore
    eng.setTransitionType('crossfade'); eng.setTransitionDuration(0.4)
    eng.batch(() => {
      eng.setTransitionType('dissolve'); eng.setTransitionDuration(3)
      eng.setEffect('plasma', { immediate: true })
      eng.setTransitionType('crossfade'); eng.setTransitionDuration(0.4)
    })
    ok(last.transition?.type === 'dissolve' && last.transition?.duration === 3, 'snapshot.transition = ' + JSON.stringify(last.transition))
    ok(last.transitionType === 'crossfade' && last.transitionDuration === 0.4, 'la transizione dell\\'utente non e\\' tornata')
    await sleep(1200)
    ok(eng.transitionProgress > 0.2 && eng.transitionProgress < 0.7, 'durata letta dal vivo: progress ' + eng.transitionProgress)
    eng.setTransitionDuration(0); eng.setEffect('tunnel')

    // --- effect picked under blackout: the fade runs in the dark, the release shows the new effect
    eng.setBlackout(true); eng.setTransitionDuration(0.3)
    eng.setEffect('rings')
    await sleep(700)
    ok(eng.transitionProgress === -1 && !eng.transitionOldMaterial, 'transizione ferma sotto blackout: progress ' + eng.transitionProgress)
    ok(!last.transition, 'fine della transizione sotto blackout non comunicata')
    // under freeze it waits instead: the fade starts from the frame on show
    eng.setBlackout(false); eng.setFreeze(true)
    await sleep(100)
    eng.setEffect('tunnel')
    await sleep(500)
    ok(eng.transitionProgress === 0 && eng.transitionOldMaterial, 'la transizione avanza sotto freeze: ' + eng.transitionProgress)
    eng.setFreeze(false); eng.setTransitionDuration(0)
    await sleep(500)

    // --- dynamic resolution: the empty frames of blackout and freeze are not headroom
    for (const [name, set] of [['blackout', (on: boolean) => eng.setBlackout(on)], ['freeze', (on: boolean) => eng.setFreeze(on)]] as const) {
      set(true)
      await sleep(100)
      eng.perfScale = 0.5; eng.perfCeil = 1; eng.perfEmaMs = eng.framePeriodMs; eng.perfCooldown = 1
      await sleep(300)
      ok(eng.perfScale === 0.5, name + ': la scala di rendering sale a vuoto, ' + eng.perfScale)
      eng.perfCooldown = 1e9
      set(false)
      await sleep(100)
    }

    // --- the render scale changes (perfScale does it on its own, mid-song): the
    // targets are emptied, so rgb-delay must refill its history instead of
    // reading black for green and blue. Feedback and motion blur restart too.
    eng.setColors('#ffffff', '#ffffff', '#ffffff')
    eng.setActivePosts(['rgb-delay', 'feedback'])
    eng.setMotionBlur(0.5)
    eng.setEffect('plasma', { immediate: true })
    await sleep(500)
    eng.perfCooldown = 1e9   // the scale only moves by hand here
    const rescale = (v: number) => { eng.perfScale = v; eng.setRenderSize(eng.outputWidth, eng.outputHeight) }
    rescale(1)
    await sleep(300)
    const rgb = await grab()
    rescale(0.8)
    ok(eng.rgbDelayLastFrame === -2 && eng.feedbackLastFrame === -2 && eng.motionBlurLastFrame === -2, 'cambio di scala: la storia svuotata passa per buona')
    const rgb2 = await grab()
    ok(rgb2[1] > rgb[1] * 0.4 && rgb2[2] > rgb[2] * 0.4, 'rgb-delay rosso pieno al cambio di scala: ' + rgb + ' -> ' + rgb2)
    await grab()
    eng.setRenderSize(eng.outputWidth, eng.outputHeight)
    ok(eng.rgbDelayLastFrame > 0 && eng.feedbackLastFrame > 0, 'stessa misura: la storia andava tenuta')
    eng.setActivePosts(['rgb-delay']); eng.setMotionBlur(0)

    // --- a freeze after a freeze: the target must follow the scale that moved meanwhile
    rescale(0.4); eng.setFreeze(true); await sleep(150)
    rescale(1); eng.setFreeze(false); await sleep(100)
    eng.setFreeze(true); await sleep(150)
    ok(eng.rtFreeze.width === eng.rtA.width, 'secondo freeze sgranato: ' + eng.rtFreeze.width + ' su ' + eng.rtA.width)
    eng.setFreeze(false); await sleep(100)

    // --- fader on A, then the video deck switched off: the clip must stop decoding
    let paused = 0, disposed = 0
    eng.setCrossfade(0)
    eng.setVideoDeck({ enabled: false, clips: [] })
    eng.deckVideo = { pause: () => paused++, removeAttribute: () => {} }; eng.deckVideoPath = '/x.webm'
    eng.deckSeq = { dispose: () => disposed++ }; eng.deckHap = { dispose: () => disposed++ }
    await sleep(150)
    ok(paused === 1 && disposed === 2 && !eng.deckVideoPath && !eng.deckSeq && !eng.deckHap, 'deck video spento ma la clip resta viva: pause ' + paused + ', dispose ' + disposed)
    eng.deckVideo = null; eng.deckVideoPath = ''; eng.deckSeq = eng.deckHap = null

    // --- a HAP clip whose sides are not multiples of 4, top half red, bottom blue: right way up, no GL error
    const HW = 1366, HH = 766, BW = Math.ceil(HW / 4), BH = Math.ceil(HH / 4)
    const dxt = new Uint8Array(BW * BH * 8)
    for (let i = 0; i < BW * BH; i++) dxt.set(i < BW * BH / 2 ? [0x00, 0xf8] : [0x1f, 0x00], i * 8)   // DXT1 colour 0, all indices 0
    const g = eng.renderer.getContext()
    while (g.getError()) { /* drain */ }
    if (eng.renderer.extensions.get('WEBGL_compressed_texture_s3tc')) {
      const clip = { frame: { format: 'dxt1', data: dxt }, bufferTime: 1, width: HW, height: HH }
      eng.uploadHapTexture(clip)
      const tex = eng.deckHapTex
      eng.uploadHapTexture({ ...clip, bufferTime: 2 })
      ok(eng.deckHapTex === tex, 'HAP: texture ricreata a ogni fotogramma')
      eng.renderPass(eng.hapBlitMaterial, eng.rtDeckB)
      const at = (y: number) => { const px = new Uint8Array(4); eng.renderer.readRenderTargetPixels(eng.rtDeckB, 10, y, 1, 1, px); return String([...px.slice(0, 3)]) }
      const top = at(eng.rtDeckB.height - 10), bottom = at(10), err = g.getError()
      ok(top === '255,0,0' && bottom === '0,0,255' && !err, 'HAP 1366x766: in alto ' + top + ', in basso ' + bottom + ', errore GL ' + err)
      eng.teardownDeckHap()
    } else hapSkipped = true

    // --- a grid fixed in rows keeps its width at every render scale (one texel off restarts the simulation)
    const [ow, oh] = [eng.outputWidth, eng.outputHeight]
    for (const [w, h] of [[1920, 1080], [1536, 256], [3840, 2160]]) {
      const widths = new Set<number>()
      for (let s = 30; s <= 100; s++) { eng.perfScale = s / 100; eng.setRenderSize(w, h); widths.add(eng.simSize(1, 360, 0)[0]); widths.add(-eng.simSize(1, 320, 0)[0]) }
      ok(widths.size === 2, w + 'x' + h + ': la griglia delle simulazioni cambia con la scala, larghezze ' + [...widths])
    }
    eng.perfScale = 1; eng.setRenderSize(ow, oh)
    eng.perfCooldown = 0

    // --- fader hard on B: deck A is not drawn, unless its simulation has a memory to keep alive
    eng.setDeckBEffect('plasma'); eng.setBlendMode('mix')
    const draw = eng.renderEffect
    for (const [id, skipped] of [['tunnel', true], ['particles', true], ['pulsar', true], ['mandelbulb', true], ['reaction', false], ['smoke', false], ['swarm', false]]) {
      eng.setEffect(id); eng.setCrossfade(1)
      await sleep(100)
      let a = 0, b = 0
      eng.renderEffect = function (m: any, rt: any) { if (m === this.mainMaterial) a++; else if (m === this.deckBMaterial) b++; return draw.call(this, m, rt) }
      eng.renderFrame()
      ok(eng.getCurrentEffect() === id && a === (skipped ? 0 : 1) && b === 1, id + ', fader 1: deck A disegnato ' + a + ' volte, deck B ' + b)
      eng.setCrossfade(0.5); a = 0
      eng.renderFrame()
      ok(a === 1, id + ', fader a meta\\': deck A disegnato ' + a + ' volte')
      delete eng.renderEffect
      for (const p of eng.chains.get(eng.mainMaterial)?.defs ?? []) ok(!p.stateless || !/tBuffer|uFrame\\b/.test(p.frag), id + ': pass segnato stateless ma legge la propria storia')
    }
    eng.setCrossfade(0)

    // --- WebGL context lost and restored
    eng.setEffect('reaction')   // a multi-pass simulation, if this build has one
    await sleep(300)
    const chain = [...eng.chains.values()][0]
    eng.setFreeze(true)
    await sleep(200)
    const gl = eng.renderer.getContext(), ext = gl.getExtension('WEBGL_lose_context')
    ext.loseContext()
    await sleep(300)
    ok(eng.isContextLost() && eng.health().includes('ctxLost=true'), 'contesto perso non riportato')
    if (chain) chain.frames = 999
    let histories: number[] = []
    canvas.addEventListener('webglcontextrestored', () => { histories = [eng.rgbDelayLastFrame, eng.feedbackLastFrame, eng.motionBlurLastFrame] }, { once: true })
    ext.restoreContext()
    await sleep(600)
    ok(String(histories) === '-2,-2,-2', 'ripristino: la storia dei post svuotata passa per buona ' + histories)
    ok(!eng.isContextLost() && eng.health().includes('ctxLost=false'), 'contesto non tornato')
    ok(eng.isFrozen() === false && last.frozen === false, 'freeze tenuto dopo il ripristino')
    ok(!chain || chain.frames < 999, 'simulazione non ripartita dopo il ripristino')
    ok(await frames() > 3, 'frame fermi dopo il ripristino')

    // --- picture overlays: capped at 4096, shape kept, small ones untouched
    for (const [w, h, cw, ch] of [[100, 50, 100, 50], [8192, 200, 4096, 100], [9000, 1, 4096, 1]]) {
      const c = document.createElement('canvas'); c.width = w; c.height = h
      const x = c.getContext('2d')!; x.fillStyle = '#0f0'; x.fillRect(0, 0, w, h)
      const o = await eng.addOverlay('foto', c.toDataURL())
      const px = o._canvas.getContext('2d').getImageData(cw - 2, ch - 1, 1, 1).data
      ok(o._canvas.width === cw && o._canvas.height === ch && o._aspect === w / h && px[1] > 250 && px[3] > 250, 'immagine ' + w + 'x' + h + ': canvas ' + o._canvas.width + 'x' + o._canvas.height + ', proporzioni ' + o._aspect + ', angolo ' + [...px])
      eng.removeOverlay(o.id)
    }

    // --- webcam unplugged / video file gone while on air: hidden and announced once, by the console only
    const streamOf = () => { const c = document.createElement('canvas'); c.width = c.height = 16; c.getContext('2d')!.fillRect(0, 0, 16, 16); return c.captureStream(30) }
    if (!navigator.mediaDevices) Object.defineProperty(navigator, 'mediaDevices', { value: {} })
    navigator.mediaDevices.getUserMedia = async () => streamOf()
    const srcOf = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src')!
    const lost: any[] = []
    window.addEventListener('djg:overlay-lost', (e: any) => lost.push(e.detail))
    const end = (o: any) => o.source.kind === 'webcam' ? o._video.srcObject.getVideoTracks()[0].dispatchEvent(new Event('ended')) : o._video.dispatchEvent(new Event('error'))
    // no file protocol here: a src that "loads" is a stream
    Object.defineProperty(HTMLMediaElement.prototype, 'src', { ...srcOf, set(this: HTMLMediaElement) { this.srcObject = streamOf() } })
    try {
      for (const source of [{ kind: 'webcam' }, { kind: 'video', path: '/x/a.mp4' }]) {
        const o = await eng.addVideoOverlay('sorgente', source)
        end(o); end(o)
        ok(o.visible === false && lost.length === 1 && lost[0].name === 'sorgente' && lost[0].kind === source.kind, source.kind + ' persa: visibile ' + o.visible + ', avvisi ' + JSON.stringify(lost))
        lost.length = 0
        eng.removeOverlay(o.id)
        const p = await eng.addVideoOverlay('tolta', source), track = p._video.srcObject.getVideoTracks()[0], video = p._video
        eng.removeOverlay(p.id)
        track.dispatchEvent(new Event('ended')); video.dispatchEvent(new Event('error'))
        const r = await out.addVideoOverlay('uscita', source, 'r' + source.kind)
        end(r)
        ok(!lost.length && r.visible, source.kind + ': avviso per un overlay tolto o dalla finestra di uscita ' + JSON.stringify(lost))
        out.removeOverlay(r.id)
      }
    } finally { Object.defineProperty(HTMLMediaElement.prototype, 'src', srcOf) }

    // --- timing on a clock moved by hand: 60 Hz, no awaits, so the real rAF cannot slip a frame in
    // The time run through stays added to the clock afterwards: it never goes back.
    const realNow = performance.now.bind(performance)
    let skew = 0
    const run = (seconds: number, step: () => void) => {
      let t = performance.now()
      performance.now = () => t
      try { for (let i = 0; i < seconds * 60; i++) { t += 1000 / 60; step() } }
      finally { skew = t - realNow(); performance.now = () => realNow() + skew }
    }
    eng.perfCooldown = 1e9
    const cell = document.createElement('canvas'); cell.width = cell.height = 2
    const gif = await eng.addOverlay('gif', cell.toDataURL())
    Object.assign(gif, { _isGif: true, _gifFrameIndex: 0, _gifFrames: Array.from({ length: 1000 }, () => ({ imageData: new ImageData(2, 2), delay: 40 })) })
    eng.updateOverlay(gif.id, { gifSync: 'free' })
    run(10, () => eng.renderFrame())
    ok(Math.abs(gif._gifFrameIndex - 250) <= 2, 'GIF libera a 25 fps: ' + gif._gifFrameIndex + ' fotogrammi in 10 s, attesi 250')
    eng.updateOverlay(gif.id, { gifSync: 'bpm' })
    run(1, () => eng.renderFrame())
    const g0 = gif._gifFrameIndex, c0 = eng.beatClock
    run(30, () => eng.renderFrame())
    ok(gif._gifFrameIndex === Math.floor(eng.beatClock) && gif._gifFrameIndex - g0 >= 62, 'GIF sul BPM: ' + (gif._gifFrameIndex - g0) + ' fotogrammi in ' + (eng.beatClock - c0).toFixed(1) + ' battiti')
    eng.removeOverlay(gif.id)

    // --- HAP clip with the fader on A: a slow refresh, not a decode per frame; first frame at once
    let shows = 0, withFrame = 0
    eng.hapExtOk.set('WEBGL_compressed_texture_s3tc', true)
    const hap: any = { fourcc: 'Hap1', durationSec: 1000, frame: null, bufferTime: -1, show() { shows++; if (this.frame) withFrame++ } }
    const tickHap = () => eng.tickDeckHapFrame(hap, 128, { path: '/x.mov', name: 'x', bpm: 128 })
    eng.setCrossfade(0)
    run(0.5, tickHap)
    ok(shows === 30, 'HAP: il primo fotogramma va chiesto subito, richieste ' + shows)
    hap.frame = { format: 'dxt1', data: new Uint8Array(8) }
    run(2, tickHap)
    ok(withFrame >= 6 && withFrame <= 9, 'HAP col fader su A: ' + withFrame + ' richieste in 2 s, attese circa 8')
    eng.setCrossfade(0.5); shows = 0
    run(0.5, tickHap)
    ok(shows === 30, 'HAP in onda: una richiesta a fotogramma, ' + shows + ' su 30')
    eng.setCrossfade(0)

    // --- custom shaders: they all share one bucket of params
    const HEAD = 'precision highp float; varying vec2 vUv; uniform float uTime; '
    const gls = (name: string, extra = '') => HEAD + 'uniform float ' + name + '; ' + extra + 'void main() { gl_FragColor = vec4(' + name + ', vUv, 1.0); }'
    const def1 = (key: string, min: number, max: number, dflt: number) => [{ key, label: key, min, max, default: dflt }]
    const uni = (e: any, key: string) => { e.applyParams(e.mainMaterial); return e.mainMaterial.uniforms[key].value }
    const zoomA = gls('zoom'), zoomB = gls('zoom', '/* B */ ')
    eng.setCustomShader(zoomA, def1('zoom', 0, 10, 2), [], true)
    eng.setParamValue('zoom', 8); eng.setParamMapping('zoom', 'bass', 0.5)
    ok(!eng.setCustomShader('void main() { rotto ', def1('zoom', 0, 1, 0.5), [], true) && eng.getParamState('zoom').value === 8, 'uno shader rifiutato azzera i cursori di quello in onda')
    eng.setCustomShader(zoomA, def1('zoom', 0, 10, 2), [], true)
    ok(eng.getParamState('zoom').value === 8, 'lo stesso shader riscelto perde i cursori')
    eng.setCustomShader(zoomB, def1('zoom', 0, 1, 0.5), [], true)
    ok(uni(eng, 'zoom') === 0.5 && last.effectParams.__custom__?.zoom?.source !== 'bass', 'shader nuovo coi parametri del precedente: ' + uni(eng, 'zoom') + ' ' + JSON.stringify(last.effectParams.__custom__))
    eng.applyPreset(look({ customShader: zoomA, customParams: def1('zoom', 0, 10, 2), effectParams: { __custom__: { zoom: { value: 7, source: 'none', depth: 0.5 } } } }))
    ok(uni(eng, 'zoom') === 7, 'un look perde i valori del suo shader: ' + uni(eng, 'zoom'))
    // a stock look carries the bucket of whatever shader was loaded when it was saved
    eng.setCustomShader(zoomB, def1('zoom', 0, 1, 0.5), [], true)
    const ofA = { __custom__: { zoom: { value: 8, source: 'bass', depth: 0.5 } } }
    eng.applyPreset(look({ effectParams: ofA }))
    eng.setCustomShader(zoomB, def1('zoom', 0, 1, 0.5), [], true)
    ok(uni(eng, 'zoom') === 0.5 && last.effectParams.__custom__?.zoom?.source !== 'bass', 'shader riscelto dopo un look di serie: prende i parametri di un altro, ' + JSON.stringify(last.effectParams.__custom__))
    eng.applyPreset(look({ customShader: 'void main() { rotto ', customParams: def1('zoom', 0, 10, 2), effectParams: ofA }))
    ok(uni(eng, 'zoom') === 0.5 && last.effectParams.__custom__?.zoom?.source !== 'bass', 'look con uno shader rifiutato: quello in onda ne prende i parametri, ' + JSON.stringify(last.effectParams.__custom__))

    // --- an ISF input called speed: TIME * speed runs at the slider's value, whatever the default
    for (const [dflt, value] of [[5, 5], [0.2, 0.2], [5, 2], [0, 3], [1, 2]]) {
      eng.setCustomShader(gls('speed', '/* ' + dflt + ' */ '), def1('speed', 0, 10, dflt), [], true)
      eng.setParamValue('speed', value)
      run(0.1, () => eng.renderFrame())   // the first frame catches up with the time since the last one
      const t0 = eng.effectTime
      run(1, () => eng.renderFrame())
      const rate = (eng.effectTime - t0) * uni(eng, 'speed')
      ok(Math.abs(rate - value) < 0.05 * value, 'speed con default ' + dflt + ' e cursore ' + value + ': TIME*speed avanza di ' + rate + ' al secondo')
    }
    eng.setCustomShader(gls('reactivity'), def1('reactivity', 0, 1, 0.25), [], true)
    eng.setParamValue('reactivity', 0.75)
    ok(uni(eng, 'reactivity') === 0.75, 'l\\'ingresso reactivity non arriva allo shader: ' + uni(eng, 'reactivity'))

    // --- names three.js declares on its own, defined again by an imported shader, buffer passes included
    const own = HEAD + 'vec3 cameraPosition = vec3(0.0); bool isOrthographic = false; float luminance(vec3 c) { return c.g; } mat3 viewMatrix(vec3 a) { return mat3(a, a, a); } void main() { gl_FragColor = vec4(luminance(vec3(0.0, 1.0, 0.0)) + cameraPosition.x + viewMatrix(vec3(0.0))[0].x); }'
    ok(eng.setCustomShader(own, []), 'shader con luminance() e cameraPosition rifiutato: ' + eng.getLastShaderError())
    ok(eng.setCustomShader('//!DJG_BUFFER A\\n' + own + '\\n//!DJG_MAIN\\n' + own, []), 'luminance() in un buffer rifiutata: ' + eng.getLastShaderError())
    ok(eng.setCustomShader(gls('luminance'), def1('luminance', 0, 1, 0.5), []) && uni(eng, 'luminance') === 0.5, 'ingresso luminance rifiutato: ' + eng.getLastShaderError())
    ok(eng.setCustomShader('#define luminance(c) dot(c, vec3(0.3))\\n' + HEAD + 'void main() { gl_FragColor = vec4(luminance(vec3(vUv, 0.0))); }', []), '#define luminance rifiutata: ' + eng.getLastShaderError())
    ok(eng.setCustomShader(HEAD + 'void main() { float l = luminance(vec3(vUv, 0.0)); gl_FragColor = vec4(l); }', []), 'la luminance() di three non si puo\\' piu\\' usare: ' + eng.getLastShaderError())
    const put = (main: string, top = '') => HEAD + top + ' void main() { gl_FragColor = vec4(0.0); ' + main + ' }'
    for (const src of [
      // three's own, next to a local, a parameter, a comment or a macro that only share its name
      put('float luminance = luminance(vec3(vUv, 0.0)); gl_FragColor.r = luminance;'),
      put('gl_FragColor.r = f(vec3(vUv, 0.0), luminance(vec3(1.0)));', 'float f(vec3 c, float luminance) { return c.x * luminance; }'),
      put('gl_FragColor.r = LUM(vec3(vUv, 0.0));', '// float luminance\\n#define LUM luminance\\n'),
      // the shader's own, whatever the type or the position in the list
      put('luminance(gl_FragColor.rgb);', 'void luminance(inout vec3 c) { c *= 0.5; }'),
      put('gl_FragColor = viewMatrix(1.0)[0];', 'mat4x4 viewMatrix(float a) { return mat4x4(a); }'),
      put('gl_FragColor.r = a * luminance;', 'float a = max(0.5, 1.0), luminance = 0.5;'),
    ]) ok(eng.setCustomShader(src, []), 'shader valido rifiutato: ' + src.slice(HEAD.length) + ' ' + eng.getLastShaderError())

    // --- same GLSL, new limits in the header: they reach the output window and come back with a look
    const out3: any = new Engine(mk(), { remote: true })
    const toOut = () => out3.applyRemoteState(structuredClone(eng.stateSnapshot()))
    eng.setCustomShader(zoomA, def1('zoom', 0, 1, 0.5), [], true); toOut()
    const narrow = eng.createPreset('stretto')
    let builds = 0
    const build3 = out3.setCustomShader
    out3.setCustomShader = function (...a: any[]) { builds++; return build3.apply(this, a) }
    toOut()
    ok(builds === 0, 'uscita: stesso shader ricompilato a ogni stato')
    eng.setCustomShader(zoomA, def1('zoom', 0, 5, 0.5), [], true)
    eng.setParamValue('zoom', 4); toOut()
    ok(uni(out3, 'zoom') === 4, 'uscita ferma sui limiti vecchi: ' + uni(out3, 'zoom'))
    eng.applyPreset(narrow)
    ok(eng.getParamDefs().find((p: any) => p.key === 'zoom').max === 1, 'il look non riporta i suoi limiti')

    // --- a shader this output's GPU refuses: one attempt, not one per snapshot, and one more when it comes back
    const refused = { ...structuredClone(eng.stateSnapshot()), customShader: 'void main() { rotto ' }
    toOut(); builds = 0
    for (let i = 0; i < 5; i++) out3.applyRemoteState(refused)
    ok(builds === 1 && out3.isUsingCustomShader(), 'shader rifiutato dall\\'uscita: ' + builds + ' compilazioni in 5 stati')
    toOut(); out3.applyRemoteState(refused)
    ok(builds === 2, 'shader rifiutato e poi riscelto: ' + builds + ' compilazioni, attese 2')
    out3.applyRemoteState({ ...refused, customShader: undefined }); out3.applyRemoteState(refused)
    ok(builds === 3, 'shader rifiutato, effetto di serie, di nuovo lui: ' + builds + ' compilazioni, attese 3')

    // --- pictures that land late: the last one asked for wins, not the last one read or decoded
    const foto = 'uniform sampler2D foto; ' + HEAD + 'void main() { gl_FragColor = texture2D(foto, vUv); }'
    const pic = (px: number) => { const c = document.createElement('canvas'); c.width = px; c.height = 1; c.getContext('2d')!.fillRect(0, 0, px, 1); return c.toDataURL() }
    const files: Record<string, string> = { '/a': pic(3), '/b': pic(5), '/c': pic(7) }
    const reads: (() => void)[] = []
    eng.readImage = (p: string) => new Promise(r => reads.push(() => r(files[p])))
    const flush = async () => { for (const go of reads.splice(0)) go(); await sleep(60) }
    const withPic = (p: string) => look({ customShader: foto, customParams: [], customImageInputs: ['foto'], customImagePaths: { foto: p } })
    eng.applyPreset(withPic('/a')); await flush()
    ok(eng.customImages.foto === files['/a'], 'immagine del look non caricata')
    eng.applyPreset(withPic('/b')); eng.applyPreset(withPic('/a')); await flush()
    ok(eng.customImages.foto === files['/a'], 'l\\'immagine del look rilasciato resta su quello a cui si e\\' tornati')
    eng.applyPreset(withPic('/b')); eng.setCustomImage('foto', files['/c'], '/c'); await flush()
    ok(eng.customImages.foto === files['/c'], 'l\\'immagine del look scavalca quella scelta a mano dopo')
    // the browser's load events, handed back in reverse order
    const listen = HTMLImageElement.prototype.addEventListener, late: (() => void)[] = []
    HTMLImageElement.prototype.addEventListener = function (this: any, type: string, fn: any, ...a: any[]) {
      return listen.call(this, type, type === 'load' ? (ev: Event) => late.push(() => fn.call(this, ev)) : fn, ...a)
    } as any
    eng.setCustomImage('foto', files['/a']); eng.setCustomImage('foto', files['/b'])
    HTMLImageElement.prototype.addEventListener = listen
    await sleep(100)
    ok(late.length === 2, 'decodifiche attese 2, viste ' + late.length)
    const wide = late.map(go => { go(); return eng.customTextures.foto?.image.width })
    late.reverse().forEach(go => go())
    ok(wide[1] === 5 && eng.customTextures.foto?.image.width === 5, 'vince la decodifica piu\\' lenta: larghezza ' + eng.customTextures.foto?.image.width + ', attesa 5')

    // --- a mapping for a key that is not a param: nothing written, least of all on Object.prototype
    eng.setEffect('plasma', { immediate: true })
    eng.setParamMapping('__proto__', 'bass', 1); eng.setParamMapping('inventato', 'bass', 1)
    ok(!('source' in {}) && !eng.paramState.plasma?.inventato, 'setParamMapping scrive su una chiave che non e\\' un parametro')
    delete (Object.prototype as any).source; delete (Object.prototype as any).depth

    // --- a look saved when the range was wider: drawn at today's limit
    eng.applyPreset(look({ effect: 'reaction', effectParams: { reaction: { feed: { value: 0.02, source: 'none', depth: 0.5 } } } }))
    const feed = eng.getParamDefs().find((p: any) => p.key === 'feed')
    ok(feed.min > 0.02 && eng.effParamValue(feed) === feed.min, 'look con Nutrimento fuori scala: allo shader arriva ' + eng.effParamValue(feed))

    // --- the beat clock follows the analyser's grid; a grid that stands still leaves it on the tempo alone
    const off2 = (eng.beatClock + 0.3) % 1
    let beats = 0
    run(10, () => { beats += 128 / 3600; d.beatPhase = (off2 + beats) % 1; eng.renderFrame() })
    const drift = eng.beatClock - d.beatPhase
    ok(Math.abs(drift - Math.round(drift)) < 0.02, 'uBeatClock fuori dalla griglia di ' + (drift - Math.round(drift)))
    const still = eng.beatClock
    run(5, () => eng.renderFrame())
    ok(Math.abs(eng.beatClock - still - 5 * 128 / 60) < 0.05, 'fase ferma: uBeatClock avanza di ' + (eng.beatClock - still) + ' battiti, attesi ' + 5 * 128 / 60)
    d.bpm = 140.4
    ok(eng.stateSnapshot().bpm === 140, 'BPM con i decimali nello snapshot: ' + eng.stateSnapshot().bpm)
    d.bpm = 128

    // --- the loop itself, on a rAF driven by hand and a renderFrame that only counts
    const realRaf = window.requestAnimationFrame.bind(window)
    let raf: FrameRequestCallback | null = null, byRaf = 0, byTimer = 0
    window.requestAnimationFrame = cb => { raf = cb; return 1 }
    eng.renderFrame = () => { eng.lastFrameAt = performance.now(); if (eng.rafDriven) byRaf++; else byTimer++ }
    await sleep(100)
    const tick = (ts: number) => { const cb = raf!; raf = null; cb(ts) }
    // a slow display (24 Hz) and a late GPU (20 fps): the timer must stay out of the way
    for (const ms of [41.7, 50]) {
      byRaf = byTimer = 0
      for (let i = 0; i < 20; i++) { tick(performance.now()); await sleep(ms) }
      ok(byRaf === 20 && byTimer <= 3, 'rAF ogni ' + ms + ' ms: ' + byTimer + ' fotogrammi in piu\\' dal timer')
    }
    // fast displays: about 60 fps drawn, and rAF always asked for again
    let ts = performance.now() + 1000
    for (const [hz, want] of [[60, 60], [75, 75], [90, 90], [100, 100], [120, 60], [144, 72]]) {
      byRaf = 0; ts += 1000
      for (let i = 0; i < hz; i++) tick(ts += 1000 / hz)
      ok(Math.abs(byRaf - want) <= 1, hz + ' Hz: ' + byRaf + ' fotogrammi al secondo, attesi ' + want)
    }
    byRaf = 0
    eng.loop(); eng.loop()
    ok(byRaf === 2, 'loop() senza timestamp (start) deve disegnare sempre')
    // skipped frames still prove rAF alive
    byTimer = 0
    ts += 1000; tick(ts)
    for (let i = 0; i < 20; i++) { tick(ts + 1); await sleep(20) }
    ok(byTimer <= 1, 'fotogrammi saltati: il timer crede rAF fermo, ' + byTimer)
    // rAF suspended (occluded window): the timer takes over
    byTimer = 0
    await sleep(1100)
    ok(byTimer >= 10, 'rAF fermo: il timer ha disegnato solo ' + byTimer + ' fotogrammi in un secondo')
    window.requestAnimationFrame = realRaf
    ;(window as any).__done = { n, fails, sim: !!chain, hapSkipped }
  } catch (e: any) {
    ;(window as any).__done = { n, fails: [...fails, 'eccezione: ' + (e?.stack || e)] }
  }
  console.log('PROBE_DONE')
})()
`)
writeFileSync(join(T, 'index.html'), '<!doctype html><html><body style="margin:0;background:#000"><script src="bundle.js"></script></body></html>')
writeFileSync(join(T, 'main.cjs'), `
const { app, BrowserWindow } = require('electron')
const fs = require('fs'), path = require('path')
app.dock?.hide()
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 340, height: 220, show: false, paintWhenInitiallyHidden: true,
    webPreferences: { backgroundThrottling: false } })
  win.webContents.on('console-message', (_e, _l, msg) => {
    if (msg === 'PROBE_DONE') win.webContents.executeJavaScript('JSON.stringify(window.__done)').then(j => {
      fs.writeFileSync(process.env.OUT, j); app.quit() })
  })
  setTimeout(() => app.quit(), 120000)
  await win.loadFile(path.join(__dirname, 'index.html'))
})
`)

await build({
  entryPoints: [join(T, 'harness.ts')], bundle: true, format: 'iife', outfile: join(T, 'bundle.js'),
  loader: { '.frag': 'text', '.vert': 'text', '.png': 'empty' }, logLevel: 'warning',
})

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
  console.error('check:enginestate — la finestra non ha dato un risultato (DEBUG=1 per i log)')
  process.exit(1)
} finally {
  rmSync(T, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
}
if (!res.sim) console.warn('  nota: nessuna simulazione multi-pass trovata, ripartenza di uFrame non verificata')
if (res.hapSkipped) console.warn('  nota: la GPU non ha le texture S3TC, caso HAP saltato')
if (res.fails.length) {
  for (const f of res.fails) console.error('  FAIL', f)
  process.exit(1)
}
console.log(`check:enginestate OK — ${res.n} controlli`)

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

    // --- the GPU process itself dies: pictures drawn once must come back too. WEBGL_lose_context
    // leaves the 2D canvases alone, this does not
    { const fill = (color: string) => { const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d')!; x.fillStyle = color; x.fillRect(0, 0, 32, 32); return c }
      const png = await (await new Promise<Blob>(r => fill('#0f0').toBlob(b => r(b!)))).arrayBuffer()
      const w = window as any, api = w.api, realFetch = window.fetch
      w.api = { readFile: async () => png }
      window.fetch = async () => new Response(png)
      const on: any = { foto: await eng.addOverlay('foto', fill('#0f0').toDataURL()), testo: eng.addTextOverlay('████', { color: '#00ff00' }),
        sequenza: await eng.addSequenceOverlay('seq', { kind: 'sequence', paths: ['/1.png'], fps: 25, beats: 0 }),
        sequenza2: await eng.addSequenceOverlay('seq2', { kind: 'sequence', paths: ['/1.png', '/2.png', '/3.png'], fps: 25, beats: 0 }) }
      on.gif = await eng.addOverlay('gif', fill('#0f0').toDataURL())
      Object.assign(on.gif, { _isGif: true, gifSync: 'free', _gifFrames: [0, 1].map(() => ({ imageData: fill('#0f0').getContext('2d')!.getImageData(0, 0, 32, 32), delay: 40 })) })
      eng.setImgbeatImages([{ name: 'i.png', path: '/i.png' }]); await sleep(200)
      const shows = (tex: any) => {
        const u = eng.overlayMaterial.uniforms, { width, height } = eng.rtB
        eng.renderer.setRenderTarget(eng.rtA); eng.renderer.setClearColor(0, 1); eng.renderer.clear(); eng.renderer.setRenderTarget(null)
        u.tDiffuse.value = eng.rtA.texture; u.tOverlay.value = tex; u.uOpacity.value = 1; u.uOverlayScale.value.set(1, 1); u.uOverlayOffset.value.set(0, 0); u.uDisplace.value = 0
        eng.renderPass(eng.overlayMaterial, eng.rtB)
        const px = new Uint8Array(width * height * 4); eng.renderer.readRenderTargetPixels(eng.rtB, 0, 0, width, height, px)
        return px.some((v, i) => i % 4 === 1 && v > 200)
      }
      const all = () => Object.entries({ ...on, imgbeat: { _texture: eng.imgbeatU.tImgs.value } }).filter(([, o]: any) => !shows(o._texture)).map(([k]) => k)
      ok(!all().length, 'prima della caduta della GPU gia\\' assenti: ' + all())
      let back = false
      canvas.addEventListener('webglcontextrestored', () => { back = true }, { once: true })
      console.log('KILL_GPU')
      for (let i = 0; i < 100 && !back; i++) await sleep(100)
      await sleep(1000)
      ok(back, 'il contesto non e\\' tornato dopo la caduta della GPU')
      ok(!all().length, 'dopo la caduta della GPU spariti: ' + all())
      for (const o of Object.values(on) as any[]) eng.removeOverlay(o.id)
      eng.setImgbeatImages([]); w.api = api; window.fetch = realFetch }

    // --- picture overlays: capped at 4096, shape kept, small ones untouched
    for (const [w, h, cw, ch] of [[100, 50, 100, 50], [8192, 200, 4096, 100], [9000, 1, 4096, 1]]) {
      const c = document.createElement('canvas'); c.width = w; c.height = h
      const x = c.getContext('2d')!; x.fillStyle = '#0f0'; x.fillRect(0, 0, w, h)
      const o = await eng.addOverlay('foto', c.toDataURL())
      const pic = o._texture.image, px = pic.data.slice(-8, -4)
      ok(pic.width === cw && pic.height === ch && o._aspect === w / h && px[1] > 250 && px[3] > 250, 'immagine ' + w + 'x' + h + ': ' + pic.width + 'x' + pic.height + ', proporzioni ' + o._aspect + ', angolo ' + [...px])
      eng.removeOverlay(o.id)
    }

    // --- mesh model and imgbeat pictures: a page with no file access still gets the whole state,
    // an unreadable file is said and does not stay in the state as if it were on air
    { const w = window as any, api = w.api, a = { name: 'a.obj', path: '/a.obj' }, b = { name: 'b.obj', path: '/b.obj' }
      const pic = new OffscreenCanvas(4, 4); pic.getContext('2d')!.fillRect(0, 0, 4, 4)
      const png = await (await pic.convertToBlob()).arrayBuffer()
      let reads = 0
      const files: any = { '/a.obj': new TextEncoder().encode('v 0 0 0\\nv 1 0 0\\nv 0 1 0\\nf 1 2 3\\n').buffer, '/b.obj': new ArrayBuffer(0), '/i.png': png }
      delete w.api
      out.applyRemoteState({ ...eng.stateSnapshot(), meshModel: a, blackout: true })
      ok(out.blackout === true, 'pagina OBS: col modello 3D il blackout non arriva')
      out.applyRemoteState({ ...eng.stateSnapshot(), meshModel: null, blackout: false })
      w.api = { readFile: async (p: string) => { reads++; if (!files[p]) throw new Error('assente'); return files[p] } }
      const said: string[] = []
      eng.onMediaError = (name: string) => said.push(name)
      await eng.setMeshModelFile(a)
      for (const again of ['', ' (di nuovo)']) {
        const threw = await eng.setMeshModelFile(b).then(() => false, () => true)
        ok(threw && eng.getMeshModel() === a && last.meshModel === a, 'modello illeggibile dato per caricato' + again)
      }
      ok(reads === 3, 'modello illeggibile: il secondo tentativo non rilegge il file, letture ' + reads)
      out.applyRemoteState({ ...last, meshModel: a }); await sleep(50)
      reads = 0
      for (let i = 0; i < 3; i++) { out.applyRemoteState({ ...last, meshModel: b }); await sleep(20) }
      ok(reads === 1, 'uscita: modello illeggibile riletto a ogni stato, letture ' + reads)
      out.applyRemoteState({ ...last, meshModel: a }); await sleep(20)
      ok(reads === 1 && out.getMeshModel() === a, 'uscita: il modello gia\\' in onda riletto dopo uno illeggibile, letture ' + reads)
      eng.applySettings({ meshModel: b }); await sleep(50)
      ok(String(said) === 'b.obj' && eng.getMeshModel() === a, 'modello salvato illeggibile senza avviso: ' + said)
      said.length = 0
      eng.setImgbeatImages([{ name: 'x.heic', path: '/x.heic' }, { name: 'i.png', path: '/i.png' }]); await sleep(200)
      ok(String(said) === 'x.heic' && eng.getImgbeatImages().map((i: any) => i.name).join() === 'i.png' && last.imgbeatImages.length === 1 && eng.imgbeatU.uImgCount.value === 1,
        'imgbeat: immagine illeggibile in elenco ' + said + ' / ' + eng.getImgbeatImages().map((i: any) => i.name))
      eng.setImgbeatImages([]); await eng.setMeshModelFile(null)
      eng.onMediaError = null; w.api = api }

    { const svg = await eng.addOverlay('logo', 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 5"><path d="M0 0h10v5H0z" fill="lime"/></svg>'))
      const p = svg._texture.image
      ok(p.width === 2048 && p.height === 1024 && p.data[1] > 250, 'SVG senza dimensioni: ' + p.width + 'x' + p.height)
      eng.removeOverlay(svg.id) }

    // --- the overlay pass itself, on a flat background
    { const W = eng.rtA.width, H = eng.rtA.height, u = eng.overlayMaterial.uniforms
      const draw = (o: any, bg: number, over: object = {}, tex = null as any) => {
        eng.renderer.setRenderTarget(eng.rtA); eng.renderer.setClearColor(bg, 1); eng.renderer.clear(); eng.renderer.setRenderTarget(null)
        const s = { opacity: 1, scale: 1, displace: 0, ...over }
        u.tDiffuse.value = tex ?? eng.rtA.texture; u.tOverlay.value = o._texture
        u.uOpacity.value = s.opacity; u.uOverlayScale.value.set(s.scale, s.scale); u.uOverlayOffset.value.set(0, 0); u.uDisplace.value = s.displace
        eng.renderPass(eng.overlayMaterial, eng.rtB)
        const px = new Uint8Array(W * H * 4); eng.renderer.readRenderTargetPixels(eng.rtB, 0, 0, W, H, px); return px
      }
      const min = (px: Uint8Array) => { let m = 255; for (let i = 0; i < px.length; i += 4) m = Math.min(m, px[i]); return m }
      const text = eng.addTextOverlay('Ago')
      ok(min(draw(text, 0xffffff)) >= 254, 'testo bianco su bianco: alone scuro, minimo ' + min(draw(text, 0xffffff)))
      eng.removeOverlay(text.id)
      // wider than a texture can be: drawn smaller, same shape
      const max = eng.renderer.capabilities.maxTextureSize, long = eng.addTextOverlay('█'.repeat(400)), lp = long._texture.image
      ok(draw(long, 0).some((v, i) => i % 4 === 0 && v > 200), 'testo lunghissimo assente dal muro: ' + lp.width + ' px, limite ' + max)
      ok(lp.width <= max && Math.abs(lp.width / lp.height / long._aspect - 1) < 0.02 && long.source.size === 120, 'testo lunghissimo: proporzioni ' + lp.width + 'x' + lp.height + ' / ' + long._aspect)
      eng.removeOverlay(long.id)
      // lines 2 px thick every 64 on 2048 rows, drawn over a fraction of them: each one must leave a trace
      const c = document.createElement('canvas'); c.width = 64; c.height = 2048
      const x = c.getContext('2d')!; x.fillStyle = '#fff'
      for (let y = 20; y < 2048; y += 64) x.fillRect(0, y, 64, 2)
      const lines = await eng.addOverlay('righe', c.toDataURL()), out1 = draw(lines, 0, { scale: 0.2 })
      let seen = 0
      const row = (k: number) => Math.floor(H * (0.4 + 0.2 * k / 32))
      for (let k = 0; k < 32; k++) { let m = 0; for (let y = row(k); y < row(k + 1); y++) m = Math.max(m, out1[(y * W + (W >> 1)) * 4]); if (m >= 6) seen++ }
      ok(seen === 32, 'logo rimpicciolito: righe sottili rimaste ' + seen + ' su 32')
      eng.removeOverlay(lines.id)
      // displace follows the opacity
      const g = document.createElement('canvas'); g.width = 64; g.height = 1
      const gx = g.getContext('2d')!; for (let i = 0; i < 64; i++) { gx.fillStyle = 'rgb(' + i * 4 + ',0,0)'; gx.fillRect(i, 0, 1, 1) }
      const ramp = await eng.addOverlay('rampa', g.toDataURL())
      const flat = draw(ramp, 0, { opacity: 0, displace: 0 }, ramp._texture), mid = (H >> 1) * W * 4 + (W >> 2) * 4
      const bent = draw(ramp, 0, { displace: 1 }, ramp._texture), faded = draw(ramp, 0, { displace: 1, opacity: 0 }, ramp._texture)
      ok(Math.abs(bent[mid] - flat[mid]) > 4 && Math.abs(faded[mid] - flat[mid]) <= 1, 'displace con opacita\\' 0: ' + [flat[mid], bent[mid], faded[mid]])
      eng.removeOverlay(ramp.id) }

    // --- webcam unplugged / video file gone while on air: hidden and announced once, by the console only
    const streamOf = () => { const c = document.createElement('canvas'); c.width = c.height = 16; c.getContext('2d')!.fillRect(0, 0, 16, 16); return c.captureStream(30) }
    if (!navigator.mediaDevices) Object.defineProperty(navigator, 'mediaDevices', { value: {} })
    let asked: any = null
    navigator.mediaDevices.getUserMedia = async c => { asked = c!.video; return streamOf() }
    const srcOf = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src')!
    const lost: any[] = []
    window.addEventListener('djg:overlay-lost', (e: any) => lost.push(e.detail))
    const end = (o: any) => o.source.kind === 'webcam' ? o._video.srcObject.getVideoTracks()[0].dispatchEvent(new Event('ended')) : o._video.dispatchEvent(new Event('error'))
    // no file protocol here: a src that "loads" is a stream
    Object.defineProperty(HTMLMediaElement.prototype, 'src', { ...srcOf, set(this: HTMLMediaElement) { this.srcObject = streamOf() } })
    try {
      for (const source of [{ kind: 'webcam' }, { kind: 'video', path: '/x/a.mp4' }]) {
        const o = await eng.addVideoOverlay('sorgente', source)
        if (source.kind === 'webcam') ok(asked.width?.ideal === 1920 && asked.height?.ideal === 1080 && !('deviceId' in asked), 'webcam aperta senza chiedere il 1080p ' + JSON.stringify(asked))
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
    if (msg === 'KILL_GPU') process.kill(app.getAppMetrics().find(m => m.type === 'GPU').pid, 'SIGKILL')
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

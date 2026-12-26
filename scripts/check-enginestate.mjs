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
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { cleanTmp } from './clean-tmp.mjs'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const T = mkdtempSync(join(tmpdir(), 'djg-engstate-'))

writeFileSync(join(T, 'harness.ts'), `
import { Engine } from ${JSON.stringify(join(REPO, 'src/engine/Engine'))}
import { captureThumb, getThumb } from ${JSON.stringify(join(REPO, 'src/renderer/fxThumbs'))}
import { makeThumb } from ${JSON.stringify(join(REPO, 'src/renderer/looks'))}
import { applyScene } from ${JSON.stringify(join(REPO, 'src/renderer/vjScene'))}
import { MappingPanel } from ${JSON.stringify(join(REPO, 'src/renderer/components/MappingPanel/MappingPanel'))}
import { createElement } from ${JSON.stringify(join(REPO, 'node_modules/react'))}
import { createRoot } from ${JSON.stringify(join(REPO, 'node_modules/react-dom/client'))}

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

    // --- a tempo set by hand is not a reading for the track-change detector
    eng.trackChange.refBpm = 140; eng.trackChange.candBpm = 128
    eng.audioAnalyzer.setBpmMode('manual')
    await frames()
    ok(eng.trackChange.refBpm === 0 && eng.trackChange.candBpm === 0, 'il BPM a mano e\\' entrato nel rilevatore del cambio canzone: ' + eng.trackChange.refBpm)
    eng.audioAnalyzer.setBpmMode('auto')
    eng.trackChange.pauseSince = 1; eng.trackChange.held = 'x'
    eng.resetTrackChange()
    ok(eng.trackChange.pauseSince === -1 && eng.trackChange.held === null, 'l\\'avvio della scaletta porta con se\\' la pausa di prima')

    // --- Pulsar: a shorter Flusso slider, the same saved mapping, on the desk and on the wall
    const flowOf = (e: any) => { e.smoothEnergy = 0.4; return e.effParamValue(e.getParamDefs().find((d: any) => d.key === 'flow')) }
    const macro = eng.intensity
    eng.setIntensity(0)
    eng.setEffect('pulsar', { immediate: true })   // as an Auto VJ scene: setters, no sanitizer
    eng.setParamValue('flow', 0.05)
    eng.setParamMapping('flow', 'energy', 0.3)
    out.applyRemoteState(structuredClone(last))
    ok(Math.abs(flowOf(eng) - 0.23) < 1e-6, 'Flusso di Pulsar mappato: ' + flowOf(eng) + ', era 0.23')
    ok(out.getParamState('flow').depth === 0.3 && flowOf(out) === flowOf(eng), 'Flusso di Pulsar diverso sul proiettore: ' + flowOf(out))
    eng.setIntensity(macro)
    eng.setEffect('tunnel', { immediate: true })

    // --- effect ids off the table's prototype
    const before = eng.getCurrentEffect(), deckB = eng.getDeckBEffect()
    for (const id of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) { eng.setEffect(id); eng.setDeckBEffect(id) }
    ok(eng.getCurrentEffect() === before && eng.getDeckBEffect() === deckB, 'un id del prototipo e\\' passato')
    eng.applyRecommendedMapping('constructor')
    ok(await frames() > 3, 'id del prototipo ferma i frame')

    // --- Velocita\\' only where it moves something; a saved value there is ignored, not an error
    const keys = () => eng.getParamDefs().map((d: any) => d.key)
    eng.applyPreset(look({ effect: 'spiral', effectParams: { spiral: { speed: { value: 2, source: 'energy', depth: 0.5 } } } }))
    ok(eng.getCurrentEffect() === 'spiral' && !keys().includes('speed') && keys().includes('reactivity'), 'spiral mostra Velocita\\': ' + keys())
    ok(await frames() > 3, 'speed salvata su spiral ferma i frame')
    eng.setEffect('tunnel', { immediate: true })
    ok(keys().includes('speed'), 'tunnel senza Velocita\\': ' + keys())

    // --- beat sync: queued by hand, immediate for the Auto VJ / idle
    eng.setEffect('tunnel', { immediate: true })
    eng.setTransitionBeatSync(true)
    eng.setEffect('plasma')
    ok(eng.getCurrentEffect() === 'tunnel', 'con il beat sync la scelta a mano non e\\' in coda')
    ok(eng.getPendingEffect() === 'plasma', 'la scelta in coda non si legge')
    eng.setEffect('rings', { immediate: true })
    ok(eng.getPendingEffect() === null, 'coda letta anche dopo immediate')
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

    // --- a look out of somebody's file: every emit still works, quantities stay in range
    eng.applyPreset(look({ post: Array(2000).fill('bloom'), postAmounts: { bloom: 9 }, motionBlur: 2, maskSoft: 50, grade: { contrast: -1000, saturation: 'x', vignette: 0.5 },
      customShader: 'uniform vec3 uColor1;\\nvoid main() { gl_FragColor = vec4(uColor1, 1.0); }', customParams: 'abc', customImageInputs: 'abc' }))
    ok(eng.isUsingCustomShader(), 'look ostile: lo shader valido non e\\' in onda')
    let hostile = ''
    try { eng.setBlackout(true); eng.createPreset('panic') } catch (e: any) { hostile = String(e?.message || e) }
    ok(!hostile && last.blackout === true, 'look ostile: BLACK non arriva all\\'uscita ' + hostile)
    eng.setBlackout(false)
    ok(JSON.stringify(eng.getPostChain()) === '[{"id":"bloom","amount":1}]', 'look ostile: catena ' + eng.getPostChain().length)
    const hg = eng.getGrade()
    ok(eng.getMotionBlur() === 0.95 && eng.getMaskSoft() === 1 && hg.contrast === 0 && hg.saturation === 1.1 && hg.vignette === 0.5, 'look ostile: ' + eng.getMotionBlur() + ' ' + JSON.stringify(hg))
    eng.applySettings({ activeEffect: 'tunnel', activePost: ['bloom', 'bloom'], motionBlur: 7, grade: { contrast: null, exposure: 99 } } as any)
    ok(eng.getPostChain().length === 1 && eng.getMotionBlur() === 0.95 && eng.getGrade().contrast === 0 && eng.getGrade().exposure === 2, 'impostazioni salvate fuori scala: ' + JSON.stringify(eng.getGrade()))
    eng.applySettings({ activeEffect: 'tunnel', activePost: [], motionBlur: 0, grade: { contrast: 1.05, saturation: 1.1, vignette: 0.25, lift: 0, exposure: 1.1 } } as any)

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

    // --- interrupted transition: the side that weighs more stays on the wall, the one just dropped does not flash up
    eng.setTransitionDuration(3)
    eng.setEffect('plasma')
    await sleep(300)
    { const a = eng.transitionOldMaterial
      eng.setEffect('rings')
      ok(a && eng.transitionOldMaterial === a && eng.transitionProgress === 0 && last.transition?.fromEffect === 'tunnel', 'transizione interrotta all\\'inizio: il muro salta sull\\'effetto scartato')
      eng.transitionProgress = 0.7
      const b = eng.mainMaterial
      eng.setEffect('plasma')
      ok(eng.transitionOldMaterial === b && last.transition?.fromEffect === 'rings', 'transizione interrotta oltre la meta\\': deve uscire l\\'effetto entrato') }
    // --- changes always closer than half the duration (a fast sequence): every effect still gets the wall in turn
    eng.setTransitionDuration(0); eng.setEffect('tunnel'); eng.setTransitionDuration(3)
    { const out = []
      for (const id of ['plasma', 'rings', 'spiral', 'tunnel', 'plasma', 'rings', 'spiral']) { eng.setEffect(id); out.push(last.transition?.fromEffect); eng.transitionProgress = 0.47 }
      ok(new Set(out).size === 4 && out[1] === out[0] && out.slice(2).every((e, i) => e !== out[i + 1]), 'cambi fitti: il muro resta fermo su ' + out.join(' ')) }
    eng.setTransitionDuration(0); eng.setEffect('tunnel')
    ok(!eng.transitionOldMaterial && eng.transitionProgress === -1, 'taglio secco a transizione in corso: resta l\\'effetto uscente')

    // --- leaving a custom shader waits for the beat and fades like any other change, back to the effect under it too
    eng.setCustomShader('void main() { gl_FragColor = vec4(0.0, 1.0, 0.0, 1.0); }', [])
    eng.setTransitionBeatSync(true); eng.setTransitionDuration(3)
    eng.setEffect('tunnel')
    ok(eng.isUsingCustomShader() && last.customShader, 'uscita dallo shader custom fuori dal beat')
    await sleep(2300)
    ok(!eng.isUsingCustomShader() && !last.customShader && eng.transitionProgress >= 0, 'ritorno all\\'effetto sotto lo shader: taglio secco, progress ' + eng.transitionProgress)
    eng.setTransitionBeatSync(false); eng.setTransitionDuration(0); eng.setEffect('rings'); eng.setEffect('tunnel')

    // --- the outgoing effect keeps its own Reazione
    eng.setParamValue('reactivity', 0)
    await sleep(100)
    eng.setTransitionDuration(3); eng.setEffect('plasma'); eng.setParamValue('reactivity', 2)
    await sleep(200)
    ok(eng.transitionOldMaterial?.uniforms.uBass.value === 0 && eng.mainMaterial.uniforms.uBass.value > 0.5, 'Reazione dell\\'uscente: uBass ' + eng.transitionOldMaterial?.uniforms.uBass.value + ', entrante ' + eng.mainMaterial.uniforms.uBass.value)
    eng.setParamValue('reactivity', 1)
    eng.setTransitionDuration(0); eng.setEffect('tunnel'); eng.setParamValue('reactivity', 1)

    // --- boot restore: one emit, whole, with the saved transition; colour speed and cycle palettes emit too
    const kept = structuredClone(last)
    e0 = emits
    eng.applySettings({ ...kept, activeEffect: 'plasma', activePost: ['bloom'], brightness: 0.3, crossfade: 0.4, transitionDuration: 1.5 })
    ok(emits === e0 + 1, 'ripristino: ' + (emits - e0) + ' emit, il primo a meta\\'')
    ok(last.activeEffect === 'plasma' && last.brightness === 0.3 && last.crossfade === 0.4 && last.transitionDuration === 1.5, 'ripristino, ultimo stato: durata ' + last.transitionDuration + ', master ' + last.brightness)
    eng.setColorTransitionSpeed(0.8)
    ok(Math.abs(last.colorSpeed - 0.8) < 1e-6, 'velocita\\' colori non emessa: ' + last.colorSpeed)
    eng.setCyclePalettes([['#111111', '#222222', '#333333'], ['#444444', '#555555', '#666666']])
    ok(last.cycle.palettes.length === 2, 'palette del ciclo non emesse')
    eng.applySettings({ ...kept, activeEffect: 'tunnel' })

    // --- an output opened during a freeze: the show's palette at once, the capture only when things have arrived
    { const late: any = new Engine(mk(), { remote: true })
      const st = { ...structuredClone(last), frozen: true, colors: ['#ff0000', '#00ff00', '#0000ff'] }
      late.applyRemoteState(st)
      ok(String(late.getCurrentColors()) === String(st.colors), 'uscita nuova: palette ' + late.getCurrentColors())
      late.renderFrame(); late.applyRemoteState(st); late.renderFrame()
      ok(!late.isFrozen(), 'uscita nuova: congelato il primo fotogramma')
      await sleep(2100)
      late.renderFrame()
      ok(late.isFrozen(), 'uscita nuova: FREEZE mai applicato')
      late.applyRemoteState({ ...st, frozen: false })
      ok(!late.isFrozen(), 'uscita nuova: FREEZE non si toglie')
      late.applyRemoteState(st)
      ok(late.isFrozen(), 'uscita gia\\' avviata: FREEZE in ritardo')
      late.dispose() }

    // --- a thumbnail is not taken off two blended effects
    eng.setTransitionDuration(1); eng.setEffect('plasma')
    await sleep(100)
    await captureThumb(eng)
    ok(!getThumb('plasma'), 'miniatura catturata a meta\\' dissolvenza')
    await sleep(1200)
    await captureThumb(eng)
    ok(getThumb('plasma'), 'miniatura mai catturata a dissolvenza finita')
    eng.setTransitionDuration(0); eng.setEffect('tunnel')

    // --- a sequence step's transition is for that step alone, on the beat too
    eng.setTransitionDuration(3)
    eng.applyPreset(look({ effect: 'rings' }), 'wipe-left')
    ok(last.transition?.type === 'wipe-left' && last.transitionType === 'crossfade', 'transizione del passo: ' + last.transition?.type + ', impostazione ' + last.transitionType)
    eng.setTransitionBeatSync(true)
    eng.applyPreset(look({ effect: 'plasma' }), 'radial')
    await sleep(2300)
    ok(eng.getCurrentEffect() === 'plasma' && last.transition?.type === 'radial', 'transizione del passo in coda sul beat: ' + last.transition?.type)
    eng.setTransitionBeatSync(false)
    eng.applyPreset(look({ effect: 'tunnel' }))
    ok(last.transition?.type === 'crossfade', 'il passo senza transizione eredita ' + last.transition?.type)
    eng.setTransitionDuration(0); eng.setEffect('rings'); eng.setEffect('tunnel')

    // --- resetParams: the params a scene does not name go back to default, the other effects keep theirs
    eng.setParamValue('speed', 0.6); eng.setParamMapping('speed', 'energy', 0.8)
    eng.setEffect('plasma'); eng.setParamValue('speed', 0.6); eng.setParamMapping('speed', 'energy', 0.8)
    eng.resetParams?.()
    ok(eng.getParamState('speed').value === 1 && eng.getParamState('speed').source === 'none', 'resetParams: speed ' + JSON.stringify(eng.getParamState('speed')))
    eng.setEffect('tunnel')
    ok(eng.getParamState('speed').value === 0.6, 'resetParams ha toccato un altro effetto')
    eng.resetParams?.()

    // --- leaving an imported shader for the effect underneath it fades, on both windows
    { const wall: any = new Engine(mk(), { remote: true })
    ok(eng.setCustomShader('void main() { gl_FragColor = vec4(1.0); }', [], []), 'lo shader di prova non compila')
    wall.applyRemoteState(last)
    ok(wall.isUsingCustomShader(), 'l\\'output non ha lo shader importato')
    eng.setTransitionDuration(3)
    eng.setEffect('tunnel', { immediate: true })
    wall.applyRemoteState(last)
    ok(eng.transitionProgress >= 0, 'dallo shader importato all\\'effetto sotto: taglio netto sulla console')
    ok(wall.transitionProgress >= 0, 'dallo shader importato all\\'effetto sotto: taglio netto sull\\'output')
    ok(!eng.isUsingCustomShader() && !wall.isUsingCustomShader(), 'lo shader importato e\\' rimasto in onda')
    wall.dispose()
    eng.setEffect('plasma'); eng.setTransitionDuration(0); eng.setEffect('tunnel') }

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

    // --- an imported shader with a trail goes on through a step of the render scale, and starts over with a new output size
    { const acc = (read: string) => '//!DJG_BUFFER A\\nprecision highp float; varying vec2 vUv; uniform sampler2D tBufferA; uniform vec2 uResolution; uniform float uFrame;\\n'
        + '#define IMG_PIXEL(i,c) texture2D(i,(c)/uResolution)\\n'
        + 'void main() { gl_FragColor = vec4((uFrame < 0.5 ? 0.0 : ' + read + '.r) + 0.01 * (1.0 + vUv.x), 0.0, 0.0, 1.0); }'
      const size = eng.outputWidth
      const chainOf = () => eng.chains.get(eng.mainMaterial)
      const mid = () => { const b = chainOf().buffers.get('A').read, px = new Uint16Array(4)
        eng.renderer.readRenderTargetPixels(b, b.width >> 1, b.height >> 1, 1, 1, px)
        const h = px[0]; return (1 + (h & 1023) / 1024) * 2 ** ((h >> 10) - 15) }   // half float, positive and normal here
      ok(eng.setCustomShader(acc('texture2D(tBufferA, vUv)'), []), 'shader con scia rifiutato: ' + eng.getLastShaderError())
      rescale(1)
      for (let i = 0; i < 30; i++) eng.renderFrame()
      const before = mid(), f0 = chainOf().frames, w0 = chainOf().buffers.get('A').read.width
      const seen = eng.renderer.getRenderTarget()
      rescale(0.7)
      const after = mid(), b = chainOf().buffers.get('A')
      ok(eng.renderer.getRenderTarget() === seen, 'passo di scala: il render target non torna quello di prima')
      ok(before > 0.4 && Math.abs(after / before - 1) < 0.01, 'passo di scala: la scia passa da ' + before + ' a ' + after)
      ok(b.read.width < w0 && b.read.width === b.write.width && b.read.texture.type === b.write.texture.type && chainOf().sizes[0].x === b.read.width, 'passo di scala: buffer ' + w0 + ' -> ' + b.read.width + '/' + b.write.width)
      ok(chainOf().frames === f0 && f0 >= 30, 'passo di scala: uFrame da ' + f0 + ' a ' + chainOf().frames)
      eng.renderFrame()
      ok(mid() > after && chainOf().frames === f0 + 1, 'dopo il passo di scala la scia non continua: ' + mid())
      const step = () => { for (const v of [0.5, 0.9]) { rescale(v); eng.renderFrame() } }
      step()
      const tex = eng.renderer.info.memory.textures
      for (let i = 0; i < 10; i++) step()
      ok(eng.renderer.info.memory.textures === tex, '20 passi di scala: texture da ' + tex + ' a ' + eng.renderer.info.memory.textures)
      eng.setRenderSize(eng.outputWidth / 2, eng.outputHeight / 2)
      ok(chainOf().frames === 0, 'uscita di altra misura: la simulazione non riparte')
      eng.setRenderSize(size, size * 9 / 16)
      eng.renderFrame()
      eng.sliceW = 0.5; eng.setRenderSize(eng.outputWidth, eng.outputHeight)
      ok(chainOf().frames === 0, 'altro taglio di scena: la simulazione non riparte')
      eng.sliceW = 1; eng.setRenderSize(eng.outputWidth, eng.outputHeight)
      // a texel at a fixed address is a memory: averaged with its neighbours it would be another number
      ok(eng.setCustomShader(acc('IMG_PIXEL(tBufferA, vec2(0.5))'), []), 'shader con IMG_PIXEL rifiutato: ' + eng.getLastShaderError())
      rescale(1); eng.renderFrame(); rescale(0.7)
      ok(chainOf().frames === 0, 'IMG_PIXEL: la memoria va riscritta, non ricampionata')
      ok(eng.setCustomShader(acc('texture2D(tBufferA, vec2(0.5, 1.5) / uResolution)'), []), 'shader con indirizzo fisso rifiutato: ' + eng.getLastShaderError())
      rescale(1); eng.renderFrame(); rescale(0.7)
      ok(chainOf().frames === 0, 'texture2D a un indirizzo fisso: la memoria va riscritta, non ricampionata')
      rescale(1); eng.setEffect('plasma', { immediate: true }) }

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
    eng.perfScale = 1
    // --- the ceiling is on the pixels: a wide wall keeps its size, a tall one does not cost three times as much
    out.perfScale = 1; out.perfCooldown = 1e9
    for (const [e, w, h, want] of [[out, 5760, 1080, '5760x1080'], [out, 3840, 2160, '3840x2160'], [out, 7680, 4320, '3840x2160'],
      [eng, 1920, 1080, '1920x1080'], [eng, 3840, 2160, '1920x1080'], [eng, 2160, 3840, '1080x1920']] as const) {
      e.setRenderSize(w, h)
      const got = e.rtA.width + 'x' + e.rtA.height
      ok(got === want, (e === out ? 'uscita ' : 'anteprima ') + w + 'x' + h + ': buffer ' + got + ', attesi ' + want)
    }
    // --- reel armed: the preview canvas has the pixels of the scene, at the size of the panel
    const panel = document.createElement('div'); panel.style.cssText = 'width:320px;height:180px'
    canvas.replaceWith(panel); panel.append(canvas)
    eng.setRenderSize(1920, 1080); eng.handleResize()
    const plain = canvas.width + 'x' + canvas.height + ' ' + canvas.style.width
    eng.setPreviewFullRes(true)
    ok(plain === '320x180 320px' && canvas.width === 1920 && canvas.height === 1080 && canvas.style.width === '320px' && canvas.style.height === '180px',
      'reel armato: canvas ' + canvas.width + 'x' + canvas.height + ' mostrato a ' + canvas.style.width + ', prima ' + plain)
    eng.setPreviewFullRes(false)
    ok(canvas.width + 'x' + canvas.height + ' ' + canvas.style.width === plain, 'reel spento: canvas ' + canvas.width + 'x' + canvas.height)
    panel.replaceWith(canvas)
    // --- a LED ribbon must not ask for a grid wider than the GPU can make
    eng.setRenderSize(7680, 64)
    ok(eng.simSize(1, 360, 0)[0] <= eng.renderer.capabilities.maxTextureSize, 'nastro 7680x64: griglia larga ' + eng.simSize(1, 360, 0)[0])
    // --- a cropped output draws the whole scene, and a trim tick with the same crop empties nothing
    out.setRenderSize(1920, 1080)
    out.setSlice({ src: [0.5, 0, 0.5, 1] })
    ok(out.rtA.width === 3840 && out.rtA.height === 1080, 'mezza uscita 1080p: scena ' + out.rtA.width + 'x' + out.rtA.height)
    ok(out.simSize(1, 360, 0)[0] === 1280, 'mezza uscita: griglia larga ' + out.simSize(1, 360, 0)[0])
    let sized = 0; const size0 = out.setRenderSize
    out.setRenderSize = function (w: number, h: number) { sized++; return size0.call(this, w, h) }
    out.setSlice({ src: [0, 0, 0.5, 1], gamma: 1.2 })
    ok(sized === 0, 'stesso taglio di scena: i buffer vengono rifatti lo stesso')
    delete out.setRenderSize
    out.setSlice({ src: [0, 0, 1, 1], gamma: 1 })
    eng.setRenderSize(ow, oh)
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

    // --- deck B on a clip still loading: what was on screen stays; black only if nothing was
    const clipsOf = (k: number) => Array.from({ length: k }, (_, i) => ({ path: '/c' + i + '.webm', name: 'c' + i, bpm: 128 }))
    const deckLit = () => { const px = new Uint8Array(4 * 64 * 64); eng.renderer.readRenderTargetPixels(eng.rtDeckB, 0, 0, 64, 64, px); return px.some((v, i) => i % 4 !== 3 && v > 8) }
    let ticks = 0
    eng.setEffect('tunnel'); eng.setDeckBEffect('plasma'); eng.setCrossfade(1)
    eng.tickDeckVideo = () => { ticks++; return null }
    eng.renderFrame()
    eng.setVideoDeck({ enabled: true, clips: clipsOf(2) })
    eng.renderFrame()
    ok(deckLit(), 'fader tutto su B, da Effetto a Video: nero finche\\' la clip non e\\' pronta')
    eng.setFreeze(true); eng.renderFrame()
    ticks = 0
    for (let i = 0; i < 5; i++) eng.renderFrame()
    ok(ticks === 5, 'FREEZE: la clip corrente non si carica durante la pausa, ' + ticks + ' su 5')
    eng.setFreeze(false); eng.renderFrame()
    ok(deckLit(), 'rilascio del FREEZE con la clip in caricamento: nero')
    eng.setBlackout(true); ticks = 0; eng.renderFrame()
    ok(ticks === 1, 'BLACK: la clip corrente non si carica durante la pausa')
    eng.setBlackout(false); eng.renderFrame()
    ok(!deckLit(), 'rilascio del BLACK: torna il fotogramma vecchio del deck B')

    // --- a look remembers whether deck B was on the effect or on the clips
    { const onClip = eng.createPreset('clip')
      eng.setVideoDeck({ enabled: false })
      const onEffect = eng.createPreset('effetto')
      eng.applyPreset(onClip)
      ok(eng.getVideoDeck().enabled && eng.getVideoDeck().clips.length === 2, 'look salvato in Video richiamato in Effetto')
      eng.applyPreset(onEffect)
      ok(!eng.getVideoDeck().enabled, 'look salvato in Effetto richiamato in Video')
      eng.setVideoDeck({ enabled: true })
      const { deckBVideo, ...old } = onEffect; void deckBVideo
      eng.applyPreset(old)
      ok(eng.getVideoDeck().enabled, 'un look vecchio, senza il campo, ha cambiato il deck B') }

    // --- the Auto VJ's clip: pushes the mix to deck B, the user's fader and switch stay as they are
    { const frame = eng.getWhiteTexture()
      const wall: any = new Engine(mk(), { remote: true })
      for (const e of [eng, wall]) e.tickDeckVideo = () => e.deckOnVideo() ? frame : null
      const step = (e: any, fps: number, s: number) => { for (let i = 0; i < Math.round(fps * s); i++) e.stepClipShow(1 / fps) }
      const near = (a: number, b: number) => Math.abs(a - b) < 0.01
      eng.setVideoDeck({ enabled: false, clips: clipsOf(3), clip: 0 }); eng.setBlendMode('mix'); eng.setCrossfade(0.04)
      wall.applyRemoteState(structuredClone(last)); eng.renderFrame(); wall.renderFrame()
      const saved = () => JSON.stringify([eng.getCrossfade(), eng.getVideoDeck().enabled, eng.createPreset('x').crossfade, eng.createPreset('x').deckBVideo, last.crossfade, last.videoDeck.enabled])
      const user = saved(), e0 = emits
      eng.setClipShow(true, 2, 1)
      eng.stepClipShow(1)
      ok(eng.clipK === 0, 'clip non ancora pronta: la dissolvenza parte sul nero')
      wall.applyRemoteState(structuredClone(last))
      for (const e of [eng, wall]) e.clipFrame(128)
      step(eng, 60, 1); step(wall, 30, 1)
      ok(near(eng.clipK, 0.5) && near(wall.clipK, 0.5) && near(eng.deckMix(), 0.52), 'clip a meta\\' rampa: ' + eng.clipK + ' a 60 fps, ' + wall.clipK + ' a 30')
      eng.renderFrame()
      ok(eng.deckMixMaterial.uniforms.uMix.value > 0.5 && eng.getVideoDeck().clip === 1, 'la clip non arriva al mix')
      ok(emits === e0 + 1, 'stati emessi per una rampa: ' + (emits - e0))
      ok(saved() === user, 'la clip dell\\'Auto VJ e\\' entrata nei valori dell\\'utente: ' + saved())
      const late: any = new Engine(mk(), { remote: true })
      late.applyRemoteState(structuredClone(last))
      ok(late.clipK === 1, 'uscita aperta a meta\\' clip: parte da ' + late.clipK)
      step(eng, 60, 2)
      const bar = eng.prevBarPhase, bars = eng.videoDeck
      eng.videoDeck = { ...bars, enabled: true, barsPerClip: 1 }; eng.prevBarPhase = 0.99; eng.renderFrame()
      ok(eng.videoDeck.clip === 1, 'le battute cambiano la clip scelta dall\\'Auto VJ')
      eng.videoDeck = bars; eng.prevBarPhase = bar
      eng.setClipShow(false, 0); eng.stepClipShow(0.016); eng.renderFrame()
      ok(eng.clipK === 0 && !eng.deckOnVideo() && near(eng.deckMixMaterial.uniforms.uMix.value, 0.04), 'taglio: la clip resta sul muro')
      wall.applyRemoteState(structuredClone(last)); wall.stepClipShow(0.016)
      ok(wall.clipK === 0, 'taglio: la clip resta sul proiettore')
      // --- no picture is taken with the clip on it, on the ramps either: the fader still says A
      const shot = getThumb('tunnel')
      eng.setClipShow(true, 0, 1); eng.clipFrame(128); eng.stepClipShow(0.016)
      ok(eng.getCrossfade() < 0.05 && eng.isClipOnAir() && eng.getCurrentEffect() === 'tunnel', 'miniature: la clip di prova non copre l\\'effetto')
      await captureThumb(eng)
      ok(getThumb('tunnel') === shot, 'miniatura catturata con la clip dell\\'Auto VJ sopra')
      ok(await makeThumb(eng) === (shot ?? ''), 'look salvato con la clip dell\\'Auto VJ nella miniatura')
      eng.setClipShow(false, 60); eng.stepClipShow(0.016)
      await captureThumb(eng)
      ok(eng.isClipOnAir() && getThumb('tunnel') === shot, 'miniatura catturata mentre la clip esce')
      eng.setClipShow(false, 0); eng.stepClipShow(0.016)
      await captureThumb(eng)
      ok(getThumb('tunnel') && getThumb('tunnel') !== shot, 'miniatura mai catturata a clip tolta')
      ok((await makeThumb(eng)).startsWith('data:image/jpeg'), 'look senza miniatura a clip tolta')
      // whoever puts a hand on the deck, or a look: off at once, nothing left lit
      let hands = 0
      eng.onDeckHand = () => { hands++ }
      const plain = eng.createPreset('x')
      const { crossfade: _c, ...oldLook } = plain; void _c
      const doors: [string, () => void][] = [
        ['crossfader', () => eng.setCrossfade(0)], ['fusione', () => eng.setBlendMode('mix')], ['deck B', () => eng.setVideoDeck({ clip: 0 })],
        ['look', () => eng.applyPreset(plain)], ['look senza crossfader', () => eng.applyPreset(oldLook)], ['sessione', () => eng.applySettings(structuredClone(last))],
      ]
      for (const [name, act] of doors) {
        eng.setClipShow(true, 0, 1); eng.clipFrame(128); eng.stepClipShow(0.016)
        ok(eng.clipK === 1 && !eng.getVideoDeck().enabled, name + ': la clip non era accesa')
        wall.applyRemoteState(structuredClone(last)); wall.clipFrame(128); wall.stepClipShow(0.016)
        const h = hands; act()
        wall.applyRemoteState(structuredClone(last))
        ok(eng.clipK === 0 && eng.getClipShow() === null && !eng.deckOnVideo() && hands > h, name + ' a meta\\' clip: deck B ancora acceso')
        ok(wall.clipK === 0 && !wall.deckOnVideo(), name + ' a meta\\' clip: proiettore ancora sulla clip')
      }
      eng.onDeckHand = null
      eng.tickDeckVideo = () => null
      eng.setVideoDeck({ enabled: true, clips: clipsOf(2) }); eng.setCrossfade(1)   // as the cases below expect it
      late.dispose(); wall.dispose() }

    // --- a 16:9 clip on a portrait wall keeps its proportions: the sides are cropped, not squeezed in
    { const c = document.createElement('canvas'); c.width = 320; c.height = 180
      const x = c.getContext('2d')!; x.fillStyle = '#f00'; x.fillRect(0, 0, 320, 180); x.fillStyle = '#00f'; x.fillRect(0, 0, 80, 180)
      const o = await eng.addOverlay('clip', c.toDataURL())
      const left = () => { const px = new Uint8Array(4); eng.renderer.readRenderTargetPixels(eng.rtDeckB, 4, 20, 1, 1, px); return String([...px.slice(0, 3)]) }
      const [w, h] = [eng.outputWidth, eng.outputHeight]
      eng.setRenderSize(1080, 1920); eng.blitDeckClip(o._texture)
      const tall = left()
      eng.setRenderSize(w, h); eng.blitDeckClip(o._texture)
      const s = eng.passthroughMaterial.uniforms.uScale.value
      ok(tall === '255,0,0' && left() === '0,0,255' && s.x === 1 && s.y === 1, 'clip 16:9 in verticale: a sinistra ' + tall + ', in 16:9 ' + left() + ', scala lasciata a ' + s.x + ',' + s.y)
      eng.removeOverlay(o.id) }

    // --- transparency of a HAP clip: deck A shows through; an effect on B stays opaque whatever alpha it writes
    if (eng.renderer.extensions.get('WEBGL_compressed_texture_s3tc')) {
      const clear = new Uint8Array(16 * 16)
      for (let i = 0; i < 16; i++) clear.set([0, 0, 0, 0, 0, 0, 0, 0, 0xe0, 0x07], i * 16)   // DXT5: alpha 0 over green
      const hap: any = { frame: { format: 'dxt5', data: clear }, bufferTime: 1, width: 16, height: 16, status: 'hap', dispose() {} }
      eng.teardownDeckHap(); eng.deckHap = hap; eng.uploadHapTexture(hap)
      eng.setCrossfade(1)
      eng.tickDeckVideo = () => eng.deckHapTex
      eng.renderFrame()
      const mixed = () => { eng.renderPass(eng.deckMixMaterial, eng.rtTransition); const px = new Uint8Array(4); eng.renderer.readRenderTargetPixels(eng.rtTransition, 20, 20, 1, 1, px); return px[1] }
      eng.renderer.setRenderTarget(eng.rtA); eng.renderer.clear()
      eng.deckMixMaterial.uniforms.tDeckA.value = eng.rtA.texture
      const seen = mixed()
      ok(seen === 0, 'clip HAP trasparente: copre il deck A, verde ' + seen)
      eng.tickDeckVideo = () => null
      eng.renderFrame()
      ok(eng.deckMixMaterial.uniforms.uBAlpha.value === 1, 'ultimo fotogramma HAP tenuto: la trasparenza cambia')
      eng.setVideoDeck({ enabled: false }); eng.setCrossfade(0.5); eng.renderFrame()
      ok(eng.deckMixMaterial.uniforms.uBAlpha.value === 0, 'effetto sul deck B: il suo alpha buca il deck')
      eng.teardownDeckHap()
    }
    delete eng.tickDeckVideo
    eng.setVideoDeck({ enabled: false, clips: [] }); eng.setCrossfade(0)

    // --- a seek slower than 250 ms: it must finish, not start again at every frame
    { const v: any = { seeking: true, readyState: 1, duration: 20, currentTime: 3, playbackRate: 1, paused: false, pause() {}, removeAttribute() {} }
      const clip = { path: '/lenta.mp4', name: 'l', bpm: 128 }
      eng.videoDeck = { ...eng.videoDeck, enabled: true, clips: [clip], clip: 0, clipStartBeat: eng.beatClock - 20 }
      eng.deckVideo = v; eng.deckVideoPath = clip.path; eng.deckNotHap.add(clip.path); eng.deckVideoSeek = true
      eng.tickDeckVideo(128)
      ok(v.currentTime === 3 && eng.deckVideoSeek, 'seek in corso riavviato a ' + v.currentTime)
      v.seeking = false; eng.tickDeckVideo(128)
      ok(Math.abs(v.currentTime - 20 * 60 / 128) < 0.1 && !eng.deckVideoSeek, 'seek finito: la clip non si aggancia, ' + v.currentTime)
      eng.videoDeck = { ...eng.videoDeck, enabled: false, clips: [] }
      eng.deckVideo = null; eng.deckVideoPath = ''; eng.deckNotHap.clear() }

    // --- a sequence folder imported again: same path, new files, new player
    { const seqClip = (dir: string) => ({ path: '/seq', name: 's', bpm: 128, fps: 30, frames: [dir + '/1.png', dir + '/2.png'] })
      eng.tickDeckSeq(seqClip('/a')); const first = eng.deckSeq
      eng.tickDeckSeq(seqClip('/a')); ok(eng.deckSeq === first, 'sequenza: lettore ricreato a ogni fotogramma')
      eng.tickDeckSeq(seqClip('/b')); ok(eng.deckSeq !== first, 'cartella reimportata: resta il lettore vecchio')
      eng.tickDeckVideo(128) }

    // --- a clip that could not be read is not "not HAP": it is probed again
    { const clips = [{ path: '/staccata.mov', name: 'x', bpm: 128 }]
      eng.setVideoDeck({ enabled: true, clips, clip: 0 }); eng.tickDeckVideo(128)
      await sleep(200)
      const p = eng.deckHap
      ok(p?.status === 'not-hap' && !eng.deckNotHap.size, 'disco scollegato: clip segnata non HAP, ' + p?.status)
      eng.setVideoDeck({ clips }); eng.tickDeckVideo(128)
      ok(eng.deckHap && eng.deckHap !== p, 'lista cambiata: la clip non viene risondata')
      eng.setVideoDeck({ enabled: false, clips: [] }); eng.tickDeckVideo(128) }

    // --- the output keeps the frame list it already has when a snapshot leaves it out
    { const frames = ['/s/1.png', '/s/2.png'], deck = { ...eng.getVideoDeck(), clips: [{ path: '/s', name: 's', bpm: 128, frames }] }
      out.applyRemoteState({ ...last, videoDeck: deck })
      out.applyRemoteState({ ...last, videoDeck: { ...deck, clips: [{ ...deck.clips[0], bpm: 140, frames: [] }] } })
      const c = out.getVideoDeck().clips[0]
      ok(c.bpm === 140 && c.frames.length === 2, 'uscita: elenco dei fotogrammi perso, ' + JSON.stringify(c))
      out.applyRemoteState({ ...last }) }

    // --- WebGL context lost and restored
    eng.setEffect('reaction')   // a multi-pass simulation, if this build has one
    await sleep(300)
    const chain = [...eng.chains.values()][0]
    eng.setFreeze(true)
    await sleep(200)
    const gl = eng.renderer.getContext(), ext = gl.getExtension('WEBGL_lose_context')
    let leds = 0
    eng.setPixelMap({ cols: 8, rows: 2, fps: 60 }); eng.onPixelFrame = () => { leds++ }
    for (let i = 0; i < 30 && leds < 3; i++) await sleep(100)   // a loaded machine takes longer than one window
    ok(leds > 2, 'pixel map: nessun frame')
    ext.loseContext()
    await sleep(300)
    ok(eng.isContextLost() && eng.health().includes('ctxLost=true'), 'contesto perso non riportato')
    ok(eng.isFlashLimit() && !eng.flash, 'limitatore dei lampi: passaggi o contatori vivi a contesto perso')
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
    leds = 0
    for (let i = 0; i < 30 && leds < 3; i++) await sleep(100)
    ok(leds > 2, 'pixel map ferma dopo il ripristino del contesto')
    ok(eng.flash?.gate.at.length === 576 && eng.flash.missed === 0 && eng.flash.gate.ref.some((v: number) => v > 0), 'limitatore dei lampi: non misura dopo il ripristino, persi ' + eng.flash?.missed)

    // --- pixel map pace: 60 Hz with 0.3 ms of jitter, ten seconds a rate
    { const real = eng.renderer.readRenderTargetPixelsAsync, clock = performance.now, paces: string[] = []
      let sampled = 0, t = 1e6
      await sleep(50); eng.pixelBusy = false
      eng.renderer.readRenderTargetPixelsAsync = () => { sampled++; return new Promise(() => {}) }
      performance.now = () => t
      for (const fps of [25, 30, 50, 60]) {
        eng.setPixelMap({ cols: 8, rows: 2, fps }); sampled = 0
        for (let i = 0; i < 600; i++) { t = 1e6 * fps + i * 1000 / 60 + ((i * 7919) % 13 / 6 - 1) * 0.3; eng.pixelBusy = false; eng.samplePixelMap() }
        paces.push((sampled / 10).toFixed(1))
        ok(Math.abs(sampled / 10 - fps) < 1, 'pixel map a ' + fps + ' fps: ' + sampled / 10)
      }
      performance.now = clock; eng.renderer.readRenderTargetPixelsAsync = real; eng.pixelBusy = false
      eng.onPixelFrame = null; eng.setPixelMap(null) }

    // --- keystone on the control canvas (what reel, recording and screenshot copy): only while Mapping is open
    { const host = document.body.appendChild(document.createElement('div')), root = createRoot(host)
      const outputs: any = [{ keystone: [0.1, 0.1, 0.9, 0.1, 1, 1, 0, 1] }]
      root.render(createElement(MappingPanel, { engine: eng, outputs, onChange() {}, selected: 0, onSelect() {} }))
      await sleep(100)
      const head = host.querySelector('.panel-header') as HTMLElement
      ok(!eng.isKeystoneActive(), 'keystone sul canvas con Mapping chiuso')
      head.click(); await sleep(100)
      ok(eng.isKeystoneActive(), 'Mapping aperto: anteprima senza keystone')
      head.click(); await sleep(100)
      ok(!eng.isKeystoneActive(), 'keystone rimasto dopo aver chiuso Mapping')
      root.unmount(); host.remove() }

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

    // --- a playlist's graphic is born with its values: an update later reaches the outputs after 33 ms
    {
      const prevApi = window.api, sent: any[] = []
      const init = { opacity: 0.4, scale: 1.2, offsetX: 0.3, offsetY: undefined }
      ;(window as any).api = { sendOverlayAdd: (o: any) => sent.push(o), sendOverlayRemove() {} }
      const c = document.createElement('canvas'); c.width = c.height = 2
      const born = [eng.addTextOverlay('testo', {}, 'nato-t', init), await eng.addOverlay('foto', c.toDataURL(), 'nato-i', init)]
      window.api = prevApi
      for (const o of [...born, ...sent]) ok(String([o.opacity, o.scale, o.offsetX, o.offsetY]) === '0.4,1.2,0.3,0', 'grafica nata fuori posto: ' + [o.id, o.opacity, o.scale, o.offsetX, o.offsetY])
      ok(sent.length === 2, 'aggiunte spedite alle uscite: ' + sent.length)
      for (const o of born) eng.removeOverlay(o.id)
    }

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
      const back = await eng.addVideoOverlay('torna', { kind: 'video', path: '/x/a.mp4' }, undefined, { scale: 0.4, visible: false, blend: 'screen', fade: 0 })
      ok(String([back.opacity, back.scale, back.visible, back.blend, back.fade]) === '1,0.4,false,screen,0', 'video ripreso nato diverso: ' + [back.opacity, back.scale, back.visible, back.blend, back.fade])
      eng.removeOverlay(back.id)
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
    // --- the ceiling found under a heavy deck B goes when the fader is back on A, and stays while the load does
    eng.setActivePosts([]); eng.setMotionBlur(0); eng.setTransitionDuration(0)
    eng.setCrossfade(0.5)
    Object.assign(eng, { perfScale: 1, perfCeil: 1, perfCooldown: 0, perfClimbAt: 0, perfEmaMs: 1000 / 60, perfSpikeLast: false, rafDriven: true })
    // the GPU holds 70% with both decks on, everything with one
    const load = (seconds: number) => {
      let t = performance.now()
      performance.now = () => t
      try { for (let i = 0; i < seconds * 60; i++) { t += eng.crossfade > 0 && eng.perfScale > 0.7 ? 24 : 1000 / 60; eng.updatePerfScale() } }
      finally { skew = t - realNow(); performance.now = () => realNow() + skew }
    }
    load(40)
    const held = eng.perfScale
    ok(held <= 0.7 && eng.perfCeil < 1, 'carico pesante: scala ' + held + ', tetto ' + eng.perfCeil)
    load(60)
    ok(eng.perfScale === held, 'carico fermo: la scala ritenta, da ' + held + ' a ' + eng.perfScale)
    eng.setCrossfade(0); load(1); eng.setCrossfade(0.5); load(1)
    ok(eng.perfCeil < 1, 'un tocco al fader azzera il tetto')
    eng.setCrossfade(0); load(30)
    ok(eng.perfScale === 1, 'fader tornato su A: la scala resta a ' + eng.perfScale)
    eng.setRenderSize(eng.outputWidth, eng.outputHeight)
    eng.perfCooldown = 1e9
    const cell = document.createElement('canvas'); cell.width = cell.height = 2
    const gif = await eng.addOverlay('gif', cell.toDataURL())
    Object.assign(gif, { _isGif: true, _gifFrameIndex: 0, _gifFrames: Array.from({ length: 1000 }, () => ({ imageData: new ImageData(2, 2), delay: 40 })) })
    eng.updateOverlay(gif.id, { gifSync: 'free' })
    run(10, () => eng.renderFrame())
    ok(Math.abs(gif._gifFrameIndex - 250) <= 2, 'GIF libera a 25 fps: ' + gif._gifFrameIndex + ' fotogrammi in 10 s, attesi 250')
    // 50 fps GIF on a 30 Hz projector: frames are skipped, the speed is the GIF's
    for (const g of gif._gifFrames) g.delay = 20
    const at30 = gif._gifFrameIndex
    let half = 0
    run(10, () => { if (half++ % 2) eng.renderFrame() })
    ok(Math.abs(gif._gifFrameIndex - at30 - 500) <= 2, 'GIF libera a 50 fps su uscita a 30 Hz: ' + (gif._gifFrameIndex - at30) + ' fotogrammi in 10 s, attesi 500')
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

    // --- an Auto VJ scene with an imported shader: refused on a drop until compiled, left with the fade asked for
    { const src = HEAD + 'uniform float giro; void main() { gl_FragColor = vec4(giro, 0.2, 0.1, 1.0); }'
      const mine: any = { effect: 'plasma', phase: 'break', posts: [], shader: { frag: src, params: def1('giro', 0, 2, 0.5) }, params: { giro: { value: 1.5, source: 'none' } } }
      eng.setEffect('tunnel', { immediate: true })
      ok(!applyScene(eng, mine, { type: 'crossfade', seconds: 0 }) && !eng.isUsingCustomShader(), 'scena con shader mai compilato entrata sul drop')
      ok(applyScene(eng, mine, { type: 'crossfade', seconds: 1 }) && eng.getCustomShaderSource() === src && eng.getParamState('giro').value === 1.5, 'scena con shader non applicata')
      const stock: any = { effect: 'tunnel', phase: 'groove', posts: [] }   // the effect that was under the shader
      applyScene(eng, stock, { type: 'crossfade', seconds: 1 })
      ok(!eng.isUsingCustomShader() && eng.transitionProgress === 0 && eng.transitionLive.duration === 1 && eng.transitionOldMaterial?.uniforms.giro, 'dallo shader all\\'effetto senza la dissolvenza chiesta')
      ok(applyScene(eng, mine, { type: 'crossfade', seconds: 0 }), 'shader gia\\' compilato rifiutato sul drop')
      ok(!applyScene(eng, { ...mine, shader: { frag: 'void main() { rotto ' } }, { type: 'crossfade', seconds: 1 }) && eng.getCustomShaderSource() === src, 'shader rotto: la scena e\\' passata') }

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
    // --- an Auto VJ scene saved without a picture: not the one of the shader before, same input name
    { const wall: any = new Engine(mk(), { remote: true })
      const sync = async () => { wall.applyRemoteState(structuredClone(eng.stateSnapshot())); await sleep(60) }
      const shown = (e: any) => [e.customImages.foto ?? '', e.mainMaterial.uniforms.foto.value === e.getWhiteTexture(), e.customTextures.foto !== undefined].join()
      await sync()
      ok(shown(wall) === files['/c'] + ',false,true', 'uscita senza l\\'immagine: ' + shown(wall))
      const other = foto + ' // un altro', scene = (path: string) => { eng.batch(() => applyScene(eng, { effect: 'plasma', phase: 'groove', posts: [], shader: { frag: other, params: [], images: { foto: path } } }, { type: 'crossfade', seconds: 1 })) }
      scene(''); await sync()
      ok(eng.getCustomShaderSource() === other && shown(eng) === ',true,false', 'scena senza immagine: resta ' + shown(eng))
      ok(shown(wall) === ',true,false', 'scena senza immagine, sul proiettore: resta ' + shown(wall))
      scene('/a'); scene(''); await flush()
      ok(shown(eng) === ',true,false', 'immagine chiesta dalla scena prima arrivata su quella che non ne ha')
      // the same for a look: saved with no picture, it comes back with none; one not in the library is kept, no path can bring it back
      const empty = eng.createPreset('senza')
      ok(empty.customImagePaths?.foto === '', 'look senza immagine: percorsi ' + JSON.stringify(empty.customImagePaths))
      eng.applyPreset(withPic('/a')); await flush(); eng.applyPreset(structuredClone(empty)); await flush(); await sync()
      ok(shown(eng) === ',true,false' && shown(wall) === shown(eng), 'look senza immagine: resta ' + shown(eng))
      eng.setCustomImage('foto', files['/c'])
      const loose = eng.createPreset('fuori libreria')
      ok(!('foto' in (loose.customImagePaths ?? {})), 'immagine fuori libreria presa per nessuna immagine')
      eng.setEffect('plasma'); eng.applyPreset(loose); await flush()
      ok(shown(eng).startsWith(files['/c']), 'look rilasciato: persa l\\'immagine scelta a mano')
      scene('/b'); await flush(); await sync()
      ok(shown(eng) === files['/b'] + ',false,true' && shown(wall) === shown(eng), 'scena con immagine: ' + shown(eng))
      wall.dispose() }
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

    // --- output window: the beat phase moves on every frame between two packets, never past the turn, and stands still with the control's
    let bp = 0.1
    const packet = (over: object = {}) => out.setAudioData({ bass: 0.5, mid: 0.5, high: 0.4, energy: 0.5, beatPulse: 0, bpm: 128, beatDetected: false, beatPhase: bp % 1, barPhase: (bp / 4) % 1, ...over })
    run(0.05, () => out.renderFrame())
    let f = 0, gaps = 0, back = 0, prev = 0
    run(1, () => {
      if (f++ % 2 === 0) { packet(); prev = Math.min(prev, bp % 1) }
      out.renderFrame(); bp += 128 / 3600
      if (out.beatPhase === prev && prev < 0.999) gaps++
      if (out.beatPhase < prev && prev < 0.95) back++
      prev = out.beatPhase
    })
    ok(!gaps && !back, 'uscita, fase del beat: ferma per ' + gaps + ' fotogrammi, indietro per ' + back)
    bp = 0.98; packet(); run(0.05, () => out.renderFrame())
    ok(out.beatPhase === 0.999, 'uscita: la fase gira da sola prima del pacchetto: ' + out.beatPhase)
    bp = 0.5; packet(); packet(); run(0.05, () => out.renderFrame())
    ok(out.beatPhase === 0.5, 'uscita: la fase ferma della console avanza lo stesso: ' + out.beatPhase)

    // --- a stall of the control alone: its clocks keep the time that went by, or they pull the output's back
    const t1 = eng.effectTime, b1 = eng.beatClock
    skew += 1000; eng.renderFrame()
    ok(eng.effectTime - t1 > 0.99 && eng.beatClock - b1 > 1.9, 'console ferma 1 s: uTime avanza di ' + (eng.effectTime - t1).toFixed(2) + ' s, il beat di ' + (eng.beatClock - b1).toFixed(2))

    // --- the first draw of an effect: one line in the log when it is slow, none when it is not. Clock by hand: it only moves where the test says
    { const now = performance.now, api = window.api, lines: string[] = [], validate = eng.validateMaterial, drawFx = eng.drawEffect
      let t = now(), cost = 0
      performance.now = () => t
      window.api = { ...api, logToFile: (tag: string, m: string) => lines.push(tag + ' ' + m) }
      const said = () => lines.splice(0).join(' | ')
      const run = (e: any, gaps: number[]) => { for (const g of gaps) { t += g; e.rafDriven = true; e.renderFrame() } }
      eng.validateMaterial = function (m: any) { t += cost; return validate.call(this, m) }
      eng.drawEffect = function (m: any, rt: any) { t += cost; cost = 0; return drawFx.call(this, m, rt) }
      const src = (c: string) => '//!DJG_BUFFER A\\nvoid main() { gl_FragColor = vec4(' + c + '); }'
      try {
        eng.setActivePosts([]); eng.setCrossfade(0); run(eng, [16, 16, 16]); lines.length = 0
        cost = 30   // two passes of 30 ms: over the threshold only together
        eng.setCustomShader(src('0.1'), []); cost = 0; run(eng, [16, 16, 16])
        let l = said()
        ok(l === 'firstdraw [FirstDraw] custom 60 ms, console', 'shader importato pesante: ' + l)
        cost = 30; eng.setCustomShader(src('0.1'), [])
        cost = 10; eng.setCustomShader(src('0.2'), []); cost = 0; run(eng, [16, 16, 16])
        l = said(); ok(!l, 'shader ricaricato o leggero: ' + l)
        const show = (e: any, id: string, js: number, gaps: number[]) => {
          e.drawnOnce.delete(id); e.setEffect(id, { immediate: true }); cost = js; run(e, gaps); return said() }
        eng.setTransitionDuration(0)
        l = show(eng, 'plasma', 5, [16, 16, 16, 200]); ok(!l, 'effetto leggero: ' + l)
        l = show(eng, 'waves', 80, [16, 16, 16]); ok(l.startsWith('firstdraw [FirstDraw] waves 80 ms') && !l.includes('|'), 'primo disegno lento: ' + l)
        l = show(eng, 'rings', 5, [16, 16, 120, 16]); ok(l === 'firstdraw [FirstDraw] rings 5 ms, fotogramma più lungo 120 ms, console', 'GPU in ritardo: ' + l)
        eng.setEffect('plasma', { immediate: true }); eng.setEffect('rings', { immediate: true }); cost = 80; run(eng, [16, 200, 16])
        l = said(); ok(!l, 'secondo disegno dello stesso effetto: ' + l)
        Object.defineProperty(document, 'hidden', { value: true, configurable: true })
        l = show(eng, 'moire', 80, [16, 200, 16]); ok(!l, 'finestra nascosta: ' + l)
        delete (document as any).hidden
        ok(!eng.firstDraws.length && !eng.neverDrawn.size, 'dopo il terzo fotogramma resta da misurare ' + eng.firstDraws.length + ', da disegnare ' + eng.neverDrawn.size)
        out.drawEffect = eng.drawEffect
        out.setBlackout(false); l = show(out, 'moire', 80, [16, 16, 16]); ok(l.startsWith('output/firstdraw ') && l.endsWith(', uscita'), 'uscita: ' + l)
        delete out.drawEffect
      } finally {
        delete eng.validateMaterial; delete eng.drawEffect; window.api = api
        skew = t - realNow(); performance.now = () => realNow() + skew
      } }

    // --- 30 Hz display: what has a memory runs two steps a frame, so trails and simulations keep their 60 Hz speed
    const steps30 = (id: string, isf = false) => {
      eng.setEffect(id, { immediate: true })
      if (isf) eng.setCustomShader('//!DJG_BUFFER A\\nvoid main() { gl_FragColor = vec4(1.0); }', [])
      eng.renderFrame()
      const c = eng.chains.get(eng.mainMaterial), f0 = c?.frames
      eng.renderFrame()
      return c && c.frames - f0
    }
    const trailLeft = (post: boolean, frames: number) => {   // luma of a white field, some frames after it went black
      eng.setActivePosts(post ? ['feedback'] : []); eng.setMotionBlur(post ? 0 : 0.9)
      if (post) eng.setPostAmount('feedback', 0.5)
      // one shader and a param: loading a second one can resize the targets and wipe the history by itself
      eng.setCustomShader('uniform float lume; void main() { gl_FragColor = vec4(vec3(lume), 1.0); }', [{ key: 'lume', label: 'Lume', min: 0, max: 1, default: 1 }])
      eng.perfCooldown = 1e9; eng.setParamValue('lume', 1); for (let i = 0; i < 3; i++) eng.renderFrame()
      eng.setParamValue('lume', 0); for (let i = 0; i < frames; i++) eng.renderFrame()
      const px = new Uint8Array(4), rt = post ? eng.rtPrev : eng.rtAccum
      eng.renderer.readRenderTargetPixels(rt, rt.width >> 1, rt.height >> 1, 1, 1, px)
      return px[0]
    }
    for (const hz of [60, 30]) {
      eng.setDisplayHz(hz)
      const want = hz === 30 ? 2 : 1
      for (const id of ['smoke', 'reaction', 'swarm']) ok(steps30(id) === want, id + ' a ' + hz + ' Hz: ' + steps30(id) + ' passi, attesi ' + want)
      ok(steps30('particles') === 1, 'particles a ' + hz + ' Hz: il pass senza memoria va ripetuto una volta sola')
      ok(steps30('plasma', true) === 1, 'ISF a ' + hz + ' Hz: deve restare a un passo per fotogramma, ' + steps30('plasma', true))
    }
    for (const post of [true, false]) {
      eng.setDisplayHz(60); const at60 = trailLeft(post, 8)
      eng.setDisplayHz(30); const at30 = trailLeft(post, 4)
      ok(at60 > 60 && Math.abs(at60 - at30) <= 6, (post ? 'feedback' : 'motion blur') + ' dopo 133 ms: ' + at60 + ' a 60 Hz, ' + at30 + ' a 30 Hz')
    }
    eng.setDisplayHz(60); eng.setActivePosts([]); eng.setMotionBlur(0); eng.setEffect('tunnel', { immediate: true })

    // --- deck A's speed and reactivity stay on deck A: B in full view keeps its clock and its audio
    eng.setEffect('tunnel', { immediate: true }); eng.setDeckBEffect('plasma'); eng.setCrossfade(1)
    eng.setParamValue('speed', 0); eng.setParamValue('reactivity', 0)
    eng.renderFrame()
    const uB = eng.deckBMaterial.uniforms, tB = uB.uTime.value, tA = eng.effectTime
    run(1, () => eng.renderFrame())
    ok(Math.abs(uB.uTime.value - tB - 1) < 0.02 && uB.uBass.value > 0.3, 'Velocita\\' e Reazione di A a 0: il deck B avanza di ' + (uB.uTime.value - tB).toFixed(2) + ' s in 1 s, uBass ' + uB.uBass.value.toFixed(2))
    ok(eng.effectTime === tA && eng.mainMaterial.uniforms.uBass.value === 0, 'il deck A non segue piu\\' i suoi cursori: ' + (eng.effectTime - tA))
    eng.setBeatRoll(4)
    const r0 = eng.deckB.effectTime
    run(1, () => eng.renderFrame())
    ok(eng.deckB.effectTime - r0 < 0.13, 'beat-roll: il deck B non si ripete, ' + (eng.deckB.effectTime - r0))
    eng.setBeatRoll(0)
    out.applyRemoteState(eng.stateSnapshot())
    packet({ effectTime: 500, effectTimeB: 900 }); out.renderFrame()
    ok(Math.abs(out.deckBMaterial.uniforms.uTime.value - 900) < 0.3, 'uscita: l\\'orologio del deck B non arriva, ' + out.deckBMaterial.uniforms.uTime.value)
    eng.setParamValue('speed', 1); eng.setParamValue('reactivity', 1); eng.setCrossfade(0)

    // --- beat roll on Phantom: the loop never holds the swap of light and dark; other effects keep the loop they had
    const rollSpan = (fx: string, frac: number, div: number) => {
      eng.setEffect(fx, { immediate: true }); eng.beatClock = 40 + frac
      eng.setBeatRoll(div)
      let lo = Infinity, hi = -Infinity
      run(1, () => { eng.renderFrame(); lo = Math.min(lo, eng.beatClock); hi = Math.max(hi, eng.beatClock) })
      eng.setBeatRoll(0)
      return [lo - 40, hi - 40]
    }
    for (const frac of [0, 0.02, 0.5, 0.9, 0.95]) for (const div of [4, 8, 16]) {
      const [lo, hi] = rollSpan('opticon', frac, div)
      ok(lo >= 0.3 - 1e-9 && hi < 1, 'Phantom, roll 1/' + div + ' premuto a ' + frac + ': il ciclo va da ' + lo.toFixed(2) + ' a ' + hi.toFixed(2))
    }
    ok(rollSpan('tunnel', 0.95, 4)[1] > 1.1, 'roll su un altro effetto: il ciclo non doveva cambiare')

    // the same on the wall, which gets the clock over IPC (about every 33 ms, a few ms late) and runs on by itself in between
    const wallSpan = (fx: string, frac: number, div: number, hz: number) => {
      eng.setEffect(fx, { immediate: true }); out.applyRemoteState(eng.stateSnapshot())
      const api = window.api, mail: { at: number; p: any }[] = []
      window.api = { ...api, sendAudioData: (p: any) => mail.push({ at: performance.now() + 5, p: structuredClone(p) }) }
      eng.beatClock = 40 + frac - 0.2
      let lo = Infinity, hi = -Infinity, ms = 0, nextOut = 0
      const step = () => {   // 60 Hz control; the output draws on its own refresh, up to the control's next frame
        eng.renderFrame()
        const now = performance.now()
        for (ms += 1000 / 60; nextOut < ms; nextOut += 1000 / hz) {
          performance.now = () => now + nextOut - (ms - 1000 / 60)
          while (mail.length && mail[0].at <= performance.now()) out.setAudioData(mail.shift()!.p)
          out.renderFrame()
          const v = out.mainMaterial.uniforms.uBeatClock.value
          lo = Math.min(lo, v); hi = Math.max(hi, v)
        }
      }
      const drive = (frames: number) => { for (let i = 0; i < frames; i++) run(1 / 60, step) }
      try {
        while (eng.beatClock < 40 + frac - 0.04) drive(1)
        eng.setBeatRoll(div)
        drive(6)   // the first roll packet is on its way: from here on, only the loop
        lo = Infinity; hi = -Infinity; drive(60)
      } finally { eng.setBeatRoll(0); window.api = api }
      return [lo - 40, hi - 40]
    }
    for (const hz of [60, 50, 30]) for (const frac of [0.5, 0.9, 0.95]) for (const div of [4, 8, 16]) {
      const [lo, hi] = wallSpan('opticon', frac, div, hz)
      ok(lo >= 0.3 - 0.01 && hi < 1, 'Phantom sul muro a ' + hz + ' Hz, roll 1/' + div + ' premuto a ' + frac + ': il ciclo va da ' + lo.toFixed(2) + ' a ' + hi.toFixed(2))
    }
    ok(wallSpan('tunnel', 0.95, 4, 60)[1] > 1.1, 'roll sul muro, un altro effetto: il ciclo non doveva cambiare')

    // --- posts after the feedback stay out of its history: a bright frame must die out, not feed itself through the bloom
    // one shader and a param, as in trailLeft
    eng.setCustomShader('uniform float lume; void main() { gl_FragColor = vec4(vec3(lume), 1.0); }', [{ key: 'lume', label: 'Lume', min: 0, max: 1, default: 0.9 }])
    eng.setActivePosts(['feedback', 'bloom']); eng.setPostAmount('feedback', 0.55); eng.setPostAmount('bloom', 0.6)
    eng.perfCooldown = 1e9; eng.setParamValue('lume', 0.9); eng.renderFrame()   // set by hand: trailLeft left it at 0
    eng.setParamValue('lume', 0); run(3, () => eng.renderFrame())
    const wall = new Uint8Array(4), wgl = eng.renderer.getContext()   // read in the same task: no real frame in between
    eng.renderer.setRenderTarget(null)
    wgl.readPixels(wgl.drawingBufferWidth >> 1, wgl.drawingBufferHeight >> 1, 1, 1, wgl.RGBA, wgl.UNSIGNED_BYTE, wall)
    ok(wall[0] <= 4, 'feedback e poi bloom: un fotogramma chiaro resta sul muro dopo 3 s di nero, ' + wall)
    eng.setActivePosts([]); eng.setEffect('tunnel', { immediate: true })

    // --- the loop itself, on a rAF driven by hand and a renderFrame that only counts
    const realRaf = window.requestAnimationFrame.bind(window)
    let raf: FrameRequestCallback | null = null, byRaf = 0, byTimer = 0
    window.requestAnimationFrame = cb => { raf = cb; return 1 }
    // a frame that throws leaves its stack in the log, not the message alone
    const logged: any[] = [], realError = console.error
    console.error = (...a: any[]) => { logged.push(a) }
    eng.renderFrame = () => { throw new TypeError('prova') }
    try { eng.loop() } finally { console.error = realError }
    ok(typeof logged[0]?.[1] === 'string' && /prova[\\s\\S]*\\n\\s+at /.test(logged[0][1]), 'errore nel fotogramma senza stack: ' + logged[0])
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
    const video = () => { let uploads = 0; return { set needsUpdate(v: boolean) { uploads++ }, get uploads() { return uploads }, dispose() {} } }
    const deckTex = video(), layerTex = video()
    eng.deckVideo = { readyState: 4, pause() {}, removeAttribute() {} }; eng.deckVideoTex = deckTex
    eng.overlays.push({ id: 'v', visible: true, _texture: layerTex, _video: { readyState: 4 } })
    await sleep(1100)
    ok(deckTex.uploads === byTimer && layerTex.uploads === byTimer, 'rAF fermo: video caricati ' + deckTex.uploads + ' e ' + layerTex.uploads + ' volte su ' + byTimer + ' fotogrammi')
    eng.overlays.pop(); eng.deckVideo = eng.deckVideoTex = null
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
  win.webContents.on('console-message', ({ message: msg }) => {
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
  cleanTmp(T)
}
if (!res.sim) console.warn('  nota: nessuna simulazione multi-pass trovata, ripartenza di uFrame non verificata')
if (res.hapSkipped) console.warn('  nota: la GPU non ha le texture S3TC, caso HAP saltato')
if (res.fails.length) {
  for (const f of res.fails) console.error('  FAIL', f)
  process.exit(1)
}
console.log(`check:enginestate OK — ${res.n} controlli`)

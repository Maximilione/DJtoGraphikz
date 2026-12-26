#!/usr/bin/env node
/**
 * The rendering pipeline, by its pixels (C29). Two real Engines in one hidden
 * Electron window — the control one and a `remote` one wired as the output
 * window is: state through onStateChange → applyRemoteState (structured clone,
 * as IPC does), audio through window.api.sendAudioData → setAudioData. Each
 * case reads the final frame (after the master pass) of BOTH and checks what
 * the projector would show: an image at all, blackout black, the master fader,
 * the post chain, the grade, the crossfader, a custom shader, the crop, keystone
 * and trim of one output, the test card over all of it. A parity case then

 * the post chain, the grade, the crossfader, a custom shader, a transition. A parity case then
 * moves every field of the state snapshot off its default and wants the two
 * windows' snapshots identical, field by field. The other suites check state and shaders one by
 * one; this is the one that looks at the whole chain end to end. ~30 s.
 *
 *     yarn check:render
 */
import { build } from 'esbuild'
import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const T = mkdtempSync(join(tmpdir(), 'djg-render-'))

writeFileSync(join(T, 'harness.ts'), `
import { Engine } from ${JSON.stringify(join(REPO, 'src/engine/Engine'))}
import { mirrorKeystone, rotateKeystone, DEFAULT_KEYSTONE } from ${JSON.stringify(join(REPO, 'src/shared/outputs'))}
import { loadISF } from ${JSON.stringify(join(REPO, 'src/engine/IsfLoader'))}
import { loadShadertoy } from ${JSON.stringify(join(REPO, 'src/engine/ShadertoyLoader'))}

const mk = () => {
  const canvas = document.createElement('canvas')
  canvas.width = 320; canvas.height = 180
  canvas.style.width = '320px'; canvas.style.height = '180px'
  document.body.appendChild(canvas)
  return canvas
}
// the output window: created first, so the control engine's IPC stand-ins have somewhere to go
const out: any = new Engine(mk(), { remote: true })
;(window as any).api = { sendAudioData: (d: any) => out.setAudioData(structuredClone(d)), readFile: () => Promise.reject(new Error('nessun file qui')) }
const eng: any = new Engine(mk())
eng.onStateChange = (s: any) => out.applyRemoteState(structuredClone(s))

// steady synthetic music: a kick on every beat at 128 BPM
const t0 = performance.now()
let beatMs = 60000 / 128
let lastBeat = -1
const d = eng.audioAnalyzer.update()
eng.audioAnalyzer.update = () => {
  const t = performance.now() - t0, b = Math.floor(t / beatMs), ph = (t % beatMs) / beatMs, kick = Math.exp(-ph * 6)
  Object.assign(d, { sub: 0.5 * kick, bass: 0.3 + 0.6 * kick, mid: 0.5, high: 0.45, presence: 0.4, energy: 0.55 + 0.3 * kick,
    bassRaw: 0.5, energyRaw: 0.5, bassHit: kick, midHit: 0.3 * kick, highHit: 0.2, bpm: 60000 / beatMs,
    beatDetected: b !== lastBeat, beatPhase: ph, barPhase: ((b % 4) + ph) / 4 })
  lastBeat = b
  return d
}
eng.setTransitionDuration(0)
eng.setColorTransitionSpeed(0)
eng.setGrade({ contrast: 1, saturation: 1, vignette: 0, lift: 0 })
eng.setColors('#ff3010', '#10ff60', '#2040ff')
eng.setActivePosts([])
eng.setEffect('plasma', { immediate: true })
eng.start(); out.start()
// on a busy machine the engine lowers its render size: frames compared bit by bit would differ by a level for that alone
for (const e of [eng, out]) Object.defineProperty(e, 'perfScale', { get: () => 1, set() {} })

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
/** Final frame of one engine: mean luminance, spread, brightest channel, mean |r-g|+|g-b| (colour). */
async function grab(e: any) {
  const blob = await e.screenshot()
  if (!blob) return null
  const bmp = await createImageBitmap(blob)
  const c = new OffscreenCanvas(bmp.width, bmp.height), x = c.getContext('2d')!
  x.drawImage(bmp, 0, 0)
  const px = x.getImageData(0, 0, bmp.width, bmp.height).data
  let s = 0, s2 = 0, max = 0, chroma = 0
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i], g = px[i + 1], b = px[i + 2], l = 0.2126 * r + 0.7152 * g + 0.0722 * b
    s += l; s2 += l * l; max = Math.max(max, r, g, b); chroma += Math.abs(r - g) + Math.abs(g - b)
  }
  const n = px.length / 4, mean = s / n
  return { mean, std: Math.sqrt(Math.max(0, s2 / n - mean * mean)), max, chroma: chroma / n }
}
/** Mean brightest channel over the outer 8% of each side. */
async function sides(e: any) {
  const bmp = await createImageBitmap(await e.screenshot())
  const c = new OffscreenCanvas(bmp.width, bmp.height), x = c.getContext('2d')!
  x.drawImage(bmp, 0, 0)
  const b = Math.round(bmp.width * 0.08)
  let s = 0, n = 0
  for (const x0 of [0, bmp.width - b]) {
    const px = x.getImageData(x0, 0, b, bmp.height).data
    for (let i = 0; i < px.length; i += 4) { s += Math.max(px[i], px[i + 1], px[i + 2]); n++ }
  }
  return s / n
}
/** Reader of one frame's colours, x and y from the top left in 0..1 */
async function reader(e: any) {
  const bmp = await createImageBitmap(await e.screenshot())
  const x = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d')!
  x.drawImage(bmp, 0, 0)
  return (u: number, v: number) => [...x.getImageData(Math.floor(u * bmp.width), Math.floor(v * bmp.height), 1, 1).data].slice(0, 3)
}
/** Mean over a few frames: the effect moves, one frame alone is noise. */
async function avg(e: any, k = 4) {
  const r = { mean: 0, std: 0, max: 0, chroma: 0 }
  for (let i = 0; i < k; i++) {
    const g = await grab(e)
    if (!g) return null
    r.mean += g.mean / k; r.std += g.std / k; r.chroma += g.chroma / k; r.max = Math.max(r.max, g.max)
    await sleep(120)
  }
  return r
}
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const both = async () => ({ C: await avg(eng), R: await avg(out) })
const f1 = (v: number) => Math.round(v * 10) / 10
/** JSON with sorted keys: some sanitizers rebuild their object in another order */
const canon = (v: any): string => JSON.stringify(v, (_k, x) => x && typeof x === 'object' && !Array.isArray(x)
  ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a < b ? -1 : 1)) : x) ?? 'undefined'
// Snapshot fields the output window legitimately does not mirror. Anything else,
// a field added tomorrow included, must be applied by applyRemoteState or listed here.
const NOT_MIRRORED: Record<string, string> = {
  beatPulse: 'audio: arriva da setAudioData', energy: 'audio: arriva da setAudioData', bpm: 'audio: arriva da setAudioData',
  transition: 'stato di una dissolvenza in corso, ogni finestra ha la sua',
  transitionType: 'l\\'uscita usa quello dentro transition', transitionDuration: 'l\\'uscita usa quella dentro transition',
  transitionBeatSync: 'la coda sul beat vive solo nel controllo', cycle: 'il ciclo palette gira solo nel controllo: all\\'uscita arrivano i colori',
  customImagePaths: 'percorsi della libreria, servono solo a salvare il look',
}
const snap = (e: any): Record<string, any> => structuredClone(e.stateSnapshot())
function parity(step: string) {
  const a = snap(eng), b = snap(out)
  for (const f of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (f in NOT_MIRRORED) continue
    // colorSpeed goes through the lerp factor and back: not bit exact
    const same = f === 'colorSpeed' ? Math.abs(a[f] - b[f]) < 1e-6 : canon(a[f]) === canon(b[f])
    ok(same, step + ': il campo ' + f + ' non arriva all\\'uscita: ' + canon(a[f])?.slice(0, 120) + ' contro ' + canon(b[f])?.slice(0, 120))
  }
  return a
}
const fails: string[] = []
const notes: Record<string, any> = {}
let n = 0
const ok = (cond: unknown, what: string) => { n++; if (!cond) fails.push(what) }

;(async () => {
  try {
    await sleep(1500)
    ok(out.remoteStateCount > 0, 'la finestra di output non ha mai ricevuto lo stato')
    ok(out.getCurrentEffect() === 'plasma', 'output: effetto ' + out.getCurrentEffect())

    // 1. an image at all, on both windows
    const base = await both()
    for (const [w, r] of Object.entries(base) as [string, any][]) {
      ok(r, w + ': screenshot nullo')
      if (!r) continue
      ok(r.mean > 12 && r.std > 6, w + ': immagine nera o uniforme ' + JSON.stringify({ mean: f1(r.mean), std: f1(r.std) }))
      ok(r.chroma > 20, w + ': palette non arrivata (chroma ' + f1(r.chroma) + ')')
    }

    // 2. blackout: black on both, and the image comes back after
    eng.setBlackout(true); await sleep(300)
    const bo = await both()
    ok(bo.C && bo.C.max <= 2, 'controllo: blackout non nero, max ' + bo.C?.max)
    ok(bo.R && bo.R.max <= 2, 'output: blackout non nero, max ' + bo.R?.max)
    eng.setBlackout(false); await sleep(300)
    const back = await both()
    ok(back.C && back.C.mean > 12 && back.R && back.R.mean > 12, 'dopo il blackout l\\'immagine non torna')

    // 3. master fader on a frozen frame: linear (gamma 1), so half brightness is half the light
    eng.setFreeze(true); await sleep(400)
    const full = await both()
    eng.setBrightness(0.5); await sleep(300)
    const half = await both()
    for (const w of ['C', 'R']) {
      const a = (full as any)[w], b = (half as any)[w]
      const ratio = a && b ? b.mean / a.mean : 0
      ok(ratio > 0.42 && ratio < 0.58, w + ': master 0.5 non dimezza (rapporto ' + f1(ratio * 100) / 100 + ')')
    }
    eng.setBrightness(1); eng.setFreeze(false); await sleep(300)

    // 4. post chain: invert flips the light (the frame moves, so compare means, not pixels)
    const plain = await both()
    eng.setActivePosts(['invert']); await sleep(400)
    ok(JSON.stringify(out.getActivePosts()) === '["invert"]', 'output: catena post ' + JSON.stringify(out.getActivePosts()))
    const inv = await both()
    for (const w of ['C', 'R']) {
      const a = (plain as any)[w], b = (inv as any)[w]
      ok(a && b && Math.abs(b.mean - (255 - a.mean)) < 40, w + ': invert non ribalta (prima ' + f1(a?.mean) + ', dopo ' + f1(b?.mean) + ')')
    }
    // half wet it solarizes: a linear mix with the negative is flat grey there
    eng.setPostAmount('invert', 0.5); await sleep(300)
    const halfInv = await both()
    for (const w of ['C', 'R']) ok((halfInv as any)[w]?.std > 4, w + ': invert a meta\\' e\\' un grigio piatto (std ' + f1((halfInv as any)[w]?.std) + ')')
    eng.setPostAmount('invert', 1)
    eng.setActivePosts([]); await sleep(300)

    // 5. grade: saturation 0 leaves greys only
    eng.setGrade({ saturation: 0 }); await sleep(400)
    const grey = await both()
    ok(grey.C && grey.C.chroma < 4, 'controllo: saturazione 0 lascia colore (chroma ' + f1(grey.C?.chroma) + ')')
    ok(grey.R && grey.R.chroma < 4, 'output: saturazione 0 lascia colore (chroma ' + f1(grey.R?.chroma) + ')')
    ok(grey.C && grey.C.mean > 12, 'controllo: saturazione 0 ha spento l\\'immagine')
    eng.setGrade({ saturation: 1 })

    // 6. palette change with a slow colour transition: the output must head for the NEW palette.
    // The snapshot is emitted before the control window's lerp runs; mid-lerp colours in it
    // would leave the projector on the old palette (what check:colorsync guards on the source).
    eng.setColorTransitionSpeed(0.9)
    eng.setColors('#00e0ff', '#ff00c8', '#ffd000')
    ok(Math.abs(out.getColorTransitionSpeed() - 0.9) < 0.01, 'output: velocita\\' colori ' + out.getColorTransitionSpeed())
    await sleep(2500)
    const hex = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))
    const far = (a: string[], b: string[]) => Math.max(...a.flatMap((h, i) => hex(h).map((v, k) => Math.abs(v - hex(b[i])[k]))))
    const want = ['#00e0ff', '#ff00c8', '#ffd000']
    ok(far(eng.getCurrentColors(), want) <= 4, 'controllo: palette non arrivata ' + eng.getCurrentColors())
    ok(far(out.getCurrentColors(), want) <= 4, 'output: palette non arrivata ' + out.getCurrentColors())
    eng.setColorTransitionSpeed(0)

    // 7. a long motion blur over a bright scene must clear to black once the scene goes dark:
    // on the 8-bit history the last ~10/255 of the trail used to stay on screen for good (2: the effect's own dither)
    eng.setMotionBlur(0.95)
    eng.setColors('#ffffff', '#ffffff', '#ffffff'); await sleep(600)
    const lit = await both()
    ok(lit.C && lit.C.max > 100, 'motion blur: la scena chiara non e\\' chiara (max ' + lit.C?.max + ')')
    eng.setColors('#000000', '#000000', '#000000'); await sleep(3000)
    const trail = await both()
    ok(trail.C && trail.C.max <= 2, 'controllo: il motion blur lascia un residuo, max ' + trail.C?.max)
    ok(trail.R && trail.R.max <= 2, 'output: il motion blur lascia un residuo, max ' + trail.R?.max)
    eng.setMotionBlur(0)

    // 8. very wide output (48:9): the vignette, tuned on 16:9, must not black out the sides
    eng.setColors('#ff3010', '#10ff60', '#2040ff')
    out.setRenderSize(960, 180)
    for (const fx of ['snowride', 'sacred', 'truchet', 'moire', 'mandala']) {
      eng.setEffect(fx, { immediate: true }); await sleep(500)
      const side = await sides(out)
      ok(side > 2, 'output 48:9: ' + fx + ' nero ai lati (media ' + f1(side) + ')')
    }
    out.setRenderSize(320, 180)

    // 9. custom shader on air, then the fader hard on deck B: flat green, then an image
    eng.setDeckBEffect('plasma')
    ok(eng.setCustomShader('void main() { gl_FragColor = vec4(0.0, 1.0, 0.0, 1.0); }', []), 'shader custom rifiutato')
    await sleep(300)
    const flat = await both()
    eng.setCrossfade(1); await sleep(300)
    const onB = await both()
    for (const w of ['C', 'R']) {
      const a = (flat as any)[w], b = (onB as any)[w]
      ok(a && a.std < 2 && a.chroma > 300, w + ': lo shader custom non e\\' in onda ' + JSON.stringify(a))
      ok(b && b.std > 6, w + ': crossfader su B ma non si vede il deck B ' + JSON.stringify(b))
    }

    // 9b. imported shaders, by their pixels: green = right, red = wrong
    eng.setCrossfade(0)
    const VERDE = 'vec4(0.0, 1.0, 0.0, 1.0)', ROSSO = 'vec4(1.0, 0.0, 0.0, 1.0)'
    const importa = async (r: any, what: string, then?: () => void) => {
      if (!ok2(!r.error && eng.setCustomShader(r.fragment, r.params, r.imageInputs), what + ': rifiutato ' + (r.error ?? eng.getLastShaderError()))) return
      then?.(); await sleep(300)
      const g = await both()
      // pure green has luma ~182, the red ~54
      for (const w of ['C', 'R']) ok((g as any)[w]?.std < 2 && (g as any)[w].mean > 120, w + ': ' + what + ' ' + JSON.stringify((g as any)[w]))
    }
    const ok2 = (c: any, w: string) => { ok(c, w); return c }
    const isfSrc = (meta: any, body: string) => loadISF('/*' + JSON.stringify(meta) + '*/\\n' + body)
    await importa(isfSrc({ INPUTS: [{ NAME: 'invert', TYPE: 'bool', LABEL: 'Inverti' }, { NAME: 'mode', TYPE: 'long', VALUES: [0, 1, 2], DEFAULT: 2 }] },
      'int g(int mode) { return mode; }\\nvoid main() { gl_FragColor = invert && g(mode) == 2 ? ' + VERDE + ' : ' + ROSSO + '; }'),
      'ISF: bool a 0.88 e long usato come nome di parametro', () => eng.setParamValue('invert_f', 0.88))
    eng.setCustomShader('void main() { gl_FragColor = vec4(1.0); }', [{ key: 'q', label: { it: 'Quanto' }, min: 0, max: 1, default: 0 }], [])
    ok(eng.getParamDefs().find((d: any) => d.key === 'q')?.label === 'q', 'etichetta non testuale arrivata ai pannelli')
    await importa(isfSrc({ INPUTS: [], PASSES: [{ TARGET: 'stato', PERSISTENT: true }, {}] },
      'void main() { if (PASSINDEX == 0) gl_FragColor = FRAMEINDEX == 0 ? ' + VERDE + ' : IMG_THIS_PIXEL(stato); else gl_FragColor = IMG_THIS_PIXEL(stato); }'),
      'ISF: stato preparato al fotogramma 0')
    const leggi = (wrap: string) => [{ channel: 0, id: 'a', ctype: 'buffer', sampler: { wrap } }]
    const foto = (id: string) => ({ channel: 1, id, ctype: 'texture' })
    await importa(loadShadertoy(JSON.stringify({ Shader: { renderpass: [
      { type: 'buffer', outputs: [{ id: 'a' }], inputs: [...leggi('clamp'), foto('x')],
        code: 'void mainImage(out vec4 o, in vec2 f) { o = vec4(f.x < iResolution.x * 0.5 ? 0.0 : 1.0, 0.0, texture(iChannel1, vec2(0.5)).a, 0.25); }' },
      { type: 'image', outputs: [{ id: 'i' }], inputs: [...leggi('clamp'), foto('y')],
        code: 'void mainImage(out vec4 o, in vec2 f) { bool bene = texture(iChannel0, vec2(0.5)).a == 0.25 && texture(iChannel0, vec2(-0.1, 0.5)).r < 0.5'
          + ' && iChannelResolution[1].xy == vec2(1.0) && iChannelResolution[0].xy == iResolution.xy; o = bene ? ' + VERDE + ' : ' + ROSSO + '; }' },
    ] } })), 'Shadertoy: alfa dei buffer, bordi e misura dei canali')
    ok(eng.customImageInputs.join() === 'iChannel1,iChannel1_2', 'Shadertoy: due immagini sullo stesso canale ' + eng.customImageInputs)
    eng.setCrossfade(1)

    // 10. the wall of one output: crop, projection mapping, gamma and ceiling, on a still picture:
    // four quadrants and a black square in the middle, half as tall as the scene
    const near = (got: number[], want: number[], what: string) => ok(got.every((v, i) => Math.abs(v - want[i]) <= 4), 'output, ' + what + ': ' + got + ', atteso ' + want)
    const RED = [255, 0, 0], GREEN = [0, 255, 0], BLUE = [0, 0, 255], WHITE = [255, 255, 255], BLACK = [0, 0, 0]
    ok(eng.setCustomShader(\`uniform vec2 uResolution; void main() {
      vec2 p = (gl_FragCoord.xy - uResolution * 0.5) / uResolution.y;
      vec3 c = p.y < 0.0 ? (p.x < 0.0 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0)) : (p.x < 0.0 ? vec3(0.0, 0.0, 1.0) : vec3(1.0));
      if (max(abs(p.x), abs(p.y)) < 0.25) c = vec3(0.0);
      gl_FragColor = vec4(c, 1.0); }\`, []), 'shader dei quadranti rifiutato')
    eng.setCrossfade(0); await sleep(400)
    const FULL = { src: [0, 0, 1, 1], keystone: [0, 0, 1, 0, 1, 1, 0, 1], gamma: 1, brightness: 1 }
    const wall = async (s: object) => { out.setSlice({ ...FULL, ...s }); await sleep(150); return reader(out) }
    let px = await wall({})
    near(px(0.1, 0.9), RED, 'scena intera, in basso a sinistra'); near(px(0.9, 0.1), WHITE, 'scena intera, in alto a destra')
    px = await wall({ src: [0.5, 0, 0.5, 1] })
    near(px(0.05, 0.05), WHITE, 'meta\\' destra, in alto'); near(px(0.05, 0.95), GREEN, 'meta\\' destra, in basso')
    // the square keeps its shape: a quarter of the height to the right of the seam, 0.14 of a 16:9 window (0.28 when stretched)
    near(px(0.11, 0.5), BLACK, 'meta\\' destra, dentro il quadrato'); near(px(0.17, 0.52), GREEN, 'meta\\' destra, fuori dal quadrato')
    px = await wall({ src: [0, 0.66, 1, 0.34] })
    near(px(0.1, 0.1), BLUE, 'striscia alta, a sinistra'); near(px(0.9, 0.1), WHITE, 'striscia alta, a destra')
    // the vignette belongs to the scene: next to the seam it is almost nothing (0.77 when each window has its own)
    eng.setGrade({ vignette: 1 }); await sleep(200)
    px = await wall({ src: [0.5, 0, 0.5, 1] })
    ok(px(0.17, 0.52)[1] > 245, 'output, vignettatura sulla giunta fra due uscite: verde ' + px(0.17, 0.52)[1])
    eng.setGrade({ vignette: 0 }); await sleep(200)
    // top left corner pulled in: outside the quad is black, the middle goes where the diagonals cross
    px = await wall({ keystone: [0.2, 0, 1, 0, 1, 1, 0, 1] })
    near(px(0.05, 0.1), BLACK, 'keystone, fuori dal quadrilatero'); near(px(0.24, 0.06), BLUE, 'keystone, angolo spostato')
    near(px(0.03, 0.95), RED, 'keystone, angolo fermo'); near(px(0.5556, 0.4444), BLACK, 'keystone, centro della scena')
    // the ceiling holds whatever the grade and the gamma do; gamma alone lifts the midtones
    near((await wall({ brightness: 0.5 }))(0.9, 0.1), [128, 128, 128], 'luminosita\\' massima 50%')
    near((await wall({ brightness: 0.5, gamma: 2 }))(0.9, 0.1), [128, 128, 128], 'luminosita\\' massima 50% con gamma 2')
    eng.setGrade({ exposure: 2 }); await sleep(200)
    near((await wall({ brightness: 0.5 }))(0.9, 0.1), [128, 128, 128], 'luminosita\\' massima 50% con esposizione 2')
    eng.setGrade({ exposure: 1.1 }); eng.setBrightness(0.5); await sleep(200)
    near((await wall({ gamma: 2 }))(0.9, 0.1), [180, 180, 180], 'master 50% con gamma 2')
    eng.setBrightness(1); eng.setCrossfade(1); await wall({})

    // 10b. a transition on the output: the console's type and duration, not a cut (NOT_MIRRORED leans on this)
    eng.setCrossfade(0); eng.setEffect('rings', { immediate: true })
    eng.setTransitionType('dissolve'); eng.setTransitionDuration(1)
    eng.setEffect('plasma', { immediate: true }); await sleep(400)
    ok(out.transitionProgress > 0 && out.transitionProgress < 1, 'output: la transizione non e\\' in corso, progress ' + out.transitionProgress)
    ok(canon(out.transitionLive) === canon({ type: 'dissolve', duration: 1 }), 'output: transizione ' + canon(out.transitionLive))
    await sleep(1200)
    ok(out.transitionProgress === -1 && out.getCurrentEffect() === 'plasma', 'output: transizione mai finita, progress ' + out.transitionProgress)
    eng.setTransitionType('crossfade'); eng.setTransitionDuration(0)

    {
    // 9b. pixel map: each LED is the mean of its patch (a line off its centre counts), and the
    // projector's keystone stays off the panel
    eng.setCrossfade(0); eng.setImpact({ on: false })   // the kick bends the frame: the line must stay where it is
    const led = (cols: number, rows: number) => new Promise<number[]>(res => {
      eng.setPixelMap(null); eng.setPixelMap({ cols, rows, fps: 30 })
      let k = 0
      eng.onPixelFrame = (p: Uint8Array) => { if (++k > 2) { eng.onPixelFrame = null; res([...p].filter((_v, i) => i % 4 === 0)) } }
    })
    ok(eng.setCustomShader('uniform vec2 uResolution; void main() { float y = gl_FragCoord.y / uResolution.y; gl_FragColor = vec4(vec3(y > 0.1 && y < 0.2 ? 1.0 : 0.0), 1.0); }', []), 'shader a riga rifiutato')
    await sleep(300)
    const strip = await led(150, 1)
    ok(strip.every(v => Math.abs(v - 25.5) < 3), 'striscia 150x1: una riga alta il 10% deve dare 25, letto ' + strip[0] + '..' + Math.max(...strip))
    const wall = await led(8, 10)
    ok(wall.every((v, i) => Math.abs(v - (i >> 3 === 1 ? 255 : 0)) < 12), 'pannello 8x10: riga fuori posto ' + wall)
    ok(eng.setCustomShader('void main() { gl_FragColor = vec4(1.0); }', []), 'shader bianco rifiutato')
    eng.setKeystone([0.2, 0.1, 0.8, 0.1, 1, 1, 0, 1]); await sleep(300)
    const straight = await led(32, 8)
    ok(Math.min(...straight) > 250, 'il keystone del proiettore arriva al pannello LED: minimo ' + Math.min(...straight))
    ok((await sides(eng)) < 200, 'il keystone non e\\' piu\\' sul canvas dopo il campione')
    eng.setKeystone([0, 0, 1, 0, 1, 1, 0, 1]); eng.setPixelMap(null); eng.setImpact({ on: true })
    }

    // 10c. flash limiter: a scene without flashes comes out bit for bit the same with it on and off
    {
      const bytes = async (e: any) => new Uint8Array(await (await e.screenshot()).arrayBuffer())
      eng.setEffect('plasma', { immediate: true }); await sleep(300)
      eng.setFreeze(true); await sleep(300)
      ok(eng.isFlashLimit() && eng.flash && out.flash, 'limitatore: non e\\' acceso di fabbrica')
      ok(!eng.isFlashLimiting(), 'limitatore: scatta su una scena senza lampi')
      const on = [await bytes(eng), await bytes(out)]
      eng.setFlashLimit(false); await sleep(200)
      ok(!eng.flash && !out.flash, 'limitatore spento: i bersagli restano')
      const off = [await bytes(eng), await bytes(out)]
      for (const i of [0, 1]) ok(on[i].length === off[i].length && on[i].every((v, k) => v === off[i][k]), (i ? 'output' : 'controllo') + ': il limitatore cambia i pixel di una scena senza lampi')
      eng.setFreeze(false)
      eng.applySettings({ flashLimit: false })
      ok(!eng.isFlashLimit(), 'limitatore: applySettings lo ha toccato')
      eng.setFlashLimit(true); eng.applySettings({ flashLimit: false })
      ok(eng.isFlashLimit() && out.isFlashLimit(), 'limitatore: un valore salvato lo spegne all\\'avvio')

      // one call of the master pass with its options leaves the uniforms as they were
      eng.setGrade({ contrast: 1.3, saturation: 0.7, vignette: 0.4, lift: 0.1, exposure: 1.4 })
      const mu = eng.masterMaterial.uniforms, names = ['uLift', 'uVignette', 'uExposure', 'uContrast', 'uSaturation']
      const before = names.map(k => mu[k].value)
      let seen: number[] = []
      const pass = eng.renderPass
      eng.renderPass = function (m: any, t: any) { if (!t) seen = [...names, 'uPresence', 'uBrightness', 'uLimitAmt'].map(k => mu[k].value); pass.call(this, m, t) }
      eng.renderMaster(eng.rtA.texture, { neutral: true, brightness: 0.3, skipLimit: true })
      delete eng.renderPass
      ok(seen.join() === '0,0,1,1,1,0,0.3,0', 'passaggio neutro: ' + seen)
      ok(names.every((k, i) => mu[k].value === before[i]), 'passaggio neutro: gli uniform non tornano com\\'erano')
      eng.setGrade({ contrast: 1, saturation: 1, vignette: 0, lift: 0, exposure: 1.1 })

      // light of every frame that reaches the canvas, for a while
      const c = new OffscreenCanvas(32, 18).getContext('2d', { willReadFrequently: true })!
      const watch = async (ms: number, each?: () => void) => {
        const list: { t: number; v: number }[] = []
        const stop = eng.onFrameRendered((cv: any) => {
          c.drawImage(cv, 0, 0, 32, 18)
          const px = c.getImageData(0, 0, 32, 18).data
          let s = 0
          for (let i = 0; i < px.length; i += 4) s += 0.2126 * (px[i] / 255) ** 2.2 + 0.7152 * (px[i + 1] / 255) ** 2.2 + 0.0722 * (px[i + 2] / 255) ** 2.2
          list.push({ t: performance.now(), v: s / (px.length / 4) })
          each?.()
        })
        await sleep(ms); stop()
        return list
      }
      // the real strobe scenes over 180 BPM: dimmed, and still brighter than a groove scene
      beatMs = 60000 / 185
      const peak = (l: { v: number }[]) => Math.max(...l.map(f => f.v))
      eng.setColors('#ffffff', '#ff2060', '#40c0ff'); eng.setImpact({ on: false })
      eng.setEffect('rings', { immediate: true }); await sleep(300)
      const groove = peak(await watch(1500))
      for (const fx of ['flash', 'strobegrid']) {
        eng.setEffect(fx, { immediate: true }); await sleep(2500)
        let held = 0
        const p = peak(await watch(3000, () => { if (eng.isFlashLimiting()) held++ }))
        notes[fx] = Math.round(p * 1000) / 1000 + (held ? ' limitato' : ' libero')
        ok(p > groove, fx + ' a 185 BPM: picco ' + p.toFixed(3) + ' sotto la scena di groove ' + groove.toFixed(3))
      }
      notes.groove = Math.round(groove * 1000) / 1000
      beatMs = 60000 / 128
      eng.setImpact({ on: true })

      // flashes of ONE frame: every one is counted, no measure is lost, at most three a second go out
      ok(eng.setCustomShader('void main() { gl_FragColor = vec4(1.0); }', []), 'shader bianco rifiutato')
      for (const every of [12, 6]) {
        eng.setFlashLimit(false); eng.setFlashLimit(true); await sleep(300)
        let k = 0, starts = 0, last = 0
        const lit: number[] = []
        const gate = eng.flash.gate
        const l = await watch(4000, () => {
          eng.brightness = ++k % every ? 0 : 1
          if (!(k % every)) lit.push(k)
          if (gate.starts[3] > last) { last = gate.starts[3]; starts++ }
        })
        const fps = l.length / 4
        const what = 'lampi di un fotogramma ogni ' + every + ' (' + Math.round(fps / every * 10) / 10 + ' Hz)'
        ok(eng.flash.missed === 0, what + ': misure perse ' + eng.flash.missed)
        ok(Math.abs(starts - lit.length) <= 2, what + ': contati ' + starts + ' su ' + lit.length)
        const on = l.filter(f => f.v > 0.12 && f.t > l[0].t + 1500)
        ok(on.length > 0 && on.every(a => on.filter(b => b.t >= a.t && b.t < a.t + 980).length <= 3), what + ': passati troppi, ' + on.map(f => Math.round(f.t - l[0].t)))
        notes['ogni' + every] = starts + '/' + lit.length + ' contati, ' + on.length + ' passati in 2,5 s, ' + Math.round(fps) + ' fps'
      }
      eng.setBrightness(1)

      // most of the frame flashes at 200 BPM, the right side comes on and stays on: full light within 1,5 s
      beatMs = 300
      ok(eng.setCustomShader('uniform float uBeatPhase; uniform float lit; varying vec2 vUv; void main() { gl_FragColor = vec4(vec3(vUv.x < 0.6 ? exp(-uBeatPhase * 4.0) : 0.9 * lit), 1.0); }',
        [{ key: 'lit', label: 'lit', min: 0, max: 1, default: 0 }]), 'shader a due zone rifiutato')
      await sleep(2500)
      const zone = () => { const px = c.getImageData(24, 9, 1, 1).data; return px[0] / 255 }
      const took: number[] = []
      for (let k = 0; k < 6; k++) {
        eng.setParamValue('lit', 0); await sleep(1000 + k * 53)
        eng.setParamValue('lit', 1)
        const T = performance.now()
        let low = 0, top = 0
        await watch(2200, () => { const v = zone(); top = Math.max(top, v); if (v < 0.8) low = performance.now() - T })
        ok(eng.isFlashLimiting(), 'zona che resta accesa: il limitatore non sta agendo')
        ok(top > 0.85 && low < 1500, 'zona che resta accesa: ancora scura dopo ' + Math.round(low) + ' ms')
        took.push(Math.round(low))
      }
      notes.zona = took.join(' ') + ' ms per tornare piena'
      beatMs = 60000 / 128
    }

    // 10d. overlays: blend, clean and overBlack. The outputs get them the way main and output-main hand them over
    {
      const cache = new Map<string, any>(), feeds: any[] = [out]
      const put = async (e: any, d: any) => {
        const o = await e.addOverlay(d.name, d.dataUrl, d.id)
        e.updateOverlay(o.id, { opacity: d.opacity, scale: d.scale, offsetX: d.offsetX, offsetY: d.offsetY, visible: d.visible, gifSync: d.gifSync,
          displace: d.displace, blend: d.blend ?? 'mix', clean: d.clean ?? false, overBlack: d.overBlack ?? false, fade: d.fade ?? 1 })
      }
      Object.assign((window as any).api, {
        sendOverlayAdd: (d: any) => { cache.set(d.id, structuredClone(d)); for (const e of feeds) put(e, structuredClone(d)) },
        sendOverlayUpdate: (id: string, u: any) => { Object.assign(cache.get(id) ?? {}, u); for (const e of feeds) e.updateOverlay(id, structuredClone(u)) },
        sendOverlayRemove: (id: string) => { cache.delete(id); for (const e of feeds) e.removeOverlay(id) },
      })
      const raw = async (e: any) => {
        const bmp = await createImageBitmap(await e.screenshot())
        const x = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d')!
        x.drawImage(bmp, 0, 0)
        return x.getImageData(0, 0, bmp.width, bmp.height)
      }
      const gap = (a: ImageData, b: ImageData) => a.width === b.width && a.height === b.height ? a.data.reduce((m, v, i) => Math.max(m, Math.abs(v - b.data[i])), 0) : 999
      const same = (a: ImageData, b: ImageData) => gap(a, b) === 0
      /** The preview and an output have canvases of different sizes: points on a grid, edges of the picture left out */
      const apart = (a: ImageData, b: ImageData) => {
        let m = 0
        for (let v = 0.01; v < 1; v += 0.02) for (let u = 0.01; u < 1; u += 0.0123) {
          const d = Math.max(Math.abs(u - 0.5) * 16 / 9, Math.abs(v - 0.5))
          if (Math.abs(d - 0.125) < 0.02 || Math.abs(d - 0.25) < 0.02) continue
          const p = at(a, u, v), q = at(b, u, v)
          for (let i = 0; i < 3; i++) m = Math.max(m, Math.abs(p[i] - q[i]))
        }
        return m
      }
      const at = (im: ImageData, u: number, v: number) => { const i = (Math.floor(v * im.height) * im.width + Math.floor(u * im.width)) * 4; return [...im.data.slice(i, i + 3)] }
      // 64x64: a red square, half as wide, on black. At scale 0.5 on 16:9 the file covers x 0.36..0.64, the square 0.43..0.57
      const c = document.createElement('canvas'); c.width = c.height = 64
      const g = c.getContext('2d')!; g.fillStyle = '#000'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#f00'; g.fillRect(16, 16, 32, 32)
      const url = c.toDataURL()
      /** [least red inside the square, most red outside it], the edge left out */
      const red = (im: ImageData, dx = 0) => {
        let inside = 255, outside = 0
        for (let y = 0; y < im.height; y++) for (let x = 0; x < im.width; x++) {
          const px = Math.abs((x + 0.5) / im.width - 0.5 - dx) * 16 / 9, py = Math.abs((y + 0.5) / im.height - 0.5), d = Math.max(px, py), v = im.data[(y * im.width + x) * 4]
          if (d < 0.115) inside = Math.min(inside, v); else if (d > 0.135) outside = Math.max(outside, v)
        }
        return [inside, outside]
      }
      const each = async (what: string, test: (im: ImageData, w: string) => void) => { for (const [e, w] of [[eng, 'controllo'], [out, 'output']] as const) test(await raw(e), w + ', ' + what) }
      const set = async (u: object) => { eng.updateOverlay(logo.id, u); await sleep(200) }

      eng.setActivePosts([]); eng.setMotionBlur(0); eng.setCrossfade(0); eng.setPresence(0); eng.setImpact({ on: false })
      eng.setGrade({ contrast: 1, saturation: 1, vignette: 0, lift: 0, exposure: 1.1 })
      ok(eng.setCustomShader('varying vec2 vUv; void main() { gl_FragColor = vec4(0.2 + 0.6 * vUv.x, 0.2 + 0.6 * vUv.y, 0.5, 1.0); }', []), 'overlay: shader fermo rifiutato')
      await sleep(2500)   // the limiter is still letting go of the flashes above
      const bare = [await raw(eng), await raw(out)]
      const logo = await eng.addOverlay('logo.png', url, undefined, { scale: 0.5 })
      await sleep(300)
      const old = [await raw(eng), await raw(out)]
      ok(!logo.clean && !logo.overBlack && !logo.blend && logo.fade === undefined, 'chiamata diretta al motore: l\\'overlay nasce diverso da prima')
      for (const im of old) { near(at(im, 0.5, 0.5), RED, 'overlay normale, dentro'); near(at(im, 0.39, 0.5), BLACK, 'overlay normale, il fondo nero copre') }
      ok(apart(old[0], old[1]) <= 3, 'overlay normale: anteprima e uscita diverse di ' + apart(old[0], old[1]))
      for (const u of [{ blend: 'mix', clean: false, overBlack: false, fade: 1 }, { blend: 'boh', fade: NaN }, { blend: 'mix', overBlack: true, fade: undefined }]) {
        await set(u)
        ok(same(await raw(eng), old[0]) && same(await raw(out), old[1]), 'overlay: ' + canon(u) + ' non e\\' come i campi assenti')
      }
      await set({ fade: 0.5 }); const faded = await raw(eng)
      await set({ fade: 1, opacity: 0.5 })
      ok(same(faded, await raw(eng)) && !same(faded, old[0]), 'overlay: fade 0,5 non e\\' come opacita\\' 0,5')
      await set({ fade: 0, opacity: 1 })
      ok(same(await raw(eng), bare[0]), 'overlay: con fade 0 si vede ancora')
      for (const init of [{ fade: 0 }, { visible: false }]) {
        const born = await eng.addOverlay('logo.png', url, undefined, { scale: 0.5, ...init }); await sleep(200)
        ok(same(await raw(eng), bare[0]) && same(await raw(out), bare[1]), 'overlay nato nascosto si vede: ' + canon(init))
        eng.removeOverlay(born.id)
      }
      await set({ fade: 1, overBlack: false })

      // the black of the file is nothing: outside the square the scene is untouched, bit for bit
      for (const blend of ['screen', 'add']) {
        await set({ blend })
        for (const [i, e] of [eng, out].entries()) {
          const im = await raw(e); let off = 0
          for (let y = 0; y < im.height; y++) for (let x = 0; x < im.width; x++) {
            if (Math.max(Math.abs((x + 0.5) / im.width - 0.5) * 16 / 9, Math.abs((y + 0.5) / im.height - 0.5)) < 0.135) continue
            const k = (y * im.width + x) * 4
            for (let q = 0; q < 3; q++) off = Math.max(off, Math.abs(im.data[k + q] - bare[i].data[k + q]))
          }
          ok(off === 0, (i ? 'output' : 'controllo') + ', ' + blend + ': il fondo nero cambia il visual di ' + off)
          const px = at(im, 0.5, 0.5), was = at(bare[i], 0.5, 0.5)
          ok(px[0] >= 254 && Math.abs(px[1] - was[1]) <= 1 && Math.abs(px[2] - was[2]) <= 1, blend + ': il rosso non si somma alla scena ' + px + ' su ' + was)
        }
      }
      await set({ blend: 'mix' })

      // clean: a flat scene without red, everything that bends or smears on. Red outside the square = the logo got in there
      eng.setCustomShader('void main() { gl_FragColor = vec4(0.0, 0.0, 0.4, 1.0); }', [])
      eng.setActivePosts(['mirror', 'pixelate', 'feedback']); eng.setMotionBlur(0.8); eng.setCamera({ zoom: 1.3, rotation: 20 })
      await sleep(600)
      const dirty = red(await raw(eng))
      ok(dirty[1] > 60, 'overlay nella scena: gli effetti non lo toccano, la prova non prova niente ' + dirty)
      await set({ clean: true, displace: 0.4 }); await sleep(2500)   // the old trail has to die first
      await each('logo pulito con gli effetti', (im, w) => { const [i, o] = red(im); ok(i >= 252 && o <= 2, w + ': dentro ' + i + ', fuori ' + o) })
      eng.updateOverlay(logo.id, { offsetX: 0.25 }); await sleep(80)
      await each('logo pulito spostato, senza scia', (im, w) => { const [i, o] = red(im, 0.25); ok(i >= 252 && o <= 2, w + ': dentro ' + i + ', fuori ' + o) })
      // alive over the frozen frame, and not in it
      eng.setFreeze(true); await sleep(200); await set({ offsetX: 0 })
      await each('freeze con logo pulito', (im, w) => { const [i, o] = red(im); ok(i >= 252 && o <= 2, w + ': dentro ' + i + ', fuori ' + o) })
      logo._isGif = true; logo._gifFrames = [0, 1, 2].map(() => ({ imageData: logo._texture.image, delay: 5 })); logo.gifSync = 'free'; logo._gifFrameIndex = 0
      const seen = new Set<number>(), stop = eng.onFrameRendered(() => seen.add(logo._gifFrameIndex))
      await sleep(300); stop(); logo._isGif = false
      ok(seen.size > 1, 'freeze: la GIF pulita e\\' ferma')
      await set({ visible: false })
      await each('freeze, logo nascosto', (im, w) => { const [, o] = red(im); ok(o <= 2 && at(im, 0.5, 0.5)[0] <= 2, w + ': il logo e\\' rimasto nel fotogramma congelato') })
      eng.setFreeze(false); eng.setActivePosts([]); eng.setMotionBlur(0); eng.setCamera({ zoom: 1, rotation: 0 }); await set({ visible: true, displace: 0 })

      // BLACK
      eng.setGrade({ lift: 0.3, vignette: 0.5, contrast: 0.7 }); eng.setPresence(1)
      const zero = (im: ImageData) => im.data.every((v, i) => i % 4 === 3 || v === 0)
      eng.setBlackout(true); await sleep(250)
      ok(!eng.hasOverBlack(), 'BLACK: hasOverBlack senza la scelta')
      await each('BLACK normale', (im, w) => ok(zero(im), w + ': non e\\' tutto zero'))
      await set({ clean: false, overBlack: true })
      ok(!eng.hasOverBlack(), 'BLACK: overBlack conta anche senza clean')
      await each('BLACK, overBlack senza clean', (im, w) => ok(zero(im), w + ': non e\\' tutto zero'))
      await set({ clean: true })
      ok(eng.hasOverBlack() && eng.isBlackout() && eng.isFlashLimit(), 'BLACK con logo: stato ' + [eng.hasOverBlack(), eng.isBlackout(), eng.isFlashLimit()])
      await each('BLACK con logo', (im, w) => {
        const [i] = red(im); let o = 0
        for (let y = 0; y < im.height; y++) for (let x = 0; x < im.width; x++) {
          if (Math.max(Math.abs((x + 0.5) / im.width - 0.5) * 16 / 9, Math.abs((y + 0.5) / im.height - 0.5)) < 0.135) continue
          const k = (y * im.width + x) * 4; o = Math.max(o, im.data[k], im.data[k + 1], im.data[k + 2])
        }
        ok(i >= 252 && o === 0, w + ': logo ' + i + ', fuori ' + o)
      })
      // an output opened now: main replays the state and the overlays with the updates merged in
      const late: any = new Engine(mk(), { remote: true })
      late.setRenderSize(320, 180)
      late.applyRemoteState(structuredClone(eng.stateSnapshot()))
      for (const d of cache.values()) await put(late, structuredClone(d))
      late.start(); await sleep(300)
      const [mine, his, theirs] = [await raw(eng), await raw(out), await raw(late)]
      ok(apart(mine, his) <= 3 && same(his, theirs), 'BLACK con logo: anteprima e uscita diverse di ' + apart(mine, his) + ', uscita aperta dopo di ' + gap(his, theirs))
      late.dispose()
      // freeze pressed in the dark draws one full frame: the logo must not blink off in it
      const dark: number[] = [], lc = new OffscreenCanvas(16, 9).getContext('2d', { willReadFrequently: true })!
      const off = eng.onFrameRendered((cv: any) => { lc.drawImage(cv, 0, 0, 16, 9); dark.push(lc.getImageData(8, 4, 1, 1).data[0]) })
      eng.setFreeze(true); await sleep(200); off(); eng.setFreeze(false)
      ok(dark.length > 3 && Math.min(...dark) > 200, 'freeze premuto con BLACK: il logo lampeggia ' + dark)
      eng.setBrightness(0.5); await sleep(300)
      near(at(await raw(out), 0.5, 0.5), [128, 0, 0], 'BLACK con logo, master a meta\\'')
      eng.setBrightness(0); await sleep(300)
      await each('BLACK con logo e master a zero', (im, w) => ok(zero(im), w + ': non e\\' tutto zero'))
      eng.setBrightness(1); await set({ visible: false })
      ok(!eng.hasOverBlack(), 'BLACK: un logo nascosto conta')
      await each('BLACK, logo nascosto', (im, w) => ok(zero(im), w + ': non e\\' tutto zero'))
      eng.setBlackout(false); eng.removeOverlay(logo.id)
      eng.setGrade({ contrast: 1, saturation: 1, vignette: 0, lift: 0, exposure: 1.1 }); eng.setPresence(0); eng.setImpact({ on: true })
      ok(!out.getOverlays().length, 'overlay rimasti sull\\'uscita')

      // 10e. upside down and mirrored, on a picture with no symmetry: what the wall gets once the projector turns it
      // physically is the picture itself, lettering included
      const turned = (im: ImageData, half: boolean) => {
        const r = new ImageData(im.width, im.height)
        for (let y = 0; y < im.height; y++) for (let x = 0; x < im.width; x++) {
          const i = (y * im.width + x) * 4, j = ((half ? im.height - 1 - y : y) * im.width + im.width - 1 - x) * 4
          for (let c = 0; c < 4; c++) r.data[j + c] = im.data[i + c]
        }
        return r
      }
      ok(eng.setCustomShader('varying vec2 vUv; void main() { gl_FragColor = vec4(0.2 + 0.6 * vUv.x, 0.2 + 0.6 * vUv.y, 0.5, 1.0); }', []), 'specchia: shader fermo rifiutato')
      out.setRenderSize(320, 180); await wall({}); await sleep(2500)   // the limiter lets go of BLACK
      eng.setFreeze(true); await sleep(300)
      const show = await raw(out)
      const flat = { keystone: DEFAULT_KEYSTONE }, down = rotateKeystone(DEFAULT_KEYSTONE), back = mirrorKeystone(DEFAULT_KEYSTONE)
      await wall({ keystone: down }); const hung = await raw(out)
      await wall({ keystone: back }); const behind = await raw(out)
      await wall({ keystone: mirrorKeystone(down) }); const two = await raw(out)
      ok(gap(show, hung) > 50 && gap(show, behind) > 50, 'capovolgi e specchia non cambiano niente')
      ok(gap(turned(hung, true), show) <= 2, 'capovolta e girata di mezzo giro: diversa di ' + gap(turned(hung, true), show))
      ok(gap(turned(behind, false), show) <= 2, 'specchiata e vista da dietro: diversa di ' + gap(turned(behind, false), show))
      ok(gap(turned(turned(two, true), false), show) <= 2, 'appesa e dietro al telo: diversa di ' + gap(turned(turned(two, true), false), show))

      // 10f. test card. Rim lit on the four sides, centre box in the output's colour, true circle at 0.4 of the height
      const mu = out.masterMaterial.uniforms
      const kept = () => JSON.stringify(['uSrcOff', 'uSrcScale', 'uGamma', 'uOutBright', 'uWarpOn', 'uWarpInv', 'uLift', 'uVignette', 'uExposure', 'uContrast', 'uSaturation'].map(k => mu[k].value))
      const bright = (p: number[]) => Math.max(...p)
      const card = (im: ImageData, w: string) => {
        const { width: W, height: H } = im
        for (const u of [0.03, 0.4, 0.97]) {
          const x = Math.floor(u * W), y = Math.floor(u * H)
          const px = (a: number, b: number) => [...im.data.slice((b * W + a) * 4, (b * W + a) * 4 + 3)]
          for (const [p, s] of [[px(x, 0), 'sopra'], [px(x, H - 1), 'sotto'], [px(0, y), 'sinistra'], [px(W - 1, y), 'destra']] as const)
            ok(p[0] < 30 && p[1] > 200 && p[2] > 230, w + ': cornice ' + s + ' ' + p)
        }
        // along the row and the column through the centre: the outermost white between box and grid is the circle
        const near2 = (u: number, v: number) => { let m = 0; for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) m = Math.max(m, Math.min(...at(im, u + a / W, v + b / H))); return m }
        for (const deg of [35, 60, 120, 145, 215, 240, 300, 325]) {
          const t = deg * Math.PI / 180, r = 0.4
          ok(near2(0.5 + r * Math.cos(t) * 9 / 16, 0.5 + r * Math.sin(t)) > 200, w + ': cerchio assente a ' + deg + ' gradi')
        }
        let ink = 0
        for (let i = 0; i < W * H; i++) { const x = i % W, y = Math.floor(i / W); if (Math.abs(x / W - 0.5) < 0.2 && Math.abs(y / H - 0.5) < 0.1 && im.data[i * 4] < 30 && im.data[i * 4 + 1] > 200) ink++ }
        ok(ink > W * H * 0.003, w + ': nessuna scritta al centro, ' + ink)
      }
      await wall({ ...flat, src: [0.5, 0, 0.5, 1], gamma: 2, brightness: 0.4 }); await sleep(200)
      const half = await raw(out), was = kept(), con = await raw(eng)
      out.setTestCard(1); await sleep(250)
      card(await raw(out), 'griglia su meta\\' fetta e FREEZE')
      ok(kept() === was, 'griglia accesa: gli uniform non tornano, ' + kept() + ' contro ' + was)
      ok(!('testCard' in out.stateSnapshot()), 'griglia: e\\' nello stato')
      eng.setTestCard(1); await sleep(100)
      ok(same(await raw(eng), con), 'la console mostra la griglia')
      out.setTestCard(2); await sleep(150)
      ok(at(await raw(out), 0.5, 0.002)[0] > 230, 'uscita 2: stesso colore della prima')
      out.setTestCard(1); out.setRenderSize(400, 100); await sleep(150)
      ok(out.cardTexture.image.width === 400 && out.cardTexture.image.height === 100, 'griglia non rifatta alla nuova misura')
      out.setRenderSize(320, 180); await sleep(150)
      out.setTestCard(null); await sleep(200)
      const after = await raw(out)
      ok(same(after, half), 'griglia spenta: pixel diversi di ' + gap(after, half))
      ok(kept() === was && !out.cardTexture, 'griglia spenta: resta qualcosa')
      eng.setBrightness(0); out.setTestCard(1); await sleep(300)
      card(await raw(out), 'griglia col master a zero')
      out.setTestCard(null); eng.setBrightness(1); eng.setFreeze(false); await wall({})

      // 10g. all three uses of the master pass together: limiter holding, a logo that stays in BLACK, the card on and off
      beatMs = 300
      ok(eng.setCustomShader('uniform float uBeatPhase; void main() { gl_FragColor = vec4(vec3(exp(-uBeatPhase * 4.0)), 1.0); }', []), 'lampi: shader rifiutato')
      const mark = await eng.addOverlay('logo.png', url, undefined, { scale: 0.5 })
      eng.updateOverlay(mark.id, { clean: true, overBlack: true }); await sleep(2500)
      ok(out.isFlashLimiting(), 'tutto insieme: il limitatore non sta agendo')
      out.setTestCard(1); await sleep(250)
      const lit = await raw(out); card(lit, 'griglia col limitatore attivo'); ok(out.isFlashLimit() && mu.uLimitAmt.value === 0, 'griglia: il limitatore la tocca')
      eng.setBlackout(true); await sleep(250)
      ok(same(await raw(out), lit), 'griglia in BLACK diversa')
      out.setTestCard(null); await sleep(250)
      { const im = await raw(out); ok(at(im, 0.5, 0.5)[0] >= 200 && bright(at(im, 0.1, 0.1)) === 0, 'BLACK con logo dopo la griglia: ' + at(im, 0.5, 0.5) + ' / ' + at(im, 0.1, 0.1)) }
      eng.setBlackout(false); await sleep(2000)
      ok(out.isFlashLimiting(), 'tutto insieme: il limitatore non e\\' ripartito')
      eng.removeOverlay(mark.id); beatMs = 60000 / 128
    }

    // 11. snapshot parity, stock effect first: every mirrored field off the value it had
    const start = snap(eng)
    eng.setEffect('rings', { immediate: true })
    eng.setActivePosts(['bloom', 'mirror']); eng.setPostAmount('mirror', 0.35)
    eng.setColors('#123456', '#654321', '#abcdef'); eng.setColorTransitionSpeed(0.6)
    eng.setDeckBEffect('tunnel'); eng.setCrossfade(0.4); eng.setBlendMode('screen'); eng.setMaskSoft(0.7)
    eng.setVideoDeck({ enabled: true, clips: [{ path: '/x/a.mp4', name: 'a', bpm: 140 }, { path: '/x/b.mp4', name: 'b', bpm: 150 }], barsPerClip: 16, clip: 1 })
    eng.setMeshModelFile({ name: 'm.glb', path: '/x/m.glb' }); eng.setImgbeatImages([{ name: 'i.png', path: '/x/i.png' }])
    eng.setMotionBlur(0.3); eng.setGrade({ contrast: 1.2, exposure: 1.1 })
    eng.setParamValue('speed', 2.2); eng.setIntensity(0.45)
    eng.setCamera({ zoom: 1.4, rotation: 12 }); eng.setImpact({ intensity: 0.8, on: false })
    eng.setLineBoost(0.9); eng.setPresence(0.6); eng.setBrightness(0.65)
    eng.setFlashLimit(false); eng.setClipShow(true, 1, 0)
    eng.setFreeze(true); eng.setBlackout(true)
    const stock = parity('parita\\' con effetto di serie')
    eng.setCustomShader('uniform sampler2D foto; uniform float quanto; void main() { gl_FragColor = texture2D(foto, vec2(quanto)); }',
      [{ key: 'quanto', label: 'Quanto', min: 0, max: 1, default: 0.5 }], ['foto'])
    eng.setCustomImage('foto', PNG)
    eng.setParamValue('quanto', 0.25)
    const custom = parity('parita\\' con shader custom')
    // a field nobody moved proves nothing: it would be equal even if never applied
    for (const f of Object.keys({ ...stock, ...custom })) {
      if (f in NOT_MIRRORED) continue
      ok(canon(start[f]) !== canon(stock[f]) || canon(stock[f]) !== canon(custom[f]), 'parita\\': il campo ' + f + ' non viene mosso dal test')
    }

    ;(window as any).__done = { n, fails, notes, base: { C: base.C && f1(base.C.mean), R: base.R && f1(base.R.mean) } }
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
  const win = new BrowserWindow({ width: 680, height: 220, show: false, paintWhenInitiallyHidden: true,
    webPreferences: { backgroundThrottling: false } })
  win.webContents.on('console-message', (_e, _l, msg) => {
    if (msg === 'PROBE_DONE') win.webContents.executeJavaScript('JSON.stringify(window.__done)').then(j => {
      fs.writeFileSync(process.env.OUT, j); app.quit() })
  })
  setTimeout(() => app.quit(), 170000)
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
  console.error('check:render — la finestra non ha dato un risultato (DEBUG=1 per i log)')
  process.exit(1)
} finally {
  rmSync(T, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
}
if (res.fails.length) {
  for (const f of res.fails) console.error('  FAIL', f)
  console.error('  limitatore:', JSON.stringify(res.notes))
  process.exit(1)
}
console.log(`check:render OK — ${res.n} controlli (luminanza media controllo ${res.base.C}, output ${res.base.R})\n  limitatore: ${JSON.stringify(res.notes)}`)

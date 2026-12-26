#!/usr/bin/env node
/**
 * The Auto VJ's promises, checked without a projector:
 *
 * - every scene names a real effect, real params and real post-FX (a typo
 *   here is a scene that silently applies nothing, in the middle of a set)
 * - every genre has scenes for all four phases (break, build, groove, peak)
 * - in the groove it switches on downbeats, one phrase apart, never two of a
 *   family back to back
 * - a break fades slow into a break scene and then holds
 * - the drop cuts, on the first kick, to a peak scene, with a new palette
 * - with no beats at all it still moves, at the genre's tempo
 *
 * - with the preferences untouched it picks as it always did; an excluded
 *   effect never comes back, the pace moves the phrase and nothing else
 * - an imported shader is a scene of its own; one that cannot go on air is
 *   turned down once, and the picture stays
 *
 *     node scripts/check-autovj.mjs
 */
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import assert from 'node:assert/strict'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const load = async (entry) => {
  const out = await build({ entryPoints: [join(REPO, entry)], bundle: true, format: 'esm', write: false, platform: 'neutral' })
  return import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))
}
const { AutoVJ, GENRE_CONFIGS, FAMILY, phraseBars, BREAK_CUT, DROP_CUT, PHASE_DRIVE, sceneKey } = await load('src/engine/AutoVJ.ts')
const { EFFECT_PARAMS, COMMON_PARAMS, NO_SPEED } = await load('src/engine/EffectParams.ts')

// keep in sync with PostId in src/engine/Engine.ts — this list is a literal
// copy (the type itself is erased at runtime) and had drifted silently: it
// was missing 8 of 18 posts, so nothing ever caught that those 8 sat unused
// in every genre config until a manual audit found it (2026-10-15)
const POSTS = new Set([
  'bloom', 'rgb-split', 'chromatic', 'feedback', 'filmgrain', 'scanlines', 'pixelate', 'mirror', 'invert',
  'rgb-delay', 'displace', 'frame-glitch', 'outline',
  'anamorphic', 'tiltshift', 'cinegrade', 'godrays', 'halation',
])
const COMMON = new Set(COMMON_PARAMS.map(p => p.key))

let checks = 0
const check = (name, fn) => { fn(); checks++; console.log('  ok', name) }

// ---------------------------------------------------------------- tables
check('ogni scena nomina effetto, parametri e post-FX veri', () => {
  for (const [genre, cfg] of Object.entries(GENRE_CONFIGS)) {
    for (const sc of cfg.scenes) {
      const defs = EFFECT_PARAMS[sc.effect]
      assert.ok(defs, `${genre}: effetto sconosciuto '${sc.effect}'`)
      assert.ok(FAMILY[sc.effect], `${genre}: '${sc.effect}' senza famiglia`)
      const keys = new Set(defs.map(d => d.key))
      assert.ok(!(sc.params?.speed && NO_SPEED.has(sc.effect)), `${genre}/${sc.phase}/${sc.effect}: 'speed' non muove questo effetto`)
      for (const [key, sp] of Object.entries(sc.params ?? {})) {
        assert.ok(keys.has(key) || COMMON.has(key), `${genre}/${sc.effect}: parametro '${key}' inesistente`)
        const def = defs.find(d => d.key === key) ?? COMMON_PARAMS.find(d => d.key === key)
        if (def && sp.source && sp.depth > 0) assert.ok(sp.value < def.max, `${genre}/${sc.phase}/${sc.effect}.${key}: gia' al massimo, '${sp.source}' non lo muove`)
        if (def && typeof sp.value === 'number') {
          assert.ok(sp.value >= def.min && sp.value <= def.max,
            `${genre}/${sc.effect}.${key}=${sp.value} fuori da [${def.min}, ${def.max}]`)
        }
      }
      for (const post of sc.posts) assert.ok(POSTS.has(post), `${genre}/${sc.effect}: post '${post}'`)
    }
    for (const pal of cfg.palettes) assert.ok(pal.length === 3 && pal.every(c => /^#[0-9a-f]{6}$/i.test(c)), genre)
  }
})

// N1: posts carry their own amount. Mirror's amount is its mode (<= 0.4 is
// kaleido) and displace's is its kind (low = soft waves): at 1 trance and
// psytrance never got a kaleido and every pause had full-noise displace
check('intensita\' dei post per scena: kaleido in trance e psy, displace morbido in pausa', () => {
  for (const [genre, cfg] of Object.entries(GENRE_CONFIGS)) for (const sc of cfg.scenes) {
    const at = `${genre}/${sc.phase}/${sc.effect}`
    for (const [post, amt] of Object.entries(sc.amounts ?? {})) {
      assert.ok(sc.posts.includes(post), `${at}: intensita' per '${post}' che non e' nella catena`)
      assert.ok(amt >= 0 && amt <= 1, `${at}: ${post}=${amt}`)
    }
    const amt = (p) => sc.amounts?.[p] ?? 1
    if ((genre === 'trance' || genre === 'psytrance') && sc.posts.includes('mirror')) assert.ok(amt('mirror') <= 0.4, `${at}: mirror ${amt('mirror')} non e' kaleido`)
    if (sc.phase === 'break' && sc.posts.includes('displace')) assert.ok(amt('displace') <= 0.4, `${at}: displace ${amt('displace')} in pausa`)
  }
  const vj = new AutoVJ()
  const got = []
  vj.onPostChange = (posts, amounts) => got.push({ posts, amounts })
  vj.setGenre('psytrance')
  vj.setEnabled(true)
  const sc = GENRE_CONFIGS.psytrance.scenes.find(s => s.posts.includes('mirror'))
  // whatever scene it picks, its amounts must reach the callback the app wires to the engine
  for (let i = 0; i < 1000 && !got.some(g => g.posts.includes('mirror')); i++) vj['switchTo'](GENRE_CONFIGS.psytrance, sc.phase, { type: 'cut', seconds: 0 })
  const hit = got.find(g => g.posts.includes('mirror'))
  assert.ok(hit, 'nessuna scena con mirror in 1000 cambi')
  assert.ok(hit.amounts?.mirror <= 0.2, `onPostChange senza intensita': ${JSON.stringify(hit.amounts)}`)
})

// the drop calls four callbacks in a row: without the batch the projector gets the cut in two pieces
check('un cambio di scena esce in una sola emissione', () => {
  const app = readFileSync(join(REPO, 'src/renderer/App.tsx'), 'utf8')
  assert.deepEqual(app.match(/.*\bvj\.update\(/g)?.map(s => s.trim()), ['eng.batch(() => vj.update('])
})

// A1: the phase drives Intensity and the camera push-in; the hand wins in
// between, a hold freezes it, every genre's override is a real phase and range
check('la fase guida intensita\' e spinta della camera (A1)', () => {
  for (const [genre, cfg] of Object.entries(GENRE_CONFIGS)) for (const [ph, d] of Object.entries(cfg.drive ?? {})) {
    assert.ok(ph in PHASE_DRIVE, `${genre}: fase '${ph}'`)
    for (const [k, x] of Object.entries(d)) assert.ok(['intensity', 'push'].includes(k) && x >= 0 && x <= 1, `${genre}/${ph}.${k}=${x}`)
  }
  const vj = new AutoVJ()
  const got = []
  vj.onDriveChange = (d) => got.push(d)
  vj['setPhase']('peak'); assert.equal(got.length, 0, 'spento: niente drive')
  vj.setGenre('trance'); vj.setEnabled(true)
  assert.deepEqual(got.at(-1), PHASE_DRIVE.peak, 'accensione: la fase seguita da spento')
  vj['setPhase']('groove'); assert.deepEqual(got.at(-1), PHASE_DRIVE.groove)
  vj['setPhase']('break'); assert.deepEqual(got.at(-1), PHASE_DRIVE.break)
  vj['setPhase']('peak'); assert.deepEqual(got.at(-1), PHASE_DRIVE.peak)
  assert.ok(PHASE_DRIVE.peak.intensity > PHASE_DRIVE.groove.intensity && PHASE_DRIVE.groove.intensity > PHASE_DRIVE.break.intensity, 'pausa < groove < picco')
  const n = got.length
  vj['setPhase']('peak'); assert.equal(got.length, n, 'stessa fase: niente drive')
  vj.setGenre('hard-tekno'); assert.equal(got.at(-1).intensity, 0.9, 'cambio genere: override del picco')
  vj.setHeld(true); vj['setPhase']('break'); assert.equal(got.length, n + 1, 'tenuto: niente drive')
  vj.setHeld(false); assert.deepEqual(got.at(-1), PHASE_DRIVE.break, 'rilascio: la fase attuale')
  vj.setGenre('ambient'); vj['setPhase']('peak'); assert.equal(got.at(-1).push, 0, 'ambient: niente spinta')
})

check('ogni genere ha scene per pausa, groove e picco, e piu\' di una famiglia per fase', () => {
  for (const [genre, cfg] of Object.entries(GENRE_CONFIGS)) {
    for (const phase of ['break', 'build', 'groove', 'peak']) {
      const scenes = cfg.scenes.filter(sc => sc.phase === phase)
      assert.ok(scenes.length >= 3, `${genre}: ${scenes.length} scene di ${phase}`)
      const families = new Set(scenes.map(sc => FAMILY[sc.effect]))
      assert.ok(families.size >= 2, `${genre}/${phase}: una sola famiglia`)
    }
    assert.ok(cfg.palettes.length >= 2, genre)
    assert.ok(cfg.phraseBars >= 4, genre)
  }
})

// The six frame-manipulation posts (v0.59) spread through the scenes (S10):
// floors a little under what the tables hold, so a rewrite that drops them
// back to bloom/chromatic everywhere fails here.
check('i sei post di manipolazione del frame sono distribuiti, con le loro regole', () => {
  // 0.86: feedback 61 → 38, outline 33 → 25, rgb-delay 65 → 32, frame-glitch 39 → 38 (the rules of the next check)
  const SIX = { feedback: [35, 8], displace: [35, 9], 'frame-glitch': [35, 6], outline: [22, 7], 'rgb-delay': [29, 8], mirror: [35, 9] }
  // strict pixel grid: a row shift, a trail or a fold breaks the drawing
  const PIXEL_ART = new Set(['titanhand', 'kaijustomp', 'robokaiju', 'airdancers', 'chatter'])
  // these stay clean and slow
  const CLEAN = new Set(['minimal-hypnotic', 'ambient'])
  const all = Object.entries(GENRE_CONFIGS).flatMap(([genre, cfg]) => cfg.scenes.map(sc => ({ genre, ...sc })))
  for (const sc of all) {
    const at = `${sc.genre}/${sc.phase}/${sc.effect}`
    assert.ok(sc.posts.length <= 3, `${at}: catena di ${sc.posts.length} post`)
    assert.equal(new Set(sc.posts).size, sc.posts.length, `${at}: post ripetuto`)
    if (PIXEL_ART.has(sc.effect)) assert.ok(!sc.posts.some(p => p in SIX || p === 'pixelate'), `${at}: pixel art con ${sc.posts}`)
    if (sc.posts.includes('frame-glitch')) assert.notEqual(sc.phase, 'break', `${at}: glitch in pausa`)
    if (CLEAN.has(sc.genre)) assert.ok(!sc.posts.includes('frame-glitch') && !sc.posts.includes('outline'), `${at}: ${sc.posts}`)
  }
  for (const [post, [minScenes, minGenres]] of Object.entries(SIX)) {
    const with_ = all.filter(sc => sc.posts.includes(post))
    assert.ok(with_.length >= minScenes, `${post}: ${with_.length} scene, ne servono ${minScenes}`)
    const genres = new Set(with_.map(sc => sc.genre)).size
    assert.ok(genres >= minGenres, `${post}: ${genres} generi, ne servono ${minGenres}`)
  }
  for (const [genre, cfg] of Object.entries(GENRE_CONFIGS)) {
    const used = Object.keys(SIX).filter(p => cfg.scenes.some(sc => sc.posts.includes(p)))
    assert.ok(used.length >= 3, `${genre}: solo ${used} dei sei`)
  }
  const PHASES = ['groove', 'build', 'peak', 'break']
  for (const post of Object.keys(SIX)) {
    const n = PHASES.map(ph => all.filter(sc => sc.phase === ph && sc.posts.includes(post)).length)
    console.log(`     ${post.padEnd(13)}${PHASES.map((ph, i) => `${ph} ${String(n[i]).padStart(3)}`).join('  ')}  tot ${n.reduce((a, b) => a + b)}`)
  }
})

// The Auto VJ turns a scene's posts on at full amount: there is no per-scene
// dose, so a post that only works at a low one has to stay off the scene.
check('i post a piena dose non stanno sugli effetti che rovinano', () => {
  // rgb-delay takes green and blue from 4 and 8 frames back, at half
  // resolution. On an effect that flashes on the kick every flash arrives red,
  // then green, then blue: a coloured strobe that breaks a mono palette.
  const KICK_FLASH = new Set(['impact', 'kickworks', 'pump', 'flash', 'strobegrid', 'eclipse', 'spaceghost'])
  // ...and thin bright lines soften and split in the 960x540 history
  const THIN_LINES = new Set(['lasers', 'beamfield', 'lissajous', 'stringart'])
  // ...and where nothing moves there is no delay to see, only the softening
  const SLOW_BREAK = new Set(['android', 'gyroid', 'aurora', 'eclipse'])
  // feedback (decay 0.97, max blend) fills these to a solid: bright over much of the frame, or dense line art
  const DENSE = new Set(['vortex', 'rings', 'mandala', 'sacred'])
  for (const [genre, cfg] of Object.entries(GENRE_CONFIGS)) for (const sc of cfg.scenes) {
    const at = `${genre}/${sc.phase}/${sc.effect} [${sc.posts}]`
    const has = (p) => sc.posts.includes(p)
    if (has('rgb-delay')) {
      assert.ok(!KICK_FLASH.has(sc.effect), `${at}: rgb-delay su un lampo di cassa`)
      assert.ok(!THIN_LINES.has(sc.effect), `${at}: rgb-delay su linee sottili`)
      assert.ok(!(sc.phase === 'break' && SLOW_BREAK.has(sc.effect)), `${at}: rgb-delay su una pausa ferma`)
      assert.ok(!has('chromatic') && !has('rgb-split'), `${at}: due post che separano i canali`)
    }
    if (has('feedback')) {
      assert.ok(!DENSE.has(sc.effect), `${at}: feedback su un effetto pieno`)
      // grain before feedback: the trail keeps the grain and the blacks lift to a moving grey
      assert.ok(!has('filmgrain'), `${at}: feedback dopo la grana`)
    }
    // the words have to stay readable
    if (sc.effect === 'typeslam') assert.ok(!has('outline') && !has('frame-glitch'), `${at}: testo illeggibile`)
  }
})

// ---------------------------------------------------------------- simulator
/** Drives an AutoVJ with a synthetic track: 60 fps, beats from the BPM. */
function run(genre, script, setup) {
  const vj = new AutoVJ()
  setup?.(vj)
  const bpm = GENRE_CONFIGS[genre].preferredBpm
  const events = []
  vj.onSceneChange = (scene, cut, phase) => events.push({ t: clock, scene, cut, phase, beat: beats })
  vj.onPaletteChange = (p) => events.push({ t: clock, palette: p })
  vj.onPhaseChange = (p) => events.push({ t: clock, to: p })
  vj.onDriveChange = (d) => events.push({ t: clock, drive: d })
  let clock = 0, beats = 0, nextBeat = 0
  vj.setGenre(genre)
  vj.setEnabled(true)
  const beatMs = 60000 / bpm
  // raw bass: a bassline floor plus, while the kick plays, a sharp spike on
  // every beat that decays over ~120 ms. A break keeps the floor and loses the
  // spikes — that is what the detector has to see.
  for (const step of script) {
    const end = clock + step.ms
    if (step.enabled !== undefined) vj.setEnabled(step.enabled)
    if (step.genre) vj.setGenre(step.genre)
    while (clock < end) {
      const beat = step.beats !== false && clock >= nextBeat
      if (beat) { nextBeat += beatMs; beats++ }
      // the grid keeps running under a break: without this the first frames after it fired one beat each
      else if (clock >= nextBeat) nextBeat += beatMs
      const barPhase = ((clock / beatMs) % 4) / 4
      const sinceBeat = (clock % beatMs)
      const spike = step.beats === false ? 0
        : step.soft ? 0.15 * Math.sin(2 * Math.PI * clock / beatMs)   // a kick faded in: no sharp attack, so no drop
        : 0.28 * Math.exp(-sinceBeat / 120)
      const bassRaw = step.silent ? 0 : (step.bassRaw ?? 0.5) + spike
      const energyRaw = step.silent ? 0 : (step.energyRaw ?? 0.2)
      vj.update({ beat, energy: step.energy, bass: step.bass, barPhase, bassRaw, energyRaw }, clock)
      clock += 1000 / 60
    }
  }
  return { events, vj, beatMs }
}
const scenes = (ev) => ev.filter(e => e.scene)

check('nel groove cambia sulla battuta, una frase alla volta, mai due della stessa famiglia', () => {
  const cfg = GENRE_CONFIGS['hard-tekno']
  const { events, beatMs } = run('hard-tekno', [{ ms: 120000, energy: 0.5, bass: 0.6 }])
  const sc = scenes(events)
  assert.ok(sc.length >= 5, `solo ${sc.length} cambi in due minuti`)
  for (const e of sc) {
    assert.equal(e.phase, 'groove')
    assert.equal(e.scene.phase, 'groove', e.scene.effect)
    assert.deepEqual(e.cut, cfg.cut)
    // on a downbeat: the beat count at the switch is a multiple of four (+/- the frame)
    assert.ok(e.beat % 4 === 0 || e.beat % 4 === 1, `cambio fuori battuta al beat ${e.beat}`)
  }
  for (let i = 1; i < sc.length; i++) {
    const beatsApart = Math.round((sc[i].t - sc[i - 1].t) / beatMs)
    assert.ok(Math.abs(beatsApart - cfg.phraseBars * 4) <= 4, `${beatsApart} beat fra due scene, attesi ${cfg.phraseBars * 4}`)
    assert.notEqual(FAMILY[sc[i].scene.effect], FAMILY[sc[i - 1].scene.effect], `${sc[i - 1].scene.effect} -> ${sc[i].scene.effect}`)
    assert.notEqual(sc[i].scene.effect, sc[i - 1].scene.effect)
  }
})

check('la pausa entra piano su una scena di pausa e poi tiene', () => {
  const { events, vj } = run('hard-tekno', [
    { ms: 20000, energy: 0.5, bass: 0.6 },
    { ms: 30000, energy: 0.3, bass: 0.08, beats: false },
  ])
  const sc = scenes(events).filter(e => e.t > 20000)
  assert.ok(sc.length >= 1, 'nessun cambio nella pausa')
  assert.ok(sc[0].t - 20000 < 6000, `la pausa e\' arrivata dopo ${(sc[0].t - 20000) | 0} ms`)
  assert.equal(sc[0].phase, 'break')
  assert.equal(sc[0].scene.phase, 'break')
  assert.deepEqual(sc[0].cut, BREAK_CUT)
  // hold: at most one more change in the following 30 s (the slow break rotation)
  assert.ok(sc.length <= 2, `${sc.length} cambi in 30 s di pausa`)
  assert.equal(vj.getPhase(), 'break')
})

check('il drop taglia sul primo kick, su una scena di picco, con palette nuova', () => {
  const { events } = run('hard-tekno', [
    { ms: 20000, energy: 0.5, bass: 0.6 },
    { ms: 12000, energy: 0.3, bass: 0.08, beats: false },
    { ms: 8000, energy: 0.9, bass: 0.95 },
  ])
  const drop = scenes(events).find(e => e.t >= 32000)
  assert.ok(drop, 'nessun cambio al drop')
  assert.ok(drop.t - 32000 < 250, `il drop e\' arrivato dopo ${(drop.t - 32000) | 0} ms`)
  assert.equal(drop.phase, 'peak')
  assert.equal(drop.scene.phase, 'peak')
  assert.deepEqual(drop.cut, DROP_CUT)
  const pal = events.find(e => e.palette && e.t >= 32000 && e.t <= drop.t)
  assert.ok(pal, 'nessuna palette nuova sul drop')
})

check('dopo il drop il picco tiene: niente groove al fotogramma dopo, niente seconda scena', () => {
  // the drop is louder than the groove before it, but `loud` starts from the break's level
  const { events, vj, beatMs } = run('hard-tekno', [
    { ms: 90000, energy: 0.5, bass: 0.6, energyRaw: 0.45 },
    { ms: 20000, energy: 0.3, bass: 0.08, beats: false, energyRaw: 0.22 },
    { ms: 30000, energy: 0.9, bass: 0.95, energyRaw: 0.5 },
  ])
  const drop = scenes(events).find(e => e.t >= 110000 && e.phase === 'peak')
  assert.ok(drop && drop.cut.seconds === 0 && drop.t < 110500, 'nessun drop')
  const after = events.filter(e => e.t > drop.t)
  assert.deepEqual(after.filter(e => e.to).map(e => e.to), [], 'la fase ha lasciato il picco dopo il drop')
  // the next scene is the peak's own half phrase, not one fired by a groove → peak bounce
  const halfPhraseMs = GENRE_CONFIGS['hard-tekno'].phraseBars * 2 * beatMs
  const next = scenes(after)[0]
  assert.ok(!next || next.t - drop.t > halfPhraseMs - 4 * beatMs, `seconda scena ${((next?.t - drop.t) / 1000).toFixed(1)} s dopo il drop`)
  assert.equal(vj.getPhase(), 'peak')
})

check('un drop piu\' piano della media torna groove solo finita la tenuta', () => {
  const { events } = run('hard-tekno', [
    { ms: 90000, energy: 0.5, bass: 0.6, energyRaw: 0.45 },
    { ms: 20000, energy: 0.3, bass: 0.08, beats: false, energyRaw: 0.22 },
    { ms: 30000, energy: 0.9, bass: 0.95, energyRaw: 0.3 },
  ])
  const drop = scenes(events).find(e => e.t >= 110000 && e.phase === 'peak')
  const groove = events.find(e => e.to === 'groove' && e.t > drop.t)
  assert.ok(groove, 'il picco non si e\' mai rilasciato')
  assert.ok(groove.t - drop.t >= 8000 - 20, `groove ${((groove.t - drop.t) / 1000).toFixed(1)} s dopo il drop`)
})

check('la salita: pausa che si alza senza kick, poi il drop la chiude', () => {
  const { events, vj } = run('hard-tekno', [
    { ms: 20000, energy: 0.5, bass: 0.6, energyRaw: 0.2 },
    { ms: 12000, energy: 0.3, bass: 0.08, beats: false, energyRaw: 0.12 },
    { ms: 12000, energy: 0.5, bass: 0.08, beats: false, energyRaw: 0.2 },
    { ms: 6000, energy: 0.9, bass: 0.95, energyRaw: 0.3 },
  ])
  const build = scenes(events).find(e => e.phase === 'build')
  assert.ok(build, 'nessuna scena di salita')
  assert.ok(build.t > 32000 && build.t < 40000, `salita a ${(build.t / 1000) | 0} s`)
  assert.equal(build.scene.phase, 'build')
  const drop = scenes(events).find(e => e.t >= 44000)
  assert.ok(drop && drop.cut.seconds === 0 && drop.phase === 'peak', 'il drop dopo la salita non taglia')
  assert.equal(vj.getPhase(), 'peak')
})

check('onPhaseChange suona a ogni cambio di fase, scena o no', () => {
  const vj = new AutoVJ()
  const seen = []
  vj.onPhaseChange = (p) => seen.push(p)
  vj.setGenre('hard-tekno'); vj.setEnabled(true)
  let clock = 0
  const step = (ms, f) => { const end = clock + ms; while (clock < end) { vj.update(f(clock), clock); clock += 1000 / 60 } }
  const beatMs = 60000 / 155
  step(20000, t => ({ beat: t % beatMs < 17, energy: 0.5, bass: 0.6, barPhase: ((t / beatMs) % 4) / 4, bassRaw: 0.5 + 0.28 * Math.exp(-(t % beatMs) / 120), energyRaw: 0.2 }))
  step(12000, t => ({ beat: false, energy: 0.3, bass: 0.1, barPhase: 0, bassRaw: 0.5, energyRaw: 0.12 }))
  assert.deepEqual(seen, ['break'])
})

check('le scene mie entrano in rotazione, e con "solo le mie" sono la rotazione', () => {
  const mineScene = { effect: 'glitch', phase: 'groove', posts: ['scanlines'], params: { blocks: { value: 10 } } }
  const mk = (onlyMine) => {
    const vj = new AutoVJ()
    const seen = []
    vj.onSceneChange = (sc) => seen.push(sc.effect)
    vj.setGenre('hard-tekno'); vj.setEnabled(true)
    vj.setUserScenes({ 'hard-tekno': [mineScene] }, onlyMine)
    const beatMs = 60000 / 155
    // the pick is random among ~14 groove scenes: run until it shows, up to
    // twenty minutes, instead of betting on four (that flaked one run in four)
    for (let t = 0; t < 1200000; t += 1000 / 60) {
      vj.update({ beat: t % beatMs < 17, energy: 0.5, bass: 0.6, barPhase: ((t / beatMs) % 4) / 4, bassRaw: 0.5 + 0.28 * Math.exp(-(t % beatMs) / 120), energyRaw: 0.2 }, t)
      if (!onlyMine && seen.includes('glitch') && seen.length > 3) break
      if (onlyMine && seen.length >= 6) break
    }
    return seen
  }
  const mixed = mk(false)
  assert.ok(mixed.includes('glitch'), 'la scena mia non e\' mai uscita in venti minuti')
  assert.ok(mixed.some(e => e !== 'glitch'), 'con "tutte" uscivano solo le mie')
  const only = mk(true)
  assert.ok(only.length >= 5 && only.every(e => e === 'glitch'), `con "solo le mie": ${only.join(',')}`)
})

check('al picco le scene durano mezza frase', () => {
  const cfg = GENRE_CONFIGS['hard-tekno']
  const { events, beatMs } = run('hard-tekno', [{ ms: 60000, energy: 0.5, bass: 0.6, energyRaw: 0.2 }, { ms: 90000, energy: 0.9, bass: 0.8, energyRaw: 0.26 }])
  const sc = scenes(events).filter(e => e.t > 70000 && e.t < 140000)
  assert.ok(sc.length >= 6, `solo ${sc.length} cambi al picco`)
  for (const e of sc) assert.equal(e.scene.phase, 'peak', e.scene.effect)
  for (let i = 1; i < sc.length; i++) {
    const beatsApart = Math.round((sc[i].t - sc[i - 1].t) / beatMs)
    assert.ok(Math.abs(beatsApart - cfg.phraseBars * 2) <= 4, `${beatsApart} beat al picco, attesi ${cfg.phraseBars * 2}`)
  }
})

check('la palette cambia a blocchi di quattro scene, non a caso', () => {
  const { events } = run('acid-techno', [{ ms: 300000, energy: 0.5, bass: 0.6 }])
  let since = 0
  for (const e of events) {
    if (e.scene) since++
    if (e.palette) { assert.equal(since, 4, `palette dopo ${since} scene`); since = 0 }
  }
})

check('senza beat il tempo del genere manda avanti la frase', () => {
  const cfg = GENRE_CONFIGS['hard-tekno']
  const { events } = run('hard-tekno', [{ ms: 60000, energy: 0.5, bass: 0.6, beats: false }])
  const sc = scenes(events)
  const phraseMs = cfg.phraseBars * 4 * 60000 / cfg.preferredBpm
  assert.ok(sc.length >= Math.floor(60000 / phraseMs) - 1, `solo ${sc.length} cambi senza beat`)
  assert.ok(sc.length <= Math.ceil(60000 / phraseMs) + 1, `${sc.length} cambi senza beat: troppi`)
})

check('il silenzio e\' una pausa: nessun cambio ogni cinque secondi', () => {
  const { events, vj } = run('dark-industrial', [{ ms: 60000, energy: 0, bass: 0, beats: false, silent: true }])
  const sc = scenes(events)
  assert.ok(sc.length <= 3, `${sc.length} cambi in un minuto di silenzio`)
  assert.equal(vj.getPhase(), 'break')
  for (const e of sc) assert.equal(e.scene.phase, 'break')
})

// The phrase can run out just before the drop: the switch left armed for the
// downbeat used to fire right after the cut and throw the drop's scene away.
check('il drop consuma il cambio in attesa: nessuna seconda scena subito dopo il taglio', () => {
  const beatMs = 60000 / GENRE_CONFIGS['hard-tekno'].preferredBpm
  for (let n = 60; n <= 90; n++) {   // 75 beats is the reported case
    const at = (64 + n) * beatMs
    const { events } = run('hard-tekno', [
      { ms: 64 * beatMs, energy: 0.5, bass: 0.6 },
      { ms: n * beatMs, energy: 0.3, bass: 0.08, beats: false },
      { ms: 3000, energy: 0.9, bass: 0.95 },
    ])
    // from the cut on: a break scene in the frame before it is covered by the cut itself
    const sc = scenes(events).filter(e => e.t >= at - 1 && (e.phase !== 'break' || e.t > at + 100))
    assert.ok(sc.length === 1 && sc[0].phase === 'peak', `pausa di ${n} battiti: ${sc.map(e => `${e.phase} a ${(e.t - at) | 0} ms`).join(', ')}`)
  }
})

check('con una o due scene mie nessun effetto torna entro tre cambi', () => {
  const cfg = GENRE_CONFIGS['hard-tekno']
  const free = Object.keys(FAMILY).filter(e => !cfg.scenes.some(sc => sc.effect === e))
  for (const [count, lo, hi] of [[1, 0.12, 0.22], [2, 0.2, 0.32]]) {
    const mine = free.slice(0, count)
    const vj = new AutoVJ()
    const seen = []
    vj.onSceneChange = (sc) => seen.push(sc.effect)
    vj.setGenre('hard-tekno'); vj.setEnabled(true)
    vj.setUserScenes({ 'hard-tekno': mine.map(effect => ({ effect, phase: 'groove', posts: [] })) }, false)
    for (let i = 0; i < 4000; i++) vj['switchTo'](cfg, 'groove', cfg.cut)
    const back = seen.filter((e, i) => seen.slice(Math.max(0, i - 3), i).includes(e)).length
    assert.equal(back, 0, `${count} scene mie: ${back} ritorni entro tre cambi su ${seen.length}`)
    const share = seen.filter(e => mine.includes(e)).length / seen.length
    assert.ok(share > lo && share < hi, `${count} scene mie: quota ${(share * 100).toFixed(1)}%`)
  }
})

// Auto VJ on at soundcheck: ten minutes of hum taught the long mean that the
// room is quiet, and the set then read as a peak for seven minutes.
check('dopo una sala vuota la media riparte: niente picco finto a inizio serata', () => {
  for (const soft of [false, true]) {
    const { events, vj } = run('hard-tekno', [
      { ms: 600000, energy: 0.1, bass: 0.1, beats: false, energyRaw: 0.05 },
      { ms: 90000, energy: 0.9, bass: 0.9, energyRaw: 0.5, soft },
    ])
    const to = events.filter(e => e.to && e.t >= 600000)
    const groove = to.find(e => e.to === 'groove')
    const how = soft ? 'uscita silenziosa' : 'drop'
    assert.ok(groove && groove.t - 600000 < 15000, `${how}: groove ${groove ? ((groove.t - 600000) / 1000).toFixed(1) + ' s dopo' : 'mai'}`)
    assert.ok(!to.some(e => e.t > groove.t), `${how}: ${to.map(e => e.to)}`)
    assert.equal(vj.getPhase(), 'groove', how)
  }
})

check('una pausa vera di un minuto non azzera la media: il picco dopo il drop resta', () => {
  const { events } = run('hard-tekno', [
    { ms: 120000, energy: 0.5, bass: 0.6, energyRaw: 0.4 },
    { ms: 60000, energy: 0.3, bass: 0.08, beats: false, energyRaw: 0.1 },
    { ms: 30000, energy: 0.9, bass: 0.95, energyRaw: 0.5 },
  ])
  assert.deepEqual(events.filter(e => e.to && e.t >= 180000 - 20).map(e => e.to), ['peak'])
})

// A look held from the phone turns the Auto VJ off; released before the drop,
// it has to know it is still in the break it was following while off.
check('spento e riacceso in pausa: la scena di pausa arriva e il drop taglia sul primo kick', () => {
  const beatMs = 60000 / GENRE_CONFIGS['hard-tekno'].preferredBpm
  const quiet = { energy: 0.3, bass: 0.08, beats: false, energyRaw: 0.12 }
  for (const before of [1000, 3000, 5000, 20000]) {
    const dropAt = 256 * beatMs
    const { events } = run('hard-tekno', [
      { ms: 160 * beatMs, energy: 0.5, bass: 0.6 },
      { ms: 96 * beatMs - before, ...quiet, enabled: false },
      { ms: before, ...quiet, enabled: true },
      { ms: 4000, energy: 0.9, bass: 0.95 },
    ])
    const sc = scenes(events).filter(e => e.t >= dropAt - before - 1)
    const drop = sc.filter(e => e.t >= dropAt - 1 && (e.phase !== 'break' || e.t > dropAt + 100))   // same frame of grace as above
    assert.ok(drop.length === 1 && drop[0].phase === 'peak' && drop[0].t - dropAt < 250,
      `riacceso ${before} ms prima: ${drop.map(e => `${e.phase} a ${(e.t - dropAt) | 0} ms`).join(', ') || 'nessun taglio'}`)
    assert.deepEqual(drop[0].cut, DROP_CUT)
    // the held look is not the break's: two bars and the break scene is on, as after a fresh start
    if (before >= 5000) assert.ok(sc[0].phase === 'break' && sc[0].t - (dropAt - before) < 8 * beatMs + 50, `riacceso ${before} ms prima: nessuna scena di pausa entro due battute`)
  }
})

// An app opened in silence and a set with no kick (Ambient, a warm-up): the
// break's level was fixed at the silence, so the phase stuck on the build, and
// a break that is the whole set never changed the colours.
check('silenzio e poi musica senza cassa: prevale la pausa, le scene girano e le palette arrivano', () => {
  const { events } = run('ambient', [
    { ms: 20000, energy: 0, bass: 0, beats: false, silent: true },
    ...Array.from({ length: 40 }, (_, i) => ({ ms: 500, energy: 0.3, bass: 0.1, beats: false, bassRaw: 0.4 * (i + 1) / 40, energyRaw: 0.25 * (i + 1) / 40 })),
    { ms: 1160000, energy: 0.3, bass: 0.1, beats: false, bassRaw: 0.4, energyRaw: 0.25 },
  ])
  const to = [...events.filter(e => e.to), { t: 1200000 }]
  const inBreak = to.slice(0, -1).reduce((ms, e, i) => ms + (e.to === 'break' ? to[i + 1].t - e.t : 0), 0)
  assert.ok(inBreak > 0.8 * 1200000, `in pausa solo ${(inBreak / 12000) | 0}% del tempo`)
  const sc = scenes(events)
  const kinds = new Set(sc.map(e => e.scene.effect)).size
  assert.ok(kinds >= 8, `${kinds} effetti diversi su ${sc.length} cambi`)
  const pal = events.filter(e => e.palette)
  assert.ok(pal.length >= 2, `${pal.length} palette in venti minuti`)
  assert.ok(pal[0].t > 120000, `palette a ${(pal[0].t / 1000) | 0} s: una pausa corta tiene i suoi colori`)
})

check('con la tonalita\' ferma girano piu\' di due palette', () => {
  for (const [genre, cfg] of Object.entries(GENRE_CONFIGS)) {
    const vj = new AutoVJ()
    const seen = new Set()
    vj.onPaletteChange = (p) => seen.add(String(p))
    vj.setGenre(genre); vj.setEnabled(true)
    vj['key'] = { tonic: 9, mode: 'minor', confidence: 1 }
    for (let i = 0; i < 40; i++) vj['nextPalette'](cfg)
    assert.ok(seen.size > 2, `${genre}: ${seen.size} palette su ${cfg.palettes.length}`)
  }
})

// The family rule alone brought an effect with no siblings back every four
// switches or so: 15.6% of the trance groove against a fair 5.9%.
check('un effetto solo nella sua famiglia non torna molto piu\' degli altri', () => {
  const cfg = GENRE_CONFIGS.trance
  const vj = new AutoVJ()
  const count = {}
  vj.onSceneChange = (sc) => { count[sc.effect] = (count[sc.effect] ?? 0) + 1 }
  vj.setGenre('trance'); vj.setEnabled(true)
  for (let i = 0; i < 20000; i++) vj['switchTo'](cfg, 'groove', cfg.cut)
  const n = new Set(cfg.scenes.filter(sc => sc.phase === 'groove').map(sc => sc.effect)).size
  const top = Object.entries(count).sort((a, b) => b[1] - a[1])[0]
  assert.ok(top[1] / 20000 < 2.4 / n, `${top[0]}: ${(top[1] / 200).toFixed(1)}%, quota equa ${(100 / n).toFixed(1)}%`)
})

// A key or a look held for a moment turns the Auto VJ off and on again: "let go
// and it is as it was" has to include the phase it was following.
check('spento e riacceso nel picco: resta picco, con la sua Intensita\' e le sue scene', () => {
  const peak = { energy: 0.9, bass: 0.95, energyRaw: 0.5 }
  const { events, vj, beatMs } = run('hard-tekno', [
    { ms: 60000, energy: 0.5, bass: 0.6, energyRaw: 0.4 },
    { ms: 15000, energy: 0.3, bass: 0.08, beats: false, energyRaw: 0.2 },
    { ms: 5000, ...peak },
    { ms: 400, ...peak, enabled: false },
    { ms: 20000, ...peak, enabled: true },
  ])
  const after = events.filter(e => e.t > 80000)
  assert.deepEqual(after.filter(e => e.to).map(e => e.to), [], 'la fase e\' cambiata')
  assert.equal(events.filter(e => e.drive).at(-1).drive.intensity, vj.getDrive('peak').intensity)
  const sc = scenes(after)
  assert.ok(sc.length && sc.every(e => e.scene.phase === 'peak'), sc.map(e => e.scene.phase).join())
  // the picture put back on release stays for its half phrase
  assert.ok(sc[0].t - 80400 > (GENRE_CONFIGS['hard-tekno'].phraseBars * 2 - 4) * beatMs, `scena nuova dopo ${(sc[0].t - 80400) | 0} ms`)
  // on when it is already on (OSC, the phone): nothing starts over
  const beats = vj['beatsSinceSwitch']
  assert.ok(beats > 0)
  vj.setEnabled(true)
  assert.equal(vj['beatsSinceSwitch'], beats, 'acceso due volte: la frase riparte')
})

check('cambio di genere in pausa: la scena del genere nuovo entro due battute', () => {
  const quiet = { energy: 0.3, bass: 0.08, beats: false, energyRaw: 0.12 }
  const { events } = run('hard-tekno', [
    { ms: 64000, energy: 0.5, bass: 0.6 },
    { ms: 8000, ...quiet },
    { ms: 20000, ...quiet, genre: 'trance' },
  ])
  const first = scenes(events).find(e => e.t >= 72000)
  const bars = 8 * 60000 / GENRE_CONFIGS.trance.preferredBpm
  assert.ok(first && first.t - 72000 < bars + 50, `prima scena dopo ${first ? (first.t - 72000) | 0 : '20000+'} ms`)
  assert.ok(GENRE_CONFIGS.trance.scenes.includes(first.scene) && first.scene.phase === 'break')
})

// ---------------------------------------------------------------- the user's preferences
check('preferenze di fabbrica: stessa sequenza di scene e palette di prima (v0.99.1)', () => {
  // its own little genre, so a new scene in the tables does not touch it
  const FX = ['tunnel', 'plasma', 'voronoi', 'rings', 'moire', 'particles', 'flash', 'ascii']
  const cfg = {
    scenes: ['break', 'groove', 'peak'].flatMap(phase => FX.map(effect => ({ effect, phase, posts: [] }))),
    palettes: [['#ff0000', '#ff0000', '#ff0000'], ['#00ff00', '#00ff00', '#00ff00'], ['#0000ff', '#0000ff', '#0000ff']],
    phraseBars: 8, cut: { type: 'crossfade', seconds: 1 }, preferredBpm: 140,
  }
  const real = Math.random
  let seed = 7
  Math.random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
  try {
    const vj = new AutoVJ(), got = []
    vj.setGenre('trance'); vj.setUserScenes({ trance: [{ effect: 'cage', phase: 'peak', posts: [] }] }, false)
    vj.onSceneChange = sc => got.push(sc.effect === 'cage' ? 'm' : FX.indexOf(sc.effect))
    vj.onPaletteChange = p => got.push(p[0][1] === 'f' ? 'r' : p[0][3] === 'f' ? 'g' : 'b')
    vj.setEnabled(true)
    for (let i = 0; i < 48; i++) vj['switchTo'](cfg, ['groove', 'peak', 'build', 'break'][i % 4], cfg.cut)
    assert.equal(got.join(''), '2m4165r37054167b03264751g02347250b361m0437g1526145mb73')
  } finally { Math.random = real }
})

const PHASES4 = ['break', 'build', 'groove', 'peak']
check('esclusi: mai scelti in 5000 cambi, in ogni genere e fase', () => {
  for (const [genre, cfg] of Object.entries(GENRE_CONFIGS)) for (const phase of PHASES4) {
    const fx = [...new Set(cfg.scenes.filter(sc => sc.phase === phase).map(sc => sc.effect))]
    const out = fx.slice(0, Math.ceil(fx.length / 2))
    if (out.length === fx.length) continue
    const vj = new AutoVJ()
    vj.onSceneChange = sc => assert.ok(!out.includes(sc.effect), `${genre}/${phase}: ${sc.effect} era escluso`)
    vj.setGenre(genre); vj.setExcluded(out); vj.setEnabled(true)
    let bad = null
    vj['safe'] = fn => { try { fn() } catch (e) { bad ??= e } }
    for (let i = 0; i < 5000; i++) vj['switchTo'](cfg, phase, cfg.cut)
    if (bad) throw bad
  }
})
check('tutti esclusi: il filtro si ignora, mai senza scena; anche nella fase vicina', () => {
  const all = Object.keys(FAMILY)
  for (const [genre, cfg] of Object.entries(GENRE_CONFIGS)) for (const phase of PHASES4) {
    const vj = new AutoVJ()
    vj.setGenre(genre); vj.setExcluded(all)
    for (let i = 0; i < 50; i++) assert.ok(vj['pick'](cfg, phase), `${genre}/${phase}`)
  }
  const near = { scenes: [{ effect: 'plasma', phase: 'break', posts: [] }, { effect: 'smoke', phase: 'break', posts: [] }] }
  const vj = new AutoVJ()
  vj.setExcluded(['plasma'])
  for (let i = 0; i < 50; i++) assert.equal(vj['pick'](near, 'build').effect, 'smoke')
  vj.setExcluded(['plasma', 'smoke'])
  assert.ok(vj['pick'](near, 'build'))
})
check('una scena tua con un effetto escluso resta, e si sa che e\' tua', () => {
  const cfg = GENRE_CONFIGS.trance
  const mine = { effect: 'plasma', phase: 'groove', posts: [] }
  const vj = new AutoVJ()
  vj.setGenre('trance'); vj.setExcluded(['plasma']); vj.setUserScenes({ trance: [mine] }, false)
  assert.equal(vj.getCurrentScene(), null)
  vj.setEnabled(true)
  let seen = 0
  for (let i = 0; i < 400; i++) {
    vj['switchTo'](cfg, 'groove', cfg.cut)
    const cur = vj.getCurrentScene()
    assert.equal(cur.mine, cur.scene === mine)
    if (cur.mine) seen++; else assert.notEqual(cur.scene.effect, 'plasma')
  }
  assert.ok(seen > 20, `la scena tua e' uscita ${seen} volte`)
  vj.setEnabled(false)
  assert.equal(vj.getCurrentScene(), null)
})
check('ritmo: veloce e calmo durano le battute dette, mai meno di 8 battiti', () => {
  const cfg = GENRE_CONFIGS['hard-tekno']
  for (const pace of [0.5, 1, 2]) {
    const { events, beatMs } = run('hard-tekno', [{ ms: 160000, energy: 0.5, bass: 0.6 }], vj => vj.setPace(pace))
    const sc = scenes(events)
    assert.ok(sc.length >= 3, `ritmo ${pace}: ${sc.length} cambi`)
    for (let i = 1; i < sc.length; i++) {
      const beats = Math.round((sc[i].t - sc[i - 1].t) / beatMs)
      assert.ok(Math.abs(beats - cfg.phraseBars * 4 * pace) <= 4, `ritmo ${pace}: ${beats} battiti`)
      assert.ok(sc[i].beat % 4 <= 1, `ritmo ${pace}: fuori battuta`)
    }
  }
  for (const c of Object.values(GENRE_CONFIGS)) for (const ph of PHASES4) for (const pace of [0.5, 1, 2]) {
    const bars = phraseBars(c, ph, pace)
    assert.ok(bars >= 2 && Number.isInteger(bars), `${c.label}/${ph}/${pace}: ${bars} battute`)
  }
})
check('ritmo calmo: pausa e drop arrivano come sempre', () => {
  const script = [
    { ms: 20000, energy: 0.5, bass: 0.6 },
    { ms: 12000, energy: 0.3, bass: 0.08, beats: false },
    { ms: 4000, energy: 0.9, bass: 0.95 },
  ]
  const at = pace => {
    const sc = scenes(run('hard-tekno', script, vj => vj.setPace(pace)).events)
    return [sc.find(e => e.t >= 20000 && e.phase === 'break').t, sc.find(e => e.phase === 'peak' && e.cut.seconds === 0).t]
  }
  const [pause, drop] = at(2)
  assert.deepEqual([pause, drop], at(1))
  assert.ok(drop - 32000 < 200, `drop dopo ${drop - 32000} ms`)
})
check('prossima scena: subito, nella fase in corso; niente se spento o fermo', () => {
  const { vj } = run('trance', [{ ms: 20000, energy: 0.5, bass: 0.6 }])
  const got = []
  vj.onSceneChange = (sc, cut, phase) => got.push([sc.phase, cut, phase])
  vj['armed'] = true
  vj.skip()
  assert.deepEqual(got, [['groove', GENRE_CONFIGS.trance.cut, 'groove']])
  assert.deepEqual([vj['armed'], vj['beatsSinceSwitch']], [false, 0])
  vj['setPhase']('peak'); vj.skip()
  assert.deepEqual([got.length, got[1][0]], [2, 'peak'])
  const was = vj.getCurrentScene()
  vj.setHeld(true); vj.skip()
  assert.equal(vj.getCurrentScene(), was)
  vj.setHeld(false); vj.setEnabled(false); vj.skip()
  assert.equal(got.length, 2)
})

// ---------------------------------------------------------------- imported shaders
const SCREEN = { ...DROP_CUT, seconds: 1 }
const isf = (file, phase = 'groove') => ({ effect: 'plasma', phase, posts: [], shader: { file } })
/** An Auto VJ on a genre of its own scenes, and a log of what reaches the wall */
const rig = (list, scene = () => {}) => {
  const vj = new AutoVJ(), log = []
  const cfg = { scenes: [], palettes: [['#ff0000', '#ff0000', '#ff0000'], ['#00ff00', '#00ff00', '#00ff00']], phraseBars: 8, cut: SCREEN, preferredBpm: 140 }
  vj.setGenre('trance'); vj.setUserScenes({ trance: list }, true)
  vj.onSceneChange = (sc, cut) => { log.push(sc); return scene(sc, cut) }
  vj.onPostChange = p => log.push(['post', p])
  vj.setEnabled(true)
  return { vj, log, go: (cut = SCREEN, phase = 'groove') => vj['switchTo'](cfg, phase, cut) }
}
check('shader importati: nei recenti sono se stessi, non l\'effetto che sta sotto', () => {
  assert.equal(sceneKey(isf('a.fs')), 'isf:a.fs')
  assert.equal(sceneKey({ effect: 'plasma', phase: 'peak', posts: [] }), 'plasma')
  const src = f => ({ effect: 'plasma', phase: 'peak', posts: [], shader: { frag: f } })
  assert.match(sceneKey(src('void main(){}')), /^src:[a-z0-9]{1,8}$/)
  assert.notEqual(sceneKey(src('a')), sceneKey(src('b')))
  const list = [isf('a.fs'), isf('b.fs'), isf('c.fs'), { effect: 'plasma', phase: 'groove', posts: [] }]
  const { log, go } = rig(list)
  for (let i = 0; i < 60; i++) go()
  const on = log.filter(x => x.phase).map(sceneKey)
  assert.equal(on.length, 60)
  for (let i = 3; i < 60; i++) assert.equal(new Set(on.slice(i - 3, i + 1)).size, 4, `ripetuto: ${on.slice(i - 3, i + 1)}`)
})
check('scena rifiutata: un solo altro tentativo, poi resta tutto com\'era', () => {
  const list = ['a', 'b', 'c', 'd'].map(f => isf(f + '.fs'))
  const no = new Set(['isf:a.fs'])
  const { vj, log, go } = rig(list, sc => !no.has(sceneKey(sc)))
  for (let i = 0; i < 40; i++) go()
  const seen = log.filter(x => x.phase).map(sceneKey)
  assert.equal(seen.filter(k => k === 'isf:a.fs').length, 1, 'rifiutata e riproposta nella stessa serata')
  assert.equal(log.filter(x => x[0] === 'post').length, 40, 'un cambio perso per una scena rifiutata')
  // a throw and a plain undefined are both "accepted", as ever
  for (const k of ['isf:b.fs', 'isf:c.fs', 'isf:d.fs']) no.add(k)
  const err = console.error; console.error = () => {}
  const t = rig(list, () => { throw new Error('x') }); t.go(); console.error = err
  assert.equal(t.log.length, 2)
  const memory = () => JSON.stringify([vj['recent'], vj['recentFamilies'], [...vj['shown']], vj['switchesOnPalette'], vj['beatsSinceSwitch'], vj.getCurrentScene()])
  vj['beatsSinceSwitch'] = 7
  const before = memory(), n = log.length
  go()
  assert.equal(log.length, n + 2, `tentativi: ${log.length - n}`)
  assert.ok(log.slice(n).every(x => x.phase), 'post cambiati senza la scena')
  assert.equal(memory(), before)
  go(); go()
  assert.equal(memory(), before)
  assert.equal(log.length, n + 3, 'tutte rifiutate: si insiste')
  no.clear(); vj.retryRefused(); go()
  assert.equal(log.length, n + 5)
})
check('shader rifiutato sul drop perche\' mai compilato: resta buono per un cambio dolce', () => {
  const { log, go } = rig([isf('a.fs')], (_, cut) => cut.seconds > 0)
  go(DROP_CUT); assert.equal(log.length, 1)
  go(); assert.equal(log.length, 3)
})

// ---- userScenes.ts and vjScene.ts, on a fake engine
const mem = {}
globalThis.localStorage = { getItem: k => mem[k] ?? null, setItem: (k, v) => { mem[k] = v }, removeItem: k => { delete mem[k] } }
const HEADER = '/*{"INPUTS":[{"NAME":"zoom","TYPE":"float","MIN":0,"MAX":4,"DEFAULT":1},{"NAME":"foto","TYPE":"image"}]}*/\nvoid main(){ gl_FragColor = vec4(zoom); }'
let files = [{ name: 'mio.fs', source: HEADER }]
globalThis.window = { api: { listIsf: async () => files } }
const ui = await build({
  stdin: { resolveDir: join(REPO, 'src/renderer'), loader: 'ts', contents: "export * from './userScenes'; export * from './vjScene'; export * from './isfLibrary'" },
  bundle: true, format: 'esm', write: false, platform: 'neutral', jsx: 'automatic', nodePaths: [join(REPO, 'node_modules')], mainFields: ['module', 'main'],
  loader: { '.frag': 'text', '.vert': 'text', '.png': 'empty', '.css': 'empty' }, banner: { js: 'const process = { env: {} };' },
  plugins: [{ name: 'engine', setup(b) { b.onResolve({ filter: /^@engine\// }, a => ({ path: join(REPO, 'src/engine', a.path.slice(8) + '.ts') })) } }],
})
const S = await import('data:text/javascript;base64,' + Buffer.from(ui.outputFiles[0].text).toString('base64'))
await new Promise(r => { S.onIsfLibrary(r); S.refreshIsfLibrary() })
const lib = S.isfLibrary().ok[0]
assert.ok(lib, 'ISF di prova non letto')

const PLAIN = 'void main(){ gl_FragColor = vec4(1.); }'
const DEF = { key: 'giro', label: 'giro', min: 0, max: 2, default: 0.5 }
/** Only what the two files touch; `bad` is a source that does not compile */
const fake = (over = {}) => {
  const e = { fx: 'tunnel', src: '', defs: [], inputs: [], paths: {}, imgs: {}, p: {}, compiled: new Set(), calls: [], type: 'dissolve', secs: 3, ...over }
  return Object.assign(e, {
    getCurrentEffect: () => e.fx, isUsingCustomShader: () => !!e.src, getCustomImages: () => e.imgs,
    getParamDefs: () => [...COMMON_PARAMS, ...(e.src ? e.defs : EFFECT_PARAMS[e.fx])],
    getParamState: k => e.p[k] ?? { value: 0.5, source: 'none', depth: 0.5 },
    getActivePosts: () => ['bloom'], getPostChain: () => [{ id: 'bloom', amount: 0.7 }],
    createPreset: () => ({ customShader: e.src || undefined, customParams: e.defs, customImageInputs: e.inputs, customImagePaths: Object.keys(e.paths).length ? e.paths : undefined }),
    hasCustomShader: f => e.src === f, wasCompiled: f => e.compiled.has(f),
    setCustomShader: (f, defs, inputs) => { e.calls.push('compile'); if (f === 'bad') return false; Object.assign(e, { src: f, defs, inputs }); e.compiled.add(f); return true },
    loadPresetImages: x => e.calls.push(x.customImagePaths),
    setEffect: id => { e.calls.push([id, e.type, e.secs]); e.fx = id; e.src = '' },
    getTransitionType: () => e.type, setTransitionType: x => { e.type = x }, getTransitionDuration: () => e.secs, setTransitionDuration: x => { e.secs = x },
    resetParams: () => { e.p = {} }, setParamValue: (k, value) => { e.p[k] = { ...e.p[k], value } },
    setParamMapping: (k, source, depth, lfoRate) => { e.p[k] = { ...e.p[k], source, depth, ...(lfoRate && { lfoRate }) } },
  })
}
const roundTrip = sc => JSON.parse(JSON.stringify(sc))
/** What a fresh start would read back: the module keeps its own copy, so it is loaded again */
const reread = async list => {
  mem[S.USER_SCENES_KEY] = JSON.stringify(list)
  const again = await import('data:text/javascript;base64,' + Buffer.from(ui.outputFiles[0].text + '\n//2').toString('base64'))
  return again.loadUserScenes()
}

const fromFile = S.sceneFromLook(fake({ src: lib.frag, defs: lib.params, inputs: ['foto'], imgs: { foto: 'data:x' }, paths: { foto: '/lib/x.png' }, p: { zoom: { value: 3, source: 'bass', depth: 0.4 } } }), 'trance', 'break')
const pasted = S.sceneFromLook(fake({ src: PLAIN, defs: [DEF], p: { giro: { value: 1.5, source: 'none', depth: 0.5 } } }), 'trance', 'peak')
check('look con uno shader: la scena porta lo shader, non l\'effetto che sta sotto', () => {
  assert.deepEqual(fromFile.shader, { file: 'mio.fs', images: { foto: '/lib/x.png' } })
  assert.deepEqual([fromFile.name, S.sceneLabel(fromFile)], ['mio.fs', 'mio.fs'])
  assert.deepEqual(fromFile.params.zoom, { value: 3, source: 'bass', depth: 0.4, lfoRate: undefined })
  assert.deepEqual(pasted.shader, { frag: PLAIN, params: [DEF] })
  assert.equal(S.sceneLabel(pasted), 'Shader incollato')
  assert.match(S.sceneFromLook(fake({ src: PLAIN, inputs: ['foto'], imgs: { foto: 'data:x' } }), 'trance', 'peak'), /non in libreria/)
  assert.equal(S.sceneFromLook(fake({ src: PLAIN, inputs: ['foto'] }), 'trance', 'peak').shader.images.foto, '', 'immagine mai scelta: la scena si salva')
  assert.match(S.sceneFromLook(fake({ src: PLAIN + ' '.repeat(200 * 1024) }), 'trance', 'peak'), /troppo lungo/)
  // a stock look, as it always was
  const plain = S.sceneFromLook(fake({ fx: 'plasma' }), 'trance', 'groove')
  assert.ok(!('shader' in plain) && plain.effect === 'plasma' && plain.name === 'plasma')
  assert.deepEqual(new Set(Object.keys(plain.params)), new Set([...COMMON_PARAMS, ...EFFECT_PARAMS.plasma].map(d => d.key)))
  assert.deepEqual(S.userScenesByGenre([pasted, plain]).trance.map(x => !!x.shader), [true, false])
})
const old = { id: '1', genre: 'trance', phase: 'break', effect: 'plasma', params: {}, posts: [], name: 'plasma', savedAt: '' }
const broken = [null, 'x', [], {}, { file: 3 }, { file: '' }, { file: 'a.fs', frag: PLAIN }, { frag: 'x'.repeat(200 * 1024 + 1) }, { frag: PLAIN, params: 'x' }, { frag: PLAIN, params: [{ key: 'a' }] }, { frag: PLAIN, images: ['a'] }, { frag: PLAIN, images: { a: 1 } }]
const reload = await reread([old, fromFile, pasted, ...broken.map(shader => ({ ...old, shader }))])
check('scene rilette dal disco: vecchie uguali, con lo shader rovinato scartate intere', () => {
  assert.deepEqual(reload, JSON.parse(JSON.stringify([old, fromFile, pasted])))
})
check('scena con shader sul motore: parametri, immagini, drop mai in attesa del compilatore', () => {
  const e = fake()
  assert.equal(S.applyScene(e, roundTrip(fromFile), DROP_CUT), false)
  assert.deepEqual([e.calls, e.src], [[], ''], 'mai compilato: sul drop si e\' provato')
  assert.equal(S.applyScene(e, roundTrip(fromFile), BREAK_CUT), true)
  assert.deepEqual([e.src, e.defs, e.inputs], [lib.frag, lib.params, ['foto']])
  assert.deepEqual(e.calls, ['compile', { foto: '/lib/x.png' }])
  assert.deepEqual([e.p.zoom.value, e.p.zoom.source], [3, 'bass'])
  // out of the shader with the transition asked for, and the user's own put back
  assert.equal(S.applyScene(e, { effect: 'plasma', phase: 'peak', posts: [], params: { zoom: { value: 2 } } }, BREAK_CUT), true)
  assert.deepEqual(e.calls.at(-1), ['plasma', 'crossfade', 2.5])
  assert.deepEqual([e.src, e.type, e.secs, e.p.zoom.value], ['', 'dissolve', 3, 2])
  assert.equal(S.applyScene(e, roundTrip(fromFile), DROP_CUT), true, 'gia\' compilato: sul drop va')
  e.calls.length = 0
  S.applyScene(e, roundTrip(fromFile), DROP_CUT)
  assert.ok(!e.calls.includes('compile'), 'gia\' in onda: ricompilato')
  assert.equal(S.applyScene(e, roundTrip(pasted), BREAK_CUT), true)
  assert.deepEqual([e.src, e.defs, e.p.giro.value], [PLAIN, [DEF], 1.5])
  assert.equal(S.applyScene(e, { ...old, shader: { file: 'sparito.fs' } }, BREAK_CUT), false)
  assert.equal(S.applyScene(e, { ...old, shader: { frag: 'bad' } }, BREAK_CUT), false)
  assert.equal(e.src, PLAIN, 'rifiutata: e\' cambiato qualcosa')
})

console.log(`\n${checks} controlli passati`)

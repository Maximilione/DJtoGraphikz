import type { EffectId, PostId, TransitionType } from './Engine'
import type { AudioSource, EffectParam } from './EffectParams'
import type { Key } from './audio/KeyDetector'

/**
 * Auto VJ: a set, not a slot machine.
 *
 * The first version drew effects, post-FX and palettes from three independent
 * shuffle bags every N beats, so a photocopied halftone could land under a
 * pastel palette with RGB split, and a breakdown — no kick, so no beats — made
 * it switch scenes at random every five seconds, which is exactly when a VJ
 * holds still. This one follows the track:
 *
 * - **Phase.** The bass envelope says whether there is a kick; the energy
 *   envelope says how hard the room is going. Four phases: `break` (no kick),
 *   `build` (still no kick, loudness rising), `groove`, `peak`. Every scene is
 *   written for one of them.
 * - **The drop.** A kick coming back after a break is the one moment that
 *   matters. The scene cuts — no fade — on that first kick, to a peak scene,
 *   with a fresh palette. Everything else waits for a downbeat.
 * - **The break.** Fade slowly into a low scene and hold it. No random
 *   switching while the DJ builds tension.
 * - **Phrases.** In the groove a scene lasts a phrase (8 bars for techno,
 *   16 for minimal, 4 for drum & bass); at the peak half a phrase. The palette
 *   changes once per four scenes, so the room keeps a colour for a while.
 * - **Coherence.** Each scene carries the post-FX that fit it. Two scenes of
 *   the same visual family (two radial things, two tunnels) never play back
 *   to back, and an effect does not return for three switches.
 */
export type Genre =
  | 'acid-techno'
  | 'dark-industrial'
  | 'minimal-hypnotic'
  | 'hard-tekno'
  | 'trance'
  | 'drum-n-bass'
  | 'ambient'
  | 'gabber'
  | 'tech-house'
  | 'psytrance'
  | 'bounce'

/** The moment of the track a scene is written for. `build` is the rise before the drop: no kick yet, energy climbing. */
export type Phase = 'break' | 'build' | 'groove' | 'peak'

/** Visual family — what the eye sees, so two of a kind never follow each other */
export type Family =
  | 'strobe' | 'radial' | 'tunnel' | 'grid' | 'organic' | 'lines' | 'particles' | 'glyph' | 'object'

export interface SceneParam {
  value?: number
  source?: AudioSource
  depth?: number
  lfoRate?: number
}

/** An imported shader as a scene: by its name in the ISF library, or whole when it is not there */
export interface SceneShader {
  file?: string
  frag?: string
  /** the inputs `frag` declares; a library file brings its own */
  params?: EffectParam[]
  /** image input -> media library file, '' when no picture was chosen */
  images?: Record<string, string>
}

export interface Scene {
  /** with `shader`, only the stock effect that was under it */
  effect: EffectId
  shader?: SceneShader
  phase: Phase
  /** post-FX that fit THIS scene; empty means none */
  posts: PostId[]
  /** wet/dry per post (0..1); a post left out runs at 1. Mirror picks its mode by it, displace its kind */
  amounts?: Partial<Record<PostId, number>>
  params?: Record<string, SceneParam>
}

const srcKeys = new WeakMap<Scene, string>()
/** What the "not twice in a row" memory goes by: an imported shader is not the stock effect under it */
export function sceneKey(sc: Scene): string {
  if (!sc.shader) return sc.effect
  if (sc.shader.file) return 'isf:' + sc.shader.file
  let key = srcKeys.get(sc)   // hashed once: pick() asks several times on the frame of the cut
  if (!key) {
    let h = 0x811c9dc5
    for (const c of sc.shader.frag ?? '') h = Math.imul(h ^ c.charCodeAt(0), 0x01000193)
    srcKeys.set(sc, key = 'src:' + (h >>> 0).toString(36))
  }
  return key
}
/** null: nobody knows what an imported shader looks like, so it is a family of no one */
const familyOf = (sc: Scene): Family | null => sc.shader ? null : FAMILY[sc.effect]

/** How the engine should move into a scene */
export interface SceneCut {
  type: TransitionType
  seconds: number
}

export interface GenreConfig {
  label: string
  scenes: Scene[]
  palettes: [string, string, string][]
  /** bars a groove scene lasts; a peak scene lasts half, a break scene twice */
  phraseBars: number
  /** the ordinary groove transition — the break fades slow, the drop cuts */
  cut: SceneCut
  /** typical BPM of the genre — centers the beat tracker's tempo prior */
  preferredBpm: number
  /** where this genre leaves PHASE_DRIVE (A1): only the phases that differ */
  drive?: Partial<Record<Phase, Partial<Drive>>>
}

/** What the Auto VJ sets on a phase change (A1): the Intensity macro and the master camera's push-in on the kick */
export interface Drive { intensity: number; push: number }
/** Calm in the pause, rising in the build, the push-in only at the peak. The hand wins until the next phase. */
export const PHASE_DRIVE: Record<Phase, Drive> = {
  break: { intensity: 0.1, push: 0 },
  build: { intensity: 0.45, push: 0 },
  groove: { intensity: 0.25, push: 0 },
  peak: { intensity: 0.75, push: 0.35 },
}

/** One family per effect, written once: the rule needs it, the tables do not repeat it. */
export const FAMILY: Record<EffectId, Family> = {
  tunnel: 'tunnel', kaleidoscope: 'radial', voronoi: 'grid', sacred: 'radial', mandala: 'radial',
  hexagons: 'grid', rings: 'radial', moire: 'lines', neonpoly: 'object', truchet: 'grid',
  quasicrystal: 'organic', stringart: 'radial',
  fluid: 'organic', plasma: 'organic', warp: 'organic', metaballs: 'organic', fire: 'organic',
  fractal: 'organic', inkflow: 'organic', reaction: 'organic', caustics: 'organic', smoke: 'organic',
  ripples: 'organic', vortex: 'radial',
  particles: 'particles', swarm: 'particles', mesh: 'object', starfield: 'tunnel', waves: 'lines', pulsar: 'lines',
  lissajous: 'lines', dna: 'lines', orbits: 'lines', terrain: 'tunnel', pulsecity: 'grid', shatter: 'particles',
  matrix: 'glyph', grid: 'tunnel', glitch: 'glyph', lasers: 'lines', strobegrid: 'strobe',
  raymarch: 'tunnel', gyroid: 'tunnel', ascii: 'glyph', spectrum: 'lines',
  ps2towers: 'tunnel', snowride: 'tunnel',
  flash: 'strobe', impact: 'radial', spiral: 'radial', tribal: 'radial', halftone: 'glyph',
  barcode: 'glyph', chevrons: 'grid', static: 'glyph',
  cage: 'object', cracks: 'grid', warehouse: 'tunnel', downpour: 'particles', eclipse: 'radial',
  blinds: 'grid',
  bounceball: 'object', pump: 'radial', roll: 'grid',
  spaceghost: 'organic', galaxy: 'particles', crystals: 'tunnel', chrome: 'object', cathedral: 'tunnel',
  mandelbulb: 'object',
  storm: 'lines',
  ribbons: 'organic',
  beamfield: 'radial',
  android: 'object',
  faces: 'object',
  monolith: 'tunnel',
  imgbeat: 'object',
  truss: 'tunnel',
  hypercube: 'object',
  vaultdoor: 'object',
  pistons: 'tunnel',
  datacenter: 'tunnel',
  chainfence: 'tunnel',
  turbine: 'object',
  reactor: 'radial',
  pipes: 'object',
  isoblocks: 'grid',
  vegabulge: 'grid',
  isocontour: 'lines',
  mycelium: 'organic',
  medusae: 'organic',
  agate: 'organic',
  macromosh: 'glyph',
  pixelsort: 'lines',
  typeslam: 'glyph',
  ringworld: 'tunnel',
  escher: 'grid',
  plasmaglobe: 'radial',
  kickworks: 'particles',
  singularity: 'radial',
  aurora: 'organic',
  armillary: 'object',
  telemetry: 'glyph',
  aegis: 'grid',
  titanhand: 'object',
  kaijustomp: 'object',
  robokaiju: 'object',
  jackpot: 'object',
  opticon: 'grid',
  chatter: 'object',
  airdancers: 'object',
  eyewall: 'organic',
  pendulums: 'lines',
  soundwall: 'grid',
  luckycats: 'object',
  mirrorball: 'particles',
  twistcube: 'object',
  rollingmill: 'object',
  ladle: 'object',
  gearworks: 'object',
  weldbots: 'object',
  panopticon: 'tunnel',
  hourglass: 'object',
  anchorchain: 'object',
  zipper: 'object',
  splitflap: 'grid',
  rotopress: 'object',
  domino: 'object',
  countdown: 'glyph',
  ferrofluid: 'object',
  chladni: 'object',
  serpent: 'organic',
  moth: 'object',
  signage: 'object',
  slicer: 'object',
  pictocrew: 'object',
  blackflag: 'object',
  scrapmagnet: 'object',
  crownsplash: 'object',
  engraving: 'object',
  fluxlines: 'lines',
}

// shorthand builders keep the tables readable
const v = (value: number): SceneParam => ({ value })
const a = (value: number, source: AudioSource, depth: number, lfoRate?: number): SceneParam =>
  ({ value, source, depth, lfoRate })
// A pause gets displace at 0.3, soft waves instead of full noise; a scene's own amounts win
const s = (phase: Phase, effect: EffectId, posts: PostId[], params?: Record<string, SceneParam>,
  amounts?: Partial<Record<PostId, number>>): Scene => {
  const soft = phase === 'break' && posts.includes('displace') ? { displace: 0.3 } : undefined
  return { effect, phase, posts, params, amounts: soft || amounts ? { ...soft, ...amounts } : undefined }
}
// mirror's mode is its amount (mirror.frag): (0.2, 0.4] kaleido 6, [0, 0.2] kaleido 8
const KALEIDO6 = { mirror: 0.3 }
const KALEIDO8 = { mirror: 0.15 }
// effects whose core is already near white on the kick: full bloom burns it
const LIGHT_BLOOM = { bloom: 0.4 }

// palettes, named once
const MONO: [string, string, string] = ['#ffffff', '#888888', '#ffffff']
const BLOOD: [string, string, string] = ['#ff0000', '#880000', '#ff4444']
const REDWHITE: [string, string, string] = ['#ff2020', '#ffffff', '#400000']
const AMBER: [string, string, string] = ['#ff9500', '#ffffff', '#3a1a00']
const LAVA: [string, string, string] = ['#ff4500', '#ff6347', '#2b0000']
const STEEL: [string, string, string] = ['#9fb4c7', '#3b4a5a', '#ffffff']
const ACID: [string, string, string] = ['#00ff88', '#ff00ff', '#4444ff']
const TOXIC: [string, string, string] = ['#00ff00', '#aaff00', '#00ff88']
const NEON: [string, string, string] = ['#ff00ff', '#00ffff', '#ffff00']
const CYBER: [string, string, string] = ['#f72585', '#7209b7', '#3a0ca3']
const ICE: [string, string, string] = ['#00ccff', '#0044ff', '#88ffff']
const VAPOR: [string, string, string] = ['#ff71ce', '#01cdfe', '#b967ff']
const FOREST: [string, string, string] = ['#2d6a4f', '#52b788', '#95d5b2']
const AURORA: [string, string, string] = ['#00ff87', '#60efff', '#ff00e5']
const PASTEL: [string, string, string] = ['#ffc8dd', '#bde0fe', '#a2d2ff']
const FIRE: [string, string, string] = ['#ff4400', '#ffaa00', '#ff0066']
const OCEAN: [string, string, string] = ['#0077b6', '#00b4d8', '#90e0ef']
const GOLD: [string, string, string] = ['#ffd700', '#daa520', '#b8860b']
// dark, cold, chrome: the Anyma/Afterlife stage
const ANYMA: [string, string, string] = ['#7fb2ff', '#0b1a3d', '#d6ecff']
const SUNSET: [string, string, string] = ['#ff6b35', '#f7c59f', '#1a535c']

export const GENRE_CONFIGS: Record<Genre, GenreConfig> = {
  // Free party, black room, white and red. The break is a dark place, not a
  // pretty one; the peak is a strobe.
  'hard-tekno': {
    label: 'Hard Tekno',
    scenes: [
      s('groove', 'soundwall', [], { stacks: v(3), punch: v(1), chase: v(0.4) }),
      s('peak', 'soundwall', [], { stacks: v(4), punch: v(1.8), chase: v(0.7) }),
      s('groove', 'chatter', [], { ranks: v(3), bite: v(1), swing: v(0.5), giant: v(0.6) }),
      s('break', 'airdancers', ['bloom'], { dancers: v(3), flail: v(0.7), canon: v(0.2), blast: v(0.6) }),
      s('break', 'eclipse', ['bloom'], { radius: v(0.3), corona: a(0.8, 'bass', 0.5), wobble: v(0.4) }),
      s('break', 'warehouse', ['filmgrain'], { pillars: v(2), fog: v(1.3), flicker: v(0.7) }),
      s('break', 'static', ['scanlines'], { grain: v(3), roll: a(0.6, 'bass', 0.5), bands: v(0.6) }),
      s('break', 'smoke', ['filmgrain', 'displace'], { rise: v(0.9), swirl: v(1.4), dissipate: v(0.3) }),
      s('break', 'halftone', ['filmgrain', 'displace'], { dots: v(50), contrast: v(1.8), drift: v(0.4) }),
      s('build', 'impact', ['bloom'], { speed: v(0.6), rings: v(2), width: v(2.5), fade: v(0.4) }),
      s('build', 'eclipse', ['bloom'], { radius: v(0.22), corona: a(1.8, 'energy', 0.6), wobble: v(0.8) }),
      s('build', 'blinds', ['filmgrain', 'frame-glitch'], { slats: v(12), open: a(0.15, 'energy', 0.9), tilt: v(0.4) }),
      s('groove', 'spiral', ['filmgrain', 'outline'], { arms: v(2), twist: v(8), pulse: v(0.6) }),
      s('groove', 'tribal', ['filmgrain'], { blades: v(8), spikes: a(0.6, 'high', 0.3), turn: v(1) }),
      s('groove', 'chevrons', ['mirror'], { lanes: v(5), thickness: v(0.5), drift: v(1.5) }),
      s('groove', 'cage', ['bloom', 'chromatic'], { size: v(1.1), thickness: v(1.8), spin: v(1.2) }),
      s('groove', 'tunnel', ['bloom', 'mirror'], { speed: v(1.6), sides: v(6), twist: a(0.8, 'bass', 0.5), ringdensity: v(10) }),
      s('groove', 'cracks', ['bloom', 'displace'], { cells: v(8), width: v(1), glow: a(1, 'bass', 0.6) }),
      s('groove', 'barcode', ['scanlines', 'frame-glitch'], { bars: v(56), gap: v(0.4), jitter: a(1, 'high', 0.6) }),
      s('groove', 'moire', ['chromatic', 'mirror'], { speed: v(1.3), density: v(75), moireoff: a(0.18, 'bass', 0.4), rotspeed: v(0.9) }),
      s('groove', 'raymarch', ['bloom', 'chromatic'], { speed: v(1.4), repscale: v(2.8), glowk: v(1.3), camfov: a(1, 'bass', -0.3) }),
      s('groove', 'grid', ['bloom', 'scanlines'], { speed: v(1.5), density: v(2.2), fogamt: v(0.15), wavefreq: a(2.8, 'bass', 0.5) }),
      s('groove', 'pulsecity', ['bloom', 'frame-glitch'], { columns: v(18), gapw: v(0.12), punch: a(1.5, 'bass', 0.4) }),
      s('groove', 'blinds', ['filmgrain', 'mirror'], { slats: v(14), open: a(0.5, 'bass', 0.5), tilt: v(0.2) }),
      s('peak', 'flash', [], { decay: v(3), scan: v(0.3), tint: v(0.2) }),
      s('peak', 'impact', ['bloom'], { rings: v(4), width: a(1, 'bass', 0.5), fade: v(1) }),
      s('peak', 'strobegrid', ['bloom'], { cells: v(10), litratio: a(0.35, 'energy', 0.4), chaos: v(0.7) }),
      s('peak', 'lasers', ['bloom'], { beams: v(9), spread: v(1.1), sweep: a(1.3, 'energy', 0.5) }),
      s('peak', 'shatter', ['bloom', 'chromatic', 'frame-glitch'], { shards: v(14), burst: v(1.6), edgeglow: a(1, 'high', 0.6) }),
      s('peak', 'glitch', ['rgb-split', 'scanlines', 'frame-glitch'], { blocks: v(18), intensity: a(0.55, 'high', 0.6), fps: v(18) }),
      s('peak', 'vortex', ['bloom'], { speed: v(1.4), arms: v(5), twist: v(2), pull: a(1.2, 'bass', 0.5) }),
      s('peak', 'fire', ['bloom', 'displace'], { falloff: v(0.7), turbulence: a(0.7, 'mid', 0.5), sparks: v(12) }),
      s('peak', 'rings', ['bloom'], { speed: v(1.6), ringcount: v(14), spacing: a(0.06, 'bass', 0.5), gapfreq: v(8) }),
      s('peak', 'neonpoly', ['bloom'], { speed: v(1.4), sides: v(3), layers: v(7), thickness: a(1.5, 'bass', 0.6) }),
      s('peak', 'storm', ['bloom', 'chromatic'], { bolts: v(3), branches: v(1.4), fog: a(1.2, 'bass', 0.5) }),
      s('groove', 'beamfield', ['bloom'], { beams: v(8), scan: a(1, 'energy', 0.4), haze: v(1.1) }),
      s('peak', 'vaultdoor', ['bloom', 'outline'], { apertura: a(0.5, 'bass', 0.4), rings: v(6), glow: a(1.4, 'bass', 0.5) }),
      s('peak', 'truss', ['bloom', 'frame-glitch'], { strobe: a(1.2, 'bass', 0.5), fixtures: v(8), spin: v(0.8) }),
      s('peak', 'turbine', ['bloom', 'frame-glitch'], { speed: v(1.5), strobe: a(1.4, 'bass', 0.5), blades: v(6) }),
      s('peak', 'vegabulge', [], { cells: v(16), bulge: a(1.2, 'bass', 0.5), lenses: v(3), mode: v(0) }),
      s('groove', 'pixelsort', ['bloom', 'mirror'], { threshold: a(0.5, 'bass', -0.3), streak: v(0.3), dir: v(2), steps: v(10) }),
      s('peak', 'macromosh', ['scanlines', 'frame-glitch'], { block: v(24), drift: a(1.2, 'bass', 0.5), bleed: v(0.7), scene: v(1) }),
      s('peak', 'typeslam', ['rgb-split'], { words: v(0), change: v(2), gap: a(0.1, 'bass', -0.6), scheme: v(1) }),
      s('peak', 'plasmaglobe', ['bloom', 'rgb-delay'], { filaments: v(14), chaos: a(0.8, 'bass', 0.4), globe: v(0.4), discharge: v(1.4) }),
      s('peak', 'telemetry', ['rgb-split', 'frame-glitch'], { detail: v(1), sweep: v(2), glitch: v(1), land: v(0.3) }),
      s('peak', 'aegis', ['bloom', 'frame-glitch'], { cells: v(12), impacts: v(2), beam: a(1.2, 'bass', 0.4), orbit: v(1) }),
      s('groove', 'rollingmill', [], { gap: v(0.3), heat: v(1), wave: v(1), steam: v(1) }),
      s('peak', 'rollingmill', [], { gap: v(0.6), heat: a(1.2, 'bass', 0.3), wave: v(1.3), steam: v(1.2) }),
      s('groove', 'ladle', ['bloom'], { tilt: v(1), flow: v(0.9), sparks: v(0.8), heat: v(0.9) }, LIGHT_BLOOM),
      s('peak', 'ladle', ['bloom'], { tilt: v(1.1), flow: v(1.4), sparks: v(1.6), heat: v(1.3) }, LIGHT_BLOOM),
      s('peak', 'gearworks', ['bloom', 'chromatic'], { teeth: v(14), depth: v(1.5), backlight: a(1.1, 'bass', 0.3), recoil: v(1.6) }, LIGHT_BLOOM),
      s('groove', 'weldbots', ['bloom'], { choreo: v(0), canon: v(0.5), sparks: v(1), smoke: v(0.8) }, LIGHT_BLOOM),
      s('build', 'weldbots', ['bloom'], { choreo: v(2), canon: v(0.25), sparks: a(0.8, 'energy', 0.6), smoke: v(1) }, LIGHT_BLOOM),
      s('peak', 'weldbots', ['bloom'], { choreo: v(1), canon: v(0), sparks: v(1.8), smoke: v(1.2) }, LIGHT_BLOOM),
      s('groove', 'panopticon', ['bloom'], { niches: v(28), beam: v(1), inmates: v(0.4), orbit: v(1) }, LIGHT_BLOOM),
      s('build', 'panopticon', ['filmgrain'], { niches: v(36), beam: a(0.6, 'energy', 0.5), inmates: a(0.2, 'energy', 0.6), orbit: v(1.2) }),
      s('peak', 'hourglass', ['bloom', 'chromatic'], { tiers: v(7), twist: v(1.6), gap: a(1, 'bass', 0.4), dust: v(1.3) }, LIGHT_BLOOM),
      s('peak', 'anchorchain', ['bloom', 'frame-glitch'], { links: v(1.3), tilt: v(-16), drops: v(1.6), tension: v(0.2) }, LIGHT_BLOOM),
      s('groove', 'zipper', [], { teeth: v(1), opening: v(0.9), tilt: v(0.5), fill: v(0) }),
      s('peak', 'zipper', ['bloom'], { teeth: v(1.3), opening: v(1.3), tilt: v(0.8), fill: v(0) }, LIGHT_BLOOM),
      s('groove', 'splitflap', [], { flaps: v(26), wave: v(0), flutter: a(0.8, 'high', 0.35), hold: v(1) }),
      s('peak', 'splitflap', ['bloom'], { flaps: v(32), wave: v(2), flutter: v(1.6), hold: v(1) }, LIGHT_BLOOM),
      s('groove', 'rotopress', [], { ribbon: v(1), density: v(0.7), scale: v(1), dir: v(1) }),
      s('peak', 'rotopress', [], { ribbon: v(1.2), density: v(0.9), scale: v(1), dir: v(1) }),
      s('groove', 'domino', [], { slabs: v(14), thick: v(0.28), hold: v(1), backrow: v(0.7) }),
      s('peak', 'domino', [], { slabs: v(20), thick: v(0.3), hold: v(1), backrow: v(1) }),
      s('build', 'countdown', [], { start: v(7), beats: v(2), weight: v(1), dial: v(1) }),
      s('peak', 'countdown', [], { start: v(3), beats: v(2), weight: v(1.3), dial: v(1.2) }),
      s('groove', 'ferrofluid', [], { spikes: v(7), height: a(0.85, 'bass', 0.3), viscosity: v(0.5), orbit: v(0.6) }),
      s('peak', 'ferrofluid', [], { spikes: v(6), height: v(1.3), viscosity: v(0.3), orbit: v(1) }),
      s('groove', 'chladni', [], { modes: v(0.5), grain: v(1), hold: v(1), tilt: v(50) }),
      s('peak', 'chladni', [], { modes: v(0.5), grain: v(1.1), hold: v(1), tilt: v(42) }),
      s('break', 'serpent', ['filmgrain'], { scales: v(1.3), loops: v(4), roll: v(1.4), glow: v(0.6) }),
      s('peak', 'serpent', ['bloom'], { scales: v(0.8), loops: v(5), roll: v(0.7), glow: a(1.6, 'bass', 0.4) }, LIGHT_BLOOM),
      s('break', 'moth', ['filmgrain'], { wingspan: v(0.85), blot: v(0.8), dust: v(1.4), backlight: v(0.7) }),
      s('peak', 'moth', [], { wingspan: v(1.1), blot: v(1.4), dust: v(1.4), backlight: v(1.5) }),
      s('groove', 'signage', [], { beats: v(4), border: v(1), tilt: v(0.5), echo: v(0.6) }),
      s('peak', 'signage', [], { beats: v(2), border: v(1.3), tilt: v(0.7), echo: v(0.9) }),
      s('groove', 'slicer', [], { slices: v(5), slip: v(0.9), figure: v(0), angle: v(20) }),
      s('peak', 'slicer', [], { slices: v(7), slip: v(1.2), figure: v(0), angle: v(20) }),
      s('groove', 'pictocrew', [], { crew: v(7), ranks: v(3), rebels: v(1), moves: v(0.9) }),
      s('peak', 'pictocrew', [], { crew: v(9), ranks: v(3), rebels: v(2), moves: v(1) }),
      s('break', 'blackflag', ['filmgrain'], { wind: v(0.5), tears: v(1), backlight: a(1.2, 'lfo-sine', 0.3, 32), folds: v(0.8) }),
      s('groove', 'blackflag', ['filmgrain'], { wind: a(0.85, 'energy', 0.25), tears: v(1), backlight: v(1), folds: a(0.8, 'mid', 0.3) }),
      s('peak', 'blackflag', [], { wind: v(1.3), tears: v(1.3), backlight: a(1.1, 'bass', 0.3), folds: v(1.3) }),
      s('build', 'scrapmagnet', ['filmgrain'], { scrap: v(12), swing: v(0.6), dust: v(0.6), coil: v(0.7) }),
      s('peak', 'scrapmagnet', ['bloom'], { scrap: v(21), swing: v(1.4), dust: v(1.4), coil: a(1.2, 'bass', 0.3) }, LIGHT_BLOOM),
      s('groove', 'crownsplash', ['bloom'], { points: v(14), height: v(1), visc: v(0.35), lean: v(0.5) }, LIGHT_BLOOM),
      s('build', 'crownsplash', [], { points: v(12), height: v(0.7), visc: v(0.6), lean: v(0.5) }),
      s('peak', 'crownsplash', ['chromatic'], { points: v(18), height: v(1.2), visc: v(0.2), lean: v(0.7) }),
      s('groove', 'engraving', [], { strokes: v(88), angle: v(18), hatch: v(1), jaw: v(0.8) }),
      s('peak', 'engraving', [], { strokes: v(76), angle: v(-24), hatch: v(1.2), jaw: v(1.2) }),
      s('break', 'engraving', ['filmgrain'], { strokes: v(104), angle: v(12), hatch: v(1), jaw: v(0.3) }),
    ],
    palettes: [MONO, BLOOD, REDWHITE, AMBER],
    phraseBars: 8,
    cut: { type: 'crossfade', seconds: 0.25 },
    preferredBpm: 155,
    drive: { peak: { intensity: 0.9, push: 0.5 }, groove: { intensity: 0.35 } },
  },

  // Faster and meaner than tekno: half the phrase, dissolve cuts, no fades.
  'gabber': {
    label: 'Gabber',
    scenes: [
      s('peak', 'soundwall', [], { stacks: v(5), punch: v(2), chase: v(0.8) }),
      s('peak', 'chatter', [], { ranks: v(5), bite: v(1.6), swing: v(1), giant: v(1) }),
      s('break', 'static', ['scanlines'], { grain: v(4), roll: v(1.2), bands: v(0.7) }),
      s('break', 'eclipse', ['bloom'], { radius: v(0.32), corona: a(1, 'bass', 0.6), wobble: v(0.6) }),
      s('break', 'warehouse', ['filmgrain'], { pillars: v(1.5), fog: v(1.5), flicker: v(0.9) }),
      s('break', 'halftone', ['filmgrain', 'displace'], { dots: v(40), contrast: v(2.2), drift: v(0.8) }),
      s('build', 'impact', ['bloom'], { speed: v(0.7), rings: v(3), width: v(2), fade: v(0.5) }),
      s('build', 'eclipse', ['bloom'], { radius: v(0.2), corona: a(1, 'energy', 0.6), wobble: v(1) }),
      s('build', 'blinds', ['filmgrain', 'frame-glitch'], { slats: v(12), open: a(0.15, 'energy', 0.9), tilt: v(0.4) }),
      s('groove', 'chevrons', ['frame-glitch'], { lanes: v(7), thickness: v(0.55), drift: v(2) }),
      s('groove', 'barcode', ['scanlines'], { bars: v(80), gap: v(0.5), jitter: v(1.6) }),
      s('groove', 'tribal', ['filmgrain', 'outline'], { blades: v(12), spikes: v(0.8), turn: v(1) }),
      s('groove', 'moire', ['chromatic', 'displace'], { speed: v(1.5), density: v(85), moireoff: v(0.2), rotspeed: v(1.2) }),
      s('groove', 'tunnel', ['bloom', 'frame-glitch'], { speed: v(2), sides: v(4), twist: v(1), ringdensity: v(12) }),
      s('groove', 'pulsecity', ['bloom', 'frame-glitch'], { speed: v(1.6), columns: v(12), gapw: v(0.08), punch: v(2) }),
      s('groove', 'raymarch', ['bloom', 'chromatic'], { speed: v(1.8), repscale: v(3.2), glowk: v(1.5), camfov: v(0.85) }),
      s('peak', 'flash', ['invert'], { decay: v(5), scan: v(0.6), tint: v(0) }),
      s('peak', 'impact', ['bloom'], { rings: v(6), width: v(1.5), fade: v(1.6) }),
      s('peak', 'strobegrid', ['bloom'], { cells: v(8), litratio: v(0.5), chaos: v(1) }),
      s('peak', 'glitch', ['rgb-split', 'scanlines', 'frame-glitch'], { blocks: v(24), intensity: a(0.7, 'high', 0.6), fps: v(30) }),
      s('peak', 'shatter', ['bloom', 'chromatic'], { shards: v(12), burst: v(2), edgeglow: v(1.4) }),
      s('peak', 'fire', ['bloom', 'displace'], { falloff: v(0.6), turbulence: v(1), sparks: v(16) }),
      s('peak', 'lasers', ['bloom'], { beams: v(11), spread: v(1.3), sweep: v(1.8) }),
      s('peak', 'vortex', ['bloom'], { speed: v(1.8), arms: v(6), twist: v(2.5), pull: v(1.6) }),
      s('peak', 'rings', ['bloom'], { speed: v(2), ringcount: v(16), spacing: v(0.05), gapfreq: v(8) }),
      s('peak', 'fractal', ['bloom', 'chromatic'], { speed: v(1.7), iterations: v(40), zoom: a(1.6, 'bass', 0.5), morph: v(0.3) }),
      s('peak', 'particles', ['bloom', 'rgb-delay'], { speed: v(1.8), count: v(40), size: a(0.015, 'bass', 0.6), spread: v(1.2) }),
      s('peak', 'storm', ['bloom', 'rgb-split', 'frame-glitch'], { bolts: v(4), branches: v(1.6), fog: a(1, 'bass', 0.5) }),
      s('groove', 'pistons', ['bloom', 'outline'], { speed: a(2.2, 'bass', 0.5), haze: v(0.8), stagger: v(0.6) }),
      s('groove', 'chainfence', ['bloom'], { rotSpeed: v(1.2), beamIntensity: a(1.8, 'bass', 0.5), haze: v(0.8) }),
      s('peak', 'truss', ['bloom', 'frame-glitch'], { strobe: v(1.6), fixtures: v(10), spin: v(1.2) }),
      s('peak', 'turbine', ['bloom', 'outline'], { speed: v(2), strobe: v(1.8), blades: v(5) }),
      s('peak', 'macromosh', ['scanlines', 'frame-glitch'], { block: v(32), drift: v(1.6), bleed: v(0.9), scene: v(0) }),
      s('peak', 'typeslam', ['rgb-split'], { words: v(3), change: v(1), gap: v(0.05), scheme: v(1) }),
      s('peak', 'telemetry', ['rgb-split', 'frame-glitch'], { detail: v(1), sweep: v(3), glitch: v(1), land: v(0.2) }),
      s('peak', 'rollingmill', [], { gap: v(0.6), heat: v(1.3), wave: v(1.5), steam: v(1) }),
      s('peak', 'ladle', ['bloom'], { tilt: v(1.1), flow: v(1.6), sparks: v(1.8), heat: v(1.4) }, LIGHT_BLOOM),
      s('peak', 'ferrofluid', [], { spikes: v(5), height: v(1.4), viscosity: v(0.15), orbit: v(1.4) }),
      s('build', 'countdown', [], { start: v(3), beats: v(2), weight: v(1.2), dial: v(1.2) }),
      s('groove', 'rotopress', [], { ribbon: v(1.2), density: v(0.9), scale: v(1), dir: v(1) }),
      s('peak', 'signage', [], { beats: v(1), border: v(1.4), tilt: v(0.8), echo: v(0.8) }),
      s('peak', 'slicer', [], { slices: v(9), slip: v(1.4), figure: v(1), angle: v(30) }),
      s('peak', 'pictocrew', [], { crew: v(5), ranks: v(3), rebels: v(1), moves: v(1) }),
    ],
    palettes: [BLOOD, MONO, LAVA, REDWHITE],
    phraseBars: 4,
    cut: { type: 'dissolve', seconds: 0.15 },
    preferredBpm: 185,
    drive: { peak: { intensity: 0.95, push: 0.55 }, groove: { intensity: 0.4 } },
  },

  // Concrete, rust, cold light. Slower cuts, longer scenes, grain everywhere.
  'dark-industrial': {
    label: 'Dark Industrial',
    scenes: [
      s('peak', 'soundwall', ['filmgrain'], { stacks: v(4), punch: v(1.6), chase: v(0.3) }),
      s('break', 'eyewall', ['filmgrain', 'displace'], { eyes: v(5), unison: v(0.3), nerve: v(0.4), dive: v(0) }),
      s('groove', 'eyewall', ['filmgrain', 'outline'], { eyes: v(12), unison: v(0.8), nerve: v(0.8), dive: v(1) }),
      s('peak', 'eyewall', ['filmgrain', 'frame-glitch'], { eyes: v(20), unison: v(1), nerve: v(1.6), dive: v(1) }),
      s('break', 'warehouse', ['filmgrain'], { pillars: v(2), fog: v(1.2), flicker: v(0.7) }),
      s('break', 'smoke', ['filmgrain'], { rise: v(1.3), swirl: v(1.8), dissipate: v(0.2) }),
      s('break', 'static', ['scanlines'], { grain: v(3), roll: a(0.8, 'bass', 0.5), bands: v(0.6) }),
      s('break', 'eclipse', ['bloom', 'feedback'], { radius: v(0.28), corona: a(1, 'bass', 0.5), wobble: v(0.4) }),
      s('break', 'downpour', ['filmgrain', 'displace'], { density: v(60), streak: v(0.2), wind: a(0.15, 'lfo-sine', 0.5, 32) }),
      s('break', 'halftone', ['filmgrain'], { dots: v(60), contrast: v(1.6), drift: v(0.6) }),
      s('break', 'gyroid', ['bloom'], { cells: v(1.8), shell: v(0.35), travel: v(0.6) }),
      s('build', 'eclipse', ['bloom'], { radius: v(0.26), corona: a(1.2, 'energy', 0.7), wobble: v(0.5) }),
      s('build', 'cracks', ['bloom', 'displace'], { speed: v(0.5), cells: v(5), width: v(1.5), glow: a(0.6, 'energy', 0.8) }),
      s('build', 'blinds', ['filmgrain', 'frame-glitch'], { slats: v(10), open: a(0.2, 'energy', 0.8), tilt: v(0.5) }),
      s('groove', 'cracks', ['bloom', 'displace'], { cells: v(8), width: v(1), glow: a(1, 'bass', 0.6) }),
      s('groove', 'blinds', ['filmgrain'], { slats: v(14), open: a(0.5, 'bass', 0.5), tilt: v(0.2) }),
      s('groove', 'cage', ['bloom', 'chromatic'], { size: v(1), thickness: v(2), spin: v(0.6) }),
      s('groove', 'cathedral', ['bloom', 'godrays'], { density: v(1.4), rays: a(1, 'bass', 0.5), sway: v(0.6) }),
      s('groove', 'pulsar', ['bloom'], { lines: v(40), peaks: a(1.3, 'bass', 0.5), flow: v(0.35) }),
      s('groove', 'matrix', ['bloom', 'scanlines'], { cols: v(48), fallspeed: a(1, 'bass', 0.4), trailfade: v(0.85) }),
      s('groove', 'grid', ['bloom', 'scanlines'], { density: v(1.6), fogamt: a(0.25, 'energy', 0.3), wavefreq: a(2, 'bass', 0.35) }),
      s('groove', 'raymarch', ['bloom', 'chromatic', 'outline'], { speed: v(0.8), repscale: v(1.6), glowk: a(0.7, 'bass', 0.5), camfov: v(1.15) }),
      s('groove', 'moire', ['chromatic', 'mirror'], { speed: v(0.8), density: v(90), moireoff: v(0.08), rotspeed: a(0.3, 'bass', 0.4) }),
      s('groove', 'voronoi', ['bloom', 'displace'], { cells: v(12), edgewidth: a(0.04, 'high', 0.4) }),
      s('groove', 'hexagons', ['bloom', 'outline'], { zoom: v(4), wavefreq: a(2.5, 'bass', 0.45) }),
      s('groove', 'tunnel', ['bloom', 'frame-glitch'], { speed: v(1), sides: v(4), twist: a(0.2, 'high', 0.4), ringdensity: v(12) }),
      s('groove', 'barcode', ['scanlines', 'frame-glitch'], { bars: v(40), gap: v(0.5), jitter: a(0.6, 'high', 0.6) }),
      s('groove', 'chevrons', ['filmgrain', 'outline'], { lanes: v(4), thickness: v(0.4), drift: v(0.6) }),
      s('peak', 'glitch', ['rgb-split', 'scanlines'], { blocks: v(14), intensity: a(0.4, 'high', 0.6), fps: v(12) }),
      s('peak', 'shatter', ['bloom', 'chromatic'], { shards: v(18), burst: a(1.1, 'bass', 0.4), edgeglow: a(0.7, 'high', 0.5) }),
      s('peak', 'strobegrid', ['bloom'], { cells: v(16), litratio: v(0.18), chaos: a(0.6, 'energy', 0.4) }),
      s('peak', 'pulsecity', ['bloom', 'frame-glitch'], { columns: v(26), gapw: v(0.2), punch: a(1.2, 'bass', 0.4) }),
      s('peak', 'lasers', ['bloom'], { beams: v(5), spread: v(0.5), sweep: a(0.5, 'lfo-saw', 0.4, 16) }),
      s('peak', 'fire', ['bloom', 'rgb-delay'], { falloff: v(1.1), turbulence: a(0.5, 'mid', 0.4), sparks: v(4) }),
      s('peak', 'vortex', ['bloom'], { speed: v(0.8), arms: v(4), twist: v(2.2), pull: a(0.6, 'bass', 0.4) }),
      s('peak', 'galaxy', ['bloom', 'chromatic'], { arms: v(5), twist: v(1.2), burst: a(1.4, 'bass', 0.4) }),
      s('peak', 'flash', ['filmgrain'], { decay: v(2), scan: v(0.5), tint: v(0.5) }),
      s('peak', 'impact', ['bloom'], { rings: v(3), width: v(1.5), fade: v(0.8) }),
      s('peak', 'chrome', ['bloom', 'chromatic'], { blobs: v(5), morph: a(1.4, 'bass', 0.5), shine: v(1.2) }),
      s('groove', 'mandelbulb', ['bloom', 'filmgrain'], { power: v(5), zoom: v(1), glow: a(0.9, 'bass', 0.4) }),
      s('break', 'storm', ['bloom', 'filmgrain'], { bolts: v(1), branches: v(1), fog: v(1.3) }),
      s('peak', 'storm', ['bloom', 'chromatic'], { bolts: v(3), branches: a(1.2, 'energy', 0.4), fog: v(1) }),
      s('build', 'beamfield', ['bloom', 'filmgrain'], { beams: v(6), scan: a(0.8, 'energy', 0.5), haze: v(1.4) }),
      s('break', 'android', ['bloom', 'filmgrain'], { dissolve: v(0.2), panels: v(2), glow: a(0.8, 'energy', 0.5) }),
      s('peak', 'android', ['bloom', 'chromatic', 'outline'], { dissolve: a(0.5, 'bass', 0.5), panels: v(2.5), glow: a(1.2, 'bass', 0.4) }),
      s('groove', 'monolith', ['bloom', 'filmgrain'], { pulse: a(1, 'bass', 0.5), haze: v(1.2), width: v(0.9) }),
      s('break', 'faces', ['bloom', 'filmgrain'], { faces: v(6), spin: v(0.5), glow: a(0.9, 'energy', 0.5) }),
      s('peak', 'faces', ['bloom', 'chromatic'], { faces: v(7), spin: v(1.4), glow: a(1.2, 'bass', 0.4) }),
      s('build', 'vaultdoor', ['bloom', 'filmgrain'], { apertura: a(0.3, 'energy', 0.6), rings: v(7), glow: v(1) }),
      s('groove', 'pistons', ['bloom', 'filmgrain'], { speed: a(1.5, 'bass', 0.4), haze: v(1.1), stagger: v(1) }),
      s('groove', 'datacenter', ['bloom', 'filmgrain'], { speed: v(0.8), alarm: a(1, 'bass', 0.5), density: v(1.2) }),
      s('groove', 'chainfence', ['bloom', 'filmgrain'], { rotSpeed: v(0.7), beamIntensity: a(1.3, 'bass', 0.4), haze: v(1.1) }),
      s('groove', 'macromosh', ['scanlines', 'filmgrain'], { block: v(20), drift: a(0.8, 'bass', 0.5), bleed: v(0.5), scene: v(2) }),
      s('groove', 'pixelsort', ['filmgrain', 'mirror'], { threshold: v(0.55), streak: v(0.25), dir: v(0), steps: v(12) }),
      s('peak', 'typeslam', ['filmgrain'], { words: v(1), change: v(4), gap: v(0.08), scheme: v(0) }),
      s('groove', 'ringworld', ['bloom', 'filmgrain'], { pace: v(1.4), density: v(0.9), sun: v(0.5), radius: v(0.7) }),
      s('groove', 'plasmaglobe', ['bloom', 'filmgrain'], { filaments: v(8), chaos: v(0.7), globe: v(0.36), discharge: v(1) }),
      s('groove', 'armillary', ['bloom', 'filmgrain'], { rings: v(6), spin: v(0.3), snap: v(1), core: v(0.6) }),
      s('groove', 'telemetry', ['filmgrain', 'frame-glitch'], { detail: v(0.8), sweep: v(1), glitch: v(0.6), land: v(0.4) }),
      s('break', 'singularity', ['bloom', 'filmgrain'], { mass: v(0.8), disk: v(0.5), tilt: v(0.15), swirl: v(0.5) }),
      s('groove', 'rollingmill', [], { gap: v(0.3), heat: v(1), wave: v(1), steam: v(1) }),
      s('break', 'rollingmill', ['filmgrain'], { gap: v(0.15), heat: v(0.7), wave: v(0.4), steam: v(1.6) }),
      s('groove', 'ladle', ['bloom'], { tilt: v(1), flow: v(0.9), sparks: v(0.8), heat: v(0.9) }, LIGHT_BLOOM),
      s('break', 'ladle', [], { tilt: v(0.7), flow: v(0.5), sparks: v(0.4), heat: v(0.7) }),
      s('groove', 'gearworks', ['bloom', 'filmgrain'], { teeth: v(18), depth: v(1.2), backlight: a(0.85, 'bass', 0.25), recoil: v(1) }, LIGHT_BLOOM),
      s('groove', 'weldbots', ['bloom'], { choreo: v(0), canon: v(0.5), sparks: v(1), smoke: v(0.8) }, LIGHT_BLOOM),
      s('break', 'weldbots', ['filmgrain'], { choreo: v(3), canon: v(1), sparks: v(0.4), smoke: v(1.4) }),
      s('break', 'panopticon', ['filmgrain'], { niches: v(28), beam: v(0.8), inmates: v(0.12), orbit: v(0.6) }),
      s('groove', 'panopticon', ['filmgrain'], { niches: v(28), beam: v(1), inmates: a(0.35, 'mid', 0.35), orbit: v(1) }),
      s('peak', 'panopticon', ['bloom', 'filmgrain'], { niches: v(32), beam: v(1.4), inmates: v(0.6), orbit: v(1.5) }, LIGHT_BLOOM),
      s('groove', 'hourglass', ['bloom', 'filmgrain'], { tiers: v(9), twist: v(1), gap: a(0.7, 'bass', 0.3), dust: v(1) }, LIGHT_BLOOM),
      s('break', 'hourglass', ['bloom'], { tiers: v(9), twist: v(0.4), gap: v(0.6), dust: v(1.5) }, LIGHT_BLOOM),
      s('groove', 'anchorchain', ['bloom', 'filmgrain'], { links: v(1), tilt: v(12), drops: a(1, 'high', 0.4), tension: v(0.6) }, LIGHT_BLOOM),
      s('break', 'anchorchain', ['filmgrain'], { links: v(1.2), tilt: v(8), drops: v(0.8), tension: v(1) }),
      s('build', 'zipper', ['filmgrain'], { teeth: v(1.5), opening: a(0.5, 'energy', 0.6), tilt: v(0.3), fill: v(0) }),
      s('groove', 'zipper', [], { teeth: v(1), opening: v(1), tilt: v(0.6), fill: v(0) }),
      s('break', 'splitflap', ['filmgrain'], { flaps: v(16), wave: v(3), flutter: v(0.5), hold: v(4) }),
      s('peak', 'rotopress', ['filmgrain'], { ribbon: v(1), density: v(0.8), scale: v(1.3), dir: v(-1) }),
      s('break', 'domino', ['filmgrain'], { slabs: v(10), thick: v(0.2), hold: v(4), backrow: v(0.4) }),
      s('groove', 'domino', ['filmgrain'], { slabs: v(12), thick: v(0.35), hold: v(2), backrow: v(0.6) }),
      s('break', 'countdown', ['filmgrain'], { start: v(3), beats: v(4), weight: v(0.7), dial: v(0.6) }),
      s('break', 'ferrofluid', ['filmgrain'], { spikes: v(9), height: v(0.5), viscosity: v(0.9), orbit: v(0.3) }),
      s('groove', 'ferrofluid', ['filmgrain'], { spikes: v(7), height: a(0.8, 'bass', 0.3), viscosity: v(0.7), orbit: v(0.5) }),
      s('groove', 'chladni', ['filmgrain'], { modes: v(0.7), grain: v(1), hold: v(2), tilt: v(45) }),
      s('build', 'chladni', [], { modes: v(1), grain: v(0.9), hold: v(1), tilt: v(58) }),
      s('groove', 'serpent', ['filmgrain'], { scales: v(1), loops: v(5), roll: v(1), glow: a(1, 'bass', 0.4) }),
      s('break', 'serpent', ['filmgrain'], { scales: v(1.3), loops: v(4), roll: v(1.4), glow: v(0.6) }),
      s('groove', 'moth', [], { wingspan: v(1), blot: v(1), dust: v(1), backlight: a(0.8, 'bass', 0.3) }),
      s('groove', 'signage', ['filmgrain'], { beats: v(4), border: v(1.2), tilt: v(0.3), echo: v(0.4) }),
      s('groove', 'slicer', ['filmgrain'], { slices: v(5), slip: v(0.8), figure: v(1), angle: v(0) }),
      s('groove', 'pictocrew', ['filmgrain'], { crew: v(9), ranks: v(3), rebels: v(1), moves: v(0.85) }),
      s('break', 'pictocrew', [], { crew: v(4), ranks: v(1), rebels: v(1), moves: v(0.85) }),
      s('break', 'blackflag', ['filmgrain'], { wind: v(0.5), tears: v(1), backlight: a(1.2, 'lfo-sine', 0.3, 32), folds: v(0.8) }),
      s('groove', 'blackflag', ['filmgrain'], { wind: a(0.85, 'energy', 0.25), tears: v(1), backlight: v(1), folds: a(0.8, 'mid', 0.3) }),
      s('peak', 'blackflag', [], { wind: v(1.3), tears: v(1.3), backlight: a(1.1, 'bass', 0.3), folds: v(1.3) }),
      s('groove', 'scrapmagnet', ['bloom', 'filmgrain'], { scrap: v(18), swing: v(1), dust: v(1), coil: a(0.9, 'bass', 0.2) }, LIGHT_BLOOM),
      s('break', 'scrapmagnet', ['filmgrain'], { scrap: v(12), swing: v(0.6), dust: v(0.6), coil: v(0.7) }),
      s('groove', 'crownsplash', ['filmgrain'], { points: v(10), height: v(0.8), visc: v(0.8), lean: v(0.3) }),
      s('break', 'crownsplash', ['filmgrain'], { points: v(10), height: v(0.8), visc: v(0.8), lean: v(0.3) }),
      s('groove', 'engraving', [], { strokes: v(88), angle: v(18), hatch: v(1), jaw: v(0.8) }),
      s('peak', 'engraving', [], { strokes: v(76), angle: v(-24), hatch: v(1.2), jaw: v(1.2) }),
      s('break', 'engraving', ['filmgrain'], { strokes: v(104), angle: v(12), hatch: v(1), jaw: v(0.3) }),
    ],
    palettes: [BLOOD, MONO, LAVA, STEEL],
    phraseBars: 8,
    cut: { type: 'crossfade', seconds: 0.8 },
    preferredBpm: 135,
  },

  // Colour is allowed here — acid green and magenta — but the structure is
  // still techno: hypnotic groove, strobing peak, a squelchy break.
  'acid-techno': {
    label: 'Acid Techno',
    scenes: [
      s('groove', 'twistcube', ['bloom'], { moves: v(1), tumble: v(1), burst: v(0.6), stickers: v(1) }),
      s('peak', 'twistcube', ['bloom'], { moves: v(2), tumble: v(1.6), burst: v(1.2), stickers: v(1.5) }),
      s('groove', 'opticon', [], { plate: v(0), grain: v(16), drive: v(1), honest: v(0.2) }),
      s('break', 'spaceghost', ['bloom', 'chromatic'], { folds: v(5), glow: a(30, 'bass', 0.4), drift: v(1.2) }),
      s('break', 'reaction', ['bloom', 'displace'], { feed: v(0.0545), kill: a(0.062, 'lfo-sine', 0.15, 32), inject: v(1.4) }),
      s('break', 'eclipse', ['bloom', 'feedback'], { radius: v(0.24), corona: a(1.4, 'bass', 0.5), wobble: v(0.8) }),
      s('break', 'caustics', ['bloom', 'displace'], { causticscale: v(1.6), sharpness: v(0.7), depthk: v(1) }),
      s('break', 'inkflow', ['filmgrain', 'displace'], { inkscale: v(2.2), flowspd: a(0.6, 'bass', 0.3), inkcontrast: v(1.3) }),
      s('break', 'smoke', ['filmgrain'], { rise: v(1), swirl: v(1.6), dissipate: v(0.25) }),
      s('build', 'spiral', ['bloom', 'displace'], { arms: v(6), twist: a(8, 'energy', 0.6), pulse: v(0.2) }),
      s('build', 'crystals', ['bloom', 'chromatic'], { facets: v(9), dispersion: a(1, 'energy', 0.5), size: v(0.9) }),
      s('build', 'eclipse', ['bloom'], { radius: v(0.22), corona: a(1.6, 'energy', 0.6), wobble: v(1) }),
      s('build', 'quasicrystal', ['bloom', 'chromatic'], { speed: a(0.5, 'energy', 0.8), waves: v(9), qfreq: v(80), contrast: v(0.5) }),
      s('groove', 'spiral', ['filmgrain', 'displace'], { arms: v(3), twist: a(7, 'lfo-sine', 0.3, 16), pulse: v(0.4) }),
      s('groove', 'chrome', ['bloom', 'chromatic'], { blobs: v(4), morph: a(1, 'bass', 0.5), shine: v(1.1) }),
      s('groove', 'quasicrystal', ['bloom', 'chromatic'], { waves: v(5), qfreq: v(60), contrast: a(0.4, 'high', 0.4) }),
      s('groove', 'tunnel', ['bloom'], { speed: v(1.2), twist: a(0.5, 'lfo-sine', 0.5, 8), ringdensity: a(8, 'bass', 0.35) }),
      s('groove', 'vortex', ['bloom'], { arms: v(3), twist: a(1.2, 'lfo-sine', 0.4, 16), pull: a(0.8, 'bass', 0.5) }),
      s('groove', 'kaleidoscope', ['bloom', 'chromatic'], { segments: v(8), zoom: a(1.2, 'bass', 0.4), detail: a(2, 'mid', 0.3) }),
      s('groove', 'moire', ['chromatic', 'displace'], { density: a(55, 'bass', 0.3), moireoff: a(0.12, 'lfo-sine', 0.35, 16), rotspeed: v(0.6) }),
      s('groove', 'rings', ['bloom'], { ringcount: v(10), spacing: a(0.08, 'bass', 0.3), gapfreq: a(6, 'lfo-saw', 0.3, 8) }),
      s('groove', 'neonpoly', ['bloom', 'feedback'], { sides: v(5), layers: v(6), thickness: a(1, 'mid', 0.5) }),
      s('groove', 'plasma', ['bloom', 'displace'], { speed: v(1.1), zoom: a(1.3, 'bass', 0.4) }),
      s('groove', 'hexagons', ['bloom', 'outline'], { zoom: v(6), wavefreq: a(3, 'bass', 0.5) }),
      s('groove', 'dna', ['bloom'], { speed: v(1.2), reactivity: v(1.3) }),
      s('groove', 'tribal', ['filmgrain', 'outline'], { blades: v(6), spikes: v(0.5), turn: v(0.5) }),
      s('groove', 'cage', ['bloom', 'chromatic'], { size: v(1), thickness: v(1.5), spin: v(1) }),
      s('peak', 'lasers', ['bloom'], { beams: v(7), spread: a(0.8, 'energy', 0.4), sweep: v(1.1) }),
      s('peak', 'strobegrid', ['bloom'], { cells: v(14), litratio: a(0.28, 'energy', 0.35), chaos: v(0.8) }),
      s('peak', 'shatter', ['bloom', 'chromatic', 'frame-glitch'], { shards: v(16), burst: a(1.2, 'bass', 0.45), edgeglow: v(1) }),
      s('peak', 'impact', ['bloom'], { rings: v(4), width: v(1.2), fade: v(1) }),
      s('peak', 'raymarch', ['bloom', 'chromatic', 'outline'], { repscale: v(2.2), glowk: a(1, 'energy', 0.5), camfov: a(1, 'bass', -0.25) }),
      s('peak', 'galaxy', ['bloom', 'chromatic'], { arms: v(3), twist: a(2, 'lfo-sine', 0.3, 32), burst: a(1.2, 'bass', 0.5) }),
      s('peak', 'flash', ['bloom'], { decay: v(3), scan: v(0.4), tint: v(0.8) }),
      s('peak', 'fractal', ['bloom', 'chromatic', 'displace'], { iterations: v(30), zoom: a(1.4, 'bass', 0.45), morph: a(0.22, 'lfo-saw', 0.4, 4) }),
      s('peak', 'pulsecity', ['bloom', 'frame-glitch'], { columns: v(18), gapw: v(0.12), punch: a(1.5, 'bass', 0.4) }),
      s('groove', 'mandelbulb', ['bloom', 'chromatic'], { power: v(8), zoom: v(1), glow: a(1, 'bass', 0.5) }),
      s('break', 'ribbons', ['bloom', 'chromatic'], { count: v(8), curl: v(1.2), twist: v(1.1) }),
      s('groove', 'isoblocks', ['bloom', 'mirror'], { size: v(9), height: v(1.2), wavespeed: v(1) }),
      s('groove', 'vegabulge', [], { cells: v(12), bulge: a(0.8, 'bass', 0.4), lenses: v(2), mode: v(0) }),
      s('peak', 'isocontour', ['bloom', 'chromatic'], { density: a(24, 'bass', 0.3), shapes: v(4), morph: v(1), pace: v(1.4) }),
      s('peak', 'pixelsort', ['bloom', 'chromatic'], { threshold: v(0.35), streak: a(0.5, 'bass', 0.5), dir: v(2), steps: v(8) }),
      s('groove', 'typeslam', ['rgb-split'], { words: v(1), change: v(4), gap: v(0.12), scheme: v(2) }),
      s('groove', 'ringworld', ['bloom'], { pace: v(1.6), density: v(0.85), sun: a(0.8, 'bass', 0.4), radius: v(0.8) }),
      s('peak', 'escher', ['bloom', 'frame-glitch'], { complexity: v(0.9), edge: a(1.5, 'bass', 0.3), spin: v(0.2), snap: v(1) }),
      s('groove', 'plasmaglobe', ['bloom', 'feedback'], { filaments: v(10), chaos: a(0.8, 'bass', 0.4), globe: v(0.38), discharge: v(1.2) }),
      s('peak', 'kickworks', ['bloom'], { density: v(40), gravity: v(0.6), burst: v(3), trail: v(0.7) }),
      s('peak', 'aegis', ['bloom', 'frame-glitch'], { cells: v(10), impacts: v(1.6), beam: a(1, 'bass', 0.4), orbit: v(0.8) }),
      s('groove', 'armillary', ['bloom'], { rings: v(5), spin: v(0.8), snap: v(1), core: a(1, 'bass', 0.4) }),
      s('build', 'telemetry', ['rgb-split'], { detail: v(0.9), sweep: v(2), glitch: v(0.7), land: v(0.5) }),
      s('groove', 'kaijustomp', [], { pace: v(1), pyro: a(1, 'bass', 0.4), haze: v(1), tape: v(0) }),
      s('groove', 'robokaiju', [], { pace: v(1), pyro: a(1, 'bass', 0.4), haze: v(1), tape: v(0) }),
    ],
    palettes: [ACID, TOXIC, NEON, CYBER],
    phraseBars: 8,
    cut: { type: 'crossfade', seconds: 0.3 },
    preferredBpm: 145,
  },

  // Nothing fast. Sixteen-bar scenes, two-second fades, LFOs instead of hits.
  'minimal-hypnotic': {
    label: 'Minimal Hypnotic',
    scenes: [
      s('break', 'pendulums', ['bloom'], { bobs: v(15), amp: v(0.6), trail: v(0.6), swing: v(1) }),
      s('groove', 'pendulums', ['bloom'], { bobs: v(21), amp: v(0.8), trail: v(0.8), swing: v(1.5) }),
      s('groove', 'eyewall', ['filmgrain'], { eyes: v(12), unison: v(0.8), nerve: v(0.8), dive: v(1) }),
      s('break', 'opticon', [], { plate: v(4), grain: v(12), drive: v(0.6), honest: v(0) }),
      s('groove', 'opticon', [], { plate: v(0), grain: v(16), drive: v(1), honest: v(0.2) }),
      s('break', 'inkflow', ['filmgrain'], { inkscale: v(2.2), flowspd: a(0.5, 'bass', 0.3), inkcontrast: v(1.3) }),
      s('break', 'lissajous', ['bloom', 'feedback'], { freqa: a(3, 'lfo-sine', 0.2, 32), freqb: v(4), size: v(0.5) }),
      s('break', 'waves', ['bloom', 'feedback'], { count: v(5), amp: a(0.09, 'bass', 0.35), freq: v(2.5) }),
      s('break', 'orbits', ['bloom', 'feedback'], { speed: v(0.8), bodies: v(6), orbitr: v(0.5), trail: v(0.7) }),
      s('break', 'ripples', ['bloom'], { spreadv: v(1.2), heightk: a(0.9, 'bass', 0.35), sheen: v(1.1) }),
      s('break', 'ps2towers', ['bloom', 'filmgrain'], { speed: v(0.7), towers: v(20), foglevel: v(1.3), orbit: v(0.5) }),
      s('break', 'caustics', ['bloom', 'displace'], { causticscale: v(1.4), sharpness: a(0.7, 'lfo-sine', 0.25, 64), depthk: v(1.1) }),
      s('break', 'smoke', ['filmgrain'], { rise: v(0.7), swirl: v(1), dissipate: v(0.4) }),
      s('break', 'eclipse', ['bloom', 'feedback'], { radius: v(0.3), corona: v(0.6), wobble: v(0.2) }),
      s('break', 'cathedral', ['bloom'], { density: v(1.3), rays: v(0.8), sway: a(0.8, 'lfo-sine', 0.3, 32) }),
      s('build', 'stringart', ['bloom', 'feedback'], { speed: a(0.5, 'energy', 0.6), nodes: v(120), multiplier: v(2.4), linew: v(0.6) }),
      s('build', 'eclipse', ['bloom'], { radius: v(0.3), corona: a(0.8, 'energy', 0.6), wobble: v(0.3) }),
      s('build', 'blinds', ['filmgrain'], { slats: v(20), open: a(0.15, 'energy', 0.8), tilt: v(0.5) }),
      s('groove', 'stringart', ['bloom'], { nodes: v(84), multiplier: a(2.4, 'lfo-sine', 0.4, 64), linew: v(0.9) }),
      s('groove', 'truchet', ['bloom', 'mirror'], { tiles: v(7), thickness: v(1.2), flip: v(0.25) }),
      s('groove', 'swarm', ['bloom', 'feedback'], { turbulence: v(0.7), drag: v(0.2), burst: v(0.6), dotsize: v(3.2) }),
      s('groove', 'pulsar', ['bloom'], { lines: v(58), peaks: a(0.9, 'energy', 0.35), flow: v(0.25) }),
      s('groove', 'moire', [], { speed: v(0.7), density: v(42), moireoff: a(0.1, 'lfo-sine', 0.4, 32), rotspeed: v(0.25) }),
      s('groove', 'vortex', ['bloom'], { speed: v(0.7), arms: v(2), twist: v(1.6), pull: a(0.5, 'lfo-sine', 0.3, 16) }),
      s('groove', 'mandala', ['bloom'], { symmetry: v(8), ringfreq: a(5, 'lfo-sine', 0.3, 32) }),
      s('groove', 'rings', ['bloom'], { speed: v(0.8), ringcount: v(12), spacing: v(0.07), gapfreq: a(4, 'lfo-saw', 0.25, 16) }),
      s('groove', 'metaballs', ['bloom'], { count: v(5), size: a(0.09, 'bass', 0.3), threshold: v(1.2) }),
      s('groove', 'chrome', ['bloom', 'mirror'], { blobs: v(3), morph: v(0.7), shine: v(1) }),
      s('groove', 'sacred', ['bloom'], { speed: v(0.7), zoom: a(1, 'lfo-sine', 0.25, 32), radius: v(0.3), ringfreq: v(6) }),
      s('groove', 'hexagons', ['bloom'], { speed: v(0.7), zoom: v(3), wavefreq: a(1.5, 'lfo-sine', 0.3, 16) }),
      s('groove', 'kaleidoscope', ['bloom', 'chromatic'], { speed: v(0.7), segments: v(6), zoom: a(1, 'lfo-sine', 0.25, 32), detail: v(2.2) }),
      s('groove', 'spiral', ['filmgrain', 'rgb-delay'], { arms: v(1), twist: v(4), pulse: v(0.2) }),
      s('groove', 'halftone', ['filmgrain'], { dots: v(70), contrast: v(1.4), drift: v(0.3) }),
      s('groove', 'blinds', ['filmgrain', 'mirror'], { slats: v(18), open: a(0.45, 'lfo-sine', 0.4, 16), tilt: v(0.4) }),
      s('peak', 'tribal', ['filmgrain'], { blades: v(6), spikes: v(0.5), turn: v(0.5) }),
      s('peak', 'cage', ['bloom', 'chromatic'], { size: v(1), thickness: v(1.5), spin: v(0.6) }),
      s('peak', 'tunnel', ['bloom', 'rgb-delay'], { speed: v(0.9), sides: v(12), twist: a(0.3, 'lfo-saw', 0.5, 16), ringdensity: v(6) }),
      s('peak', 'impact', ['bloom'], { rings: v(2), width: v(2), fade: v(0.6) }),
      s('peak', 'quasicrystal', ['bloom', 'chromatic'], { waves: v(7), qfreq: a(40, 'lfo-sine', 0.3, 64), contrast: v(0.35) }),
      s('peak', 'cracks', ['bloom', 'mirror'], { cells: v(6), width: v(1.2), glow: a(0.8, 'bass', 0.5) }),
      s('peak', 'crystals', ['bloom'], { facets: v(6), dispersion: v(0.9), size: v(1) }),
      s('groove', 'mandelbulb', ['bloom'], { power: a(7, 'lfo-sine', 0.2, 64), zoom: v(0.9), glow: v(0.8) }),
      s('break', 'storm', ['bloom', 'filmgrain'], { bolts: v(1), branches: v(0.8), fog: v(1.4) }),
      s('groove', 'ribbons', ['bloom'], { count: v(5), curl: v(0.7), twist: a(0.8, 'lfo-sine', 0.3, 64) }),
      s('break', 'android', ['bloom'], { dissolve: v(0.25), panels: v(1.5), glow: a(0.9, 'energy', 0.5) }),
      s('groove', 'android', ['bloom', 'rgb-delay'], { dissolve: a(0.4, 'bass', 0.4), panels: v(2), glow: a(1, 'bass', 0.4) }),
      s('break', 'monolith', ['bloom'], { pulse: v(0.6), haze: v(1.5), width: v(0.7) }),
      s('groove', 'faces', ['bloom'], { faces: v(6), spin: v(0.7), glow: a(1, 'energy', 0.4) }),
      s('groove', 'hypercube', ['bloom', 'feedback'], { rotspeed: a(0.6, 'lfo-sine', 0.3, 32), glow: v(1), scale: v(1) }),
      s('break', 'isoblocks', [], { size: v(12), height: v(0.4), wavespeed: v(0.5) }),
      s('groove', 'isoblocks', ['bloom', 'mirror'], { size: v(9), height: v(1.2), wavespeed: v(1) }),
      s('groove', 'vegabulge', [], { cells: v(12), bulge: a(0.8, 'bass', 0.4), lenses: v(2), mode: v(0) }),
      s('break', 'isocontour', ['bloom'], { density: v(12), shapes: v(2), morph: v(0.3), pace: v(0.4) }),
      s('groove', 'isocontour', ['bloom'], { density: v(18), shapes: v(3), morph: v(0.8), pace: v(1) }),
      s('break', 'medusae', ['bloom', 'feedback'], { count: v(0.45), tentacles: v(1.2), drift: v(0.7), glow: v(1.1) }),
      s('groove', 'mycelium', ['bloom', 'feedback'], { density: v(3), pulse: a(1, 'bass', 0.4), glow: v(1), grow: v(1) }),
      s('groove', 'agate', ['bloom', 'mirror'], { bands: v(9), warp: a(1, 'bass', 0.3), gloss: v(1.3), flow: v(1) }),
      s('groove', 'escher', ['bloom'], { complexity: v(0.6), edge: a(1, 'bass', 0.4), spin: v(0.2), snap: v(1) }),
      s('groove', 'ringworld', ['bloom', 'rgb-delay'], { pace: v(1), density: v(0.7), sun: v(0.9), radius: v(0.9) }),
      s('groove', 'fluxlines', ['bloom', 'mirror'], { poles: v(3), density: v(14), flow: v(0.6), glow: v(0.9) }),
      s('groove', 'singularity', ['bloom'], { mass: v(1), disk: v(0.9), tilt: v(0.25), swirl: v(0.8) }),
      s('groove', 'armillary', ['bloom'], { rings: v(4), spin: v(0.4), snap: v(1), core: v(0.8) }),
      s('break', 'gearworks', ['filmgrain'], { teeth: v(28), depth: v(0.8), backlight: a(0.7, 'energy', 0.3), recoil: v(0.4) }),
      s('groove', 'chladni', [], { modes: v(0.3), grain: v(1.2), hold: v(4), tilt: v(50) }),
      s('break', 'hourglass', ['bloom'], { tiers: v(9), twist: v(0.4), gap: v(0.6), dust: v(1.5) }, LIGHT_BLOOM),
      s('break', 'slicer', [], { slices: v(4), slip: v(0.6), figure: v(4), angle: v(90) }),
    ],
    palettes: [ICE, VAPOR, FOREST, MONO, ANYMA],
    phraseBars: 16,
    cut: { type: 'crossfade', seconds: 2 },
    preferredBpm: 128,
    drive: { peak: { intensity: 0.5, push: 0.15 }, build: { intensity: 0.3 } },
  },

  'trance': {
    label: 'Trance',
    scenes: [
      s('break', 'pendulums', ['bloom'], { bobs: v(15), amp: v(0.6), trail: v(0.6), swing: v(1) }),
      s('groove', 'mirrorball', ['bloom'], { facets: v(20), spots: v(3), dots: v(1), spin: v(1) }),
      s('break', 'spaceghost', ['bloom'], { folds: v(3), glow: v(40), drift: v(0.6) }),
      s('break', 'caustics', ['bloom'], { causticscale: v(1.8), sharpness: v(0.75), depthk: v(1) }),
      s('break', 'orbits', ['bloom', 'feedback'], { bodies: v(10), orbitr: a(0.6, 'lfo-sine', 0.25, 32), trail: v(0.8) }),
      s('break', 'fluid', ['bloom', 'displace'], { zoom: v(1.3), swirl: a(1.4, 'lfo-sine', 0.35, 16) }),
      s('break', 'waves', ['bloom', 'feedback'], { count: v(7), amp: a(0.1, 'bass', 0.4), freq: v(3) }),
      s('break', 'lissajous', ['bloom', 'feedback'], { freqa: v(3), freqb: a(5, 'lfo-sine', 0.25, 32), size: v(0.45) }),
      s('break', 'ripples', ['bloom', 'displace'], { spreadv: v(1.6), heightk: a(1.1, 'bass', 0.4), sheen: v(1.4) }),
      s('break', 'plasma', ['bloom', 'mirror'], { speed: v(0.9), zoom: v(1.1), ringfreq: a(14, 'lfo-sine', 0.3, 16) }, KALEIDO6),
      s('break', 'eclipse', ['bloom', 'feedback'], { radius: v(0.26), corona: v(1.4), wobble: v(0.3) }),
      s('build', 'starfield', ['bloom', 'rgb-delay'], { speed: a(0.6, 'energy', 0.9), tile: v(6), density: v(0.5) }),
      s('build', 'eclipse', ['bloom'], { radius: v(0.24), corona: a(1.4, 'energy', 0.7), wobble: v(0.4) }),
      s('build', 'sacred', ['bloom', 'rgb-delay'], { speed: a(0.5, 'energy', 0.7), zoom: v(1.4), radius: v(0.32), ringfreq: v(9) }),
      s('build', 'cathedral', ['bloom', 'halation'], { density: v(1.1), rays: a(1.2, 'energy', 0.5), sway: v(1) }),
      s('groove', 'stringart', ['bloom', 'feedback'], { nodes: v(96), multiplier: a(3.2, 'lfo-saw', 0.3, 64), linew: v(0.8) }),
      s('groove', 'kaleidoscope', ['bloom', 'chromatic'], { segments: v(12), zoom: a(1.1, 'lfo-sine', 0.35, 16), detail: v(2.4) }),
      s('groove', 'mandala', ['bloom'], { symmetry: v(12), ringfreq: a(6, 'bass', 0.35) }),
      s('groove', 'sacred', ['bloom', 'rgb-delay'], { zoom: a(1.1, 'lfo-sine', 0.3, 32), radius: v(0.32), ringfreq: v(5) }),
      s('groove', 'terrain', ['bloom', 'scanlines', 'mirror'], { ridges: v(12), horizon: v(0.5), glowamt: a(1.2, 'energy', 0.4) }, KALEIDO6),
      s('groove', 'neonpoly', ['bloom', 'feedback'], { sides: v(6), layers: v(7), thickness: a(0.9, 'lfo-sine', 0.4, 8) }),
      s('groove', 'ps2towers', ['bloom', 'filmgrain'], { towers: v(32), foglevel: v(0.9), orbit: a(0.8, 'energy', 0.3) }),
      s('groove', 'snowride', ['bloom', 'rgb-delay'], { pistewidth: v(1.2), curviness: a(0.8, 'lfo-sine', 0.4, 32), gates: v(5) }),
      s('groove', 'starfield', ['bloom', 'feedback'], { speed: v(1), tile: v(8), density: a(0.4, 'energy', 0.4) }),
      s('groove', 'spiral', ['bloom', 'rgb-delay'], { arms: v(4), twist: v(6), pulse: v(0.3) }),
      s('groove', 'gyroid', ['bloom', 'mirror'], { cells: v(2), shell: v(0.4), travel: v(0.9) }, KALEIDO6),
      s('peak', 'starfield', ['bloom', 'anamorphic'], { speed: v(1.8), tile: v(10), density: v(0.6) }),
      s('peak', 'tunnel', ['bloom', 'rgb-delay'], { speed: v(1.3), sides: v(8), twist: a(0.4, 'lfo-sine', 0.4, 8), ringdensity: v(9) }),
      s('peak', 'lasers', ['bloom'], { beams: v(7), spread: v(1), sweep: a(1.2, 'energy', 0.4) }),
      s('peak', 'impact', ['bloom'], { rings: v(3), width: v(2), fade: v(0.8) }),
      s('peak', 'rings', ['bloom'], { speed: v(1.3), ringcount: v(10), spacing: a(0.08, 'bass', 0.4), gapfreq: v(6) }),
      s('peak', 'vortex', ['bloom'], { arms: v(4), twist: v(1.8), pull: a(1, 'bass', 0.5) }),
      s('peak', 'fractal', ['bloom', 'chromatic', 'mirror'], { iterations: v(28), zoom: a(1.3, 'bass', 0.4), morph: a(0.2, 'lfo-sine', 0.4, 8) }, KALEIDO6),
      s('peak', 'galaxy', ['bloom', 'mirror'], { arms: v(2), twist: v(2.4), burst: a(1, 'bass', 0.5) }, KALEIDO6),
      s('peak', 'crystals', ['bloom', 'chromatic', 'outline'], { facets: v(8), dispersion: a(1.2, 'energy', 0.4), size: a(1, 'bass', 0.4) }),
      s('peak', 'shatter', ['bloom', 'chromatic'], { shards: v(14), burst: a(1.2, 'bass', 0.4), edgeglow: v(1) }),
      s('peak', 'flash', ['bloom'], { decay: v(2), scan: v(0.3), tint: v(1) }),
      s('peak', 'mandelbulb', ['bloom', 'chromatic'], { power: v(8), zoom: a(1.2, 'energy', 0.4), glow: a(1.2, 'bass', 0.5) }),
      s('build', 'ribbons', ['bloom', 'displace'], { count: v(10), curl: a(1, 'energy', 0.5), twist: v(1.2) }),
      s('groove', 'ribbons', ['bloom', 'chromatic'], { count: v(8), curl: a(1, 'bass', 0.4), twist: a(1, 'lfo-sine', 0.3, 32) }),
      s('peak', 'beamfield', ['bloom', 'chromatic'], { beams: v(12), scan: v(1.2), haze: a(1.2, 'bass', 0.4) }),
      s('break', 'android', ['bloom'], { dissolve: v(0.3), panels: v(1.5), glow: a(1, 'energy', 0.5) }),
      s('peak', 'android', ['bloom', 'chromatic', 'outline'], { dissolve: a(0.6, 'bass', 0.5), panels: v(2), glow: a(1.3, 'bass', 0.4) }),
      s('build', 'monolith', ['bloom'], { pulse: a(0.8, 'energy', 0.5), haze: v(1.3), width: a(0.8, 'energy', 0.5) }),
      s('break', 'faces', ['bloom'], { faces: v(5), spin: v(0.6), glow: a(1, 'energy', 0.5) }),
      s('peak', 'faces', ['bloom', 'chromatic'], { faces: v(8), spin: v(1.5), glow: a(1.3, 'bass', 0.4) }),
      s('peak', 'monolith', ['bloom', 'chromatic'], { pulse: a(1.4, 'bass', 0.5), haze: a(1.2, 'bass', 0.4), width: v(1.3) }),
      s('groove', 'reactor', ['bloom', 'chromatic'], { speed: a(0.9, 'lfo-sine', 0.3, 16), rings: v(6), glow: a(1, 'bass', 0.4) }),
      s('groove', 'hypercube', ['bloom', 'chromatic'], { rotspeed: a(1, 'lfo-sine', 0.35, 16), glow: a(1.2, 'bass', 0.4), scale: v(1.1) }),
      s('break', 'isocontour', ['bloom'], { density: v(14), shapes: v(3), morph: v(0.4), pace: v(0.6) }),
      s('break', 'mycelium', ['bloom', 'feedback'], { density: v(2.5), pulse: v(0.8), glow: v(1.3), grow: v(0.6) }),
      s('break', 'agate', ['bloom', 'displace'], { bands: v(10), warp: v(1.2), gloss: v(1.2), flow: v(0.6) }),
      s('build', 'mycelium', ['bloom', 'chromatic'], { density: v(4), pulse: a(1.5, 'energy', 0.3), glow: v(1), grow: v(1.4) }),
      s('groove', 'ringworld', ['bloom', 'rgb-delay'], { pace: v(1.2), density: v(0.6), sun: a(1.4, 'bass', 0.3), radius: v(1.2) }),
      s('break', 'fluxlines', ['bloom', 'mirror'], { poles: v(2), density: v(16), flow: v(0.5), glow: v(1.2) }, KALEIDO6),
      s('build', 'kickworks', ['bloom', 'feedback'], { density: v(56), gravity: v(0.6), burst: v(2), trail: v(1) }),
      s('peak', 'kickworks', ['bloom'], { density: v(48), gravity: v(0.6), burst: v(0), trail: a(0.7, 'bass', 0.4) }),
      s('break', 'aurora', ['bloom'], { curtains: v(0.9), height: v(1.3), flow: v(0.8), shimmer: v(1) }),
      s('build', 'singularity', ['bloom', 'rgb-delay'], { mass: v(1.1), disk: a(1.2, 'energy', 0.3), tilt: v(0.35), swirl: v(1.4) }),
      s('peak', 'aegis', ['bloom'], { cells: v(9), impacts: v(1.5), beam: a(1.2, 'bass', 0.4), orbit: v(0.7) }),
      s('groove', 'armillary', ['bloom'], { rings: v(5), spin: v(0.6), snap: v(1), core: a(1, 'bass', 0.4) }),
    ],
    palettes: [AURORA, VAPOR, ICE, PASTEL, ANYMA],
    phraseBars: 8,
    cut: { type: 'crossfade', seconds: 1.2 },
    preferredBpm: 138,
  },

  'drum-n-bass': {
    label: 'Drum & Bass',
    scenes: [
      s('build', 'twistcube', ['bloom'], { moves: v(0.5), tumble: v(0.6), burst: v(0.3), stickers: v(0.8) }),
      s('peak', 'twistcube', ['bloom'], { moves: v(2), tumble: v(1.6), burst: v(1.2), stickers: v(1.5) }),
      s('break', 'ascii', ['scanlines'], { cellsize: v(10), levels: v(5), sourcezoom: a(1, 'lfo-sine', 0.3, 32) }),
      s('break', 'spectrum', ['bloom', 'scanlines'], { bars: v(64), mirror: v(1), scope: v(0.9) }),
      s('break', 'smoke', ['filmgrain', 'displace'], { rise: v(1.2), swirl: v(1.8), dissipate: v(0.3) }),
      s('break', 'static', ['scanlines'], { grain: v(2), roll: v(0.6), bands: v(0.3) }),
      s('break', 'eclipse', ['bloom'], { radius: v(0.26), corona: a(1, 'bass', 0.6), wobble: v(0.6) }),
      s('build', 'spectrum', ['bloom', 'scanlines'], { bars: v(96), mirror: v(1), scope: a(0.5, 'energy', 0.8) }),
      s('build', 'impact', ['bloom'], { speed: v(0.8), rings: v(3), width: v(2), fade: v(0.5) }),
      s('build', 'downpour', ['filmgrain'], { density: a(40, 'energy', 0.9), streak: v(0.3), wind: v(0.3) }),
      s('groove', 'swarm', ['bloom', 'feedback'], { turbulence: v(1.8), drag: v(0.5), burst: v(1.5), dotsize: v(2.2) }),
      s('groove', 'particles', ['bloom', 'rgb-delay'], { count: v(32), size: a(0.012, 'bass', 0.5), spread: v(1.2) }),
      s('groove', 'pulsecity', ['bloom'], { columns: v(28), gapw: v(0.14), punch: a(1.4, 'bass', 0.5) }),
      s('groove', 'rings', ['bloom'], { speed: v(1.3), ringcount: v(9), spacing: a(0.09, 'bass', 0.4), gapfreq: v(8) }),
      s('groove', 'tunnel', ['bloom', 'rgb-delay'], { speed: v(1.4), sides: v(8), twist: a(0.6, 'high', 0.4), ringdensity: v(9) }),
      s('groove', 'orbits', ['bloom', 'feedback'], { speed: v(1.5), bodies: v(12), orbitr: v(0.6), trail: a(0.6, 'energy', 0.4) }),
      s('groove', 'snowride', ['bloom', 'frame-glitch'], { speed: v(1.5), pistewidth: v(0.8), curviness: v(1.3), gates: v(9) }),
      s('groove', 'waves', ['bloom', 'mirror'], { speed: v(1.4), count: v(8), amp: a(0.11, 'bass', 0.5), freq: v(4) }),
      s('groove', 'chevrons', ['outline'], { lanes: v(6), thickness: v(0.5), drift: v(2) }),
      s('groove', 'barcode', ['scanlines'], { bars: v(64), gap: v(0.45), jitter: a(1.2, 'high', 0.6) }),
      s('groove', 'cage', ['bloom', 'chromatic'], { size: v(1), thickness: v(1.5), spin: v(1.5) }),
      s('groove', 'cracks', ['bloom', 'frame-glitch'], { cells: v(10), width: v(0.8), glow: a(1.2, 'bass', 0.6) }),
      s('peak', 'glitch', ['rgb-split', 'scanlines', 'pixelate'], { blocks: v(16), intensity: a(0.45, 'high', 0.7), fps: v(24) }),
      s('peak', 'lasers', ['bloom'], { beams: v(8), spread: v(0.9), sweep: a(1.5, 'high', 0.4) }),
      s('peak', 'shatter', ['bloom', 'chromatic'], { shards: v(20), burst: a(1.3, 'bass', 0.5), edgeglow: v(1) }),
      s('peak', 'strobegrid', ['bloom'], { cells: v(14), litratio: v(0.25), chaos: a(0.8, 'high', 0.3) }),
      s('peak', 'vortex', ['bloom'], { speed: v(1.3), arms: v(4), twist: a(1.8, 'high', 0.4), pull: v(1.1) }),
      s('peak', 'raymarch', ['bloom', 'chromatic', 'frame-glitch'], { speed: v(1.3), repscale: v(3), glowk: a(1.2, 'energy', 0.5), camfov: v(0.9) }),
      s('peak', 'fractal', ['bloom', 'chromatic'], { iterations: v(24), zoom: a(1.2, 'bass', 0.5), morph: a(0.18, 'lfo-saw', 0.5, 2) }),
      s('peak', 'impact', ['bloom'], { rings: v(6), width: v(1), fade: v(1.6) }),
      s('peak', 'flash', [], { decay: v(4), scan: v(0.5), tint: v(0.3) }),
      s('peak', 'downpour', ['filmgrain'], { density: v(100), streak: v(0.15), wind: v(0.6) }),
      s('peak', 'storm', ['bloom', 'chromatic'], { bolts: v(3), branches: v(1.2), fog: a(1, 'bass', 0.5) }),
      s('groove', 'beamfield', ['bloom', 'chromatic'], { beams: v(10), scan: a(1.2, 'energy', 0.4), haze: v(1) }),
      s('groove', 'chainfence', ['bloom'], { rotSpeed: v(1.4), beamIntensity: a(1.6, 'high', 0.5), haze: v(0.9) }),
      s('peak', 'macromosh', ['chromatic', 'frame-glitch'], { block: v(28), drift: a(1.4, 'bass', 0.6), bleed: v(0.8), scene: v(1) }),
      s('peak', 'pixelsort', ['bloom', 'frame-glitch'], { threshold: v(0.4), streak: a(0.4, 'bass', 0.5), dir: v(2), steps: v(8) }),
      s('groove', 'typeslam', ['rgb-split'], { words: v(2), change: v(2), gap: v(0.1), scheme: v(1) }),
      s('peak', 'plasmaglobe', ['bloom', 'chromatic'], { filaments: v(12), chaos: a(1, 'high', 0.4), globe: v(0.38), discharge: v(1.2) }),
      s('peak', 'fluxlines', ['bloom'], { poles: v(5), density: a(28, 'bass', 0.3), flow: v(1.5), glow: v(0.8) }),
      s('groove', 'telemetry', ['rgb-split'], { detail: v(0.9), sweep: v(2), glitch: v(0.8), land: v(0.5) }),
      s('peak', 'aegis', ['bloom', 'chromatic'], { cells: v(11), impacts: v(1.8), beam: v(1), orbit: v(1.2) }),
      s('peak', 'snowride', ['bloom', 'chromatic'], { speed: v(1.8), pistewidth: v(1), curviness: a(1.1, 'lfo-sine', 0.35, 16), gates: v(11) }),
      s('peak', 'kaijustomp', [], { pace: v(1.5), pyro: a(1, 'bass', 0.4), haze: v(1), tape: v(0) }),
      s('peak', 'robokaiju', [], { pace: v(1), pyro: a(1, 'bass', 0.4), haze: v(1), tape: v(0) }),
      s('groove', 'titanhand', [], { tempo: v(2), crew: v(3), pyro: a(1, 'bass', 0.4), tape: v(0) }),
    ],
    palettes: [NEON, FIRE, ACID, CYBER],
    phraseBars: 4,
    cut: { type: 'dissolve', seconds: 0.2 },
    preferredBpm: 174,
  },

  // Almost everything is a break scene here: the genre lives there. The peak
  // is what other genres call a groove.
  'ambient': {
    label: 'Ambient',
    scenes: [
      s('break', 'pendulums', ['bloom'], { bobs: v(11), amp: v(0.5), trail: v(0.5), swing: v(0.5) }),
      s('groove', 'pendulums', ['bloom'], { bobs: v(15), amp: v(0.6), trail: v(0.7), swing: v(0.75) }),
      s('break', 'spaceghost', ['bloom'], { folds: v(4), glow: v(45), drift: v(0.4) }),
      s('break', 'caustics', ['bloom', 'cinegrade'], { causticscale: v(1.3), sharpness: a(0.7, 'lfo-sine', 0.25, 64), depthk: v(1.2) }),
      s('break', 'smoke', ['filmgrain', 'displace'], { rise: v(0.7), swirl: v(1), dissipate: v(0.4) }),
      s('break', 'reaction', ['bloom'], { feed: v(0.038), kill: v(0.061), inject: v(0.5) }),
      s('break', 'pulsar', ['bloom'], { lines: v(64), peaks: a(0.7, 'lfo-sine', 0.3, 32), flow: v(0.15) }),
      s('break', 'inkflow', ['filmgrain'], { speed: v(0.6), inkscale: v(2), flowspd: v(0.4), inkcontrast: a(1.1, 'bass', 0.3) }),
      s('break', 'ripples', ['bloom'], { spreadv: v(1), heightk: a(0.8, 'bass', 0.4), sheen: v(1.3) }),
      s('break', 'fluid', ['bloom', 'displace'], { speed: v(0.7), zoom: v(1.1), swirl: a(1.2, 'lfo-sine', 0.3, 32) }),
      s('break', 'waves', ['bloom', 'feedback'], { speed: v(0.7), count: v(4), amp: a(0.08, 'bass', 0.35), freq: v(2) }),
      s('break', 'starfield', ['bloom', 'feedback'], { speed: v(0.5), tile: v(4), density: v(0.5) }),
      s('break', 'orbits', ['bloom', 'feedback'], { speed: v(0.55), bodies: v(5), orbitr: v(0.55), trail: v(0.85) }),
      s('break', 'terrain', ['bloom', 'scanlines'], { speed: v(0.6), ridges: v(8), horizon: v(0.55), glowamt: v(0.8) }),
      s('break', 'plasma', ['bloom'], { speed: v(0.6), zoom: v(1), ringfreq: a(12, 'lfo-sine', 0.25, 32) }),
      s('break', 'ps2towers', ['bloom', 'filmgrain', 'tiltshift'], { speed: v(0.5), towers: v(16), foglevel: v(1.6), orbit: v(0.3) }),
      s('break', 'lissajous', ['bloom', 'feedback'], { speed: v(0.5), freqa: v(2), freqb: v(3), size: v(0.5) }),
      s('break', 'eclipse', ['bloom'], { speed: v(0.6), radius: v(0.3), corona: v(0.8), wobble: v(0.2) }),
      s('break', 'downpour', ['filmgrain'], { speed: v(0.7), density: v(40), streak: v(0.3), wind: v(0.1) }),
      s('build', 'caustics', ['bloom'], { speed: a(0.5, 'energy', 0.6), causticscale: v(1.2), sharpness: v(0.8), depthk: v(1.3) }),
      s('build', 'eclipse', ['bloom', 'feedback'], { speed: v(0.5), radius: v(0.3), corona: a(0.9, 'energy', 0.6), wobble: v(0.2) }),
      s('build', 'starfield', ['bloom', 'rgb-delay'], { speed: a(0.4, 'energy', 0.7), tile: v(4), density: v(0.5) }),
      s('groove', 'metaballs', ['bloom', 'rgb-delay'], { count: v(6), size: a(0.1, 'bass', 0.3), threshold: v(1.1) }),
      s('groove', 'sacred', ['bloom'], { speed: v(0.5), zoom: v(1.1), radius: v(0.35), ringfreq: a(6, 'lfo-sine', 0.2, 32) }),
      s('groove', 'mandala', ['bloom'], { speed: v(0.5), symmetry: v(10), ringfreq: a(6, 'lfo-sine', 0.2, 32) }),
      s('groove', 'gyroid', ['bloom'], { speed: v(0.6), cells: v(1.6), shell: v(0.4), travel: v(0.4) }),
      s('groove', 'stringart', ['bloom'], { speed: v(0.6), nodes: v(72), multiplier: a(2.2, 'lfo-sine', 0.3, 64), linew: v(0.8) }),
      s('groove', 'truchet', ['bloom', 'mirror'], { speed: v(0.5), tiles: v(6), thickness: v(1), flip: v(0.1) }),
      s('groove', 'blinds', ['filmgrain'], { speed: v(0.6), slats: v(20), open: v(0.4), tilt: v(0.3) }),
      s('groove', 'warehouse', ['filmgrain'], { speed: v(0.5), pillars: v(3), fog: v(1.8), flicker: v(0.1) }),
      s('groove', 'halftone', ['filmgrain'], { speed: v(0.6), dots: v(80), contrast: v(1.3), drift: v(0.2) }),
      s('peak', 'kaleidoscope', ['bloom', 'chromatic'], { speed: v(0.6), segments: v(8), zoom: a(1, 'lfo-sine', 0.2, 32), detail: v(2) }),
      s('peak', 'cracks', ['bloom'], { speed: v(0.6), cells: v(6), width: v(1.2), glow: v(0.6) }),
      s('peak', 'spiral', ['bloom', 'rgb-delay'], { arms: v(1), twist: v(3), pulse: v(0.1) }),
      s('peak', 'quasicrystal', ['bloom', 'chromatic'], { speed: v(0.6), waves: v(6), qfreq: v(30), contrast: v(0.3) }),
      s('break', 'mandelbulb', ['bloom'], { power: v(6), zoom: v(0.8), glow: v(0.9) }),
      s('break', 'ribbons', ['bloom', 'rgb-delay'], { count: v(7), curl: v(0.8), twist: v(0.8) }),
      s('groove', 'ribbons', ['bloom', 'rgb-delay'], { count: v(9), curl: a(1, 'bass', 0.3), twist: v(1) }),
      s('groove', 'pipes', ['bloom', 'filmgrain'], { speed: v(0.5), density: v(0.8), glow: v(0.8) }),
      s('break', 'mycelium', ['bloom', 'feedback'], { density: v(2.5), pulse: v(0.7), glow: v(1.3), grow: v(0.6) }),
      s('break', 'medusae', ['bloom', 'halation'], { count: v(0.5), tentacles: v(1.4), drift: v(0.6), glow: v(1.2) }),
      s('break', 'agate', ['bloom', 'displace'], { bands: v(8), warp: v(1.3), gloss: v(1), flow: v(0.5) }),
      s('groove', 'medusae', ['bloom', 'feedback'], { count: v(0.6), tentacles: v(1), drift: v(1), glow: a(1, 'bass', 0.4) }),
      s('break', 'ringworld', ['bloom', 'rgb-delay'], { pace: v(0.3), density: v(0.4), sun: v(1.8), radius: v(1.8) }),
      s('break', 'kickworks', ['bloom', 'feedback'], { density: v(40), gravity: v(1.2), burst: v(4), trail: v(1) }),
      s('break', 'plasmaglobe', ['bloom', 'feedback'], { filaments: v(7), chaos: v(0.5), globe: v(0.4), discharge: v(0.3) }),
      s('break', 'aurora', ['bloom', 'halation'], { curtains: v(0.7), height: v(1.5), flow: v(0.5), shimmer: v(0.8) }),
      s('groove', 'aurora', ['bloom'], { curtains: v(1), height: v(1.2), flow: v(0.9), shimmer: a(1, 'high', 0.3) }),
      s('break', 'singularity', ['bloom'], { mass: v(0.8), disk: v(0.8), tilt: v(0.45), swirl: v(0.5) }),
    ],
    palettes: [OCEAN, FOREST, PASTEL, GOLD],
    phraseBars: 16,
    cut: { type: 'crossfade', seconds: 3 },
    preferredBpm: 95,
    drive: { peak: { intensity: 0.35, push: 0 }, build: { intensity: 0.2 }, groove: { intensity: 0.15 } },
  },

  'tech-house': {
    label: 'Tech House',
    scenes: [
      s('groove', 'luckycats', ['bloom'], { cats: v(3), wave: v(1), canon: v(0.5), flicker: v(0.3) }),
      s('peak', 'luckycats', ['bloom'], { cats: v(5), wave: v(1.6), canon: v(1), flicker: v(0.5) }),
      s('groove', 'mirrorball', ['bloom'], { facets: v(20), spots: v(3), dots: v(1), spin: v(1) }),
      s('break', 'mirrorball', ['bloom'], { facets: v(14), spots: v(2), dots: v(0.8), spin: v(0.5) }),
      s('peak', 'mirrorball', ['bloom'], { facets: v(28), spots: v(3), dots: v(1.6), spin: v(2) }),
      s('groove', 'airdancers', ['bloom'], { dancers: v(5), flail: v(1), canon: v(0.5), blast: v(1) }),
      s('peak', 'airdancers', ['bloom'], { dancers: v(7), flail: v(1.5), canon: v(1), blast: v(1.6) }),
      s('build', 'jackpot', ['bloom'], { reels: v(3), luck: v(0.1), tease: v(1), payout: v(1) }),
      s('peak', 'jackpot', ['bloom'], { reels: v(5), luck: v(0.6), tease: v(0.4), payout: v(1.8) }),
      s('break', 'spectrum', ['bloom', 'scanlines'], { bars: v(48), mirror: v(1), scope: v(0.6) }),
      s('break', 'fluid', ['bloom'], { zoom: v(1.2), swirl: a(1.2, 'lfo-sine', 0.3, 16) }),
      s('break', 'waves', ['bloom'], { count: v(6), amp: a(0.08, 'bass', 0.4), freq: v(3) }),
      s('break', 'orbits', ['bloom', 'feedback'], { bodies: v(8), orbitr: v(0.55), trail: v(0.6) }),
      s('break', 'ripples', ['bloom', 'displace'], { spreadv: v(1.4), heightk: a(1, 'bass', 0.4), sheen: v(1.2) }),
      s('break', 'caustics', ['bloom'], { causticscale: v(1.5), sharpness: v(0.7), depthk: v(1) }),
      s('break', 'blinds', ['filmgrain'], { slats: v(12), open: v(0.6), tilt: v(0.3) }),
      s('build', 'blinds', ['filmgrain'], { slats: v(16), open: a(0.2, 'energy', 0.8), tilt: v(0.3) }),
      s('build', 'eclipse', ['bloom'], { radius: v(0.26), corona: a(1.2, 'energy', 0.6), wobble: v(0.4) }),
      s('build', 'rings', ['bloom'], { speed: a(0.5, 'energy', 0.8), ringcount: v(6), spacing: v(0.12), gapfreq: v(4) }),
      s('groove', 'truchet', ['bloom'], { tiles: v(10), thickness: a(1, 'bass', 0.4), flip: v(0.5) }),
      s('groove', 'metaballs', ['bloom'], { count: v(7), size: a(0.1, 'bass', 0.4), threshold: v(1) }),
      s('groove', 'voronoi', ['bloom', 'mirror'], { cells: v(9), edgewidth: a(0.05, 'mid', 0.4) }),
      s('groove', 'hexagons', ['bloom'], { zoom: v(5), wavefreq: a(2, 'bass', 0.4) }),
      s('groove', 'pulsecity', ['bloom'], { columns: v(22), gapw: v(0.18), punch: a(1, 'bass', 0.4) }),
      s('groove', 'rings', ['bloom'], { ringcount: v(8), spacing: a(0.09, 'bass', 0.35), gapfreq: v(5) }),
      s('groove', 'moire', [], { density: v(38), moireoff: a(0.1, 'lfo-sine', 0.3, 16), rotspeed: v(0.45) }),
      s('groove', 'neonpoly', ['bloom', 'feedback'], { sides: v(6), layers: v(5), thickness: a(0.8, 'mid', 0.45) }),
      s('groove', 'kaleidoscope', ['bloom', 'chromatic'], { segments: v(10), zoom: a(1.1, 'bass', 0.3), detail: v(2) }),
      s('groove', 'cracks', ['bloom', 'mirror'], { cells: v(9), width: v(1), glow: a(0.9, 'bass', 0.5) }),
      s('groove', 'halftone', ['filmgrain'], { dots: v(60), contrast: v(1.5), drift: v(0.6) }),
      s('groove', 'cage', ['bloom', 'chromatic'], { size: v(0.9), thickness: v(1.5), spin: v(0.8) }),
      s('groove', 'chevrons', ['outline'], { lanes: v(4), thickness: v(0.45), drift: v(0.8) }),
      s('peak', 'tunnel', ['bloom'], { speed: v(1.2), sides: v(6), twist: a(0.4, 'bass', 0.4), ringdensity: v(9) }),
      s('peak', 'lasers', ['bloom'], { beams: v(5), spread: v(0.8), sweep: a(1, 'energy', 0.4) }),
      s('peak', 'strobegrid', ['bloom'], { cells: v(12), litratio: v(0.25), chaos: v(0.6) }),
      s('peak', 'impact', ['bloom'], { rings: v(3), width: v(1.5), fade: v(1) }),
      s('peak', 'tribal', ['filmgrain', 'outline'], { blades: v(8), spikes: v(0.5), turn: v(0.5) }),
      s('peak', 'shatter', ['bloom', 'chromatic'], { shards: v(10), burst: a(1, 'bass', 0.4), edgeglow: v(0.9) }),
      s('peak', 'vortex', ['bloom'], { arms: v(3), twist: v(1.5), pull: a(0.8, 'bass', 0.4) }),
      s('groove', 'ribbons', ['bloom', 'rgb-delay'], { count: v(6), curl: a(0.9, 'bass', 0.4), twist: v(0.9) }),
      s('peak', 'beamfield', ['bloom'], { beams: v(10), scan: v(1), haze: a(1, 'bass', 0.4) }),
      s('groove', 'datacenter', ['bloom', 'outline'], { speed: v(1.2), alarm: a(0.6, 'bass', 0.4), density: v(1) }),
      s('groove', 'pipes', ['bloom', 'mirror'], { speed: v(1.1), density: v(1), glow: a(1, 'bass', 0.4) }),
      s('groove', 'isoblocks', ['bloom', 'outline'], { size: v(9), height: v(1.2), wavespeed: v(1) }),
      s('peak', 'isoblocks', ['bloom', 'outline'], { size: v(7), height: a(2.2, 'bass', 0.5), wavespeed: v(1.5) }),
      s('peak', 'vegabulge', [], { cells: v(16), bulge: a(1.2, 'bass', 0.5), lenses: v(3), mode: v(0) }),
      s('groove', 'isocontour', ['bloom'], { density: v(18), shapes: v(3), morph: v(0.8), pace: v(1) }),
      s('groove', 'agate', ['bloom', 'mirror'], { bands: v(9), warp: a(1, 'bass', 0.3), gloss: v(1.3), flow: v(1) }),
      s('break', 'medusae', ['bloom', 'feedback'], { count: v(0.5), tentacles: v(1), drift: v(0.8), glow: v(1) }),
      s('break', 'agate', ['bloom', 'displace'], { bands: v(8), warp: v(1.3), gloss: v(1), flow: v(0.6) }),
      s('groove', 'pixelsort', ['bloom'], { threshold: a(0.5, 'bass', -0.3), streak: v(0.3), dir: v(2), steps: v(10) }),
      s('groove', 'macromosh', ['scanlines'], { block: v(20), drift: a(1, 'bass', 0.5), bleed: v(0.5), scene: v(0) }),
      s('break', 'escher', ['bloom'], { complexity: v(0.4), edge: v(1.4), spin: v(0.8), snap: v(0) }),
      s('groove', 'escher', ['bloom', 'mirror'], { complexity: v(0.65), edge: a(1, 'bass', 0.3), spin: v(0.2), snap: v(1) }),
      s('groove', 'ringworld', ['bloom', 'rgb-delay'], { pace: v(1.1), density: v(0.7), sun: v(1), radius: v(1) }),
      s('groove', 'fluxlines', ['bloom'], { poles: v(4), density: a(20, 'bass', 0.3), flow: v(1), glow: v(0.8) }),
      s('peak', 'kickworks', ['bloom'], { density: v(48), gravity: v(0.6), burst: v(0), trail: a(0.7, 'bass', 0.4) }),
      s('groove', 'armillary', ['bloom', 'outline'], { rings: v(5), spin: v(0.6), snap: v(1), core: v(1) }),
      s('groove', 'aegis', ['bloom'], { cells: v(8), impacts: v(1), beam: v(0.8), orbit: v(0.5) }),
      s('build', 'telemetry', [], { detail: v(0.8), sweep: v(1.5), glitch: v(0.4), land: v(0.6) }),
      s('groove', 'titanhand', [], { tempo: v(1), crew: v(3), pyro: a(1, 'bass', 0.4), tape: v(0) }),
      s('groove', 'kaijustomp', [], { pace: v(1), pyro: a(1, 'bass', 0.4), haze: v(1), tape: v(0) }),
      s('groove', 'robokaiju', [], { pace: v(1), pyro: a(1, 'bass', 0.4), haze: v(1), tape: v(0) }),
    ],
    palettes: [SUNSET, GOLD, VAPOR, OCEAN],
    phraseBars: 8,
    cut: { type: 'crossfade', seconds: 0.8 },
    preferredBpm: 125,
  },

  'psytrance': {
    label: 'Psytrance',
    scenes: [
      s('groove', 'twistcube', ['bloom'], { moves: v(1), tumble: v(1), burst: v(0.6), stickers: v(1) }),
      s('groove', 'opticon', [], { plate: v(0), grain: v(16), drive: v(1), honest: v(0.2) }),
      s('peak', 'opticon', [], { plate: v(0), grain: v(22), drive: v(1.6), honest: v(0.4) }),
      s('break', 'reaction', ['bloom', 'displace'], { feed: a(0.052, 'lfo-sine', 0.2, 64), kill: v(0.061), inject: v(1.2) }),
      s('break', 'quasicrystal', ['bloom', 'chromatic'], { speed: v(0.7), waves: v(7), qfreq: a(45, 'lfo-sine', 0.3, 64), contrast: v(0.4) }),
      s('break', 'caustics', ['bloom', 'displace'], { causticscale: v(1.6), sharpness: v(0.8), depthk: v(1.2) }),
      s('break', 'inkflow', ['filmgrain', 'mirror'], { inkscale: v(2.4), flowspd: a(0.6, 'bass', 0.3), inkcontrast: v(1.4) }, KALEIDO8),
      s('break', 'smoke', ['filmgrain', 'displace'], { rise: v(1), swirl: v(2), dissipate: v(0.25) }),
      s('break', 'eclipse', ['bloom', 'feedback'], { radius: v(0.24), corona: a(1.4, 'bass', 0.5), wobble: v(1) }),
      s('build', 'spiral', ['bloom', 'displace'], { arms: v(7), twist: a(9, 'energy', 0.6), pulse: v(0.2) }),
      s('build', 'eclipse', ['bloom'], { radius: v(0.22), corona: a(1.8, 'energy', 0.6), wobble: v(1) }),
      s('build', 'gyroid', ['bloom', 'mirror'], { cells: v(2.4), shell: v(0.3), travel: a(0.3, 'energy', 0.9) }, KALEIDO8),
      s('groove', 'spaceghost', ['bloom', 'mirror'], { folds: v(4), glow: a(34, 'bass', 0.3), drift: v(1) }, KALEIDO8),
      s('groove', 'gyroid', ['bloom', 'mirror'], { cells: v(2.4), shell: a(0.45, 'bass', 0.4), travel: v(1) }, KALEIDO8),
      s('groove', 'swarm', ['bloom', 'feedback'], { turbulence: a(1.4, 'lfo-sine', 0.35, 32), drag: v(0.3), burst: v(1.2), dotsize: v(2.6) }),
      s('groove', 'fractal', ['bloom', 'chromatic'], { iterations: v(36), zoom: a(1.3, 'bass', 0.5), morph: a(0.25, 'lfo-sine', 0.5, 8) }),
      s('groove', 'kaleidoscope', ['bloom', 'chromatic', 'displace'], { segments: v(16), zoom: a(1.3, 'bass', 0.45), detail: v(2.8) }),
      s('groove', 'sacred', ['bloom'], { zoom: a(1.2, 'lfo-sine', 0.4, 16), radius: v(0.32), ringfreq: v(8) }),
      s('groove', 'mandala', ['bloom'], { symmetry: v(14), ringfreq: a(7, 'bass', 0.4) }),
      s('groove', 'vortex', ['bloom'], { arms: v(6), twist: a(2.2, 'lfo-sine', 0.4, 8), pull: a(1, 'bass', 0.5) }),
      s('groove', 'moire', ['chromatic', 'mirror'], { density: v(65), moireoff: a(0.15, 'lfo-sine', 0.45, 8), rotspeed: v(0.8) }, KALEIDO8),
      s('groove', 'plasma', ['bloom', 'displace'], { speed: v(1.2), zoom: a(1.4, 'bass', 0.45), ringfreq: v(20) }),
      s('groove', 'warp', ['bloom', 'chromatic'], { zoom: v(1.3), warpamt: a(1.5, 'mid', 0.5), linefreq: v(8) }),
      s('groove', 'neonpoly', ['bloom', 'rgb-delay'], { sides: v(7), layers: v(8), thickness: a(1.1, 'lfo-sine', 0.5, 4) }),
      s('groove', 'dna', ['bloom'], { speed: v(1.3), reactivity: v(1.4) }),
      s('groove', 'spiral', ['bloom', 'displace'], { arms: v(5), twist: v(10), pulse: v(0.4) }),
      s('groove', 'tribal', ['filmgrain', 'rgb-delay'], { blades: v(12), spikes: v(0.8), turn: v(0.5) }),
      s('groove', 'cage', ['bloom', 'chromatic'], { size: v(1.2), thickness: v(1.2), spin: v(1.4) }),
      s('peak', 'raymarch', ['bloom', 'chromatic'], { repscale: v(2.5), glowk: a(1.2, 'energy', 0.5), camfov: a(1.1, 'bass', -0.3) }),
      s('peak', 'starfield', ['bloom', 'rgb-delay'], { speed: v(1.4), tile: v(6), density: a(0.5, 'energy', 0.35) }),
      s('peak', 'lasers', ['bloom'], { beams: v(8), spread: v(1.1), sweep: a(1.4, 'energy', 0.5) }),
      s('peak', 'strobegrid', ['bloom'], { cells: v(12), litratio: a(0.3, 'energy', 0.4), chaos: v(0.8) }),
      s('peak', 'impact', ['bloom'], { rings: v(5), width: v(1.2), fade: v(1.2) }),
      s('peak', 'shatter', ['bloom', 'chromatic'], { shards: v(16), burst: a(1.3, 'bass', 0.45), edgeglow: v(1.1) }),
      s('peak', 'tunnel', ['bloom', 'rgb-delay'], { speed: v(1.3), sides: v(3), twist: a(0.7, 'lfo-sine', 0.5, 8), ringdensity: v(10) }),
      s('peak', 'flash', ['bloom'], { decay: v(3), scan: v(0.4), tint: v(1) }),
      s('build', 'mandelbulb', ['bloom', 'chromatic'], { power: a(8, 'lfo-sine', 0.25, 32), zoom: a(1, 'energy', 0.5), glow: v(1.1) }),
      s('peak', 'mandelbulb', ['bloom', 'chromatic', 'mirror'], { power: v(9), zoom: v(1.3), glow: a(1.2, 'bass', 0.5) }, KALEIDO8),
      s('groove', 'ribbons', ['bloom', 'chromatic'], { count: v(11), curl: a(1.2, 'bass', 0.4), twist: v(1.4) }),
      s('peak', 'beamfield', ['bloom', 'chromatic'], { beams: v(12), scan: a(1.3, 'energy', 0.4), haze: v(1.2) }),
      s('groove', 'reactor', ['bloom', 'chromatic'], { speed: v(1.3), rings: v(7), glow: a(1.3, 'bass', 0.5) }),
      s('groove', 'mycelium', ['bloom', 'mirror'], { density: v(3.5), pulse: a(1.2, 'bass', 0.4), glow: v(1), grow: v(1.2) }, KALEIDO8),
      s('build', 'mycelium', ['bloom', 'chromatic'], { density: v(4.5), pulse: a(1.6, 'energy', 0.3), glow: v(0.9), grow: v(1.5) }),
      s('break', 'medusae', ['bloom'], { count: v(0.55), tentacles: v(1.3), drift: v(0.8), glow: v(1.2) }),
      s('peak', 'ringworld', ['bloom', 'chromatic', 'frame-glitch'], { pace: a(2.5, 'bass', 0.2), density: v(1), sun: v(1), radius: v(0.6) }),
      s('build', 'plasmaglobe', ['bloom', 'chromatic'], { filaments: v(12), chaos: a(1, 'high', 0.4), globe: v(0.38), discharge: v(0.6) }),
      s('peak', 'fluxlines', ['bloom', 'chromatic', 'mirror'], { poles: v(5), density: a(28, 'bass', 0.3), flow: v(1.5), glow: v(0.8) }, KALEIDO8),
      s('peak', 'singularity', ['bloom', 'chromatic'], { mass: v(1.3), disk: a(1.5, 'bass', 0.3), tilt: v(0.3), swirl: v(2.2) }),
      s('break', 'aurora', ['bloom', 'displace'], { curtains: v(1.3), height: v(1.4), flow: v(1.2), shimmer: v(1.4) }),
      s('peak', 'aegis', ['bloom', 'frame-glitch'], { cells: v(13), impacts: v(1.6), beam: a(1.4, 'bass', 0.3), orbit: v(1) }),
      s('build', 'kaijustomp', [], { pace: v(1), pyro: a(1, 'bass', 0.4), haze: v(1), tape: v(0) }),
    ],
    palettes: [TOXIC, ACID, AURORA, CYBER],
    phraseBars: 8,
    cut: { type: 'crossfade', seconds: 0.5 },
    preferredBpm: 145,
  },

  // Bounce techno: rolling offbeat bass, dark room, hypnotic groove with a
  // swing to it. Not Melbourne bounce — no colour party. Grey, red, steel;
  // the pump and the roll are the groove, the strobes are the peak.
  'bounce': {
    label: 'Bounce Techno',
    scenes: [
      s('groove', 'soundwall', [], { stacks: v(3), punch: v(1.2), chase: v(0.6) }),
      s('groove', 'luckycats', ['bloom'], { cats: v(3), wave: v(1), canon: v(0.5), flicker: v(0.3) }),
      s('groove', 'airdancers', ['bloom'], { dancers: v(5), flail: v(1), canon: v(0.5), blast: v(1) }),
      s('peak', 'chatter', [], { ranks: v(5), bite: v(1.6), swing: v(1), giant: v(1) }),
      s('build', 'jackpot', ['bloom'], { reels: v(3), luck: v(0.1), tease: v(1), payout: v(1) }),
      s('break', 'eclipse', ['bloom'], { radius: v(0.28), corona: a(0.9, 'bass', 0.5), wobble: v(0.4) }),
      s('break', 'warehouse', ['filmgrain'], { pillars: v(2), fog: v(1.3), flicker: v(0.6) }),
      s('break', 'smoke', ['filmgrain'], { rise: v(0.9), swirl: v(1.4), dissipate: v(0.3) }),
      s('break', 'static', ['scanlines'], { grain: v(3), roll: a(0.6, 'bass', 0.5), bands: v(0.5) }),
      s('build', 'eclipse', ['bloom'], { radius: v(0.22), corona: a(1.6, 'energy', 0.6), wobble: v(0.8) }),
      s('build', 'pump', ['bloom'], { rings: v(10), pump: a(0.3, 'energy', 0.8), spin: v(0.2) }),
      s('build', 'blinds', ['filmgrain'], { slats: v(12), open: a(0.15, 'energy', 0.9), tilt: v(0.4) }),
      s('build', 'impact', ['bloom'], { speed: v(0.6), rings: v(2), width: v(2.5), fade: v(0.4) }),
      s('groove', 'roll', ['outline'], { lanes: v(6), pump: v(0.7), drift: v(1) }),
      s('groove', 'pump', ['bloom'], { rings: v(6), pump: v(0.7), spin: v(0.4) }),
      s('groove', 'bounceball', ['filmgrain', 'outline'], { balls: v(3), bounce: a(1, 'bass', 0.4), squash: v(0.7) }),
      s('groove', 'tunnel', ['bloom', 'rgb-delay'], { speed: v(1.3), sides: v(6), twist: a(0.5, 'bass', 0.5), ringdensity: v(10) }),
      s('groove', 'spiral', ['filmgrain'], { arms: v(2), twist: v(8), pulse: v(0.6) }),
      s('groove', 'tribal', ['filmgrain', 'outline'], { blades: v(8), spikes: a(0.6, 'high', 0.3), turn: v(1) }),
      s('groove', 'chevrons', ['mirror'], { lanes: v(5), thickness: v(0.5), drift: v(1.5) }),
      s('groove', 'cage', ['bloom', 'chromatic'], { size: v(1.1), thickness: v(1.8), spin: v(1) }),
      s('groove', 'rings', ['bloom', 'rgb-delay'], { speed: v(1.2), ringcount: v(12), spacing: a(0.07, 'bass', 0.5), gapfreq: v(6) }),
      s('groove', 'cracks', ['bloom', 'mirror'], { cells: v(8), width: v(1), glow: a(1, 'bass', 0.6) }),
      s('groove', 'barcode', ['scanlines'], { bars: v(56), gap: v(0.4), jitter: a(1, 'high', 0.6) }),
      s('groove', 'raymarch', ['bloom', 'chromatic'], { speed: v(1.2), repscale: v(2.6), glowk: v(1.2), camfov: a(1, 'bass', -0.3) }),
      s('groove', 'pulsecity', ['bloom'], { columns: v(18), gapw: v(0.12), punch: a(1.5, 'bass', 0.4) }),
      s('groove', 'roll', ['bloom', 'mirror'], { lanes: v(9), pump: v(0.9), drift: v(1.6) }),
      s('peak', 'flash', [], { decay: v(3), scan: v(0.3), tint: v(0.2) }),
      s('peak', 'impact', ['bloom'], { rings: v(4), width: a(1, 'bass', 0.5), fade: v(1) }),
      s('peak', 'strobegrid', ['bloom'], { cells: v(10), litratio: a(0.35, 'energy', 0.4), chaos: v(0.7) }),
      s('peak', 'lasers', ['bloom'], { beams: v(9), spread: v(1.1), sweep: a(1.3, 'energy', 0.5) }),
      s('peak', 'shatter', ['bloom', 'chromatic'], { shards: v(14), burst: v(1.6), edgeglow: a(1, 'high', 0.6) }),
      s('peak', 'vortex', ['bloom'], { speed: v(1.4), arms: v(5), twist: v(2), pull: a(1.2, 'bass', 0.5) }),
      s('peak', 'glitch', ['rgb-split', 'scanlines'], { blocks: v(18), intensity: a(0.55, 'high', 0.6), fps: v(18) }),
      s('peak', 'pump', ['bloom'], { rings: v(12), pump: v(1), spin: v(1.5) }),
      s('peak', 'neonpoly', ['bloom', 'rgb-delay'], { speed: v(1.4), sides: v(3), layers: v(7), thickness: a(1.5, 'bass', 0.6) }),
      s('peak', 'storm', ['bloom', 'frame-glitch'], { bolts: v(2), branches: v(1), fog: a(1, 'bass', 0.5) }),
      s('groove', 'beamfield', ['bloom'], { beams: v(8), scan: v(0.9), haze: a(1, 'bass', 0.4) }),
      s('peak', 'aegis', ['bloom', 'frame-glitch'], { cells: v(8), impacts: v(1.4), beam: v(1), orbit: v(0.8) }),
      s('groove', 'titanhand', [], { tempo: v(1), crew: v(3), pyro: a(1, 'bass', 0.4), tape: v(0) }),
      s('peak', 'kaijustomp', [], { pace: v(1.5), pyro: a(1, 'bass', 0.4), haze: v(1), tape: v(0) }),
      s('peak', 'robokaiju', [], { pace: v(1), pyro: a(1, 'bass', 0.4), haze: v(1), tape: v(0) }),
      s('groove', 'rollingmill', [], { gap: v(0.5), heat: v(1), wave: v(1.6), steam: v(0.8) }),
      s('groove', 'ladle', ['bloom'], { tilt: v(0.9), flow: v(1), sparks: v(1.3), heat: v(1) }, LIGHT_BLOOM),
      s('groove', 'gearworks', ['bloom'], { teeth: v(16), depth: v(1), backlight: a(0.9, 'bass', 0.25), recoil: v(2) }, LIGHT_BLOOM),
      s('groove', 'weldbots', ['bloom'], { choreo: v(3), canon: v(0.5), sparks: v(1), smoke: v(0.8) }, LIGHT_BLOOM),
      s('break', 'panopticon', ['filmgrain'], { niches: v(28), beam: v(0.8), inmates: v(0.2), orbit: v(0.6) }),
      s('groove', 'hourglass', ['bloom'], { tiers: v(5), twist: v(0.6), gap: v(1.2), dust: v(0.8) }, LIGHT_BLOOM),
      s('groove', 'anchorchain', ['bloom'], { links: v(0.8), tilt: v(18), drops: v(1), tension: v(0.1) }, LIGHT_BLOOM),
      s('peak', 'zipper', [], { teeth: v(0.8), opening: v(1.3), tilt: v(0.7), fill: v(0) }),
      s('groove', 'splitflap', [], { flaps: v(26), wave: v(0), flutter: a(0.8, 'high', 0.35), hold: v(1) }),
      s('groove', 'rotopress', [], { ribbon: v(1), density: v(0.7), scale: v(1), dir: v(1) }),
      s('groove', 'domino', [], { slabs: v(16), thick: v(0.25), hold: v(1), backrow: v(1) }),
      s('build', 'countdown', [], { start: v(7), beats: v(2), weight: v(1), dial: v(1) }),
      s('peak', 'ferrofluid', [], { spikes: v(6), height: v(1.3), viscosity: v(0.3), orbit: v(1) }),
      s('groove', 'chladni', [], { modes: v(0.3), grain: v(1.3), hold: v(1), tilt: v(50) }),
      s('groove', 'serpent', ['filmgrain'], { scales: v(1), loops: v(5), roll: v(1), glow: a(1, 'bass', 0.4) }),
      s('peak', 'moth', [], { wingspan: v(1.1), blot: v(1.4), dust: v(1.4), backlight: v(1.5) }),
      s('groove', 'signage', [], { beats: v(2), border: v(1), tilt: v(1), echo: v(0.6) }),
      s('groove', 'slicer', [], { slices: v(5), slip: v(1), figure: v(0), angle: v(20) }),
      s('groove', 'pictocrew', [], { crew: v(7), ranks: v(3), rebels: v(1), moves: v(0.9) }),
      s('peak', 'pictocrew', [], { crew: v(9), ranks: v(3), rebels: v(2), moves: v(1) }),
      s('groove', 'scrapmagnet', ['bloom'], { scrap: v(15), swing: v(1.6), dust: v(1), coil: v(1) }, LIGHT_BLOOM),
    ],
    palettes: [MONO, BLOOD, STEEL, AMBER],
    phraseBars: 8,
    cut: { type: 'crossfade', seconds: 0.25 },
    preferredBpm: 145,
  },
}

// ---------------------------------------------------------------------------

/** Slow fade into a break scene; the drop cuts. Same for every genre. */
export const BREAK_CUT: SceneCut = { type: 'crossfade', seconds: 2.5 }
export const DROP_CUT: SceneCut = { type: 'crossfade', seconds: 0 }

// How the phase is read. `scripts/check-phases.mjs` replays a recording
// through this same class and prints where it heard breaks and drops; these
// were set against a ten-minute hard tekno mix and two demo tracks, by eye on
// the raw bass envelope, and they are the first thing to touch when the
// detector is wrong on a rig.
//
// Why the RAW levels: the analyser scales every band against one slowly
// decaying peak of the whole spectrum, and the bass band sits well above that
// peak on any mastered track, so `bass` is pinned at 1.0 the whole night and
// a breakdown is invisible in it. `bassRaw` is the band's dB-domain level
// (byte/255), never clipped.
//
// Why SWING, not level: a break often keeps a bassline or a pad, so the bass
// level barely moves; what disappears is the kick's transient. The swing
// (max - min) of the smoothed raw bass over half a second is 15-25 dB while a
// kick plays and under 5 dB when it does not, whatever the level. In byte/255
// units 0.0375 is 3 dB.
export const PHASE = {
  /** swing of the smoothed raw bass over 0.5 s below this = no kick (0.1 = 8 dB) */
  breakKick: 0.09,
  /** no kick for this long = break. A fill is 1-2 s; a break is 8 bars. */
  breakHoldMs: 3200,
  /** raw bass rising this much within ~50 ms during a break = the drop */
  dropRise: 0.18,
  /** swing back above this for 2 s with no sharp drop = quiet exit from the break */
  kickBack: 0.16,
  /** loudness (raw energy, ~1.5 s) above its 120 s mean by this = peak; byte/255: 0.0375 is 3 dB */
  peakAbove: 0.03,
  peakRelease: 0.012,
  peakHoldMs: 2500,
  /**
   * After a drop the phase stays peak this long whatever the loudness says:
   * `loud` (1.5 s) is still where the break left it, under the mean, and reads
   * as groove on the very next frame — then as a second peak ~5 s later.
   */
  dropHoldMs: 8000,
  /** in a break, loudness this far above where the break started = the build (0.02 is 1.6 dB) */
  buildAbove: 0.02,
  /** a "break" longer than this was an empty room, not music: its level says nothing about the set */
  emptyRoomMs: 180000,
}
/** a scene keeps its palette for this many groove/peak switches */
const PALETTE_EVERY = 4
/** no beats for this long and the phrase clock free-runs at the genre's BPM */
const BEAT_TIMEOUT_MS = 2000
/** how often a user-saved scene is picked over a built-in one, when the phase
 * has both — fixed, not proportional to either pool's size. A flat combined
 * pool let 2 scenes saved against a 5-scene break pool take ~29% of picks,
 * the same 2 against a 20-scene groove pool only ~12.5% — same save, very
 * different presence depending on which phase happened to be thin.
 * It is drawn only when at least one of the user's scenes is off the last three
 * switches, so with very few of them the real share is lower: about 17% with
 * one scene in the phase, about 27% with two. */
const USER_SCENE_SHARE = 0.3

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now())

/** the analyser must stand this far above the runner-up key before colours follow it */
const KEY_CONFIDENCE = 0.35

function hueOf(hex: string): number {
  const n = parseInt(hex.slice(1), 16)
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min
  if (d === 0) return -1
  let h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return h * 60
}

/** circular mean of the palette's hues; -1 for a grey palette */
export function paletteHue(p: [string, string, string]): number {
  let x = 0, y = 0, n = 0
  for (const c of p) {
    const h = hueOf(c)
    if (h < 0) continue
    x += Math.cos(h * Math.PI / 180); y += Math.sin(h * Math.PI / 180); n++
  }
  if (!n) return -1
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360
}

// Keys on the circle of fifths, a colour wheel: C red, G orange, D yellow, A
// green … the mapping Scriabin and most VJs reach for. A minor key takes the
// hue of its relative major, so A minor is red like C major, but pulls the
// pick toward the cooler palettes.
const FIFTHS = [0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10, 5]   // C G D A E B F# C# G# D# A# F
export function keyHue(key: Key): number {
  const major = key.mode === 'major' ? key.tonic : (key.tonic + 3) % 12
  return FIFTHS.indexOf(major) * 30
}

/**
 * The genre palette nearest the key's hue, never the one already showing nor
 * the one before it (a steady key would swap the best two all night). A
 * major key prefers warm palettes, a minor one cool; a grey palette is a
 * neutral the key never picks on its own.
 */
export function paletteForKey(palettes: [string, string, string][], key: Key, current: number, previous = -1): number {
  const target = keyHue(key)
  let best = -1, bestScore = Infinity
  palettes.forEach((p, i) => {
    if (i === current || i === previous) return
    const h = paletteHue(p)
    if (h < 0) return
    let d = Math.abs(h - target); if (d > 180) d = 360 - d
    const warm = h < 60 || h > 330
    const cool = h > 150 && h < 270
    const mode = key.mode === 'major' ? (cool ? 45 : 0) : (warm ? 45 : 0)
    const score = d + mode
    if (score < bestScore) { bestScore = score; best = i }
  })
  return best
}

/** bars a scene lasts in a phase; `pace` stretches or shortens it, never under two bars */
export function phraseBars(config: GenreConfig, phase: Phase, pace = 1): number {
  const bars = phase === 'peak' ? Math.max(2, config.phraseBars / 2)
    : phase === 'break' || phase === 'build' ? config.phraseBars * 2
    : config.phraseBars
  return Math.max(2, bars * pace)
}

/** One frame of what the analyser heard. `bassRaw` / `energyRaw` are the unclipped levels. */
export interface AudioFrame {
  beat: boolean
  energy: number
  bass: number
  barPhase: number
  bassRaw: number
  energyRaw: number
  /** the analyser's key, when it has one; picks the palette for the track */
  key?: Key | null
}

export class AutoVJ {
  private enabled = false
  private genre: Genre = 'hard-tekno'
  private phase: Phase = 'groove'

  // kick presence: swing of the smoothed raw bass over the last half second
  private bassSmooth = -1
  private swingRing: { t: number; v: number }[] = []
  private swing = 0
  private bassRing: number[] = []
  private kickLowSince = -1
  private kickBackSince = -1
  private breakSince = 0
  private breakLoud = 0
  // loudness against its own long mean
  private loud = 0
  private loudMean = -1
  private loudHighSince = -1
  private peakHoldUntil = 0
  private elapsed = 0

  // phrase clock
  private beatsSinceSwitch = 0
  private lastBeatAt = 0
  private lastFrameAt = 0
  private prevBarPhase = 0
  private armed = false
  private armedAt = 0

  // history for the rules
  private recent: string[] = []   // sceneKey
  // same 3-switch window as `recent` — a single slot let a same-family effect
  // back in after just one switch, while the doc comment on pick() promised
  // "not a family shown in the last three switches" like the effect rule does
  private recentFamilies: (Family | null)[] = []
  // switches per effect since the genre started: pick() draws from the least shown
  private shown = new Map<string, number>()
  // scenes the renderer turned down (shader gone from the library, or not compiling): not picked again
  private refused = new Set<string>()
  private switchesOnPalette = 0
  private palette = 0
  private prevPalette = -1
  private key: Key | null = null

  // the user's own scenes (P4), by genre; `onlyMine` makes them the whole
  // rotation for the phases where the user has some
  private userScenes: Partial<Record<Genre, Scene[]>> = {}
  private onlyMine = false

  // the user's preferences: factory effects never to pick, and how long a scene lasts
  private excluded: ReadonlySet<EffectId> = new Set()
  private pace = 1
  // the scene this Auto VJ put on air since it was switched on
  private current: { scene: Scene; mine: boolean } | null = null

  // the "hold" control: picture stays put, but phase detection and the phase
  // lamps keep tracking the real music — the old way to pin a look was the
  // on/off toggle, which also surrendered phase-driven palette/post automation
  // and, on re-enable, lost all scheduling memory (reset() rolls a fresh
  // palette and clears recency); holding changes nothing about that state
  private held = false

  /** false = the scene cannot go on air: another one is tried, once */
  public onSceneChange: ((scene: Scene, cut: SceneCut, phase: Phase) => boolean | void) | null = null
  public onPostChange: ((posts: PostId[], amounts?: Partial<Record<PostId, number>>) => void) | null = null
  public onPaletteChange: ((colors: [string, string, string]) => void) | null = null
  /** the phase lamps and the reel (I4) listen here; fires on every change, scene or not */
  public onPhaseChange: ((phase: Phase) => void) | null = null
  /** A1: Intensity and camera push for the phase; fires on a phase change, on enable, genre change and release of the hold */
  public onDriveChange: ((drive: Drive) => void) | null = null

  setEnabled(enabled: boolean) {
    if (enabled === this.enabled) return   // on twice (OSC, the phone): the phrase goes on
    this.enabled = enabled
    this.current = null
    if (!enabled) return
    // the phase and its loudness mean are tracked while off too: wiping them
    // lost the peak a key held for half a second had interrupted, and in a
    // break the drop that came before it was found again
    this.resetScheduling()
    this.drive()
  }
  isEnabled(): boolean { return this.enabled }
  setHeld(held: boolean) {
    const was = this.held
    this.held = held
    if (was && !held) this.drive()   // held = the look stays as it is, Intensity included
  }

  /** the phase's drive for the current genre */
  getDrive(phase: Phase = this.phase): Drive {
    return { ...PHASE_DRIVE[phase], ...GENRE_CONFIGS[this.genre].drive?.[phase] }
  }

  private drive() {
    if (!this.enabled || this.held) return
    const d = this.getDrive()
    this.safe(() => this.onDriveChange?.(d))
  }
  isHeld(): boolean { return this.held }
  getGenre(): Genre { return this.genre }
  getPhase(): Phase { return this.phase }
  getKey(): Key | null { return this.key }
  setUserScenes(byGenre: Partial<Record<Genre, Scene[]>>, onlyMine: boolean) {
    this.userScenes = byGenre
    this.onlyMine = onlyMine
  }
  /** The shader library was read again: the scenes turned down get another chance */
  retryRefused() { this.refused.clear() }
  /** Factory scenes on these effects are not picked any more; the user's own scenes always are */
  setExcluded(ids: readonly EffectId[]) { this.excluded = new Set(ids) }
  /** multiplies the length of a scene: 2 = calm, 0.5 = fast */
  setPace(m: number) { this.pace = m }
  /** `mine`: it is one of the user's own scenes. null until the first change after switching on */
  getCurrentScene(): { scene: Scene; mine: boolean } | null { return this.current }
  /** The next scene now, without waiting for the phrase or the downbeat; nothing when off or held */
  skip() { this.switchTo(GENRE_CONFIGS[this.genre], this.phase, GENRE_CONFIGS[this.genre].cut) }
  /** what the phase is read from — for the replay tool and the phase lamps */
  getEnvelopes(): { kick: number; loud: number; loudMean: number } {
    return { kick: this.swing, loud: this.loud, loudMean: Math.max(0, this.loudMean) }
  }

  setGenre(genre: Genre) {
    this.genre = genre
    // scheduling/palette only — see resetScheduling(). Switching genre mid-set
    // used to wipe the detector too: phase snapped to 'groove' and
    // every kick/envelope timer was wiped, even if the track was mid-peak at
    // that exact moment, so the detector had to re-acquire from scratch right
    // when continuity mattered most. The music's state didn't change just
    // because the VJ picked a different genre.
    this.resetScheduling()
    this.drive()
  }

  private setPhase(phase: Phase) {
    if (phase === this.phase) return
    this.phase = phase
    this.safe(() => this.onPhaseChange?.(phase))
    this.drive()
  }

  /**
   * The callbacks run the renderer's code (setEffect on a user scene, React
   * state) from inside the audio-frame loop: a throw there used to leave
   * recent/switchesOnPalette half-updated and skip the rest of the frame.
   */
  private safe<T>(fn: () => T): T | undefined {
    try { return fn() } catch (e) { console.error('[AutoVJ] callback', e); return undefined }
  }

  /** recency memory + palette: what belongs to the genre; the phase belongs to the music */
  private resetScheduling() {
    this.beatsSinceSwitch = 0
    // the break's scene on the next downbeat, not a whole phrase later; in a
    // peak the picture put back on release keeps its half phrase
    this.armed = this.phase === 'break' || this.phase === 'build'
    this.armedAt = this.lastFrameAt
    this.recent = []
    this.recentFamilies = []
    this.shown.clear()
    this.switchesOnPalette = 0
    this.prevPalette = -1
    this.palette = Math.floor(Math.random() * GENRE_CONFIGS[this.genre].palettes.length)
  }

  /**
   * Call every frame. `t` is a clock in ms, for tests and the replay tool.
   * The phase is tracked with the Auto VJ on or off (the track-change
   * detector reads it); scenes and palettes move only when it is on.
   */
  update(frame: AudioFrame, t: number = now()) {
    const config = GENRE_CONFIGS[this.genre]
    if (frame.key !== undefined) this.key = frame.key
    const dt = this.lastFrameAt ? Math.min(100, t - this.lastFrameAt) : 16
    this.lastFrameAt = t
    this.elapsed += dt
    const k = (ms: number) => 1 - Math.exp(-dt / ms)

    // --- kick presence: swing of the smoothed bass over the last 500 ms
    this.bassSmooth = this.bassSmooth < 0 ? frame.bassRaw : this.bassSmooth + (frame.bassRaw - this.bassSmooth) * k(40)
    this.swingRing.push({ t, v: this.bassSmooth })
    while (this.swingRing.length && this.swingRing[0].t < t - 500) this.swingRing.shift()
    let lo = 1, hi = 0
    for (const e of this.swingRing) { if (e.v < lo) lo = e.v; if (e.v > hi) hi = e.v }
    // smoothed itself, so one quiet half-second between two kicks is not a break
    this.swing += ((hi - lo) - this.swing) * k(400)
    const kick = this.swing
    this.bassRing.push(frame.bassRaw)
    if (this.bassRing.length > 4) this.bassRing.shift()
    const rise = frame.bassRaw - this.bassRing[0]

    // --- loudness against its long mean (the mean ignores silence)
    this.loud += (frame.energyRaw - this.loud) * k(1500)
    if (frame.energyRaw > 0.02) {
      if (this.loudMean < 0) this.loudMean = frame.energyRaw
      else this.loudMean += (frame.energyRaw - this.loudMean) * k(Math.min(120000, 8000 + this.elapsed))
    }

    // --- the drop: the bass comes back sharply after a break. Cut now.
    if ((this.phase === 'break' || this.phase === 'build') && t - this.breakSince > 4000 && rise > PHASE.dropRise) {
      this.forgetEmptyRoom(t)
      this.setPhase('peak')
      this.loudHighSince = t
      this.peakHoldUntil = t + PHASE.dropHoldMs
      this.kickLowSince = -1
      this.swing = PHASE.kickBack          // assume the kick is back; the envelope confirms in a beat
      this.nextPalette(config)
      this.switchTo(config, 'peak', DROP_CUT)
      return
    }

    // --- the break: no kick for a while. Fade slow, then hold.
    if (kick < PHASE.breakKick) {
      if (this.kickLowSince < 0) this.kickLowSince = t
      else if (this.phase !== 'break' && this.phase !== 'build' && t - this.kickLowSince > PHASE.breakHoldMs) {
        this.setPhase('break')
        this.breakSince = t
        this.breakLoud = this.loud
        this.armed = false
        this.switchTo(config, 'break', BREAK_CUT)
        return
      }
    } else {
      this.kickLowSince = -1
    }
    // a kick that fades back in without a drop: leave the break quietly
    if ((this.phase === 'break' || this.phase === 'build') && kick > PHASE.kickBack) {
      if (this.kickBackSince < 0) this.kickBackSince = t
      else if (t - this.kickBackSince > 2000) { this.forgetEmptyRoom(t); this.setPhase('groove'); this.armed = true; this.armedAt = t }
    } else {
      this.kickBackSince = -1
    }
    // the break's own level follows the room slowly: fixed at the entry (silence,
    // before the set) any music without a kick read as a build for the whole night
    if (this.phase === 'break' || this.phase === 'build') this.breakLoud += (this.loud - this.breakLoud) * k(30000)
    // the build: still no kick, but the room is getting louder than the break was
    if (this.phase === 'break' && t - this.breakSince > 4000 && this.loud - this.breakLoud > PHASE.buildAbove) {
      this.setPhase('build')
      this.switchTo(config, 'build', config.cut)
      return
    }
    // a build that sags back to where the break was is a break again
    if (this.phase === 'build' && this.loud - this.breakLoud < PHASE.buildAbove * 0.25) this.setPhase('break')

    // --- peak / groove on loudness, with hysteresis
    if (this.phase !== 'break' && this.phase !== 'build' && this.loudMean >= 0) {
      const above = this.loud - this.loudMean
      if (above > PHASE.peakAbove) {
        if (this.loudHighSince < 0) this.loudHighSince = t
        else if (this.phase === 'groove' && t - this.loudHighSince > PHASE.peakHoldMs) {
          this.setPhase('peak')
          this.armed = true       // a peak wants its own scene on the next downbeat
          this.armedAt = t
        }
      } else {
        this.loudHighSince = -1
        if (this.phase === 'peak' && above < PHASE.peakRelease && t >= this.peakHoldUntil) this.setPhase('groove')
      }
    }

    // --- phrase clock: real beats, or the genre's tempo when the tracker is silent
    if (frame.beat) {
      this.beatsSinceSwitch += 1
      this.lastBeatAt = t
    } else if (this.lastBeatAt === 0 || t - this.lastBeatAt > BEAT_TIMEOUT_MS) {
      this.beatsSinceSwitch += dt / 1000 * config.preferredBpm / 60
    }
    const beatsWanted = phraseBars(config, this.phase, this.pace) * 4
    if (!this.armed && this.beatsSinceSwitch >= beatsWanted) {
      this.armed = true
      this.armedAt = t
    }

    // an armed switch fires on the downbeat, or after two bars if there is none
    if (this.armed) {
      const barWrapped = this.prevBarPhase > 0.5 && frame.barPhase < 0.1
      const barMs = 4 * 60000 / config.preferredBpm
      if (barWrapped || t - this.armedAt > 2 * barMs) {
        this.armed = false
        this.switchTo(config, this.phase, config.cut)
      }
    }
    this.prevBarPhase = frame.barPhase
  }

  /**
   * Leaving a break: after minutes of hum the long mean sat on the hum with its
   * slow 120 s constant, and the whole start of the set read as a peak.
   * shortcut: background music with a kick is never a break, so it still
   * teaches the mean, as does an input gain change; upgrade with a real recording.
   */
  private forgetEmptyRoom(t: number) {
    if (t - this.breakSince <= PHASE.emptyRoomMs) return
    this.loudMean = -1
    this.elapsed = 0
  }

  private switchTo(config: GenreConfig, phase: Phase, cut: SceneCut) {
    if (!this.enabled || this.held) return
    const scene = this.putOnAir(config, phase, cut)
    if (!scene) return   // nothing changed on the wall: nothing to remember, posts included
    this.beatsSinceSwitch = 0
    this.armed = false   // this switch is the one that was waiting for a downbeat
    const key = sceneKey(scene)
    this.recent = [key, ...this.recent].slice(0, 3)
    this.shown.set(key, (this.shown.get(key) ?? 0) + 1)
    this.recentFamilies = [familyOf(scene), ...this.recentFamilies].slice(0, 3)
    this.safe(() => this.onPostChange?.(scene.posts, scene.amounts))
    // the palette block counts groove and peak scenes; a break keeps its colour
    // for two minutes: longer is a set with no kick (Ambient), not a breakdown
    if ((phase !== 'break' && phase !== 'build') || this.lastFrameAt - this.breakSince > 120000) {
      this.switchesOnPalette += 1
      if (this.switchesOnPalette >= PALETTE_EVERY) this.nextPalette(config)
    }
  }

  /** Pick and hand over; a scene turned down is set aside and one more is tried. null = the picture stays. */
  private putOnAir(config: GenreConfig, phase: Phase, cut: SceneCut): Scene | null {
    const before = this.current
    const now: string[] = []
    let scene: Scene | null = null
    while (now.length < 2) {
      scene = this.pick(config, phase)
      if (!scene) break
      const sc = scene
      this.current = { scene, mine: !!this.userScenes[this.genre]?.includes(scene) }
      if (this.safe(() => this.onSceneChange?.(sc, cut, phase)) !== false) break
      this.current = before
      scene = null
      now.push(sceneKey(sc))
      this.refused.add(sceneKey(sc))
    }
    // on a hard cut a shader is turned down only because it was never compiled: it stays good for the next soft one
    if (cut.seconds === 0) for (const key of now) this.refused.delete(key)
    return scene
  }

  private nextPalette(config: GenreConfig) {
    // held = the picture stays put, colours included: the drop path calls
    // this before switchTo, which is where the hold used to be checked
    if (!this.enabled || this.held) return
    this.switchesOnPalette = 0
    if (config.palettes.length < 2) return
    const byKey = this.key && this.key.confidence >= KEY_CONFIDENCE
      ? paletteForKey(config.palettes, this.key, this.palette, this.prevPalette) : -1
    const next = byKey >= 0 ? byKey
      : (this.palette + 1 + Math.floor(Math.random() * (config.palettes.length - 1))) % config.palettes.length
    this.prevPalette = this.palette
    this.palette = next
    this.safe(() => this.onPaletteChange?.(config.palettes[next]))
  }

  /**
   * A scene for the phase that is not one of the last three effects and not
   * one of the last three families. If the phase has none left under those
   * rules the rules relax one at a time; if the phase has no scenes at all,
   * the neighbouring phase stands in. Among what is left, one of the least
   * shown: drawn flat, an effect alone in its family came back every four.
   * An excluded effect leaves the factory scenes before all of this, unless
   * the phase would be left with no scene at all.
   */
  private pick(config: GenreConfig, phase: Phase): Scene | null {
    const mine = this.userScenes[this.genre] ?? []
    const mineIn = (ph: Phase) => mine.filter(sc => sc.phase === ph && !this.refused.has(sceneKey(sc)))
    const builtinIn = (ph: Phase) => {
      const all = config.scenes.filter(sc => sc.phase === ph && !this.refused.has(sceneKey(sc)))
      const kept = all.filter(sc => !this.excluded.has(sc.effect))
      return kept.length || mineIn(ph).length ? kept : all
    }
    const mineInPhase = mineIn(phase)
    const builtinInPhase = builtinIn(phase)
    // "solo le mie" holds for the phases the user has written; the others
    // still need a picture, so the factory covers them. Otherwise, when both
    // sides have scenes for this phase, USER_SCENE_SHARE decides the source
    // first instead of pooling scenes of very different pool sizes together —
    // unless every one of the user's was just on: then the factory plays.
    const mineFresh = mineInPhase.some(sc => !this.recent.includes(sceneKey(sc)))
    let pool: Scene[] = this.onlyMine && mineInPhase.length ? mineInPhase
      : mineInPhase.length && builtinInPhase.length ? (mineFresh && Math.random() < USER_SCENE_SHARE ? mineInPhase : builtinInPhase)
      : [...builtinInPhase, ...mineInPhase]
    // a genre with no scenes at all in this phase (from either source) rides
    // the build on its break scenes, or the peak on its groove
    if (!pool.length) {
      const near = phase === 'build' ? 'break' : 'groove'
      pool = [...builtinIn(near), ...mineIn(near)]
    }
    if (!pool.length) return null
    const notRecent = (sc: Scene) => !this.recent.includes(sceneKey(sc))
    const otherFamily = (sc: Scene) => !!sc.shader || !this.recentFamilies.includes(familyOf(sc))
    const candidates =
      pool.filter(sc => notRecent(sc) && otherFamily(sc)).length ? pool.filter(sc => notRecent(sc) && otherFamily(sc))
      : pool.filter(notRecent).length ? pool.filter(notRecent)
      : pool.filter(sc => sceneKey(sc) !== this.recent[0]).length ? pool.filter(sc => sceneKey(sc) !== this.recent[0])
      : pool
    const times = (sc: Scene) => this.shown.get(sceneKey(sc)) ?? 0
    const least = Math.min(...candidates.map(times))
    const fresh = candidates.filter(sc => times(sc) === least)
    return fresh[Math.floor(Math.random() * fresh.length)]
  }
}

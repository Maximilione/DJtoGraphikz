export type AudioSource =
  | 'none' | 'bass' | 'mid' | 'high' | 'energy' | 'beat'
  | 'lfo-sine' | 'lfo-saw' | 'lfo-square'
export const AUDIO_SOURCES: AudioSource[] = [
  'none', 'bass', 'mid', 'high', 'energy', 'beat',
  'lfo-sine', 'lfo-saw', 'lfo-square',
]

export interface EffectParam {
  key: string      // uniform name (custom shaders) or engine param ('speed', 'reactivity')
  label: string
  min: number
  max: number
  default: number
  /**
   * Rate param: besides the plain `uniform float <key>`, the Engine integrates
   * the live value (after mapping and Intensity) into `uniform float <key>Clock`.
   * 'time' advances with uTime, 'beat' with uBeatClock, 'bass' with uBassTime
   * (only while the bass plays: motion the kick pushes, at a slope the param sets)
   * — see stepRateClock.
   */
  clock?: 'time' | 'beat' | 'bass'
  /**
   * Beats: the live value is taken only when uBeatClock crosses a multiple of this, and kept in between
   * (see holdParam). For a stride that is measured from the last hit. Needs `clock: 'beat'`.
   */
  hold?: number
  /** A selector, not an amount: the Intensity macro leaves it alone whatever its key weighs. */
  fixed?: boolean
  /** What a mapping of depth 1 adds, when it is not max - min: a slider made shorter keeps the saved mappings as they were. */
  depthSpan?: number
}

/** Uniform that carries the integral of a rate param */
export const clockUniform = (key: string): string => key + 'Clock'

/**
 * One frame of a rate clock: acc += (advance of the base clock) * value.
 * `dTime` / `dBeat` are this frame's advance of uTime / uBeatClock, so the
 * common Velocità slider, a beat roll rewinding and the output window's clock
 * corrections all carry over, and `<key>Clock` equals `uTime * <key>` (or
 * `uBeatClock * <key>`) for as long as the value does not move. When it does,
 * only the slope changes: no jump.
 * An effect's own `speed` already IS the slope of uTime, so its 'time' clock
 * is uTime counted from the effect's start, not its square.
 * Not wrapped: it starts at 0 with each effect instance and grows by
 * value * clock, so a shader may not rely on any period. Float32 on the GPU
 * resolves it to value * 1.2e-7, the same relative step uTime has after as
 * long on air (2.6% of a 60 fps frame step after 1 h, 15% after 6 h on one effect).
 */
export function stepRateClock(acc: number, def: EffectParam, value: number, dTime: number, dBeat: number, dBass = 0): number {
  if (def.clock === 'beat') return acc + dBeat * value
  if (def.clock === 'bass') return acc + dBass * value
  return acc + dTime * (def.key === 'speed' ? 1 : value)
}

/** The value a `hold` param is drawn with, and which stretch of `hold` beats it was taken in */
export interface Held { n: number; v: number }

/** The held value at this beat: the same object inside a stretch, the live value on entering another (a clock that leaps or goes back included) */
export function holdParam(prev: Held | undefined, beatClock: number, hold: number, live: number): Held {
  const n = Math.floor(beatClock / hold)
  return prev && prev.n === n ? prev : { n, v: live }
}

/**
 * What to add to the rate clock when a held value changes: stepRateClock gives the whole frame to the
 * new value, but the part before the beat belongs to the old one. Without it two windows that cross the
 * beat on different frames would integrate different roads.
 */
export function holdSplit(prev: Held, next: Held, beatClock: number, dBeat: number, hold: number): number {
  if (prev.n === next.n || !dBeat) return 0
  const edge = (dBeat > 0 ? next.n : next.n + 1) * hold
  return (edge - (beatClock - dBeat)) * (prev.v - next.v)
}

/** Live value + audio mapping for one param. depth -1..1 modulates over the full range. */
export interface ParamState {
  value: number
  source: AudioSource
  depth: number
  /** LFO sources only: beats per cycle (tempo-synced). Default 4 = one bar. */
  lfoRate?: number
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/**
 * `effectParams` out of a preset, a settings snapshot or the other window, as
 * a fresh copy the engine can read every frame without checking. A file
 * written by hand or by somebody else's tool carried a bucket that was a
 * string, an entry without `source`: effParamValue threw inside the frame,
 * both windows froze, and the snapshot — already persisted — froze them again
 * at every start. An entry without a finite value is dropped (the default
 * applies); a bad source, depth or lfoRate falls back, the value stays.
 */
export function sanitizeEffectParams(raw: unknown): Record<string, Record<string, ParamState>> {
  const out: Record<string, Record<string, ParamState>> = {}
  if (!isObj(raw)) return out
  for (const [fx, bucket] of Object.entries(raw)) {
    if (fx === '__proto__' || !isObj(bucket)) continue
    const b: Record<string, ParamState> = {}
    for (const [key, st] of Object.entries(bucket)) {
      if (key === '__proto__' || !isObj(st) || typeof st.value !== 'number' || !Number.isFinite(st.value)) continue
      const depth = typeof st.depth === 'number' && Number.isFinite(st.depth) ? Math.max(-1, Math.min(1, st.depth)) : 0.5
      b[key] = { value: st.value, source: AUDIO_SOURCES.includes(st.source as AudioSource) ? st.source as AudioSource : 'none', depth }
      if (typeof st.lfoRate === 'number' && Number.isFinite(st.lfoRate)) b[key].lfoRate = Math.max(0.25, Math.min(64, st.lfoRate))
    }
    out[fx] = b
  }
  return out
}

/**
 * The parts of a preset Engine.applyPreset reads as given: `post` a list (or
 * absent), three colour strings, `effectParams` an object (or absent). What is
 * inside effectParams is the sanitizer's job, not the validators'.
 * `colorsOptional` is for the look bank: a slot this check refuses is erased
 * by the next save, so a look without colours stays (applyPreset then keeps
 * the palette on screen) and only a wrong shape goes.
 */
export function presetShapeOk(p: unknown, colorsOptional = false): boolean {
  if (!isObj(p)) return false
  return (p.post == null || Array.isArray(p.post))
    && ((colorsOptional && p.colors == null)
      || (Array.isArray(p.colors) && p.colors.length >= 3 && p.colors.slice(0, 3).every(c => typeof c === 'string')))
    && (p.effectParams == null || isObj(p.effectParams))
}

// Engine-level params available on every effect without touching the shaders:
// speed drives a per-effect time accumulator, reactivity scales the audio uniforms.
export const COMMON_PARAMS: EffectParam[] = [
  { key: 'speed', label: 'Velocità', min: 0, max: 3, default: 1 },
  { key: 'reactivity', label: 'Reazione', min: 0, max: 2, default: 1 },
]

/**
 * Effects that run on the beat alone: no shader of theirs reads uTime and none
 * has a 'time' clock, so `speed` would move nothing. The panels do not list it;
 * a saved value stays where it is. `check-rateclock` derives the list again.
 */
export const NO_SPEED: ReadonlySet<string> = new Set([
  'spiral', 'pump', 'roll', 'spaceghost', 'opticon', 'chatter', 'airdancers',
  'mirrorball', 'twistcube', 'weldbots', 'crownsplash',
])

// Per-effect curated params. Key == GLSL uniform name in the effect's .frag.
// `clock` marks a rate: the shader reads `<key>Clock` instead of multiplying a
// running clock by `<key>`. An effect's own `speed` reaches its shader (plain
// and as speedClock) only when it carries `clock`; without it the Engine just
// uses it as the slope of uTime.
// Defaults reproduce each shader's original hardcoded look exactly.
export const EFFECT_PARAMS: Record<string, EffectParam[]> = {
  tunnel: [
    { key: 'sides', label: 'Lati', min: 3, max: 16, default: 6 },
    { key: 'ringdensity', label: 'Anelli', min: 4, max: 30, default: 12 },
    { key: 'twist', label: 'Torsione', min: 0, max: 1, default: 0.15, clock: 'time' },
  ],
  kaleidoscope: [
    { key: 'segments', label: 'Segmenti', min: 2, max: 16, default: 4 },
    { key: 'zoom', label: 'Zoom', min: 1, max: 8, default: 3 },
    { key: 'detail', label: 'Dettaglio', min: 2, max: 20, default: 8 },
  ],
  warp: [
    { key: 'zoom', label: 'Zoom', min: 0.4, max: 3, default: 1 },
    { key: 'warpamt', label: 'Distorsione', min: 0, max: 8, default: 4 },
    { key: 'linefreq', label: 'Linee', min: 5, max: 40, default: 20 },
  ],
  plasma: [
    { key: 'zoom', label: 'Zoom', min: 0.3, max: 3, default: 1 },
    { key: 'ringfreq', label: 'Anelli', min: 5, max: 60, default: 30 },
  ],
  matrix: [
    { key: 'cols', label: 'Colonne', min: 10, max: 80, default: 40 },
    { key: 'fallspeed', label: 'Caduta', min: 0.5, max: 8, default: 2, clock: 'time' },
    { key: 'trailfade', label: 'Scia', min: 0.5, max: 6, default: 2 },
  ],
  voronoi: [
    { key: 'cells', label: 'Celle', min: 2, max: 12, default: 4 },
    { key: 'edgewidth', label: 'Bordo', min: 0.01, max: 0.3, default: 0.08 },
  ],
  sacred: [
    { key: 'zoom', label: 'Zoom', min: 1, max: 5, default: 2.5 },
    { key: 'radius', label: 'Raggio', min: 0.3, max: 0.9, default: 0.5 },
    { key: 'ringfreq', label: 'Anelli', min: 5, max: 40, default: 20 },
  ],
  fractal: [
    { key: 'iterations', label: 'Iterazioni', min: 10, max: 80, default: 40 },
    { key: 'zoom', label: 'Zoom', min: 0.5, max: 3, default: 1.5 },
    { key: 'morph', label: 'Muta', min: 0, max: 0.4, default: 0.15 },
  ],
  particles: [
    { key: 'count', label: 'Quantità', min: 5, max: 40, default: 20 },
    { key: 'size', label: 'Dimensione', min: 0.002, max: 0.03, default: 0.008 },
    { key: 'spread', label: 'Diffusione', min: 0.3, max: 1.2, default: 0.6 },
  ],
  starfield: [
    { key: 'tile', label: 'Scala', min: 4, max: 25, default: 10 },
    { key: 'density', label: 'Densità', min: 0.05, max: 0.6, default: 0.3 },
  ],
  metaballs: [
    { key: 'count', label: 'Quantità', min: 3, max: 12, default: 8 },
    { key: 'size', label: 'Dimensione', min: 0.02, max: 0.15, default: 0.06 },
    { key: 'threshold', label: 'Soglia', min: 0.4, max: 2.5, default: 1 },
  ],
  mandala: [
    { key: 'symmetry', label: 'Simmetria', min: 3, max: 16, default: 6 },
    { key: 'ringfreq', label: 'Anelli', min: 5, max: 40, default: 20 },
  ],
  grid: [
    { key: 'density', label: 'Densità', min: 0.3, max: 3, default: 1 },
    { key: 'fogamt', label: 'Nebbia', min: 0.03, max: 0.5, default: 0.15 },
    { key: 'wavefreq', label: 'Onde', min: 0.5, max: 6, default: 2 },
  ],
  waves: [
    { key: 'count', label: 'Quantità', min: 4, max: 40, default: 20 },
    { key: 'amp', label: 'Altezza', min: 0.01, max: 0.12, default: 0.03 },
    { key: 'freq', label: 'Frequenza', min: 1, max: 10, default: 3 },
  ],
  lissajous: [
    { key: 'freqa', label: 'Freq A', min: 1, max: 8, default: 2 },
    { key: 'freqb', label: 'Freq B', min: 1, max: 8, default: 3 },
    { key: 'size', label: 'Dimensione', min: 0.15, max: 0.6, default: 0.35 },
  ],
  fluid: [
    { key: 'zoom', label: 'Zoom', min: 0.5, max: 5, default: 2 },
    { key: 'swirl', label: 'Vortice', min: 0, max: 3, default: 1 },
  ],
  glitch: [
    { key: 'blocks', label: 'Blocchi', min: 4, max: 40, default: 10 },
    { key: 'intensity', label: 'Intensità', min: 0, max: 3, default: 1 },
    { key: 'fps', label: 'Singhiozzo', min: 2, max: 30, default: 15 },
  ],
  rings: [
    { key: 'ringcount', label: 'Quantità', min: 3, max: 16, default: 8 },
    { key: 'spacing', label: 'Passo', min: 0.03, max: 0.2, default: 0.08 },
    { key: 'gapfreq', label: 'Spazi', min: 0, max: 8, default: 3 },
  ],
  fire: [
    { key: 'falloff', label: 'Sfumatura', min: 0.4, max: 1.5, default: 0.8 },
    { key: 'turbulence', label: 'Turbolenza', min: 0, max: 1.5, default: 0.5 },
    { key: 'sparks', label: 'Scintille', min: 0, max: 16, default: 8 },
  ],
  hexagons: [
    { key: 'zoom', label: 'Zoom', min: 2, max: 12, default: 5 },
    { key: 'wavefreq', label: 'Onde', min: 1, max: 15, default: 5 },
  ],
  lasers: [
    { key: 'beams', label: 'Raggi', min: 2, max: 12, default: 6 },
    { key: 'spread', label: 'Diffusione', min: 0.2, max: 1.5, default: 0.8 },
    { key: 'sweep', label: 'Spazzata', min: 0, max: 2, default: 0.8, clock: 'time' },
  ],
  strobegrid: [
    { key: 'cells', label: 'Celle', min: 4, max: 32, default: 12 },
    { key: 'litratio', label: 'Accese', min: 0.05, max: 0.8, default: 0.3 },
    { key: 'chaos', label: 'Caos', min: 0, max: 1, default: 0.5 },
  ],
  vortex: [
    { key: 'arms', label: 'Braccia', min: 1, max: 8, default: 3 },
    { key: 'twist', label: 'Torsione', min: 0, max: 3, default: 1.2 },
    { key: 'pull', label: 'Attrazione', min: 0, max: 2, default: 0.8, clock: 'time' },
  ],
  terrain: [
    { key: 'ridges', label: 'Creste', min: 4, max: 24, default: 10 },
    { key: 'horizon', label: 'Orizzonte', min: 0.25, max: 0.75, default: 0.45 },
    { key: 'glowamt', label: 'Bagliore', min: 0, max: 2, default: 1 },
  ],
  orbits: [
    { key: 'bodies', label: 'Corpi', min: 2, max: 16, default: 7 },
    { key: 'orbitr', label: 'Raggio', min: 0.2, max: 1, default: 0.55 },
    { key: 'trail', label: 'Scia', min: 0, max: 1, default: 0.5 },
  ],
  shatter: [
    { key: 'shards', label: 'Schegge', min: 4, max: 30, default: 14 },
    { key: 'burst', label: 'Scoppio', min: 0, max: 2, default: 1 },
    { key: 'edgeglow', label: 'Bordi', min: 0, max: 2, default: 0.8 },
  ],
  moire: [
    { key: 'density', label: 'Densità', min: 10, max: 120, default: 50 },
    { key: 'moireoff', label: 'Sposta', min: 0.01, max: 0.5, default: 0.12 },
    { key: 'rotspeed', label: 'Rotazione', min: 0, max: 2, default: 0.4, clock: 'time' },
  ],
  pulsecity: [
    { key: 'columns', label: 'Torri', min: 6, max: 48, default: 20 },
    { key: 'gapw', label: 'Spazio', min: 0.02, max: 0.5, default: 0.15 },
    { key: 'punch', label: 'Colpo', min: 0, max: 2, default: 1 },
  ],
  neonpoly: [
    { key: 'sides', label: 'Lati', min: 3, max: 9, default: 5 },
    { key: 'layers', label: 'Strati', min: 1, max: 8, default: 5 },
    { key: 'thickness', label: 'Larghezza', min: 0.2, max: 3, default: 1 },
  ],
  inkflow: [
    { key: 'inkscale', label: 'Scala', min: 1, max: 6, default: 2.5 },
    { key: 'flowspd', label: 'Flusso', min: 0, max: 2, default: 0.6, clock: 'time' },
    { key: 'inkcontrast', label: 'Contrasto', min: 0.5, max: 2.5, default: 1.2 },
  ],
  raymarch: [
    { key: 'repscale', label: 'Densità', min: 0.5, max: 4, default: 2 },
    { key: 'glowk', label: 'Bagliore', min: 0, max: 2, default: 1 },
    { key: 'camfov', label: 'FOV', min: 0.6, max: 1.6, default: 1 },
  ],
  ps2towers: [
    { key: 'towers', label: 'Torri', min: 8, max: 48, default: 28 },
    { key: 'foglevel', label: 'Nebbia', min: 0, max: 2, default: 1 },
    { key: 'orbit', label: 'Orbita', min: 0, max: 2, default: 0.8 },
  ],
  snowride: [
    { key: 'pistewidth', label: 'Pista', min: 0.4, max: 2, default: 1 },
    { key: 'curviness', label: 'Curva', min: 0, max: 2, default: 0.9 },
    { key: 'gates', label: 'Porte', min: 0, max: 11, default: 6 },
  ],
  ripples: [
    { key: 'spreadv', label: 'Diffusione', min: 0.5, max: 3, default: 1.5 },
    { key: 'heightk', label: 'Altezza', min: 0.2, max: 2.5, default: 1 },
    { key: 'sheen', label: 'Lucentezza', min: 0, max: 2, default: 1 },
  ],
  dna: [
    { key: 'coils', label: 'Spire', min: 3, max: 16, default: 8 },
    { key: 'amp', label: 'Larghezza', min: 0.05, max: 0.3, default: 0.12 },
  ],
  spectrum: [
    { key: 'bars', label: 'Barre', min: 8, max: 96, default: 40 },
    { key: 'mirror', label: 'Specchio', min: 0, max: 1, default: 1 },
    { key: 'scope', label: 'Traccia', min: 0, max: 1.5, default: 0.7 },
  ],
  truchet: [
    { key: 'tiles', label: 'Piastrelle', min: 3, max: 24, default: 9 },
    { key: 'thickness', label: 'Larghezza', min: 0.3, max: 2.5, default: 1 },
    { key: 'flip', label: 'Ribalta', min: 0, max: 2, default: 0.5 },
  ],
  caustics: [
    { key: 'causticscale', label: 'Scala', min: 0.6, max: 5, default: 1.5 },
    { key: 'sharpness', label: 'Nitidezza', min: 0, max: 1, default: 0.7 },
    { key: 'depthk', label: 'Profondità', min: 0, max: 2, default: 1 },
  ],
  quasicrystal: [
    { key: 'waves', label: 'Onde', min: 3, max: 12, default: 7 },
    { key: 'qfreq', label: 'Freq', min: 8, max: 120, default: 45 },
    { key: 'contrast', label: 'Contrasto', min: 0, max: 1, default: 0.35 },
  ],
  gyroid: [
    { key: 'cells', label: 'Celle', min: 0.5, max: 4, default: 2.2 },
    { key: 'shell', label: 'Spessore', min: 0, max: 1.5, default: 0.45 },
    { key: 'travel', label: 'Avanzata', min: 0, max: 2, default: 0.8, clock: 'time' },
  ],
  stringart: [
    { key: 'nodes', label: 'Nodi', min: 12, max: 120, default: 72 },
    { key: 'multiplier', label: 'Tabellina', min: 2, max: 12, default: 2.4 },
    { key: 'linew', label: 'Larghezza', min: 0.3, max: 3, default: 1 },
  ],
  ascii: [
    { key: 'cellsize', label: 'Cella', min: 4, max: 32, default: 12 },
    { key: 'levels', label: 'Livelli', min: 2, max: 6, default: 5 },
    { key: 'sourcezoom', label: 'Zoom', min: 0.3, max: 2.5, default: 1 },
  ],
  smoke: [
    { key: 'rise', label: 'Salita', min: 0, max: 2, default: 1 },
    { key: 'swirl', label: 'Vortice', min: 0, max: 3, default: 1.2 },
    { key: 'dissipate', label: 'Dissolvenza', min: 0, max: 1, default: 0.3 },
  ],
  // --- Tekno: scuri, monocromi, guidati dal kick
  flash: [
    { key: 'decay', label: 'Coda', min: 0.5, max: 8, default: 3 },
    { key: 'scan', label: 'Scansione', min: 0, max: 1, default: 0.4 },
    { key: 'tint', label: 'Tinta', min: 0, max: 1, default: 0.3 },
  ],
  halftone: [
    { key: 'dots', label: 'Punti', min: 20, max: 120, default: 60 },
    { key: 'contrast', label: 'Contrasto', min: 0.5, max: 3, default: 1.6 },
    { key: 'drift', label: 'Deriva', min: 0, max: 2, default: 0.6, clock: 'time' },
  ],
  spiral: [
    { key: 'arms', label: 'Bracci', min: 1, max: 8, default: 2 },
    { key: 'twist', label: 'Torsione', min: 3, max: 14, default: 8 },
    { key: 'pulse', label: 'Pulsazione', min: 0, max: 1, default: 0.5 },
  ],
  warehouse: [
    { key: 'pillars', label: 'Pilastri', min: 0.5, max: 4, default: 2 },
    { key: 'fog', label: 'Nebbia', min: 0, max: 2, default: 1 },
    { key: 'flicker', label: 'Sfarfallio', min: 0, max: 1, default: 0.6 },
  ],
  impact: [
    { key: 'rings', label: 'Onde', min: 1, max: 8, default: 3 },
    { key: 'width', label: 'Spessore', min: 0.5, max: 3, default: 1 },
    { key: 'fade', label: 'Dissolvenza', min: 0.2, max: 2, default: 1 },
  ],
  barcode: [
    { key: 'bars', label: 'Barre', min: 10, max: 120, default: 48 },
    { key: 'gap', label: 'Vuoti', min: 0, max: 0.9, default: 0.45 },
    { key: 'jitter', label: 'Strappo', min: 0, max: 2, default: 0.8, clock: 'time' },
  ],
  static: [
    { key: 'grain', label: 'Grana', min: 1, max: 8, default: 3 },
    { key: 'roll', label: 'Scorrimento', min: 0, max: 2, default: 0.8, clock: 'time' },
    { key: 'bands', label: 'Bande', min: 0, max: 1, default: 0.5 },
  ],
  cage: [
    { key: 'size', label: 'Dimensione', min: 0.5, max: 2, default: 1 },
    { key: 'thickness', label: 'Spessore', min: 0.5, max: 4, default: 1.5 },
    { key: 'spin', label: 'Rotazione', min: 0, max: 2, default: 0.8, clock: 'beat' },
  ],
  downpour: [
    { key: 'density', label: 'Densità', min: 10, max: 120, default: 60 },
    { key: 'streak', label: 'Scia', min: 0.05, max: 0.5, default: 0.2 },
    { key: 'wind', label: 'Vento', min: -1, max: 1, default: 0.15, clock: 'time' },
  ],
  cracks: [
    { key: 'cells', label: 'Lastre', min: 3, max: 20, default: 8 },
    { key: 'width', label: 'Spessore', min: 0.2, max: 3, default: 1 },
    { key: 'glow', label: 'Bagliore', min: 0, max: 2, default: 1 },
  ],
  tribal: [
    { key: 'blades', label: 'Tomoe', min: 3, max: 16, default: 3 },
    { key: 'spikes', label: 'Punte', min: 0, max: 1, default: 0.6 },
    { key: 'turn', label: 'Rotazione', min: 0, max: 2, default: 0.5, clock: 'time' },
  ],
  chevrons: [
    { key: 'lanes', label: 'Corsie', min: 1, max: 12, default: 5 },
    { key: 'thickness', label: 'Spessore', min: 0.1, max: 0.95, default: 0.5 },
    { key: 'drift', label: 'Deriva', min: 0, max: 3, default: 1, clock: 'time' },
  ],
  eclipse: [
    { key: 'radius', label: 'Raggio', min: 0.1, max: 0.5, default: 0.28 },
    { key: 'corona', label: 'Corona', min: 0.2, max: 2, default: 1 },
    { key: 'wobble', label: 'Oscillazione', min: 0, max: 1, default: 0.4 },
  ],
  blinds: [
    { key: 'slats', label: 'Lamelle', min: 4, max: 40, default: 14 },
    { key: 'open', label: 'Apertura', min: 0.05, max: 1, default: 0.5 },
    { key: 'tilt', label: 'Inclinazione', min: 0, max: 1, default: 0.2 },
  ],
  // --- Bounce techno: palle, pompa, rullo
  bounceball: [
    { key: 'balls', label: 'Palle', min: 1, max: 8, default: 3 },
    { key: 'bounce', label: 'Salto', min: 0.3, max: 1.5, default: 1 },
    { key: 'squash', label: 'Schiaccia', min: 0, max: 1, default: 0.6 },
  ],
  pump: [
    { key: 'rings', label: 'Anelli', min: 2, max: 12, default: 6 },
    { key: 'pump', label: 'Pompa', min: 0, max: 1, default: 0.7 },
    { key: 'spin', label: 'Rotazione', min: 0, max: 2, default: 0.5 },
  ],
  roll: [
    { key: 'lanes', label: 'Corsie', min: 2, max: 12, default: 6 },
    { key: 'pump', label: 'Pompa', min: 0, max: 1, default: 0.7 },
    { key: 'drift', label: 'Scorrimento', min: 0, max: 3, default: 1, clock: 'beat' },
  ],
  spaceghost: [
    { key: 'folds', label: 'Pieghe', min: 2, max: 6, default: 4 },
    { key: 'glow', label: 'Bagliore', min: 20, max: 60, default: 34 },
    { key: 'drift', label: 'Deriva', min: 0, max: 2, default: 1, clock: 'beat' },
  ],
  cathedral: [
    { key: 'density', label: 'Nebbia', min: 0.3, max: 2, default: 1 },
    { key: 'rays', label: 'Raggi', min: 0.3, max: 2.5, default: 1 },
    { key: 'sway', label: 'Oscillazione', min: 0, max: 2, default: 1 },
  ],
  chrome: [
    { key: 'blobs', label: 'Gocce', min: 2, max: 6, default: 4 },
    { key: 'morph', label: 'Deformazione', min: 0, max: 2, default: 1 },
    { key: 'shine', label: 'Lucentezza', min: 0.4, max: 1.6, default: 1 },
  ],
  mandelbulb: [
    { key: 'power', label: 'Potenza', min: 3, max: 10, default: 8 },
    { key: 'zoom', label: 'Zoom', min: 0.6, max: 2, default: 1 },
    { key: 'glow', label: 'Alone', min: 0.3, max: 2, default: 1 },
  ],
  storm: [
    { key: 'bolts', label: 'Fulmini', min: 1, max: 4, default: 2 },
    { key: 'branches', label: 'Ramificazioni', min: 0, max: 2, default: 1 },
    { key: 'fog', label: 'Nuvole', min: 0.3, max: 2, default: 1 },
  ],
  ribbons: [
    { key: 'count', label: 'Nastri', min: 3, max: 14, default: 8 },
    { key: 'curl', label: 'Avvolgimento', min: 0, max: 2, default: 1 },
    { key: 'twist', label: 'Torsione', min: 0, max: 2, default: 1 },
  ],
  beamfield: [
    { key: 'beams', label: 'Fasci', min: 4, max: 12, default: 8 },
    { key: 'scan', label: 'Scansione', min: 0, max: 2, default: 1, clock: 'beat' },
    { key: 'haze', label: 'Nebbia', min: 0.3, max: 2, default: 1 },
  ],
  android: [
    { key: 'dissolve', label: 'Dissolvenza', min: 0, max: 1, default: 0.35 },
    { key: 'panels', label: 'Pannelli', min: 0.5, max: 4, default: 2 },
    { key: 'glow', label: 'Bagliore', min: 0, max: 2, default: 1 },
  ],
  faces: [
    { key: 'faces', label: 'Volti', min: 5, max: 14, default: 6 },
    { key: 'spin', label: 'Rotazione', min: 0, max: 3, default: 1 },
    { key: 'glow', label: 'Bagliore', min: 0, max: 2, default: 1 },
  ],
  monolith: [
    { key: 'pulse', label: 'Pulsazione', min: 0, max: 2, default: 1 },
    { key: 'haze', label: 'Nebbia', min: 0.3, max: 2, default: 1 },
    { key: 'width', label: 'Fessura', min: 0.4, max: 2, default: 1 },
  ],
  truss: [
    { key: 'strobe', label: 'Strobo', min: 0, max: 2, default: 1 },
    { key: 'fixtures', label: 'Fari', min: 3, max: 12, default: 6 },
    { key: 'spin', label: 'Rotazione', min: 0, max: 2, default: 0.6 },
  ],
  hypercube: [
    { key: 'rotspeed', label: 'Rotazione', min: 0.05, max: 4, default: 1, clock: 'time' },
    { key: 'glow', label: 'Bagliore', min: 0.1, max: 3, default: 1 },
    { key: 'scale', label: 'Scala', min: 0.3, max: 2.5, default: 1 },
  ],
  vaultdoor: [
    { key: 'apertura', label: 'Apertura', min: 0.1, max: 1.0, default: 0.35 },
    { key: 'rings', label: 'Anelli', min: 3, max: 9, default: 6 },
    { key: 'glow', label: 'Bagliore', min: 0, max: 2, default: 1 },
  ],
  pistons: [
    // rams: speed picks 1/4, 1/2, 3/4 (default), 1 or 3/2 slams per beat; `clock` only so the plain value reaches the shader
    { key: 'speed', label: 'Velocità', min: 0.5, max: 3, default: 1.5, clock: 'time' },
    { key: 'haze', label: 'Nebbia', min: 0.3, max: 2, default: 1 },
    { key: 'stagger', label: 'Sfasamento', min: 0, max: 2, default: 1 },
  ],
  datacenter: [
    { key: 'speed', label: 'Velocità', min: 0.3, max: 2.5, default: 1 },
    { key: 'alarm', label: 'Allarme', min: 0, max: 2, default: 1 },
    { key: 'density', label: 'Densità', min: 0.6, max: 1.8, default: 1 },
  ],
  chainfence: [
    { key: 'rotSpeed', label: 'Rotazione', min: 0, max: 2, default: 0.6, clock: 'time' },
    { key: 'beamIntensity', label: 'Fasci', min: 0.3, max: 2.5, default: 1 },
    { key: 'haze', label: 'Polvere', min: 0.3, max: 2, default: 1 },
  ],
  turbine: [
    // 'time' on an own speed: the shader wants the plain value (blur width)
    { key: 'speed', label: 'Velocità', min: 0.1, max: 3, default: 1.1, clock: 'time' },
    { key: 'strobe', label: 'Strobo', min: 0, max: 2, default: 1 },
    { key: 'blades', label: 'Pale', min: 3, max: 8, default: 5 },
  ],
  reactor: [
    { key: 'speed', label: 'Propagazione', min: 0.2, max: 3, default: 1 },
    { key: 'rings', label: 'Anelli', min: 3, max: 8, default: 5 },
    { key: 'glow', label: 'Bagliore', min: 0.3, max: 2, default: 1 },
  ],
  pipes: [
    { key: 'speed', label: 'Crescita', min: 0.1, max: 3, default: 1.1 },
    { key: 'density', label: 'Tubi', min: 0.3, max: 2, default: 1 },
    { key: 'glow', label: 'Lucido', min: 0.3, max: 2, default: 1 },
  ],
  isoblocks: [
    { key: 'size', label: 'Cubi', min: 4, max: 16, default: 9 },
    { key: 'height', label: 'Altezza', min: 0, max: 3, default: 1.5 },
    { key: 'wavespeed', label: 'Onda', min: 0.3, max: 2, default: 1 },
    { key: 'edge', label: 'Bordi', min: 0.2, max: 3, default: 1 },
  ],
  vegabulge: [
    { key: 'cells', label: 'Celle', min: 4, max: 40, default: 12 },
    { key: 'bulge', label: 'Gonfiore', min: 0, max: 1.5, default: 0.9 },
    { key: 'lenses', label: 'Lenti', min: 1, max: 3, default: 2 },
    { key: 'mode', label: 'Motivo', min: 0, max: 3, default: 0 },
  ],
  isocontour: [
    { key: 'density', label: 'Linee', min: 6, max: 40, default: 18 },
    { key: 'shapes', label: 'Forme', min: 2, max: 4, default: 3 },
    { key: 'morph', label: 'Spigoli', min: 0, max: 1, default: 0.7 },
    { key: 'pace', label: 'Andatura', min: 0, max: 2, default: 1, clock: 'bass' },
  ],
  mycelium: [
    { key: 'density', label: 'Densità', min: 1.5, max: 6, default: 3 },
    { key: 'pulse', label: 'Impulsi', min: 0, max: 2, default: 1 },
    { key: 'glow', label: 'Bagliore', min: 0, max: 2, default: 1 },
    { key: 'grow', label: 'Crescita', min: 0, max: 2, default: 1, clock: 'time' },
  ],
  medusae: [
    { key: 'count', label: 'Meduse', min: 0.2, max: 1, default: 0.55 },
    { key: 'tentacles', label: 'Tentacoli', min: 0.5, max: 2, default: 1 },
    { key: 'drift', label: 'Corrente', min: 0, max: 2, default: 1, clock: 'time' },
    { key: 'glow', label: 'Bagliore', min: 0, max: 2, default: 1 },
  ],
  agate: [
    { key: 'bands', label: 'Bande', min: 4, max: 18, default: 9 },
    { key: 'warp', label: 'Torsione', min: 0, max: 2, default: 1 },
    { key: 'gloss', label: 'Lucentezza', min: 0, max: 2, default: 1 },
    { key: 'flow', label: 'Flusso', min: 0, max: 2, default: 1, clock: 'time' },
  ],
  macromosh: [
    { key: 'block', label: 'Blocco', min: 8, max: 48, default: 20 },
    { key: 'drift', label: 'Deriva', min: 0, max: 2, default: 1 },
    { key: 'bleed', label: 'Sbavatura', min: 0, max: 1, default: 0.5 },
    { key: 'scene', label: 'Immagine', min: 0, max: 2, default: 0 },
  ],
  pixelsort: [
    { key: 'threshold', label: 'Soglia', min: 0.1, max: 0.9, default: 0.45 },
    { key: 'streak', label: 'Colata', min: 0.05, max: 0.8, default: 0.35 },
    { key: 'dir', label: 'Direzione', min: 0, max: 2, default: 2 },
    { key: 'steps', label: 'Gradini', min: 3, max: 24, default: 10 },
  ],
  typeslam: [
    { key: 'words', label: 'Parole', min: 0, max: 3, default: 0 },
    { key: 'change', label: 'Cambio', min: 1, max: 16, default: 4 },
    { key: 'gap', label: 'Fessura', min: 0, max: 0.4, default: 0.08 },
    { key: 'scheme', label: 'Schema', min: 0, max: 2, default: 0 },
  ],
  ringworld: [
    { key: 'pace', label: 'Andatura', min: 0, max: 3, default: 1, clock: 'time' },
    { key: 'density', label: 'Città', min: 0.2, max: 1, default: 0.6 },
    { key: 'sun', label: 'Sole', min: 0, max: 2, default: 1 },
    { key: 'radius', label: 'Raggio', min: 0.5, max: 2, default: 1 },
  ],
  singularity: [
    { key: 'mass', label: 'Massa', min: 0.5, max: 2, default: 1 },
    { key: 'disk', label: 'Disco', min: 0, max: 2, default: 1 },
    { key: 'tilt', label: 'Inclinazione', min: 0, max: 1, default: 0.3 },
    { key: 'swirl', label: 'Rotazione', min: 0, max: 3, default: 1, clock: 'time' },
  ],
  aurora: [
    { key: 'curtains', label: 'Tende', min: 0.4, max: 2, default: 1 },
    { key: 'height', label: 'Altezza', min: 0.5, max: 2, default: 1 },
    { key: 'flow', label: 'Flusso', min: 0, max: 3, default: 1, clock: 'time' },
    { key: 'shimmer', label: 'Raggi', min: 0, max: 2, default: 1 },
  ],
  armillary: [
    { key: 'rings', label: 'Anelli', min: 2, max: 6, default: 5 },
    { key: 'spin', label: 'Rotazione', min: 0, max: 2, default: 0.6, clock: 'time' },
    { key: 'snap', label: 'Scatto', min: 0, max: 1, default: 1 },
    { key: 'core', label: 'Nucleo', min: 0, max: 2, default: 1 },
  ],
  telemetry: [
    { key: 'detail', label: 'Dettaglio', min: 0.3, max: 1, default: 0.8 },
    { key: 'sweep', label: 'Radar', min: 0, max: 3, default: 1, clock: 'beat' },
    { key: 'glitch', label: 'Glitch', min: 0, max: 1, default: 0.5 },
    { key: 'land', label: 'Globo', min: 0, max: 1, default: 0.5 },
  ],
  aegis: [
    { key: 'cells', label: 'Celle', min: 4, max: 16, default: 9 },
    { key: 'impacts', label: 'Impatti', min: 0, max: 2, default: 1 },
    { key: 'beam', label: 'Fascio', min: 0, max: 2, default: 1 },
    { key: 'orbit', label: 'Orbita', min: 0, max: 2, default: 0.5, clock: 'time' },
  ],
  titanhand: [
    { key: 'tempo', label: 'Ritmo', min: 0.25, max: 2, default: 1, clock: 'beat' },
    { key: 'crew', label: 'Eroi', min: 1, max: 3, default: 3 },
    { key: 'pyro', label: 'Pirotecnica', min: 0, max: 2, default: 1 },
    { key: 'tape', label: 'Nastro VHS', min: 0, max: 1, default: 0 },
  ],
  kaijustomp: [
    { key: 'pace', label: 'Andatura', min: 0.3, max: 3, default: 1, clock: 'beat', hold: 4 },
    { key: 'pyro', label: 'Pirotecnica', min: 0, max: 2, default: 1 },
    { key: 'haze', label: 'Fumo', min: 0, max: 2, default: 1 },
    { key: 'tape', label: 'Nastro VHS', min: 0, max: 1, default: 0 },
  ],
  robokaiju: [
    { key: 'pace', label: 'Ritmo', min: 0.5, max: 2, default: 1, clock: 'beat' },
    { key: 'pyro', label: 'Pirotecnica', min: 0, max: 2, default: 1 },
    { key: 'haze', label: 'Fumo', min: 0, max: 2, default: 1 },
    { key: 'tape', label: 'Nastro VHS', min: 0, max: 1, default: 0 },
  ],
  escher: [
    { key: 'complexity', label: 'Labirinto', min: 0.2, max: 1, default: 0.6 },
    { key: 'edge', label: 'Spigoli', min: 0, max: 2, default: 1 },
    { key: 'spin', label: 'Rotazione', min: 0, max: 2, default: 0.5, clock: 'time' },
    { key: 'snap', label: 'Scatto', min: 0, max: 1, default: 1 },
  ],
  plasmaglobe: [
    { key: 'filaments', label: 'Filamenti', min: 4, max: 14, default: 9 },
    { key: 'chaos', label: 'Caos', min: 0, max: 1.5, default: 0.8 },
    { key: 'globe', label: 'Sfera', min: 0.25, max: 0.48, default: 0.38 },
    { key: 'discharge', label: 'Scarica', min: 0, max: 1.5, default: 1 },
  ],
  kickworks: [
    { key: 'density', label: 'Scintille', min: 24, max: 64, default: 40 },
    { key: 'gravity', label: 'Gravità', min: 0, max: 1.5, default: 0.6 },
    { key: 'burst', label: 'Tipo', min: 0, max: 4, default: 0, fixed: true },
    { key: 'trail', label: 'Scia', min: 0.2, max: 1.5, default: 0.7 },
  ],
  eyewall: [
    { key: 'eyes', label: 'Occhi', min: 3, max: 60, default: 12 },
    { key: 'unison', label: 'Unisono', min: 0, max: 1, default: 0.8 },
    { key: 'nerve', label: 'Nervi', min: 0, max: 2, default: 0.8 },
    { key: 'dive', label: 'Tuffo', min: 0, max: 1, default: 1 },
  ],
  airdancers: [
    { key: 'dancers', label: 'Ballerini', min: 1, max: 7, default: 5 },
    { key: 'flail', label: 'Sbandata', min: 0, max: 2, default: 1 },
    { key: 'canon', label: 'Canone', min: 0, max: 1, default: 0.5 },
    { key: 'blast', label: 'Soffio', min: 0, max: 2, default: 1 },
  ],
  chatter: [
    { key: 'ranks', label: 'File', min: 1, max: 8, default: 3 },
    { key: 'bite', label: 'Morso', min: 0, max: 2, default: 1 },
    { key: 'swing', label: 'Onda', min: 0, max: 1, default: 0.5 },
    { key: 'giant', label: 'Gigante', min: 0, max: 1, default: 0.6 },
  ],
  opticon: [
    { key: 'plate', label: 'Tavola', min: 0, max: 4, default: 0 },
    { key: 'grain', label: 'Grana', min: 4, max: 40, default: 16 },
    { key: 'drive', label: 'Spinta', min: 0, max: 2, default: 1 },
    { key: 'honest', label: 'Moto reale', min: 0, max: 1, default: 0 },
  ],
  jackpot: [
    { key: 'reels', label: 'Rulli', min: 3, max: 5, default: 3 },
    { key: 'luck', label: 'Fortuna', min: 0, max: 1, default: 0.25 },
    { key: 'tease', label: 'Suspense', min: 0, max: 1, default: 0.6 },
    { key: 'payout', label: 'Vincita', min: 0, max: 2, default: 1 },
  ],
  pendulums: [
    { key: 'bobs', label: 'Pendoli', min: 3, max: 21, default: 15 },
    { key: 'amp', label: 'Ampiezza', min: 0, max: 1, default: 0.6 },
    { key: 'trail', label: 'Scia', min: 0, max: 1, default: 0.6 },
    { key: 'swing', label: 'Passo', min: 0, max: 3, default: 1, clock: 'beat' },
  ],
  soundwall: [
    { key: 'stacks', label: 'Piani', min: 2, max: 6, default: 3 },
    { key: 'punch', label: 'Escursione', min: 0, max: 2, default: 1 },
    { key: 'chase', label: 'Sequenza', min: 0, max: 1, default: 0.4 },
  ],
  luckycats: [
    { key: 'cats', label: 'Gatti', min: 1, max: 7, default: 3 },
    { key: 'wave', label: 'Saluto', min: 0, max: 2, default: 1 },
    { key: 'canon', label: 'Canone', min: 0, max: 1, default: 0.5 },
    { key: 'flicker', label: 'Sfarfallio', min: 0, max: 1, default: 0.3 },
  ],
  mirrorball: [
    { key: 'facets', label: 'Specchi', min: 8, max: 40, default: 26 },
    { key: 'spots', label: 'Fari', min: 1, max: 3, default: 3 },
    { key: 'dots', label: 'Riflessi', min: 0, max: 2, default: 1 },
    { key: 'spin', label: 'Rotazione', min: 0, max: 3, default: 1, clock: 'beat' },
  ],
  twistcube: [
    { key: 'moves', label: 'Mosse', min: 0.25, max: 2, default: 1, clock: 'beat' },
    { key: 'tumble', label: 'Rotazione', min: 0, max: 3, default: 1, clock: 'beat' },
    { key: 'burst', label: 'Esplosione', min: 0, max: 1.5, default: 0.6 },
    { key: 'stickers', label: 'Luce', min: 0, max: 2, default: 1 },
  ],
  // hold, flaps, niches, loops: whole counts that redraw the picture when they
  // change, named to stay out of INTENSITY_WEIGHTS (bars, cols, cells, coils)
  rollingmill: [
    { key: 'gap', label: 'Apertura', min: 0, max: 1, default: 0.3 },
    { key: 'heat', label: 'Calore', min: 0.5, max: 1.6, default: 1 },
    { key: 'wave', label: 'Ondulazione', min: 0, max: 2, default: 1 },
    { key: 'steam', label: 'Vapore', min: 0, max: 2, default: 1 },
  ],
  ladle: [
    { key: 'tilt', label: 'Inclinazione', min: 0, max: 1.4, default: 1 },
    { key: 'flow', label: 'Portata', min: 0.3, max: 2, default: 1 },
    { key: 'sparks', label: 'Scintille', min: 0, max: 2, default: 1 },
    { key: 'heat', label: 'Calore', min: 0, max: 2, default: 1 },
  ],
  gearworks: [
    { key: 'teeth', label: 'Denti', min: 12, max: 36, default: 18 },
    { key: 'depth', label: 'Profondità', min: 0.3, max: 2, default: 1 },
    { key: 'backlight', label: 'Controluce', min: 0.3, max: 1.8, default: 1 },
    { key: 'recoil', label: 'Rinculo', min: 0, max: 2, default: 1 },
  ],
  weldbots: [
    { key: 'choreo', label: 'Coreografia', min: 0, max: 3, default: 0 },
    { key: 'canon', label: 'Sfasamento', min: 0, max: 1, default: 0.5 },
    { key: 'sparks', label: 'Scintille', min: 0, max: 2, default: 1 },
    { key: 'smoke', label: 'Fumo', min: 0, max: 2, default: 1 },
  ],
  panopticon: [
    { key: 'niches', label: 'Celle', min: 20, max: 40, default: 28 },
    { key: 'beam', label: 'Faro', min: 0.3, max: 2, default: 1 },
    { key: 'inmates', label: 'Celle accese', min: 0, max: 1, default: 0.35 },
    { key: 'orbit', label: 'Orbita', min: 0, max: 2, default: 1, clock: 'time' },
  ],
  hourglass: [
    { key: 'tiers', label: 'Gradoni', min: 5, max: 9, default: 9 },
    { key: 'twist', label: 'Torsione', min: 0, max: 2, default: 1 },
    { key: 'gap', label: 'Fessura', min: 0, max: 2, default: 1 },
    { key: 'dust', label: 'Polvere', min: 0, max: 2, default: 1 },
  ],
  anchorchain: [
    { key: 'links', label: 'Maglie', min: 0.5, max: 1.5, default: 1 },
    { key: 'tilt', label: 'Inclinazione', min: -35, max: 35, default: 12 },
    { key: 'drops', label: 'Gocce', min: 0, max: 2, default: 1 },
    { key: 'tension', label: 'Tensione', min: 0, max: 1, default: 0.6 },
  ],
  zipper: [
    { key: 'teeth', label: 'Denti', min: 0.6, max: 1.8, default: 1 },
    { key: 'opening', label: 'Apertura', min: 0.2, max: 1.5, default: 1 },
    { key: 'tilt', label: 'Inclinazione', min: 0, max: 1, default: 0.5 },
    { key: 'fill', label: 'Luce piena', min: 0, max: 1, default: 0 },
  ],
  splitflap: [
    { key: 'flaps', label: 'Colonne', min: 10, max: 40, default: 26 },
    { key: 'wave', label: 'Onda', min: 0, max: 3, default: 0 },
    { key: 'flutter', label: 'Scorrimenti a vuoto', min: 0, max: 2, default: 1 },
    { key: 'hold', label: 'Battute per segno', min: 1, max: 4, default: 1 },
  ],
  rotopress: [
    { key: 'ribbon', label: 'Nastro', min: 0.5, max: 1.4, default: 1 },
    { key: 'density', label: 'Stampato', min: 0, max: 1, default: 0.7 },
    { key: 'scale', label: 'Scala', min: 0.75, max: 1.35, default: 1 },
    { key: 'dir', label: 'Verso', min: -1, max: 1, default: 1 },
  ],
  domino: [
    { key: 'slabs', label: 'Lastre', min: 8, max: 24, default: 14 },
    { key: 'thick', label: 'Spessore', min: 0.1, max: 0.5, default: 0.28 },
    { key: 'hold', label: 'Battute per crollo', min: 1, max: 4, default: 1 },
    { key: 'backrow', label: 'Seconda fila', min: 0, max: 1, default: 1 },
  ],
  countdown: [
    { key: 'start', label: 'Partenza', min: 3, max: 9, default: 7 },
    { key: 'beats', label: 'Beat per cifra', min: 1, max: 4, default: 4 },
    { key: 'weight', label: 'Spessore', min: 0.5, max: 1.4, default: 1 },
    { key: 'dial', label: 'Quadrante', min: 0, max: 2, default: 1 },
  ],
  ferrofluid: [
    { key: 'spikes', label: 'Aculei', min: 4, max: 11, default: 7 },
    { key: 'height', label: 'Altezza', min: 0.2, max: 1.6, default: 1 },
    { key: 'viscosity', label: 'Viscosità', min: 0, max: 1, default: 0.5 },
    { key: 'orbit', label: 'Orbita', min: 0, max: 2, default: 0.6, clock: 'time' },
  ],
  chladni: [
    { key: 'modes', label: 'Complessità', min: 0, max: 1, default: 0.5 },
    { key: 'grain', label: 'Granulosità', min: 0.5, max: 2, default: 1 },
    { key: 'hold', label: 'Battute per figura', min: 1, max: 4, default: 1 },
    { key: 'tilt', label: 'Inclinazione', min: 38, max: 85, default: 50 },
  ],
  serpent: [
    { key: 'scales', label: 'Squame', min: 0.5, max: 2, default: 1 },
    { key: 'loops', label: 'Spire', min: 3, max: 5, default: 5 },
    { key: 'roll', label: 'Rollio', min: 0, max: 2, default: 1 },
    { key: 'glow', label: 'Luce interna', min: 0, max: 2, default: 1 },
  ],
  moth: [
    { key: 'wingspan', label: 'Apertura alare', min: 0.5, max: 1.25, default: 1 },
    { key: 'blot', label: 'Disegno', min: 0, max: 2, default: 1 },
    { key: 'dust', label: 'Polvere', min: 0, max: 2, default: 1 },
    { key: 'backlight', label: 'Luce posteriore', min: 0.3, max: 2, default: 1 },
  ],
  signage: [
    { key: 'shape', label: 'Forma', min: 0, max: 4, default: 0 },
    { key: 'border', label: 'Bordo', min: 0.4, max: 2, default: 1 },
    { key: 'beats', label: 'Battiti per cartello', min: 1, max: 4, default: 4 },
    { key: 'tilt', label: 'Inclinazione', min: 0, max: 1, default: 0.5 },
    { key: 'echo', label: 'Contorni', min: 0, max: 1, default: 0.6 },
  ],
  slicer: [
    { key: 'slices', label: 'Fette', min: 3, max: 16, default: 5 },
    { key: 'slip', label: 'Ampiezza', min: 0, max: 2, default: 1 },
    { key: 'figure', label: 'Figura', min: 0, max: 4, default: 0 },
    { key: 'angle', label: 'Angolo del taglio', min: 0, max: 180, default: 20 },
  ],
  pictocrew: [
    { key: 'crew', label: 'Omini per fila', min: 3, max: 11, default: 7 },
    { key: 'ranks', label: 'File', min: 1, max: 3, default: 3 },
    { key: 'rebels', label: 'Ribelli', min: 1, max: 5, default: 1 },
    { key: 'moves', label: 'Ampiezza', min: 0, max: 1, default: 1 },
  ],
  blackflag: [
    { key: 'wind', label: 'Vento', min: 0, max: 1.6, default: 1 },
    { key: 'tears', label: 'Strappi', min: 0, max: 1.6, default: 1 },
    { key: 'backlight', label: 'Controluce', min: 0, max: 2, default: 1 },
    { key: 'folds', label: 'Pieghe', min: 0, max: 2, default: 1 },
  ],
  scrapmagnet: [
    { key: 'scrap', label: 'Rottami appesi', min: 6, max: 21, default: 18 },
    { key: 'swing', label: 'Oscillazione', min: 0, max: 2, default: 1 },
    { key: 'dust', label: 'Polvere', min: 0, max: 2, default: 1 },
    { key: 'coil', label: 'Bobina', min: 0.3, max: 2, default: 1 },
  ],
  crownsplash: [
    { key: 'points', label: 'Punte', min: 8, max: 24, default: 14 },
    { key: 'height', label: 'Altezza', min: 0.4, max: 1.6, default: 1 },
    { key: 'visc', label: 'Viscosità', min: 0, max: 1, default: 0.35 },
    { key: 'lean', label: 'Inclinazione', min: 0, max: 1, default: 0.5 },
  ],
  engraving: [
    { key: 'strokes', label: 'Righe', min: 50, max: 140, default: 88 },
    { key: 'angle', label: 'Angolo', min: -60, max: 60, default: 18 },
    { key: 'hatch', label: 'Incrocio', min: 0, max: 1.5, default: 1 },
    { key: 'jaw', label: 'Mandibola', min: 0, max: 1.4, default: 1 },
  ],
  fluxlines: [
    { key: 'poles', label: 'Poli', min: 2, max: 5, default: 4 },
    { key: 'density', label: 'Linee', min: 8, max: 40, default: 20 },
    { key: 'flow', label: 'Flusso', min: 0, max: 2, default: 1, clock: 'beat' },
    { key: 'glow', label: 'Bagliore', min: 0, max: 1.5, default: 0.8 },
  ],
  crystals: [
    { key: 'facets', label: 'Settori', min: 5, max: 12, default: 7 },
    { key: 'dispersion', label: 'Dispersione', min: 0, max: 2, default: 1 },
    { key: 'size', label: 'Dimensione', min: 0.5, max: 1.6, default: 1 },
  ],
  galaxy: [
    { key: 'arms', label: 'Bracci', min: 1, max: 6, default: 3 },
    { key: 'twist', label: 'Torsione', min: 0, max: 4, default: 2 },
    { key: 'burst', label: 'Esplosione', min: 0, max: 2, default: 1 },
  ],
  reaction: [
    // measured on the projector: below feed 0.034 or above kill 0.064 the
    // chemistry dies to a black frame, below kill 0.060 it fills solid
    { key: 'feed', label: 'Nutrimento', min: 0.036, max: 0.07, default: 0.0545 },
    { key: 'kill', label: 'Consumo', min: 0.06, max: 0.0635, default: 0.062 },
    { key: 'inject', label: 'Inietta', min: 0, max: 2, default: 1 },
  ],
  swarm: [
    { key: 'turbulence', label: 'Turbolenza', min: 0, max: 3, default: 1.2 },
    { key: 'drag', label: 'Attrito', min: 0, max: 1, default: 0.35 },
    { key: 'burst', label: 'Scoppio', min: 0, max: 2, default: 1 },
    { key: 'dotsize', label: 'Punti', min: 1, max: 8, default: 3.2 },
  ],
  imgbeat: [
    // rhythm: 0 beat, 1 two beats, 2 bar, 3 syncopated 3-3-2, 4 kick only (rounded in the shader)
    { key: 'rhythm', label: 'Ritmo (0 beat, 1 2 beat, 2 battuta, 3 sincopato, 4 kick)', min: 0, max: 4, default: 0 },
    // style: 0 pulse, 1 negative, 2 duotone, 3 glitch, 4 mirror x4, 5 zoom-through, 6 strobe
    { key: 'style', label: 'Stile (0 pulso, 1 negativo, 2 duotone, 3 glitch, 4 specchio, 5 zoom, 6 strobo)', min: 0, max: 6, default: 0 },
    { key: 'size', label: 'Dimensione', min: 0.3, max: 1.2, default: 0.8 },
    { key: 'punch', label: 'Impatto', min: 0, max: 2, default: 1 },
    { key: 'spin', label: 'Rotazione', min: 0, max: 2, default: 0.5 },
  ],
  mesh: [
    // look: 0 neon wireframe, 1 points, 2 metal, 3 hologram, 4 dissolve (rounded to the nearest in the shader)
    { key: 'look', label: 'Look (0 filo, 1 punti, 2 metallo, 3 ologramma, 4 dissolve)', min: 0, max: 4, default: 0 },
    { key: 'dissolve', label: 'Dissolvenza (look 4)', min: 0, max: 1, default: 0.35 },
    { key: 'spin', label: 'Rotazione', min: 0, max: 3, default: 1, clock: 'time' },
    { key: 'burst', label: 'Esplosione', min: 0, max: 2, default: 1 },
    { key: 'dotsize', label: 'Punti', min: 1, max: 8, default: 3 },
  ],
  pulsar: [
    { key: 'lines', label: 'Linee', min: 16, max: 72, default: 46 },
    { key: 'peaks', label: 'Picchi', min: 0.2, max: 2.5, default: 1 },
    { key: 'flow', label: 'Flusso', min: 0, max: 0.35, default: 0.35, depthSpan: 1.5 },   // the shader is full at 0.35; the slider ran to 1.5
  ],
}

/**
 * The Intensity macro: how much each param follows one fader.
 *
 * Under pressure a single command beats five sliders. This is the weight per
 * param key — positive pulls the value towards its maximum, negative towards
 * its minimum, and the size says how hard. A key that is not listed here does
 * not move at all, which is the point: the macro raises *energy*, and there
 * are plenty of params where "more" means "worse" or simply "different".
 *
 * Weights are applied when a param is resolved, never written back, so the
 * fader at zero leaves the scene exactly as it was set by hand.
 */
export const INTENSITY_WEIGHTS: Record<string, number> = {
  // Engine-level, present on every effect
  speed: 0.55,
  reactivity: 0.8,

  // More of the thing: counts, repeats, subdivisions
  arms: 0.5, bars: 0.4, beams: 0.6, blocks: 0.5, bodies: 0.5, cells: 0.5,
  coils: 0.45, cols: 0.4, columns: 0.4, count: 0.6, density: 0.6, detail: 0.5,
  iterations: 0.45, layers: 0.5, levels: 0.4, lines: 0.4, nodes: 0.5,
  peaks: 0.5, ridges: 0.5, ringcount: 0.5, ringdensity: 0.5, ringfreq: 0.4,
  segments: 0.45, shards: 0.6, sides: 0.35, sparks: 0.7, symmetry: 0.35,
  tiles: 0.45, towers: 0.4, waves: 0.5, gates: 0.4,

  // Motion and disorder
  burst: 0.7, chaos: 0.7, curviness: 0.5, fallspeed: 0.5, flow: 0.5,
  flowspd: 0.5, inject: 0.6, morph: 0.5, punch: 0.7, rise: 0.5,
  rotspeed: 0.5, spread: 0.4, spreadv: 0.4, sweep: 0.5, swirl: 0.6,
  travel: 0.5, turbulence: 0.7, twist: 0.5, warpamt: 0.6, amp: 0.5,

  // Glow
  edgeglow: 0.5, glowamt: 0.6, glowk: 0.5, intensity: 0.7, sheen: 0.4,

  // Down, not up: a lower threshold means more of the image survives it
  threshold: -0.5,
}

/**
 * One param under the macro. Pure arithmetic, so it can be asserted without a
 * WebGL context — see `scripts/check-intensity.mjs`.
 *
 * `intensity` 0 returns `base` untouched: that is the contract the whole macro
 * rests on, because the fader must give back exactly the scene that was set by
 * hand. A positive weight heads for `def.max`, a negative one for `def.min`,
 * and a key with no weight, or a `fixed` param, never moves.
 */
export function intensityValue(def: EffectParam, base: number, intensity: number): number {
  if (intensity <= 0) return base
  const w = INTENSITY_WEIGHTS[def.key]
  if (!w || def.fixed) return base
  const target = w > 0 ? def.max : def.min
  return base + Math.min(1, intensity) * Math.abs(w) * (target - base)
}

/** Post-FX wet under the macro: towards fully wet, never past it. */
export function intensityWet(amount: number, intensity: number): number {
  if (intensity <= 0) return amount
  return amount + Math.min(1, intensity) * INTENSITY_WET_WEIGHT * (1 - amount)
}

/** How hard the macro pushes the post chain. Less than the params: a chain at
 *  full wet on every effect is mud, not intensity. */
export const INTENSITY_WET_WEIGHT = 0.7

import * as THREE from 'three'
import type { Key } from './audio/KeyDetector'
import { AudioAnalyzer } from './audio/AudioAnalyzer'
import { LINE_BOOST_DEFAULT, sanitizeLineBoost } from './lineBoost'
import { pipesWalk, pipesCount, PIPES_EPOCH, PIPES_TEX_WIDTH } from './pipesWalk'
import { PRESENCE_DEFAULT, sanitizePresence } from './presence'
import { FlashGate } from './flashLimit'
import { IMPACT_DEFAULT, IMPACT_NEUTRAL, impactActive, newImpactRuntime, sanitizeImpact, stepImpact, type ImpactOut, type ImpactState } from './impact'
import { TrackChangeDetector, type TrackChangeEvent } from './audio/TrackChange'
import type { Phase } from './AutoVJ'
import { COMMON_PARAMS, EFFECT_PARAMS, NO_SPEED, type EffectParam, type ParamState, type AudioSource, sanitizeEffectParams, intensityValue, intensityWet, clockUniform, stepRateClock, holdParam, holdSplit, type Held } from './EffectParams'
import { recommendedFor } from './recommendedMappings'
import { GifDecoder, GifFrame } from './GifDecoder'
import { splitCustomPasses } from './customPasses'
import { SequencePlayer } from './SequencePlayer'
import { imageMime } from '../shared/mediaFormats'
import { drawTestCard } from '../shared/testCard'
import { frameAtTime, frameAtBeat, frameAtDeck, SEQ_DEFAULT_FPS } from '../shared/imageSequence'
import { type VideoDeck, type VideoClip, VIDEO_DECK_DEFAULT, barWrapped, onBar, clipTime, followClip, clampClip, coverScale, restoreFrames } from './videoDeck'
import { stepBeatClock, steerClock } from './beatClock'
import { HapPlayer } from './hapContainer'
import type { HapFormat } from './hap'
import hapBlitFrag from './shaders/hapblit.frag?raw'

import tunnelFrag from './shaders/tunnel.frag?raw'
import kaleidoscopeFrag from './shaders/kaleidoscope.frag?raw'
import warpFrag from './shaders/warp.frag?raw'
import plasmaFrag from './shaders/plasma.frag?raw'
import matrixFrag from './shaders/matrix.frag?raw'
import voronoiFrag from './shaders/voronoi.frag?raw'
import sacredFrag from './shaders/sacred.frag?raw'
import fractalFrag from './shaders/fractal.frag?raw'
import particlesFrag from './shaders/particles.frag?raw'
import particlesSimFrag from './shaders/particles.sim.frag?raw'
import starfieldFrag from './shaders/starfield.frag?raw'
import metaballsFrag from './shaders/metaballs.frag?raw'
import mandalaFrag from './shaders/mandala.frag?raw'
import gridFrag from './shaders/grid.frag?raw'
import wavesFrag from './shaders/waves.frag?raw'
import lissajousFrag from './shaders/lissajous.frag?raw'
import fluidFrag from './shaders/fluid.frag?raw'
import glitchFrag from './shaders/glitch.frag?raw'
import ringsFrag from './shaders/rings.frag?raw'
import fireFrag from './shaders/fire.frag?raw'
import hexagonsFrag from './shaders/hexagons.frag?raw'
import dnaFrag from './shaders/dna.frag?raw'
import lasersFrag from './shaders/lasers.frag?raw'
import strobegridFrag from './shaders/strobegrid.frag?raw'
import vortexFrag from './shaders/vortex.frag?raw'
import terrainFrag from './shaders/terrain.frag?raw'
import orbitsFrag from './shaders/orbits.frag?raw'
import shatterFrag from './shaders/shatter.frag?raw'
import moireFrag from './shaders/moire.frag?raw'
import pulsecityFrag from './shaders/pulsecity.frag?raw'
import neonpolyFrag from './shaders/neonpoly.frag?raw'
import inkflowFrag from './shaders/inkflow.frag?raw'
import raymarchFrag from './shaders/raymarch.frag?raw'
import ripplesFrag from './shaders/ripples.frag?raw'
import ps2towersFrag from './shaders/ps2towers.frag?raw'
import snowrideFrag from './shaders/snowride.frag?raw'
import pulsarFrag from './shaders/pulsar.frag?raw'
import pulsarSimFrag from './shaders/pulsar.sim.frag?raw'
import reactionFrag from './shaders/reaction.frag?raw'
import reactionSimFrag from './shaders/reaction.sim.frag?raw'
import swarmSimFrag from './shaders/swarm.sim.frag?raw'
import swarmVert from './shaders/swarm.vert?raw'
import swarmFrag from './shaders/swarm.frag?raw'
import { buildMesh, releaseMesh, setMeshModel, parseModel } from './meshModel'
import spectrumFrag from './shaders/spectrum.frag?raw'
import truchetFrag from './shaders/truchet.frag?raw'
import causticsFrag from './shaders/caustics.frag?raw'
import quasicrystalFrag from './shaders/quasicrystal.frag?raw'
import gyroidFrag from './shaders/gyroid.frag?raw'
import stringartFrag from './shaders/stringart.frag?raw'
import asciiFrag from './shaders/ascii.frag?raw'
import smokeFrag from './shaders/smoke.frag?raw'
import smokeSimFrag from './shaders/smoke.sim.frag?raw'
import flashFrag from './shaders/flash.frag?raw'
import halftoneFrag from './shaders/halftone.frag?raw'
import spiralFrag from './shaders/spiral.frag?raw'
import warehouseFrag from './shaders/warehouse.frag?raw'
import impactFrag from './shaders/impact.frag?raw'
import barcodeFrag from './shaders/barcode.frag?raw'
import staticFrag from './shaders/static.frag?raw'
import cageFrag from './shaders/cage.frag?raw'
import downpourFrag from './shaders/downpour.frag?raw'
import cracksFrag from './shaders/cracks.frag?raw'
import tribalFrag from './shaders/tribal.frag?raw'
import chevronsFrag from './shaders/chevrons.frag?raw'
import eclipseFrag from './shaders/eclipse.frag?raw'
import blindsFrag from './shaders/blinds.frag?raw'
import bounceballFrag from './shaders/bounceball.frag?raw'
import pumpFrag from './shaders/pump.frag?raw'
import rollFrag from './shaders/roll.frag?raw'
import spaceghostFrag from './shaders/spaceghost.frag?raw'
import galaxyVert from './shaders/galaxy.vert?raw'
import galaxyFrag from './shaders/galaxy.frag?raw'
import cathedralFrag from './shaders/cathedral.frag?raw'
import chromeFrag from './shaders/chrome.frag?raw'
import crystalsFrag from './shaders/crystals.frag?raw'
import imgbeatFrag from './shaders/imgbeat.frag?raw'
import beamfieldFrag from './shaders/beamfield.frag?raw'
import monolithFrag from './shaders/monolith.frag?raw'
import trussFrag from './shaders/truss.frag?raw'
import hypercubeFrag from './shaders/hypercube.frag?raw'
import vaultdoorFrag from './shaders/vaultdoor.frag?raw'
import pistonsFrag from './shaders/pistons.frag?raw'
import datacenterFrag from './shaders/datacenter.frag?raw'
import chainfenceFrag from './shaders/chainfence.frag?raw'
import turbineFrag from './shaders/turbine.frag?raw'
import reactorFrag from './shaders/reactor.frag?raw'
import pipesFrag from './shaders/pipes.frag?raw'
import isoblocksFrag from './shaders/isoblocks.frag?raw'
import vegabulgeFrag from './shaders/vegabulge.frag?raw'
import isocontourFrag from './shaders/isocontour.frag?raw'
import myceliumFrag from './shaders/mycelium.frag?raw'
import medusaeFrag from './shaders/medusae.frag?raw'
import agateFrag from './shaders/agate.frag?raw'
import macromoshFrag from './shaders/macromosh.frag?raw'
import pixelsortFrag from './shaders/pixelsort.frag?raw'
import typeslamFrag from './shaders/typeslam.frag?raw'
import ringworldFrag from './shaders/ringworld.frag?raw'
import escherFrag from './shaders/escher.frag?raw'
import plasmaglobeFrag from './shaders/plasmaglobe.frag?raw'
import kickworksFrag from './shaders/kickworks.frag?raw'
import singularityFrag from './shaders/singularity.frag?raw'
import auroraFrag from './shaders/aurora.frag?raw'
import armillaryFrag from './shaders/armillary.frag?raw'
import telemetryFrag from './shaders/telemetry.frag?raw'
import aegisFrag from './shaders/aegis.frag?raw'
import titanhandFrag from './shaders/titanhand.frag?raw'
import kaijustompFrag from './shaders/kaijustomp.frag?raw'
import robokaijuFrag from './shaders/robokaiju.frag?raw'
import tokuHero0Url from './assets/toku-hero-0.png?url'
import tokuHero1Url from './assets/toku-hero-1.png?url'
import tokuHero2Url from './assets/toku-hero-2.png?url'
import tokuFootUrl from './assets/toku-foot.png?url'
import tokuHandUrl from './assets/toku-hand.png?url'
import tokuRoboUrl from './assets/toku-robo.png?url'
import tokuKaijuUrl from './assets/toku-kaiju.png?url'
import tokuTubeUrl from './assets/toku-tube.png?url'
import tokuTeethUrl from './assets/toku-teeth.png?url'
import fluxlinesFrag from './shaders/fluxlines.frag?raw'
import androidFrag from './shaders/android.frag?raw'
import facesFrag from './shaders/faces.frag?raw'
import ribbonsFrag from './shaders/ribbons.frag?raw'
import stormFrag from './shaders/storm.frag?raw'
import mandelbulbFrag from './shaders/mandelbulb.frag?raw'
import upscaleFrag from './shaders/upscale.frag?raw'
import rgbsplitFrag from './shaders/rgbsplit.frag?raw'
import bloomFrag from './shaders/bloom.frag?raw'
import feedbackFrag from './shaders/feedback.frag?raw'
import rgbdelayFrag from './shaders/rgbdelay.frag?raw'
import chromaticFrag from './shaders/chromatic.frag?raw'
import filmgrainFrag from './shaders/filmgrain.frag?raw'
import halationFrag from './shaders/halation.frag?raw'
import godraysFrag from './shaders/godrays.frag?raw'
import cinegradeFrag from './shaders/cinegrade.frag?raw'
import tiltshiftFrag from './shaders/tiltshift.frag?raw'
import anamorphicFrag from './shaders/anamorphic.frag?raw'
import scanlinesFrag from './shaders/scanlines.frag?raw'
import pixelateFrag from './shaders/pixelate.frag?raw'
import mirrorFrag from './shaders/mirror.frag?raw'
import invertFrag from './shaders/invert.frag?raw'
import displaceFrag from './shaders/displace.frag?raw'
import frameglitchFrag from './shaders/frameglitch.frag?raw'
import outlineFrag from './shaders/outline.frag?raw'
import transitionFrag from './shaders/transition.frag?raw'
import overlayFrag from './shaders/overlay.frag?raw'
import bloomPrefilterFrag from './shaders/bloomPrefilter.frag?raw'
import blurFrag from './shaders/blur.frag?raw'
import masterFrag from './shaders/master.frag?raw'
import flashfieldFrag from './shaders/flashfield.frag?raw'
import deckmixFrag from './shaders/deckmix.frag?raw'
import eyewallFrag from './shaders/eyewall.frag?raw'
import airdancersFrag from './shaders/airdancers.frag?raw'
import chatterFrag from './shaders/chatter.frag?raw'
import opticonFrag from './shaders/opticon.frag?raw'
import jackpotFrag from './shaders/jackpot.frag?raw'
import pendulumsFrag from './shaders/pendulums.frag?raw'
import soundwallFrag from './shaders/soundwall.frag?raw'
import luckycatsFrag from './shaders/luckycats.frag?raw'
import mirrorballFrag from './shaders/mirrorball.frag?raw'
import twistcubeFrag from './shaders/twistcube.frag?raw'
import rollingmillFrag from './shaders/rollingmill.frag?raw'
import ladleFrag from './shaders/ladle.frag?raw'
import gearworksFrag from './shaders/gearworks.frag?raw'
import weldbotsFrag from './shaders/weldbots.frag?raw'
import panopticonFrag from './shaders/panopticon.frag?raw'
import hourglassFrag from './shaders/hourglass.frag?raw'
import anchorchainFrag from './shaders/anchorchain.frag?raw'
import zipperFrag from './shaders/zipper.frag?raw'
import splitflapFrag from './shaders/splitflap.frag?raw'
import rotopressFrag from './shaders/rotopress.frag?raw'
import dominoFrag from './shaders/domino.frag?raw'
import countdownFrag from './shaders/countdown.frag?raw'
import ferrofluidFrag from './shaders/ferrofluid.frag?raw'
import chladniFrag from './shaders/chladni.frag?raw'
import serpentFrag from './shaders/serpent.frag?raw'
import mothFrag from './shaders/moth.frag?raw'
import signageFrag from './shaders/signage.frag?raw'
import slicerFrag from './shaders/slicer.frag?raw'
import pictocrewFrag from './shaders/pictocrew.frag?raw'
import blackflagFrag from './shaders/blackflag.frag?raw'
import scrapmagnetFrag from './shaders/scrapmagnet.frag?raw'
import crownsplashFrag from './shaders/crownsplash.frag?raw'
import engravingFrag from './shaders/engraving.frag?raw'
import motionblurFrag from './shaders/motionblur.frag?raw'
import cameraFrag from './shaders/camera.frag?raw'

const FULLSCREEN_VERT = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position, 1.0);
}
`

/** What each decoded HAP format uploads as; 'ycocg' and 'alpha' are DXT5 the blit shader reinterprets. */
const HAP_THREE_FORMAT: Record<HapFormat, THREE.CompressedPixelFormat> = {
  dxt1: THREE.RGB_S3TC_DXT1_Format, dxt5: THREE.RGBA_S3TC_DXT5_Format, ycocg: THREE.RGBA_S3TC_DXT5_Format, alpha: THREE.RGBA_S3TC_DXT5_Format,
  bc7: THREE.RGBA_BPTC_Format, bc6u: THREE.RGB_BPTC_UNSIGNED_Format, bc6s: THREE.RGB_BPTC_SIGNED_Format,
}
/** hapblit.frag's uMode per format (3, YCoCg + alpha plane, is HapM: set when the frame carries one). */
const HAP_BLIT_MODE: Record<HapFormat, number> = { dxt1: 0, dxt5: 0, bc7: 0, bc6u: 0, bc6s: 0, ycocg: 1, alpha: 2 }

const PASSTHROUGH_FRAG = `
precision highp float;
uniform sampler2D tDiffuse;
uniform vec2 uScale;   // 1,1 except for a deck B clip (cover fit)
varying vec2 vUv;
void main() { gl_FragColor = texture2D(tDiffuse, (vUv - 0.5) * uScale + 0.5); }
`

/** Pixel map: the mean of the source along one axis, over the span one LED covers. */
const PIXEL_AVG_FRAG = `
precision highp float;
uniform sampler2D tDiffuse;
uniform vec2 uSpan;
uniform int uTaps;
varying vec2 vUv;
void main() {
  vec3 s = vec3(0.0);
  for (int i = 0; i < uTaps; i++) s += texture2D(tDiffuse, vUv + uSpan * ((float(i) + 0.5) / float(uTaps) - 0.5)).rgb;
  gl_FragColor = vec4(s / float(uTaps), 1.0);
}
`

/**
 * The master camera: zoom, rotation, pan, mirrored tiling and a push-in on the
 * kick, applied to the whole scene before anything else samples it.
 *
 * It resamples what the effect drew instead of asking the effect to move, so
 * one set of controls acts on all 46 built-in effects and every imported ISF
 * at once — none of which know it exists. `CAMERA_NEUTRAL` is the identity,
 * and the pass is skipped entirely when the camera is sitting on it.
 */
export interface CameraState {
  zoom: number
  /** degrees, because that is what the UI shows and what a preset should read like */
  rotation: number
  panX: number
  panY: number
  /** 1 = off; 2 and up mirror-tile the frame that many times across */
  tile: number
  /** how far a kick pushes the camera in, 0 = never */
  push: number
}

export const CAMERA_NEUTRAL: CameraState = {
  zoom: 1, rotation: 0, panX: 0, panY: 0, tile: 1, push: 0,
}

export type GifSyncMode = 'free' | 'beat' | 'bpm'

export type OverlayBlend = 'mix' | 'add' | 'screen'

export interface OverlayItem {
  id: string
  name: string
  dataUrl: string
  opacity: number
  scale: number
  offsetX: number
  offsetY: number
  visible: boolean
  gifSync: GifSyncMode
  /** >0 turns the overlay into a displacement map instead of a layer */
  displace: number
  /** How it lands on the picture; absent = mix. With add and screen the black of the media disappears */
  blend?: OverlayBlend
  /** Drawn over camera, posts and freeze, untouched by them (displace ignored) */
  clean?: boolean
  /** Stays on the wall with BLACK; only with `clean` */
  overBlack?: boolean
  /** 0..1, multiplies the opacity: for the automatic rules, never shown */
  fade?: number
  /** width/height of the source (image/video/sequence/text canvas) — keeps `scale` from stretching non-square media */
  _aspect?: number
  /** Set for video/webcam/text overlays so the output window can recreate them */
  source?:
    | { kind: 'video'; path: string }
    | { kind: 'webcam'; deviceId?: string }
    | { kind: 'text'; text: string; font?: string; color?: string; size?: number }
    | { kind: 'sequence'; paths: string[]; fps: number; beats: number }
  /** Image sequence: frames per second, and beats per loop (0 = free-running at fps). */
  seqFps?: number
  seqBeats?: number
  // Internal — managed by engine
  _seq?: SequencePlayer
  _seqStart?: number
  _texture?: THREE.Texture
  _isGif?: boolean
  _isVideo?: boolean
  _video?: HTMLVideoElement
  /** Stops listening for the source going away (console only, see watchVideoOverlay) */
  _unwatch?: () => void
  _gifFrames?: GifFrame[]
  _gifFrameIndex?: number
  _gifLastAdvance?: number
}

/** Values an overlay is born with: set later, the outputs would paint the defaults first */
export type OverlayInit = Partial<Pick<OverlayItem, 'opacity' | 'scale' | 'offsetX' | 'offsetY' | 'gifSync' | 'blend' | 'clean' | 'overBlack' | 'visible' | 'displace' | 'fade'>>

export type EffectId =
  | 'tunnel' | 'kaleidoscope' | 'warp' | 'plasma' | 'matrix' | 'voronoi'
  | 'sacred' | 'fractal' | 'particles' | 'starfield' | 'metaballs' | 'mandala'
  | 'grid' | 'waves' | 'lissajous' | 'fluid' | 'glitch' | 'rings' | 'fire'
  | 'hexagons' | 'dna'
  | 'lasers' | 'strobegrid' | 'vortex' | 'terrain' | 'orbits' | 'shatter'
  | 'moire' | 'pulsecity' | 'neonpoly' | 'inkflow' | 'raymarch' | 'ripples'
  | 'ps2towers' | 'snowride' | 'pulsar' | 'reaction' | 'swarm' | 'mesh'
  | 'spectrum' | 'truchet' | 'caustics' | 'quasicrystal' | 'gyroid'
  | 'stringart' | 'ascii' | 'smoke'
  | 'flash' | 'halftone' | 'spiral' | 'warehouse' | 'impact' | 'barcode'
  | 'static' | 'cage' | 'downpour' | 'cracks' | 'tribal'
  | 'chevrons' | 'eclipse' | 'blinds'
  | 'bounceball' | 'pump' | 'roll'
  | 'spaceghost' | 'galaxy' | 'cathedral' | 'chrome' | 'crystals' | 'mandelbulb' | 'storm' | 'ribbons' | 'beamfield' | 'android' | 'faces' | 'monolith' | 'imgbeat' | 'truss' | 'hypercube' | 'vaultdoor' | 'pistons'
  | 'datacenter' | 'chainfence' | 'turbine' | 'reactor' | 'pipes'
  | 'isoblocks' | 'vegabulge' | 'isocontour'
  | 'mycelium' | 'medusae' | 'agate'
  | 'macromosh' | 'pixelsort' | 'typeslam'
  | 'ringworld' | 'escher'
  | 'plasmaglobe' | 'kickworks' | 'fluxlines'
  | 'singularity' | 'aurora' | 'armillary' | 'telemetry' | 'aegis'
  | 'titanhand' | 'kaijustomp' | 'robokaiju'
  | 'jackpot'
  | 'opticon'
  | 'chatter'
  | 'airdancers'
  | 'eyewall'
  | 'pendulums' | 'soundwall' | 'luckycats' | 'mirrorball' | 'twistcube'
  | 'rollingmill' | 'ladle' | 'gearworks' | 'weldbots'
  | 'panopticon' | 'hourglass' | 'anchorchain' | 'zipper'
  | 'splitflap' | 'rotopress' | 'domino' | 'countdown'
  | 'ferrofluid' | 'chladni' | 'serpent' | 'moth'
  | 'signage' | 'slicer' | 'pictocrew' | 'blackflag'
  | 'scrapmagnet' | 'crownsplash' | 'engraving'
export type PostId = 'bloom' | 'rgb-split' | 'chromatic' | 'feedback' | 'filmgrain' | 'scanlines' | 'pixelate' | 'mirror' | 'invert'
  | 'rgb-delay' | 'displace' | 'frame-glitch' | 'outline'
  | 'anamorphic' | 'tiltshift' | 'cinegrade' | 'godrays' | 'halation'

/** Cinema posts built on the half-res highlight buffer: prefilter threshold + blur passes [dirX, dirY, radius] */
const CINEMA_BLOOM: Partial<Record<PostId, { threshold: number; blurs: [number, number, number][] }>> = {
  'halation': { threshold: 0.55, blurs: [[1, 0, 3], [0, 1, 3]] },
  'godrays': { threshold: 0.5, blurs: [[1, 0, 2], [0, 1, 2]] },
  anamorphic: { threshold: 0.6, blurs: [[1, 0, 5], [1, 0, 12]] },
}

export type TransitionType = 'crossfade' | 'wipe-left' | 'wipe-down' | 'radial' | 'dissolve'
const TRANSITION_TYPE_INDEX: Record<TransitionType, number> = {
  'crossfade': 0, 'wipe-left': 1, 'wipe-down': 2, 'radial': 3, 'dissolve': 4,
}

export type BlendMode = 'mix' | 'add' | 'screen' | 'multiply' | 'difference'
  | 'split-v' | 'split-h' | 'radial' | 'luma' | 'audio'
/** Five blends, then the masks: with a mask the crossfader is the edge position. */
export const BLEND_MODES: BlendMode[] = ['mix', 'add', 'screen', 'multiply', 'difference',
  'split-v', 'split-h', 'radial', 'luma', 'audio']
const MASK_FIRST = BLEND_MODES.indexOf('split-v')

export interface Grade {
  contrast: number    // 1 = neutral
  saturation: number  // 1 = neutral
  vignette: number    // 0 = off
  lift: number        // 0 = neutral
  exposure: number    // gain in the master pass, 1.1 = neutral default
}

export const DEFAULT_GRADE: Grade = { contrast: 1.05, saturation: 1.1, vignette: 0.25, lift: 0, exposure: 1.1 }
/** The sliders' ranges joined with what MIDI, OSC and the phone can send */
const GRADE_RANGE: Record<keyof Grade, [number, number]> = { contrast: [0, 2], saturation: [0, 2], vignette: [0, 1.5], lift: [-0.5, 0.5], exposure: [0, 2] }

/** `at` counts the requests: two in a row, sent as one state, are still told apart */
export interface ClipShow { on: boolean; seconds: number; at: number }

export interface EngineState {
  activeEffect: EffectId
  activePost: PostId[]
  postAmounts?: Partial<Record<PostId, number>>
  colors: [string, string, string]
  beatPulse: number
  energy: number
  bpm: number
  transition?: {
    type: TransitionType
    duration: number
    fromEffect: EffectId
  }
  customShader?: string
  customParams?: EffectParam[]
  customImageInputs?: string[]
  customImages?: Record<string, string>
  /** image input → media library file it came from (control window only: never sent to the phone) */
  customImagePaths?: Record<string, string>
  effectParams?: Record<string, Record<string, ParamState>>
  /** Param defs of the ACTIVE effect — read-only, for remote UIs */
  paramDefs?: EffectParam[]
  // Transition + palette-cycling preferences (persisted, synced to remote UIs)
  transitionType?: TransitionType
  transitionDuration?: number
  transitionBeatSync?: boolean
  colorSpeed?: number
  /** Intensity macro, 0..1 — resolved per-frame, so it has to reach the projector. */
  intensity?: number
  /** Master camera. The projector applies it itself, on its own resolution. */
  camera?: CameraState
  /** Audio impact layer (shake / punch / flash / bands / energy chaser) */
  impact?: ImpactState
  /** Spessore linee globale, 0..1 (uniform uLineBoost) */
  lineBoost?: number
  /** Presenza proiettore, 0..1 (uniform uPresence del passaggio master) */
  presence?: number
  cycle?: {
    enabled: boolean
    palettes: [string, string, string][]
    intervalMs: number
    beatSync: boolean
    beatsPerSwitch: number
  }
  // Deck / master
  deckBEffect?: EffectId
  crossfade?: number
  blendMode?: BlendMode
  /** Mask edge softness 0..1 (only matters for the mask blend modes) */
  maskSoft?: number
  /** Deck B as a video playlist (Q4): the output mirrors clip + clipStartBeat */
  videoDeck?: VideoDeck
  /** The Auto VJ showing a clip on top of the user's fader. For the outputs only: never saved, never restored */
  clipShow?: ClipShow | null
  /** 3D model of the `mesh` effect: the output loads the same file from the library */
  meshModel?: { name: string; path: string } | null
  /** Pictures of the `imgbeat` effect (max 8): the output loads the same library files */
  imgbeatImages?: { name: string; path: string }[]
  brightness?: number
  blackout?: boolean
  frozen?: boolean
  motionBlur?: number
  grade?: Grade
  /** Flash limiter: on unless false. Rides the snapshot for the outputs, never restored at start */
  flashLimit?: boolean
}

// Preset system
export interface Preset {
  name: string
  effect: EffectId
  post: PostId[]
  colors: [string, string, string]
  postAmounts?: Partial<Record<PostId, number>>
  grade?: Grade
  motionBlur?: number
  deckBEffect?: EffectId
  crossfade?: number
  blendMode?: BlendMode
  /** Mask edge softness 0..1 (only matters for the mask blend modes) */
  maskSoft?: number
  /** Deck B in video mode (the clip list stays global). Absent in old looks, which leave the mode alone */
  deckBVideo?: boolean
  /** Per-effect param values + audio mappings — a look isn't a look without them */
  effectParams?: Record<string, Record<string, ParamState>>
  customShader?: string
  customParams?: EffectParam[]
  /** the shader's image inputs: absent in old looks, which then inherit the current ones as before */
  customImageInputs?: string[]
  /** image input → media library file: the look brings its pictures back, and a setlist export carries them */
  customImagePaths?: Record<string, string>
  /** Only inside an exported setlist: image input → key of the picture in the bundle's `media` */
  customImageMedia?: Record<string, string>
}

/**
 * An effect is normally one fullscreen fragment pass. A multi-pass effect adds
 * simulation passes that run first, each writing into its own persistent
 * ping-pong buffer, so a shader can read what it wrote last frame — which is
 * what reaction-diffusion, fluids and any other cellular simulation need and
 * what a single pass structurally cannot do. `main` is the visible pass and
 * behaves exactly like a single-pass effect (transitions, deck B, params).
 */
export interface MultiPassEffect {
  /**
   * `rows` fixes the buffer height in texels (width follows the output
   * aspect), `scale` makes it a fraction of the render size. Prefer `rows`
   * for a simulation: its feature size is set by the grid, so a fraction of
   * the screen means the pattern gets finer on a bigger projector.
   */
  passes: EffectPass[]
  main: string
}

export interface EffectPass {
  frag: string
  buffer: string
  scale?: number
  rows?: number
  /** with `rows`, pins the buffer to an exact grid — a particle buffer must
   *  keep its texel count, not follow the projector's aspect. -1: one texel
   *  per column of the render, for a pass that tabulates per screen column */
  cols?: number
  /**
   * Point-sample the buffer. Mandatory when its texels are DATA (one particle
   * per texel) rather than an image: with linear filtering a sample at a texel
   * centre can still blend in a neighbour, and one bad value then spreads
   * across the whole grid a frame at a time.
   */
  nearest?: boolean
  /** Reads past the edge stop there instead of wrapping around */
  clamp?: boolean
  /** Rewritten whole every frame, reading neither tBuffer* nor uFrame: nothing is lost
   *  if deck A is not drawn while the fader is hard on B (see bOnly). Off = has memory. */
  stateless?: boolean
}

/**
 * An effect that draws real geometry instead of a fullscreen quad: point
 * clouds, instanced meshes, loaded models. `build` returns the material that
 * carries the effect uniforms (so params, audio and transitions work as
 * usual) and the object to draw.
 */
export interface GeometryEffect {
  passes?: EffectPass[]
  build(uniforms: Record<string, THREE.IUniform>): {
    material: THREE.ShaderMaterial
    object: THREE.Object3D
  }
}

const fadeOf = (o: OverlayItem) => Number.isFinite(o.fade) ? Math.min(1, o.fade!) : 1
// which overlays a pass draws (see drawOverlays)
const inScene = (o: OverlayItem) => !o.clean
const onTop = (o: OverlayItem) => !!o.clean
const staysOnBlack = (o: OverlayItem) => !!o.clean && !!o.overBlack

/** With the stack: the log file gets console arguments as text, and an Error is only its message there */
const errorText = (e: unknown) => e instanceof Error ? e.stack ?? e.message : String(e)

/** A first draw past this, ms, is a hitch the room can see: one line in the log */
const SLOW_FIRST_DRAW = 50

/** Longest stall the clocks run through, seconds; past it they lose the rest */
const MAX_CLOCK_DT = 2

/** A rate param of one material: `acc` is its `<key>Clock` uniform, `rate` its plain `<key>` one, `held` the value a `hold` param keeps until the next beat */
interface RateClock { def: EffectParam; acc: THREE.IUniform; rate: THREE.IUniform; held?: Held }

/** Rate clocks of one deck as the control sends them. `h`: the held values, in the same order; missing from an older control, null over SSE */
interface RateClockSnapshot { fx: string; v: number[]; h?: (Held | null | undefined)[] }

/** Simulation buffers of one effect instance, ping-ponged once per frame */
interface PassChain {
  defs: EffectPass[]
  materials: THREE.ShaderMaterial[]
  sizes: THREE.Vector2[]
  buffers: Map<string, SimBuffer>
  /** the same buffers with their uniform names resolved once — runChain binds them every pass, every frame */
  bufList: { tKey: string; sKey: string; buf: SimBuffer }[]
  frames: number
  /** imported ISF: may count FRAMEINDEX and not be a simulation, so always one step a frame */
  isf?: boolean
  /** some pass reads a texel by its address: the buffer is a memory, not a picture, and cannot be resampled */
  fixedPixels: boolean
}

/** An address of numbers and sizes only: the same texel for every pixel. */
const FIXED_ADDRESS = /^(?:\bvec2\b|\bfloat\b|\b(?:\w*Resolution|\w*Size|RENDERSIZE)\b(?:\[\d\])?(?:\.[xyz]+)?|[\d.+\-*/\s(),])+$/
/** Reads a buffer (not one of our `uSpectrum`-like tables) at a fixed address, through a sampling function */
function samplesFixedPixel(frag: string): boolean {
  for (const m of frag.matchAll(/\b(?:texture(?:2D)?|IMG_NORM_PIXEL)\s*\(\s*(?!u[A-Z])\w+\s*,/g)) {
    const from = m.index + m[0].length
    let to = from
    for (let open = 1; to < frag.length; to++) {
      if (frag[to] === '(') open++
      else if (frag[to] === ')' && --open === 0) break
    }
    if (FIXED_ADDRESS.test(frag.slice(from, to))) return true
  }
  return false
}
// shortcut: an address kept in a variable or a macro is not recognised, write it inside the call if one turns up
const readsFixedPixel = (frag: string) => /\btexelFetch\w*\s*\(|\bIMG_PIXEL\s*\(/.test(frag.replace(/^#define IMG_PIXEL\(.*$/m, '')) || samplesFixedPixel(frag)

interface SimBuffer { read: THREE.WebGLRenderTarget; write: THREE.WebGLRenderTarget; scale: number; rows: number; cols: number }

/**
 * A grid of points whose positions live in a simulation buffer. The vertex
 * shader fetches each particle's position from the texture, so the CPU never
 * touches a vertex and the count costs nothing per frame.
 */
function buildPointCloud(uniforms: Record<string, THREE.IUniform>, side: number,
                         vert: string, frag: string) {
  const geometry = new THREE.BufferGeometry()
  // three counts the vertices of a Points from `position`, and draws nothing at
  // all without it. The coordinates come from the simulation buffer in the
  // vertex shader, indexed by gl_VertexID, so this attribute carries no data —
  // it only says how many particles there are.
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(side * side * 3), 3))
  // every particle is placed by the vertex shader, so the bounding sphere three
  // would compute from aIndex is meaningless — frustum culling must be off
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6)
  const material = new THREE.ShaderMaterial({
    vertexShader: vert, fragmentShader: frag, uniforms,
    blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, transparent: true,
  })
  const object = new THREE.Points(geometry, material)
  object.frustumCulled = false
  return { material, object }
}

const EFFECT_SHADERS: Record<EffectId, string | MultiPassEffect | GeometryEffect> = {
  tunnel: tunnelFrag,
  kaleidoscope: kaleidoscopeFrag,
  warp: warpFrag,
  plasma: plasmaFrag,
  matrix: matrixFrag,
  voronoi: voronoiFrag,
  sacred: sacredFrag,
  fractal: fractalFrag,
  // position, colour and life are the particle's, not the pixel's: a table once a
  // frame instead of ~6 hashes per particle on every pixel (60 -> 12 ms at 4K, count 40)
  particles: { passes: [{ frag: particlesSimFrag, buffer: 'P', rows: 4, cols: -1, nearest: true, stateless: true }], main: particlesFrag },
  starfield: starfieldFrag,
  metaballs: metaballsFrag,
  mandala: mandalaFrag,
  grid: gridFrag,
  waves: wavesFrag,
  lissajous: lissajousFrag,
  fluid: fluidFrag,
  glitch: glitchFrag,
  rings: ringsFrag,
  fire: fireFrag,
  hexagons: hexagonsFrag,
  dna: dnaFrag,
  lasers: lasersFrag,
  strobegrid: strobegridFrag,
  vortex: vortexFrag,
  terrain: terrainFrag,
  orbits: orbitsFrag,
  shatter: shatterFrag,
  moire: moireFrag,
  pulsecity: pulsecityFrag,
  neonpoly: neonpolyFrag,
  inkflow: inkflowFrag,
  raymarch: raymarchFrag,
  ripples: ripplesFrag,
  ps2towers: ps2towersFrag,
  snowride: snowrideFrag,
  // the terrain is a table, one texel per screen column and slice: a ridge's
  // height does not depend on the pixel's row, so the noise is paid once per
  // column instead of once per pixel (12-25 ms a frame at 4K)
  pulsar: {
    passes: [{ frag: pulsarSimFrag, buffer: 'H', rows: 96, cols: -1, nearest: true, stateless: true }],
    main: pulsarFrag,
  },
  // The simulation pass is listed 8 times: Gray-Scott at one step per frame
  // crawls. ITERS in reaction.sim.frag must match this count.
  reaction: {
    // 360 rows regardless of the projector: the pattern's feature size is set
    // by the grid, so a fraction of the screen would make it finer on a bigger
    // output — the same effect would not look like itself on a 4K wall
    passes: Array.from({ length: 8 }, () => ({ frag: reactionSimFrag, buffer: 'A', rows: 360 })),
    main: reactionFrag,
  },
  spectrum: spectrumFrag,
  truchet: truchetFrag,
  caustics: causticsFrag,
  quasicrystal: quasicrystalFrag,
  gyroid: gyroidFrag,
  stringart: stringartFrag,
  ascii: asciiFrag,
  smoke: {
    // one advection step per frame at a fixed grid: a plume's scale is set by
    // the grid, exactly like the reaction-diffusion one
    passes: [{ frag: smokeSimFrag, buffer: 'S', rows: 320 }],
    main: smokeFrag,
  },
  flash: flashFrag,
  halftone: halftoneFrag,
  spiral: spiralFrag,
  warehouse: warehouseFrag,
  impact: impactFrag,
  barcode: barcodeFrag,
  static: staticFrag,
  cage: cageFrag,
  downpour: downpourFrag,
  cracks: cracksFrag,
  tribal: tribalFrag,
  chevrons: chevronsFrag,
  eclipse: eclipseFrag,
  blinds: blindsFrag,
  bounceball: bounceballFrag,
  pump: pumpFrag,
  roll: rollFrag,
  spaceghost: spaceghostFrag,
  swarm: {
    // 192x192 texels = 36,864 particles on a fixed grid: the count must not
    // change with the projector's aspect ratio. 65k turned the frame into even
    // dust at 1080p — the density is the look, not the number.
    passes: [{ frag: swarmSimFrag, buffer: 'P', rows: 192, cols: 192, nearest: true }],
    build: (u) => buildPointCloud(u, 192, swarmVert, swarmFrag),
  },
  cathedral: cathedralFrag,
  chrome: chromeFrag,
  crystals: crystalsFrag,
  imgbeat: imgbeatFrag,
  beamfield: beamfieldFrag,
  android: androidFrag,
  faces: facesFrag,
  monolith: monolithFrag,
  truss: trussFrag,
  hypercube: hypercubeFrag,
  vaultdoor: vaultdoorFrag,
  pistons: pistonsFrag,
  datacenter: datacenterFrag,
  chainfence: chainfenceFrag,
  turbine: turbineFrag,
  reactor: reactorFrag,
  pipes: pipesFrag,
  isoblocks: isoblocksFrag,
  vegabulge: vegabulgeFrag,
  isocontour: isocontourFrag,
  mycelium: myceliumFrag,
  medusae: medusaeFrag,
  agate: agateFrag,
  macromosh: macromoshFrag,
  pixelsort: pixelsortFrag,
  typeslam: typeslamFrag,
  ringworld: ringworldFrag,
  escher: escherFrag,
  plasmaglobe: plasmaglobeFrag,
  kickworks: kickworksFrag,
  singularity: singularityFrag,
  aurora: auroraFrag,
  armillary: armillaryFrag,
  telemetry: telemetryFrag,
  aegis: aegisFrag,
  titanhand: titanhandFrag,
  kaijustomp: kaijustompFrag,
  robokaiju: robokaijuFrag,
  jackpot: jackpotFrag,
  opticon: opticonFrag,
  chatter: chatterFrag,
  airdancers: airdancersFrag,
  eyewall: eyewallFrag,
  pendulums: pendulumsFrag,
  soundwall: soundwallFrag,
  luckycats: luckycatsFrag,
  mirrorball: mirrorballFrag,
  twistcube: twistcubeFrag,
  rollingmill: rollingmillFrag,
  ladle: ladleFrag,
  gearworks: gearworksFrag,
  weldbots: weldbotsFrag,
  panopticon: panopticonFrag,
  hourglass: hourglassFrag,
  anchorchain: anchorchainFrag,
  zipper: zipperFrag,
  splitflap: splitflapFrag,
  rotopress: rotopressFrag,
  domino: dominoFrag,
  countdown: countdownFrag,
  ferrofluid: ferrofluidFrag,
  chladni: chladniFrag,
  serpent: serpentFrag,
  moth: mothFrag,
  signage: signageFrag,
  slicer: slicerFrag,
  pictocrew: pictocrewFrag,
  blackflag: blackflagFrag,
  scrapmagnet: scrapmagnetFrag,
  crownsplash: crownsplashFrag,
  engraving: engravingFrag,
  fluxlines: fluxlinesFrag,
  ribbons: ribbonsFrag,
  storm: stormFrag,
  // drawn into a half-size buffer and upscaled: the raymarch crawls along the
  // fractal's surface and cost ~22 ms a frame at 1080p, over the 60 fps
  // budget on its own (75% was still too slow on a 4K output, where the
  // buffer alone was 4.7 Mpx). Same framing (uResolution is the buffer's),
  // a quarter of the GPU work, softer — the upscale sharpens a touch.
  mandelbulb: { passes: [{ frag: mandelbulbFrag, buffer: 'M', scale: 0.5, stateless: true }], main: upscaleFrag },
  // 768x768 = 589,824 points, positioned analytically in the vertex shader:
  // no simulation buffer, so the cost is vertex ALU plus additive fill. The
  // count is the ceiling on integrated GPUs; the sprites are 1.5-8 px.
  galaxy: { build: (u) => buildPointCloud(u, 768, galaxyVert, galaxyFrag) },
  // a loaded 3D model (or the procedural default); see meshModel.ts
  mesh: { build: buildMesh },
}

const DEFAULT_COLORS: [string, string, string] = ['#00ff88', '#ff00ff', '#4444ff']

/** Declared by three.js in the prefix of every ShaderMaterial fragment */
const THREE_NAMES = ['viewMatrix', 'cameraPosition', 'isOrthographic', 'luminance']

/**
 * The THREE_NAMES a fragment declares for itself, at global scope: a local or a
 * parameter of that name only shadows three's, which may still be in use.
 */
function ownThreeNames(frag: string): string[] {
  const code = frag.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, ' ')
  let top = code.replace(/^[ \t]*#(?:\\\r?\n|.)*/gm, ' ')
  // bodies and argument lists, from the innermost out
  for (let prev = ''; prev !== top;) { prev = top; top = top.replace(/\{[^{}]*\}|\([^()]*\)/g, ' ') }
  return THREE_NAMES.filter(n => new RegExp(`(\\w\\s+|[\\],]\\s*)${n}\\b`).test(top)
    || new RegExp(`#[ \\t]*define[ \\t]+${n}\\b`).test(code))
}

/** Somebody else's file (ISF, plugin, preset, set): a label that is not text throws in React */
const textLabels = (defs: EffectParam[]) => defs.map(d => typeof d.label === 'string' ? d : { ...d, label: String(d.key) })

export class Engine {
  private renderer: THREE.WebGLRenderer
  private camera: THREE.OrthographicCamera
  private scene: THREE.Scene
  private quad: THREE.Mesh
  private clock: THREE.Clock

  // Render targets
  private rtA: THREE.WebGLRenderTarget
  private rtB: THREE.WebGLRenderTarget
  private rtPrev: THREE.WebGLRenderTarget
  private rtDeckB: THREE.WebGLRenderTarget
  private rtFreeze: THREE.WebGLRenderTarget
  private rtAccum: THREE.WebGLRenderTarget      // motion blur history (ping)
  private rtAccum2: THREE.WebGLRenderTarget     // motion blur history (pong)
  private rtBloomA: THREE.WebGLRenderTarget     // half-res bloom buffers
  private rtBloomB: THREE.WebGLRenderTarget
  // rgb-delay history: three half-res slots advanced every `stride` frames
  private rtDelay: THREE.WebGLRenderTarget[] = []
  private rgbDelayHead = 0
  private rgbDelayTick = 0
  private rgbDelayLastFrame = -2
  // Last frame each history target was fed. A gap means it holds a picture
  // from whenever it was last on (minutes ago, or before a blackout/freeze).
  private feedbackLastFrame = -2
  private motionBlurLastFrame = -2
  private deckBLastFrame = -2
  private bOnlyLastFrame = -2     // last frame drawn by deck B alone: straight to rtA, rtDeckB untouched

  // Post processing
  private postScene: THREE.Scene
  private postQuad: THREE.Mesh

  // Reusable passthrough material (avoid per-frame allocations)
  private passthroughMaterial: THREE.ShaderMaterial
  private cameraMaterial: THREE.ShaderMaterial
  /** Master camera. Neutral means the pass does not run at all. */
  private cameraState: CameraState = { ...CAMERA_NEUTRAL }
  /** Audio impact layer: state travels in the snapshot, the runtime is per-window */
  private impactState: ImpactState = { ...IMPACT_DEFAULT }
  private lineBoost = LINE_BOOST_DEFAULT
  private presence = PRESENCE_DEFAULT
  private impactRt = newImpactRuntime()
  private impactOut: ImpactOut = IMPACT_NEUTRAL

  // Current state
  private currentEffect: EffectId = 'tunnel'
  private mainMaterial: THREE.ShaderMaterial
  private postMaterials: Map<PostId, THREE.ShaderMaterial> = new Map()
  /** Ordered post-FX chain — order matters as much as which effects are on */
  private postChain: { id: PostId; amount: number }[] = [{ id: 'bloom', amount: 1 }]

  // Projection mapping: 4 corners (TL,TR,BR,BL) in 0..1 output space.
  // Per window, like the slice: it reaches an output with its OutputCfg, never
  // in the state snapshot — the snapshot is the show, the corners are the wall.
  private keystone: number[] = [0, 0, 1, 0, 1, 1, 0, 1]

  // Dynamic resolution: heavy shaders (ISF raymarchers) drop the render-target
  // scale until the frame rate holds, then climb back when there's headroom
  private perfScale = 1
  private perfEmaMs = 16.7
  private framePeriodMs = 1000 / 60
  private simSteps = 1   // 60 Hz steps per frame of whatever has a memory: simulations, feedback, motion blur, rgb-delay
  private perfLastNow = 0
  private perfCooldown = 300 // ~5s warmup: boot + output-window spawn jank must not downscale
  private perfSpikeLast = false
  private perfCeil = 1          // a scale this effect already failed to hold: do not try it again
  private perfCeilLoad = ''     // the load that set it (see perfLoad)
  private perfLoadSeen = ''
  private perfLoadFrames = 0    // frames with the load unchanged
  private perfClimbAt = 0       // frames since the last climb, to tell a failed climb from new load

  // Deck B + crossfader
  private deckBEffect: EffectId = 'plasma'
  private deckBMaterial: THREE.ShaderMaterial | null = null
  private crossfade = 0            // 0 = deck A only, 1 = full B
  private blendMode: BlendMode = 'mix'
  private maskSoft = 0.25
  private deckMixMaterial!: THREE.ShaderMaterial
  // Deck B as video (Q4). One <video> per window; the control decides the clip,
  // the output mirrors it from the snapshot and seeks to the beat grid.
  private videoDeck: VideoDeck = { ...VIDEO_DECK_DEFAULT }
  // The Auto VJ's clip: a push of the mix towards deck B, on top of `crossfade`
  // and `videoDeck.enabled`, which stay what the user set (looks, settings, undo).
  private clipShow: ClipShow | null = null
  private clipAt = 0
  private clipK = 0            // 0 = the user's mix, 1 = the clip alone
  private clipReady = false    // the current clip has a frame to show
  private meshModel: { name: string; path: string } | null = null
  private meshLoading = ''
  private meshShown: { name: string; path: string } | null = null   // the last model that loaded
  private imgbeatImages: { name: string; path: string }[] = []
  private imgbeatLoading = ''
  // one uniform pair shared by every imgbeat material: swapping .value reaches them all
  private imgbeatU: { tImgs: THREE.IUniform; uImgCount: THREE.IUniform } = { tImgs: { value: null }, uImgCount: { value: 0 } }
  private deckVideo: HTMLVideoElement | null = null
  private deckVideoTex: THREE.VideoTexture | null = null
  private deckVideoPath = ''        // what the <video> is loading/playing
  private deckSeq: SequencePlayer | null = null   // deck B clip that is an image sequence
  private deckSeqKey = ''
  private deckVideoSeek = false    // clipStartBeat changed: seek on the next ready frame
  // HAP path: bypasses the <video> element entirely, decoding compressed
  // blocks straight into a THREE.CompressedTexture (see hapContainer.ts / hap.ts)
  private deckHap: HapPlayer | null = null
  private deckHapKey = ''          // clip path the current HapPlayer probed (or is probing)
  // Clips already probed as not HAP: going back to one starts its <video> at
  // once instead of blanking the deck for another probe.
  // shortcut: the output window never clears this (its clip list arrives as a new object every sync), so a file re-exported as HAP under the same path plays there after a restart; key on mtime if that ever matters.
  private deckNotHap = new Set<string>()
  private deckHapTex: THREE.CompressedTexture | null = null
  private deckHapAlphaTex: THREE.CompressedTexture | null = null   // HapM's BC4 alpha plane (as DXT5)
  private hapBlitMaterial: THREE.ShaderMaterial | null = null      // created on the first HAP frame
  private deckHapShownAt = 0       // last hap.show() call, for the slow refresh while the fader is on A
  private deckHapTexTime = -1      // clip time already uploaded to deckHapTex (dedupe re-uploads)
  private hapExtOk = new Map<string, boolean>()   // GL extension -> present? checked once each, lazily
  private prevBarPhase = 0

  // Master stage (always on)
  private masterMaterial!: THREE.ShaderMaterial
  private pixelAvgMaterial!: THREE.ShaderMaterial
  private brightness = 1
  private blackout = false
  private frozen = false
  private freezeRequested = false
  // Output window: what the console wants, and the earliest moment to capture it
  private wantFrozen = false
  private freezeNotBefore = 0
  private grade: Grade = { ...DEFAULT_GRADE }

  // Per-effect parameters (speed/reactivity + custom shader uniforms), audio-mappable
  private paramState: Record<string, Record<string, ParamState>> = {}
  private customParamDefs: EffectParam[] = []
  /** Output window: the source this GPU refused. It rides every snapshot, and each retry is a full compile */
  private rejectedShader = ''
  private customImageInputs: string[] = []
  /** dataURL per image input — rides the snapshot so the output window matches */
  private customImages: Record<string, string> = {}
  /** Looks recalled so far: a picture still being read belongs to one of them */
  private presetGen = 0
  /** library file per image input, when the picture came from one */
  private customImagePaths: Record<string, string> = {}
  /** Reads a library picture as a data URL for a look's image inputs; set by the control window only */
  readImage: ((path: string, name: string) => Promise<string>) | null = null
  private quadGeometry: THREE.PlaneGeometry
  private postGeometry: THREE.PlaneGeometry
  private customTextures: Record<string, THREE.Texture> = {}
  private whiteTexture: THREE.DataTexture | null = null
  /** Simulation buffers, keyed by the effect material that owns them */
  private chains = new Map<THREE.ShaderMaterial, PassChain>()
  /** Scene of an effect that draws geometry instead of a fullscreen quad */
  private geometries = new Map<THREE.ShaderMaterial, { scene: THREE.Scene; object: THREE.Object3D }>()

  // Audio spectrum as a texture: the scalars (uBass/uMid/uHigh) are five
  // numbers, this is the whole picture. 512 log-spaced bins in .r and the
  // oscilloscope trace in .g, one row, so uSpectrum is sampled as
  // texture2D(uSpectrum, vec2(u, 0.5)) with u = 0..1 = 20Hz..20kHz.
  private static readonly SPECTRUM_BINS = 512
  private spectrumPixels = new Uint8Array(Engine.SPECTRUM_BINS * 4)
  private spectrumTex: THREE.DataTexture | null = null
  // pipes: the pipework walked once a frame on the CPU (pipesWalk.ts), one
  // float texel per chunk header / run; pipesTime is the clock it was built for
  private pipesPixels = new Float32Array(PIPES_TEX_WIDTH * 4)
  private pipesTex: THREE.DataTexture | null = null
  private spriteSheets = new Map<string, THREE.Texture>()
  private pipesTime = NaN
  private pipesEpoch = NaN   // screen the pipe count was latched for
  private pipesN = 0
  private usingCustom = false
  private customShaderSource = ''
  private effectTime = 0     // param-speed-driven clock for effect shaders
  // Beat-roll (S2): the clocks loop over a fraction of a beat. Procedural
  // shaders are functions of time, so looping the time IS replaying the
  // frames — no frame buffer, no second pipeline. Simulations (reaction,
  // smoke, swarm) keep running: there is no time to rewind in a buffer.
  private effectSpeed = 1    // its slope at the last frame (setAudioData)
  private rollDivision = 0   // 0 = off; 4, 8, 16 = quarter, eighth, sixteenth of a beat
  private rollBeatEnd = Infinity   // output window, roll on: the end of the beat the control is looping in
  private rollWallStart = 0
  private rollEffectBase = 0
  private rollBeatBase = 0
  private audioScale = 1     // reactivity multiplier applied to audio uniforms
  // Deck B's own: its effect at default speed and reactivity, whatever deck A's
  // sliders do. asDeckB puts them in place of deck A's while B is drawn.
  private deckB = { effectTime: 0, dTime: 0, audioScale: 1, pipesEpoch: NaN, pipesN: 0 }
  private deckBSpeed = 1
  private rollDeckBBase = 0

  /**
   * The Intensity macro, 0..1. Zero is neutral — the scene is exactly what was
   * set by hand — and raising it pulls the params in INTENSITY_WEIGHTS towards
   * their limit, and the post chain towards fully wet.
   *
   * It is applied where params are *resolved*, never written back, so letting
   * the fader go restores the hand-set values exactly. Under pressure one
   * command beats five sliders, and it must not cost you the five sliders.
   */
  private intensity = 0
  private beatClock = 0      // continuous beat counter driving tempo-synced LFOs

  // Motion blur + bloom helpers
  private motionBlur = 0
  private motionBlurMaterial!: THREE.ShaderMaterial
  private bloomPrefilterMaterial!: THREE.ShaderMaterial
  private blurMaterial!: THREE.ShaderMaterial
  private bloomResolution = new THREE.Vector2(960, 540)

  // Output resolution drives shader math even when the preview renders smaller
  private outputWidth = 1920
  private outputHeight = 1080
  private composed = ''      // size of the whole composition at the last setRenderSize
  // Share of the composition this window shows (setSlice). The composition is
  // drawn at its own size, output / share, or the crop comes out stretched.
  private sliceW = 1
  private sliceH = 1
  private previewFullRes = false

  private colors: THREE.Color[] = [
    new THREE.Color(DEFAULT_COLORS[0]),
    new THREE.Color(DEFAULT_COLORS[1]),
    new THREE.Color(DEFAULT_COLORS[2]),
  ]

  // Color transitions
  private targetColors: THREE.Color[] = [
    new THREE.Color(DEFAULT_COLORS[0]),
    new THREE.Color(DEFAULT_COLORS[1]),
    new THREE.Color(DEFAULT_COLORS[2]),
  ]
  private colorLerpSpeed = 0.04  // per 1/60s, ~0.7s

  // Palette cycling
  private cycleEnabled = false
  private cyclePalettes: [string, string, string][] = []
  private cycleIndex = 0
  private cycleIntervalMs = 8000
  private cycleLastSwitch = 0
  private cycleBeatSync = false
  private cycleBeatCount = 0
  private cycleBeatsPerSwitch = 16

  // Effect transitions
  private transitionType: TransitionType = 'crossfade'
  private transitionDuration = 0.8 // seconds
  private transitionProgress = -1  // -1 = not transitioning
  private transitionFrom: EffectId = 'tunnel'
  /**
   * Type and duration of the transition that is running, taken when it
   * started. The Auto VJ and the idle fade set theirs, call setEffect and put
   * the user's back in the same tick: read live, every frame after the first
   * (and the snapshot for the output window) saw the user's values.
   */
  private transitionLive: { type: TransitionType; duration: number } = { type: 'crossfade', duration: 0 }
  private transitionOldMaterial: THREE.ShaderMaterial | null = null
  private transitionHeld = false  // the outgoing side was already kept once since the last transition that ended
  private transitionOldScale = 1   // the outgoing effect's own reactivity (see audioScale)
  private rtTransition: THREE.WebGLRenderTarget
  private transitionMaterial: THREE.ShaderMaterial
  private transitionBeatSync = false
  private transitionPending: EffectId | null = null
  private transitionPendingType: TransitionType = 'crossfade'
  private transitionPendingSince = 0

  // Overlays
  private overlays: OverlayItem[] = []
  private overlayMaterial: THREE.ShaderMaterial

  public audioAnalyzer: AudioAnalyzer
  private animFrameId = 0
  private disposed = false
  private resolution = new THREE.Vector2(1920, 1080)
  private lastIpcTime = 0
  private lastFrameTime = 0

  // Remote mode: output window — audio arrives via IPC, nothing is sent back
  private remote: boolean
  private pendingBeat = false
  private remoteBpm = 128

  // Smoothed audio values for less jitter
  private smoothBass = 0
  private smoothMid = 0
  private smoothHigh = 0
  private smoothEnergy = 0
  private smoothSub = 0
  private smoothPresence = 0
  private beatPulse = 0
  private beatPhase = 0
  private barPhase = 0
  // Output window: the phase of the last packet, and until when it may be carried on from there
  private sentBarPhase = 0
  private phaseLiveUntil = 0

  // Extended vocabulary: per-band onset pulses + gated clocks
  // (uBassTime advances only while bass is playing — breakdowns freeze it)
  private bassHit = 0
  private midHit = 0
  private highHit = 0
  private bassTime = 0
  private highTime = 0
  // Rate clocks (EffectParam.clock): `<key>Clock` = integral of the param,
  // kept per material in the uniform itself, so each instance integrates the
  // value it is really drawn with — deck A the live one, deck B the default,
  // the outgoing effect of a transition the value it had when it left. A new
  // material starts at 0: that is the reset on effect change. A material that
  // is not drawn (deck B faded out, anything but deck A under blackout or
  // freeze) does not advance; deck A always does, like uTime.
  private rateClocks = new WeakMap<Record<string, THREE.IUniform>, RateClock[]>()
  private heldFedAt = -Infinity   // output window: when the control last sent the held values
  private clockMark = { time: 0, timeB: 0, beat: 0, bass: 0 }   // effectTime / beatClock / bassTime at the last frame
  private dTime = 0   // their advance this frame: negative when a beat roll rewinds,
  private dBeat = 0   // and in the output window it includes the control's corrections
  private dBass = 0   // bassTime's advance: 'bass' rate clocks (N2)

  // State change callback (for syncing to output window)
  public onStateChange: ((state: EngineState) => void) | null = null

  // UI listeners — panels subscribe here so they stay in sync when state
  // changes from ANY surface (phone remote, AutoVJ, hotkeys, presets)
  private stateListeners = new Set<(state: EngineState) => void>()

  /** Subscribe to state changes. Returns an unsubscribe function. */
  onState(fn: (state: EngineState) => void): () => void {
    this.stateListeners.add(fn)
    return () => { this.stateListeners.delete(fn) }
  }

  // Per-frame audio listeners (AutoVJ, playlist beat-advance — fresh beat data, one call per frame)
  private audioFrameListeners = new Set<(beatDetected: boolean, energy: number, bass: number, barPhase: number, bassRaw: number, energyRaw: number, key: Key | null) => void>()
  private bassRaw = 0
  private energyRaw = 0
  private key: Key | null = null

  /** Subscribe to per-frame audio. Returns an unsubscribe function. */
  onAudioFrame(fn: (beatDetected: boolean, energy: number, bass: number, barPhase: number, bassRaw: number, energyRaw: number, key: Key | null) => void): () => void {
    this.audioFrameListeners.add(fn)
    return () => { this.audioFrameListeners.delete(fn) }
  }

  // Track change (Pro DJ Link id or audio heuristics) — the playlist turns its page on it
  private trackChange = new TrackChangeDetector()
  private trackChangeGen = 0
  private trackChangeTempo = ''
  private trackChangeListeners = new Set<(e: TrackChangeEvent) => void>()
  /** the Auto VJ's phase, pushed by App every frame (the Auto VJ lives there) */
  private phase: Phase = 'groove'

  /** Subscribe to track changes. Returns an unsubscribe function. */
  onTrackChange(fn: (e: TrackChangeEvent) => void): () => void {
    this.trackChangeListeners.add(fn)
    return () => { this.trackChangeListeners.delete(fn) }
  }
  getLastTrackChange(): TrackChangeEvent | null { return this.trackChange.last }
  /** A playlist starts: a pause or a change from before it must not turn its first page. */
  resetTrackChange(): void { this.trackChange.reset() }
  notePhase(phase: Phase): void { this.phase = phase }
  /** The player on the network named this track (rekordbox id, or StagelinQ's own) on the followed deck. */
  noteProLinkTrack(trackId: number): void {
    const ev = this.trackChange.feedProLink(trackId, performance.now(), this.audioAnalyzer.getBpmMode() === 'stagelinq' ? 'StagelinQ' : undefined)
    if (ev) this.emitTrackChange(ev)
  }
  private emitTrackChange(ev: TrackChangeEvent): void {
    for (const fn of this.trackChangeListeners) { try { fn(ev) } catch (_) {} }
  }

  constructor(private canvas: HTMLCanvasElement, options: { remote?: boolean } = {}) {
    this.remote = !!options.remote
    this.audioAnalyzer = new AudioAnalyzer()
    this.clock = new THREE.Clock()

    // Fullscreen-quad pipeline: no depth, no stencil, no MSAA — pure fill rate
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(1)
    this.renderer.autoClear = false
    // sRGB output (exposure is a gain in the master pass: no shader here runs three's tone mapping)
    this.renderer.outputColorSpace = THREE.SRGBColorSpace

    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
    this.quadGeometry = new THREE.PlaneGeometry(2, 2)
    this.postGeometry = new THREE.PlaneGeometry(2, 2)

    // Main scene
    this.scene = new THREE.Scene()
    this.mainMaterial = this.createEffectMaterial('tunnel')
    this.quad = new THREE.Mesh(this.quadGeometry, this.mainMaterial)
    this.scene.add(this.quad)

    this.cameraMaterial = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: cameraFrag,
      uniforms: {
        tDiffuse: { value: null },
        uResolution: { value: new THREE.Vector2(1, 1) },
        uZoom: { value: 1 },
        uRotCS: { value: new THREE.Vector2(1, 0) },   // cos, sin of the rotation: once a frame, not per pixel
        uPan: { value: new THREE.Vector2(0, 0) },
        uTile: { value: 1 },
        uPushAmt: { value: 0 },
        uBeat: { value: 0 },
        uShake: { value: new THREE.Vector2(0, 0) },
        uPunch: { value: 1 },
        uWarp: { value: 0 },
        uChroma: { value: 0 },
        uSparkle: { value: 0 },
        uFlash: { value: 0 },
        uTime: { value: 0 },
      },
    })

    // Reusable passthrough (never allocate in render loop)
    this.passthroughMaterial = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: PASSTHROUGH_FRAG,
      uniforms: { tDiffuse: { value: null }, uScale: { value: new THREE.Vector2(1, 1) } }
    })

    this.pixelAvgMaterial = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: PIXEL_AVG_FRAG,
      uniforms: { tDiffuse: { value: null }, uSpan: { value: new THREE.Vector2() }, uTaps: { value: 1 } }
    })

    // Post scene. renderPass() swaps postQuad.material on every pass, so it
    // starts on the shared passthrough: a throwaway material here would be
    // replaced on the first frame and never be reachable to dispose again.
    this.postScene = new THREE.Scene()
    this.postQuad = new THREE.Mesh(this.postGeometry, this.passthroughMaterial)
    this.postScene.add(this.postQuad)

    // Render targets
    const opts: THREE.RenderTargetOptions = {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      depthBuffer: false, // fullscreen quads never depth-test — saves memory + clear bandwidth on every pass
    }
    this.rtA = new THREE.WebGLRenderTarget(1920, 1080, opts)
    this.rtB = new THREE.WebGLRenderTarget(1920, 1080, opts)
    this.rtPrev = new THREE.WebGLRenderTarget(1920, 1080, opts)
    this.rtTransition = new THREE.WebGLRenderTarget(1920, 1080, opts)
    this.rtDeckB = new THREE.WebGLRenderTarget(1920, 1080, opts)
    this.rtFreeze = new THREE.WebGLRenderTarget(1920, 1080, opts)
    this.rtAccum = new THREE.WebGLRenderTarget(1920, 1080, opts)
    this.rtAccum2 = new THREE.WebGLRenderTarget(1920, 1080, opts)
    // half-float: an 8-bit blur quantises the halo into steps the bloom gain then widens (banding)
    this.rtBloomA = new THREE.WebGLRenderTarget(960, 540, { ...opts, type: THREE.HalfFloatType })
    this.rtBloomB = new THREE.WebGLRenderTarget(960, 540, { ...opts, type: THREE.HalfFloatType })
    this.rtDelay = [0, 1, 2].map(() => new THREE.WebGLRenderTarget(960, 540, opts))

    // Deck crossfader
    this.deckMixMaterial = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: deckmixFrag,
      uniforms: {
        tDeckA: { value: null }, tDeckB: { value: null }, uBAlpha: { value: 0 },
        uMix: { value: 0 }, uBlend: { value: 0 },
        uMaskMode: { value: 0 }, uMaskSoft: { value: 0.25 },
        uResolution: { value: this.resolution }, uBass: { value: 0 }, uBeat: { value: 0 },
      }
    })

    // Master grade (always the last pass)
    this.masterMaterial = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: masterFrag,
      uniforms: {
        tDiffuse: { value: null },
        uBrightness: { value: 1 },
        uContrast: { value: this.grade.contrast },
        uSaturation: { value: this.grade.saturation },
        uVignette: { value: this.grade.vignette },
        uLift: { value: this.grade.lift },
        uExposure: { value: this.exposureGain() },
        uWarpOn: { value: false },
        uWarpInv: { value: new THREE.Matrix3() },
        uSrcOff: { value: new THREE.Vector2(0, 0) },
        uSrcScale: { value: new THREE.Vector2(1, 1) },
        uGamma: { value: 1 },
        uOutBright: { value: 1 },
        uPresence: { value: 0 },
        uLimitAmt: { value: 0 },
        tLimit: { value: null },
      }
    })

    // Temporal motion blur
    this.motionBlurMaterial = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: motionblurFrag,
      uniforms: { tDiffuse: { value: null }, tPrev: { value: null }, uAmount: { value: 0 }, uStep: { value: 1 } }
    })

    // Bloom: threshold prefilter + separable blur at half resolution
    this.bloomPrefilterMaterial = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: bloomPrefilterFrag,
      uniforms: { tDiffuse: { value: null }, uThreshold: { value: 0.55 }, uKnee: { value: 0.25 } }
    })
    this.blurMaterial = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: blurFrag,
      uniforms: {
        tDiffuse: { value: null },
        uDirection: { value: new THREE.Vector2(1, 0) },
        uResolution: { value: this.bloomResolution },
        uRadius: { value: 1.5 },
      }
    })

    // Transition material
    this.transitionMaterial = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: transitionFrag,
      uniforms: {
        tOld: { value: null },
        tNew: { value: null },
        uProgress: { value: 0 },
        uType: { value: 0 },
        uResolution: { value: this.resolution },
      }
    })

    // Overlay material
    this.overlayMaterial = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: overlayFrag,
      uniforms: {
        tDiffuse: { value: null },
        tOverlay: { value: null },
        uOpacity: { value: 1.0 },
        uOverlayScale: { value: new THREE.Vector2(1, 1) },
        uOverlayOffset: { value: new THREE.Vector2(0, 0) },
        uDisplace: { value: 0 },
        uBlend: { value: 0 },
      }
    })

    // Init post-processing materials
    this.initPostMaterials()

    // WebGL context loss after hours of GPU load: preventDefault allows the
    // browser to restore the context; three re-uploads resources on restore
    canvas.addEventListener('webglcontextlost', e => {
      e.preventDefault()
      console.error('[Engine] WebGL context LOST — waiting for restore')
      this.dropFlash()   // targets and counters start over on the new context
    })
    canvas.addEventListener('webglcontextrestored', () => {
      console.warn('[Engine] WebGL context restored')
      this.renderer.resetState()
      this.rejectedShader = ''
      // every render target came back empty: a simulation must seed itself
      // again (uFrame 0), and the frozen frame is gone — holding it would
      // hold black. The output window freezes again by itself (see followFreeze).
      for (const chain of this.chains.values()) chain.frames = 0
      this.dropPostHistory()
      this.pixelBusy = false   // a readback that never settled must not hold the LED panel
      for (const o of this.overlays) o._seq?.restore()
      this.deckSeq?.restore()
      if (this.frozen) { this.frozen = false; this.freezeRequested = false; this.freezeNotBefore = performance.now() + 2000; this.emitState() }
    })

    this.handleResize()
    window.addEventListener('resize', this.handleResize)
  }

  private handleResize = () => {
    if (this.remote) {
      // Letterbox: biggest rect with the OUTPUT aspect that fits the window —
      // a resized/windowed output shows black bars instead of stretching.
      // Degenerate sizes MUST NOT reach setSize(): a 0x0 drawing buffer is a
      // permanently black projector if no further resize event ever fires.
      const winW = window.innerWidth
      const winH = window.innerHeight
      // A rAF retry here is NOT reliable: scheduled from the constructor it
      // can be dropped before the render loop exists. renderFrame() re-checks
      // the size every frame instead — see ensureRemoteSize().
      if (!(winW > 1) || !(winH > 1)) return
      const outAspect = this.outputWidth > 0 && this.outputHeight > 0
        ? this.outputWidth / this.outputHeight
        : winW / winH
      let w = winW
      let h = winH
      if (w / h > outAspect) w = Math.round(h * outAspect)
      else h = Math.round(w / outAspect)
      w = Math.max(2, w || winW)
      h = Math.max(2, h || winH)
      this.renderer.setPixelRatio(window.devicePixelRatio || 1)
      this.renderer.setSize(w, h)
      this.setRenderSize(this.outputWidth, this.outputHeight)
      return
    }
    const parent = this.canvas.parentElement
    if (!parent) return
    // Same guard as the output branch: a 0-wide container (panel still laid
    // out, display just woken) would set a 0x0 drawing buffer and the preview
    // stays black until some later resize event happens to fire
    if (!(parent.clientWidth > 1) || !(parent.clientHeight > 1)) return
    // Letterbox the preview too: biggest rect with the OUTPUT aspect inside the
    // container's content box, so a 21:9 wall or a LED strip is shown in its
    // real shape instead of being stretched to the panel.
    const cs = getComputedStyle(parent)
    const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0)
    const padY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0)
    const boxW = Math.max(2, parent.clientWidth - padX)
    const boxH = Math.max(2, parent.clientHeight - padY)
    const aspect = this.outputWidth > 0 && this.outputHeight > 0 ? this.outputWidth / this.outputHeight : boxW / boxH
    let pw = boxW
    let ph = boxH
    if (pw / ph > aspect) pw = Math.round(ph * aspect)
    else ph = Math.round(pw / aspect)
    pw = Math.max(2, pw)
    ph = Math.max(2, ph)
    if (this.previewFullRes) {
      // Drawn at the size of the buffers, shown at the size of the panel. Without
      // perfScale: the canvas must not change size at every step of it.
      const bw = Math.max(pw, Math.round(this.outputWidth * this.capScale(this.outputWidth, this.outputHeight)))
      this.renderer.setSize(bw, Math.round(bw / aspect), false)
      this.canvas.style.width = `${pw}px`
      this.canvas.style.height = `${ph}px`
    } else this.renderer.setSize(pw, ph)
    // Preview keeps the OUTPUT resolution in uResolution, so what you see on the
    // preview is the same framing/scale that goes to the projector.
    this.setRenderSize(this.outputWidth, this.outputHeight)
  }

  /** The reel records the preview canvas: at the panel's size it was a 180 px crop blown up to 1080 */
  setPreviewFullRes(on: boolean) {
    if (on === this.previewFullRes) return
    this.previewFullRes = on
    this.handleResize()
  }

  /** How much a w × h scene shrinks to stay within the pixel ceiling and the GPU's largest texture */
  private capScale(w: number, h: number): number {
    // Preview renders at most 1080p worth of pixels, an output 4K — same look,
    // less GPU. Pixels, not width: a wide wall fits where a tall one does not.
    const cap = this.remote ? 3840 * 2160 : 1920 * 1080
    const side = this.renderer.capabilities.maxTextureSize
    return Math.min(1, Math.sqrt(cap / (w * h)), side / w, side / h)
  }

  /**
   * Set the output resolution. The buffers are capped in preview and scaled by
   * perfScale, so `uResolution` must report the size actually being drawn into:
   * effects read `(gl_FragCoord.xy - uResolution * 0.5) / uResolution.y`, and a
   * uResolution larger than the buffer puts the centre off-screen and shows a
   * zoomed corner. Feature scale is unaffected — every effect normalises by
   * uResolution.y, so the framing is identical at any buffer size.
   * ponytail: pixelate and film grain now follow the buffer (grain becomes
   * genuinely per-pixel, blocks track render scale). If the block size must
   * stay locked to the projector, give those two a logical-resolution uniform.
   */
  setRenderSize(w: number, h: number) {
    this.outputWidth = w
    this.outputHeight = h

    // perfScale kicks in when the GPU can't hold the frame rate.
    const cw = w / this.sliceW, ch = h / this.sliceH
    const scale = this.capScale(cw, ch) * this.perfScale
    const stepOnly = this.composed === `${cw}x${ch}`
    this.composed = `${cw}x${ch}`
    const bw = Math.max(2, Math.round(cw * scale))
    const bh = Math.max(2, Math.round(ch * scale))
    this.resolution.set(bw, bh)
    // resized targets come back empty: the posts that read past frames must
    // refill from the current one (rgb-delay showed plain red). The feedback
    // and motion blur trail restarts all the same.
    if (this.rtA.width !== bw || this.rtA.height !== bh) this.dropPostHistory()

    for (const rt of [this.rtA, this.rtB, this.rtPrev, this.rtTransition, this.rtDeckB, this.rtFreeze, this.rtAccum, this.rtAccum2]) {
      // Resizing an RT discards its contents — the freeze frame must survive
      if (rt === this.rtFreeze && this.frozen) continue
      rt.setSize(bw, bh)
    }
    this.rtBloomA.setSize(Math.max(2, bw >> 1), Math.max(2, bh >> 1))
    this.rtBloomB.setSize(Math.max(2, bw >> 1), Math.max(2, bh >> 1))
    for (const rt of this.rtDelay) rt.setSize(Math.max(2, bw >> 1), Math.max(2, bh >> 1))
    this.bloomResolution.set(bw >> 1, bh >> 1)

    // Simulation buffers follow the render size; fixed grids (rows, cols) mostly
    // come through intact. When the output changes a running simulation restarts,
    // better than sampling a stale aspect ratio. At a perfScale step the picture
    // is the same, only coarser or finer: buffers sized by `scale` (imported
    // multi-pass shaders) are resampled and go on, unless a pass uses single
    // texels as memory.
    const target = this.renderer.getRenderTarget()
    for (const chain of this.chains.values()) {
      let changed = false
      for (const buf of chain.buffers.values()) {
        const [sw, sh] = this.simSize(buf.scale, buf.rows, buf.cols)
        if (sw === buf.read.width && sh === buf.read.height) continue
        if (stepOnly && !chain.fixedPixels) {
          const old = buf.read
          buf.read = this.createSimTarget(buf.scale, buf.rows, buf.cols, old.texture.magFilter === THREE.NearestFilter, old.texture.wrapS)
          this.blit(old.texture, buf.read)
          old.dispose()
        } else buf.read.setSize(sw, sh)
        buf.write.setSize(sw, sh)
        changed = true
      }
      if (!changed) continue    // a fixed grid survives an output change intact
      for (let i = 0; i < chain.defs.length; i++) {
        const b = chain.buffers.get(chain.defs[i].buffer)!
        chain.sizes[i].set(b.read.width, b.read.height)
      }
      if (!stepOnly || chain.fixedPixels) chain.frames = 0
    }
    this.renderer.setRenderTarget(target)
  }

  /** The history targets are empty: the "fed last frame?" checks must say no, even to the frame being drawn now */
  private dropPostHistory() { this.rgbDelayLastFrame = this.feedbackLastFrame = this.motionBlurLastFrame = -2 }

  /** Common uniform block of an effect pass — audio, palette, size, params */
  private effectUniforms(id: EffectId, buffers: string[], size: THREE.Vector2): Record<string, THREE.IUniform> {
    // Curated per-effect uniforms start at their defaults; the render loop
    // drives the ACTIVE effect's ones from param state every frame
    const paramUniforms: Record<string, THREE.IUniform> = {}
    for (const d of this.ownParams(id)) paramUniforms[d.key] = { value: d.default }
    // Simulation buffers: every pass of the effect can read every buffer, and
    // always sees last frame's contents (the write target is a different one)
    for (const name of buffers) {
      paramUniforms[`tBuffer${name}`] = { value: null }
      // a buffer is usually smaller than the screen; its texel size is what a
      // laplacian or a gradient needs, not uResolution
      paramUniforms[`uBuffer${name}Size`] = { value: new THREE.Vector2(1, 1) }
    }
    return this.addRateClocks({
        uTime: { value: 0 },
        uBass: { value: 0 },
        uMid: { value: 0 },
        uHigh: { value: 0 },
        uEnergy: { value: 0 },
        uBeat: { value: 0 },
        uBeatPhase: { value: 0 },
        uBarPhase: { value: 0 },
        uBeatClock: { value: 0 },
        uSpectrum: { value: this.getSpectrumTexture() },
        uSub: { value: 0 },
        uPresence: { value: 0 },
        uBassHit: { value: 0 },
        uLineBoost: { value: this.lineBoost },
        uMidHit: { value: 0 },
        uHighHit: { value: 0 },
        uBassTime: { value: 0 },
        uHighTime: { value: 0 },
        uColor1: { value: this.colors[0] },
        uColor2: { value: this.colors[1] },
        uColor3: { value: this.colors[2] },
      uResolution: { value: size },
      // the frame being drawn, also in a pass whose uResolution is its buffer's
      uFrameSize: { value: this.resolution },
      uFrame: { value: 0 },
      ...paramUniforms,
      ...(id === 'imgbeat' ? this.imgbeatUniforms() : {}),
      ...(id === 'pipes' ? { uPipes: { value: this.getPipesTexture() } } : {}),
      ...(id === 'titanhand' || id === 'kaijustomp' ? {
        uAtlasHero0: { value: this.getSpriteSheet(tokuHero0Url) },
        uAtlasHero1: { value: this.getSpriteSheet(tokuHero1Url) },
        uAtlasHero2: { value: this.getSpriteSheet(tokuHero2Url) },
      } : {}),
      ...(id === 'titanhand' ? { uAtlasHand: { value: this.getSpriteSheet(tokuHandUrl) } } : {}),
      ...(id === 'kaijustomp' ? { uAtlasFoot: { value: this.getSpriteSheet(tokuFootUrl) } } : {}),
      ...(id === 'robokaiju' ? {
        uAtlasRobo: { value: this.getSpriteSheet(tokuRoboUrl) },
        uAtlasKaiju: { value: this.getSpriteSheet(tokuKaijuUrl) },
      } : {}),
      ...(id === 'airdancers' ? { uAtlasTube: { value: this.getSpriteSheet(tokuTubeUrl) } } : {}),
      ...(id === 'chatter' ? { uAtlasTeeth: { value: this.getSpriteSheet(tokuTeethUrl) } } : {}),
      // galaxy: the camera's cos/sin (yaw, tilt) depend on the clocks alone, so
      // applyEffectUniforms computes them once a frame instead of per vertex
      ...(id === 'galaxy' ? { uCamRot: { value: new THREE.Vector4(1, 0, 1, 0) } } : {}),
    }, this.ownParams(id))
  }

  /** Give a uniform block the `<key>Clock` of every rate param in `defs` (none: untouched) */
  private addRateClocks(uniforms: Record<string, THREE.IUniform>, defs: EffectParam[]): Record<string, THREE.IUniform> {
    const list: RateClock[] = []
    for (const def of defs) {
      if (!def.clock || !uniforms[def.key]) continue
      list.push({ def, acc: uniforms[clockUniform(def.key)] = { value: 0 }, rate: uniforms[def.key] })
    }
    if (list.length) this.rateClocks.set(uniforms, list)
    return uniforms
  }

  /** Advance a material's rate clocks by this frame's clock deltas, at the value it is drawn with */
  private stepRateClocks(uniforms: Record<string, THREE.IUniform>) {
    const list = this.rateClocks.get(uniforms)
    if (!list) return
    for (const c of list) c.acc.value = stepRateClock(c.acc.value, c.def, c.rate.value, this.dTime, this.dBeat, this.dBass)
  }

  /** A clock's advance since `prev`. A leap is not motion (the output window's first sync, a restored clock): it must not land in a rate clock. */
  private clockDelta(now: number, prev: number): number {
    const d = now - prev
    return Math.abs(d) > 12 ? 0 : d   // a frame is <= 2 s, so <= 6 of uTime and 10 beats at 300 BPM
  }

  private createEffectMaterial(id: EffectId): THREE.ShaderMaterial {
    // An unknown id passes `undefined` as fragmentShader and three keeps its
    // default_fragment — a full red screen on the projector. Imported presets,
    // remote/OSC commands and restored settings can all carry a stale id.
    // hasOwn: `constructor`, `toString` are truthy on the table's prototype
    if (!Object.hasOwn(EFFECT_SHADERS, id)) id = 'tunnel'
    const def = EFFECT_SHADERS[id]
    const geometry = typeof def === 'object' && 'build' in def ? def : null
    const multi = typeof def === 'object' && 'main' in def ? def : null
    const passes = geometry?.passes ?? multi?.passes ?? []
    const uniforms = this.effectUniforms(id, passes.map(p => p.buffer), this.resolution)

    let mat: THREE.ShaderMaterial
    if (geometry) {
      const built = geometry.build(uniforms)
      mat = built.material
      const scene = new THREE.Scene()
      scene.add(built.object)
      this.geometries.set(mat, { scene, object: built.object })
    } else {
      mat = new THREE.ShaderMaterial({
        vertexShader: FULLSCREEN_VERT,
        fragmentShader: multi ? multi.main : (def as string),
        uniforms,
      })
    }
    if (!this.drawnOnce.has(id)) this.neverDrawn.set(mat, id)
    if (passes.length) {
      this.chains.set(mat, this.createPassChain(passes, (b, size) => this.effectUniforms(id, b, size)))
    }
    return mat
  }

  /** Allocate the simulation buffers and pass materials of a multi-pass effect */
  private createPassChain(
    defs: EffectPass[],
    makeUniforms: (buffers: string[], size: THREE.Vector2) => Record<string, THREE.IUniform>,
  ): PassChain {
    const bufNames = defs.map(p => p.buffer)
    const chain: PassChain = { defs, materials: [], sizes: [], buffers: new Map(), bufList: [], frames: 0, fixedPixels: defs.some(d => readsFixedPixel(d.frag)) }

    for (const pass of defs) {
      if (chain.buffers.has(pass.buffer)) continue
      const scale = pass.scale ?? 1
      const rows = pass.rows ?? 0
      const cols = pass.cols ?? 0
      const near = pass.nearest ?? false
      const wrap = pass.clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping
      chain.buffers.set(pass.buffer, {
        read: this.createSimTarget(scale, rows, cols, near, wrap),
        write: this.createSimTarget(scale, rows, cols, near, wrap),
        scale, rows, cols,
      })
    }
    // the swap in runChain mutates read/write on the same object, so this list stays valid
    for (const [name, buf] of chain.buffers) chain.bufList.push({ tKey: 'tBuffer' + name, sKey: 'uBuffer' + name + 'Size', buf })
    for (const pass of defs) {
      const buf = chain.buffers.get(pass.buffer)!
      const size = new THREE.Vector2(buf.read.width, buf.read.height)
      chain.sizes.push(size)
      chain.materials.push(new THREE.ShaderMaterial({
        vertexShader: FULLSCREEN_VERT,
        fragmentShader: pass.frag,
        uniforms: makeUniforms(bufNames, size),
      }))
    }
    return chain
  }

  /**
   * Simulation buffers are half-float: a cellular simulation feeding itself
   * through 8-bit targets quantises a little every frame, and the error
   * compounds until the pattern dies or explodes.
   */
  private createSimTarget(scale: number, rows: number, cols: number, nearest: boolean, wrap: THREE.Wrapping): THREE.WebGLRenderTarget {
    const [w, h] = this.simSize(scale, rows, cols)
    const filter = nearest ? THREE.NearestFilter : THREE.LinearFilter
    return new THREE.WebGLRenderTarget(w, h, {
      minFilter: filter,
      magFilter: filter,
      format: THREE.RGBAFormat,
      type: THREE.HalfFloatType,
      wrapS: wrap,
      wrapT: wrap,
      depthBuffer: false,
    })
  }

  /**
   * Run the simulation passes of `mat`'s effect (if any) and bind the buffers
   * onto it, so the visible pass reads what the simulation just wrote. Called
   * for every effect material before it is drawn — main deck, deck B, and the
   * outgoing effect during a transition.
   */
  private simSize(scale: number, rows: number, cols: number): [number, number] {
    if (rows > 0 && cols > 0) return [Math.max(2, cols), Math.max(2, rows)]
    if (rows > 0 && cols < 0) return [Math.max(2, this.resolution.x), Math.max(2, rows)]
    if (rows > 0) {
      // the composition's aspect, not resolution's: that one is rounded at every render
      // scale, and one texel of difference restarts the simulation
      const aspect = this.outputWidth / this.sliceW / Math.max(1, this.outputHeight / this.sliceH)
      // a LED ribbon is 100:1 and more: past the GPU's limit the texture is not created
      const width = Math.min(this.renderer.capabilities.maxTextureSize, Math.round(rows * aspect))
      return [Math.max(2, width), Math.max(2, Math.round(rows))]
    }
    return [Math.max(2, Math.round(this.resolution.x * scale)),
            Math.max(2, Math.round(this.resolution.y * scale))]
  }

  private runChain(mat: THREE.ShaderMaterial) {
    const chain = this.chains.get(mat)
    if (!chain) return

    const n = chain.defs.length
    const steps = chain.isf || chain.defs.every(p => p.stateless) ? 1 : this.simSteps
    for (let j = 0; j < n * steps; j++) {
      const i = j % n
      const pm = chain.materials[i]
      if (j < n) this.feedPass(mat, pm)   // the clocks advance once a frame, however many steps
      pm.uniforms.uResolution.value = chain.sizes[i]   // the buffer's size, not the screen's
      pm.uniforms.uFrame.value = chain.frames
      this.bindChainBuffers(pm.uniforms, chain)
      const b = chain.buffers.get(chain.defs[i].buffer)!
      this.renderPass(pm, b.write)
      // Swap straight after the pass that wrote it: a pass never reads the
      // target it is writing (undefined behaviour), and listing the same pass
      // twice then runs two real iterations instead of recomputing the first.
      const t = b.read; b.read = b.write; b.write = t
      if (i === n - 1) chain.frames++
    }

    this.bindChainBuffers(mat.uniforms, chain)
  }

  /** A pass's params and per-frame uniforms */
  private feedPass(mat: THREE.ShaderMaterial, pm: THREE.ShaderMaterial) {
    // params first: applyEffectUniforms integrates the rate clocks from them.
    // A pass's rate clocks are not synced to the output and stall under freeze/blackout while deck A's advance: no stock sim pass reads one today.
    if (mat === this.mainMaterial) this.applyParams(pm)   // params are keyed on deck A: deck B and the outgoing effect keep their own
    else for (const k in pm.uniforms) if (k in mat.uniforms && !k.endsWith('Clock') && typeof mat.uniforms[k].value === 'number') pm.uniforms[k].value = mat.uniforms[k].value   // ...which their passes must see too (the per-frame ones are rewritten just below)
    this.applyEffectUniforms(pm, 0)
  }

  /** Point a material's tBufferX / uBufferXSize uniforms at the chain's current read targets — no strings built per frame */
  private bindChainBuffers(U: Record<string, THREE.IUniform>, chain: PassChain) {
    for (let j = 0; j < chain.bufList.length; j++) {
      const e = chain.bufList[j]
      const u = U[e.tKey]
      if (u) u.value = e.buf.read.texture
      const us = U[e.sKey]
      if (us) us.value.set(e.buf.read.width, e.buf.read.height)
    }
  }

  /** Dispose an effect material together with the simulation buffers it owns */
  private disposeEffectMaterial(mat: THREE.ShaderMaterial | null) {
    if (!mat) return
    this.neverDrawn.delete(mat)
    const chain = this.chains.get(mat)
    if (chain) {
      for (const m of chain.materials) m.dispose()
      for (const b of chain.buffers.values()) { b.read.dispose(); b.write.dispose() }
      this.chains.delete(mat)
    }
    const geo = this.geometries.get(mat)
    if (geo) {
      releaseMesh(geo.object)
      geo.scene.remove(geo.object)
      geo.object.traverse(o => (o as THREE.Mesh).geometry?.dispose())
      this.geometries.delete(mat)
    }
    mat.dispose()
  }

  private initPostMaterials() {
    this.postMaterials.set('bloom', new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: bloomFrag,
      uniforms: {
        tDiffuse: { value: null },
        tBloom: { value: null },
        uStrength: { value: 1.4 },
        uEnergy: { value: 0 },
        uWet: { value: 1 },
      }
    }))

    this.postMaterials.set('rgb-split', new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: rgbsplitFrag,
      uniforms: {
        tDiffuse: { value: null },
        uWet: { value: 1 },
        uAmount: { value: 0.003 },
        uAngle: { value: 0.0 },
        uBass: { value: 0 },
        uBeat: { value: 0 },
      }
    }))

    this.postMaterials.set('chromatic', new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: chromaticFrag,
      uniforms: {
        tDiffuse: { value: null },
        uWet: { value: 1 },
        uStrength: { value: 0.008 },
        uBass: { value: 0 },
        uBeat: { value: 0 },
        uResolution: { value: this.resolution },
      }
    }))

    this.postMaterials.set('feedback', new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: feedbackFrag,
      uniforms: {
        tDiffuse: { value: null },
        uWet: { value: 1 },
        tPrevFrame: { value: this.rtPrev.texture },
        uBass: { value: 0 },
        uBeat: { value: 0 },
        uTime: { value: 0 },
        uStep: { value: 1 },
      }
    }))

    this.postMaterials.set('rgb-delay', new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: rgbdelayFrag,
      uniforms: {
        tDiffuse: { value: null },
        tDelay1: { value: null },
        tDelay2: { value: null },
        uWet: { value: 1 },
      }
    }))

    this.postMaterials.set('filmgrain', new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: filmgrainFrag,
      uniforms: {
        tDiffuse: { value: null },
        uWet: { value: 1 },
        uTime: { value: 0 },
        uEnergy: { value: 0 },
        uResolution: { value: this.resolution },
      }
    }))

    this.postMaterials.set('scanlines', new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: scanlinesFrag,
      uniforms: {
        tDiffuse: { value: null },
        uWet: { value: 1 },
        uTime: { value: 0 },
        uEnergy: { value: 0 },
        uLineBoost: { value: this.lineBoost },
        uResolution: { value: this.resolution },
      }
    }))

    this.postMaterials.set('pixelate', new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: pixelateFrag,
      uniforms: {
        tDiffuse: { value: null },
        uWet: { value: 1 },
        uEnergy: { value: 0 },
        uResolution: { value: this.resolution },
      }
    }))

    this.postMaterials.set('mirror', new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: mirrorFrag,
      uniforms: {
        tDiffuse: { value: null },
        uLevel: { value: 1 },
        uResolution: { value: this.resolution },
      }
    }))

    this.postMaterials.set('invert', new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: invertFrag,
      uniforms: {
        tDiffuse: { value: null },
        uWet: { value: 1 },
      }
    }))

    this.postMaterials.set('displace', new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: displaceFrag,
      uniforms: {
        tDiffuse: { value: null },
        uWet: { value: 1 },
        uBass: { value: 0 },
        uTime: { value: 0 },
        uResolution: { value: this.resolution },
      }
    }))

    this.postMaterials.set('frame-glitch', new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: frameglitchFrag,
      uniforms: {
        tDiffuse: { value: null },
        uWet: { value: 1 },
        uBeat: { value: 0 },
        uHighHit: { value: 0 },
        uTime: { value: 0 },
      }
    }))

    this.postMaterials.set('outline', new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: outlineFrag,
      uniforms: {
        tDiffuse: { value: null },
        uWet: { value: 1 },
        uBeat: { value: 0 },
        uColor1: { value: this.colors[0] },
        uLineBoost: { value: this.lineBoost },
        uResolution: { value: this.resolution },
      }
    }))

    this.postMaterials.set('anamorphic', new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: anamorphicFrag,
      uniforms: {
        tDiffuse: { value: null },
        tBloom: { value: null },
        uWet: { value: 1 },
        uEnergy: { value: 0 },
        uBeat: { value: 0 },
        uColor2: { value: this.colors[1] },
      }
    }))
    this.postMaterials.set('halation', new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: halationFrag,
      uniforms: {
        tDiffuse: { value: null },
        tBloom: { value: null },
        uWet: { value: 1 },
        uBeat: { value: 0 },
        uColor1: { value: this.colors[0] },
      }
    }))
    this.postMaterials.set('godrays', new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: godraysFrag,
      uniforms: {
        tDiffuse: { value: null },
        tBloom: { value: null },
        uWet: { value: 1 },
        uTime: { value: 0 },
        uEnergy: { value: 0 },
        uBeat: { value: 0 },
        uColor1: { value: this.colors[0] },
      }
    }))
    this.postMaterials.set('cinegrade', new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: cinegradeFrag,
      uniforms: {
        tDiffuse: { value: null },
        uWet: { value: 1 },
        uBeat: { value: 0 },
        uColor1: { value: this.colors[0] },
        uColor3: { value: this.colors[2] },
      }
    }))
    this.postMaterials.set('tiltshift', new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: tiltshiftFrag,
      uniforms: {
        tDiffuse: { value: null },
        uWet: { value: 1 },
        uEnergy: { value: 0 },
        uResolution: { value: this.resolution },
      }
    }))
  }

  // ---- Public API ----

  /**
   * `immediate` skips the beat-sync queue. The Auto VJ and the idle fade pick
   * their own moment (a downbeat, the drop) and set the scene's params right
   * after: queued, those landed on the effect that was still on air.
   * `transition` is the type for this change alone, the user's setting stays.
   */
  setEffect(id: EffectId, opts?: { immediate?: boolean; transition?: TransitionType }) {
    if (!Object.hasOwn(EFFECT_SHADERS, id)) return   // stale id from a preset/remote/settings
    // re-picking what is on air cancels a queued effect, or it fires on the next beat.
    // Under a custom shader the same id is a real change: it leaves custom mode.
    if (!this.usingCustom && id === this.currentEffect) { this.transitionPending = null; return }

    // If beat-sync is on and no beat right now, queue the transition
    if (this.transitionBeatSync && !opts?.immediate) {
      this.transitionPending = id
      this.transitionPendingType = opts?.transition ?? this.transitionType
      this.transitionPendingSince = performance.now()
      return
    }

    this.startTransition(id, opts?.transition)
  }

  private cancelCurrentTransition() {
    // Clean up any in-progress transition before starting a new one
    if (this.transitionOldMaterial) {
      this.disposeEffectMaterial(this.transitionOldMaterial)
      this.transitionOldMaterial = null
    }
    this.transitionProgress = -1
    this.transitionPending = null
  }

  private startTransition(id: EffectId, type = this.transitionType) {
    this.transitionPending = null

    // perfScale is global, not per-effect: a heavy effect can crash it to 30%
    // and the slow climb-back (updatePerfScale) leaves the NEXT effect stuck
    // at that resolution for up to a minute even if it's cheap. Give every
    // new effect a clean shot at near-full res; the crash-detector re-engages
    // within a couple of frames if this one turns out to be heavy too.
    this.perfCeil = 1
    if (this.perfScale < 1) {
      this.perfScale = Math.min(1, this.perfScale * 1.6)
      this.perfCooldown = 0
      this.setRenderSize(this.outputWidth, this.outputHeight)
    }

    // Built before anything below changes: if it throws, currentEffect and
    // mainMaterial still describe what is on screen.
    const next = this.createEffectMaterial(id)
    this.usingCustom = false

    if (this.transitionDuration <= 0) {
      // Instant switch
      this.cancelCurrentTransition()
      this.currentEffect = id
      this.disposeEffectMaterial(this.mainMaterial)
      this.mainMaterial = next
      this.quad.material = this.mainMaterial
      this.emitState()
      return
    }

    // Start transition: keep old material, create new. Interrupting one that has
    // not reached half way, the wall still shows mostly the effect it was leaving:
    // that one stays the outgoing side, or the one just dropped flashed up whole.
    // Once only until a transition ends: a sequence faster than half the duration
    // would otherwise sit on its first effect for good.
    if (!this.transitionOldMaterial) this.transitionHeld = false
    if (this.transitionOldMaterial && this.transitionProgress < 0.5 && !this.transitionHeld) {
      this.transitionHeld = true
      this.disposeEffectMaterial(this.mainMaterial)
    } else {
      this.disposeEffectMaterial(this.transitionOldMaterial)
      this.transitionOldMaterial = this.mainMaterial
      this.transitionFrom = this.currentEffect
      this.transitionOldScale = this.audioScale   // still the last frame's, so the outgoing effect's
    }
    this.mainMaterial = next
    this.quad.material = this.mainMaterial
    this.currentEffect = id
    this.transitionProgress = 0
    this.transitionLive = { type, duration: this.transitionDuration }

    // Emit state with transition info for output window. The panels listen
    // too: with a transition > 0 the grid, the "In onda" line and the params
    // stayed on the old effect until some other emit came by.
    this.emitState()
  }

  // ---- Custom Shader API ----

  private lastShaderError: string | null = null
  getLastShaderError(): string | null { return this.lastShaderError }

  /**
   * Compile the material through three.js BEFORE swapping it in — three
   * compiles lazily at first render (with its own GLSL ES 3.0 prelude, so a
   * raw standalone compile is not representative), and a broken shader would
   * spam "useProgram: program not valid" every frame instead of failing here.
   * One throwaway render into a small RT + debug.onShaderError catches it.
   */
  private validateMaterial(mat: THREE.ShaderMaterial): string | null {
    let error: string | null = null
    const prevHandler = this.renderer.debug.onShaderError
    this.renderer.debug.onShaderError = (gl, program, vs, fs) => {
      // the failure can live in the fragment, the vertex, or the LINK stage —
      // "unknown GLSL error" hid every link failure (e.g. varying mismatches)
      const fsLog = (gl.getShaderInfoLog(fs) || '').trim()
      const vsLog = (gl.getShaderInfoLog(vs) || '').trim()
      const progLog = (gl.getProgramInfoLog(program) || '').trim()
      error = fsLog || vsLog || (progLog ? `link: ${progLog}` : 'unknown GLSL error')
    }
    const prevMat = this.quad.material
    this.quad.material = mat
    try {
      this.renderer.setRenderTarget(this.rtBloomB)
      this.renderer.render(this.scene, this.camera)
    } catch (e: any) {
      error = error || e.message
    } finally {
      this.renderer.setRenderTarget(null)
      this.quad.material = prevMat
      this.renderer.debug.onShaderError = prevHandler
    }
    return error
  }

  /** Uniform block of a custom shader pass */
  private customUniforms(defs: EffectParam[], imgs: string[], buffers: string[],
                         size: THREE.Vector2): Record<string, THREE.IUniform> {
    const uniforms: Record<string, THREE.IUniform> = {
        uTime: { value: 0 },
        uBass: { value: 0 },
        uMid: { value: 0 },
        uHigh: { value: 0 },
        uEnergy: { value: 0 },
        uBeat: { value: 0 },
        uBeatPhase: { value: 0 },
        uBarPhase: { value: 0 },
        uBeatClock: { value: 0 },
        uSpectrum: { value: this.getSpectrumTexture() },
        uSub: { value: 0 },
        uPresence: { value: 0 },
        uBassHit: { value: 0 },
        uMidHit: { value: 0 },
        uHighHit: { value: 0 },
        uBassTime: { value: 0 },
        uHighTime: { value: 0 },
        uColor1: { value: this.colors[0] },
        uColor2: { value: this.colors[1] },
      uColor3: { value: this.colors[2] },
      uResolution: { value: size },
      uFrame: { value: 0 },
    }
    // Custom shader params (e.g. from ISF INPUTS) become uniforms driven per-frame
    for (const d of defs) uniforms[d.key] = { value: d.default }
    // Image inputs: previously loaded texture or 1x1 white until the user picks one
    for (const n of imgs) uniforms[n] = { value: this.customTextures[n] ?? this.getWhiteTexture() }
    for (const n of buffers) {
      uniforms[`tBuffer${n}`] = { value: null }
      uniforms[`uBuffer${n}Size`] = { value: new THREE.Vector2(1, 1) }
    }
    return this.addRateClocks(uniforms, defs)   // only a custom param that declares `clock`
  }

  /**
   * Is this very shader already on air? The header counts too: MIN, MAX and
   * DEFAULT are not in the GLSL, and two versions of a plugin can differ only there.
   */
  hasCustomShader(source: string, params?: EffectParam[]): boolean {
    return this.usingCustom && source === this.customShaderSource
      && (!params || JSON.stringify(textLabels(params)) === JSON.stringify(this.customParamDefs))
  }

  /**
   * Load a custom GLSL fragment shader as the active effect. `fresh`: picked by
   * hand, so a different shader starts from its own defaults. Every custom one
   * shares the '__custom__' bucket; looks and snapshots fill it before calling.
   */
  setCustomShader(fragSource: string, params?: EffectParam[], imageInputs?: string[], fresh = false): boolean {
    try {
      const defs = params ? textLabels(params) : this.customParamDefs
      const imgs = imageInputs ?? this.customImageInputs
      const parts = splitCustomPasses(fragSource)
      const bufPasses: EffectPass[] = parts.slice(0, -1).map(p => ({ frag: p.frag, buffer: p.buffer, clamp: p.clamp }))
      const bufNames = bufPasses.map(p => p.buffer)

      const mat = new THREE.ShaderMaterial({
        vertexShader: FULLSCREEN_VERT,
        fragmentShader: parts[parts.length - 1].frag,
        uniforms: this.customUniforms(defs, imgs, bufNames, this.resolution),
      })

      // Every pass is compiled and validated BEFORE anything is swapped in: a
      // broken buffer pass must leave the projector on the shader it had
      const chain = bufPasses.length
        ? this.createPassChain(bufPasses, (b, size) => this.customUniforms(defs, imgs, b, size))
        : null
      if (chain) chain.isf = true
      // three declares four names of its own above every fragment: when the shader
      // declares one too, three's steps aside (one that only uses it keeps it)
      for (const m of [mat, ...chain?.materials ?? []]) {
        const own = ownThreeNames(m.fragmentShader)
        m.defines = Object.fromEntries(own.map(n => [n, 'djg_' + n]))
        m.fragmentShader = own.map(n => `#undef ${n}\n`).join('') + m.fragmentShader
      }
      const t0 = performance.now()
      this.lastShaderError = this.validateMaterial(mat)
        || (chain ? chain.materials.map(m => this.validateMaterial(m)).find(e => e) ?? null : null)
      const ms = performance.now() - t0
      if (ms > SLOW_FIRST_DRAW && !this.drawnOnce.has(fragSource)) { this.drawnOnce.add(fragSource); this.logFirstDraw('custom', ms) }
      if (this.lastShaderError) {
        console.error('[Engine] Custom shader rejected:', this.lastShaderError)
        mat.dispose()
        if (chain) {
          for (const m of chain.materials) m.dispose()
          for (const b of chain.buffers.values()) { b.read.dispose(); b.write.dispose() }
        }
        return false
      }

      this.compiled.add(fragSource)
      // Cancel any in-progress transition
      this.cancelCurrentTransition()
      this.perfCeil = 1   // a new effect: the ceiling the old one hit is not its own (see startTransition)
      this.disposeEffectMaterial(this.mainMaterial)
      this.mainMaterial = mat
      if (chain) this.chains.set(mat, chain)
      this.quad.material = this.mainMaterial
      this.customParamDefs = defs
      this.customImageInputs = imgs
      this.usingCustom = true
      this.invalidateParamDefs()   // same '__custom__' key, different params
      if (fresh && fragSource !== this.customShaderSource) this.paramState['__custom__'] = {}
      this.customShaderSource = fragSource
      this.emitState()
      return true
    } catch (e) {
      console.error('[Engine] Custom shader compile error:', e)
      return false
    }
  }

  /**
   * Projection mapping — 8 values (TL,TR,BR,BL as x,y in 0..1). In the control
   * window this is the preview of the output being aligned; an output window
   * gets its own through setSlice. No emit: it is not part of the snapshot.
   */
  setKeystone(corners: number[]) {
    if (!Array.isArray(corners) || corners.length !== 8) return
    this.keystone = corners.map(v => Math.max(-0.5, Math.min(1.5, v)))
    this.applyKeystone()
  }

  /**
   * Which rectangle of the composition this window presents, and how hard.
   *
   * One show, many outputs: the state snapshot stays the show, and this is the
   * part that is about the *wall* — so it never travels in the snapshot, or
   * every output would end up with the last window's crop.
   *
   * src is x,y,w,h in 0..1 with y measured from the bottom, like uv.
   */
  setSlice(s: { src?: number[]; gamma?: number; brightness?: number; keystone?: number[] }) {
    const u = this.masterMaterial.uniforms
    if (s.keystone) this.setKeystone(s.keystone)
    if (s.src && s.src.length === 4) {
      const [x, y, w, h] = s.src
      // A zero-width slice is a black output that looks exactly like a dead
      // projector: refuse it rather than present it.
      if (w > 0.001 && h > 0.001) {
        u.uSrcOff.value.set(x, y)
        u.uSrcScale.value.set(w, h)
        // only when the share changes: main sends the slice on every keystone or
        // trim tick, and a resize empties the targets
        if (w !== this.sliceW || h !== this.sliceH) {
          this.sliceW = w; this.sliceH = h
          this.setRenderSize(this.outputWidth, this.outputHeight)
        }
      }
    }
    if (typeof s.gamma === 'number') u.uGamma.value = Math.max(0.2, Math.min(4, s.gamma))
    if (typeof s.brightness === 'number') u.uOutBright.value = Math.max(0, Math.min(1, s.brightness))
  }

  private testCard: number | null = null
  private cardTexture: THREE.CanvasTexture | null = null

  /**
   * The test card of output `n` instead of the show, null = the show. Output
   * windows only: everything that copies the console's canvas (reel, recording,
   * thumbnails, pixel map) keeps the show. About the room, so not in the snapshot.
   */
  setTestCard(n: number | null) {
    if (!this.remote || n === this.testCard) return
    this.testCard = n
    this.cardTexture?.dispose(); this.cardTexture = null
  }

  private testCardTexture(n: number): THREE.CanvasTexture {
    const w = this.outputWidth, h = this.outputHeight
    const made = this.cardTexture
    if (made && made.userData.w === w && made.userData.h === h) return made
    made?.dispose()
    const canvas = document.createElement('canvas')
    const k = this.capScale(w, h)
    canvas.width = Math.round(w * k); canvas.height = Math.round(h * k)
    const ctx = canvas.getContext('2d')!
    ctx.scale(canvas.width / w, canvas.height / h)
    drawTestCard(ctx, w, h, n)
    const tex = this.cardTexture = new THREE.CanvasTexture(canvas)
    tex.userData = { w, h }
    return tex
  }

  isKeystoneActive(): boolean {
    const def = [0, 0, 1, 0, 1, 1, 0, 1]
    return this.keystone.some((v, i) => Math.abs(v - def[i]) > 0.0005)
  }

  private applyKeystone() {
    const u = this.masterMaterial.uniforms
    if (!this.isKeystoneActive()) { u.uWarpOn.value = false; return }
    // Heckbert: unit square (0,0)(1,0)(1,1)(0,1) → quad TL,TR,BR,BL.
    // vUv has y=0 at the BOTTOM, so map BL,BR,TR,TL in that order.
    const [tlx, tly, trx, try_, brx, bry, blx, bly] = this.keystone
    // corners in uv space (flip y: screen top = uv y 1)
    const x0 = blx, y0 = 1 - bly   // uv (0,0)
    const x1 = brx, y1 = 1 - bry   // uv (1,0)
    const x2 = trx, y2 = 1 - try_  // uv (1,1)
    const x3 = tlx, y3 = 1 - tly   // uv (0,1)
    const dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2
    const sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3
    const den = dx1 * dy2 - dx2 * dy1
    if (Math.abs(den) < 1e-9) { u.uWarpOn.value = false; return }
    const g = (sx * dy2 - dx2 * sy) / den
    const h = (dx1 * sy - sx * dy1) / den
    const a = x1 - x0 + g * x1
    const b = x3 - x0 + h * x3
    const c = x0
    const d = y1 - y0 + g * y1
    const e = y3 - y0 + h * y3
    const f = y0
    // H maps source uv → warped position; the shader needs the inverse
    const H = new THREE.Matrix3().set(a, b, c, d, e, f, g, h, 1)
    u.uWarpInv.value.copy(H).invert()
    u.uWarpOn.value = true
  }

  private getWhiteTexture(): THREE.DataTexture {
    if (!this.whiteTexture) {
      this.whiteTexture = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1)
      this.whiteTexture.needsUpdate = true
    }
    return this.whiteTexture
  }


  private getSpectrumTexture(): THREE.DataTexture {
    if (!this.spectrumTex) {
      const tex = new THREE.DataTexture(this.spectrumPixels, Engine.SPECTRUM_BINS, 1)
      tex.minFilter = tex.magFilter = THREE.LinearFilter
      tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping
      tex.needsUpdate = true
      this.spectrumTex = tex
    }
    return this.spectrumTex
  }

  /**
   * Pixel-art sprite sheet of an effect (scripts/toku/*.py, yarn gen:sprites), loaded on
   * first use and kept: nearest filtering, no mipmaps, no colour conversion, so
   * the shader reads exactly the texel the artist put there.
   */
  private getSpriteSheet(url: string): THREE.Texture {
    let tex = this.spriteSheets.get(url)
    if (!tex) {
      tex = new THREE.TextureLoader().load(url)
      tex.magFilter = tex.minFilter = THREE.NearestFilter
      tex.generateMipmaps = false
      tex.colorSpace = THREE.NoColorSpace
      tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping
      this.spriteSheets.set(url, tex)
    }
    return tex
  }

  private getPipesTexture(): THREE.DataTexture {
    if (!this.pipesTex) {
      const tex = new THREE.DataTexture(this.pipesPixels, PIPES_TEX_WIDTH, 1, THREE.RGBAFormat, THREE.FloatType)
      tex.minFilter = tex.magFilter = THREE.NearestFilter
      tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping
      tex.needsUpdate = true
      this.pipesTex = tex
    }
    return this.pipesTex
  }

  /**
   * Pack the analyser's raw bins into the texture. The x axis is logarithmic
   * (20Hz → 20kHz): linear bins waste nine tenths of the width on frequencies
   * no club track uses, and squash the whole bass into the first pixels.
   * Each output bin takes the max of the input bins it covers, so a narrow
   * peak survives instead of being averaged away.
   */
  // Bin ranges of the log axis, recomputed only when the analyser's shape
  // changes: they depend on nothing but bin count, bin width and wave length,
  // and 1024 pow() per frame added up on the control window's main thread.
  private specB0 = new Uint16Array(Engine.SPECTRUM_BINS)
  private specB1 = new Uint16Array(Engine.SPECTRUM_BINS)
  private specWi = new Uint16Array(Engine.SPECTRUM_BINS)
  private specBins = -1
  private specHz = -1
  private specWl = -1

  private packSpectrum(freq: Uint8Array, wave: Uint8Array, binHz: number) {
    const N = Engine.SPECTRUM_BINS
    const px = this.spectrumPixels
    const bins = freq.length
    if (!bins || !binHz) return
    if (bins !== this.specBins || binHz !== this.specHz || wave.length !== this.specWl) {
      for (let i = 0; i < N; i++) {
        const f0 = 20 * Math.pow(1000, i / N)
        const f1 = 20 * Math.pow(1000, (i + 1) / N)
        let b0 = Math.floor(f0 / binHz)
        const b1 = Math.min(bins - 1, Math.max(b0, Math.floor(f1 / binHz)))
        if (b0 >= bins) b0 = bins - 1
        this.specB0[i] = b0
        this.specB1[i] = b1
        this.specWi[i] = Math.floor((i / N) * wave.length)
      }
      this.specBins = bins; this.specHz = binHz; this.specWl = wave.length
    }
    const B0 = this.specB0, B1 = this.specB1, WI = this.specWi
    for (let i = 0; i < N; i++) {
      let peak = 0
      for (let b = B0[i], e = B1[i]; b <= e; b++) if (freq[b] > peak) peak = freq[b]
      px[i * 4] = peak
      // waveform: one sample per output bin, centred on 128
      px[i * 4 + 1] = wave.length ? wave[WI[i]] : 128
      px[i * 4 + 3] = 255
    }
    if (this.spectrumTex) this.spectrumTex.needsUpdate = true
  }

  /** Assign a picture (dataURL) to an ISF image input of the active custom shader */
  setCustomImage(name: string, dataUrl: string, path?: string) {
    if (!this.customImageInputs.includes(name)) return
    this.customImages[name] = dataUrl
    if (path) this.customImagePaths[name] = path
    else delete this.customImagePaths[name]
    new THREE.TextureLoader().load(dataUrl, tex => {
      if (this.customImages[name] !== dataUrl) return tex.dispose()   // decoded after a later pick
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping
      this.customTextures[name]?.dispose()
      this.customTextures[name] = tex
      this.bindCustomImage(name, tex)
    })
    this.emitState()
  }

  private bindCustomImage(name: string, tex: THREE.Texture) {
    if (!this.usingCustom) return
    // a multi-pass custom shader reads the picture in its buffer passes too
    const chain = this.chains.get(this.mainMaterial)
    for (const m of chain?.materials ?? []) {
      const cu = m.uniforms[name]
      if (cu) cu.value = tex
    }
    const u = (this.mainMaterial as THREE.ShaderMaterial).uniforms[name]
    if (u) u.value = tex
  }

  /** Back to no picture: they are kept by input name, so another shader's would show */
  private clearCustomImage(name: string) {
    if (!(name in this.customImages)) return
    delete this.customImages[name]
    delete this.customImagePaths[name]
    this.bindCustomImage(name, this.getWhiteTexture())
    this.customTextures[name]?.dispose()
    delete this.customTextures[name]
    this.emitState()
  }

  setTransitionType(type: TransitionType) { this.transitionType = type; this.emitState() }
  getTransitionType(): TransitionType { return this.transitionType }

  setTransitionDuration(seconds: number) { this.transitionDuration = Math.max(0, seconds); this.emitState() }
  getTransitionDuration(): number { return this.transitionDuration }
  isTransitioning(): boolean { return this.transitionProgress >= 0 }

  setTransitionBeatSync(enabled: boolean) { this.transitionBeatSync = enabled; this.emitState() }
  isTransitionBeatSync(): boolean { return this.transitionBeatSync }


  togglePost(id: PostId) {
    const idx = this.postChain.findIndex(p => p.id === id)
    if (idx >= 0) this.postChain.splice(idx, 1)
    else this.postChain.push({ id, amount: 1 })
    this.emitState()
  }

  isPostActive(id: PostId): boolean {
    return this.postChain.some(p => p.id === id)
  }

  /** Replace the whole post-FX chain in one shot (order is preserved) */
  setActivePosts(ids: PostId[], amounts?: Partial<Record<PostId, number>>) {
    this.postChain = [...new Set(ids)]   // each post once, as togglePost: a list of 2000 was 2000 passes per frame
      .filter(id => this.postMaterials.has(id))
      .map(id => { const a = amounts?.[id]; return { id, amount: Number.isFinite(a) ? Math.max(0, Math.min(1, a!)) : 1 } })
    this.emitState()
  }

  /** Wet/dry per post effect (0..1) */
  setPostAmount(id: PostId, amount: number) {
    const entry = this.postChain.find(p => p.id === id)
    if (!entry) return
    entry.amount = Math.max(0, Math.min(1, amount))
    this.emitState()
  }

  /** Move an effect up (-1) or down (+1) in the chain — order changes the look a lot */
  movePost(id: PostId, delta: number) {
    const idx = this.postChain.findIndex(p => p.id === id)
    const next = idx + delta
    if (idx < 0 || next < 0 || next >= this.postChain.length) return
    const [entry] = this.postChain.splice(idx, 1)
    this.postChain.splice(next, 0, entry)
    this.emitState()
  }

  getPostChain(): { id: PostId; amount: number }[] {
    return this.postChain.map(p => ({ ...p }))
  }

  // ---- Per-effect parameters ----

  /**
   * Params of the ACTIVE effect: common engine params + curated/custom uniforms.
   * Cached: the render loop walks this every frame and the two spreads were
   * allocating a pair of arrays per frame for a list that only changes when the
   * effect (or the custom shader) does.
   */
  getParamDefs(): EffectParam[] {
    const key = this.usingCustom ? '__custom__' : this.currentEffect
    if (this.paramDefsKey !== key) {
      this.paramDefsKey = key
      const own = this.usingCustom ? this.customParamDefs : this.ownParams(this.currentEffect)
      // an effect may redefine a common key (e.g. speed with its own range): its def wins, no duplicate row
      this.paramDefsCache = [...COMMON_PARAMS.filter(c => !own.some(d => d.key === c.key) && !(c.key === 'speed' && NO_SPEED.has(key))), ...own]
    }
    return this.paramDefsCache
  }

  private paramDefsKey = ''
  private paramDefsCache: EffectParam[] = []

  /** The cached list is keyed by effect id — a new custom shader keeps the key */
  private invalidateParamDefs() { this.paramDefsKey = '' }

  isUsingCustomShader(): boolean { return this.usingCustom }
  getCustomShaderSource(): string { return this.usingCustom ? this.customShaderSource : '' }
  /** Picture on air per image input, as a data URL */
  getCustomImages(): Record<string, string> { return this.usingCustom ? this.customImages : {} }
  getCustomImageInputs(): string[] { return this.usingCustom ? this.customImageInputs : [] }

  /** An effect's own params; hasOwn, or an id like `constructor` reads a function off the table's prototype */
  private ownParams(id: string): EffectParam[] {
    return Object.hasOwn(EFFECT_PARAMS, id) ? EFFECT_PARAMS[id] : []
  }

  private paramBucket(): Record<string, ParamState> {
    const key = this.usingCustom ? '__custom__' : this.currentEffect
    if (!this.paramState[key]) this.paramState[key] = {}
    return this.paramState[key]
  }

  /** Back to the defaults, unmapped, for the effect on air: a scene sets only the params it names */
  resetParams() {
    this.paramState[this.usingCustom ? '__custom__' : this.currentEffect] = {}
    this.emitState()
  }

  getParamState(key: string): ParamState {
    const bucket = this.paramBucket()
    if (!bucket[key]) {
      const def = this.getParamDefs().find(d => d.key === key)
      bucket[key] = { value: def?.default ?? 0, source: 'none', depth: 0.5 }
    }
    return bucket[key]
  }

  setParamValue(key: string, value: number) {
    const def = this.getParamDefs().find(d => d.key === key)
    if (!def) return
    this.getParamState(key).value = Math.max(def.min, Math.min(def.max, value))
    this.emitState()
  }

  setParamMapping(key: string, source: AudioSource, depth: number, lfoRate?: number) {
    if (!this.getParamDefs().some(d => d.key === key)) return   // the phone can send any key, `__proto__` too
    const st = this.getParamState(key)
    st.source = source
    st.depth = Math.max(-1, Math.min(1, depth))
    if (typeof lfoRate === 'number') st.lfoRate = Math.max(0.25, Math.min(64, lfoRate))
    this.emitState()
  }

  /**
   * Il mapping consigliato di `effect` (recommendedMappings.ts), sui suoi
   * parametri. Scrive nel bucket di quell'effetto e non in quello attivo: con
   * la transizione a tempo l'effetto scelto diventa attivo solo al prossimo
   * beat, e il mapping deve gia' esserci quando arriva.
   *
   * `onlyUnmapped` (il cambio effetto a mano): tocca solo i parametri con
   * sorgente `none`. Un parametro che l'utente, una scena o un look hanno gia'
   * mappato in sessione resta com'e' — il consiglio riempie i vuoti, non
   * sovrascrive. Il pulsante Auto passa `false` e riapplica tutto.
   * Ritorna quanti parametri ha toccato.
   */
  applyRecommendedMapping(effect: string, onlyUnmapped = true): number {
    const defs = [...COMMON_PARAMS, ...this.ownParams(effect)]
    const bucket = (this.paramState[effect] ??= {})
    let n = 0
    for (const [key, rec] of Object.entries(recommendedFor(effect))) {
      const def = defs.find(d => d.key === key)
      if (!def) continue
      const st = (bucket[key] ??= { value: def.default, source: 'none', depth: 0.5 })
      if (onlyUnmapped && st.source !== 'none') continue
      st.source = rec.source
      st.depth = rec.depth
      if (rec.lfoRate) st.lfoRate = rec.lfoRate
      if (typeof rec.value === 'number') st.value = Math.max(def.min, Math.min(def.max, rec.value))
      n++
    }
    if (n) this.emitState()
    return n
  }

  /** Live param value: slider base + Intensity macro + audio/LFO modulation */
  private effParamValue(def: EffectParam): number {
    const st = this.paramBucket()[def.key]
    // clamped here: a look saved before a range was narrowed still carries the old value
    const base = this.withIntensity(def, st ? Math.max(def.min, Math.min(def.max, st.value)) : def.default)
    // a source that is not a string (a hand-written file) or a depth of 0/NaN: no modulation, no throw
    if (!st || typeof st.source !== 'string' || st.source === 'none' || !st.depth) return base

    let mod: number
    if (st.source.startsWith('lfo-')) {
      // Tempo-synced LFO: lfoRate beats per cycle, phase from the beat clock
      const phase = (this.beatClock / (st.lfoRate || 4)) % 1
      mod = st.source === 'lfo-sine' ? 0.5 + 0.5 * Math.sin(phase * Math.PI * 2)
          : st.source === 'lfo-saw' ? phase
          : phase < 0.5 ? 1 : 0 // lfo-square
    } else {
      // switch, not a lookup object: this runs once per mapped param per frame
      // and the object literal was allocating ~500 times a second
      mod = st.source === 'bass' ? this.smoothBass
          : st.source === 'mid' ? this.smoothMid
          : st.source === 'high' ? this.smoothHigh
          : st.source === 'energy' ? this.smoothEnergy
          : st.source === 'beat' ? this.beatPulse
          : 0
    }
    const v = base + mod * st.depth * (def.depthSpan ?? def.max - def.min)
    return Math.max(def.min, Math.min(def.max, v))
  }

  /**
   * Pull one param towards its limit by the macro. A positive weight heads for
   * the maximum, a negative one for the minimum; unlisted params do not move.
   */
  private withIntensity(def: EffectParam, base: number): number {
    return intensityValue(def, base, this.intensity)
  }

  /** Wet of one post effect, pulled towards fully wet by the macro. */
  private wetWithIntensity(amount: number): number {
    return intensityWet(amount, this.intensity)
  }

  /** The Intensity macro, 0..1. 0 = the scene exactly as it was set by hand. */
  setIntensity(v: number) {
    const next = Math.max(0, Math.min(1, v))
    if (next === this.intensity) return
    this.intensity = next
    this.emitState()
  }

  getIntensity(): number { return this.intensity }

  /** Is the camera doing anything? A neutral camera costs nothing at all. */
  private cameraActive(): boolean {
    const c = this.cameraState
    return c.zoom !== 1 || c.rotation !== 0 || c.panX !== 0 || c.panY !== 0
      || c.tile > 1 || c.push !== 0 || impactActive(this.impactOut)
  }

  setCamera(patch: Partial<CameraState>) {
    const c = this.cameraState
    if (typeof patch.zoom === 'number') c.zoom = Math.max(0.2, Math.min(4, patch.zoom))
    if (typeof patch.rotation === 'number') c.rotation = patch.rotation
    if (typeof patch.panX === 'number') c.panX = Math.max(-1, Math.min(1, patch.panX))
    if (typeof patch.panY === 'number') c.panY = Math.max(-1, Math.min(1, patch.panY))
    if (typeof patch.tile === 'number') c.tile = Math.max(1, Math.min(8, Math.round(patch.tile)))
    if (typeof patch.push === 'number') c.push = Math.max(0, Math.min(1, patch.push))
    this.emitState()
  }

  getCamera(): CameraState { return { ...this.cameraState } }

  setImpact(patch: Partial<ImpactState>) {
    this.impactState = sanitizeImpact({ ...this.impactState, ...patch })
    this.emitState()
  }
  getImpact(): ImpactState { return { ...this.impactState } }

  setLineBoost(v: number) {
    const next = sanitizeLineBoost(v)
    if (next === this.lineBoost) return
    this.lineBoost = next
    this.emitState()
  }
  getLineBoost(): number { return this.lineBoost }

  setPresence(v: number) {
    const next = sanitizePresence(v)
    if (next === this.presence) return
    this.presence = next
    this.emitState()
  }
  getPresence(): number { return this.presence }

  /** Back to the identity — the camera's own panic. */
  resetCamera() {
    this.cameraState = { ...CAMERA_NEUTRAL }
    this.emitState()
  }

  // ---- Deck B / crossfader ----

  setDeckBEffect(id: EffectId) {
    if (!Object.hasOwn(EFFECT_SHADERS, id)) return   // stale id from a preset/remote/settings
    // built first: a throw in here must leave the deck on what it had, not on a disposed material
    const next = this.createEffectMaterial(id)
    this.disposeEffectMaterial(this.deckBMaterial)
    this.deckBEffect = id
    this.deckBMaterial = next
    this.emitState()
  }
  getDeckBEffect(): EffectId { return this.deckBEffect }

  /**
   * The Auto VJ puts a clip on, or takes it off, in `seconds` (0 = cut). One
   * state per ramp: every window runs it on its own clock.
   */
  setClipShow(on: boolean, seconds: number, clip?: number) {
    if (clip !== undefined) this.videoDeck = this.patchedDeck({ clip })
    this.clipShow = { on, seconds, at: ++this.clipAt }
    this.clipReady = false
    this.emitState()
  }
  getClipShow(): ClipShow | null { return this.clipShow }
  /** The frame just drawn has the Auto VJ's clip on it, ramps included: the user's crossfader does not say so */
  isClipOnAir(): boolean { return this.clipK > 0 }
  /** A hand on the deck: the Auto VJ's clip goes at once. App sets it to tell the rule. */
  public onDeckHand: (() => void) | null = null
  private dropClipShow() {
    if (this.remote) return   // an output only follows the snapshot
    this.clipShow = null
    this.clipK = 0
    this.onDeckHand?.()
  }
  /** The fader the picture gets: the user's, pushed to B by the Auto VJ's clip */
  private deckMix(): number { return this.crossfade + (1 - this.crossfade) * this.clipK }
  private deckOnVideo(): boolean { return this.videoDeck.enabled || this.clipK > 0 || !!this.clipShow?.on }

  private stepClipShow(dt: number) {
    const show = this.clipShow
    if (!show || this.clipK === (show.on ? 1 : 0)) return
    if (show.on && this.clipK === 0 && !this.clipReady) return   // no black while the file opens
    const step = show.seconds > 0 ? dt / show.seconds : 1
    this.clipK = show.on ? Math.min(1, this.clipK + step) : Math.max(0, this.clipK - step)
  }

  private syncClipShow(next: ClipShow | null) {
    const prev = this.clipShow
    this.clipShow = next
    // a window that just opened starts where the ramp ends
    if (this.remoteStateCount === 1) this.clipK = next?.on ? 1 : 0
    else if (!next || (next.on && prev?.on && next.at !== prev.at)) this.clipK = 0
    if (next?.at !== prev?.at) this.clipReady = false
  }

  /** The current clip's frame, for the picture and for stepClipShow */
  private clipFrame(bpm: number): THREE.Texture | null {
    const tex = this.tickDeckVideo(bpm)
    this.clipReady = !!tex
    return tex
  }

  setCrossfade(v: number) {
    this.dropClipShow()
    this.crossfade = Math.max(0, Math.min(1, v))
    if (this.crossfade > 0 && !this.deckBMaterial) {
      this.deckBMaterial = this.createEffectMaterial(this.deckBEffect)
    }
    this.emitState()
  }
  getCrossfade(): number { return this.crossfade }

  setBlendMode(mode: BlendMode) {
    if (!BLEND_MODES.includes(mode)) return   // stale id from a preset/remote/settings
    this.dropClipShow()
    this.blendMode = mode; this.emitState()
  }
  getBlendMode(): BlendMode { return this.blendMode }
  setMaskSoft(v: number) { this.maskSoft = Math.max(0, Math.min(1, v)); this.emitState() }
  getMaskSoft(): number { return this.maskSoft }

  // ---- 3D model of the `mesh` effect ----

  getMeshModel() { return this.meshModel }

  /** Control window: choose the model (a library path) and tell the output */
  setMeshModelFile(m: { name: string; path: string } | null): Promise<void> {
    const loaded = this.loadMeshModel(m)
    this.emitState()
    return loaded
  }

  /** Both windows: read + parse the file; a bad file leaves the current model alone and rejects */
  private async loadMeshModel(m: { name: string; path: string } | null): Promise<void> {
    const path = m?.path ?? ''
    this.meshModel = m
    if (path === this.meshLoading) return
    this.meshLoading = path
    if (m && path === this.meshShown?.path) return   // back from a file that did not load: still on screen
    if (!m) { this.meshShown = null; setMeshModel(null); return }
    if (!window.api) return   // OBS / browser page: no file access, the default solid stays
    try {
      const buf = await window.api.readFile(m.path)
      const model = await parseModel(buf instanceof ArrayBuffer ? buf : new Uint8Array(buf as any).buffer, m.name)
      if (this.meshLoading === path) { this.meshShown = m; setMeshModel(model) }
    } catch (err) {
      console.error('[Engine] modello 3D illeggibile:', m.name, err)
      // back to the model still on screen, so the same file can be tried again. Not
      // on an output: every snapshot naming the bad file would read it once more
      if (!this.remote && this.meshLoading === path) {
        this.meshModel = this.meshShown
        this.meshLoading = this.meshShown?.path ?? ''
        this.emitState()
      }
      throw err
    }
  }

  // ---- pictures of the `imgbeat` effect ----

  getImgbeatImages() { return this.imgbeatImages }

  /** Control window: choose the pictures (library paths, max 8) and tell the output */
  setImgbeatImages(list: { name: string; path: string }[]) {
    this.loadImgbeat(list)
    this.emitState()
  }

  private imgbeatUniforms() {
    if (!this.imgbeatU.tImgs.value) this.imgbeatU.tImgs.value = this.getWhiteTexture()
    return this.imgbeatU
  }

  /** Both windows: read the files and pack them in one atlas (4x2 cells, each picture letterboxed) */
  private loadImgbeat(list: { name: string; path: string }[]) {
    list = list.slice(0, 8)
    const key = list.map(i => i.path).join('|')
    this.imgbeatImages = list
    if (key === this.imgbeatLoading) return
    this.imgbeatLoading = key
    const u = this.imgbeatUniforms()
    if (!list.length) {
      u.uImgCount.value = 0
      const old = u.tImgs.value as THREE.Texture | null
      u.tImgs.value = this.getWhiteTexture()
      if (old && old !== this.whiteTexture) old.dispose()
      return
    }
    const CELL = 768
    Promise.all(list.map(async (it) => {
      let url = ''
      try {
        const buf = await window.api.readFile(it.path)
        url = URL.createObjectURL(new Blob([buf as any], { type: imageMime(it.name) }))
        const img = new Image()
        img.src = url
        await img.decode()
        return img
      } catch (err) {
        console.error('[Engine] immagine illeggibile:', it.name, err)
        return null
      } finally {
        if (url) URL.revokeObjectURL(url)
      }
    })).then(all => {
      if (this.imgbeatLoading !== key) return
      const bad = list.filter((_, i) => !all[i])
      if (bad.length && !this.remote) {
        this.imgbeatImages = list.filter((_, i) => all[i])
        this.imgbeatLoading = this.imgbeatImages.map(i => i.path).join('|')
        this.emitState()
        this.onMediaError?.(bad.map(i => i.name).join(', '))
      }
      // unreadable pictures are skipped: the readable ones fill consecutive cells
      const imgs = all.filter((i): i is HTMLImageElement => !!i)
      const old = u.tImgs.value as THREE.Texture | null
      if (!imgs.length) {
        u.uImgCount.value = 0
        u.tImgs.value = this.getWhiteTexture()
        if (old && old !== this.whiteTexture) old.dispose()
        return
      }
      const canvas = document.createElement('canvas')
      canvas.width = CELL * 4
      canvas.height = CELL * 2
      const ctx = canvas.getContext('2d')!
      imgs.forEach((img, i) => {
        const w = img.naturalWidth || CELL, h = img.naturalHeight || CELL   // an SVG without size
        const s = Math.min(CELL / w, CELL / h)
        ctx.drawImage(img, (i % 4) * CELL + (CELL - w * s) / 2, Math.floor(i / 4) * CELL + (CELL - h * s) / 2, w * s, h * s)
      })
      const tex = this.pictureTexture(ctx.getImageData(0, 0, canvas.width, canvas.height))
      tex.flipY = false
      tex.generateMipmaps = false
      u.tImgs.value = tex
      u.uImgCount.value = imgs.length
      if (old && old !== this.whiteTexture) old.dispose()
    })
  }

  // ---- Deck B as video playlist (Q4) ----

  getVideoDeck(): VideoDeck { return this.videoDeck }

  /**
   * Patch the playlist; the render loop reconciles the <video> with it.
   * A bare `clip` (UI jump) starts that clip now, on the current beat.
   */
  setVideoDeck(patch: Partial<VideoDeck>) {
    this.dropClipShow()
    this.videoDeck = this.patchedDeck(patch)
    this.emitState()
  }

  private patchedDeck(patch: Partial<VideoDeck>): VideoDeck {
    if (patch.clip !== undefined && patch.clipStartBeat === undefined) patch = { ...patch, clipStartBeat: this.beatClock, bars: 0 }
    const next = clampClip({ ...this.videoDeck, ...patch })
    if (patch.clips) { this.deckClipErrors.clear(); this.deckNotHap.clear() }   // a changed list may fix the clip: report again, probe again
    if (patch.clips && this.deckHap?.status === 'not-hap') this.teardownDeckHap()
    if (next.clip !== this.videoDeck.clip || next.clipStartBeat !== this.videoDeck.clipStartBeat) this.deckVideoSeek = true
    return next
  }

  /** Native BPM defaults to the BPM playing now, so a clip added live runs at rate 1. */
  addVideoClips(files: { name: string; path: string }[]) {
    const bpm = Math.round(this.audioAnalyzer.getData().bpm || 128)
    const clips = [...this.videoDeck.clips, ...files.map(f => ({ path: f.path, name: f.name, bpm }))]
    this.setVideoDeck({ clips, enabled: true })
  }

  /** A frame folder as a clip; plays at `fps`, tempo-locked through the clip's native BPM like a video. */
  addSequenceClip(seq: { name: string; dir: string; paths: string[] }, fps = SEQ_DEFAULT_FPS) {
    const bpm = Math.round(this.audioAnalyzer.getData().bpm || 128)
    const clips = [...this.videoDeck.clips, { path: seq.dir, name: seq.name, bpm, frames: seq.paths, fps }]
    this.setVideoDeck({ clips, enabled: true })
  }

  /** Sequence clip on deck B: the player lives while the clip is current. */
  private tickDeckSeq(clip: VideoClip & { frames: string[] }): THREE.Texture | null {
    if (this.deckVideo && this.deckVideoPath) { this.deckVideo.pause(); this.deckVideo.removeAttribute('src'); this.deckVideoPath = '' }
    // the frames too: a folder imported again has the same path and new converted files
    const key = `${clip.path}|${clip.frames[0]}|${clip.frames.length}`
    if (!this.deckSeq || this.deckSeqKey !== key) {
      this.deckSeq?.dispose()
      const p = new SequencePlayer(clip.frames)
      this.deckSeq = p
      this.deckSeqKey = key
      // was console-only: the wall went blank with no word in the UI
      p.ready().catch(err => this.reportDeckClipError(clip.path, err))
      p.onError = err => this.reportDeckClipError(clip.path, err)
    }
    const p = this.deckSeq
    if (!p.hasFrame) return null
    p.show(frameAtDeck(this.beatClock, this.videoDeck.clipStartBeat, clip.bpm, clip.fps || SEQ_DEFAULT_FPS, p.count))
    return p.texture
  }

  private syncDeckVideo(state: VideoDeck) {
    const wasStart = this.videoDeck.clipStartBeat
    this.videoDeck = restoreFrames(state, this.videoDeck)
    if (state.clipStartBeat !== wasStart) this.deckVideoSeek = true
  }

  /** The <video> lives as long as the deck is in video mode; clips swap its src. Only reached for a clip tickDeckVideo already probed as NOT HAP. */
  private loadDeckClip(path: string) {
    this.deckVideoPath = path
    if (!this.deckVideo) {
      const v = document.createElement('video')
      v.crossOrigin = 'anonymous'   // djg-media is a CORS scheme: without it WebGL refuses the frames
      v.muted = true; v.playsInline = true; v.loop = true
      this.deckVideo = v
      this.deckVideoTex = new THREE.VideoTexture(v)
      this.deckVideoTex.minFilter = THREE.LinearFilter
      this.deckVideoTex.magFilter = THREE.LinearFilter
    }
    const v = this.deckVideo
    // Same streaming protocol as the video overlays (see addVideoOverlay).
    // HAP (every variant) takes the compressed-texture path above instead,
    // before this is ever reached — see hap.ts/hapContainer.ts. ProRes has no
    // GPU-friendly browser path and still fails here.
    v.onerror = () => this.reportDeckClipError(path, 'mp4 H.264 / webm')
    v.src = `djg-media://f/?p=${encodeURIComponent(path)}`
    this.deckVideoSeek = true
    v.play().catch(err => console.error('[Engine] deck video play failed:', err))
  }

  /** Dispose whatever HAP state belongs to a previous clip — called whenever the deck leaves the HAP path. */
  private teardownDeckHap() {
    if (this.deckHap) { this.deckHap.dispose(); this.deckHap = null; this.deckHapKey = '' }
    this.deckHapTex?.dispose(); this.deckHapTex = null; this.deckHapTexTime = -1
    this.deckHapAlphaTex?.dispose(); this.deckHapAlphaTex = null
  }

  /** A clear error beats a silently black HAP clip: Hap7/HapH need BPTC, every other variant S3TC. Each extension is queried once. */
  private hapTextureSupported(hap: HapPlayer): boolean {
    const ext = hap.fourcc === 'Hap7' || hap.fourcc === 'HapH' ? 'EXT_texture_compression_bptc' : 'WEBGL_compressed_texture_s3tc'
    let ok = this.hapExtOk.get(ext)
    if (ok === undefined) { ok = !!this.renderer.extensions.get(ext); this.hapExtOk.set(ext, ok) }
    if (!ok) {
      hap.status = 'error'   // reported once: tickDeckVideo stops here for this clip
      this.reportDeckClipError(hap.path, `HAP ${hap.fourcc}: la GPU/ANGLE non espone ${ext} — questa variante non è riproducibile su questa macchina, converti la clip in Hap1/Hap5 o in H.264`)
    }
    return ok
  }

  /** mipmaps[0].data swap + needsUpdate re-uploads via compressedTexSubImage2D — no per-frame texture realloc. */
  private hapTexture(tex: THREE.CompressedTexture | null, data: Uint8Array, format: THREE.CompressedPixelFormat, w: number, h: number): THREE.CompressedTexture {
    if (!tex || tex.image.width !== w || tex.image.height !== h || tex.format !== format) {
      tex?.dispose()
      tex = new THREE.CompressedTexture([{ data, width: w, height: h }], w, h, format)
      tex.minFilter = THREE.LinearFilter
      tex.magFilter = THREE.LinearFilter
    } else {
      tex.mipmaps![0].data = data
    }
    tex.needsUpdate = true
    return tex
  }

  private uploadHapTexture(hap: HapPlayer) {
    const f = hap.frame
    if (!f || hap.bufferTime === this.deckHapTexTime) return
    // whole 4x4 blocks: WebGL refuses a compressed texture of 1366x768 and the deck
    // stayed black with no error. The data already covers them, uCrop hides the extra.
    const w = Math.ceil(hap.width / 4) * 4, h = Math.ceil(hap.height / 4) * 4
    this.deckHapTex = this.hapTexture(this.deckHapTex, f.data, HAP_THREE_FORMAT[f.format], w, h)
    if (f.alpha) this.deckHapAlphaTex = this.hapTexture(this.deckHapAlphaTex, f.alpha, THREE.RGBA_S3TC_DXT5_Format, w, h)
    const m = this.hapBlitMaterial ??= new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: hapBlitFrag,
      uniforms: { tDiffuse: { value: null }, tAlpha: { value: null }, uMode: { value: 0 }, uCrop: { value: new THREE.Vector2(1, 1) }, uScale: { value: new THREE.Vector2(1, 1) } },
    })
    m.uniforms.uCrop.value.set(hap.width / w, hap.height / h)
    m.uniforms.tDiffuse.value = this.deckHapTex
    m.uniforms.tAlpha.value = f.alpha ? this.deckHapAlphaTex : this.deckHapTex   // never an unbound sampler
    m.uniforms.uMode.value = f.alpha ? 3 : HAP_BLIT_MODE[f.format]
    this.deckHapTexTime = hap.bufferTime
  }

  /** HAP clip on deck B: no <video>, no drift correction needed — every tick picks the sample nearest the beat-grid time directly. */
  private tickDeckHapFrame(hap: HapPlayer, bpm: number, clip: VideoClip): THREE.Texture | null {
    void bpm // HAP has no native playback clock to rate-lock; clipTime() alone places it on the beat grid
    if (!(hap.durationSec > 0) || !this.hapTextureSupported(hap)) return null
    const want = clipTime(this.beatClock, this.videoDeck.clipStartBeat, clip.bpm, hap.durationSec)
    // Fader on A: nobody sees the clip, and every new sample is a fetch, a Snappy
    // decode and an upload in both windows. Keep a slow refresh, never none: a hard
    // cut to B shows for a frame or two a picture at most 250 ms old.
    const now = performance.now()
    if (this.deckMix() > 0.001 || !hap.frame || now - this.deckHapShownAt >= 250) { this.deckHapShownAt = now; hap.show(want) }
    this.uploadHapTexture(hap)
    return this.deckHapTex
  }

  /**
   * Per frame: load the clip the deck wants, run it at the BPM and keep
   * currentTime on the beat grid (followClip). Both windows run this on their own
   * <video>; the output's beatClock arrives over IPC a frame late, and seeks
   * land on a keyframe, so a drift of a few frames between control and
   * projector is expected — anything past a quarter second gets re-seeked.
   *
   * HAP clips (every variant — see hap.ts) bypass the <video> element entirely:
   * sniffing the fourcc takes an async probe (hapContainer.ts), so the first
   * tick(s) on a new clip path show nothing while that's in flight, exactly
   * like a freshly-added image sequence does while its first frame decodes.
   */
  private tickDeckVideo(bpm: number): THREE.Texture | null {
    const d = this.videoDeck
    const clip = this.deckOnVideo() ? d.clips[d.clip] : undefined
    if (!clip) {
      if (this.deckVideo && this.deckVideoPath) { this.deckVideo.pause(); this.deckVideo.removeAttribute('src'); this.deckVideoPath = '' }
      if (this.deckSeq) { this.deckSeq.dispose(); this.deckSeq = null; this.deckSeqKey = '' }
      this.teardownDeckHap()
      return null
    }
    if (clip.frames) { this.teardownDeckHap(); return this.tickDeckSeq(clip as VideoClip & { frames: string[] }) }
    if (this.deckSeq) { this.deckSeq.dispose(); this.deckSeq = null; this.deckSeqKey = '' }

    if (this.deckNotHap.has(clip.path)) this.teardownDeckHap()
    else {
      if (this.deckHapKey !== clip.path) {
        this.teardownDeckHap()
        const p = new HapPlayer(clip.path)
        this.deckHap = p
        this.deckHapKey = clip.path
        // frames unreadable past the player's retry limit (file gone mid-set)
        p.onError = err => this.reportDeckClipError(clip.path, err)
        p.ready()
          .then(() => { if (p.status === 'not-hap' && !p.probeFailed) this.deckNotHap.add(clip.path) })
          .catch(err => this.reportDeckClipError(clip.path, err))
      }
      const hap = this.deckHap!
      if (hap.status === 'pending') return null   // probing the fourcc — same brief blank as a sequence's first frame
      if (hap.status === 'error') return null     // unsupported HAP variant or unreadable frames — already reported once above
      if (hap.status === 'hap') {
        if (this.deckVideo && this.deckVideoPath) { this.deckVideo.pause(); this.deckVideo.removeAttribute('src'); this.deckVideoPath = '' }
        return this.tickDeckHapFrame(hap, bpm, clip)
      }
    }

    // status === 'not-hap': the clip decodes natively — same <video> path as before
    if (clip.path !== this.deckVideoPath) this.loadDeckClip(clip.path)
    const v = this.deckVideo!
    if (v.readyState >= 1 && v.duration > 0) {
      const want = clipTime(this.beatClock, d.clipStartBeat, clip.bpm, v.duration)
      // a seek under way finishes first: restarting it every 250 ms never showed a frame on a slow decoder
      if (!v.seeking) { followClip(v, want, bpm, clip.bpm, this.deckVideoSeek); this.deckVideoSeek = false }
      if (v.paused) v.play().catch(() => {})
    }
    return v.readyState >= 2 ? this.deckVideoTex : null
  }

  // ---- Master ----

  setBrightness(v: number) { this.brightness = Math.max(0, Math.min(1, v)); this.emitState() }
  getBrightness(): number { return this.brightness }

  setBlackout(on: boolean) { this.blackout = on; this.emitState() }
  isBlackout(): boolean { return this.blackout }
  /** With BLACK on, some overlay is still to be seen (master aside) */
  hasOverBlack(): boolean { return this.overlays.some(o => o.visible && staysOnBlack(o) && o.opacity * fadeOf(o) > 0.001) }

  /** On at every start: applySettings leaves the saved value alone. Looks, playlists and PANIC never touch it. */
  setFlashLimit(on: boolean) {
    this.flashLimit = on
    if (!on) this.dropFlash()
    this.emitState()
  }
  isFlashLimit(): boolean { return this.flashLimit }
  /** This window is dimming flashes, or was within the last second */
  isFlashLimiting(): boolean { return !!this.flash?.gate.limiting }

  setFreeze(on: boolean) {
    if (on && !this.frozen) this.freezeRequested = true
    this.frozen = on
    this.emitState()
  }
  isFrozen(): boolean { return this.frozen }

  /**
   * Output window: freeze when the console is frozen, but not before this window
   * has something worth holding. One opened during a freeze captured its first
   * frame: video deck still black, no overlays, simulations at frame 0.
   */
  private followFreeze() {
    if (this.wantFrozen === this.frozen || (this.wantFrozen && performance.now() < this.freezeNotBefore)) return
    this.setFreeze(this.wantFrozen)
  }

  /** Beat-roll: 4, 8 or 16 loops the effect clock over that fraction of a beat; 0 lets it run. */
  setBeatRoll(division: 0 | 4 | 8 | 16) {
    if (division === this.rollDivision) return
    if (division > 0 && this.rollDivision === 0) {
      // the loop starts from the frame on screen now, so the roll stutters
      // on what the room was looking at
      this.rollWallStart = performance.now()
      this.rollEffectBase = this.effectTime
      this.rollDeckBBase = this.deckB.effectTime
      this.rollBeatBase = this.beatClock
    }   // changing the division mid-roll keeps the same start
    this.rollDivision = division
    this.emitState()
  }
  getBeatRoll(): number { return this.rollDivision }
  private phantomOnAir(): boolean {
    return (!this.usingCustom && this.currentEffect === 'opticon') || (this.crossfade > 0.001 && this.deckBEffect === 'opticon')
  }

  setMotionBlur(v: number) { this.motionBlur = Math.max(0, Math.min(0.95, v)); this.emitState() }
  getMotionBlur(): number { return this.motionBlur }

  setGrade(grade: Partial<Grade>) {
    // also out of files and saved settings: a contrast of -1000 or 'x' burned every output, and came back at every start
    this.grade = { ...this.grade }
    for (const key of Object.keys(GRADE_RANGE) as (keyof Grade)[]) {
      const v = grade[key], [min, max] = GRADE_RANGE[key]
      if (Number.isFinite(v)) this.grade[key] = Math.max(min, Math.min(max, v!))
    }
    const u = this.masterMaterial.uniforms
    u.uContrast.value = this.grade.contrast
    u.uSaturation.value = this.grade.saturation
    u.uVignette.value = this.grade.vignette
    u.uLift.value = this.grade.lift
    u.uExposure.value = this.exposureGain()
    this.emitState()
  }
  /** 0.2 floor = UI minimum: MIDI/OSC/phone can send 0, and a 0 (or a missing value) saved while the control was dead must not boot black */
  private exposureGain(): number {
    const e = this.grade.exposure
    return Number.isFinite(e) ? Math.max(0.2, e) / DEFAULT_GRADE.exposure : 1
  }
  getGrade(): Grade { return { ...this.grade } }

  /** Restore a saved settings snapshot (same shape as EngineState). */
  applySettings(state: Partial<EngineState>) {
    // One emit, at the end: App sends the first one at once, and after a console
    // crash the walls got a half restored show (master at full, no post, deck A).
    // The last one used to leave with the transition still at 0, and was saved so.
    this.batch(() => { this.restoreSettings(state); this.emitState() })
  }

  /** applySettings's body: whoever calls it does the emit */
  private restoreSettings(state: Partial<EngineState>) {
    this.dropClipShow()
    const duration = this.transitionDuration
    this.transitionDuration = 0 // switch instantly while restoring
    if (state.customShader) {
      this.setCustomShader(state.customShader, state.customParams || [], state.customImageInputs || [])
      for (const [n, d] of Object.entries(state.customImages || {})) {
        const path = state.customImagePaths?.[n]
        this.setCustomImage(n, d, typeof path === 'string' ? path : undefined)
      }
    }
    else if (state.activeEffect) this.setEffect(state.activeEffect)
    if (state.activePost) this.setActivePosts(state.activePost, state.postAmounts)
    if (state.colors) {
      this.setColors(state.colors[0], state.colors[1], state.colors[2])
      // jump, don't lerp, on boot
      for (let i = 0; i < 3; i++) this.colors[i].copy(this.targetColors[i])
    }
    if (state.deckBEffect) this.setDeckBEffect(state.deckBEffect)
    if (typeof state.crossfade === 'number') this.setCrossfade(state.crossfade)
    if (state.blendMode && BLEND_MODES.includes(state.blendMode)) this.blendMode = state.blendMode
    if (typeof state.maskSoft === 'number') this.maskSoft = state.maskSoft
    if (state.videoDeck) this.videoDeck = clampClip({ ...VIDEO_DECK_DEFAULT, ...state.videoDeck, clip: 0, clipStartBeat: 0, bars: 0 })
    if (state.meshModel !== undefined) {
      const name = state.meshModel?.name ?? ''
      this.loadMeshModel(state.meshModel).catch(() => this.onMediaError?.(name))
    }
    if (state.imgbeatImages) this.loadImgbeat(state.imgbeatImages)
    if (typeof state.brightness === 'number') this.brightness = state.brightness
    if (typeof state.motionBlur === 'number') this.setMotionBlur(state.motionBlur)
    if (state.grade) this.setGrade(state.grade)
    if (state.effectParams) this.paramState = sanitizeEffectParams(state.effectParams)
    if (state.transitionType) this.transitionType = state.transitionType
    if (typeof state.transitionBeatSync === 'boolean') this.transitionBeatSync = state.transitionBeatSync
    if (typeof state.colorSpeed === 'number') this.setColorTransitionSpeed(state.colorSpeed)
    if (typeof state.intensity === 'number') this.intensity = state.intensity
    if (state.camera) this.cameraState = { ...CAMERA_NEUTRAL, ...state.camera }
    if (state.impact) this.impactState = sanitizeImpact(state.impact)
    this.lineBoost = sanitizeLineBoost(state.lineBoost)
    this.presence = sanitizePresence(state.presence)
    if (state.cycle) {
      this.cyclePalettes = state.cycle.palettes || []
      this.cycleIntervalMs = state.cycle.intervalMs
      this.cycleBeatSync = state.cycle.beatSync
      this.cycleBeatsPerSwitch = state.cycle.beatsPerSwitch
      this.setCycleEnabled(state.cycle.enabled)
    }
    // blackout/frozen are deliberately NOT restored — booting into a black
    // screen looks like a crash. Nor is flashLimit: it is back on at every start
    this.transitionDuration = typeof state.transitionDuration === 'number'
      ? state.transitionDuration : duration
  }

  // ---- Remote (output window) API ----

  /** Feed audio received over IPC. Beats are latched so each one is consumed exactly once. */
  setAudioData(data: { phase?: Phase; bass: number; mid: number; high: number; energy: number; beatPulse: number; bpm: number; beatDetected: boolean; beatPhase?: number; barPhase?: number; sub?: number; presence?: number; bassHit?: number; midHit?: number; highHit?: number; beatClock?: number; effectTime?: number; effectTimeB?: number; bassTime?: number; highTime?: number; rateClocks?: RateClockSnapshot; rateClocksB?: RateClockSnapshot; spectrum?: Uint8Array; roll?: boolean }) {
    this.smoothBass = data.bass || 0
    this.smoothMid = data.mid || 0
    this.smoothHigh = data.high || 0
    this.smoothEnergy = data.energy || 0
    this.smoothSub = data.sub || 0
    this.smoothPresence = data.presence || 0
    this.bassHit = data.bassHit || 0
    this.midHit = data.midHit || 0
    this.highHit = data.highHit || 0
    this.beatPulse = data.beatPulse || 0
    this.remoteBpm = data.bpm || 128
    this.beatPhase = data.beatPhase || 0
    this.barPhase = data.barPhase || 0
    // a phase that stands still (closed gate) stays still here too
    this.phaseLiveUntil = this.barPhase !== this.sentBarPhase ? performance.now() + 60 : 0
    this.sentBarPhase = this.barPhase
    const local = { beat: this.beatClock, effect: this.effectTime, effectB: this.deckB.effectTime, bass: this.bassTime, high: this.highTime }
    if (typeof data.beatClock === 'number') this.beatClock = data.beatClock
    // 0.99, not 0.999: hours into a show the uniform's 32 bits would round it up to the next beat
    this.rollBeatEnd = data.roll && typeof data.beatClock === 'number' ? Math.floor(data.beatClock) + 0.99 : Infinity
    if (data.spectrum && data.spectrum.length === this.spectrumPixels.length) {
      this.spectrumPixels.set(data.spectrum)
      if (this.spectrumTex) this.spectrumTex.needsUpdate = true
    }
    if (typeof data.effectTime === 'number') this.effectTime = data.effectTime
    if (typeof data.effectTimeB === 'number') this.deckB.effectTime = data.effectTimeB
    if (typeof data.bassTime === 'number') this.bassTime = data.bassTime
    if (typeof data.highTime === 'number') this.highTime = data.highTime
    // Deck A's rate clocks, when they are for the effect this window is on.
    // The next frame adds the whole advance since the last one, and the part
    // up to this snapshot is already inside the control's value: take it out.
    this.applyRateClockSnapshot(data.rateClocks, this.mainMaterial, this.usingCustom ? '__custom__' : this.currentEffect, this.clockDelta(this.effectTime, this.clockMark.time))
    // Deck B the same way: integrated alone, an output opened mid-show would
    // start it at 0 against the control's accumulated phase.
    this.applyRateClockSnapshot(data.rateClocksB, this.deckBMaterial, this.deckBEffect, this.clockDelta(this.deckB.effectTime, this.clockMark.timeB))
    // After the rate clocks, which need the values as sent: the next frame's
    // delta then carries this correction into them too. A beat roll jumps on
    // purpose and is taken as it comes, or the wall would lose the stutter.
    if (!data.roll) {
      const since = Math.max(0, Math.min(this.clock.getElapsedTime() - this.lastFrameTime, MAX_CLOCK_DT))
      this.beatClock = steerClock(local.beat, data.beatClock, since, this.remoteBpm / 60)
      this.effectTime = steerClock(local.effect, data.effectTime, since, this.effectSpeed)
      this.deckB.effectTime = steerClock(local.effectB, data.effectTimeB, since, this.deckBSpeed)
      this.bassTime = steerClock(local.bass, data.bassTime, since, this.smoothBass)
      this.highTime = steerClock(local.high, data.highTime, since, this.smoothHigh)
    }
    if (data.phase) this.phase = data.phase
    if (data.beatDetected) this.pendingBeat = true
  }

  private applyRateClockSnapshot(rc: RateClockSnapshot | undefined, mat: THREE.ShaderMaterial | null, fx: string, dT: number) {
    const list = rc && mat && rc.fx === fx && this.rateClocks.get(mat.uniforms)
    if (!rc || !list || list.length !== rc.v.length) return
    const dB = this.clockDelta(this.beatClock, this.clockMark.beat)
    const dS = this.clockDelta(this.bassTime, this.clockMark.bass)
    for (let i = 0; i < list.length; i++) {
      const c = list[i], h = rc.h?.[i]
      // the held value first: the clock below is brought back to this window's frame at that slope
      if (c.def.hold && h) { c.held = h; c.rate.value = h.v; this.heldFedAt = performance.now() }
      c.acc.value = stepRateClock(rc.v[i], c.def, c.rate.value, -dT, -dB, -dS)
    }
  }

  /** Apply engine state received over IPC (output window) */
  applyRemoteState(state: EngineState) {
    this.remoteStateCount++
    if (state.effectParams) this.paramState = sanitizeEffectParams(state.effectParams)
    if (state.customShader) {
      // Recompile only when the source actually changed — the shader now
      // rides every snapshot, and validation renders are not free
      if (state.customShader !== this.rejectedShader) {
        this.rejectedShader = ''
        if (!this.hasCustomShader(state.customShader, state.customParams)
          && !this.setCustomShader(state.customShader, state.customParams || [], state.customImageInputs || [])) {
          this.rejectedShader = state.customShader
        }
      }
      if (state.customImages) {
        for (const n of Object.keys(this.customImages)) if (!(n in state.customImages)) this.clearCustomImage(n)
        for (const [n, d] of Object.entries(state.customImages)) {
          if (this.customImages[n] !== d) this.setCustomImage(n, d)
        }
      }
    } else {
      this.rejectedShader = ''
      // Transition params always come from the control window
      if (state.transition) this.transitionType = state.transition.type
      this.transitionDuration = state.transition ? state.transition.duration : 0
      if (state.activeEffect) this.setEffect(state.activeEffect)
    }
    if (typeof state.colorSpeed === 'number') this.setColorTransitionSpeed(state.colorSpeed)
    if (typeof state.intensity === 'number') this.intensity = state.intensity
    if (state.camera) this.cameraState = { ...CAMERA_NEUTRAL, ...state.camera }
    if (state.impact) this.impactState = sanitizeImpact(state.impact)
    this.lineBoost = sanitizeLineBoost(state.lineBoost)
    this.presence = sanitizePresence(state.presence)
    if (state.activePost) this.setActivePosts(state.activePost, state.postAmounts)
    if (state.colors) this.setColors(state.colors[0], state.colors[1], state.colors[2])
    if (this.remoteStateCount === 1) {
      // a window that just opened starts on the show's palette, no lerp from the defaults
      for (let i = 0; i < 3; i++) this.colors[i].copy(this.targetColors[i])
      // shortcut: a fixed 2 s for clips, pictures and simulations to arrive; wait on their loads if a slow disk needs more
      this.freezeNotBefore = performance.now() + 2000
    }

    if (state.deckBEffect && state.deckBEffect !== this.deckBEffect) this.setDeckBEffect(state.deckBEffect)
    if (typeof state.crossfade === 'number') this.setCrossfade(state.crossfade)
    if (state.blendMode && BLEND_MODES.includes(state.blendMode)) this.blendMode = state.blendMode
    if (typeof state.maskSoft === 'number') this.maskSoft = state.maskSoft
    if (state.videoDeck) this.syncDeckVideo(state.videoDeck)
    this.syncClipShow(state.clipShow ?? null)
    if (state.meshModel !== undefined) this.loadMeshModel(state.meshModel).catch(() => { /* logged there */ })
    if (state.imgbeatImages) this.loadImgbeat(state.imgbeatImages)
    if (typeof state.brightness === 'number') this.brightness = state.brightness
    if (typeof state.blackout === 'boolean') this.blackout = state.blackout
    this.flashLimit = state.flashLimit !== false
    if (!this.flashLimit) this.dropFlash()
    if (typeof state.motionBlur === 'number') this.motionBlur = state.motionBlur
    if (typeof state.frozen === 'boolean') { this.wantFrozen = state.frozen; this.followFreeze() }
    if (state.grade) this.setGrade(state.grade)
  }

  setColors(c1: string, c2: string, c3: string) {
    this.targetColors[0].set(c1)
    this.targetColors[1].set(c2)
    this.targetColors[2].set(c3)
    this.emitState()
  }

  /** Set transition speed: 0 = instant, 1 = very slow */
  setColorTransitionSpeed(speed: number) {
    // speed 0..1 → lerpSpeed 1.0 (instant) .. 0.005 (~3s)
    this.colorLerpSpeed = speed <= 0 ? 1.0 : 0.005 + (1.0 - speed) * 0.995
    this.emitState()
  }

  getColorTransitionSpeed(): number {
    if (this.colorLerpSpeed >= 1.0) return 0
    return 1.0 - (this.colorLerpSpeed - 0.005) / 0.995
  }

  // ---- Palette Cycling ----

  setCycleEnabled(enabled: boolean) {
    this.cycleEnabled = enabled
    if (enabled) {
      this.cycleLastSwitch = performance.now()
      this.cycleBeatCount = 0
    }
    this.emitState()   // the phone reads the cycle from the snapshot
  }

  isCycleEnabled(): boolean { return this.cycleEnabled }
  getCyclePalettes(): [string, string, string][] { return this.cyclePalettes }

  setCyclePalettes(palettes: [string, string, string][]) {
    this.cyclePalettes = palettes
    this.cycleIndex = 0
    this.emitState()
  }

  setCycleInterval(ms: number) {
    this.cycleIntervalMs = Math.max(1000, ms)
    this.emitState()
  }

  getCycleInterval(): number { return this.cycleIntervalMs }

  setCycleBeatSync(enabled: boolean) {
    this.cycleBeatSync = enabled
    this.cycleBeatCount = 0
    this.emitState()
  }

  isCycleBeatSync(): boolean { return this.cycleBeatSync }

  setCycleBeatsPerSwitch(beats: number) {
    this.cycleBeatsPerSwitch = Math.max(1, beats)
    this.emitState()
  }

  getCycleBeatsPerSwitch(): number { return this.cycleBeatsPerSwitch }

  private advanceCycle() {
    if (this.cyclePalettes.length < 2) return
    this.cycleIndex = (this.cycleIndex + 1) % this.cyclePalettes.length
    const next = this.cyclePalettes[this.cycleIndex]
    this.targetColors[0].set(next[0])
    this.targetColors[1].set(next[1])
    this.targetColors[2].set(next[2])
    this.cycleLastSwitch = performance.now()
    this.cycleBeatCount = 0
    this.emitState()
  }

  // ---- Overlay API ----

  /**
   * A picture drawn once. From its pixels and not from the canvas: a 2D canvas
   * lives in the GPU process, and after a GPU crash three uploaded it again blank.
   */
  private pictureTexture(pixels: ImageData): THREE.Texture {
    const texture = new THREE.Texture(pixels)
    texture.minFilter = THREE.LinearFilter
    texture.magFilter = THREE.LinearFilter
    texture.needsUpdate = true
    return texture
  }

  async addOverlay(name: string, dataUrl: string, existingId?: string, init?: OverlayInit): Promise<OverlayItem> {
    const id = existingId || `overlay_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
    const isGif = dataUrl.includes('image/gif')

    let texture: THREE.Texture
    let gifFrames: GifFrame[] | undefined
    let aspect = 0

    if (isGif) {
      const decoder = new GifDecoder()
      await decoder.decode(dataUrl)
      gifFrames = decoder.frames
      aspect = decoder.width / decoder.height
      texture = this.pictureTexture(gifFrames[0].imageData)
    } else {
      const img = new Image()
      img.src = dataUrl
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve()
        img.onerror = () => reject(new Error('immagine non valida: ' + name))
      })
      // 4096 covers a full-screen 4K output. A 48 MP photo cost ~200 MB of canvas
      // plus as much of texture, per window; past the canvas limit nothing was drawn.
      const nw = img.naturalWidth, nh = img.naturalHeight
      if (!nw || !nh) throw new Error('immagine senza dimensioni: ' + name)
      const side = Math.max(nw, nh)
      // an SVG is drawn large whatever size it declares: 150 px stretched over the wall were a blur
      const s = Math.min(dataUrl.startsWith('data:image/svg+xml') ? Math.max(1, 2048 / side) : 1, 4096 / side)
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(nw * s))
      canvas.height = Math.max(1, Math.round(nh * s))
      aspect = nw / nh
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      texture = this.pictureTexture(ctx.getImageData(0, 0, canvas.width, canvas.height))
      canvas.width = 0   // up to 64 MB, not needed any more
      // drawn at 0.3 of the screen a big logo skips most of its texels: thin strokes broke up
      texture.minFilter = THREE.LinearMipmapLinearFilter
    }
    texture.premultiplyAlpha = true

    const overlay: OverlayItem = {
      id,
      name,
      dataUrl,
      opacity: init?.opacity ?? 1.0,
      scale: init?.scale ?? 0.3,
      offsetX: init?.offsetX ?? 0,
      offsetY: init?.offsetY ?? 0,
      visible: init?.visible ?? true,
      gifSync: init?.gifSync ?? 'beat',
      displace: init?.displace ?? 0,
      blend: init?.blend, clean: init?.clean, overBlack: init?.overBlack, fade: init?.fade,
      _aspect: aspect,
      _texture: texture,
      _isGif: isGif,
      _gifFrames: gifFrames,
      _gifFrameIndex: 0,
      _gifLastAdvance: performance.now(),
    }

    this.overlays.push(overlay)

    // Sync to output window
    if (!this.remote) {
      try {
        window.api?.sendOverlayAdd({
          id, name, dataUrl, opacity: overlay.opacity,
          scale: overlay.scale, offsetX: overlay.offsetX, offsetY: overlay.offsetY,
          visible: overlay.visible, gifSync: overlay.gifSync, displace: overlay.displace,
          blend: overlay.blend, clean: overlay.clean, overBlack: overlay.overBlack, fade: overlay.fade,
        })
      } catch (_) {}
    }

    return overlay
  }

  /**
   * Add a video file or webcam as an overlay layer. Both windows create their
   * own element from the same source descriptor — no giant blobs over IPC.
   */
  async addVideoOverlay(
    name: string,
    source: { kind: 'video'; path: string } | { kind: 'webcam'; deviceId?: string },
    existingId?: string,
    init?: OverlayInit
  ): Promise<OverlayItem> {
    const id = existingId || `overlay_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
    const video = document.createElement('video')
    video.crossOrigin = 'anonymous'   // as for deck B
    video.muted = true
    video.playsInline = true
    video.loop = true

    if (source.kind === 'webcam') {
      const stream = await navigator.mediaDevices.getUserMedia({
        // without a size Chromium opens 640x480; frameRate because some cameras do 1080p at 5 fps only
        video: {
          width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 },
          ...(source.deviceId && { deviceId: { exact: source.deviceId } }),
        },
        audio: false,
      })
      video.srcObject = stream
      if (!video.videoWidth) await new Promise<void>(resolve => { video.onloadedmetadata = () => resolve() })
    } else {
      // Streamed by main over djg-media:// — reading the file into a Blob meant
      // a full copy in RAM per window (see src/main/index.ts).
      // Reading it also used to REJECT on a missing file, which is what told the
      // caller to warn the user; a src that streams fails silently instead, so
      // wait for the metadata and turn an error back into a rejection.
      video.src = `djg-media://f/?p=${encodeURIComponent(source.path)}`
      await new Promise<void>((resolve, reject) => {
        video.onloadedmetadata = () => resolve()
        video.onerror = () => reject(new Error(`video illeggibile: ${source.path}`))
      })
    }

    await video.play().catch(err => console.error('[Engine] video play failed:', err))

    const texture = new THREE.VideoTexture(video)
    texture.minFilter = THREE.LinearFilter
    texture.magFilter = THREE.LinearFilter
    texture.premultiplyAlpha = true

    const overlay: OverlayItem = {
      id, name, dataUrl: '',
      opacity: 1.0, scale: 1.0, offsetX: 0, offsetY: 0,
      visible: true, gifSync: 'free', displace: 0,
      ...init,
      source,
      _aspect: video.videoWidth / video.videoHeight || 1,
      _texture: texture,
      _isVideo: true,
      _video: video,
    }
    this.overlays.push(overlay)

    if (!this.remote) {
      try {
        window.api?.sendOverlayAdd({
          id, name, dataUrl: '', opacity: overlay.opacity, scale: overlay.scale,
          offsetX: overlay.offsetX, offsetY: overlay.offsetY, visible: overlay.visible,
          blend: overlay.blend, clean: overlay.clean, overBlack: overlay.overBlack, fade: overlay.fade,
          gifSync: overlay.gifSync, displace: overlay.displace, source,
        })
      } catch (_) {}
      this.watchVideoOverlay(overlay, video, source.kind)
    }

    return overlay
  }

  /**
   * Webcam unplugged, or a file gone after it started: the overlay stayed on the
   * wall frozen on its last frame, with no word in the UI. Hide it (the outputs
   * follow) and let App say so — it listens for `djg:overlay-lost`.
   */
  private watchVideoOverlay(overlay: OverlayItem, video: HTMLVideoElement, kind: 'webcam' | 'video') {
    const track = kind === 'webcam' ? (video.srcObject as MediaStream).getVideoTracks()[0] : undefined
    const target: EventTarget = track ?? video
    const type = kind === 'webcam' ? 'ended' : 'error'
    const lost = () => {
      overlay._unwatch?.()
      this.updateOverlay(overlay.id, { visible: false })
      window.dispatchEvent(new CustomEvent('djg:overlay-lost', { detail: { name: overlay.name, kind } }))
    }
    overlay._unwatch = () => { target.removeEventListener(type, lost); overlay._unwatch = undefined }
    target.addEventListener(type, lost)
    if (track?.readyState === 'ended' || video.error) lost()   // already gone while it was starting
  }

  /**
   * A folder of numbered frames as an overlay. Both windows build their own
   * SequencePlayer from the path list (streamed over djg-media, nothing big
   * over IPC); beat-locked loops read the shared beatClock.
   */
  async addSequenceOverlay(
    name: string,
    source: { kind: 'sequence'; paths: string[]; fps: number; beats: number },
    existingId?: string
  ): Promise<OverlayItem> {
    const id = existingId || `overlay_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
    const seq = new SequencePlayer(source.paths)
    try { await seq.ready() } catch (err) { seq.dispose(); throw err }
    seq.texture!.premultiplyAlpha = true   // here, not in the player: deck B draws its own as it is

    const overlay: OverlayItem = {
      id, name, dataUrl: '',
      opacity: 1.0, scale: 1.0, offsetX: 0, offsetY: 0,
      visible: true, gifSync: 'free', displace: 0,
      source, seqFps: source.fps, seqBeats: source.beats,
      _aspect: seq.canvas.width / seq.canvas.height,
      _texture: seq.texture!,
      _seq: seq,
      _seqStart: performance.now(),
    }
    this.overlays.push(overlay)

    if (!this.remote) {
      // left visible, unlike watchVideoOverlay: hidden, it would never ask for its frames again
      seq.onError = () => window.dispatchEvent(new CustomEvent('djg:overlay-lost', { detail: { name: overlay.name, kind: 'sequence' } }))
      try {
        window.api?.sendOverlayAdd({
          id, name, dataUrl: '', opacity: overlay.opacity, scale: overlay.scale,
          offsetX: overlay.offsetX, offsetY: overlay.offsetY, visible: overlay.visible,
          gifSync: overlay.gifSync, displace: overlay.displace, source,
        })
      } catch (_) {}
    }
    return overlay
  }

  /** Text rendered to a canvas, then straight into the normal overlay pipeline. */
  addTextOverlay(
    text: string,
    /** maxWidth: born smaller, if needed, to stay within that part of the screen's width */
    opts?: { font?: string; color?: string; size?: number; maxWidth?: number },
    existingId?: string,
    init?: OverlayInit
  ): OverlayItem {
    const id = existingId || `overlay_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
    const size = opts?.size ?? 120
    const font = `bold ${size}px ${opts?.font ?? 'sans-serif'}`
    const color = opts?.color ?? '#ffffff'
    const letterSpacing = `${Math.round(size * 0.04)}px`

    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')!
    ctx.font = font
    ctx.letterSpacing = letterSpacing
    const pad = Math.round(size * 0.25)
    const w = Math.max(2, Math.ceil(ctx.measureText(text).width) + pad * 2)
    const h = Math.ceil(size * 1.4)
    // a very long sentence is drawn smaller: past the GPU limit the upload fails and nothing shows.
    // 4096 covers a full-screen 4K output, as for the pictures
    const fit = Math.min(1, Math.min(4096, this.renderer.capabilities.maxTextureSize) / w)
    canvas.width = Math.floor(w * fit)
    canvas.height = Math.ceil(h * fit)
    // resizing the canvas resets the context state
    ctx.scale(fit, fit)
    ctx.font = font
    ctx.letterSpacing = letterSpacing
    ctx.fillStyle = color
    ctx.textBaseline = 'middle'
    ctx.fillText(text, pad, h / 2)

    const texture = this.pictureTexture(ctx.getImageData(0, 0, canvas.width, canvas.height))
    texture.premultiplyAlpha = true

    const widest = opts?.maxWidth ? opts.maxWidth * (this.resolution.x / this.resolution.y) / (w / h) : Infinity
    const source = { kind: 'text' as const, text, font: opts?.font, color, size }
    const overlay: OverlayItem = {
      id, name: text, dataUrl: '',
      opacity: init?.opacity ?? 1.0, scale: Math.min(init?.scale ?? 0.3, widest),
      offsetX: init?.offsetX ?? 0, offsetY: init?.offsetY ?? 0,
      visible: init?.visible ?? true, gifSync: init?.gifSync ?? 'free', displace: init?.displace ?? 0,
      blend: init?.blend, clean: init?.clean, overBlack: init?.overBlack, fade: init?.fade,
      source,
      _aspect: w / h,
      _texture: texture,
    }
    this.overlays.push(overlay)

    if (!this.remote) {
      try {
        window.api?.sendOverlayAdd({
          id, name: text, dataUrl: '', opacity: overlay.opacity, scale: overlay.scale,
          offsetX: overlay.offsetX, offsetY: overlay.offsetY, visible: overlay.visible,
          blend: overlay.blend, clean: overlay.clean, overBlack: overlay.overBlack, fade: overlay.fade,
          gifSync: overlay.gifSync, displace: overlay.displace, source,
        })
      } catch (_) {}
    }

    return overlay
  }

  /** Full media teardown — leaked webcam tracks keep the camera hot all night */
  private teardownOverlay(overlay: OverlayItem) {
    overlay._unwatch?.()   // first: stopping the source below is not losing it
    const video = overlay._video
    if (video) {
      video.pause()
      const stream = video.srcObject as MediaStream | null
      stream?.getTracks().forEach(t => t.stop())
      video.srcObject = null
      if (video.src.startsWith('blob:')) URL.revokeObjectURL(video.src)
      video.removeAttribute('src')
    }
    overlay._seq?.dispose()
    overlay._texture?.dispose()
    // the add* methods hand the OverlayItem to the caller, who may keep it:
    // drop the pixels and the decoded GIF frames (tens of MB) now, not when
    // the last reference goes
    overlay._gifFrames = undefined
    overlay._texture = undefined
  }

  removeOverlay(id: string) {
    const idx = this.overlays.findIndex(o => o.id === id)
    if (idx >= 0) {
      this.teardownOverlay(this.overlays[idx])
      this.overlays.splice(idx, 1)
      if (!this.remote) { try { window.api?.sendOverlayRemove(id) } catch (_) {} }
    }
  }

  getOverlays(): OverlayItem[] {
    return this.overlays
  }

  updateOverlay(id: string, updates: Partial<Pick<OverlayItem, 'opacity' | 'scale' | 'offsetX' | 'offsetY' | 'visible' | 'gifSync' | 'displace' | 'seqFps' | 'seqBeats' | 'blend' | 'clean' | 'overBlack' | 'fade'>>) {
    const overlay = this.overlays.find(o => o.id === id)
    if (overlay) {
      Object.assign(overlay, updates)
      if (!this.remote) this.queueOverlayIpc(id, updates)
    }
  }

  private overlayIpcPending = new Map<string, Record<string, unknown>>()
  private overlayIpcTimer = 0

  /**
   * Dragging an overlay slider fires one input event per frame; sending each
   * one straight over IPC was 60 messages a second per slider. The same
   * sliders on the phone were already throttled server-side — this brings the
   * desktop in line. Merged per overlay, flushed at ~30Hz.
   */
  private queueOverlayIpc(id: string, updates: Record<string, unknown>) {
    const prev = this.overlayIpcPending.get(id)
    this.overlayIpcPending.set(id, prev ? { ...prev, ...updates } : { ...updates })
    if (this.overlayIpcTimer) return
    this.overlayIpcTimer = window.setTimeout(() => {
      this.overlayIpcTimer = 0
      for (const [oid, u] of this.overlayIpcPending) {
        try { window.api?.sendOverlayUpdate(oid, u) } catch (_) {}
      }
      this.overlayIpcPending.clear()
    }, 33)
  }

  // ---- Preset API ----

  createPreset(name: string): Preset {
    const amounts: Partial<Record<PostId, number>> = {}
    for (const p of this.postChain) amounts[p.id] = p.amount
    return {
      name,
      effect: this.currentEffect,
      post: this.postChain.map(p => p.id),
      postAmounts: amounts,
      // the target palette, as stateSnapshot: saved mid-lerp it was neither the old nor the new one
      colors: this.targetColors.map(c => '#' + c.getHexString()) as [string, string, string],
      grade: { ...this.grade },
      motionBlur: this.motionBlur,
      deckBEffect: this.deckBEffect,
      crossfade: this.crossfade,
      blendMode: this.blendMode,
      maskSoft: this.maskSoft,
      deckBVideo: this.videoDeck.enabled,
      effectParams: JSON.parse(JSON.stringify(this.paramState)),
      customShader: this.usingCustom ? this.customShaderSource : undefined,
      customParams: this.usingCustom ? this.customParamDefs : undefined,
      customImageInputs: this.usingCustom ? this.customImageInputs : undefined,
      customImagePaths: this.usingCustom ? this.presetImagePaths() : undefined,
    }
  }

  /** As currentImagePaths, plus '' for an input with no picture: left out is one that is not in the library */
  private presetImagePaths(): Record<string, string> | undefined {
    const empty = this.customImageInputs.filter(n => !this.customImages[n]).map(n => [n, ''])
    return empty.length ? { ...Object.fromEntries(empty), ...this.currentImagePaths() } : this.currentImagePaths()
  }

  /** A library file is gone: the picture on air is kept by content, so the session still brings it back */
  forgetImagePath(path: string) {
    const names = Object.keys(this.customImagePaths).filter(n => this.customImagePaths[n] === path)
    if (!names.length) return
    for (const n of names) delete this.customImagePaths[n]
    this.emitState()
  }

  /** The library files behind the active shader's inputs, or undefined when none came from the library */
  private currentImagePaths(): Record<string, string> | undefined {
    const entries = this.customImageInputs.filter(n => this.customImagePaths[n]).map(n => [n, this.customImagePaths[n]])
    return entries.length ? Object.fromEntries(entries) : undefined
  }

  /**
   * A look's pictures, read back from the library. Asynchronous: a picture that
   * lands after another shader, look or pick by hand is thrown away, not put on
   * the wrong one. An empty path means no picture there.
   */
  loadPresetImages(preset: Pick<Preset, 'customShader' | 'customImagePaths'>) {
    const paths = preset.customImagePaths
    const shader = preset.customShader
    // a shader that did not compile left the old one up: its inputs are not this look's
    if (!paths || !this.readImage || !this.usingCustom || this.customShaderSource !== shader) return
    const gen = ++this.presetGen   // the Auto VJ comes here without a look
    for (const [name, path] of Object.entries(paths)) {
      if (typeof path !== 'string' || !this.customImageInputs.includes(name) || this.customImagePaths[name] === path) continue
      if (!path) { this.clearCustomImage(name); continue }
      const before = this.customImages[name]
      this.readImage(path, name)
        .then(url => { if (gen === this.presetGen && this.customImages[name] === before && this.usingCustom && this.customShaderSource === shader) this.setCustomImage(name, url, path) })
        .catch(e => console.warn('[Engine] look image not loaded:', name, e))
    }
  }

  /** `transition`: the type for this change alone (a sequence step's), the user's setting stays */
  applyPreset(preset: Preset, transition?: TransitionType) {
    // an effect still queued for the beat belongs to the choice before this look:
    // when the look keeps the effect on air nothing else would cancel it
    this.transitionPending = null
    // One emit for the whole look, always: App sends the first one at once and
    // holds the rest for 33 ms, so the projector showed the new posts and grade
    // over the old effect. Always, because a shader that does not compile, an
    // effect id this build doesn't have (an older look) or one only queued for
    // the beat emit nothing themselves, and post and colours changed anyway.
    this.batch(() => { this.recallPreset(preset, transition); this.emitState() })
  }

  /** applyPreset's body: whoever calls it does the emit */
  private recallPreset(preset: Preset, transition?: TransitionType) {
    this.presetGen++
    this.dropClipShow()
    this.setActivePosts(Array.isArray(preset.post) ? preset.post : [], preset.postAmounts)
    // a look without colours (the bank keeps those, see presetShapeOk) leaves the palette alone
    if (Array.isArray(preset.colors) && preset.colors.length >= 3) {
      this.targetColors[0].set(preset.colors[0])
      this.targetColors[1].set(preset.colors[1])
      this.targetColors[2].set(preset.colors[2])
    }

    if (preset.grade) this.setGrade(preset.grade)
    if (typeof preset.motionBlur === 'number') this.setMotionBlur(preset.motionBlur)
    if (preset.deckBEffect && preset.deckBEffect !== this.deckBEffect) this.setDeckBEffect(preset.deckBEffect)
    if (typeof preset.deckBVideo === 'boolean' && preset.deckBVideo !== this.videoDeck.enabled) this.setVideoDeck({ enabled: preset.deckBVideo })
    if (typeof preset.crossfade === 'number') this.setCrossfade(preset.crossfade)
    if (preset.blendMode && BLEND_MODES.includes(preset.blendMode)) this.blendMode = preset.blendMode
    if (typeof preset.maskSoft === 'number') this.setMaskSoft(preset.maskSoft)
    // '__custom__' goes with customShaderSource: only a look that loads its own shader
    // replaces it, a stock one carries whatever was there when it was saved
    const customBucket = this.paramState['__custom__'] ?? {}
    if (preset.effectParams) this.paramState = sanitizeEffectParams(preset.effectParams)   // a fresh copy: the look keeps its own
    if (!preset.customShader) this.paramState['__custom__'] = customBucket

    if (preset.customShader) {
      const params = Array.isArray(preset.customParams) ? preset.customParams : undefined
      // a string here passed for a list until the first emit threw, and BLACK never reached the projector
      const inputs = Array.isArray(preset.customImageInputs) ? preset.customImageInputs.filter(n => typeof n === 'string') : undefined
      if (!this.hasCustomShader(preset.customShader, params)
        && !this.setCustomShader(preset.customShader, params ?? [], inputs)) {
        this.paramState['__custom__'] = customBucket   // refused: the shader on air keeps its own
      }
      this.loadPresetImages(preset)
      return
    }

    // same effect: a no-op, unless a custom shader is active — setEffect must exit custom mode
    this.setEffect(preset.effect, { transition })
  }

  getCurrentEffect(): EffectId { return this.currentEffect }
  /** The effect picked and waiting for the beat, null when none is */
  getPendingEffect(): EffectId | null { return this.transitionPending }
  getActivePosts(): PostId[] { return this.postChain.map(p => p.id) }
  /** Live smoothed audio levels (already envelope-followed) — for DMX etc. */
  getAudioLevels(): { bass: number; mid: number; high: number; energy: number; beatPulse: number } {
    return { bass: this.smoothBass, mid: this.smoothMid, high: this.smoothHigh, energy: this.smoothEnergy, beatPulse: this.beatPulse }
  }

  getCurrentColors(): [string, string, string] {
    return [
      '#' + this.colors[0].getHexString(),
      '#' + this.colors[1].getHexString(),
      '#' + this.colors[2].getHexString(),
    ]
  }

  /** Full state for the output window — one place, so nothing drifts out of sync */
  private stateSnapshot(): EngineState {
    const amounts: Partial<Record<PostId, number>> = {}
    for (const p of this.postChain) amounts[p.id] = p.amount
    return {
      activeEffect: this.currentEffect,
      activePost: this.postChain.map(p => p.id),
      postAmounts: amounts,
      // TARGET palette, not the mid-lerp colours: the snapshot is event-driven
      // (emitted at setColors/advanceCycle time, before any lerp ran), so the
      // current colours were the OLD palette and the output window, which lerps
      // on its own, stayed on it until the next unrelated emit.
      colors: this.targetColors.map(c => '#' + c.getHexString()) as [string, string, string],
      beatPulse: this.beatPulse,
      energy: this.smoothEnergy,
      // whole: this one is for showing (panels, phone). The clocks run on the exact value.
      bpm: Math.round(this.audioAnalyzer.getData().bpm),
      deckBEffect: this.deckBEffect,
      crossfade: this.crossfade,
      blendMode: this.blendMode,
      maskSoft: this.maskSoft,
      videoDeck: this.videoDeck,
      clipShow: this.clipShow,
      meshModel: this.meshModel,
      imgbeatImages: this.imgbeatImages,
      brightness: this.brightness,
      blackout: this.blackout,
      frozen: this.frozen,
      motionBlur: this.motionBlur,
      grade: { ...this.grade },
      flashLimit: this.flashLimit,
      effectParams: this.paramState,
      paramDefs: this.getParamDefs(),
      // The output window resolves params with its own audio, so the macro has
      // to travel: without it the projector shows the un-boosted scene.
      intensity: this.intensity,
      camera: { ...this.cameraState },
      impact: { ...this.impactState },
      lineBoost: this.lineBoost,
      presence: this.presence,
      // Custom shader must ride the snapshot: any emit without it used to
      // revert the output window to the stock effect (show-breaking)
      customShader: this.usingCustom ? this.customShaderSource : undefined,
      customParams: this.usingCustom ? this.customParamDefs : undefined,
      customImageInputs: this.usingCustom ? this.customImageInputs : undefined,
      customImages: this.usingCustom ? this.customImages : undefined,
      customImagePaths: this.usingCustom ? this.currentImagePaths() : undefined,
      transition: this.transitionProgress >= 0 ? { ...this.transitionLive, fromEffect: this.transitionFrom } : undefined,
      transitionType: this.transitionType,
      transitionDuration: this.transitionDuration,
      transitionBeatSync: this.transitionBeatSync,
      colorSpeed: this.getColorTransitionSpeed(),
      cycle: {
        enabled: this.cycleEnabled,
        palettes: this.cyclePalettes,
        intervalMs: this.cycleIntervalMs,
        beatSync: this.cycleBeatSync,
        beatsPerSwitch: this.cycleBeatsPerSwitch,
      },
    }
  }

  /**
   * Run several setters as a single state change. Applying an AutoVJ scene
   * calls setEffect plus a setter per param, and each one emitted a full
   * snapshot — every panel listening rebuilt itself ten times in one frame.
   */
  batch(fn: () => void) {
    this.emitDepth++
    try { fn() } finally {
      this.emitDepth--
      if (this.emitDepth === 0 && this.emitPending) {
        this.emitPending = false
        this.emitState()
      }
    }
  }

  private emitDepth = 0
  private emitPending = false

  private emitState() {
    if (this.remote) return
    if (this.emitDepth > 0) { this.emitPending = true; return }
    const snap = this.stateSnapshot()
    this.onStateChange?.(snap)
    this.notifyStateListeners(snap)
  }

  private notifyStateListeners(snap: EngineState) {
    for (const fn of this.stateListeners) {
      try { fn(snap) } catch (e) { console.error('[Engine] state listener error:', e) }
    }
  }

  /**
   * A deck clip that will not play (moved file, ProRes, a HAP variant the GPU
   * has no extension for) used to say so only in the console: the wall went blank mid-set
   * with no word in the UI. App sets this; the output window leaves it null.
   * One report per path until the clip list changes.
   */
  public onDeckClipError: ((path: string) => void) | null = null
  /** A mesh model of the saved session, or a picture of `imgbeat`, that cannot be read. App sets this. */
  public onMediaError: ((name: string) => void) | null = null
  private deckClipErrors = new Set<string>()
  private reportDeckClipError(path: string, err: unknown) {
    console.error('[Engine] clip del deck illeggibile:', path, err)
    if (this.deckClipErrors.has(path)) return
    this.deckClipErrors.add(path)
    this.onDeckClipError?.(path)
  }

  start() {
    this.clock.start()
    this.lastFrameTime = 0
    this.loop()
  }

  private loop = (ts?: number) => {
    if (this.disposed) return
    if (!this.watchdogId) this.startWatchdog()
    this.rafDriven = true
    this.lastRafAt = performance.now()
    // Nothing here is worth more than ~60 fps, and the posts with a memory step
    // per frame: on a 120 Hz screen the preview would cost twice the GPU and run
    // its trails twice as fast as the projector. 9 ms leaves 60..100 Hz alone,
    // 120 becomes 60, 144 becomes 72. Compared on rAF's own timestamps, which do
    // not jitter; start() passes none and always draws.
    if (ts !== undefined) {
      if (ts - this.lastDrawnTs < 9) { this.animFrameId = requestAnimationFrame(this.loop); return }
      this.lastDrawnTs = ts
    }
    // One bad frame (a broken GIF, a listener throw) must never kill the rAF
    // chain — a frozen projector mid-set is the worst possible failure mode
    try {
      this.renderFrame()
    } catch (e) {
      console.error('[Engine] frame error:', errorText(e))
    } finally {
      this.animFrameId = requestAnimationFrame(this.loop)
    }
  }

  /** What the GPU is drawing besides the main effect: a scale that did not fit under one load may fit under another */
  private perfLoad(): string {
    const mix = this.deckMix()
    return [this.deckBEffect, mix > 0.001, mix >= 0.999, this.postChain.map(p => p.id), this.motionBlur > 0,
      this.deckOnVideo(), this.outputWidth, this.outputHeight, this.sliceW, this.sliceH].join('|')
  }

  private updatePerfScale() {
    const nowMs = performance.now()
    // Timer-driven frames (rAF suspended by the OS) are paced by the watchdog,
    // not by the GPU: measuring them would read as overload and collapse the
    // projector's resolution for no reason. They must not move perfLastNow
    // either — the next rAF frame would then measure the gap to the timer frame
    // (sub-millisecond) instead of the real frame time, dragging the EMA to
    // zero and disabling dynamic resolution entirely.
    if (!this.rafDriven) return
    const last = this.perfLastNow
    this.perfLastNow = nowMs
    if (!last) return
    const d = Math.min(nowMs - last, 100)
    // a lone spike is a shader compile or a GC pause, not GPU load — skip it
    // (only one in a row: sustained slowness must still raise the EMA)
    if (d > Math.max(40, this.perfEmaMs * 3) && !this.perfSpikeLast) {
      this.perfSpikeLast = true
      return
    }
    this.perfSpikeLast = false
    this.perfEmaMs = this.perfEmaMs * 0.9 + d * 0.1
    if (this.perfClimbAt > 0) this.perfClimbAt++
    if (--this.perfCooldown > 0) return
    // resizing render targets discards them — never mid-transition
    if (this.transitionProgress >= 0) return
    if (this.perfEmaMs > this.framePeriodMs * 1.2 && this.perfScale > 0.3) {
      // under ~50fps (was 42: 42-58fps judders on a 60Hz projector and never scaled): step proportional to how late we are, so a volumetric
      // raymarcher at 15fps converges in 2 steps instead of crawling down.
      // (thresholds follow the output display's refresh: a 30/50Hz projector no longer reads as overload)
      const step = Math.max(0.55, Math.min(0.9, Math.sqrt(this.framePeriodMs / this.perfEmaMs)))
      // dropping right after a climb means that size does not fit: remember it
      if (this.perfClimbAt > 0 && this.perfClimbAt < 240) {
        this.perfCeil = this.perfScale * 0.85   // the size it held before
        this.perfCeilLoad = this.perfLoad()
      }
      this.perfClimbAt = 0
      this.perfScale = Math.max(0.3, this.perfScale * step)
      this.perfCooldown = this.perfEmaMs > this.framePeriodMs * 2.4 ? 20 : 45
      this.setRenderSize(this.outputWidth, this.outputHeight)
      console.warn(`[Engine] perf: render scale ${Math.round(this.perfScale * 100)}% (frame ${this.perfEmaMs.toFixed(1)}ms)`)
      // the average still holds the slow frames of the old size: start again, or it drops twice
      this.perfEmaMs = this.framePeriodMs
    } else if (this.perfScale < 1 && this.perfEmaMs < this.framePeriodMs * 1.08) {
      if (this.perfCeil < 1) {
        // the heavy deck B or post that set the ceiling is gone: forget it. After
        // 3 s of the same load, a post tapped on the beat must not retry each time.
        const load = this.perfLoad()
        if (load !== this.perfLoadSeen) { this.perfLoadSeen = load; this.perfLoadFrames = 0 }
        if (++this.perfLoadFrames > 180 && load !== this.perfCeilLoad) this.perfCeil = 1
      }
      if (this.perfScale >= this.perfCeil) return
      // Under vsync a frame never measures shorter than the display period, so
      // headroom cannot be read off the clock (the old test needed 14 ms frames
      // on a 60 Hz output and never fired: effects stayed at 40% for good).
      // Try the next size up instead; if it does not hold, the drop above
      // records it in perfCeil and it is not tried again for this effect and load.
      // (Climbing blindly every 5 s was the "lag" once seen on pulsar/lissajous:
      // the ceiling is what stops that.)
      this.perfScale = Math.min(this.perfCeil, this.perfScale / 0.85)
      this.perfCooldown = 180
      this.perfClimbAt = 1
      this.perfEmaMs = this.framePeriodMs
      this.setRenderSize(this.outputWidth, this.outputHeight)
    }
  }

  /**
   * Refresh rate of the display this window sits on (main sends it; a browser measures it).
   * shortcut: the simulations double on the declared rate only. A measured one reads low on a
   * loaded machine and would double them just then: OBS at 30 fps stays at 1 step.
   */
  setDisplayHz(hz: number, measured = false) {
    this.framePeriodMs = 1000 / Math.min(60, Math.max(24, hz || 60))
    this.simSteps = !measured && this.framePeriodMs > 25 ? 2 : 1
  }
  get displayHz(): number { return 1000 / this.framePeriodMs }

  private lastFrameAt = 0
  // Which effects this window has drawn (a slow imported shader: its source), the materials
  // still to be drawn, and the first draws being timed. Empty but for the first set once the show runs.
  private compiled = new Set<string>()
  /** This imported shader was already on air in this session: bringing it back does not stall a drop */
  wasCompiled(source: string): boolean { return this.compiled.has(source) }
  private drawnOnce = new Set<string>()
  private neverDrawn = new Map<THREE.ShaderMaterial, string>()
  private firstDraws: { id: string; ms: number; gap: number; at: number; frame: number }[] = []
  private lastRafAt = 0
  private lastDrawnTs = 0
  private watchdogId = 0
  private rafDriven = true

  /**
   * The projector must never stop painting. macOS/Chromium suspends
   * requestAnimationFrame for a window it considers not visible (covered by a
   * fullscreen app, occluded, display asleep): the rAF chain dies and the
   * projector stays frozen on whatever it drew last — usually black, because
   * the freeze happens before the first state arrives over IPC.
   * A timer keeps the frame going whenever rAF goes quiet.
   * The control window needs the timer as well: its renderFrame runs the audio
   * analysis, the audio frame listeners (Auto VJ, idle, sequences) and the
   * track-change detector that the projector depends on.
   */
  private startWatchdog() {
    if (this.watchdogId) return
    this.watchdogId = window.setInterval(() => {
      if (this.disposed) return
      // rAF healthy → nothing to do (this is just a timestamp compare).
      // The threshold must clear a whole rAF period or the timer fires between
      // every pair of rAF frames and the projector draws twice the frames it
      // needs: 16.7ms at 60Hz, 33.3ms on a 4K projector running at 30Hz, 41.7ms
      // at 24Hz, and more when the GPU is late — the worst moment to add frames.
      // So rAF must have been silent for 100 ms; from there on, a frame every 40.
      const now = performance.now()
      if (now - this.lastRafAt < 100 || now - this.lastFrameAt < 40) return
      this.rafDriven = false   // timer frames must not be read as GPU overload
      // three uploads a <video> from requestVideoFrameCallback, suspended together with rAF
      if (this.deckVideoTex && this.deckVideo && this.deckVideo.readyState >= 2) this.deckVideoTex.needsUpdate = true
      for (const o of this.overlays) if (o._texture && o._video && o._video.readyState >= 2) o._texture.needsUpdate = true
      try { this.renderFrame() } catch (e) { console.error('[Engine] watchdog frame error:', errorText(e)) }
    }, 8)
  }

  /**
   * The projector's drawing buffer must match the letterbox even when no
   * resize event ever fires (window laid out late, macOS fullscreen
   * transitions on a secondary display). The render loop is the only thing
   * guaranteed to run, so it owns the last word on sizing.
   */
  private ensureRemoteSize() {
    const winW = window.innerWidth
    const winH = window.innerHeight
    if (!(winW > 1) || !(winH > 1)) return
    const outAspect = this.outputWidth > 0 && this.outputHeight > 0
      ? this.outputWidth / this.outputHeight
      : winW / winH
    let w = winW
    let h = winH
    if (w / h > outAspect) w = Math.round(h * outAspect)
    else h = Math.round(w / outAspect)
    w = Math.max(2, w)
    h = Math.max(2, h)
    // setPixelRatio resizes the canvas on every call: only inside the branch. floor(w*dpr) is what setSize writes
    const dpr = window.devicePixelRatio || 1
    if (this.canvas.width !== Math.floor(w * dpr) || this.canvas.height !== Math.floor(h * dpr)) {
      this.renderer.setPixelRatio(dpr)
      this.renderer.setSize(w, h)
      this.setRenderSize(this.outputWidth, this.outputHeight)
    }
  }

  /** The GPU context is gone: frames still count, nothing reaches the screen */
  isContextLost(): boolean { return this.renderer.getContext().isContextLost() }

  /** One-line health summary: what a black projector needs to explain itself */
  health(): string {
    const u = this.masterMaterial?.uniforms
    return [
      `frames=${this.frameCounter}`,
      `canvas=${this.canvas.width}x${this.canvas.height}`,
      `out=${this.outputWidth}x${this.outputHeight}`,
      `scale=${this.perfScale.toFixed(2)}`,
      `effect=${this.currentEffect}${this.usingCustom ? '(custom)' : ''}`,
      `brightness=${this.brightness.toFixed(2)}`,
      `blackout=${this.blackout}`,
      `frozen=${this.frozen}`,
      `ctxLost=${this.isContextLost()}`,
      `masterBrightness=${u?.uBrightness?.value ?? '?'}`,
      `lastFrameAgo=${Math.round(performance.now() - this.lastFrameAt)}ms`,
      `stateReceived=${this.remoteStateCount}`,
      // a simulation that silently runs at the wrong grid size looks like a
      // different effect, and nothing else in the log would say so
      ...(() => {
        const c = this.chains.get(this.mainMaterial)
        if (!c) return []
        return [`sim=${[...c.buffers].map(([n, b]) => `${n}:${b.read.width}x${b.read.height}`).join(',')}@f${c.frames}`]
      })(),
    ].join(' ')
  }

  private frameCounter = 0
  private remoteStateCount = 0

  /** Frames rendered so far; two reads a second apart give the real fps */
  get frames(): number { return this.frameCounter }

  /** Step the running transition; true while there is still an outgoing effect to blend */
  private advanceTransition(dt: number): boolean {
    if (this.transitionProgress < 0 || !this.transitionOldMaterial) return false
    this.transitionProgress += dt / Math.max(this.transitionLive.duration, 0.01)
    if (this.transitionProgress < 1) return true
    // Transition complete
    this.disposeEffectMaterial(this.transitionOldMaterial)
    this.transitionOldMaterial = null
    this.transitionProgress = -1
    this.perfEmaMs = this.framePeriodMs
    this.perfCooldown = Math.max(this.perfCooldown, 20)
    this.emitState()
    return false
  }

  private renderFrame() {
    this.frameCounter++
    this.lastFrameAt = performance.now()
    if (this.firstDraws.length) this.watchFirstDraws()
    if (this.remote) { this.ensureRemoteSize(); this.followFreeze() }
    // blackout and freeze skip the pipeline: their empty frames read as headroom
    // and the scale climbed for a load that is not there. Clearing perfLastNow
    // keeps the first real frame from measuring the pause.
    if ((this.blackout || this.frozen) && !this.freezeRequested) this.perfLastNow = 0
    else this.updatePerfScale()
    const time = this.clock.getElapsedTime()
    // Frame delta from elapsed time — clock.getDelta() is consumed by getElapsedTime()
    const dt = Math.min(time - this.lastFrameTime, 0.25)
    // The clocks run through a stall of this window alone (a shader being compiled):
    // cut like the envelopes, the control's would come back late and pull the wall's back
    const clockDt = Math.min(time - this.lastFrameTime, MAX_CLOCK_DT)
    this.lastFrameTime = time
    const k = dt * 60   // frames at 60Hz: per-frame constants below are tuned for 60fps

    let beatDetected: boolean
    let bpm: number
    let gridPhase: number | null = null   // the beat grid, when it is turning (see stepBeatClock)

    if (this.remote) {
      // Audio pushed over IPC; latched beat is consumed once
      beatDetected = this.pendingBeat
      this.pendingBeat = false
      bpm = this.remoteBpm
      // Packets come every 2-3 frames: carry the phase on in between, or it steps
      // while uTime flows. Never past the end of the beat: the turn is the packet's,
      // a late one would bring the phase back and fire the pulse twice.
      if (performance.now() < this.phaseLiveUntil) {
        const next = Math.max(this.beatPhase, Math.min(this.beatPhase + dt * bpm / 60, 0.999))
        this.barPhase += (next - this.beatPhase) / 4
        this.beatPhase = next
      }
    } else {
      const audio = this.audioAnalyzer.update()
      beatDetected = audio.beatDetected
      bpm = audio.bpm
      // a phase that stands still is a closed gate or a tempo nobody knows yet, not a grid
      if (audio.beatPhase !== this.beatPhase && this.rollDivision === 0) gridPhase = audio.beatPhase
      this.beatPhase = audio.beatPhase
      this.barPhase = audio.barPhase

      // Envelope follower: fast attack, slow release. Transients stay punchy,
      // decays stay smooth — symmetric smoothing kills both.
      const ATTACK = 0.55
      const RELEASE = 0.09
      const env = (current: number, target: number) =>
        current + (target - current) * (1 - Math.pow(1 - (target > current ? ATTACK : RELEASE), k))
      this.smoothBass = env(this.smoothBass, audio.bass)
      this.smoothMid = env(this.smoothMid, audio.mid)
      this.smoothHigh = env(this.smoothHigh, audio.high)
      this.smoothEnergy = env(this.smoothEnergy, audio.energy)
      this.smoothSub = env(this.smoothSub, audio.sub)
      this.smoothPresence = env(this.smoothPresence, audio.presence)
      this.bassRaw = audio.bassRaw
      this.energyRaw = audio.energyRaw
      this.key = audio.key
      this.bassHit = audio.bassHit
      this.midHit = audio.midHit
      this.highHit = audio.highHit
      this.packSpectrum(audio.spectrum, audio.waveform, audio.binHz)

      // Beat pulse with decay
      if (beatDetected) this.beatPulse = 1.0
      this.beatPulse *= Math.pow(0.88, k)
    }

    // Impact layer: same maths in both windows, driven by the audio each has
    this.impactOut = stepImpact(this.impactRt, this.impactState, {
      dt, beat: beatDetected, mid: this.smoothMid, high: this.smoothHigh,
      highHit: this.highHit, phase: this.phase,
    })

    // Gated clocks: advance only while the band is actually playing, so a
    // breakdown freezes bass-driven motion and the drop restarts it
    this.bassTime += clockDt * this.smoothBass
    this.highTime += clockDt * this.smoothHigh
    // Beat clock for tempo-synced LFOs (works in remote mode too — bpm over IPC)
    this.beatClock = stepBeatClock(this.beatClock, clockDt * ((bpm || 128) / 60), gridPhase)
    // The control's loop on Phantom stops just short of the beat (see rollDivision below);
    // running on between two packets, the output would cross it and swap light and dark every lap.
    if (this.phantomOnAir()) this.beatClock = Math.min(this.beatClock, this.rollBeatEnd)

    // Deck B video: change clip on the bar, every N bars (control decides, output mirrors)
    // Not under the Auto VJ: its clip stays the one it chose.
    if (!this.remote && this.videoDeck.enabled && !this.clipShow?.on && barWrapped(this.prevBarPhase, this.barPhase)) {
      const next = onBar(this.videoDeck, this.beatClock)
      if (next.clipStartBeat !== this.videoDeck.clipStartBeat) { this.videoDeck = next; this.deckVideoSeek = true; this.emitState() }
      else this.videoDeck = next
    }
    this.prevBarPhase = this.barPhase

    // Per-frame audio listeners (AutoVJ, playlist beat-advance)
    for (const fn of this.audioFrameListeners) {
      fn(beatDetected, this.smoothEnergy, this.smoothBass, this.barPhase, this.bassRaw, this.energyRaw, this.key)
    }
    this.stepClipShow(dt)   // after them: a drop takes the clip off on the frame of its cut
    // after the listeners: App has just pushed this frame's phase
    if (!this.remote) {
      const a = this.audioAnalyzer
      // every start/stop/source change bumps the analyser's generation: the
      // detector must not carry a pause or a cooldown across it
      if (a.generation !== this.trackChangeGen) { this.trackChangeGen = a.generation; this.trackChange.reset() }
      const mode = a.getBpmMode(), measured = a.tempoIsMeasured()
      const tempo = `${mode} ${measured}`
      if (tempo !== this.trackChangeTempo) { this.trackChangeTempo = tempo; this.trackChange.resetTempo() }
      const ev = this.trackChange.update({
        t: this.lastFrameAt, bpm, phase: this.phase, key: this.key,
        // a tempo typed or tapped says nothing about the song
        bpmConfidence: mode === 'auto' ? a.getBpmConfidence() : measured ? 1 : 0,
        // once a CDJ on the link has named a track the deck says when it changes; audio would only echo it
        proLinkAlive: a.hasProLink(),
      })
      if (ev) this.emitTrackChange(ev)
    }

    // Beat-synced transition: trigger pending effect change on beat — or
    // after 2s without one (dead audio must not swallow effect switches)
    if (this.transitionPending &&
        (beatDetected || performance.now() - this.transitionPendingSince > 2000)) {
      const pending = this.transitionPending
      this.transitionPending = null
      this.startTransition(pending, this.transitionPendingType)
    }

    // Palette cycling
    if (this.cycleEnabled && this.cyclePalettes.length >= 2) {
      if (this.cycleBeatSync) {
        if (beatDetected) {
          this.cycleBeatCount++
          if (this.cycleBeatCount >= this.cycleBeatsPerSwitch) {
            this.advanceCycle()
          }
        }
      } else {
        const now = performance.now()
        if (now - this.cycleLastSwitch >= this.cycleIntervalMs) {
          this.advanceCycle()
        }
      }
    }

    // Smooth color transitions (lerp current → target)
    for (let i = 0; i < 3; i++) {
      this.colors[i].lerp(this.targetColors[i], 1 - Math.pow(1 - this.colorLerpSpeed, k))
    }

    // Per-effect params: speed drives the effect clock, reactivity scales the
    // audio uniforms, everything else lands on same-named material uniforms
    let speed = 1
    this.audioScale = 1
    for (const def of this.getParamDefs()) {
      // a custom shader multiplies TIME by its own `speed` uniform, which stays at the default (applyParams)
      if (def.key === 'speed') speed = this.effParamValue(def) / (this.usingCustom && !def.clock && def.default ? def.default : 1)
      else if (def.key === 'reactivity') this.audioScale = this.effParamValue(def)
    }
    this.effectSpeed = speed
    this.deckBSpeed = this.ownParams(this.deckBEffect).find(d => d.key === 'speed')?.default ?? 1
    if (this.rollDivision > 0) {
      // division 4 = a quarter of a beat (a sixteenth note), 8 an eighth, 16 a sixteenth
      const loopSec = (60 / (bpm || 128)) / this.rollDivision
      const into = ((performance.now() - this.rollWallStart) / 1000) % loopSec
      this.effectTime = this.rollEffectBase + into * speed
      this.deckB.effectTime = this.rollDeckBBase + into * this.deckBSpeed
      // Phantom swaps its light and dark at the start of the beat, one swap a beat for
      // photosensitivity: a loop holding that moment would flash up to 10 times a second.
      // 0.3 is the longest swap (flipW in opticon.frag). The others keep the kick in the loop.
      const beat = Math.floor(this.rollBeatBase), frac = this.rollBeatBase - beat
      const base = this.phantomOnAir() ? beat + Math.min(Math.max(frac, 0.3), 1 - 1 / this.rollDivision) : this.rollBeatBase
      this.beatClock = base + into * ((bpm || 128) / 60)
    } else {
      this.effectTime += clockDt * speed
      this.deckB.effectTime += clockDt * this.deckBSpeed
    }
    // Rate clocks follow what the two clocks did this frame, roll included
    this.dTime = this.clockDelta(this.effectTime, this.clockMark.time)
    this.dBeat = this.clockDelta(this.beatClock, this.clockMark.beat)
    this.dBass = this.clockDelta(this.bassTime, this.clockMark.bass)
    this.deckB.dTime = this.clockDelta(this.deckB.effectTime, this.clockMark.timeB)
    this.clockMark.time = this.effectTime
    this.clockMark.timeB = this.deckB.effectTime
    this.clockMark.beat = this.beatClock
    this.clockMark.bass = this.bassTime
    // On the final beat clock: a held value must change on the very frame that draws the new stomp
    this.applyParams(this.mainMaterial)

    // Update main effect uniforms
    this.applyEffectUniforms(this.mainMaterial, time)

    // Blackout: paint black, skip the whole pipeline — the GPU idles while
    // the room is dark instead of rendering frames multiplied by zero
    if (this.blackout && !this.freezeRequested) {
      // an effect picked in the dark must be fully on when the light returns,
      // not start fading from the old one on the drop. (Frozen, the fade waits:
      // it leaves from the frame the room is looking at.)
      if (!this.frozen) this.advanceTransition(dt)
      this.clipFrame(bpm)   // the bars go on in the dark: the clip due must be loaded when the light returns
      this.renderBlack(beatDetected)
      this.syncAudioToOutput(bpm, beatDetected)
      return
    }

    // Frozen: keep showing the captured frame, skip the whole pipeline
    if (this.frozen && !this.freezeRequested) {
      this.clipFrame(bpm)
      // deck B is still what the room is looking at: a release right after a clip change holds it, no black
      if (this.frameCounter - this.deckBLastFrame === 1) this.deckBLastFrame = this.frameCounter
      if (this.frameCounter - this.bOnlyLastFrame === 1) this.bOnlyLastFrame = this.frameCounter
      this.renderMaster(this.drawOverlays(this.rtFreeze.texture, this.rtA, this.rtB, onTop, beatDetected))
      this.syncAudioToOutput(bpm, beatDetected)
      return
    }

    // The stages below ping-pong between rtA and rtB: `cur` holds the latest
    // image, `alt` is free to write into. No stage copies back into rtA — a
    // full-res blit per stage was 1-4 wasted passes per frame. renderEffect
    // still targets rtA itself, so the depth buffer a geometry effect adds on
    // first use stays on that one target.
    let cur = this.rtA
    let alt = this.rtB
    const swap = () => { const t = cur; cur = alt; alt = t }

    // Fader hard on B in plain mix: deckmix would output exactly B, so deck A
    // (and its simulation chains) and the mix pass are skipped — B draws
    // straight into the main buffer. Not in video mode: there rtDeckB holds
    // the last frame across a clip change. Not mid-transition either: the
    // outgoing effect blends against deck A.
    // A deck A with simulation chains keeps running: skipped, it would hold
    // its last state and jump when the fader comes back. Passes without memory
    // (stateless) have nothing to keep, and are skipped like a plain effect.
    const mix = this.deckMix()
    const videoMode = this.deckOnVideo() && this.videoDeck.clips.length > 0
    const bOnly = mix >= 0.999 && this.blendMode === 'mix' && !!this.deckBMaterial && !videoMode
      && !(this.transitionProgress >= 0 && this.transitionOldMaterial) && !this.chains.get(this.mainMaterial)?.defs.some(p => !p.stateless)

    if (bOnly) {
      this.asDeckB(() => {
        this.applyEffectUniforms(this.deckBMaterial!, time)
        this.renderEffect(this.deckBMaterial!, this.rtA)
      })
      this.bOnlyLastFrame = this.frameCounter
    } else {
      // Deck A → rtA (simulation passes first, then the quad or the geometry)
      this.renderEffect(this.mainMaterial, this.rtA)

      // Effect transition blending
      if (this.advanceTransition(dt)) {
        // Render old effect → rtTransition
        const scale = this.audioScale
        this.audioScale = this.transitionOldScale
        this.applyEffectUniforms(this.transitionOldMaterial!, time)
        this.renderEffect(this.transitionOldMaterial!, this.rtTransition)
        this.audioScale = scale

        // Blend old + new → the free target
        const tu = this.transitionMaterial.uniforms
        tu.tOld.value = this.rtTransition.texture
        tu.tNew.value = cur.texture
        tu.uProgress.value = this.transitionProgress
        tu.uType.value = TRANSITION_TYPE_INDEX[this.transitionLive.type] ?? 0
        this.renderPass(this.transitionMaterial, alt)
        swap()
      }
    }

    // Deck B + crossfader. In video mode the clip is blitted into the same
    // target, so blends and masks see no difference between effect and video.
    // Out of video mode it also runs while a clip is still loaded, fader on A
    // included: tickDeckVideo is what stops it, or it decodes unseen for hours.
    const deckVideoTex = (mix > 0.001 || videoMode || this.deckVideoPath || this.deckSeq || this.deckHap) ? this.clipFrame(bpm) : null
    if (!bOnly && mix > 0.001 && (this.deckBMaterial || videoMode)) {
      // Only a HAP clip has a transparency of its own: effects write any alpha, and
      // the clear below is meant black. Holding the last frame holds its flag too.
      const du = this.deckMixMaterial.uniforms
      const held = !deckVideoTex && videoMode && this.frameCounter - this.deckBLastFrame <= 1
      if (!held) du.uBAlpha.value = deckVideoTex && deckVideoTex === this.deckHapTex ? 1 : 0
      if (deckVideoTex) this.blitDeckClip(deckVideoTex)
      else if (!videoMode) {
        this.asDeckB(() => {
          this.applyEffectUniforms(this.deckBMaterial!, time)
          this.renderEffect(this.deckBMaterial!, this.rtDeckB)
        })
      } else if (this.frameCounter - this.bOnlyLastFrame === 1 && this.deckBMaterial) {
        // the effect was on screen alone, drawn straight into rtA: hold it here until the clip has a frame
        this.asDeckB(() => {
          this.applyEffectUniforms(this.deckBMaterial!, time)
          this.renderEffect(this.deckBMaterial!, this.rtDeckB)
        })
      } else if (this.frameCounter - this.deckBLastFrame > 1) {
        // no clip frame yet and deck B was not on screen last frame: what the
        // target holds is not "the last frame" but an old one — black instead
        this.renderer.setRenderTarget(this.rtDeckB)
        this.renderer.clear()
      }
      this.deckBLastFrame = this.frameCounter
      // video mode with no frame yet (src just swapped): rtDeckB keeps the last
      // frame, so a clip change holds the picture instead of flashing the effect.
      // ponytail: that hold is ~100-300 ms on a local file; preload the next clip
      // in a second <video> if it reads as a hiccup.

      du.tDeckA.value = cur.texture
      du.tDeckB.value = this.rtDeckB.texture
      du.uMix.value = mix
      const bi = Math.max(0, BLEND_MODES.indexOf(this.blendMode))
      du.uBlend.value = bi < MASK_FIRST ? bi : 0
      du.uMaskMode.value = bi < MASK_FIRST ? 0 : bi - MASK_FIRST + 1
      du.uMaskSoft.value = this.maskSoft
      this.asDeckB(() => this.applyEffectUniforms(this.deckMixMaterial, time))   // uBass/uBeat/uResolution for the masks
      this.renderPass(this.deckMixMaterial, alt)
      swap()
    }

    // Overlays that belong to the scene, on top of the mixed image: camera and posts bend them with it
    if (this.drawOverlays(cur.texture, alt, cur, inScene, beatDetected) === alt.texture) swap()

    // Master camera — before the post chain, so everything downstream sees
    // the framing the VJ chose, and skipped completely when it is neutral.
    if (this.cameraActive()) {
      const cu = this.cameraMaterial.uniforms
      cu.tDiffuse.value = cur.texture
      cu.uResolution.value.copy(this.resolution)
      cu.uZoom.value = this.cameraState.zoom
      const rr = this.cameraState.rotation * Math.PI / 180
      cu.uRotCS.value.set(Math.cos(rr), Math.sin(rr))
      cu.uPan.value.set(this.cameraState.panX, this.cameraState.panY)
      cu.uTile.value = this.cameraState.tile
      cu.uPushAmt.value = this.cameraState.push
      cu.uBeat.value = this.beatPulse
      const io = this.impactOut
      cu.uShake.value.set(io.shakeX, io.shakeY)
      cu.uPunch.value = io.zoom
      cu.uWarp.value = io.warp
      cu.uChroma.value = io.chroma
      cu.uSparkle.value = io.sparkle
      cu.uFlash.value = io.flash
      cu.uTime.value = this.beatClock
      this.renderPass(this.cameraMaterial, alt)
      swap()
    }

    // Post-processing chain — ordered, each with its own wet/dry
    let read = cur
    let write = alt

    for (const entry of this.postChain) {
      const mat = this.postMaterials.get(entry.id)
      if (!mat) continue
      // The macro reads here and not on entry.amount itself, so letting the
      // fader go gives back the wet the user dialled in.
      const wet = this.wetWithIntensity(entry.amount)
      if (wet < 0.01) continue // dry pass: full GPU cost, zero visible effect

      if (entry.id === 'bloom') {
        this.renderBloom(read, write, wet)
      } else if (CINEMA_BLOOM[entry.id]) {
        this.renderBloomPost(entry.id, read, write, wet)
      } else {
        const pu = mat.uniforms
        pu.tDiffuse.value = read.texture
        if (pu.uWet) pu.uWet.value = wet
        if (pu.uBass) pu.uBass.value = this.smoothBass
        if (pu.uMid) pu.uMid.value = this.smoothMid
        if (pu.uHigh) pu.uHigh.value = this.smoothHigh
        if (pu.uEnergy) pu.uEnergy.value = this.smoothEnergy
        if (pu.uBeat) pu.uBeat.value = this.beatPulse
        if (pu.uHighHit) pu.uHighHit.value = this.highHit
        if (pu.uLineBoost) pu.uLineBoost.value = this.lineBoost
        if (pu.uTime) pu.uTime.value = time
        if (pu.uStep) pu.uStep.value = this.simSteps
        if (entry.id === 'rgb-delay') this.feedRgbDelay(read, wet)
        // Not fed last frame (just switched on, back from blackout/freeze): the
        // history is an old scene — start the trail from this frame instead.
        if (entry.id === 'feedback' && this.frameCounter - this.feedbackLastFrame > 1) this.blit(read.texture, this.rtPrev)
        // amount grezzo, senza la macro intensita': chi lo legge sceglie un
        // modo a scaglioni (mirror), e il fader non deve cambiargli modo
        if (pu.uLevel) pu.uLevel.value = entry.amount
        this.renderPass(mat, write)
        // The history is what this pass drew, before the posts that follow: with a
        // bloom inside the loop one bright frame stayed white on the wall for good.
        if (entry.id === 'feedback') { this.blit(write.texture, this.rtPrev); this.feedbackLastFrame = this.frameCounter }
      }

      const tmp = read; read = write; write = tmp
    }

    // Temporal motion blur (ping-pong accumulation)
    let finalTexture = read.texture
    if (this.motionBlur > 0.01) {
      // same rule as feedback: a history that skipped a frame is an old scene
      if (this.frameCounter - this.motionBlurLastFrame > 1) this.blit(finalTexture, this.rtAccum)
      this.motionBlurLastFrame = this.frameCounter
      const mu = this.motionBlurMaterial.uniforms
      mu.tDiffuse.value = finalTexture
      mu.tPrev.value = this.rtAccum.texture
      mu.uAmount.value = Math.pow(this.motionBlur, this.simSteps)
      mu.uStep.value = this.simSteps
      this.renderPass(this.motionBlurMaterial, this.rtAccum2)
      const tmp = this.rtAccum; this.rtAccum = this.rtAccum2; this.rtAccum2 = tmp
      finalTexture = this.rtAccum.texture
    }

    // Capture the frame the moment freeze is armed
    if (this.freezeRequested) {
      // setRenderSize leaves this target alone during a freeze: it can still have the size of the last one
      this.rtFreeze.setSize(this.resolution.x, this.resolution.y)
      this.blit(finalTexture, this.rtFreeze)
      this.freezeRequested = false
      finalTexture = this.rtFreeze.texture
    }

    // Clean overlays, past camera, posts, histories and the frozen frame: none of them ever sees these.
    // `write` and `read` are free by now, whatever target finalTexture belongs to.
    // Master stage: grade + brightness → screen
    if (this.blackout) this.renderBlack(beatDetected)
    else this.renderMaster(this.drawOverlays(finalTexture, write, read, onTop, beatDetected))

    this.syncAudioToOutput(bpm, beatDetected)
  }

  /**
   * Draws the overlays `pick` chooses over `texture`, in list order, and returns the
   * texture with the result: `texture` itself when there is none. Writes `dst` first,
   * then ping-pongs with `spare` (which may be the target `texture` belongs to).
   */
  private drawOverlays(texture: THREE.Texture, dst: THREE.WebGLRenderTarget, spare: THREE.WebGLRenderTarget, pick: (o: OverlayItem) => boolean, beatDetected: boolean): THREE.Texture {
    const ou = this.overlayMaterial.uniforms
    for (const overlay of this.overlays) {
      if (!overlay.visible || !overlay._texture || !pick(overlay)) continue
      const fade = fadeOf(overlay)
      if (fade <= 0.001) continue
      // Advance GIF frames based on sync mode
      if (overlay._isGif && overlay._gifFrames && overlay._gifFrames.length > 1) {
        const now = performance.now()
        const n = overlay._gifFrames.length
        const shown = overlay._gifFrameIndex || 0
        let next = shown

        if (overlay.gifSync === 'beat') {
          if (beatDetected) next = (shown + 1) % n
          overlay._gifLastAdvance = now
        } else if (overlay.gifSync === 'bpm') {
          // one frame per beat, read off the shared clock and not counted here:
          // no drift, and the output window is on the same frame
          next = frameAtBeat(this.beatClock, n, n)
          overlay._gifLastAdvance = now
        } else {
          // from when each frame was due, not from now: the rest of the frame was
          // lost every time. Frames shorter than ours are skipped, or the GIF slows
          // down. Far too late (window stalled, overlay just shown again): start over from now.
          let at = overlay._gifLastAdvance || 0
          if (now - at > 250 + overlay._gifFrames[shown].delay) { next = (shown + 1) % n; at = now }
          else while (now >= at + overlay._gifFrames[next].delay) { at += overlay._gifFrames[next].delay; next = (next + 1) % n }
          overlay._gifLastAdvance = at
        }

        if (next !== shown) {
          overlay._gifFrameIndex = next
          overlay._texture.image = overlay._gifFrames[next].imageData
          overlay._texture.needsUpdate = true
        }
      }

      if (overlay._seq) {
        const n = overlay._seq.count
        overlay._seq.show(overlay.seqBeats
          ? frameAtBeat(this.beatClock, overlay.seqBeats, n)
          : frameAtTime(performance.now() - (overlay._seqStart || 0), overlay.seqFps || SEQ_DEFAULT_FPS, n))
      }

      ou.tDiffuse.value = texture
      ou.tOverlay.value = overlay._texture
      ou.uOpacity.value = overlay.opacity * fade   // the shader scales the displacement by it too
      ou.uBlend.value = overlay.blend === 'add' ? 1 : overlay.blend === 'screen' ? 2 : 0
      // scale sets the overlay's height as a fraction of screen height; width follows the
      // source's own aspect ratio corrected for the screen's — without this a non-square
      // image/video is stretched to match the screen's aspect instead of keeping its own.
      const screenAspect = this.resolution.x / this.resolution.y
      ou.uOverlayScale.value.set(overlay.scale * (overlay._aspect || 1) / screenAspect, overlay.scale)
      ou.uOverlayOffset.value.set(overlay.offsetX, overlay.offsetY)
      ou.uDisplace.value = overlay.clean ? 0 : overlay.displace || 0

      this.renderPass(this.overlayMaterial, dst)
      texture = dst.texture
      const t = dst; dst = spare; spare = t
    }
    return texture
  }

  /** BLACK: nothing on the wall but the overlays that stay, on a true black (no lift, no presence) */
  private renderBlack(beatDetected: boolean) {
    if (!this.hasOverBlack()) { this.renderMaster(this.rtA.texture); return }   // masterMaterial outputs black when blackout
    this.renderer.setRenderTarget(this.rtA)
    this.renderer.setClearColor(0x000000, 1)
    this.renderer.clear()
    this.renderMaster(this.drawOverlays(this.rtA.texture, this.rtB, this.rtA, staysOnBlack, beatDetected), { brightness: this.brightness, neutral: true })
  }

  /** Feed the shared per-frame uniforms into an effect material */
  /** Push the active effect's param values onto one of its pass materials */
  private applyParams(mat: THREE.ShaderMaterial) {
    for (const def of this.getParamDefs()) {
      // An effect's own speed is the slope of uTime; its shader gets the value
      // only when the def declares a clock. A shader that declares `speed`
      // without one would multiply its clocks by it: fed live it would square
      // the slider and jump on every move, so it keeps seeing the default
      // (1 for a default of 0, which would hold the shader still for good).
      const u = mat.uniforms[def.key]
      if (u) u.value = def.key === 'speed' && !def.clock ? def.default || 1 : def.hold ? this.heldValue(mat, def) : this.effParamValue(def)
    }
  }

  /** A `hold` param's value on this material. An output fed by the control takes none of its own: it crosses the beat on another frame and would read another value. */
  private heldValue(mat: THREE.ShaderMaterial, def: EffectParam): number {
    const live = this.effParamValue(def)
    const c = this.rateClocks.get(mat.uniforms)?.find(c => c.def.key === def.key)
    if (!c || !def.hold) return live
    if (c.held && performance.now() - this.heldFedAt < 1000) return c.held.v
    const prev = c.held
    c.held = holdParam(prev, this.beatClock, def.hold, live)
    if (prev) c.acc.value += holdSplit(prev, c.held, this.beatClock, this.dBeat, def.hold)
    return c.held.v
  }

  /** Run `fn` on deck B's clock and audio scale instead of deck A's (and its own pipe count, latched per screen) */
  private asDeckB(fn: () => void) {
    const { effectTime, dTime, audioScale, pipesEpoch, pipesN } = this
    Object.assign(this, this.deckB)
    try { fn() } finally {
      this.deckB.pipesEpoch = this.pipesEpoch
      this.deckB.pipesN = this.pipesN
      Object.assign(this, { effectTime, dTime, audioScale, pipesEpoch, pipesN })
    }
  }

  private applyEffectUniforms(mat: THREE.ShaderMaterial, _time: number) {
    const u = mat.uniforms
    const k = this.audioScale
    if (u.uTime) u.uTime.value = this.effectTime
    if (u.uBass) u.uBass.value = this.smoothBass * k
    if (u.uMid) u.uMid.value = this.smoothMid * k
    if (u.uHigh) u.uHigh.value = this.smoothHigh * k
    if (u.uEnergy) u.uEnergy.value = this.smoothEnergy * k
    if (u.uBeat) u.uBeat.value = this.beatPulse * k
    if (u.uBeatPhase) u.uBeatPhase.value = this.beatPhase
    if (u.uBarPhase) u.uBarPhase.value = this.barPhase
    if (u.uBeatClock) u.uBeatClock.value = this.beatClock
    if (u.uSpectrum) u.uSpectrum.value = this.getSpectrumTexture()
    if (u.uSub) u.uSub.value = this.smoothSub * k
    if (u.uPresence) u.uPresence.value = this.smoothPresence * k
    if (u.uBassHit) u.uBassHit.value = this.bassHit * k
    if (u.uLineBoost) u.uLineBoost.value = this.lineBoost
    if (u.uMidHit) u.uMidHit.value = this.midHit * k
    if (u.uHighHit) u.uHighHit.value = this.highHit * k
    if (u.uBassTime) u.uBassTime.value = this.bassTime
    if (u.uHighTime) u.uHighTime.value = this.highTime
    this.stepRateClocks(u)
    if (u.uResolution) u.uResolution.value = this.resolution
    if (u.uFrameSize) u.uFrameSize.value = this.resolution
    if (u.uFrame) u.uFrame.value = this.frameCounter
    if (u.uPipes) {
      // pipes: rebuild the pipework when the clock moved (every material of
      // the effect shares the texture, so a frame walks it once)
      if (this.pipesTime !== this.effectTime) {
        // the pipe count is fixed for the whole screen: density changes land on the next one
        const ep = Math.floor(this.effectTime / PIPES_EPOCH)
        if (ep !== this.pipesEpoch) { this.pipesEpoch = ep; this.pipesN = pipesCount(u.density?.value ?? 1, ep) }
        pipesWalk(this.effectTime, this.pipesPixels, this.pipesN)
        this.getPipesTexture().needsUpdate = true
        this.pipesTime = this.effectTime
      }
      u.uPipes.value = this.getPipesTexture()
    }
    if (u.uCamRot) {
      // galaxy.vert camera: the formulas the shader had (tilt swings with the
      // bar, yaw drifts with both clocks); float64 here, so no mod is needed
      const tl = 0.95 + 0.22 * Math.sin(this.beatClock * 0.05)
      const yw = (this.beatClock + this.effectTime) * 0.02
      u.uCamRot.value.set(Math.cos(yw), Math.sin(yw), Math.cos(tl), Math.sin(tl))
    }
  }

  /**
   * Draw one effect into a target: its simulation passes first, then either the
   * fullscreen quad or, for a geometry effect, its own scene. Every place that
   * renders an effect goes through here — main deck, deck B, and the outgoing
   * effect during a transition.
   */
  private renderEffect(mat: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget) {
    const first = this.neverDrawn.size > 0 ? this.neverDrawn.get(mat) : undefined
    if (first === undefined) return this.drawEffect(mat, target)
    this.neverDrawn.delete(mat)
    const t0 = performance.now()
    this.drawEffect(mat, target)
    if (this.drawnOnce.has(first)) return   // the other deck drew it before
    this.drawnOnce.add(first)
    if (this.drawIsTimed()) this.firstDraws.push({ id: first, ms: performance.now() - t0, gap: 0, at: this.lastFrameAt, frame: this.frameCounter })
  }

  /** Only a window on screen, on its own rAF and with a live context says anything about the GPU */
  private drawIsTimed(): boolean { return this.rafDriven && !document.hidden && !this.isContextLost() }

  /**
   * Start of a frame: the two after a first draw tell what the GPU did after the
   * JS returned (no gl.finish here: the measure must not cost what it measures).
   */
  private watchFirstDraws() {
    const timed = this.drawIsTimed()
    this.firstDraws = this.firstDraws.filter(d => {
      if (!timed) return false
      d.gap = Math.max(d.gap, this.lastFrameAt - d.at)
      d.at = this.lastFrameAt
      if (this.frameCounter - d.frame < 2) return true
      if (Math.max(d.ms, d.gap) > SLOW_FIRST_DRAW) this.logFirstDraw(d.id, d.ms, d.gap)
      return false
    })
  }

  private logFirstDraw(id: string, ms: number, gap?: number) {
    try {
      window.api?.logToFile?.(this.remote ? 'output/firstdraw' : 'firstdraw',
        `[FirstDraw] ${id} ${Math.round(ms)} ms${gap === undefined ? '' : `, fotogramma più lungo ${Math.round(gap)} ms`}, ${this.remote ? 'uscita' : 'console'}`)
    } catch { /* no bridge */ }
  }

  private drawEffect(mat: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget) {
    this.runChain(mat)
    const geo = this.geometries.get(mat)
    this.renderer.setRenderTarget(target)
    if (geo) {
      // geometry leaves gaps where a fullscreen quad would have overwritten
      // every pixel, so this one does need a clear
      // targets carry no depth buffer (fullscreen quads never need one): a
      // model that depth-tests gets one on first use
      if (geo.object.userData.depth && !target.depthBuffer) { target.depthBuffer = true; target.dispose() }
      this.renderer.setRenderTarget(target)
      this.renderer.setClearColor(0x000000, 1)
      this.renderer.clear(true, true, false)
      // mesh: show only the selected look's object (see meshModel.buildMesh).
      // Every look is its own program (LOOK define) and three compiles a
      // program on its first visible draw: compile them all once, while all
      // six are still visible, or switching look live hitches a frame.
      const sync = geo.object.userData.syncLook as (() => void) | undefined
      if (sync && !geo.object.userData.warm) { this.renderer.compile(geo.scene, this.camera); geo.object.userData.warm = true }
      sync?.()
      this.renderer.render(geo.scene, this.camera)
    } else {
      // a target that once drew the mesh keeps its depth buffer, and the depth the
      // model left there: the quad depth-tests against it and fails wherever the
      // model was, so the model stayed on screen after switching effect
      if (target.depthBuffer) this.renderer.clearDepth()
      this.quad.material = mat
      this.renderer.render(this.scene, this.camera)
      this.quad.material = this.mainMaterial
    }
  }

  /**
   * rgb-delay history. Three half-res slots advanced every `stride` frames:
   * G reads the slot one step back, B two steps back, so at 60 fps G lags
   * `stride` frames and B `2*stride` (stride 1..4 from amount, B up to 8).
   * ponytail: a slot held for `stride` frames steps instead of sliding; a
   * ring of 2*stride+1 slots advanced every frame would slide.
   */
  private feedRgbDelay(read: THREE.WebGLRenderTarget, amount: number) {
    const stride = 1 + Math.round(amount * 3)
    // Not fed last frame (just switched on, or a dry pass): the slots hold
    // whatever was on screen when it went off — prime all three with now.
    const stale = this.frameCounter - this.rgbDelayLastFrame > 1
    this.rgbDelayLastFrame = this.frameCounter
    this.rgbDelayTick += this.simSteps
    if (stale || this.rgbDelayTick >= stride) {
      this.rgbDelayTick = stale ? 0 : this.rgbDelayTick % stride
      this.rgbDelayHead = (this.rgbDelayHead + 1) % 3
      for (const [i, rt] of this.rtDelay.entries()) {
        if (stale || i === this.rgbDelayHead) this.blit(read.texture, rt)
      }
    }
    const u = this.postMaterials.get('rgb-delay')!.uniforms
    u.tDelay1.value = this.rtDelay[(this.rgbDelayHead + 2) % 3].texture
    u.tDelay2.value = this.rtDelay[(this.rgbDelayHead + 1) % 3].texture
  }

  /** Render a fullscreen material into a target (null = screen) */
  private renderPass(mat: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) {
    this.postQuad.material = mat
    // a target that drew the mesh keeps its depth (rtA): a fullscreen pass must
    // not test against it, or it skips the pixels where the model is nearer
    mat.depthTest = false
    this.renderer.setRenderTarget(target)
    // no clear: the opaque fullscreen quad overwrites every pixel
    this.renderer.render(this.postScene, this.camera)
  }

  /** Clip → rtDeckB, filling the output without deforming it: what does not fit is cropped, centred. */
  private blitDeckClip(texture: THREE.Texture) {
    // HAP goes through hapblit.frag: YCoCg/alpha-only frames aren't RGB as stored
    const hap = texture === this.deckHapTex ? this.deckHap : null
    const src = hap ?? texture.image as { videoWidth?: number; videoHeight?: number; width: number; height: number }
    const [w, h] = 'videoWidth' in src ? [src.videoWidth!, src.videoHeight!] : [src.width, src.height]
    const scale = coverScale(w, h, this.resolution.x, this.resolution.y)
    if (hap && this.hapBlitMaterial) {
      this.hapBlitMaterial.uniforms.uScale.value.set(...scale)
      this.renderPass(this.hapBlitMaterial, this.rtDeckB)
      return
    }
    const u = this.passthroughMaterial.uniforms.uScale.value
    u.set(...scale)
    this.blit(texture, this.rtDeckB)
    u.set(1, 1)   // every other blit shares this material
  }

  private blit(texture: THREE.Texture, target: THREE.WebGLRenderTarget | null) {
    this.passthroughMaterial.uniforms.tDiffuse.value = texture
    this.renderPass(this.passthroughMaterial, target)
  }

  /** Threshold prefilter → separable blur at half res → composite */
  private renderBloom(read: THREE.WebGLRenderTarget, write: THREE.WebGLRenderTarget, amount: number) {
    this.bloomPrefilterMaterial.uniforms.tDiffuse.value = read.texture
    this.renderPass(this.bloomPrefilterMaterial, this.rtBloomA)

    const bu = this.blurMaterial.uniforms
    bu.tDiffuse.value = this.rtBloomA.texture
    bu.uDirection.value.set(1, 0)
    this.renderPass(this.blurMaterial, this.rtBloomB)

    bu.tDiffuse.value = this.rtBloomB.texture
    bu.uDirection.value.set(0, 1)
    this.renderPass(this.blurMaterial, this.rtBloomA)

    const cu = this.postMaterials.get('bloom')!.uniforms
    cu.tDiffuse.value = read.texture
    cu.tBloom.value = this.rtBloomA.texture
    cu.uEnergy.value = this.smoothEnergy
    cu.uWet.value = amount
    this.renderPass(this.postMaterials.get('bloom')!, write)
  }

  /**
   * Cinema posts that read a half-res highlight buffer (prefilter, then the
   * blur passes listed in CINEMA_BLOOM) and composite it over the image.
   */
  private renderBloomPost(id: PostId, read: THREE.WebGLRenderTarget, write: THREE.WebGLRenderTarget, wet: number) {
    const spec = CINEMA_BLOOM[id]!
    const pu = this.bloomPrefilterMaterial.uniforms
    pu.tDiffuse.value = read.texture
    pu.uThreshold.value = spec.threshold
    this.renderPass(this.bloomPrefilterMaterial, this.rtBloomA)
    pu.uThreshold.value = 0.55

    const bu = this.blurMaterial.uniforms
    let src = this.rtBloomA, dst = this.rtBloomB
    for (const [dx, dy, radius] of spec.blurs) {
      bu.tDiffuse.value = src.texture
      bu.uDirection.value.set(dx, dy)
      bu.uRadius.value = radius
      this.renderPass(this.blurMaterial, dst)
      const t = src; src = dst; dst = t
    }
    bu.uRadius.value = 1.5

    const u = this.postMaterials.get(id)!.uniforms
    u.tDiffuse.value = read.texture
    u.tBloom.value = src.texture
    u.uWet.value = wet
    u.uEnergy && (u.uEnergy.value = this.smoothEnergy)
    u.uBeat && (u.uBeat.value = this.beatPulse)
    u.uTime && (u.uTime.value = this.effectTime)
    this.renderPass(this.postMaterials.get(id)!, write)
  }

  /**
   * The one way to the screen. `brightness` replaces master and blackout,
   * `neutral` leaves the grade out, `skipLimit` the flash limiter: for this
   * frame only, every uniform goes back to what it was.
   */
  private renderMaster(texture: THREE.Texture, opts?: { brightness?: number; neutral?: boolean; skipLimit?: boolean }) {
    const mu = this.masterMaterial.uniforms
    // Test card: the whole of it whatever part of the scene this wall takes, at full light, on the same corners.
    if (this.testCard !== null && texture !== this.cardTexture) {
      const off = mu.uSrcOff.value.clone(), scale = mu.uSrcScale.value.clone(), gamma = mu.uGamma.value, bright = mu.uOutBright.value
      mu.uSrcOff.value.set(0, 0); mu.uSrcScale.value.set(1, 1); mu.uGamma.value = mu.uOutBright.value = 1
      this.renderMaster(this.testCardTexture(this.testCard), { brightness: 1, neutral: true, skipLimit: true })
      mu.uSrcOff.value.copy(off); mu.uSrcScale.value.copy(scale); mu.uGamma.value = gamma; mu.uOutBright.value = bright
      return
    }
    mu.tDiffuse.value = texture
    mu.uBrightness.value = opts?.brightness ?? (this.blackout ? 0 : this.brightness)
    mu.uPresence.value = opts?.neutral ? 0 : this.presence
    if (opts?.neutral) {
      mu.uLift.value = mu.uVignette.value = 0
      mu.uExposure.value = mu.uContrast.value = mu.uSaturation.value = 1
    }
    mu.uLimitAmt.value = 0
    if (this.flashLimit && !opts?.skipLimit && !this.isContextLost()) this.limitFlashes()
    this.renderPass(this.masterMaterial, null)
    this.renderer.setRenderTarget(null)
    this.samplePixelMap()
    if (opts?.neutral) {
      mu.uLift.value = this.grade.lift
      mu.uVignette.value = this.grade.vignette
      mu.uExposure.value = this.exposureGain()
      mu.uContrast.value = this.grade.contrast
      mu.uSaturation.value = this.grade.saturation
    }

    // Screenshot must read the buffer in the same task as the render.
    // A list, not a slot: saving a look and capturing an effect thumbnail can
    // both be pending, and with one slot the first promise never resolves.
    if (this.screenshotCbs.length) {
      const cbs = this.screenshotCbs
      this.screenshotCbs = []
      this.canvas.toBlob(b => { for (const cb of cbs) cb(b) }, 'image/png')
    }
    // Same rule for anyone copying the frame elsewhere (the reel's 9:16 canvas):
    // after this task the drawing buffer is gone.
    for (const fn of this.frameRenderedListeners) fn(this.canvas)
  }

  private screenshotCbs: ((blob: Blob | null) => void)[] = []
  private frameRenderedListeners = new Set<(canvas: HTMLCanvasElement) => void>()

  /** Called right after each frame hits the canvas, while its pixels are still readable. */
  onFrameRendered(fn: (canvas: HTMLCanvasElement) => void): () => void {
    this.frameRenderedListeners.add(fn)
    return () => { this.frameRenderedListeners.delete(fn) }
  }

  // ---- Flash limiter (see flashLimit.ts) ----
  private flashLimit = true
  private flash: ReturnType<Engine['createFlash']> | null = null

  private createFlash() {
    const opts: THREE.RenderTargetOptions = {
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat, type: THREE.UnsignedByteType, depthBuffer: false, stencilBuffer: false,
    }
    const cells = 32 * 18
    const small = (type: THREE.TextureDataType) => new THREE.WebGLRenderTarget(32, 18, { ...opts, type })
    return {
      gate: new FlashGate(cells),
      signal: new Float32Array(cells),
      meas: new THREE.WebGLRenderTarget(256, 144, opts),
      field: small(THREE.HalfFloatType), fieldPrev: small(THREE.HalfFloatType),
      // measures on their way back from the GPU, handed to the gate in order
      ring: [0, 1, 2, 3].map(() => ({
        rt: small(THREE.UnsignedByteType), buf: new Uint8Array(cells * 4), t: 0, open: true, busy: false, ready: false, failed: false,
      })),
      spare: small(THREE.UnsignedByteType),   // no free place: the field still needs this frame's light
      head: 0, tail: 0, lastT: 0,
      /** frames never handed to the gate: read by check:render */
      missed: 0,
      material: new THREE.ShaderMaterial({
        vertexShader: FULLSCREEN_VERT,
        fragmentShader: flashfieldFrag,
        uniforms: {
          tDiffuse: { value: null }, tPrev: { value: null },
          uReduce: { value: true }, uClosed: { value: false }, uHolding: { value: false }, uDt: { value: 0 },
        },
      }),
    }
  }

  private dropFlash() {
    const f = this.flash
    if (!f) return
    this.flash = null   // a read still on its way finds another one, or none, and gives up
    this.masterMaterial.uniforms.tLimit.value = null
    for (const rt of [f.meas, f.field, f.fieldPrev, f.spare, ...f.ring.map(s => s.rt)]) rt.dispose()
    f.material.dispose()
  }

  /** Measures the frame about to be shown and, when they come too often, arms the master pass to dim it */
  private limitFlashes() {
    const f = this.flash ??= this.createFlash()
    const mu = this.masterMaterial.uniforms, u = f.material.uniforms
    const now = this.lastFrameAt
    const slot = f.ring[f.head]
    const free = !slot.busy
    const sig = free ? slot.rt : f.spare
    // the frame as it would go out: same grade, crop and keystone
    this.renderPass(this.masterMaterial, f.meas)
    u.uReduce.value = true
    u.tDiffuse.value = f.meas.texture
    this.renderPass(f.material, sig)
    const prev = f.field
    f.field = f.fieldPrev; f.fieldPrev = prev
    u.uReduce.value = false
    u.uClosed.value = f.gate.closed
    u.uHolding.value = f.gate.holding
    u.uDt.value = (now - f.lastT) / 1000
    u.tDiffuse.value = sig.texture
    u.tPrev.value = prev.texture
    this.renderPass(f.material, f.field)
    f.lastT = now
    mu.tLimit.value = f.field.texture
    mu.uLimitAmt.value = f.gate.hot ? 1 : 0
    if (!free) { f.missed++; return }
    slot.busy = true; slot.ready = slot.failed = false
    slot.t = now; slot.open = !f.gate.closed
    f.head = (f.head + 1) % f.ring.length
    const read = this.renderer.readRenderTargetPixelsAsync(slot.rt, 0, 0, 32, 18, slot.buf)
    // three leaves its buffer bound while it waits: a plain readPixels in the meantime would fail
    const gl = this.renderer.getContext() as WebGL2RenderingContext
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null)
    read
      .catch(() => { slot.failed = true; f.missed++ })
      .then(() => {
        slot.ready = true
        if (this.flash !== f) return
        for (let s = f.ring[f.tail]; s.ready; s = f.ring[f.tail]) {
          if (!s.failed) {
            for (let i = 0; i < f.signal.length; i++) f.signal[i] = (s.buf[i * 4] / 255) ** 2
            f.gate.step(f.signal, s.t, s.open, performance.now() - s.t)
          }
          s.busy = s.ready = false
          f.tail = (f.tail + 1) % f.ring.length
        }
      })
  }

  // ---- Pixel map (I6): the master frame at the LED panel's resolution ----
  private pixelRT: THREE.WebGLRenderTarget | null = null
  /** the graded frame at half size, then averaged along x: the two steps down to pixelRT */
  private pixelMid: THREE.WebGLRenderTarget | null = null
  private pixelRow: THREE.WebGLRenderTarget | null = null
  private pixelBuf: Uint8Array | null = null
  private pixelCfg: { cols: number; rows: number; fps: number } | null = null
  private pixelDue = 0
  private pixelBusy = false
  /** rgba, GL row order (bottom first); the renderer packs it into universes */
  public onPixelFrame: ((rgba: Uint8Array, cols: number, rows: number) => void) | null = null

  /** null turns it off and frees the targets */
  setPixelMap(cfg: { cols: number; rows: number; fps: number } | null) {
    if (this.remote) return
    this.pixelDue = 0
    if (!cfg) {
      for (const rt of [this.pixelRT, this.pixelMid, this.pixelRow]) rt?.dispose()
      this.pixelRT = this.pixelMid = this.pixelRow = null; this.pixelBuf = null; this.pixelCfg = null
      return
    }
    if (!this.pixelRT || this.pixelRT.width !== cfg.cols || this.pixelRT.height !== cfg.rows) {
      this.pixelRT?.dispose()
      const opts: THREE.RenderTargetOptions = {
        minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
        format: THREE.RGBAFormat, type: THREE.UnsignedByteType, depthBuffer: false, stencilBuffer: false,
      }
      this.pixelRT = new THREE.WebGLRenderTarget(cfg.cols, cfg.rows, opts)
      // sized at every sample: they follow the frame's resolution
      this.pixelMid ??= new THREE.WebGLRenderTarget(1, 1, opts)
      this.pixelRow ??= new THREE.WebGLRenderTarget(1, 1, opts)
      this.pixelBuf = new Uint8Array(cfg.cols * cfg.rows * 4)
    }
    this.pixelCfg = cfg
  }

  private samplePixelMap() {
    const cfg = this.pixelCfg
    const mid = this.pixelMid, row = this.pixelRow
    if (!cfg || !this.pixelRT || !mid || !row || !this.pixelBuf || this.pixelBusy || !this.onPixelFrame) return
    // with the context lost the readback's promise never settles, and pixelBusy would stay on for good
    if (this.isContextLost()) return
    // a due time that advances by whole steps, 2 ms of tolerance: frame times
    // jitter, and "30 fps" on a 60 Hz screen came out at 23
    const now = performance.now()
    if (now < this.pixelDue - 2) return
    this.pixelDue = Math.max(this.pixelDue + 1000 / cfg.fps, now)
    // the master pass again, into a half-size target: same brightness, same
    // blackout, same grade the projector shows. The texture is still bound.
    // Not the keystone: that corrects the projector, and the panel is straight.
    mid.setSize(Math.max(cfg.cols, Math.ceil(this.resolution.x / 2)), Math.max(cfg.rows, Math.ceil(this.resolution.y / 2)))
    row.setSize(cfg.cols, mid.height)
    const warp = this.masterMaterial.uniforms.uWarpOn, warpOn = warp.value
    warp.value = false
    this.renderPass(this.masterMaterial, mid)
    warp.value = warpOn
    // each LED is the average of its patch of the frame, one axis at a time
    const au = this.pixelAvgMaterial.uniforms
    au.tDiffuse.value = mid.texture
    au.uSpan.value.set(1 / cfg.cols, 0)
    au.uTaps.value = Math.ceil(mid.width / cfg.cols)
    this.renderPass(this.pixelAvgMaterial, row)
    au.tDiffuse.value = row.texture
    au.uSpan.value.set(0, 1 / cfg.rows)
    au.uTaps.value = Math.ceil(mid.height / cfg.rows)
    this.renderPass(this.pixelAvgMaterial, this.pixelRT)
    this.renderer.setRenderTarget(null)
    this.pixelBusy = true
    // async readback: no GPU stall on the render thread (three 0.170)
    this.renderer.readRenderTargetPixelsAsync(this.pixelRT, 0, 0, cfg.cols, cfg.rows, this.pixelBuf)
      .then(() => { this.onPixelFrame?.(this.pixelBuf!, cfg.cols, cfg.rows) })
      .catch(() => { /* a lost context; the next frame tries again */ })
      .finally(() => { this.pixelBusy = false })
  }

  /** Capture the next rendered frame as a PNG blob */
  screenshot(): Promise<Blob | null> {
    return new Promise(resolve => { this.screenshotCbs.push(resolve) })
  }

  /** Throttled audio push to the output window (~30Hz, plus every beat) */
  private syncAudioToOutput(bpm: number, beatDetected: boolean) {
    if (this.remote) return
    const now = performance.now()
    if (now - this.lastIpcTime < 33 && !beatDetected) return
    this.lastIpcTime = now
    try {
      window.api?.sendAudioData({
        bass: this.smoothBass,
        mid: this.smoothMid,
        high: this.smoothHigh,
        energy: this.smoothEnergy,
        sub: this.smoothSub,
        presence: this.smoothPresence,
        bassHit: this.bassHit,
        midHit: this.midHit,
        highHit: this.highHit,
        beatPulse: this.beatPulse,
        beatPhase: this.beatPhase,
        barPhase: this.barPhase,
        // Both windows accumulated these on their own, so the LFO phase and the
        // effect clock drifted apart within minutes — the control window's
        // value is the authority, local accumulation just fills the gaps
        beatClock: this.beatClock,
        effectTime: this.effectTime,
        effectTimeB: this.deckB.effectTime,
        bassTime: this.bassTime,
        highTime: this.highTime,
        // deck A's rate clocks, same rule: integrated in both windows, the
        // control's value wins. Tagged with the effect they belong to, because
        // the output can still be on the previous one (beat-synced switch).
        rateClocks: this.rateClockSnapshot(this.mainMaterial, this.usingCustom ? '__custom__' : this.currentEffect),
        rateClocksB: this.rateClockSnapshot(this.deckBMaterial, this.deckBEffect),
        // the packed texture bytes, not the raw bins: the projector gets
        // exactly the picture the control window is drawing, no second pack
        spectrum: this.spectrumPixels,
        roll: this.rollDivision > 0,
        bpm,
        beatDetected,
        phase: this.phase,
      })
    } catch (_) {}
  }

  private rateClockSnapshot(mat: THREE.ShaderMaterial | null, fx: string): RateClockSnapshot | undefined {
    const list = mat && this.rateClocks.get(mat.uniforms)
    if (!list) return undefined
    const rc: RateClockSnapshot = { fx, v: list.map(c => c.acc.value) }
    if (list.some(c => c.held)) rc.h = list.map(c => c.held)
    return rc
  }

  dispose() {
    this.disposed = true
    this.audioFrameListeners.clear()
    this.trackChangeListeners.clear()
    this.frameRenderedListeners.clear()
    cancelAnimationFrame(this.animFrameId)
    if (this.watchdogId) { clearInterval(this.watchdogId); this.watchdogId = 0 }
    if (this.overlayIpcTimer) { clearTimeout(this.overlayIpcTimer); this.overlayIpcTimer = 0 }
    window.removeEventListener('resize', this.handleResize)
    this.renderer.dispose()
    this.rtA.dispose()
    this.rtB.dispose()
    this.rtPrev.dispose()
    this.rtTransition.dispose()
    this.disposeEffectMaterial(this.mainMaterial)
    this.passthroughMaterial.dispose()
    this.cameraMaterial.dispose()
    this.transitionMaterial.dispose()
    this.disposeEffectMaterial(this.transitionOldMaterial)
    this.overlayMaterial.dispose()
    this.overlays.forEach(o => this.teardownOverlay(o))
    this.overlays = []
    this.postMaterials.forEach(m => m.dispose())
    for (const rt of [this.rtDeckB, this.rtFreeze, this.rtAccum, this.rtAccum2, this.rtBloomA, this.rtBloomB, ...this.rtDelay]) rt.dispose()
    this.disposeEffectMaterial(this.deckBMaterial)
    this.deckMixMaterial.dispose()
    if (this.deckVideo) { this.deckVideo.pause(); this.deckVideo.removeAttribute('src'); this.deckVideo = null }
    this.deckVideoTex?.dispose(); this.deckVideoTex = null
    this.deckSeq?.dispose(); this.deckSeq = null
    this.teardownDeckHap()
    this.hapBlitMaterial?.dispose()
    this.dropFlash()
    this.masterMaterial.dispose()
    for (const rt of [this.pixelRT, this.pixelMid, this.pixelRow]) rt?.dispose()
    this.pixelAvgMaterial.dispose()
    this.motionBlurMaterial.dispose()
    this.bloomPrefilterMaterial.dispose()
    this.blurMaterial.dispose()
    this.quadGeometry.dispose()
    this.postGeometry.dispose()
    this.whiteTexture?.dispose()
    this.cardTexture?.dispose()
    this.spectrumTex?.dispose()
    this.pipesTex?.dispose()
    for (const t of Object.values(this.customTextures)) t.dispose()
    this.customTextures = {}
    this.stateListeners.clear()
  }
}

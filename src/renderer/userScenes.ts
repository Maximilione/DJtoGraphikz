import type { Engine } from '@engine/Engine'
import type { Genre, Phase, Scene, SceneParam, SceneShader } from '@engine/AutoVJ'
import { isfLibrary } from './isfLibrary'
import { readJson, writeJson } from './storage'

/**
 * The user's own Auto VJ scenes (P4): a look captured from the engine with
 * the genre and the phase it belongs to. They join the factory rotation, or
 * replace it for the phases where the user has some ("solo le mie").
 */
export interface UserScene extends Scene {
  id: string
  genre: Genre
  name: string
  /** ISO date, when it was captured */
  savedAt: string
}

export const USER_SCENES_KEY = 'djtographikz-user-scenes'
export const ONLY_MINE_KEY = 'djtographikz-user-scenes-only'
/** Fired when something other than the Auto VJ panel (the phone) changed the scenes or the flag */
export const USER_SCENES_EVENT = 'djg:user-scenes'

// Both read once and kept: the phone's 1 s tick and every command used to
// parse the whole list (params included) just to count the scenes. The only
// writers are below, so the cache cannot go stale.
let cache: UserScene[] | null = null
let onlyMine: boolean | null = null

export function loadUserScenes(): UserScene[] {
  if (!cache) {
    const raw = readJson<unknown>(USER_SCENES_KEY, [])
    cache = Array.isArray(raw) ? raw.filter(isUserScene) : []
  }
  return cache
}

/** false = not written (quota): the caller must not hand the list to the Auto VJ as if it were saved. */
export function saveUserScenes(list: UserScene[]): boolean {
  if (!writeJson(USER_SCENES_KEY, list)) return false
  cache = list
  return true
}

/** "Solo le mie": the flag the Auto VJ panel and the phone share. */
export function getOnlyMine(): boolean {
  if (onlyMine === null) onlyMine = readJson<unknown>(ONLY_MINE_KEY, false) === true
  return onlyMine
}

export function setOnlyMine(on: boolean): boolean {
  onlyMine = on
  return writeJson(ONLY_MINE_KEY, on)
}

function isUserScene(x: unknown): x is UserScene {
  const s = x as UserScene
  return !!s && typeof s.id === 'string' && typeof s.effect === 'string' && (s.name == null || typeof s.name === 'string')
    && typeof s.genre === 'string' && !(s.genre in {}) && typeof s.phase === 'string'
    && Array.isArray(s.posts) && s.posts.every(p => typeof p === 'string')
    // the Auto VJ reads every one of them at the change of scene
    && Object.values(s.params ?? {}).every(p => !!p && typeof p === 'object')
    && (s.shader === undefined || isShader(s.shader))
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)

/** The whole scene goes with a broken shader: without it, it would play the stock effect that was under */
function isShader(x: unknown): x is SceneShader {
  if (!isObj(x)) return false
  const text = (v: unknown) => typeof v === 'string' && v !== ''
  const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v)
  return (x.file === undefined ? text(x.frag) && (x.frag as string).length <= MAX_FRAG : text(x.file) && x.frag === undefined)
    && (x.params === undefined || (Array.isArray(x.params)
      && x.params.every(p => isObj(p) && text(p.key) && typeof p.label === 'string' && num(p.min) && num(p.max) && num(p.default))))
    && (x.images === undefined || (isObj(x.images) && Object.values(x.images).every(v => typeof v === 'string')))
}

/** Characters of a pasted source: the scenes share localStorage with everything else */
const MAX_FRAG = 200 * 1024

/** The imported shader on air as part of a scene; a string says why it cannot be. */
function shaderFromLook(engine: Engine): SceneShader | string {
  const { customShader: frag = '', customParams, customImageInputs = [], customImagePaths = {} } = engine.createPreset('')
  const shown = engine.getCustomImages()
  if (customImageInputs.some(n => shown[n] && !customImagePaths[n])) return 'Questo shader usa un\'immagine non in libreria: scegli di nuovo l\'immagine, poi salva la scena'
  const images = customImageInputs.length ? { images: Object.fromEntries(customImageInputs.map(n => [n, customImagePaths[n] ?? ''])) } : {}
  const file = isfLibrary().ok.find(f => f.frag === frag)?.name
  if (file) return { file, ...images }
  if (frag.length > MAX_FRAG) return 'Questo shader è troppo lungo per una scena: salvalo come look'
  return { frag, params: customParams, ...images }
}

/** The current look as a scene: effect or imported shader, every param with its mapping, the post chain. A string says why it cannot be one. */
export function sceneFromLook(engine: Engine, genre: Genre, phase: Phase, name?: string): UserScene | string {
  const effect = engine.getCurrentEffect()
  const shader = engine.isUsingCustomShader() ? shaderFromLook(engine) : undefined
  if (typeof shader === 'string') return shader
  const params: Record<string, SceneParam> = {}
  for (const def of engine.getParamDefs()) {
    const st = engine.getParamState(def.key)
    params[def.key] = st.source && st.source !== 'none'
      ? { value: st.value, source: st.source, depth: st.depth, lfoRate: st.lfoRate }
      : { value: st.value }
  }
  return {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    genre, phase, effect, ...(shader && { shader }), params,
    posts: engine.getActivePosts(),
    amounts: Object.fromEntries(engine.getPostChain().map(p => [p.id, p.amount])),
    name: name?.trim() || (shader ? shader.file ?? 'Shader incollato' : effect),
    savedAt: new Date().toISOString(),
  }
}

/** Grouped the way the Auto VJ wants them */
export function userScenesByGenre(list: UserScene[]): Partial<Record<Genre, Scene[]>> {
  const out: Partial<Record<Genre, Scene[]>> = {}
  for (const s of list) (out[s.genre] ??= []).push({ effect: s.effect, ...(s.shader && { shader: s.shader }), phase: s.phase, posts: s.posts, amounts: s.amounts, params: s.params })
  return out
}

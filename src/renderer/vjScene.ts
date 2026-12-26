import type { Engine } from '@engine/Engine'
import type { Scene, SceneCut } from '@engine/AutoVJ'
import { effectLabel } from './catalog'
import { isfLibrary } from './isfLibrary'

/** The scene's name for the screen: an imported shader goes by its file */
export const sceneLabel = (scene: Scene): string =>
  scene.shader ? scene.shader.file ?? 'Shader incollato' : effectLabel(scene.effect)

/**
 * An Auto VJ scene on the engine: effect or imported shader, then its params.
 * The caller batches it. false = the shader is not there or does not compile,
 * and nothing changed.
 */
export function applyScene(eng: Engine, scene: Scene, cut: SceneCut): boolean {
  if (scene.shader) {
    if (!applyShader(eng, scene.shader, cut)) return false
    eng.resetParams()
  } else {
    // the Auto VJ decides how to move into a scene (the drop cuts, a break
    // fades slow); the user's own transition comes back right after
    const prevType = eng.getTransitionType()
    const prevSeconds = eng.getTransitionDuration()
    eng.setTransitionType(cut.type)
    eng.setTransitionDuration(cut.seconds)
    // immediate: the Auto VJ already waited for its downbeat, and with
    // beat sync the params below would land on the outgoing effect
    eng.setEffect(scene.effect, { immediate: true })
    eng.setTransitionType(prevType)
    eng.setTransitionDuration(prevSeconds)
    // tuned params + audio mappings make the scene, not just the effect. The ones
    // it does not name go back to default, or the peak ran at the build's speed.
    // Not when setEffect refused the id: the effect on air is not this scene's.
    if (!eng.isUsingCustomShader() && eng.getCurrentEffect() === scene.effect) eng.resetParams()
  }
  for (const [key, sp] of Object.entries(scene.params ?? {})) {
    if (typeof sp.value === 'number') eng.setParamValue(key, sp.value)
    if (sp.source) eng.setParamMapping(key, sp.source, sp.depth ?? 0.5, sp.lfoRate)
    else eng.setParamMapping(key, 'none', 0.5)
  }
  return true
}

/** setCustomShader compiles on the spot and always cuts, whatever `cut` asks for */
function applyShader(eng: Engine, shader: NonNullable<Scene['shader']>, cut: SceneCut): boolean {
  const lib = shader.file ? isfLibrary().ok.find(f => f.name === shader.file) : undefined
  const frag = shader.file ? lib?.frag : shader.frag
  if (!frag) return false
  const params = lib?.params ?? shader.params ?? []
  if (!eng.hasCustomShader(frag, params)) {
    // the drop must not wait for a compiler
    if (cut.seconds === 0 && !eng.wasCompiled(frag)) return false
    if (!eng.setCustomShader(frag, params, lib?.imageInputs ?? Object.keys(shader.images ?? {}))) return false
  }
  const paths = Object.entries(shader.images ?? {}).filter(([, path]) => path)
  if (paths.length) eng.loadPresetImages({ customShader: frag, customImagePaths: Object.fromEntries(paths) })
  return true
}

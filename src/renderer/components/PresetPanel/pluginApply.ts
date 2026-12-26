/** What applying a preset or a plugin's mappings has to say to the user, out of React so check-plugins can run it */
import type { Engine, Preset } from '@engine/Engine'
import type { AudioSource } from '@engine/EffectParams'
import type { PluginMapping } from '../../../shared/plugins'
import { ALL_EFFECTS } from '../../catalog'

/**
 * applyPreset, with the reason when the look is not on air: the engine skips an
 * unknown effect and a shader that does not compile without throwing.
 */
export function applyPresetChecked(engine: Engine, preset: Preset, onManual?: () => void): string | null {
  // before onManual: a look that cannot play must not take the wall from the Auto VJ
  if (!preset.customShader && !ALL_EFFECTS.some(fx => fx.id === preset.effect)) return `l'effetto "${preset.effect}" non esiste`
  onManual?.()   // before the preset: letting go puts back the user's Intensity and camera push
  try { engine.applyPreset(preset) } catch (e) { return (e as Error)?.message || String(e) }
  if (preset.customShader && engine.getCustomShaderSource() !== preset.customShader) return engine.getLastShaderError() || 'shader rifiutato'
  return null
}

/** Applies a plugin's suggested mappings to the effect on air; returns the names it has no parameter for */
export function applyPluginMapping(engine: Engine, params: Record<string, PluginMapping>): string[] {
  const defs = engine.getParamDefs()
  const missing: string[] = []
  for (const [name, v] of Object.entries(params)) {
    // an ISF "long" input is exposed as `<name>_f`, a name the plugin's author never sees
    const d = defs.find(d => d.key === name) ?? defs.find(d => d.key === `${name}_f`)
    if (!d) { missing.push(name); continue }
    if (typeof v.value === 'number') engine.setParamValue(d.key, v.value)
    engine.setParamMapping(d.key, v.source as AudioSource, v.depth, v.lfoRate)
  }
  return missing
}

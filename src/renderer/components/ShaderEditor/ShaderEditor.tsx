import React, { useState, useCallback, useRef, useEffect } from 'react'
import type { Engine } from '@engine/Engine'
import type { EffectParam } from '@engine/EffectParams'
import { loadISF } from '@engine/IsfLoader'
import { loadShadertoy } from '@engine/ShadertoyLoader'
import { Panel } from '../Panel/Panel'
import { pushToast } from '../Toasts/Toasts'
import { saveBlob } from '../../download'

interface ShaderEditorProps {
  engine: Engine | null
  /** a pick by hand takes the wall from the Auto VJ; called only once a shader is really up */
  onManual?: () => void
}

/** A shader source is kilobytes; anything bigger is the wrong file. */
const MAX_TEXT_BYTES = 2 * 1024 * 1024

/**
 * The three imports share one picker: file.text() rejects (file moved,
 * permission), and the loaders and the compile can throw. Each used to be an
 * unhandled rejection and a click that did nothing.
 */
function pickTextFile(accept: string, onText: (text: string, name: string) => void) {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = accept
  input.onchange = async () => {
    const file = input.files?.[0]
    if (!file) return
    if (file.size > MAX_TEXT_BYTES) {
      pushToast(`"${file.name}" è troppo grande per essere uno shader (${(file.size / 1048576).toFixed(1)} MB)`, 'shader-import', undefined, 'err')
      return
    }
    try {
      onText(await file.text(), file.name)
    } catch (e) {
      console.error('[Shader] import fallito:', e)
      pushToast(`Import di "${file.name}" non riuscito: ${(e as Error).message}`, 'shader-import', undefined, 'err')
    }
  }
  input.click()
}

// ---- Fractal/animation templates ----
const TEMPLATES: { name: string; category: string; code: string }[] = [
  {
    name: 'Mandelbrot',
    category: 'Frattali',
    code: `precision highp float;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uEnergy;
uniform float uBeat;
uniform vec3 uColor1;
uniform vec3 uColor2;
uniform vec3 uColor3;
uniform vec2 uResolution;
varying vec2 vUv;

void main() {
  vec2 uv = (gl_FragCoord.xy - uResolution * 0.5) / uResolution.y;
  float zoom = 2.5 - uBass * 0.5;
  vec2 c = uv * zoom + vec2(-0.5, 0.0);
  c += vec2(sin(uTime * 0.1) * 0.3, cos(uTime * 0.13) * 0.2);
  vec2 z = vec2(0.0);
  float iter = 0.0;
  for (float i = 0.0; i < 64.0; i++) {
    if (dot(z, z) > 4.0) break;
    z = vec2(z.x*z.x - z.y*z.y, 2.0*z.x*z.y) + c;
    iter = i;
  }
  float f = iter / 64.0;
  float phase = f * 6.0 + uTime * 0.5;
  vec3 color = uColor1 * sin(phase) * 0.5 + uColor2 * sin(phase + 2.094) * 0.5 + uColor3 * sin(phase + 4.189) * 0.5;
  color = abs(color) * (1.0 + uBeat * 0.5);
  if (dot(z, z) <= 4.0) color = vec3(0.0);
  gl_FragColor = vec4(color, 1.0);
}`,
  },
  {
    name: 'Julia Set',
    category: 'Frattali',
    code: `precision highp float;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uEnergy;
uniform float uBeat;
uniform vec3 uColor1;
uniform vec3 uColor2;
uniform vec3 uColor3;
uniform vec2 uResolution;
varying vec2 vUv;

void main() {
  vec2 uv = (gl_FragCoord.xy - uResolution * 0.5) / uResolution.y;
  float t = uTime * 0.2;
  vec2 c = vec2(-0.7 + sin(t) * 0.15 + uBass * 0.08, 0.27 + cos(t * 0.7) * 0.1 + uMid * 0.05);
  vec2 z = uv * (1.8 - uBeat * 0.2);
  float cs = cos(t * 0.15), sn = sin(t * 0.15);
  z = vec2(z.x*cs - z.y*sn, z.x*sn + z.y*cs);
  float iter = 0.0;
  for (float i = 0.0; i < 50.0; i++) {
    if (dot(z, z) > 4.0) break;
    z = vec2(z.x*z.x - z.y*z.y, 2.0*z.x*z.y) + c;
    iter = i;
  }
  float f = iter / 50.0;
  vec3 color = mix(uColor1, uColor2, sin(f * 8.0 + uTime) * 0.5 + 0.5);
  color = mix(color, uColor3, sin(f * 12.0 + uTime * 0.7) * 0.5 + 0.5);
  color *= f * 2.0 * (1.0 + uBeat * 0.8);
  if (dot(z, z) <= 4.0) color = uColor1 * 0.1;
  gl_FragColor = vec4(color, 1.0);
}`,
  },
  {
    name: 'Burning Ship',
    category: 'Frattali',
    code: `precision highp float;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uEnergy;
uniform float uBeat;
uniform vec3 uColor1;
uniform vec3 uColor2;
uniform vec3 uColor3;
uniform vec2 uResolution;
varying vec2 vUv;

void main() {
  vec2 uv = (gl_FragCoord.xy - uResolution * 0.5) / uResolution.y;
  float zoom = 2.0 - uBass * 0.3;
  vec2 c = uv * zoom + vec2(-0.4, -0.5);
  c.x += sin(uTime * 0.08) * 0.2;
  c.y += cos(uTime * 0.1) * 0.15;
  vec2 z = vec2(0.0);
  float iter = 0.0;
  for (float i = 0.0; i < 60.0; i++) {
    if (dot(z, z) > 4.0) break;
    z = abs(z);
    z = vec2(z.x*z.x - z.y*z.y, 2.0*z.x*z.y) + c;
    iter = i;
  }
  float f = iter / 60.0;
  vec3 color = uColor1 * pow(f, 0.8) + uColor2 * pow(f, 1.5) * 0.5;
  color += uColor3 * smoothstep(0.8, 1.0, fract(f * 5.0)) * 0.5;
  color *= 1.0 + uBeat * 0.6;
  gl_FragColor = vec4(color, 1.0);
}`,
  },
  {
    name: 'Sierpinski',
    category: 'Frattali',
    code: `precision highp float;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uEnergy;
uniform float uBeat;
uniform vec3 uColor1;
uniform vec3 uColor2;
uniform vec3 uColor3;
uniform vec2 uResolution;
varying vec2 vUv;

void main() {
  vec2 uv = (gl_FragCoord.xy - uResolution * 0.5) / uResolution.y;
  float t = uTime * 0.3;
  float cs = cos(t * 0.2), sn = sin(t * 0.2);
  uv = vec2(uv.x*cs - uv.y*sn, uv.x*sn + uv.y*cs);
  float scale = 1.0 + uBass * 0.5;
  uv *= scale;
  float d = 1e10;
  for (int i = 0; i < 8; i++) {
    uv = abs(uv) - 0.5;
    if (uv.x < uv.y) uv = uv.yx;
    uv -= 0.5;
    uv *= 2.0;
    d = min(d, length(uv));
  }
  d = d / pow(2.0, 8.0);
  float f = 1.0 - smoothstep(0.0, 0.02, d);
  vec3 color = uColor1 * f + uColor2 * (1.0 - f) * 0.1;
  color += uColor3 * exp(-d * 200.0) * 0.5;
  color *= 1.0 + uBeat * 0.5;
  gl_FragColor = vec4(color, 1.0);
}`,
  },
  {
    name: 'Spiral Zoom',
    category: 'Animazione',
    code: `precision highp float;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uEnergy;
uniform float uBeat;
uniform vec3 uColor1;
uniform vec3 uColor2;
uniform vec3 uColor3;
uniform vec2 uResolution;
varying vec2 vUv;
#define PI 3.14159265359

void main() {
  vec2 uv = (gl_FragCoord.xy - uResolution * 0.5) / uResolution.y;
  float r = length(uv);
  float a = atan(uv.y, uv.x);
  float speed = 1.0 + uBass * 3.0;
  float spiral = sin(a * 5.0 + r * 20.0 - uTime * speed + uBeat * 2.0);
  spiral = smoothstep(0.0, 0.1, spiral);
  float rings = sin(r * 30.0 - uTime * speed * 2.0);
  rings = smoothstep(0.8, 1.0, rings);
  float pattern = max(spiral * 0.7, rings);
  float colorPhase = a / PI * 0.5 + uTime * 0.1 + r * 2.0;
  vec3 color = uColor1 * sin(colorPhase * 6.28) * 0.5 + 0.5;
  color += uColor2 * sin(colorPhase * 6.28 + 2.094) * 0.5;
  color += uColor3 * rings * 0.8;
  color *= pattern * (1.0 + uBeat * 0.5);
  color += mix(uColor1, uColor2, 0.5) * exp(-r * 4.0) * (0.2 + uBeat * 0.8);
  gl_FragColor = vec4(color, 1.0);
}`,
  },
  {
    name: 'Kaleidoscope Fractal',
    category: 'Frattali',
    code: `precision highp float;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uEnergy;
uniform float uBeat;
uniform vec3 uColor1;
uniform vec3 uColor2;
uniform vec3 uColor3;
uniform vec2 uResolution;
varying vec2 vUv;
#define TAU 6.28318530718

void main() {
  vec2 uv = (gl_FragCoord.xy - uResolution * 0.5) / uResolution.y;
  float t = uTime * 0.4;
  float r = length(uv);
  float a = atan(uv.y, uv.x);
  float folds = floor(6.0 + uMid * 4.0);
  float fa = mod(a + t * 0.1, TAU / folds);
  if (fa > TAU / folds * 0.5) fa = TAU / folds - fa;
  vec2 p = vec2(cos(fa), sin(fa)) * r;
  // IFS fractal
  vec3 color = vec3(0.0);
  float scale = 1.0;
  for (int i = 0; i < 6; i++) {
    p = abs(p) - 0.5 - uBass * 0.1;
    float cs = cos(t * 0.1 + float(i)), sn = sin(t * 0.1 + float(i));
    p = vec2(p.x*cs - p.y*sn, p.x*sn + p.y*cs);
    p *= 1.5;
    scale *= 1.5;
    float d = length(p) / scale;
    vec3 c = (mod(float(i), 3.0) < 1.0) ? uColor1 : (mod(float(i), 3.0) < 2.0) ? uColor2 : uColor3;
    color += c * exp(-d * 10.0) * 0.3;
  }
  color *= 1.0 + uBeat * 0.6;
  color *= smoothstep(1.0, 0.2, r);
  gl_FragColor = vec4(color, 1.0);
}`,
  },
  {
    name: 'Template vuoto',
    category: 'Base',
    code: `precision highp float;

// Audio uniforms (updated every frame)
uniform float uTime;       // elapsed seconds
uniform float uBass;       // 0-1 bass energy
uniform float uMid;        // 0-1 mid energy
uniform float uHigh;       // 0-1 high energy
uniform float uEnergy;     // 0-1 overall energy
uniform float uBeat;       // 1.0 on beat, decays to 0
uniform vec3 uColor1;      // palette color 1
uniform vec3 uColor2;      // palette color 2
uniform vec3 uColor3;      // palette color 3
uniform vec2 uResolution;  // viewport size

varying vec2 vUv;

void main() {
  // Normalized coords: center = (0,0), y range = -0.5..0.5
  vec2 uv = (gl_FragCoord.xy - uResolution * 0.5) / uResolution.y;

  // Your code here
  vec3 color = vec3(0.0);
  color += uColor1 * (0.5 + 0.5 * sin(uTime + uv.x * 10.0));
  color += uColor2 * (0.5 + 0.5 * cos(uTime * 0.7 + uv.y * 8.0));
  color *= 0.5 + uBeat * 0.5;

  gl_FragColor = vec4(color, 1.0);
}`,
  },
]

// Grouped once: TEMPLATES is a constant, and this reduce used to run again on
// every keystroke in the editor
const TEMPLATE_CATEGORIES = TEMPLATES.reduce((acc, t, i) => {
  if (!acc[t.category]) acc[t.category] = []
  acc[t.category].push({ ...t, index: i })
  return acc
}, {} as Record<string, (typeof TEMPLATES[0] & { index: number })[]>)

// survives the unmount when the mode leaves Pro; session only, not saved to disk
let kept: { code: string; meta: { params: EffectParam[]; imageInputs: string[] } | null } | null = null

function ShaderEditorImpl({ engine, onManual }: ShaderEditorProps) {
  const [code, setCode] = useState(() => kept?.code ?? TEMPLATES[TEMPLATES.length - 1].code)
  const [error, setError] = useState<string | null>(null)
  const [liveMode, setLiveMode] = useState(false)
  const [lastApplied, setLastApplied] = useState('')
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const debounceRef = useRef<number>(0)
  // params and image inputs of the imported ISF/Shadertoy; null for a template
  // or a .frag, which have none: setCustomShader(code) alone kept the previous
  // shader's defs, so dead sliders stayed in the Effetti panel
  const meta = useRef<{ params: EffectParam[]; imageInputs: string[] } | null>(kept?.meta ?? null)
  useEffect(() => { kept = { code, meta: meta.current } }, [code])
  // a template or a .frag replaced hand-written code with no way back
  const replaceCode = useCallback((next: string) => {
    const prev = code, prevMeta = meta.current
    meta.current = null
    setCode(next)
    setError(null)
    if (prev !== next && !TEMPLATES.some(t => t.code === prev)) {
      pushToast('Codice sostituito', 'shader-replace', { label: 'Annulla', fn: () => { setCode(prev); meta.current = prevMeta } })
    }
  }, [code])

  // Apply shader to engine
  const applyShader = useCallback(() => {
    if (!engine) return
    setError(null)
    const ok = engine.setCustomShader(code, meta.current?.params ?? [], meta.current?.imageInputs ?? [])
    if (ok) {
      onManual?.()
      setLastApplied(code)
    } else {
      setError(engine.getLastShaderError() || 'Compilazione shader fallita — dettagli in console')
    }
  }, [engine, code, onManual])

  // Live mode: auto-apply on code change with debounce
  useEffect(() => {
    if (!liveMode || !engine || code === lastApplied) return
    clearTimeout(debounceRef.current)
    debounceRef.current = window.setTimeout(() => {
      setError(null)
      const ok = engine.setCustomShader(code, meta.current?.params ?? [], meta.current?.imageInputs ?? [])
      if (ok) {
        onManual?.()
        setLastApplied(code)
      } else {
        setError(engine.getLastShaderError() || 'Errore di compilazione')
      }
    }, 500)
    return () => clearTimeout(debounceRef.current)
  }, [code, liveMode, engine, lastApplied, onManual])

  // Load template
  const loadTemplate = useCallback((idx: number) => {
    replaceCode(TEMPLATES[idx].code)
  }, [replaceCode])

  // Import an ISF generator: parse header → auto-sliders, transpile, apply
  const importISF = useCallback(() => {
    if (!engine) return
    pickTextFile('.fs,.isf,.frag,.glsl,.txt', (text, name) => {
      const res = loadISF(text, name)
      if ('error' in res) {
        setError(`ISF: ${res.error}`)
        return
      }
      // imageInputs passed too: omitted, the engine inherits the previous shader's
      const ok = engine.setCustomShader(res.fragment, res.params, res.imageInputs, true)
      if (ok) {
        onManual?.()
        replaceCode(res.fragment)   // it clears meta and the error: both go after
        meta.current = { params: res.params, imageInputs: res.imageInputs }
        setLastApplied(res.fragment)
        setError(res.warnings.length ? `ISF: ${res.warnings.join(', ')}` : null)
      } else {
        setError(`ISF: ${engine.getLastShaderError() || 'compilazione fallita'}`)
      }
    })
  }, [engine, onManual, replaceCode])

  // Import a Shadertoy shader: raw GLSL (one pass) or the API JSON (Buffer A-D)
  const importShadertoy = useCallback(() => {
    if (!engine) return
    pickTextFile('.glsl,.frag,.txt,.json', (text, name) => {
      const res = loadShadertoy(text, name)
      if ('error' in res) {
        setError(`Shadertoy: ${res.error}`)
        return
      }
      if (engine.setCustomShader(res.fragment, res.params, res.imageInputs, true)) {
        onManual?.()
        replaceCode(res.fragment)   // it clears meta and the error: both go after
        meta.current = { params: res.params, imageInputs: res.imageInputs }
        setLastApplied(res.fragment)
        setError(res.warnings.length ? `Shadertoy: ${res.warnings.join(', ')}` : null)
      } else {
        setError(`Shadertoy: ${engine.getLastShaderError() || 'compilazione fallita'}`)
      }
    })
  }, [engine, onManual, replaceCode])

  // Handle tab key in textarea
  const handleKeyDown = useCallback((e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Escape, and Shift+Tab, are the way OUT. Tab used to be swallowed without
    // checking shiftKey and there was no escape hatch: once the focus landed in
    // here it could not leave by keyboard at all — a mouse was the only way out.
    // Escape does nothing by itself in a textarea: blurred, the next Tab moves on
    // from here instead of indenting.
    // Focused once more in between: after an edit Chromium forgets where the focus was,
    // and that Tab started again from the top of the page.
    if (e.key === 'Escape') { const ta = e.currentTarget; ta.blur(); ta.focus(); ta.blur(); return }
    if (e.key === 'Tab' && e.shiftKey) return
    if (e.key === 'Tab') {
      e.preventDefault()
      const ta = e.currentTarget
      const start = ta.selectionStart
      const end = ta.selectionEnd
      const newCode = code.substring(0, start) + '  ' + code.substring(end)
      setCode(newCode)
      // Restore cursor
      setTimeout(() => {
        ta.selectionStart = ta.selectionEnd = start + 2
      }, 0)
    }
  }, [code])

  return (
    <Panel id="shader" title="Shader" defaultCollapsed group="right">
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        {/* Templates */}
        <div>
          <div className="cat-label">Template</div>
          {Object.entries(TEMPLATE_CATEGORIES).map(([cat, items]) => (
            <div key={cat} style={{ marginBottom: '4px' }}>
              <div className="cat-label" style={{ marginBottom: '2px' }}>{cat}</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '2px' }}>
                {items.map(t => (
                  <button
                    key={t.index}
                    className="btn btn-secondary btn-sm"
                    title={`Carica il template ${t.name} nell'editor`}
                    onClick={() => loadTemplate(t.index)}
                  >
                    {t.name}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>

        {/* Code editor */}
        <div>
          <div className="cat-label">Codice GLSL</div>
          <textarea
            ref={textareaRef}
            className={`code-edit${error ? ' error' : ''}`}
            value={code}
            onChange={e => setCode(e.target.value)}
            onKeyDown={handleKeyDown}
            spellCheck={false}
            title="Fragment shader GLSL — Tab indenta, Esc e poi Tab va avanti, Shift+Tab torna indietro"
          />
          <div className="u-hint" style={{ marginTop: '2px' }}>
            {code.split('\n').length} righe{code !== lastApplied ? ' · non applicato' : ''}
          </div>
        </div>

        {/* Error display */}
        {error && <div className="u-error">{error}</div>}

        {/* Controls */}
        <div style={{ display: 'flex', gap: '4px' }}>
          <button
            className="btn btn-primary btn-sm"
            onClick={applyShader}
            title="Compila e applica lo shader"
            style={{ flex: 1 }}
          >
            Applica shader
          </button>
          <button
            className={`btn btn-sm ${liveMode ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setLiveMode(!liveMode)}
            title="Applica da solo mentre scrivi, mezzo secondo dopo l'ultima modifica"
          >
            {liveMode ? 'Auto-applica ON' : 'Auto-applica'}
          </button>
        </div>

        {/* The sliders for these params are in the Effetti panel, on the left,
            where every other effect's params already are. Showing a second
            copy of the same controls here meant two sliders for one value. */}
        {engine?.isUsingCustomShader() && (
          <div className="u-hint">I parametri dello shader sono nel pannello Effetti, a sinistra.</div>
        )}

        {/* Save/Load */}
        <div style={{ display: 'flex', gap: '4px' }}>
          <button
            className="btn btn-secondary btn-sm"
            style={{ flex: 1 }}
            title="Salva lo shader corrente come file .frag"
            onClick={() => saveBlob(new Blob([code], { type: 'text/plain' }), 'custom-shader.frag')}
          >
            Esporta .frag
          </button>
          <button
            className="btn btn-secondary btn-sm"
            style={{ flex: 1 }}
            title="Carica un file .frag/.glsl nell'editor"
            onClick={() => pickTextFile('.frag,.glsl,.txt', text => replaceCode(text))}
          >
            Importa .frag
          </button>
          <button
            className="btn btn-secondary btn-sm"
            style={{ flex: 1 }}
            onClick={importISF}
            title="Importa un generator ISF: va subito sull'uscita, gli INPUTS diventano slider automatici"
          >
            Importa ISF
          </button>
          <button
            className="btn btn-secondary btn-sm"
            style={{ flex: 1 }}
            onClick={importShadertoy}
            title="Importa uno Shadertoy: va subito sull'uscita. Incolla il GLSL in un file, oppure il JSON dell'API per avere anche i Buffer A-D"
          >
            Importa Shadertoy
          </button>
        </div>

        {/* Uniforms reference */}
        <details className="u-hint">
          <summary style={{ cursor: 'pointer', marginBottom: '3px' }} title="Uniform disponibili nello shader">Uniform disponibili</summary>
          <div style={{ fontFamily: 'var(--font-mono)', lineHeight: '1.6', paddingLeft: '8px' }}>
            <div><span style={{ color: 'var(--accent)' }}>uTime</span> — float, secondi trascorsi</div>
            <div><span style={{ color: 'var(--accent)' }}>uBass</span> — float, energia bassi 0-1</div>
            <div><span style={{ color: 'var(--accent)' }}>uMid</span> — float, energia medi 0-1</div>
            <div><span style={{ color: 'var(--accent)' }}>uHigh</span> — float, energia alti 0-1</div>
            <div><span style={{ color: 'var(--accent)' }}>uEnergy</span> — float, energia totale 0-1</div>
            <div><span style={{ color: 'var(--accent)' }}>uBeat</span> — float, 1.0 sul beat, decade</div>
            <div><span style={{ color: 'var(--accent)' }}>uColor1..3</span> — vec3, colori palette</div>
            <div><span style={{ color: 'var(--accent)' }}>uResolution</span> — vec2, dimensioni viewport</div>
            <div><span style={{ color: 'var(--accent)' }}>vUv</span> — vec2, coordinate UV 0..1</div>
          </div>
        </details>
      </div>
    </Panel>
  )
}

/** Memoised: App re-renders on every slider tick and remote command; this panel only depends on the engine. */
export const ShaderEditor = React.memo(ShaderEditorImpl)

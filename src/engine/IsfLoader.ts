import type { EffectParam } from './EffectParams'

export interface IsfResult {
  fragment: string
  params: EffectParam[]
  name: string
  warnings: string[]
  /** sampler2D inputs (ISF type "image") — the user picks a picture for each */
  imageInputs: string[]
}

/** The param key for an input NAME as its author wrote it: bool and long inputs live under `NAME_f` */
export function paramKeyFor(params: EffectParam[], name: string): string | undefined {
  return (params.find(d => d.key === name) ?? params.find(d => d.key === `${name}_f`))?.key
}

// ponytail: generator-only ISF support (float/bool inputs). Filters and audio
// inputs → clear error, add if ever needed. Multi-pass IS supported: each ISF
// PASS becomes an engine buffer pass and the body is emitted once per pass with
// its own PASSINDEX, which is how ISF itself distinguishes them.

const UNSUPPORTED_TYPES = new Set(['audio', 'audioFFT'])

const fnum = (v: unknown, d: number) => {
  const n = typeof v === 'number' && isFinite(v) ? v : d
  return Number.isInteger(n) ? n.toFixed(1) : String(n)
}

/**
 * GLSL ES forbids non-constant global initializers (fine on desktop GL, where
 * most ISF shaders were written). Split `float x = TIME * 2.;` at global scope
 * into a bare declaration + an assignment injected at the top of main().
 */
// constant expressions (numbers, true/false, constructors of those) are legal
function nonConstExpr(expr: string): boolean {
  const refs = expr
    .replace(/\b(vec[234]|mat[234]|float|int|bool)\s*\(/g, '(')
    .replace(/\b(true|false)\b/g, '')
  return /[A-Za-z_]/.test(refs)
}

/** Split on commas at parenthesis depth 0 ("a = f(1.,2.), b = 3." → 2 parts) */
function splitTopLevel(s: string): string[] {
  const parts: string[] = []
  let depth = 0, start = 0
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (c === '(') depth++
    else if (c === ')') depth--
    else if (c === ',' && depth === 0) { parts.push(s.slice(start, i)); start = i + 1 }
  }
  parts.push(s.slice(start))
  return parts
}

function hoistGlobalInits(rawBody: string): { body: string; inits: string[] } {
  // block comments blanked (newlines kept) so braces inside them don't skew depth
  // line comments matched first: a `/*` after `//` opens nothing
  const body = rawBody.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, m => m[1] === '/' ? m : m.replace(/[^\n]/g, ' '))
  const inits: string[] = []
  let depth = 0
  const lines = body.split('\n').map(line => {
    const code = line.replace(/\/\/.*$/, '')
    const d = depth
    depth += (code.match(/\{/g) || []).length - (code.match(/\}/g) || []).length
    if (d !== 0) return line
    const m = code.match(/^\s*(const\s+)?(float|int|bool|vec[234]|mat[234])\s+(.+);\s*$/)
    if (!m || !m[3].includes('=')) return line
    const decls: string[] = []
    const lineInits: string[] = []
    for (const part of splitTopLevel(m[3])) {
      const pm = part.match(/^\s*([A-Za-z_]\w*)\s*(?:=\s*([\s\S]+))?\s*$/)
      if (!pm) return line // arrays or anything odd: leave the line untouched
      const expr = pm[2]?.trim()
      if (expr && nonConstExpr(expr)) {
        decls.push(pm[1])
        lineInits.push(`${pm[1]} = ${expr};`)
      } else {
        decls.push(expr ? `${pm[1]} = ${expr}` : pm[1])
      }
    }
    if (lineInits.length === 0) return line
    inits.push(...lineInits)
    return `${m[2]} ${decls.join(', ')};` // const dropped: assigned in main
  })
  return { body: lines.join('\n'), inits }
}

/** Inject statements at the top of every main() (an #if can hold two), not of a commented-out one */
function injectMain(body: string, stmts: string[]): string {
  if (stmts.length === 0) return body
  return body.replace(/^(?:(?!\/\/).)*void\s+main\s*\(\s*(void)?\s*\)(?:\s|\/\/[^\n]*\n)*\{/gm, m => m + '\n  ' + stmts.join('\n  '))
}

/**
 * Parse an ISF fragment shader: read the JSON header, turn float/bool INPUTS
 * into engine params, and transpile the body to our shader conventions.
 */
export function loadISF(source: string, fileName = 'ISF'): IsfResult | { error: string } {
  // The header is somebody else's JSON: `"INPUTS": 5`, a null entry, a PASSES
  // list of numbers all threw from in here, and the callers only look at
  // `.error` — the import dialog died with the shader still half listed.
  try {
    if (typeof source !== 'string') return { error: 'Sorgente ISF mancante' }
    return parseISF(source, fileName)
  } catch (e: any) {
    return { error: `ISF malformato: ${e?.message ?? e}` }
  }
}

function parseISF(source: string, fileName: string): IsfResult | { error: string } {
  source = source.replace(/\r\n?/g, '\n')   // `.` and `$` below stop at a \r
  // ISF metadata lives in the first /*{ ... }*/ comment block
  const match = source.match(/\/\*\s*(\{[\s\S]*?\})\s*\*\//)
  if (!match) return { error: 'Header JSON ISF non trovato (blocco /*{...}*/)' }

  let meta: any
  try {
    meta = JSON.parse(match[1])
  } catch (e: any) {
    return { error: `Header ISF non è JSON valido: ${e.message}` }
  }
  // `{...}` always parses to an object or throws, but INPUTS is whatever the author typed
  if (meta.INPUTS != null && !Array.isArray(meta.INPUTS)) return { error: 'Header ISF: INPUTS deve essere una lista' }

  const body = source.replace(match[0], '')

  // True filters only — generators that sample their own image INPUTS are fine
  // (IMG_* is mapped to texture2D in the prelude)
  if (/\binputImage\b/.test(body)) {
    return { error: 'Questo ISF è un filtro (usa inputImage) — supportiamo solo i generator' }
  }

  // Multi-pass: every PASS with a TARGET becomes a persistent engine buffer.
  // The body reads a target by its own name, so alias it onto the uniform the
  // engine actually binds.
  const passes: any[] = Array.isArray(meta.PASSES) ? meta.PASSES : []
  const targets: string[] = passes
    .map((p: any, i: number) => String(p?.TARGET || `djgPass${i}`).replace(/\W/g, '_'))
  const multiPass = passes.length > 1

  const warnings: string[] = []
  const params: EffectParam[] = []
  const uniformDecls: string[] = []
  const imageInputs: string[] = []
  const mainInits: string[] = []

  for (const input of meta.INPUTS ?? []) {
    const name = input?.NAME
    // the name goes into the GLSL as an identifier: anything else is not an input
    if (typeof name !== 'string' || !/^[A-Za-z_]\w*$/.test(name)) continue
    const type = input.TYPE ?? 'float'

    if (type === 'float' || type === 'bool') {
      const min = type === 'bool' ? 0 : (typeof input.MIN === 'number' ? input.MIN : 0)
      const max = type === 'bool' ? 1 : (typeof input.MAX === 'number' ? input.MAX : 1)
      const def = typeof input.DEFAULT === 'number' ? input.DEFAULT
        : input.DEFAULT === true ? 1
        : min
      if (type === 'bool') {
        // a `uniform bool` is uploaded as an int, so 0.88 of a beat would truncate to off.
        // A global and not a #define: the name may also be a function parameter
        uniformDecls.push(`uniform float ${name}_f;\nbool ${name};`)
        mainInits.push(`${name} = ${name}_f > 0.5;`)
      } else uniformDecls.push(`uniform float ${name};`)
      params.push({ key: type === 'bool' ? `${name}_f` : name, label: input.LABEL || name, min, max, default: Math.max(min, Math.min(max, def)) })
    } else if (type === 'long') {
      // dropdown-style int: expose as a stepless float slider over VALUES range
      const vals: number[] = Array.isArray(input.VALUES) && input.VALUES.length ? input.VALUES : [0, 1]
      const min = Math.min(...vals)
      const max = Math.max(...vals)
      const def = typeof input.DEFAULT === 'number' ? input.DEFAULT : min
      uniformDecls.push(`uniform float ${name}_f;\nint ${name};`)
      mainInits.push(`${name} = int(${name}_f + 0.5);`)
      params.push({ key: `${name}_f`, label: input.LABEL || name, min, max, default: Math.max(min, Math.min(max, def)) })
    } else if (type === 'color') {
      // plain global (not #define, not uniform): assignable, constant init is
      // legal — palette already drives the look via uColor1-3
      const d = Array.isArray(input.DEFAULT) ? input.DEFAULT : [1, 1, 1, 1]
      uniformDecls.push(`vec4 ${name} = vec4(${fnum(d[0], 1)}, ${fnum(d[1], 1)}, ${fnum(d[2], 1)}, ${fnum(d[3], 1)});`)
      warnings.push(`input colore "${name}" fissato al default`)
    } else if (type === 'point2D') {
      const d = Array.isArray(input.DEFAULT) ? input.DEFAULT : [0.5, 0.5]
      uniformDecls.push(`vec2 ${name} = vec2(${fnum(d[0], 0.5)}, ${fnum(d[1], 0.5)});`)
      if (/mouse|cursor|pointer|touch/i.test(name)) {
        // no mouse on a projector — slow Lissajous drift around the default.
        // Defaults ≤1 are normalized coords, bigger ones are pixels (ISF allows both)
        const norm = Math.abs(Number(d[0]) || 0) <= 1 && Math.abs(Number(d[1]) || 0) <= 1
        const amp = norm ? '0.25' : '0.25 * uResolution'
        mainInits.push(`${name} += ${amp} * vec2(sin(uTime * 0.31), cos(uTime * 0.23));`)
        warnings.push(`input point2D "${name}" animato in automatico`)
      } else {
        warnings.push(`input point2D "${name}" fissato al default`)
      }
    } else if (type === 'image') {
      uniformDecls.push(`uniform sampler2D ${name};`)
      imageInputs.push(name)
    } else if (type === 'event') {
      // one-shot triggers need per-frame plumbing we don't have — map to beat
      uniformDecls.push(`bool ${name} = false;`)
      mainInits.push(`${name} = uBeat > 0.5;`)
      warnings.push(`input event "${name}" mappato sul beat`)
    } else if (UNSUPPORTED_TYPES.has(type)) {
      warnings.push(`input "${name}" (${type}) ignorato`)
      // declare it anyway with a neutral value so the shader still compiles?
      // No — undeclared use would fail loudly, which is more honest. If the
      // body references it, compilation reports the missing symbol.
    }
  }

  // Compatibility prelude: ISF built-ins mapped onto our uniforms
  const prelude = `precision highp float;
varying vec2 vUv;
uniform float uTime;
uniform vec2 uResolution;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uEnergy;
uniform float uBeat;
uniform vec3 uColor1;
uniform vec3 uColor2;
uniform vec3 uColor3;
#define TIME uTime
#define RENDERSIZE uResolution
#define isf_FragNormCoord vUv
#define vv_FragNormCoord vUv
${multiPass
    // frames since the buffers were created: simulations seed themselves at 0
    ? 'uniform float uFrame;\n#define FRAMEINDEX int(uFrame)'
    // no memory to seed, and uTime is the same in both windows while uFrame is not
    : '#define FRAMEINDEX int(uTime * 60.0)'}
#define PASSINDEX 0
#define TIMEDELTA (1.0 / 60.0)
#define DATE vec4(2026.0, 1.0, 1.0, uTime)
#define IMG_NORM_PIXEL(i,c) texture2D(i,c)
#define IMG_PIXEL(i,c) texture2D(i,(c)/uResolution)
#define IMG_THIS_NORM_PIXEL(i) texture2D(i,vUv)
#define IMG_THIS_PIXEL(i) texture2D(i,vUv)
#define IMG_SIZE(i) uResolution
${multiPass ? targets.map(t => `uniform sampler2D tBuffer${t};\n#define ${t} tBuffer${t}`).join('\n') : ''}
${uniformDecls.join('\n')}
`

  const hoisted = hoistGlobalInits(body)
  const transpiled = injectMain(hoisted.body, [...mainInits, ...hoisted.inits])

  if (multiPass) {
    // One section per PASS, separated by the engine's marker. PASSINDEX is a
    // #define, so the same body compiles to a different pass each time — that
    // is exactly how an ISF multi-pass shader is meant to branch.
    const sections = targets.map((t, i) =>
      `//!DJG_BUFFER ${t}\n${prelude.replace('#define PASSINDEX 0', `#define PASSINDEX ${i}`)}${transpiled}`)
    warnings.push(`${targets.length} pass`)
    return {
      fragment: sections.join('\n'),
      params,
      name: meta.DESCRIPTION || fileName,
      warnings,
      imageInputs,
    }
  }

  return {
    // input drifts first: hoisted globals may reference them
    fragment: prelude + transpiled,
    params,
    name: meta.DESCRIPTION || fileName,
    warnings,
    imageInputs,
  }
}

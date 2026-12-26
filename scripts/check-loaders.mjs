#!/usr/bin/env node
/**
 * The shader importers are parsers, and a parser that quietly produces almost
 * right GLSL fails as a black projector ten minutes later. This runs both of
 * them plus the pass splitter over small inputs and asserts on the output.
 *
 *     node scripts/check-loaders.mjs
 */
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import assert from 'node:assert/strict'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))

async function load(file) {
  const out = await build({
    entryPoints: [join(REPO, 'src/engine', file)],
    bundle: true, format: 'esm', write: false, platform: 'neutral',
  })
  return import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))
}

const { loadISF } = await load('IsfLoader.ts')
const { loadShadertoy } = await load('ShadertoyLoader.ts')
const { splitCustomPasses } = await load('customPasses.ts')

// the two renderer pieces that take a custom shader's params as they come
const ui = await build({
  stdin: {
    contents: `export { smartMap } from './src/renderer/smartMap'
import { ParamControls } from './src/renderer/components/ParamControls/ParamControls'
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
export const paramPanel = engine => renderToStaticMarkup(createElement(ParamControls, { engine }))`,
    resolveDir: REPO, loader: 'tsx',
  },
  bundle: true, format: 'esm', write: false, platform: 'browser', jsx: 'automatic',
  alias: { '@engine': join(REPO, 'src/engine') }, define: { 'process.env.NODE_ENV': '"production"' },
})
globalThis.localStorage ??= { getItem: () => null, setItem() {} }
const { smartMap, paramPanel } = await import('data:text/javascript;base64,' + Buffer.from(ui.outputFiles[0].text).toString('base64'))

/** Just enough Engine for them, over the params of a loader result */
function fakeEngine(r) {
  const st = Object.fromEntries(r.params.map(p => [p.key, { value: p.default, source: 'none', depth: 0 }]))
  return {
    st, getParamDefs: () => r.params, getParamState: k => st[k], batch: fn => fn(), onState: () => () => {},
    getCurrentEffect: () => 'tunnel', isUsingCustomShader: () => true, getCustomShaderSource: () => r.fragment,
    setParamValue: (k, value) => { st[k].value = value },
    setParamMapping: (k, source, depth, lfoRate) => Object.assign(st[k], { source, depth, lfoRate }),
  }
}

let checks = 0, failed = 0
const check = (name, fn) => {
  checks++
  try { fn(); console.log('  ok', name) } catch (e) { failed++; console.error('  FALLITO', name, '\n   ', e.message) }
}

// ---- pass splitter ----
check('no marker = one pass', () => {
  const p = splitCustomPasses('void main(){}')
  assert.equal(p.length, 1)
  assert.equal(p[0].buffer, '')
})

check('code above the first marker is shared by every pass', () => {
  const p = splitCustomPasses('float helper();\n//!DJG_BUFFER A\nA\n//!DJG_MAIN\nM\n')
  assert.equal(p.length, 2)
  assert.equal(p[0].buffer, 'A')
  assert.equal(p[1].buffer, '')
  assert.ok(p[0].frag.includes('float helper();'))
  assert.ok(p[1].frag.includes('float helper();'))
  assert.ok(p[1].frag.includes('M'))
})

check('buffers only get a blit so something reaches the screen', () => {
  const p = splitCustomPasses('//!DJG_BUFFER A\nA\n')
  assert.equal(p.length, 2)
  assert.equal(p[1].buffer, '')
  assert.ok(p[1].frag.includes('texture2D(tBufferA, vUv)'))
})

check('a buffer marker can ask for clamped edges, and only then', () => {
  const p = splitCustomPasses('//!DJG_BUFFER A clamp\nA\n//!DJG_BUFFER B\nB\n//!DJG_MAIN\nM\n')
  assert.deepEqual(p.map(x => [x.buffer, !!x.clamp]), [['A', true], ['B', false], ['', false]])
})

// ---- ISF ----
const isf = (inputs, body, extra = {}) => {
  const r = loadISF(`/*${JSON.stringify({ INPUTS: inputs, ...extra })}*/\n${body}`)
  assert.ok(!('error' in r), r.error)
  return r
}
const isfHeader = (extra) => `/*{
  "DESCRIPTION": "t", "ISFVSN": "2",
  "INPUTS": [{"NAME":"amt","TYPE":"float","MIN":0,"MAX":1,"DEFAULT":0.5}]${extra}
}*/
void main() { gl_FragColor = vec4(amt, PASSINDEX, 0.0, 1.0); }`

check('ISF single pass keeps its INPUTS as params', () => {
  const r = loadISF(isfHeader(''))
  assert.ok(!('error' in r))
  assert.equal(r.params.length, 1)
  assert.equal(r.params[0].key, 'amt')
  assert.ok(r.fragment.includes('uniform float amt;'))
  assert.ok(!r.fragment.includes('//!DJG_BUFFER'))
})

check('ISF multi-pass emits one section per PASS with its own PASSINDEX', () => {
  const r = loadISF(isfHeader(', "PASSES": [{"TARGET":"bufA","PERSISTENT":true},{}]'))
  assert.ok(!('error' in r))
  const sections = r.fragment.split('//!DJG_BUFFER').length - 1
  assert.equal(sections, 2)
  assert.ok(r.fragment.includes('#define PASSINDEX 0'))
  assert.ok(r.fragment.includes('#define PASSINDEX 1'))
  // the body reads a target by name; it must land on the engine's uniform
  assert.ok(r.fragment.includes('#define bufA tBufferbufA'))
})

check('ISF filters are still refused, with a reason', () => {
  const r = loadISF('/*{"INPUTS":[]}*/\nvoid main(){ gl_FragColor = IMG_THIS_PIXEL(inputImage); }')
  assert.ok('error' in r)
  assert.match(r.error, /filtro/)
})

check('ISF FRAMEINDEX counts from the buffers\' birth when there are buffers', () => {
  const body = 'void main() { gl_FragColor = vec4(float(FRAMEINDEX)); }'
  const multi = isf([], body, { PASSES: [{ TARGET: 'a', PERSISTENT: true }, {}] }).fragment
  assert.equal(multi.split('uniform float uFrame;\n#define FRAMEINDEX int(uFrame)').length, 3)
  assert.ok(isf([], body).fragment.includes('#define FRAMEINDEX int(uTime * 60.0)'))
})

check('ISF: a /* inside a line comment opens nothing', () => {
  const f = isf([], '//******\nfloat f() { return 1.0; }\n/* { note */\nfloat t = TIME * 2.0;\nvoid main() { gl_FragColor = vec4(f() * t); }').fragment
  assert.ok(f.includes('float f() { return 1.0; }'))
  assert.match(f, /^float t;$/m)
})

check('ISF: CRLF gives the same shader as LF', () => {
  const src = '/*{"INPUTS":[]}*/\nfloat t = TIME * 2.0; // clock {\nfloat s = TIME;\nvoid main() { gl_FragColor = vec4(t + s); }'
  const lf = loadISF(src), crlf = loadISF(src.replace(/\n/g, '\r\n'))
  assert.match(lf.fragment, /^float t;$/m)
  assert.equal(crlf.fragment, lf.fragment)
})

check('ISF bool and long are globals set from a float, in every main()', () => {
  const r = isf([{ NAME: 'invert', TYPE: 'bool', DEFAULT: true }, { NAME: 'mode', TYPE: 'long', VALUES: [0, 1, 2] }],
    'float g(int mode) { return float(mode); }\n// void main() {\n#ifdef X\nvoid main() { }\n#else\nvoid main()\n{ gl_FragColor = vec4(invert ? g(mode) : 0.0); }\n#endif')
  assert.deepEqual(r.params.map(p => [p.key, p.label, p.default]), [['invert_f', 'invert', 1], ['mode_f', 'mode', 0]])
  assert.ok(!/uniform bool|#define (invert|mode)\b/.test(r.fragment))
  assert.equal(r.fragment.split(/\{\n  invert = invert_f > 0\.5;\n  mode = int\(mode_f \+ 0\.5\);/).length, 3)
  assert.match(r.fragment, /^\/\/ void main\(\) \{$/m)
})

check('ISF: a comment between main() and its brace does not lose the inputs', () => {
  const head = [{ NAME: 'inv', TYPE: 'bool', DEFAULT: true }, { NAME: 'mode', TYPE: 'long', VALUES: [0, 1], DEFAULT: 1 }]
  // the brace inside the comment is not the one that opens main
  const f = isf(head, 'float t = TIME * 2.0;\nvoid main() // entry { point // here\n// and here\n{ gl_FragColor = vec4(inv ? float(mode) * t : 0.0); }').fragment
  assert.match(f, /\n\{\s*inv = inv_f > 0\.5;\s*mode = int\(mode_f \+ 0\.5\);\s*t = TIME \* 2\.0;\s*gl_FragColor/)
})

check('ISF with MIN = MAX leaves the param panel standing', () => {
  const r = isf([{ NAME: 'solo', TYPE: 'float', MIN: 1, DEFAULT: 1 }, { NAME: 'uno', TYPE: 'long', VALUES: [0] }], 'void main() {}')
  assert.match(paramPanel(fakeEngine(r)), /solo/)
})

check('Magic Mapping leaves headroom to a 0..1 param that sits high', () => {
  const r = isf([{ NAME: 'glow', TYPE: 'float', DEFAULT: 1 }, { NAME: 'brightness', TYPE: 'float', DEFAULT: 0.9 }, { NAME: 'invert', TYPE: 'bool' }],
    'void main() { gl_FragColor = vec4(glow * brightness * float(invert)); }')
  const eng = fakeEngine(r)
  const { undo } = smartMap(eng)
  assert.equal(eng.st.glow.value, 0.35)
  assert.equal(eng.st.brightness.value, 0.35)
  assert.equal(eng.st.invert_f.source, 'beat')
  undo()
  assert.equal(eng.st.glow.value, 1)
  assert.equal(eng.st.glow.source, 'none')
})

// ---- Shadertoy ----
const TOY = 'void mainImage(out vec4 o, in vec2 f) { o = vec4(f / iResolution.xy, iTime, 1.0); }'

check('Shadertoy paste becomes one pass with the built-ins defined', () => {
  const r = loadShadertoy(TOY)
  assert.ok(!('error' in r))
  assert.ok(r.fragment.includes('#define iTime uTime'))
  assert.ok(r.fragment.includes('#define iResolution vec3(uResolution, 1.0)'))
  assert.ok(r.fragment.includes('mainImage(djgOut'))
  assert.ok(!r.fragment.includes('//!DJG_BUFFER'))
})

check('Shadertoy without mainImage is refused', () => {
  const r = loadShadertoy('void main(){}')
  assert.ok('error' in r)
})

check('Shadertoy JSON wires Buffer A into the image pass channel', () => {
  const json = JSON.stringify({ Shader: { info: { name: 'x' }, renderpass: [
    { type: 'common', code: 'float k(){return 1.0;}' },
    { type: 'buffer', outputs: [{ id: '4dX3Rr' }], inputs: [], code: TOY },
    { type: 'image', outputs: [{ id: '4dfGRr' }], inputs: [{ channel: 0, id: '4dX3Rr', ctype: 'buffer' }], code: TOY },
  ] } })
  const r = loadShadertoy(json)
  assert.ok(!('error' in r))
  const parts = splitCustomPasses(r.fragment)
  assert.equal(parts.length, 2)
  assert.equal(parts[0].buffer, 'A')
  assert.equal(parts[1].buffer, '')
  assert.ok(parts[1].frag.includes('#define iChannel0 tBufferA'))
  // common code must reach both passes
  assert.ok(parts[0].frag.includes('float k()'))
  assert.ok(parts[1].frag.includes('float k()'))
})

check('Shadertoy texture channels become image inputs', () => {
  const json = JSON.stringify({ Shader: { renderpass: [
    { type: 'image', outputs: [{ id: 'a' }], inputs: [{ channel: 1, id: 'z', ctype: 'texture' }], code: TOY },
  ] } })
  const r = loadShadertoy(json)
  assert.ok(!('error' in r))
  assert.deepEqual(r.imageInputs, ['iChannel1'])
  assert.ok(r.fragment.includes('uniform sampler2D iChannel1;'))
})

check('more buffers than the engine has is refused, not truncated', () => {
  const pass = (id) => ({ type: 'buffer', outputs: [{ id }], inputs: [], code: TOY })
  const json = JSON.stringify({ Shader: { renderpass: [
    pass('1'), pass('2'), pass('3'), pass('4'), pass('5'),
    { type: 'image', outputs: [{ id: 'i' }], inputs: [], code: TOY },
  ] } })
  const r = loadShadertoy(json)
  assert.ok('error' in r)
})

const toy = (...renderpass) => {
  const r = loadShadertoy(JSON.stringify({ Shader: { renderpass } }))
  assert.ok(!('error' in r), r.error)
  return { ...r, parts: splitCustomPasses(r.fragment) }
}
const buf = (id, inputs = []) => ({ type: 'buffer', outputs: [{ id }], inputs, code: TOY })
const img = (inputs = [], code = TOY) => ({ type: 'image', outputs: [{ id: 'out' }], inputs, code })

check('Shadertoy buffers keep their alpha, the image pass is opaque', () => {
  const { parts } = toy(buf('b'), img())
  assert.ok(parts[0].frag.includes('gl_FragColor = djgOut;'))
  assert.ok(parts[1].frag.includes('gl_FragColor = vec4(djgOut.rgb, 1.0);'))
})

check('Shadertoy JSON wrapped in an array is still JSON', () => {
  const r = loadShadertoy(JSON.stringify([{ info: { name: 'arr' }, renderpass: [buf('b'), img()] }]))
  assert.equal(r.name, 'arr')
  assert.equal(splitCustomPasses(r.fragment).length, 2)
})

check('iChannelResolution asks the wired textures, never an unbound sampler', () => {
  const code = 'void mainImage(out vec4 o, in vec2 f) { o = vec4(iChannelResolution[1].xy, iChannelTime[0], 1.0); }'
  const f = toy(img([{ channel: 1, id: 'z', ctype: 'texture' }], code)).fragment
  assert.ok(f.includes('iChannelResolution[1] = vec3(vec2(textureSize(iChannel1, 0)), 1.0);'))
  assert.equal(f.split('textureSize(').length, 2)
  assert.ok(!toy(img([{ channel: 1, id: 'z', ctype: 'texture' }])).fragment.includes('textureSize('))
})

check('Shadertoy sampler.wrap clamp reaches the buffer, unless its readers disagree', () => {
  const read = (id, wrap) => [{ channel: 0, id, ctype: 'buffer', sampler: { wrap } }]
  const clamp = r => r.parts.map(p => !!p.clamp)
  assert.deepEqual(clamp(toy(buf('b', read('b', 'clamp')), img(read('b', 'clamp')))), [true, false])
  assert.deepEqual(clamp(toy(buf('b', read('b', 'repeat')), img(read('b', 'repeat')))), [false, false])
  const mixed = toy(buf('b', read('b', 'clamp')), img(read('b', 'repeat')))
  assert.deepEqual(clamp(mixed), [false, false])
  assert.ok(mixed.warnings.some(w => /bordi diversi/.test(w)))
})

check('two pictures on the same channel get two inputs, the same picture one', () => {
  const tex = id => [{ channel: 0, id, ctype: 'texture' }]
  const two = toy(buf('b', tex('noise')), img(tex('photo')))
  assert.deepEqual(two.imageInputs, ['iChannel0', 'iChannel0_2'])
  assert.ok(!/#define iChannel0 /.test(two.parts[0].frag))
  assert.match(two.parts[1].frag, /uniform sampler2D iChannel0_2;[\s\S]*#define iChannel0 iChannel0_2\n/)
  assert.deepEqual(toy(buf('b', tex('noise')), img(tex('noise'))).imageInputs, ['iChannel0'])
})

console.log(`\n${checks - failed}/${checks} controlli ok`)
if (failed) process.exit(1)

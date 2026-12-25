#!/usr/bin/env node
/**
 * Scramble the renderer bundle after `electron-vite build`. The main process
 * is already V8 bytecode (bytecodePlugin; the preload is not, it is only IPC
 * channel names); the renderer cannot be (no node integration), so it gets javascript-obfuscator with the
 * light settings: renamed identifiers, strings with a space in them (the GLSL,
 * the messages) in an encoded array. Property names stay readable. No
 * control-flow flattening and no dead code: those cost frame time, and the
 * engine runs at 60 fps.
 *
 * Only our chunks: `three-*.js` and `vendor-*.js` are public libraries.
 *
 *     node scripts/obfuscate.mjs
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import JavaScriptObfuscator from 'javascript-obfuscator'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const dir = join(REPO, 'out/renderer/assets')
const SKIP = /^(three|vendor|qrcode)-/

// shaders readable in the text: the obfuscator writes a space as \x20
const shaders = js => js.match(/void(?: |\\x20)main/g)?.length ?? 0
let n = 0, before = 0, after = 0, glsl = 0, clear = 0
for (const name of readdirSync(dir)) {
  if (!name.endsWith('.js') || SKIP.test(name)) continue
  const file = join(dir, name)
  const src = readFileSync(file, 'utf8')
  const out = JavaScriptObfuscator.obfuscate(src, {
    compact: true,
    target: 'browser',
    identifierNamesGenerator: 'hexadecimal',
    renameGlobals: false,
    stringArray: true,
    stringArrayEncoding: ['base64'],
    // 0 + forceTransformStrings: only strings with whitespace are encoded. With
    // 0.8 `this.foo` became a function call too, in every per-frame loop: twice
    // the CPU. The obfuscator's README says 0 turns the array off, the installed
    // version still honours the forced ones: recheck when updating it
    stringArrayThreshold: 0,
    forceTransformStrings: ['\\s'],
    stringArrayRotate: true,
    stringArrayShuffle: true,
    stringArrayWrappersCount: 1,
    splitStrings: false,
    controlFlowFlattening: false,
    deadCodeInjection: false,
    selfDefending: false,
    debugProtection: false,
    disableConsoleOutput: false,
    transformObjectKeys: false,
    unicodeEscapeSequence: false,
    sourceMap: false,
  }).getObfuscatedCode()
  writeFileSync(file, out)
  n++; before += src.length; after += out.length
  glsl += shaders(src); clear += shaders(out)
}
console.log(`obfuscate: ${n} chunk, ${(before / 1024).toFixed(0)} → ${(after / 1024).toFixed(0)} kB, ${clear} shader su ${glsl} in chiaro`)
if (!n) { console.error('obfuscate: nessun chunk trovato in out/renderer/assets'); process.exit(1) }
// template literals escape the array (about 1 in 10); more means the option above stopped working
if (clear > glsl / 5) { console.error('obfuscate: il GLSL e\' rimasto in chiaro'); process.exit(1) }

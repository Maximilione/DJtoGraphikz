#!/usr/bin/env node
/**
 * The help menu, the pure part: when the flashing-lights notice is due, and
 * what the text for a support request never contains.
 *
 *     node scripts/check-help.mjs
 */
import { build } from 'esbuild'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import assert from 'node:assert/strict'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
async function load(file) {
  const out = await build({ entryPoints: [join(REPO, file)], bundle: true, format: 'esm', write: false, platform: 'neutral' })
  return import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))
}
const { flashNoticeDue, FLASH_NOTICE_VERSION } = await load('src/renderer/components/Help/noticeRule.ts')
const { supportText } = await load('src/renderer/components/Help/support.ts')

let checks = 0
const check = (name, fn) => { fn(); checks++; console.log('  ok', name) }

check('avviso: a chi non l\'ha accettato o ha accettato un altro testo', () => {
  assert.equal(flashNoticeDue(null, false, false), true)
  assert.equal(flashNoticeDue('0', false, false), true)
  assert.equal(flashNoticeDue(FLASH_NOTICE_VERSION, false, false), false)
})
check('avviso: mai nelle prove automatiche né alla ripresa da un crash', () => {
  assert.equal(flashNoticeDue(null, true, false), false)
  assert.equal(flashNoticeDue(null, false, true), false)
})

const facts = (over = {}) => ({
  app: { version: '1.2.3-beta', platform: 'darwin', arch: 'arm64' },
  outputs: [{ width: 1920, height: 1080, displayId: 7, label: 'EPSON di Mario' }, { width: 1536, height: 256 }],
  input: { running: true, kind: 'device', label: 'Scarlett di Mario (USB)' },
  checks: [
    { id: 'input', name: 'Ingresso audio', status: 'ok', detail: 'segnale per 6.0 s su 6' },
    { id: 'dmx', name: 'ArtNet / DMX', status: 'err', detail: 'invio fallito verso 10.0.0.42 (/Users/mario)' },
    { id: 'remote', name: 'Remote dal telefono', status: 'warn', detail: 'http://192.168.1.20:8080/?code=1234' },
  ],
  ...over,
})
check('assistenza: versione, sistema, uscite, tipo di ingresso, soundcheck', () => {
  assert.equal(supportText(facts()), [
    'DJtoGraphikz 1.2.3-beta', 'Sistema: macOS arm64', 'Uscite: 1920x1080, 1536x256', 'Ingresso audio: esterno',
    'Ultimo soundcheck: Ingresso audio ok, ArtNet / DMX errore, Remote dal telefono attenzione',
  ].join('\n'))
  const kind = input => /Ingresso audio: (.*)/.exec(supportText(facts({ input, checks: [] })))[1]
  assert.equal(kind({ running: true, kind: 'device', label: 'MacBook Pro Microphone (Built-in)' }), 'interno')
  assert.equal(kind({ running: true, kind: 'file', label: 'demo di Mario.mp3' }), 'file')
  assert.equal(kind({ running: false, kind: 'device', label: '' }), 'fermo')
  assert.doesNotMatch(supportText(facts({ checks: [] })), /soundcheck/)
})
check('assistenza: niente cartelle, indirizzi, codici o nomi di dispositivo', () => {
  for (const kind of ['device', 'file']) {
    const text = supportText(facts({ input: { running: true, kind, label: 'Scarlett di Mario (USB)' } }))
    assert.doesNotMatch(text, /mario|users|scarlett|epson|http|1234|\d+\.\d+\.\d+\.\d+/i)
  }
})
check('licenze: il file che il menu apre c\'è ed è nel pacchetto', () => {
  assert.ok(existsSync(join(REPO, 'THIRD_PARTY_LICENSES.txt')))
  assert.ok(JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8')).build.extraResources.includes('THIRD_PARTY_LICENSES.txt'))
})
console.log(`check:help: ${checks} casi ok`)

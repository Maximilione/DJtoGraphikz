#!/usr/bin/env node
/**
 * The one guard in front of every global hotkey. `B` is the blackout and `P`
 * the panic: where they fire and where they do not is asserted, not assumed.
 *
 *     node scripts/check-hotkeys.mjs
 */
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import assert from 'node:assert/strict'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const out = await build({
  entryPoints: [join(REPO, 'src/renderer/hotkeys.ts')],
  bundle: true, format: 'esm', write: false, platform: 'neutral',
})
const { shouldIgnoreHotkey, selectGivesBack } =
  await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))

// the least DOM the guard reads
class HTMLElement {
  constructor(tagName, o = {}) { Object.assign(this, { tagName, type: '', isContentEditable: false, attrs: [] }, o) }
  hasAttribute(a) { return this.attrs.includes(a) }
}
globalThis.HTMLElement = HTMLElement
let modalOpen = false
globalThis.document = { querySelector: sel => (sel === '[aria-modal="true"]' && modalOpen ? {} : null) }

const ev = (key, target, mods = {}) => ({ key, target, metaKey: false, ctrlKey: false, altKey: false, ...mods })
const body = new HTMLElement('BODY')
const button = new HTMLElement('BUTTON')

let checks = 0
const check = (name, fn) => { modalOpen = false; fn(); checks++; console.log('  ok', name) }

check('sulla pagina i tasti passano', () => {
  for (const k of ['b', 'f', 'p', '1', ' ']) assert.equal(shouldIgnoreHotkey(ev(k, body)), false, k)
})

check('un campo di testo li tiene per sé, un cursore no', () => {
  assert.equal(shouldIgnoreHotkey(ev('b', new HTMLElement('INPUT', { type: 'text' }))), true)
  assert.equal(shouldIgnoreHotkey(ev('b', new HTMLElement('TEXTAREA'))), true)
  const select = document.activeElement = new HTMLElement('SELECT')
  assert.equal(shouldIgnoreHotkey(ev('b', select)), true)
  document.activeElement = body
  assert.equal(shouldIgnoreHotkey(ev('b', new HTMLElement('INPUT', { type: 'range' }))), false)
  assert.equal(shouldIgnoreHotkey(ev('1', new HTMLElement('DIV', { attrs: ['tabindex'] }))), true)
})

check('un pulsante tiene solo Spazio e Invio', () => {
  assert.equal(shouldIgnoreHotkey(ev(' ', button)), true)
  assert.equal(shouldIgnoreHotkey(ev('Enter', button)), true)
  assert.equal(shouldIgnoreHotkey(ev('b', button)), false)
  assert.equal(shouldIgnoreHotkey(ev('Delete', button)), false)
})

check('una sezione ripiegabile tiene Spazio e Invio come un pulsante', () => {
  const summary = new HTMLElement('SUMMARY')
  assert.equal(shouldIgnoreHotkey(ev(' ', summary)), true)
  assert.equal(shouldIgnoreHotkey(ev('Enter', summary)), true)
  assert.equal(shouldIgnoreHotkey(ev('b', summary)), false)
})

check('un menu a tendina aperto col mouse restituisce i caratteri alle scorciatoie', () => {
  const select = new HTMLElement('SELECT')
  for (const k of ['p', 'b', '1', ' ']) assert.equal(selectGivesBack(ev(k, select), select), true, k)
  assert.equal(selectGivesBack(ev('[', select, { ctrlKey: true, altKey: true }), select), true)
  for (const k of ['ArrowDown', 'Enter', 'Escape', 'Tab']) assert.equal(selectGivesBack(ev(k, select), select), false, k)
  assert.equal(selectGivesBack(ev('p', select, { metaKey: true }), select), false)
  assert.equal(selectGivesBack(ev('p', select), null), false, 'raggiunto con Tab')
  assert.equal(selectGivesBack(ev('p', body), select), false, 'fuoco altrove')
  modalOpen = true
  assert.equal(selectGivesBack(ev('p', select), select), false, 'dentro un modale')
  modalOpen = false
  document.activeElement = body   // tolto il fuoco, lo stesso evento vale per la pagina
  assert.equal(shouldIgnoreHotkey(ev('p', select)), false)
})

check('Cmd e Ctrl non sono scorciatoie, AltGr sì', () => {
  assert.equal(shouldIgnoreHotkey(ev('p', body, { metaKey: true })), true)
  assert.equal(shouldIgnoreHotkey(ev('b', body, { ctrlKey: true })), true)
  assert.equal(shouldIgnoreHotkey(ev('[', body, { ctrlKey: true, altKey: true })), false)
})

check('con un modale aperto non passa niente, ovunque sia il fuoco', () => {
  modalOpen = true
  for (const target of [body, button, new HTMLElement('INPUT', { type: 'range' }), null]) {
    for (const k of ['b', 'f', 'p', '1', ' ', '?']) assert.equal(shouldIgnoreHotkey(ev(k, target)), true, k)
  }
  modalOpen = false
  assert.equal(shouldIgnoreHotkey(ev('b', body)), false)
})

// --- the modal's Tab cycle (useModal.ts): the box's stops, then the toast's action ---
const modal = await build({
  entryPoints: [join(REPO, 'src/renderer/useModal.ts')],
  bundle: true, format: 'esm', write: false, platform: 'neutral',
  // only the pure part is exercised: the hooks are never called here
  plugins: [{ name: 'no-react', setup(b) {
    b.onResolve({ filter: /^react$/ }, () => ({ path: 'react', namespace: 'stub' }))
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const useEffect = 0, useRef = 0, useState = 0' }))
  } }],
})
const { tabTarget } = await import('data:text/javascript;base64,' + Buffer.from(modal.outputFiles[0].text).toString('base64'))
const [b1, b2, b3, undo] = ['b1', 'b2', 'b3', 'annulla']

check('Tab nel modale: dentro lascia fare al browser, ai bordi gira, da fuori rientra', () => {
  assert.equal(tabTarget([b1, b2, b3], [], b2, true, false), undefined)
  assert.equal(tabTarget([b1, b2, b3], [], b2, true, true), undefined)
  assert.equal(tabTarget([b1, b2, b3], [], b3, true, false), b1)
  assert.equal(tabTarget([b1, b2, b3], [], b1, true, true), b3)
  assert.equal(tabTarget([b1, b2, b3], [], null, false, false), b1)
  assert.equal(tabTarget([b1, b2, b3], [], null, false, true), b3)
  assert.equal(tabTarget([], [], null, false, false), undefined)
})

check('con un toast con azione: "Annulla" è l\'ultima fermata, a un Maiusc+Tab dall\'inizio', () => {
  assert.equal(tabTarget([b1, b2, b3], [undo], b3, true, false), undo)
  assert.equal(tabTarget([b1, b2, b3], [undo], undo, false, false), b1)
  assert.equal(tabTarget([b1, b2, b3], [undo], undo, false, true), b3)
  assert.equal(tabTarget([b1, b2, b3], [undo], b1, true, true), undo)
  assert.equal(tabTarget([b1, b2, b3], [undo], null, false, true), undo)
  assert.equal(tabTarget([], [undo], null, false, false), undo)
})

console.log(`\n${checks} controlli passati`)

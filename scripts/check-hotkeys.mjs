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
let modalOpen = false, modalAttrs = []
globalThis.document = { querySelector: sel => (sel === '[aria-modal="true"]' && modalOpen ? { hasAttribute: a => modalAttrs.includes(a) } : null) }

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

check('l\'avviso delle luci lascia passare solo B, F e P, dal riquadro e dalla casella', () => {
  modalOpen = true; modalAttrs = ['data-emergency-keys']
  const card = new HTMLElement('DIV', { attrs: ['tabindex'] })
  for (const target of [body, card, button, new HTMLElement('INPUT', { type: 'checkbox' })]) {
    for (const k of ['b', 'F', 'p']) assert.equal(shouldIgnoreHotkey(ev(k, target)), false, k)
    for (const k of ['1', ' ', '?', 'q', 'n', 'Escape']) assert.equal(shouldIgnoreHotkey(ev(k, target)), true, k)
  }
  assert.equal(shouldIgnoreHotkey(ev('b', body, { metaKey: true })), true)
  assert.equal(shouldIgnoreHotkey(ev('p', body, { ctrlKey: true })), true)
  modalAttrs = []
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

// --- the components, on the least React they use: hooks, and jsx as plain objects ---
const reactStub = `
  let cells = [], at = 0, queue = []
  const cell = init => cells[at++] ??= init()
  export const useState = v => { const c = cell(() => ({ v: typeof v === 'function' ? v() : v })); return [c.v, n => { c.v = typeof n === 'function' ? n(c.v) : n }] }
  export const useRef = v => cell(() => ({ current: v }))
  export const useCallback = f => (at++, f)
  export const useEffect = (f, deps) => {
    const c = cell(() => ({}))
    if (!c.deps || !deps || deps.some((d, i) => d !== c.deps[i])) queue.push(f)
    c.deps = deps ?? []
  }
  export const mount = (C, onTree) => {
    const mine = []
    return props => { cells = mine; at = 0; queue = []; const t = C(props); onTree?.(t); queue.forEach(f => f()); return t }
  }
  export const jsx = (type, props) => ({ type, props }), jsxs = jsx
  export default {}`
const load = async (...files) => {
  const b = await build({
    stdin: { contents: files.map(f => `export * from './src/renderer/components/${f}'`).join('\n') + "\nexport { mount } from 'react'", resolveDir: REPO, loader: 'ts' },
    bundle: true, format: 'esm', write: false, platform: 'neutral', jsx: 'automatic',
    plugins: [{ name: 'react-stub', setup(p) {
      p.onResolve({ filter: /^react(\/jsx-runtime)?$/ }, () => ({ path: 'react', namespace: 'stub' }))
      p.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: reactStub }))
    } }],
  })
  return import('data:text/javascript;base64,' + Buffer.from(b.outputFiles[0].text).toString('base64'))
}
const { NumberInput, pushToast, Toasts, mount } = await load('NumberInput/NumberInput', 'Toasts/Toasts')

// a mounted NumberInput: `field()` is the text field while it is open
const numberInput = (props = {}) => {
  const sent = []
  const el = { focused: 0, addEventListener: (_, f) => { el.wheel = f }, removeEventListener() {} }
  let owner = 'a'
  const render = mount(NumberInput, t => {
    t.props.ref.current = el
    if (t.props.children.type === 'input') t.props.children.props.ref.current = { focus() {}, select() {} }
  })
  const tree = () => render({ value: 0.5, min: 0, max: 2, step: 0.01, onChange: v => sent.push(v), owner, ...props })
  const key = (k, node) => node.props.onKeyDown({ key: k, shiftKey: false, preventDefault() {}, stopPropagation() {} })
  // focusing the container blurs the field: that is where a second commit came from
  el.focus = () => { el.focused++; const f = tree().props.children; if (f.type === 'input') f.props.onBlur() }
  tree()
  return {
    sent, el, tree,
    own: o => { owner = o },
    open: keyboard => (keyboard ? key('Enter', tree()) : tree().props.children.props.onDoubleClick()),
    type: text => tree().props.children.props.onChange({ target: { value: text } }),
    key: k => key(k, tree().props.children),
    blur: () => tree().props.children.props.onBlur(),
    wheel: e => { document.activeElement = el; el.wheel({ deltaX: 0, deltaY: 0, shiftKey: false, preventDefault() {}, ...e }) },
  }
}

check('un numero scritto con la virgola non viene troncato', () => {
  for (const [text, want] of [['0,8', 0.8], ['1,5', 1.5], ['1.25', 1.25], ['9,9', 2]]) {
    const n = numberInput()
    n.open(true); n.type(text); n.key('Enter')
    assert.deepEqual(n.sent, [want], text)
  }
})

check('chiuso da tastiera il campo rende il fuoco al controllo, aperto col mouse no', () => {
  for (const k of ['Enter', 'Escape']) {
    const n = numberInput()
    n.open(true); n.type('1'); n.key(k)
    assert.equal(n.el.focused, 1, k)
    assert.deepEqual(n.sent, k === 'Enter' ? [1] : [], k)
    assert.equal(n.tree().props.children.type, 'span', k)
    const m = numberInput()
    m.open(false); m.type('1'); m.key(k)
    assert.equal(m.el.focused, 0, k)
  }
})

check('il valore scritto per un effetto non finisce su quello arrivato nel frattempo', () => {
  for (const close of ['key', 'blur']) {
    const n = numberInput()
    n.open(true); n.type('1'); n.own('b'); n[close]('Enter')
    assert.deepEqual(n.sent, [], close)
    n.open(true); n.type('1'); n[close]('Enter')
    assert.deepEqual(n.sent, [1], close)
  }
})

check('la rotella segue il verso, anche con Shift; di lato non fa nulla', () => {
  const n = numberInput()
  n.wheel({ deltaY: -10 }); n.wheel({ deltaY: 10 })
  n.wheel({ deltaX: -10, shiftKey: true }); n.wheel({ deltaX: 10, shiftKey: true })
  n.wheel({ deltaX: 10 }); n.wheel({})
  assert.deepEqual(n.sent.map(v => +v.toFixed(2)), [0.51, 0.49, 0.6, 0.4])
})

// timers by hand: `after` lets them expire
let clock = 0, timerId = 0
const pending = new Map()
globalThis.window = { setTimeout: (f, ms) => { pending.set(++timerId, { f, at: clock + ms }); return timerId } }
globalThis.clearTimeout = id => { pending.delete(id) }
const after = ms => { clock += ms; for (const [id, t] of [...pending]) if (t.at <= clock) { pending.delete(id); t.f() } }
const stack = mount(Toasts)
const shown = () => { stack(); return stack().props.children }
const buttonOf = t => t.props.children[1]

check('doppio clic: Annulla torna all\'originale, non alla copia intermedia', () => {
  let slot = 'originale'
  const overwrite = v => { const prev = slot; slot = v; pushToast('sovrascritto', 'look', { label: 'Annulla', fn: () => { slot = prev } }) }
  overwrite('a'); overwrite('b')
  assert.equal(shown().length, 1)
  buttonOf(shown()[0]).props.onClick()
  assert.equal(slot, 'originale')
  assert.equal(shown().length, 0)
  // a toast without an action still takes the old one away
  overwrite('c'); pushToast('cancellato dal disco', 'look')
  assert.ok(!buttonOf(shown()[0]))
  after(5000)
  assert.equal(shown().length, 0)
})

check('un toast con azione aspetta finché ha il puntatore o il fuoco', () => {
  let hover = false, focus = false
  const el = { matches: () => hover, contains: () => focus }
  pushToast('PANIC', 'panic', { label: 'Annulla', fn() {} })
  const p = shown()[0].props
  hover = true; p.onMouseEnter(); after(60000)
  assert.equal(shown().length, 1)
  pushToast('PANIC', 'panic', { label: 'Annulla', fn() {} }); after(60000)   // merged or not, the held one stays
  assert.ok(shown().length >= 1)
  focus = true; p.onFocus(); hover = false; p.onMouseLeave({ currentTarget: el }); after(60000)
  assert.equal(shown().length, 1, 'il fuoco lo tiene ancora')
  focus = false; p.onBlur({ currentTarget: el }); after(4999)
  assert.equal(shown().length, 1)
  after(1)
  assert.equal(shown().length, 0)
  // the action goes away under the pointer: nothing holds it any more
  pushToast('x', 'k', { label: 'Annulla', fn() {} }); shown()[0].props.onMouseEnter(); pushToast('y', 'k'); after(2500)
  assert.equal(shown().length, 0)
})

console.log(`\n${checks} controlli passati`)

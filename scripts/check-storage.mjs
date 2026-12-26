#!/usr/bin/env node
/**
 * Persistence is the only part of the app that can lose a night's work, and it
 * fails where nobody looks: a corrupt value that the next save overwrites, a
 * quota error swallowed by `catch {}`, an array read back shorter than it was
 * written. This runs the real storage module against a fake localStorage
 * seeded with a v0.35 dump and asserts on what survives.
 *
 *     node scripts/check-storage.mjs
 */
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import assert from 'node:assert/strict'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))

// The toast surface is React; the storage module only needs somewhere to shout.
const stubToasts = {
  name: 'stub-toasts',
  setup(b) {
    b.onResolve({ filter: /Toasts$/ }, () => ({ path: 'toasts-stub', namespace: 'stub' }))
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
      contents: 'export const toasts = globalThis.__toasts ??= []\nexport function pushToast(msg, key = msg, action, level) { toasts.push({ msg, key, level, action }) }',
      loader: 'js',
    }))
  },
}

async function load(file) {
  const out = await build({
    entryPoints: [join(REPO, 'src/renderer', file)],
    bundle: true, format: 'esm', write: false, platform: 'neutral',
    plugins: [stubToasts],
  })
  return import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))
}

/** localStorage, minus the browser. `full` makes every write throw like a real quota. */
function fakeStorage(seed = {}) {
  const map = new Map(Object.entries(seed))
  return {
    full: false,
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem(k, v) {
      if (this.full) { const e = new Error('QuotaExceededError'); e.name = 'QuotaExceededError'; throw e }
      map.set(k, String(v))
    },
    removeItem: k => map.delete(k),
    get length() { return map.size },
    key: i => [...map.keys()][i],
    _map: map,
  }
}

/** A look as v0.35 wrote it: name, preset, thumb. The shape did not change. */
const look = n => ({ name: `Look ${n}`, preset: { effect: 'plasma', speed: 1 }, thumb: 'data:image/jpeg;base64,AA' })
const V035_DUMP = {
  'djtographikz-looks': JSON.stringify([look(1), null, look(3), ...Array(13).fill(null)]),
  'djtographikz-preview-compact': '1',
}

let checks = 0
const check = (name, fn) => { fn(); checks++; console.log('  ok', name) }

globalThis.localStorage = fakeStorage()
const storage = await load('storage.ts')
const looksMod = await load('looks.ts')

// ---- reading a real v0.35 dump ----
check('a v0.35 looks dump loads unchanged', () => {
  globalThis.localStorage = fakeStorage(V035_DUMP)
  const looks = looksMod.loadLooks()
  assert.equal(looks.length, 16)
  assert.equal(looks[0].name, 'Look 1')
  assert.equal(looks[1], null)
  assert.equal(looks[2].name, 'Look 3')
})

check('v0.35 string preferences read back', () => {
  globalThis.localStorage = fakeStorage(V035_DUMP)
  assert.equal(storage.readString('djtographikz-preview-compact'), '1')
  assert.equal(storage.readString('mai-scritta'), null)
})

check('a saved dump round-trips through the new writer', () => {
  globalThis.localStorage = fakeStorage(V035_DUMP)
  const looks = looksMod.loadLooks()
  assert.equal(looksMod.persistLooks(looks), true)
  assert.deepEqual(looksMod.loadLooks(), looks)
})

// ---- the failures that used to be silent ----
check('a corrupt value is moved aside, not overwritten', () => {
  const ls = fakeStorage({ 'djtographikz-looks': '{not json' })
  globalThis.localStorage = ls
  assert.deepEqual(storage.readJson('djtographikz-looks', []), [])
  assert.equal(ls.getItem('djtographikz-looks.rotto'), '{not json')
})

check('a quarantined key is reported once, and only promises the copy it made', () => {
  const seen = globalThis.__toasts
  seen.length = 0
  const ls = fakeStorage({ a: '{x', b: '{x', cache: '{x' })
  globalThis.localStorage = ls
  storage.readJson('a', null)
  storage.readJson('a', null)
  storage.readJson('cache', null, false)
  assert.deepEqual(seen.map(t => [t.key, t.level]), [['storage-rotto-a', 'err']])
  assert.match(seen[0].msg, /copia tenuta da parte/)
  ls.full = true
  storage.readJson('b', null)
  assert.equal(seen.length, 2)
  assert.doesNotMatch(seen[1].msg, /tenuta da parte/)
})

check('a failed write says so instead of pretending', () => {
  const ls = fakeStorage()
  ls.full = true
  globalThis.localStorage = ls
  assert.equal(storage.writeJson('djtographikz-looks', [1]), false)
  assert.equal(storage.writeString('djtographikz-preview-compact', '1'), false)
  assert.equal(looksMod.persistLooks([]), false)
})

check('a corrupt cache is thrown away, not parked forever', () => {
  const ls = fakeStorage({ 'djtographikz-fx-thumbs': '{not json' })
  globalThis.localStorage = ls
  assert.deepEqual(storage.readJson('djtographikz-fx-thumbs', {}, false), {})
  assert.equal(ls.getItem('djtographikz-fx-thumbs.rotto'), null)
  assert.equal(ls.getItem('djtographikz-fx-thumbs'), null)
})

// ---- to disk, not just to Chromium's memory ----
{
  let flushes = 0
  const settle = () => new Promise(r => setTimeout(r, 650))
  globalThis.localStorage = fakeStorage()
  globalThis.window = { api: { flushStorage: () => { flushes++ } } }
  await settle() // whatever the checks above left pending
  flushes = 0
  storage.writeJsonText('djtographikz-settings', '{}')
  await settle()
  check('the session snapshot does not flush', () => assert.equal(flushes, 0))
  for (let i = 0; i < 5; i++) storage.writeJson('djtographikz-looks', [i])
  assert.equal(flushes, 0)
  await settle()
  check('a burst of saves flushes once', () => assert.equal(flushes, 1))
  localStorage.full = true
  storage.writeJson('djtographikz-looks', [1])
  await settle()
  check('a failed save does not flush', () => assert.equal(flushes, 1))
  delete globalThis.window
}

// ---- slots ----
check('more slots than SLOTS are padded, never truncated', () => {
  const twenty = Array.from({ length: 20 }, (_, i) => look(i))
  globalThis.localStorage = fakeStorage({ 'djtographikz-looks': JSON.stringify(twenty) })
  const looks = looksMod.loadLooks()
  assert.equal(looks.length, 20)
  assert.equal(looks[19].name, 'Look 19')
})

check('an empty store gives exactly SLOTS empty slots', () => {
  globalThis.localStorage = fakeStorage()
  const looks = looksMod.loadLooks()
  assert.equal(looks.length, looksMod.SLOTS)
  assert.ok(looks.every(l => l === null))
})

// ---- schema version ----
check('the schema version is stamped once', () => {
  const ls = fakeStorage()
  globalThis.localStorage = ls
  storage.stampSchemaVersion()
  assert.equal(ls.getItem('djtographikz-schema'), String(storage.SCHEMA_VERSION))
})

check('data from a newer build is left alone', () => {
  const ls = fakeStorage({ 'djtographikz-schema': '99' })
  globalThis.localStorage = ls
  storage.stampSchemaVersion()
  assert.equal(ls.getItem('djtographikz-schema'), '99')
})

// ---- the panels that write the lists: Annulla acts on the list of now ----
// Just enough React to call the real panels: hooks kept by position, no DOM.
// `ui.find` walks the elements the panel returned, `act` clicks and renders again.
let ui = null
const sameDeps = (a, b) => !!a && !!b && a.length === b.length && a.every((x, i) => Object.is(x, b[i]))
const hook = init => {
  const i = ui.at++
  if (!(i in ui.hooks)) ui.hooks[i] = init()
  return ui.hooks[i]
}
const kept = (value, deps) => {
  const h = hook(() => ({}))
  if (!sameDeps(h.deps, deps)) { h.value = value(); h.deps = deps }
  return h.value
}
const effect = (fn, deps) => {
  const h = hook(() => ({}))
  if (sameDeps(h.deps, deps)) return
  h.deps = deps
  ui.effects.push(() => { h.off?.(); h.off = fn() })
}
globalThis.__react = {
  Fragment: 'fragment',
  Component: class {},
  memo: f => f,
  createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
  createPortal: node => node,
  useState: init => {
    const h = hook(() => ({ v: typeof init === 'function' ? init() : init }))
    h.set ??= x => { h.v = typeof x === 'function' ? x(h.v) : x }
    return [h.v, h.set]
  },
  useRef: v => hook(() => ({ current: v })),
  useCallback: (f, deps) => kept(() => f, deps),
  useMemo: kept,
  useEffect: effect,
  useLayoutEffect: effect,
}
function mount(render) {
  const me = { hooks: [], effects: [] }
  const draw = () => {
    ui = me; me.at = 0
    me.tree = render()
    for (const run of me.effects.splice(0)) run()
  }
  const nodes = n => Array.isArray(n) ? n.flatMap(nodes) : n?.props ? [n, ...nodes(n.props.children)] : []
  draw(); draw()
  return {
    find: pred => nodes(me.tree).filter(n => pred(n.props, n)),
    act: fn => { fn(); draw(); draw() },
  }
}
const panels = await (async () => {
  const out = await build({
    stdin: {
      contents: `
        export * from './components/VenuePanel/VenuePanel'
        export * from './components/OutputsPanel/OutputsPanel'
        export * from './components/MappingPanel/MappingPanel'
        export * from './components/LookBank/LookBank'
        export { seedFactoryLooks } from './factoryLooks'
        export { loadLooks, persistLooks, LOOKS_SEEDED_EVENT } from './looks'`,
      resolveDir: join(REPO, 'src/renderer'), loader: 'ts',
    },
    bundle: true, format: 'esm', write: false, platform: 'neutral', jsx: 'transform',
    tsconfigRaw: {}, alias: { '@engine': join(REPO, 'src/engine') },
    plugins: [stubToasts, {
      name: 'stub-react',
      setup(b) {
        b.onResolve({ filter: /^react(-dom)?$/ }, () => ({ path: 'react-stub', namespace: 'react' }))
        b.onLoad({ filter: /.*/, namespace: 'react' }, () => ({ contents: 'module.exports = globalThis.__react', loader: 'js' }))
      },
    }],
  })
  return import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))
})()
globalThis.window = Object.assign(new EventTarget(), { setTimeout, clearTimeout })
const toastList = globalThis.__toasts
const undo = key => toastList.findLast(t => t.key.startsWith(key)).action.fn()
const titled = title => p => typeof p.title === 'string' && p.title.startsWith(title)

// Posti
const room = name => ({ name, outputRes: '1920x1080', displayId: null, keystone: [0, 0, 1, 0, 1, 1, 0, 1], brightness: 1, audio: null, dmx: null })
const rooms = () => JSON.parse(localStorage.getItem('djtographikz-posti'))
const roomNames = () => rooms().map(v => v.name).sort()
const venuePanel = (...names) => {
  globalThis.localStorage = fakeStorage({ 'djtographikz-posti': JSON.stringify(names.map(room)) })
  let brightness = 1
  const p = mount(() => panels.VenuePanel({ capture: name => ({ ...room(name), brightness }), apply() {} }))
  return {
    del: name => p.act(() => p.find(titled(`Elimina ${name}`))[0].props.onClick()),
    save: (name, level) => {
      brightness = level
      p.act(() => p.find(x => x.placeholder === 'Nome del posto')[0].props.onChange({ target: { value: name } }))
      p.act(() => p.find(titled('Salva la configurazione'))[0].props.onClick())
    },
    undo: key => p.act(() => undo(key)),
  }
}
check('Posti: two deletions, two Annulla, both rooms are back', () => {
  const p = venuePanel('A', 'B')
  p.del('A'); p.del('B')
  p.undo('venue-del-A'); p.undo('venue-del-B')
  assert.deepEqual(roomNames(), ['A', 'B'])
})
check('Posti: Annulla keeps a room saved meanwhile, even under the same name', () => {
  const p = venuePanel('A')
  p.del('A'); p.save('Nuovo', 1)
  p.undo('venue-del-A')
  assert.deepEqual(roomNames(), ['A', 'Nuovo'])
  p.del('A'); p.save('a', 0.4)
  p.undo('venue-del-A')
  assert.deepEqual(rooms().map(v => [v.name, v.brightness]), [['Nuovo', 1], ['a', 0.4]])
})
check('Posti: Annulla of an update brings back that room only', () => {
  const p = venuePanel('A', 'B')
  p.save('A', 0.5); p.del('B')
  p.undo('venue-save')
  assert.deepEqual(rooms().map(v => [v.name, v.brightness]), [['A', 1]])
})

// Uscite and Mapping, on the same store as in App
const out = over => ({ displayId: null, width: 1920, height: 1080, src: [0, 0, 1, 1], gamma: 1, brightness: 1, keystone: [0, 0, 1, 0, 1, 1, 0, 1], ...over })
const outputsPanel = (...list) => {
  globalThis.localStorage = fakeStorage({ 'djtographikz-uscite': JSON.stringify(list) })
  const store = {}
  const p = mount(() => {
    const [outputs, onChange] = panels.useOutputs()
    Object.assign(store, { outputs, onChange })
    return [
      panels.OutputsPanel({ displays: [{ id: 1, label: 'Console', primary: true }], outputs, onChange }),
      panels.MappingPanel({ engine: {}, outputs, onChange, selected: 0, onSelect() {} }),
    ]
  })
  return Object.assign(store, p)
}
const skewed = [0.1, 0, 1, 0, 1, 1, 0, 1]
check('Uscite: a removed output comes back whole, in its place, next to later changes', () => {
  const p = outputsPanel(out(), out({ gamma: 1.4, keystone: skewed, src: [0, 0, 0.5, 1] }), out({ gamma: 2 }))
  p.act(() => p.find(titled('Uscita 2 —'))[0].props.onClick())
  p.act(() => p.find(titled('Chiudi questa uscita'))[0].props.onClick())
  assert.equal(p.outputs.length, 2)
  p.act(() => p.find(x => x.label === 'Gamma')[0].props.onChange(0.8))
  p.act(() => undo('out-del'))
  assert.deepEqual(p.outputs.map(o => o.gamma), [0.8, 1.4, 2])
  assert.deepEqual(p.outputs[1].keystone, skewed)
  assert.deepEqual(p.outputs[1].src, [0, 0, 0.5, 1])
})
check('Uscite: with 8 outputs again, Annulla touches nothing and says so', () => {
  const p = outputsPanel(...Array.from({ length: 8 }, () => out()))
  p.act(() => p.find(titled('Uscita 2 —'))[0].props.onClick())
  p.act(() => p.find(titled('Chiudi questa uscita'))[0].props.onClick())
  p.act(() => p.find(titled("Aggiungi un'uscita"))[0].props.onClick())
  p.act(() => undo('out-del'))
  assert.equal(p.outputs.length, 8)
  assert.equal(toastList.findLast(t => t.level === 'err').key, 'out-back')
})
check('Uscite: a saved screen that is not there is named, not shown as Automatico', () => {
  const values = p => p.find((_, n) => n.type === 'select')[0].props.children.flat().filter(Boolean).map(o => o.props.value)
  assert.deepEqual(values(outputsPanel(out({ displayId: 77 }))), ['', 77, 1])
  assert.deepEqual(values(outputsPanel(out({ displayId: 1 }))), ['', 1])
})
check('Mapping: Annulla of the reset leaves the other outputs as they are now', () => {
  const p = outputsPanel(out({ keystone: skewed }), out())
  p.act(() => p.find((x, n) => n.type === 'button' && x.children.some(c => /Azzera/.test(c)))[0].props.onClick())
  p.act(() => p.onChange(p.outputs.map((o, i) => (i === 1 ? { ...o, gamma: 2 } : o))))
  p.act(() => undo('mapping-reset'))
  assert.deepEqual(p.outputs[0].keystone, skewed)
  assert.equal(p.outputs[1].gamma, 2)
})

// Look Bank
const slotLook = n => ({ name: `Look ${n}`, preset: { effect: 'plasma', speed: 1, colors: [`#${n}`] }, thumb: '' })
const lookBank = list => {
  globalThis.localStorage = fakeStorage()
  panels.persistLooks(list)
  const b = { last: -1 }
  let made = 0
  // no canvas to grab: makeThumb gives up and returns ''
  const engine = { createPreset: name => ({ name, effect: 'plasma', speed: 1, colors: [`nuovo${made++}`] }), applyPreset() {} }
  const p = mount(() => panels.LookBank({ engine, bare: true, last: b.last, setLast: x => { b.last = typeof x === 'function' ? x(b.last) : x } }))
  const settle = async () => { await new Promise(r => setTimeout(r, 5)); p.act(() => {}) }
  const slots = () => p.find(x => /^(btn )?look-slot/.test(x.className ?? ''))
  const inSlot = (i, cls) => slots()[i].props.children.flat().find(c => c?.props?.className?.includes(cls)).props
  return Object.assign(b, {
    names: () => panels.loadLooks().map(l => l && (l.preset.colors[0])),
    hit: async (i, e) => { p.act(() => inSlot(i, 'look-hit').onClick({ detail: 1, ...e })); await settle() },
    del: (i, detail = 1) => p.act(() => inSlot(i, 'look-del').onClick({ detail })),
    empty: async (i, detail) => { p.act(() => slots()[i].props.onClick({ detail, currentTarget: { parentElement: null } })); await settle() },
    drag: (a, z) => p.act(() => { slots()[a].props.onDragStart(); slots()[z].props.onDrop({ preventDefault() {} }) }),
    rename: (i, name) => {
      p.act(() => inSlot(i, 'look-edit').onClick())
      p.act(() => p.find(x => x.className === 'look-rename')[0].props.onChange({ target: { value: name } }))
      p.act(() => p.find(x => x.className === 'look-rename')[0].props.onBlur())
    },
    undo: key => p.act(() => undo(key)),
    seed: () => p.act(() => { if (panels.seedFactoryLooks()) window.dispatchEvent(new Event(panels.LOOKS_SEEDED_EVENT)) }),
  })
}
const bank = (n, size = 16) => Array.from({ length: size }, (_, i) => (i < n ? slotLook(i + 1) : null))
{
  const b = lookBank(bank(5))
  await b.hit(2, { shiftKey: true })
  b.drag(2, 4)
  b.rename(4, 'Altro nome')
  b.undo('look-save-2')
  check('Look Bank: Annulla of an overwrite follows the look that was moved', () =>
    assert.deepEqual(b.names().slice(0, 5), ['#1', '#2', '#5', '#4', '#3']))
}
{
  const b = lookBank(bank(16))
  b.del(3)
  await b.empty(3, 2)
  b.undo('look-del-3')
  check('Look Bank: a double click on Elimina does not fill the slot again', () => assert.deepEqual(b.names(), bank(16).map(l => l.preset.colors[0])))
  b.del(3, 2)
  await b.hit(3, { shiftKey: true, detail: 2 })
  check('Look Bank: the second click of a double neither deletes nor overwrites', () => assert.equal(b.names()[3], '#4'))
  b.del(3)
  await b.empty(3, 0)
  check('Look Bank: the keyboard still saves into an empty slot', () => assert.match(b.names()[3], /^nuovo/))
}
{
  const b = lookBank(bank(3))
  await b.hit(1)
  b.drag(1, 5)
  const moved = b.last
  b.del(5)
  check('Look Bank: the mark follows its look and goes with it', () => assert.deepEqual([moved, b.last], [5, -1]))
}
{
  const b = lookBank(bank(0))
  b.seed()
  const factory = b.names().filter(Boolean).length
  await b.empty(15, 1)
  check('Look Bank: a save after the factory looks came in keeps them', () => {
    assert.ok(factory > 0)
    assert.equal(b.names().filter(Boolean).length, factory + 1)
  })
}

console.log(`\n${checks} controlli passati`)

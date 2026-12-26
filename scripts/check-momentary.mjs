#!/usr/bin/env node
/**
 * Tap versus hold is a timing decision, and a timing decision that drifts
 * leaves a strobe on in a dark room. Small enough to assert directly.
 *
 *     node scripts/check-momentary.mjs
 */
import { build, transform } from 'esbuild'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import assert from 'node:assert/strict'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const out = await build({
  entryPoints: [join(REPO, 'src/renderer/momentary.ts')],
  bundle: true, format: 'esm', write: false, platform: 'neutral',
})
const { Momentary, HOLD_MS, intensityHit, intensityRelease, postUndo } =
  await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))

let now = 0
globalThis.performance = { now: () => now }

let checks = 0
const check = (name, fn) => { fn(); checks++; console.log('  ok', name) }

check('un tocco breve lascia acceso', () => {
  const m = new Momentary()
  let reverted = false
  now = 1000
  m.press('q', () => { reverted = true })
  now += HOLD_MS - 10
  assert.equal(m.release('q'), false)
  assert.equal(reverted, false)
})

check('una pressione lunga torna indietro al rilascio', () => {
  const m = new Momentary()
  let reverted = false
  now = 1000
  m.press('q', () => { reverted = true })
  now += HOLD_MS + 10
  assert.equal(m.release('q'), true)
  assert.equal(reverted, true)
})

check('la durata misurata dal telefono vince su quella dei pacchetti', () => {
  const m = new Momentary()
  let reverted = false
  now = 1000
  m.press('r', () => { reverted = true })
  now += HOLD_MS + 500               // a press that arrived late over wifi
  assert.equal(m.release('r', 80), false)   // but a tap on the glass
  assert.equal(reverted, false)
  m.press('r', () => { reverted = true })
  now += 10
  assert.equal(m.release('r', HOLD_MS + 1), true)   // a real hold, fast network
  assert.equal(reverted, true)
})

check('il rilascio di un tasto mai premuto non fa niente', () => {
  const m = new Momentary()
  assert.equal(m.release('q'), false)
})

check('due tasti tenuti insieme tornano indietro ognuno per conto suo', () => {
  const m = new Momentary()
  const back = []
  now = 0
  m.press('q', () => back.push('q'))
  now += 50
  m.press('w', () => back.push('w'))
  now += HOLD_MS
  assert.equal(m.release('q'), true)
  assert.deepEqual(back, ['q'])
  now += 10
  assert.equal(m.release('w'), true)
  assert.deepEqual(back, ['q', 'w'])
})

// The same thing under two keys (a beat-roll, two looks, two effects): each
// press remembers the state it found, the first press's included.
const overlap = (...steps) => {
  const m = new Momentary()
  let air = 'X'
  now = 0
  const seen = []
  for (const s of steps) {
    now += HOLD_MS + 1
    if (s[0] === '+') { const was = air; air = s[1]; m.press(s[1], () => { air = was }, 'scene') }
    else m.release(s[1], s[2] === '!' ? 10 : undefined)
    seen.push(air)
  }
  return seen.join('')
}
check('due tasti sulla stessa cosa: mollato prima il primo, resta il secondo e poi torna l\'inizio', () => {
  assert.equal(overlap('+A', '+B', '-A', '-B'), 'ABBX')
  assert.equal(overlap('+A', '+B', '-B', '-A'), 'ABAX')
})
check('tre tasti sulla stessa cosa, in qualunque ordine di rilascio, tornano all\'inizio', () => {
  for (const order of ['ABC', 'ACB', 'BAC', 'BCA', 'CAB', 'CBA']) {
    assert.equal(overlap('+A', '+B', '+C', ...[...order].map(k => '-' + k)).at(-1), 'X', order)
  }
})
check('il primo era un tocco: resta acceso, e il secondo torna a quello', () => {
  assert.equal(overlap('+A', '+B', '-A!', '-B'), 'ABBA')
})
check('un controller staccato con due pad tenuti torna all\'inizio', () => {
  const m = new Momentary()
  let air = 'X'
  now = 0
  for (const k of ['A', 'B']) { const was = air; air = k; m.press(`pad:${k}`, () => { air = was }, 'scene') }
  now += HOLD_MS + 1
  m.releaseWhere('pad:')
  assert.equal(air, 'X')
})

check('la ripetizione automatica non ripreme', () => {
  const m = new Momentary()
  now = 0
  m.press('q', () => {})
  assert.equal(m.isDown('q'), true)
  assert.equal(m.isDown('w'), false)
})

check('rilasciare due volte torna indietro una volta sola', () => {
  const m = new Momentary()
  let n = 0
  now = 0
  m.press('q', () => n++)
  now += HOLD_MS + 1
  m.release('q')
  m.release('q')
  assert.equal(n, 1)
})

check('clear libera i tasti senza annullare niente', () => {
  const m = new Momentary()
  let reverted = false
  now = 0
  m.press('q', () => { reverted = true })
  now += HOLD_MS + 100
  m.clear()
  assert.equal(reverted, false, 'clear non deve annullare')
  assert.equal(m.isDown('q'), false)
  assert.equal(m.release('q'), false)
})

check('clear filtrato tiene le prese di telefono/MIDI/gamepad', () => {
  const m = new Momentary()
  const back = []
  now = 0
  m.press('b', () => back.push('b'))
  m.press('look:1', () => back.push('look:1'))
  m.press('remote:x', () => back.push('remote:x'))
  now += HOLD_MS + 1
  m.clear(k => !k.includes(':') || k.startsWith('look:'))
  assert.equal(m.isDown('b'), false)
  assert.equal(m.isDown('look:1'), false)
  assert.deepEqual(back, [])
  assert.equal(m.isDown('remote:x'), true)
  assert.equal(m.release('remote:x'), true)
  assert.deepEqual(back, ['remote:x'])
})

check('ripremere senza rilascio tiene la prima via del ritorno', () => {
  // MIDI note-on doppio, release persa dal telefono: il secondo press era
  // catturato su uno stato gia' cambiato e al rilascio lo strobe restava
  const m = new Momentary()
  const back = []
  now = 0
  m.press('q', () => back.push('prima'))
  now += 20
  m.press('q', () => back.push('seconda'))
  now += HOLD_MS + 1
  assert.equal(m.release('q'), true)
  assert.deepEqual(back, ['prima'])
})

check('un revert che lancia non rompe chi rilascia', () => {
  const m = new Momentary()
  const errors = []
  const orig = console.error
  console.error = (...a) => errors.push(a)
  try {
    now = 0
    m.press('q', () => { throw new Error('boom') })
    now += HOLD_MS + 1
    assert.equal(m.release('q'), false)
    assert.equal(m.isDown('q'), false)
    assert.equal(errors.length, 1)
  } finally { console.error = orig }
})

check('releaseWhere rilascia solo il suo spazio dei nomi', () => {
  const m = new Momentary()
  const back = []
  now = 0
  m.press('pad:btn:1', () => back.push('pad1'))
  m.press('pad:btn:2', () => back.push('pad2'))
  m.press('midi:note:0:36', () => back.push('midi'))
  now += HOLD_MS + 1
  m.releaseWhere('pad:')
  assert.deepEqual(back.sort(), ['pad1', 'pad2'])
  assert.equal(m.isDown('midi:note:0:36'), true)
})

check('MAX porta al pieno anche con l\'Auto VJ acceso, e azzera solo dal pieno', () => {
  for (const v of [0, 0.1, 0.45, 0.95]) assert.equal(intensityHit(v), 1)
  assert.equal(intensityHit(1), 0)
})

check('Intensità mollata: torna com\'era, salvo un valore arrivato dopo (il drop)', () => {
  assert.equal(intensityRelease(1, 0.45), 0.45)
  assert.equal(intensityRelease(0, 1), 1)
  assert.equal(intensityRelease(0, 0.45), 0.45)   // a second press whose release got lost
  assert.equal(intensityRelease(0.9, 0.45), 0.9)
})

// App's own keydown and Auto VJ switch, cut out of App.tsx, over a fake engine.
const app = readFileSync(join(REPO, 'src/renderer/App.tsx'), 'utf8')
const cut = (from, to) => {
  const a = app.indexOf(from), b = app.indexOf(to, a)
  assert.ok(a > 0 && b > a, `non trovato in App.tsx: ${from}`)
  return app.slice(a, b)
}
const appJs = (await transform(`function make() {
  ${cut('const toggleVJ = useCallback(', '  // The genre is not saved')}
  ${cut('const onKey = (e: KeyboardEvent) => {\n      if (shouldIgnoreHotkey', '    // Hold it and it is momentary; tap it')}
  return { onKey, toggleVJ, toggleVJHold, onManual }
}`, { loader: 'ts' })).code
const rig = (scope = {}) => {
  const m = new Momentary()
  // chain: [id, amount][]; the rest is the part of a Preset that matters here
  const s = { effect: 'plasma', customShader: undefined, params: {}, colors: 'rosso', chain: [], intensity: 0.2, push: 0.1 }
  const at = id => s.chain.findIndex(p => p.id === id)
  const engine = {
    isUsingCustomShader: () => !!s.customShader, getCurrentEffect: () => s.effect,
    setEffect: e => { s.effect = e; s.customShader = undefined },
    createPreset: () => structuredClone({ effect: s.effect, customShader: s.customShader, effectParams: s.params, colors: s.colors, chain: s.chain }),
    applyPreset: p => { s.colors = p.colors; s.chain = p.chain; s.params = p.effectParams; s.customShader = p.customShader; if (!p.customShader) s.effect = p.effect },
    isPostActive: id => at(id) >= 0, getPostChain: () => s.chain.map(p => ({ ...p })), batch: f => f(),
    // as Engine: off drops the entry, on appends it at 100%
    togglePost: id => { at(id) >= 0 ? s.chain.splice(at(id), 1) : s.chain.push({ id, amount: 1 }) },
    setPostAmount: (id, amount) => { s.chain[at(id)].amount = amount },
    movePost: (id, d) => { const i = at(id), j = i + d; if (j < 0 || j >= s.chain.length) return; const [p] = s.chain.splice(i, 1); s.chain.splice(j, 0, p) },
    getIntensity: () => s.intensity, setIntensity: v => { s.intensity = v },
    getCamera: () => ({ push: s.push }), setCamera: c => { s.push = c.push }, getTransitionDuration: () => 0,
  }
  const known = {
    engine, engineRef: { current: engine }, momentary: m, postUndo, downAs: new Map(), useCallback: f => f,
    vjClips: { stop() {} }, preDriveRef: { current: null }, idleBeforeRef: { current: null }, vjRef: { current: { isEnabled: () => false, isHeld: () => false, setEnabled() {}, setHeld() {}, getGenre() {}, getPhase() {} } },
    HOTKEY_EFFECTS: ['a', 'b', 'tunnel'], HOTKEY_POSTS: { q: 'bloom', w: 'feedback' }, pickEffect: (e, id) => e.setEffect(id), window: {}, ...scope,
  }
  // `with` over a proxy: every other App identifier resolves to a no-op
  const all = new Proxy(known, { has: (t, k) => k in t || !(k in globalThis), get: (t, k) => k === Symbol.unscopables ? undefined : t[k] ?? (() => {}) })
  const fns = new Function('scope', `with (scope) { ${appJs}\nreturn make() }`)(all)
  const down = key => fns.onKey({ key, code: key, repeat: false, shiftKey: false })
  const up = key => { now += HOLD_MS + 1; m.release(key) }
  return { s, engine, m, down, up, ...fns }
}

check('1-0 tenuto sopra uno shader: torna lo shader, e restano post e colori cambiati intanto', () => {
  const r = rig()
  Object.assign(r.s, { customShader: 'isf', params: { __custom__: { a: 1 } } })
  r.down('3')
  assert.deepEqual([r.s.effect, r.s.customShader], ['tunnel', undefined])
  r.s.chain.push({ id: 'mirror', amount: 1 }); r.s.colors = 'blu'; r.s.params = { tunnel: { b: 2 } }
  r.up('3')
  assert.equal(r.s.customShader, 'isf')
  assert.deepEqual(r.s.params, { tunnel: { b: 2 }, __custom__: { a: 1 } })
  assert.deepEqual([r.s.colors, r.s.chain], ['blu', [{ id: 'mirror', amount: 1 }]])
})

check('un post acceso, tenuto e mollato, torna alla sua quantita\' e al suo posto', () => {
  const chain = [{ id: 'bloom', amount: 0.5 }, { id: 'feedback', amount: 0.6 }, { id: 'mirror', amount: 0.35 }]
  for (const [press, release] of [['q', 'q'], ['w', 'w'], ['qw', 'qw'], ['qw', 'wq'], ['wq', 'qw']]) {
    const r = rig()
    r.s.chain = structuredClone(chain)
    for (const k of press) r.down(k)
    assert.equal(r.s.chain.length, 3 - press.length)
    for (const k of release) r.up(k)
    assert.deepEqual(r.s.chain, chain, `${press} poi ${release}`)
  }
})
check('un post spento, tenuto e mollato, si spegne e lascia gli altri com\'erano', () => {
  const r = rig()
  r.s.chain = [{ id: 'mirror', amount: 0.35 }]
  r.down('q'); r.up('q')
  assert.deepEqual(r.s.chain, [{ id: 'mirror', amount: 0.35 }])
})

check('post e look tenuti uno sopra l\'altro: in qualunque ordine si torna all\'inizio, senza dita niente resta', () => {
  const orders = ks => ks.length < 2 ? [ks] : ks.flatMap((k, i) => orders([...ks.slice(0, i), ...ks.slice(i + 1)]).map(o => [k, ...o]))
  const LOOKS = { x: [], y: [{ id: 'bloom', amount: 0.7 }] }
  let n = 0
  for (const start of [[], [{ id: 'bloom', amount: 0.5 }, { id: 'mirror', amount: 0.35 }]])
    for (const keys of ['qx', 'qy', 'qwx', 'qxy', 'q3x', 'qx3', 'xyq', 'qw3xy'])
      for (const press of orders([...keys])) for (const release of orders([...keys])) {
        const r = rig()
        r.s.chain = structuredClone(start)
        for (const k of press) {
          if (!LOOKS[k]) { r.down(k); continue }
          const before = r.engine.createPreset()   // as LookBank
          r.engine.applyPreset({ ...before, effect: k, chain: structuredClone(LOOKS[k]) })
          r.m.press(k, () => r.engine.applyPreset(before), 'look')
        }
        for (const k of release) r.up(k)
        assert.deepEqual([r.s.effect, r.s.chain], ['plasma', start], `da ${start.length} post, giu' ${press}, su ${release}`)
        assert.equal(r.m.anyDown(), false)
        n++
      }
  assert.ok(n > 1000)
})
check('post tenuto sotto un effetto: si spegne subito, e uno acceso dopo resta', () => {
  const r = rig()
  r.down('q'); r.down('3'); r.up('q')
  assert.deepEqual(r.s.chain, [])
  r.engine.togglePost('bloom')   // by hand, from the panel
  r.up('3')
  assert.deepEqual(r.s.chain, [{ id: 'bloom', amount: 1 }])
})

{
  const vjOut = await build({ entryPoints: [join(REPO, 'src/engine/AutoVJ.ts')], bundle: true, format: 'esm', write: false, platform: 'neutral' })
  const { AutoVJ } = await import('data:text/javascript;base64,' + Buffer.from(vjOut.outputFiles[0].text).toString('base64'))
  const vjRig = () => {
    const vj = new AutoVJ()
    const r = rig({ vjRef: { current: vj } })
    vj.onDriveChange = d => { r.s.intensity = d.intensity; r.s.push = d.push }
    r.toggleVJ(true)
    return { ...r, vj }
  }
  const ways = {
    'tasto 1-0': r => { r.down('3'); return () => r.up('3') },
    'look del Look Bank': r => r.onManual(),
  }
  for (const [name, press] of Object.entries(ways)) {
    check(`${name} con TIENI: al rilascio tornano Intensita' e spinta regolate a mano`, () => {
      const r = vjRig()
      r.toggleVJHold(true)
      r.s.intensity = 0.6; r.s.push = 0.4
      const release = press(r)
      assert.deepEqual([r.vj.isEnabled(), r.s.intensity, r.s.push], [false, 0.2, 0.1])
      release()
      assert.deepEqual([r.vj.isEnabled(), r.vj.isHeld(), r.s.intensity, r.s.push], [true, true, 0.6, 0.4])
      r.toggleVJ(false)   // and the user's own, from before the Auto VJ, are still there
      assert.deepEqual([r.s.intensity, r.s.push], [0.2, 0.1])
    })
    check(`${name} senza TIENI: al rilascio l'Auto VJ riprende con i valori della fase`, () => {
      const r = vjRig(), drive = r.vj.getDrive()
      r.s.intensity = 0.6
      press(r)()
      assert.deepEqual([r.vj.isEnabled(), r.vj.isHeld(), r.s.intensity], [true, false, drive.intensity])
    })
  }
}

// The real hook, with a React that runs every effect once on given states
// (sequences, playingSeq, pos, playing: the order useState is called in).
{
  const hook = await build({
    stdin: { contents: "export { useSequencePlayer } from './components/PresetPanel/useSequencePlayer'; export { momentary } from './momentary'", resolveDir: join(REPO, 'src/renderer') },
    bundle: true, format: 'esm', write: false, platform: 'neutral', alias: { '@engine': join(REPO, 'src/engine') },
    plugins: [{ name: 'stub', setup(b) {
      b.onResolve({ filter: /^react$|OverlayPanel$|Toasts$/ }, a => ({ path: a.path, namespace: 'stub' }))
      b.onLoad({ filter: /.*/, namespace: 'stub' }, a => ({ contents: a.path === 'react'
        ? 'const S = globalThis.__states; let i = 0; export const useState = () => [S[i++], () => {}], useEffect = f => { f() }, useCallback = f => f, useMemo = f => f(), useRef = v => ({ current: v })'
        : 'export const pushToast = () => {}, readLibraryImage = () => {}' }))
    } }],
  })
  const seq = { name: 's', mode: 'manual', loop: true, steps: [{ name: 'passo 4', hold: 8, preset: 'passo 4' }] }
  globalThis.__states = [[seq], seq, { index: 0 }, true]
  globalThis.window = { addEventListener() {}, removeEventListener() {} }
  const { useSequencePlayer, momentary: m } =
    await import('data:text/javascript;base64,' + Buffer.from(hook.outputFiles[0].text).toString('base64'))
  check('la scaletta cambia passo sotto un look tenuto: resta il passo nuovo, e il nero torna via', () => {
    const wall = { look: 'look tenuto', black: true, roll: 4, post: true }
    now = 0
    m.press('look:2', () => { wall.look = 'passo 3' }, 'scene')
    m.press('q', () => { wall.post = false }, 'post:bloom')
    m.press('b', () => { wall.black = false }, 'blackout')
    m.press(',', () => { wall.roll = 0 }, 'roll')
    useSequencePlayer({ applyPreset: p => { wall.look = p }, getOverlays: () => [], batch: f => f() })
    now += HOLD_MS + 1
    for (const k of ['look:2', 'q', 'b', ',']) m.release(k)
    assert.deepEqual(wall, { look: 'passo 4', black: false, roll: 0, post: true })
  })
}

console.log(`\n${checks} controlli passati`)

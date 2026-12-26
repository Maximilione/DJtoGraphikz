#!/usr/bin/env node
/**
 * Phone / OSC / MIDI commands: the pure part. Hostile input must never reach
 * the engine (NaN master = black projector, unknown id in the post chain).
 *
 *   node scripts/check-phone.mjs
 */
import { execFileSync } from 'child_process'
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import { createRequire } from 'module'
import assert from 'assert'

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = mkdtempSync(join(tmpdir(), 'djg-phone-'))
const bundle = join(out, 'phoneCmd.cjs')
execFileSync('npx', ['esbuild', join(REPO, 'src/renderer/phoneCmd.ts'),
  '--bundle', '--format=cjs', '--platform=node', `--outfile=${bundle}`], { cwd: REPO, stdio: 'pipe' })
const { sanitizeCmd, stepPalette, remoteHoldKey } = createRequire(import.meta.url)(bundle)

const K = {
  effects: new Set(['plasma', 'tunnel']), posts: new Set(['bloom', 'feedback']),
  transitions: new Set(['crossfade', 'radial']), blendModes: new Set(['add', 'mix']),
  genres: new Set(['techno', 'house']), sources: new Set(['none', 'bass', 'beat']),
}
const S = (type, value, extra) => sanitizeCmd({ type, value, ...extra }, K)
const val = (type, value) => S(type, value)?.value

let failed = 0
const check = (name, fn) => {
  try { fn(); console.log(`  ok   ${name}`) } catch (e) { failed++; console.log(`  FAIL ${name}: ${e.message}`) }
}

check('numeri fuori range clampati', () => {
  assert.equal(val('brightness', 7), 1)
  assert.equal(val('brightness', -3), 0)
  assert.equal(val('motionBlur', 5), 0.95)
  assert.equal(val('bpmSet', 10), 60)
  assert.equal(val('bpmSet', 999), 300)
  assert.equal(val('transitionDuration', 1e9), 10)
})
check('NaN, Infinity, stringhe, null: scartati', () => {
  for (const bad of [NaN, Infinity, -Infinity, '0.5', null, undefined, {}, [], true])
    for (const t of ['brightness', 'crossfade', 'intensity', 'maskSoft', 'motionBlur', 'bpmSet', 'transitionDuration'])
      assert.equal(S(t, bad), null, `${t} accettato ${JSON.stringify(bad)}`)
})
check('comando senza tipo o non oggetto: scartato', () => {
  for (const bad of [null, undefined, 5, 'x', [], {}, { type: 3 }]) assert.equal(sanitizeCmd(bad, K), null)
})
check('tipo sconosciuto scartato', () => assert.equal(S('rm-rf', 1), null))
check('postClear: passa senza valore', () => assert.deepEqual(S('postClear', 'x'), { type: 'postClear' }))
check('panicUndo: passa senza valore (ANNULLA dopo PANIC dal telefono)', () => assert.deepEqual(S('panicUndo', 'x'), { type: 'panicUndo' }))
check('id sconosciuti (effetto, post, deck B, genere, blend, transizione) scartati', () => {
  assert.equal(S('effect', 'nope'), null)
  assert.equal(S('deckB', '__proto__'), null)
  assert.equal(S('post', 'nope'), null)
  assert.equal(S('genre', 'polka'), null)
  assert.equal(S('blendMode', 'nope'), null)
  assert.equal(S('transitionType', 'nope'), null)
  assert.equal(S('postAmount', { id: 'nope', value: 0.5 }), null)
  assert.equal(S('postMove', { id: 'nope', delta: 1 }), null)
  assert.equal(val('effect', 'plasma'), 'plasma')
})
check('tap: passa sempre, l\'orario del telefono solo se numero finito', () => {
  assert.deepEqual(S('tap', 1234.5), { type: 'tap', value: 1234.5 })
  for (const v of [undefined, NaN, Infinity, '12', null, {}]) assert.deepEqual(S('tap', v), { type: 'tap' })
})
check('post: amount clampato, delta ridotto a +-1', () => {
  assert.deepEqual(val('postAmount', { id: 'bloom', value: 9 }), { id: 'bloom', value: 1 })
  assert.equal(val('postMove', { id: 'bloom', delta: -40 }).delta, -1)
  assert.equal(val('postMove', { id: 'bloom', delta: 7 }).delta, 1)
})
check('palette: tre colori esadecimali, altro scartato', () => {
  assert.deepEqual(val('palette', ['#fff', '#00ff88', '#FF00AA']), ['#fff', '#00ff88', '#FF00AA'])
  for (const bad of [['#fff'], ['red', 'green', 'blue'], [1, 2, 3], 'x', ['#fff', '#fff', '#fff', '#fff'], [null, null, null]])
    assert.equal(S('palette', bad), null)
})
check('chiavi ereditate (constructor, toString, __proto__) non passano per comandi noti', () => {
  for (const t of ['constructor', 'toString', 'hasOwnProperty', '__proto__']) assert.equal(S(t, 0.5), null, t)
  for (const key of ['constructor', 'toString', '__proto__']) assert.equal(S('grade', { key, value: 1 }), null, key)
})
check('grade: chiave ignota scartata, valore clampato', () => {
  assert.equal(S('grade', { key: 'evil', value: 1 }), null)
  assert.equal(S('grade', { key: 'exposure', value: NaN }), null)
  assert.equal(val('grade', { key: 'exposure', value: 99 }).value, 2)
  assert.equal(val('grade', { key: 'lift', value: -9 }).value, -0.5)
})
check('camera: chiavi note clampate, il resto ignorato, vuota scartata', () => {
  assert.deepEqual(val('camera', { zoom: 99, rotation: 900, tile: 3.4, evil: 1, push: NaN }), { zoom: 4, rotation: 180, tile: 3.4 })
  assert.equal(S('camera', { evil: 1 }), null)
  assert.equal(S('camera', 5), null)
})
check('mapping audio: sorgente ignota scartata, profondita clampata', () => {
  assert.equal(S('paramMap', { key: 'a', source: 'evil', depth: 0 }), null)
  assert.equal(val('paramMap', { key: 'a', source: 'bass', depth: 9 }).depth, 1)
  assert.equal(S('param', { key: '', value: 1 }), null)
  assert.equal(S('param', { key: 'x'.repeat(200), value: 1 }), null)
})
check('look: solo interi 0..15', () => {
  assert.equal(val('look', 0), 0)
  assert.equal(val('look', 15), 15)
  for (const bad of [-1, 16, 1.5, '3', NaN]) assert.equal(S('look', bad), null)
})
check('booleani: true/false/1/0, altro scartato; autovj accetta __toggle__', () => {
  assert.equal(val('blackout', true), true)
  assert.equal(val('freeze', 0), false)
  assert.equal(S('blackout', 'yes'), null)
  assert.equal(val('autovj', '__toggle__'), '__toggle__')
  assert.equal(S('autovj', 'maybe'), null)
})
check('BPM: modi noti, scala solo 1/2 e 2, set clampato', () => {
  assert.equal(val('bpmMode', 'manual'), 'manual')
  assert.equal(S('bpmMode', 'midi'), null)
  assert.equal(val('bpmScale', 0.5), 0.5)
  assert.equal(val('bpmScale', 2), 2)
  assert.equal(S('bpmScale', 3), null)
})
check('palette successiva: gira, rientra, parte dal bordo se sconosciuta', () => {
  const L = [{ colors: ['#a', '#b', '#c'] }, { colors: ['#d', '#e', '#f'] }, { colors: ['#g', '#h', '#i'] }]
  assert.equal(stepPalette(L, ['#a', '#b', '#c'], 1), L[1])
  assert.equal(stepPalette(L, ['#g', '#h', '#i'], 1), L[0])
  assert.equal(stepPalette(L, ['#a', '#b', '#c'], -1), L[2])
  assert.equal(stepPalette(L, ['#X', '#Y', '#Z'], 1), L[0])
  assert.equal(stepPalette(L, undefined, -1), L[2])
  assert.equal(stepPalette([], ['#a'], 1), null)
  assert.equal(val('paletteStep', 1), 1)
  assert.equal(S('paletteStep', 2), null)
})
check('video deck: barre solo tra le scelte, clip intero, vuoto scartato', () => {
  assert.deepEqual(val('videoDeck', { enabled: true, clip: 2, barsPerClip: 8, evil: 1 }), { enabled: true, clip: 2, barsPerClip: 8 })
  assert.equal(S('videoDeck', { barsPerClip: 3 }), null)
  assert.equal(S('videoDeck', { clip: -1 }), null)
  assert.equal(S('videoDeck', {}), null)
})
check('cicla palette: intervallo e battiti clampati', () => {
  assert.deepEqual(val('cycle', { intervalMs: 5, beatsPerSwitch: 9999, enabled: true }), { enabled: true, intervalMs: 1000, beatsPerSwitch: 64 })
  assert.equal(S('cycle', { intervalMs: NaN }), null)
})
check('overlay: id obbligatorio, opacita clampata, nessun campo scartato', () => {
  assert.deepEqual(val('overlay', { id: 'a', opacity: 3, visible: false }), { id: 'a', visible: false, opacity: 1 })
  assert.equal(S('overlay', { opacity: 0.5 }), null)
  assert.equal(S('overlay', { id: 'a' }), null)
})
check('heldMs sulla release solo se numero finito e non negativo', () => {
  assert.equal(S('release', 'look:1', { heldMs: 300 }).heldMs, 300)
  assert.equal(S('release', 'look:1', { heldMs: NaN }).heldMs, undefined)
  assert.equal(S('release', 'look:1', { heldMs: -5 }).heldMs, undefined)
  assert.equal(S('look', 1, { heldMs: 300 }).heldMs, undefined)
})

check('source e hold conservati solo se sensati', () => {
  const c = S('post', 'bloom', { source: 'telefono', hold: 'post:bloom' })
  assert.equal(c.source, 'telefono'); assert.equal(c.hold, 'post:bloom')
  const d = S('post', 'bloom', { source: 5, hold: 'x'.repeat(500) })
  assert.equal(d.source, undefined); assert.equal(d.hold, undefined)
})
check('shader: nome di file non vuoto e corto, il resto scartato (la libreria la controlla App)', () => {
  assert.equal(val('shader', 'CandyWarp'), 'CandyWarp')
  for (const bad of ['', 'x'.repeat(129), 5, null, {}, ['a']]) assert.equal(S('shader', bad), null, JSON.stringify(bad))
})
check('session: conservata se corta, chiave di hold separata per telefono', () => {
  assert.equal(S('look', 1, { session: 's3' }).session, 's3')
  assert.equal(S('look', 1, { session: 'x'.repeat(17) }).session, undefined)
  assert.equal(S('look', 1, { session: 7 }).session, undefined)
  assert.notEqual(remoteHoldKey('look:1', 's1'), remoteHoldKey('look:1', 's2'))
  assert.equal(remoteHoldKey('look:1'), 'remote:look:1', 'OSC/MIDI senza sessione: chiave di prima')
})

check('parita col desktop (T4/T5): valori buoni passano, cattivi no', () => {
  // beat-roll: only the three divisions of the , . / keys
  for (const r of [4, 8, 16]) assert.equal(val('beatRoll', r), r)
  for (const r of [0, 2, 32, '8', null, NaN]) assert.equal(S('beatRoll', r), null, String(r))
  const h = S('beatRoll', 8, { hold: 'roll:8' }); assert.equal(h.hold, 'roll:8')
  // no-value commands
  assert.deepEqual(S('magicMap'), { type: 'magicMap' })
  assert.deepEqual(S('reelSave', 3), { type: 'reelSave' })
  assert.equal(val('vjHold', '__toggle__'), '__toggle__')
  assert.deepEqual(S('intensityHit', undefined, { hold: 'int' }), { type: 'intensityHit', hold: 'int' })
  // booleans
  for (const t of ['vjHold', 'transitionBeatSync']) {
    assert.equal(val(t, true), true); assert.equal(val(t, 0), false)
    assert.equal(S(t, 'si'), null); assert.equal(S(t, 2), null)
  }
  // blackout and freeze carry a hold name like a look does
  assert.equal(S('blackout', true, { hold: 'blackout' }).hold, 'blackout')
  // ranges
  assert.equal(val('colorSpeed', 0.3), 0.3); assert.equal(val('colorSpeed', 9), 1); assert.equal(S('colorSpeed', NaN), null)
  assert.equal(val('sensitivity', -1), 0); assert.equal(val('sensitivity', 0.7), 0.7); assert.equal(S('sensitivity', '0.5'), null)
  // impact: on and/or intensity, nothing else
  assert.deepEqual(val('impact', { on: false }), { on: false })
  assert.deepEqual(val('impact', { intensity: 4, shake: 1 }), { intensity: 1 })
  assert.equal(S('impact', { shake: 1 }), null)
  assert.equal(S('impact', [1]), null)
  assert.equal(S('impact', { on: 'yes', intensity: Infinity }), null)
  // camera pan was accepted already: the phone sends it now
  assert.deepEqual(val('camera', { panX: 3, panY: -0.5 }), { panX: 1, panY: -0.5 })
  // LFO rate rides paramMap, only the desktop's choices
  assert.deepEqual(val('paramMap', { key: 'speed', source: 'bass', depth: 0.5, lfoRate: 8 }), { key: 'speed', source: 'bass', depth: 0.5, lfoRate: 8 })
  assert.deepEqual(val('paramMap', { key: 'speed', source: 'bass', depth: 0.5, lfoRate: 0.25 }).lfoRate, 0.25)
  assert.equal(val('paramMap', { key: 'speed', source: 'bass', depth: 0.5, lfoRate: 64 }).lfoRate, 64)
  for (const r of [3, 0, 128, -4, '8', NaN]) assert.ok(!('lfoRate' in val('paramMap', { key: 'speed', source: 'bass', depth: 0.5, lfoRate: r })), String(r))
  // save a look: a slot index like 'look'
  assert.equal(val('lookSave', 0), 0); assert.equal(val('lookSave', 15), 15)
  for (const i of [16, -1, 1.5, '3', null]) assert.equal(S('lookSave', i), null, String(i))
})

// ---- a hold from the phone, press and release, through App's own dispatchCmd ----
// The press and the release live in different branches and must name the same
// key: four of the six used to differ as soon as the server added `session`.
{
  const { transform, transformSync } = await import('esbuild')
  const app = readFileSync(join(REPO, 'src/renderer/App.tsx'), 'utf8')
  const from = app.indexOf('const dispatchCmd = useCallback(')
  const to = app.indexOf('\n  }, [engine, pushPhoneExt', from)
  assert.ok(from > 0 && to > from, 'dispatchCmd non trovata in App.tsx')
  const vjFrom = app.indexOf('const captureVJ = useCallback('), vjTo = app.indexOf('\n  }, [toggleVJ, toggleVJHold])', vjFrom)
  assert.ok(vjFrom > 0 && vjTo > vjFrom, 'captureVJ non trovata in App.tsx')
  const js = (await transform(`function make() {${app.slice(vjFrom, vjTo)}\n  }, [])
${app.slice(from, to)}\n  }, [])\nreturn dispatchCmd }`, { loader: 'ts' })).code
  const mBundle = join(out, 'momentary.cjs')
  execFileSync('npx', ['esbuild', join(REPO, 'src/renderer/momentary.ts'),
    '--bundle', '--format=cjs', '--platform=node', `--outfile=${mBundle}`], { cwd: REPO, stdio: 'pipe' })
  const { momentary, intensityHit, intensityRelease, postUndo } = createRequire(import.meta.url)(mBundle)
  const noop = () => {}
  const cBundle = join(out, 'catalog.cjs')
  execFileSync('npx', ['esbuild', join(REPO, 'src/renderer/catalog.ts'),
    '--bundle', '--format=cjs', '--platform=node', `--outfile=${cBundle}`], { cwd: REPO, stdio: 'pipe' })
  const { effectLabel, postLabel, GENRES } = createRequire(import.meta.url)(cBundle)
  const label = /^function cmdToastLabel\([\s\S]*?\n}$/m.exec(app)[0]
  const cmdToastLabel = new Function('effectLabel', 'postLabel', 'GENRES',
    (await transform(label, { loader: 'ts' })).code + '\nreturn cmdToastLabel')(effectLabel, postLabel, GENRES)

  /** App's dispatchCmd over a fake engine; anything it does not need is a no-op */
  const rig = (extra = {}) => {
    const s = { blackout: false, freeze: false, intensity: 0.2, push: 0.4, roll: 0, posts: new Set(), look: 'prima', vj: true, held: true }
    const timers = [], toasts = []
    let clock = 0
    const engine = {
      isBlackout: () => s.blackout, setBlackout: x => { s.blackout = x },
      setFreeze: x => { s.freeze = x },
      getIntensity: () => s.intensity, setIntensity: x => { s.intensity = x },
      getCamera: () => ({ push: s.push }), setCamera: c => { s.push = c.push },
      getBeatRoll: () => s.roll, setBeatRoll: x => { s.roll = x },
      isPostActive: id => s.posts.has(id), togglePost: id => { s.posts.has(id) ? s.posts.delete(id) : s.posts.add(id) },
      getPostChain: () => [...s.posts].map(id => ({ id, amount: 1 })), batch: f => f(),
      setCustomShader: () => false, getLastShaderError: () => 'riga 3',
      createPreset: () => s.look, applyPreset: p => { s.look = p },
    }
    const known = {
      engine, engineRef: { current: engine }, sanitizeCmd, remoteHoldKey, momentary, intensityHit, intensityRelease, postUndo, KNOWN: K, remoteHolds: new Map(), REMOTE_HOLD_MAX_MS: 60_000,
      blackoutRef: { current: false }, frozenRef: { current: false }, intensityRef: { current: 0.2 },
      vjRef: { current: { isEnabled: () => s.vj, isHeld: () => s.held } },
      // as the real one: off gives back the user's Intensity and push, on without TIENI takes the phase's
      toggleVJ: on => { s.vj = on; if (!on) { s.held = false; s.intensity = 0.1; s.push = 0 } else if (!s.held) { s.intensity = 0.35; s.push = 0.9 } }, toggleVJHold: h => { s.held = h },
      getLook: i => i === 9 || i === 11 ? null : ({ preset: 'richiamato' }), useCallback: f => f,
      EXT_STABLE: new Set(), cmdToastLabel, pushToast: t => { toasts.push(t) },
      isfLibrary: () => ({ ok: [{ name: 'Rotto', frag: 'x' }] }), ...extra,
      setTimeout: (fn, ms) => { fn.at = clock + ms; timers.push(fn); return timers.length - 1 }, clearTimeout: i => { if (i !== undefined) timers[i] = undefined },
      lastLookRef: { get current() { return s.last } }, setLastLook: i => { s.last = i },
    }
    // `with` over a proxy: every other App identifier resolves to a no-op
    const scope = new Proxy(known, { has: (t, k) => k in t || !(k in globalThis), get: (t, k) => k === Symbol.unscopables ? undefined : k in t ? t[k] : noop })
    const dispatch = new Function('scope', `with (scope) { ${js}\nreturn make() }`)(scope)
    const snap = () => JSON.stringify({ ...s, posts: [...s.posts] })
    const advance = ms => { clock += ms; timers.forEach((fn, i) => { if (fn?.at <= clock) { timers[i] = undefined; fn() } }) }
    return { s, engine, dispatch, snap, timers, toasts, advance }
  }
  const HOLDS = [['blackout', true, 'blackout'], ['freeze', true, 'freeze'], ['intensityHit', undefined, 'int'],
    ['beatRoll', 8, 'roll:8'], ['post', 'bloom', 'post:bloom'], ['look', 1, 'look:1']]
  for (const session of [undefined, 's1']) for (const [type, value, hold] of HOLDS) {
    check(`${type} tenuto ${session ? 'con sessione' : 'senza sessione'}: torna indietro al rilascio`, () => {
      const r = rig(), before = r.snap()
      r.dispatch({ type, value, hold, session })
      assert.notEqual(r.snap(), before, 'la pressione non ha fatto nulla')
      r.dispatch({ type: 'release', value: hold, heldMs: 400, session })
      assert.equal(r.snap(), before)
    })
    check(`${type} ${session ? 'con sessione' : 'senza sessione'}: un tocco resta`, () => {
      const r = rig(), before = r.snap()
      r.dispatch({ type, value, hold, session })
      r.dispatch({ type: 'release', value: hold, heldMs: 80, session })
      assert.notEqual(r.snap(), before)
    })
  }
  check('avvisi dal telefono e da OSC: solo per cio\' che e\' successo, con i nomi che si leggono nell\'app', () => {
    const say = (type, value, hold) => { const r = rig(); r.dispatch({ type, value, hold, source: 'osc' }); return r.toasts }
    assert.deepEqual(say('look', 11), [], 'slot vuoto: nessuna conferma')
    const e = rig(), before = e.snap()
    e.dispatch({ type: 'look', value: 11, hold: 'look:11', source: 'osc' })
    assert.deepEqual([e.snap(), e.toasts, e.timers.length], [before, [], 0], 'slot vuoto tenuto: niente da rilasciare')
    assert.deepEqual(say('look', 1), ['Look 2 · osc'])
    assert.deepEqual(say('shader', 'Rotto'), ['Shader "Rotto": riga 3'], 'solo l\'errore')
    assert.deepEqual(say('shader', 'Assente'), [])
    const r = rig()
    for (let i = 0; i < 2; i++) r.dispatch({ type: 'beatRoll', value: 4, source: 'telefono' })
    assert.deepEqual(r.toasts, ['Beat-roll 1/4 · telefono', 'Beat-roll spento · telefono'])
    assert.equal(cmdToastLabel('effect', 'neonpoly'), `Effetto ${effectLabel('neonpoly')}`)
    assert.notEqual(effectLabel('neonpoly'), 'neonpoly')
    assert.equal(cmdToastLabel('genre', 'drum-n-bass'), 'Genere Drum & Bass')
    assert.equal(cmdToastLabel('post', 'bloom'), `Post ${postLabel('bloom')}`)
  })
  check('MAX nella salita alza al pieno; mollato dopo il drop resta l\'Intensita\' del picco', () => {
    const r = rig()
    r.dispatch({ type: 'intensityHit', hold: 'int' })
    assert.equal(r.s.intensity, 1)
    r.s.intensity = 0.9   // the drop: the Auto VJ writes its own while the thumb is still down
    r.dispatch({ type: 'release', value: 'int', heldMs: 900 })
    assert.equal(r.s.intensity, 0.9)
  })
  check('look da un pad: dispatchCmd restituisce il ritorno di cornice e Auto VJ, che riparte solo se era acceso', () => {
    const r = rig()
    r.s.last = 4
    const back = r.dispatch({ type: 'look', value: 1 })
    assert.deepEqual([r.s.vj, r.s.held, r.s.last], [false, false, 1])
    back()
    assert.deepEqual([r.s.vj, r.s.held, r.s.last], [true, true, 4])
    r.s.vj = false
    r.dispatch({ type: 'look', value: 1 })()
    assert.deepEqual([r.s.vj, r.s.last], [false, 4])
    assert.equal(r.dispatch({ type: 'post', value: 'bloom' }), undefined)
  })
  check('Tieni scena da un pad: inverte, il ritorno rimette com\'era; ad Auto VJ spento non fa nulla', () => {
    const r = rig()
    for (const was of [true, false]) {
      r.s.held = was
      const back = r.dispatch({ type: 'vjHold', value: '__toggle__' })
      assert.equal(r.s.held, !was)
      back(); assert.equal(r.s.held, was)
    }
    const back = r.dispatch({ type: 'vjHold', value: '__toggle__' })
    r.s.vj = false; r.s.held = false
    back(); assert.equal(r.s.held, false)
    assert.equal(r.dispatch({ type: 'vjHold', value: '__toggle__' }), undefined)
    assert.equal(r.s.held, false)
    assert.equal(cmdToastLabel('vjHold', '__toggle__'), 'Tieni scena')
  })
  check('Salva reel: salva se e\' armato, altrimenti dice dove accenderlo', () => {
    let saves = 0
    const on = rig({ reelRef: { current: { save: () => { saves++ } } } }), off = rig({ reelRef: { current: null } })
    on.dispatch({ type: 'reelSave', source: 'osc' }); off.dispatch({ type: 'reelSave' })
    assert.deepEqual([saves, on.toasts, off.toasts], [1, [], ['Reel spento: accendilo in Uscite']])
  })
  check('shader dal telefono o dalla griglia: uno rifiutato lascia acceso l\'Auto VJ, uno buono lo spegne', () => {
    const panel = readFileSync(join(REPO, 'src/renderer/components/EffectPanel/EffectPanel.tsx'), 'utf8')
    const a = panel.indexOf('const selectIsf = useCallback('), b = panel.indexOf('const togglePost', a)
    assert.ok(a > 0 && b > a, 'selectIsf non trovata in EffectPanel.tsx')
    const src = transformSync(panel.slice(a, b), { loader: 'ts' }).code
    for (const good of [false, true]) {
      const r = rig({ isfLibrary: () => ({ ok: [{ name: 'x' }] }) })
      r.engine.setCustomShader = () => good; r.engine.getLastShaderError = () => 'errore'
      r.dispatch({ type: 'shader', value: 'x' })
      assert.equal(r.s.vj, !good, `telefono, shader ${good ? 'buono' : 'rifiutato'}`)
      let manual = 0
      new Function('useCallback', 'engine', 'onManual', 'setIsfError', `${src}; return selectIsf`)(f => f, r.engine, () => { manual++ }, () => {})({})
      assert.equal(manual, good ? 1 : 0, `griglia, shader ${good ? 'buono' : 'rifiutato'}`)
    }
  })
  check('scena dal telefono o dal pannello: cio\' che non puo\' diventare scena si rifiuta e lo si dice', () => {
    const panel = readFileSync(join(REPO, 'src/renderer/components/AutoVJPanel/AutoVJPanel.tsx'), 'utf8')
    const a = panel.indexOf('const addCurrent = '), b = panel.indexOf('const remove = ', a)
    assert.ok(a > 0 && b > a, 'addCurrent non trovata in AutoVJPanel.tsx')
    const src = transformSync(panel.slice(a, b), { loader: 'ts' }).code
    for (const custom of [true, false]) {
      const saved = [], said = []
      const deps = { loadUserScenes: () => [], sceneFromLook: () => custom ? 'perche\' no' : ({}), saveUserScenes: l => { saved.push(l); return true }, pushToast: (m, k) => { if (k === 'save-scene') said.push(m) } }
      const r = rig({ ...deps, vjRef: { current: { getGenre: noop, getPhase: noop, setUserScenes: noop } }, window: { dispatchEvent: noop }, Event: class {} })
      r.dispatch({ type: 'saveScene' })
      const p = { ...deps, engine: r.engine, savePhase: 'peak', vjStatus: {}, vjGenre: 'techno', setMine: noop }
      new Function(...Object.keys(p), `${src}; addCurrent()`)(...Object.values(p))
      assert.deepEqual([saved.length, said.length], custom ? [0, 2] : [2, 0], `rifiutata: ${custom}`)
    }
  })
  // ---- the Auto VJ preferences from the phone, through App's own excludeFromVJ ----
  check('preferenze Auto VJ: valori ostili scartati', () => {
    assert.deepEqual(S('vjNext', { x: 1 }), { type: 'vjNext' })
    for (const t of ['vjExclude', 'vjInclude']) {
      assert.equal(val(t, 'plasma'), 'plasma')
      for (const bad of [undefined, null, '', 'nope', 'constructor', 7, ['plasma'], { id: 'plasma' }]) assert.equal(S(t, bad), null, `${t} ${JSON.stringify(bad)}`)
    }
    assert.deepEqual([val('keepColors', true), val('keepColors', 0)], [true, false])
    for (const bad of [undefined, null, 'true', 2, {}]) assert.equal(S('keepColors', bad), null)
    for (const p of [0.5, 1, 2]) assert.equal(val('vjPace', p), p)
    for (const bad of [undefined, null, 0, -1, 3, NaN, Infinity, '1', [1], true]) assert.equal(S('vjPace', bad), null)
  })
  {
    const a = app.indexOf('const nextVJScene = useCallback('), b = app.indexOf('\n  }, [nextVJScene])', a)
    assert.ok(a > 0 && b > a, 'excludeFromVJ non trovata in App.tsx')
    const src = transformSync(`${app.slice(a, b)}\n  }, [])`, { loader: 'ts' }).code
    const vjRig = (cur, vj = {}) => {
      const x = { excluded: new Set(), skips: 0, said: [] }
      const deps = {
        useCallback: f => f, vjTouchesRef: { current: 0 }, engineRef: { current: { batch: f => f() } }, effectLabel, MINE_NOT_EXCLUDED: 'tua',
        vjRef: { current: { getCurrentScene: () => cur, skip: () => { x.skips++ }, isEnabled: () => true, isHeld: () => false, ...vj } },
        setExcluded: (id, on) => { on ? x.excluded.add(id) : x.excluded.delete(id) },
        pushToast: (msg, _k, action) => { x.said.push({ msg, action }) },
      }
      const fns = new Function(...Object.keys(deps), `${src}; return { nextVJScene, excludeFromVJ }`)(...Object.values(deps))
      return { x, r: rig({ ...deps, ...fns }) }
    }
    check('vjExclude: esclude l\'effetto indicato; cambia scena solo se e\' ancora quello in onda; Annulla lo rimette', () => {
      const on = vjRig({ scene: { effect: 'plasma' }, mine: false })
      on.r.dispatch({ type: 'vjExclude', value: 'plasma', source: 'telefono' })
      assert.deepEqual([[...on.x.excluded], on.x.skips], [['plasma'], 1])
      assert.deepEqual(on.x.said.map(t => t.msg), [`${effectLabel('plasma')} non torna più nell'Auto VJ`], 'un avviso solo')
      on.x.said[0].action.fn()
      assert.equal(on.x.excluded.size, 0)
      const gone = vjRig({ scene: { effect: 'tunnel' }, mine: false })
      gone.r.dispatch({ type: 'vjExclude', value: 'plasma', source: 'telefono' })
      assert.deepEqual([[...gone.x.excluded], gone.x.skips], [['plasma'], 0])
      gone.r.dispatch({ type: 'vjInclude', value: 'plasma', source: 'telefono' })
      assert.equal(gone.x.excluded.size, 0)
    })
    check('vjExclude su una tua scena: rifiutata, e lo si dice', () => {
      const { x, r } = vjRig({ scene: { effect: 'plasma' }, mine: true })
      r.dispatch({ type: 'vjExclude', value: 'plasma', source: 'telefono' })
      assert.deepEqual([x.excluded.size, x.skips, x.said.map(t => t.msg)], [0, 0, ['tua']])
    })
    check('vjNext: cambia scena; spento o fermo non fa e non dice niente', () => {
      for (const [vj, n] of [[{}, 1], [{ isEnabled: () => false }, 0], [{ isHeld: () => true }, 0]]) {
        const { x, r } = vjRig(null, vj)
        r.dispatch({ type: 'vjNext', source: 'telefono' })
        assert.deepEqual([x.skips, x.said.length], [n, n])
      }
    })
  }
  check('pagina: il secondo tocco esclude l\'effetto del primo, poi ANNULLA per 5 s', () => {
    const page = readFileSync(join(REPO, 'src/main/remote-page.html'), 'utf8')
    const cutFn = name => new RegExp(`^function ${name}\\([\\s\\S]*?\\n}$`, 'm').exec(page)[0]
    const on = [], cls = new Set(), sent = [], waits = new Map(), local = { vjFx: 'plasma' }
    let id = 0, now = 1e6
    const btn = { textContent: 'NON MOSTRARLO PIÙ', classList: { add: c => cls.add(c), remove: c => cls.delete(c), contains: c => cls.has(c) },
      addEventListener: (_t, fn, capture) => { capture ? on.unshift(fn) : on.push(fn) } }
    new Function('local', 'cmd', 'Date', 'setTimeout', 'clearTimeout', `${cutFn('arm')}\n${cutFn('wireExclude')}\nreturn wireExclude`)(
      local, c => { sent.push(c); return { then: f => f(true) } }, { now: () => now }, (fn, ms) => { waits.set(++id, [fn, ms]); return id }, i => waits.delete(i))(btn)
    const tap = () => { let stop = false; for (const fn of on) { if (!stop) fn.call(btn, { stopImmediatePropagation: () => { stop = true } }) } }
    tap()
    assert.deepEqual([btn.textContent, sent.length], ['SICURO?', 0])
    local.vjFx = 'tunnel'; now += 800   // the scene changed between the two taps
    tap()
    assert.deepEqual([sent, btn.textContent], [[{ type: 'vjExclude', value: 'plasma' }], 'ANNULLA'])
    tap()
    assert.deepEqual([sent[1], btn.textContent], [{ type: 'vjInclude', value: 'plasma' }, 'NON MOSTRARLO PIÙ'])
    now += 10_000; tap(); now += 800; tap()
    assert.equal(sent[2].value, 'tunnel')
    const [undo] = [...waits.values()].filter(([, ms]) => ms === 5000).slice(-1)
    undo[0]()
    assert.equal(btn.textContent, 'NON MOSTRARLO PIÙ')
  })
  check('pagina: clip dell\'Auto VJ in onda, la testata e «NON MOSTRARLO PIÙ» dicono l\'effetto sotto', () => {
    const page = readFileSync(join(REPO, 'src/main/remote-page.html'), 'utf8')
    const cutFn = name => new RegExp(`^function ${name}\\([\\s\\S]*?}\\n?$`, 'm').exec(page)[0]
    const line = name => page.split('\n').find(l => l.startsWith(`function ${name}(`))
    const block = name => new RegExp(`^function ${name}\\([\\s\\S]*?\\n}$`, 'm').exec(page)[0]
    const on = [], sent = [], local = { vjFx: 'plasma', clip: true }, defs = { effects: [{ id: 'plasma', label: 'Plasma' }] }
    const btn = { textContent: 'NON MOSTRARLO PIÙ', classList: { add() {}, remove() {}, contains: () => false }, addEventListener: (_t, fn, capture) => { capture ? on.unshift(fn) : on.push(fn) } }
    const { onWall, wireExclude } = new Function('local', 'defs', 'cmd', 'setTimeout', `${block('fxLabel')}\n${line('postLabelFx')}\n${line('onWall')}\n${block('arm')}\n${block('wireExclude')}\nreturn { onWall, wireExclude }`)(
      local, defs, c => { sent.push(c); return { then() {} } }, () => 0)
    assert.equal(onWall({ activeEffect: 'plasma', clipShow: { on: true } }), 'clip su Plasma')
    for (const clipShow of [undefined, null, { on: false }]) assert.equal(onWall({ activeEffect: 'plasma', clipShow }), 'Plasma')
    wireExclude(btn)
    for (const fn of on) fn.call(btn, {})
    assert.deepEqual([btn.textContent, sent], ['TOGLIERE PLASMA? È SOTTO LA CLIP', []])
    assert.ok(page.includes("setText($('wname'), onWall(e))") && page.includes('local.clip = !!(e.clipShow && e.clipShow.on)'))
  })
  // ---- signs and logos from the phone: App's dispatchCmd over the real phoneOverlays and overlayLibrary ----
  check('scritta dal telefono: ripulita, da 1 a 60 caratteri; l\'HTML resta testo', () => {
    const t = text => val('overlayText', { text })?.text
    assert.equal(t('  Ago \n\t e   Max '), 'Ago e Max')
    assert.equal(t('\u202Eoga\u202C \u0000\u0007sul\u200Fmuro\u2066'), 'oga sulmuro')
    assert.equal(t('<img src=x onerror=1>'), '<img src=x onerror=1>')
    assert.equal(t('a'.repeat(60) + '\u0000 \u202E '), 'a'.repeat(60), 'la misura si prende dopo la pulizia')
    assert.equal(t('👩‍🎤 È qui'), '👩‍🎤 È qui')
    for (const bad of ['', '   ', '\u0000\u202E', '\u200B', 'a'.repeat(61), 5, null, undefined, ['a'], {}]) assert.equal(S('overlayText', { text: bad }), null, JSON.stringify(bad))
    for (const bad of ['Ago', null, ['Ago'], 3]) assert.equal(S('overlayText', bad), null)
    for (const type of ['overlayLibrary', 'overlayRemove']) {
      assert.equal(val(type, 'x'.repeat(128)), 'x'.repeat(128))
      for (const bad of ['', 'x'.repeat(129), 5, null, {}, ['a']]) assert.equal(S(type, bad), null, type)
    }
  })
  {
    const oBundle = join(out, 'phoneOverlays.cjs')
    execFileSync('npx', ['esbuild', '--bundle', '--format=cjs', '--platform=node', `--outfile=${oBundle}`],
      { cwd: join(REPO, 'src/renderer'), stdio: 'pipe', input: `export * from './phoneOverlays'; export { libraryPathOf } from './overlayLibrary'` })
    const req = createRequire(import.meta.url)
    const tick = () => new Promise(r => setTimeout(r, 5))
    const wall = async steps => {
      delete req.cache[req.resolve(oBundle)]
      const heard = {}, lib = [{ name: 'logo.png', path: '/lib/logo.png' }, { name: 'giro.gif', path: '/lib/giro.gif' }, { name: 'clip.mp4', path: '/lib/clip.mp4' }]
      const x = { lib, lists: 0, read: [], hold: null, changed: () => heard['djtographikz-library']() }
      globalThis.window = {
        addEventListener: (t, fn) => { heard[t] = fn },
        api: { libraryList: async () => { x.lists++; return lib }, readFile: async f => { x.read.push(f); await x.hold; return new Uint8Array(4) } },
      }
      globalThis.FileReader = class { readAsDataURL() { this.result = 'data:'; this.onload() } }
      try {
        const mod = req(oBundle)
        const r = rig({ addFromPhone: mod.addFromPhone, pushPhoneExt: () => { x.ext = (x.ext ?? 0) + 1 } })
        const list = []; let n = 0
        const add = (name, init, more) => { const o = { id: `o${++n}`, name, ...more, ...init }; list.push(o); return o }
        Object.assign(r.engine, {
          getOverlays: () => list, removeOverlay: id => { list.splice(list.findIndex(o => o.id === id), 1) },
          addTextOverlay: (text, opts, _id, init) => add(text, init, opts), addOverlay: async (name, _d, _id, init) => { if (name === 'rotto.png') throw new Error('Error invoking'); return add(name, init) },
        })
        const send = async (type, value) => { r.dispatch({ type, value, source: 'telefono' }); await tick() }
        await steps({ x, r, list, send, mod })
      } finally { delete globalThis.window; delete globalThis.FileReader }
    }
    const acheck = async (name, fn) => { try { await fn(); console.log(`  ok   ${name}`) } catch (e) { failed++; console.log(`  FAIL ${name}: ${e.message}`) } }
    await acheck('scritta e logo dal telefono: nascono sopra gli effetti, il file resta ricordato, un avviso a testa', () => wall(async ({ x, r, list, send, mod }) => {
      await send('overlayText', { text: 'Ago  <b>' })
      await send('overlayLibrary', 'logo.png')
      await send('overlayLibrary', 'giro.gif')
      assert.deepEqual(list.map(o => [o.name, !!o.clean, o.maxWidth]), [['Ago <b>', true, 0.9], ['logo.png', true, undefined], ['giro.gif', false, undefined]])
      assert.deepEqual(list.map(o => mod.libraryPathOf(o.id)), [undefined, '/lib/logo.png', '/lib/giro.gif'])
      assert.deepEqual(r.toasts, ['Scritta «Ago <b>» · telefono', 'Logo logo.png · telefono', 'Logo giro.gif · telefono'])
      assert.equal(x.ext, 3, 'l\'elenco del telefono si aggiorna quando il logo è su')
    }))
    await acheck('logo dal telefono: percorsi, file che non c\'è, video o rotto rifiutati con un messaggio', () => wall(async ({ x, r, list, send }) => {
      for (const bad of ['../logo.png', '/lib/logo.png', 'altro.png', 'clip.mp4']) await send('overlayLibrary', bad)
      assert.deepEqual([list.length, x.read.length, r.toasts.length, new Set(r.toasts).size], [0, 0, 4, 1])
      x.lib.push({ name: 'rotto.png', path: '/lib/rotto.png' })
      for (let i = 0; i < 2; i++) await send('overlayLibrary', 'rotto.png')
      assert.deepEqual(r.toasts.slice(4), Array(2).fill('Non riesco a caricare rotto.png'), 'un errore non blocca il nome')
    }))
    await acheck('lo stesso logo due volte mentre si carica: ne arriva uno', () => wall(async ({ x, r, list, send }) => {
      let go; x.hold = new Promise(r => { go = r })
      await send('overlayLibrary', 'logo.png'); await send('overlayLibrary', 'logo.png')
      go(); await tick(); await tick()
      assert.deepEqual([list.length, r.toasts.length], [1, 1])
      await send('overlayLibrary', 'logo.png')
      assert.equal(list.length, 2, 'finito il primo se ne può mettere un altro')
    }))
    await acheck('al massimo sei dal telefono, contando quelli in arrivo; tolto uno c\'è posto; quelli della console non contano', () => wall(async ({ x, r, list, send }) => {
      list.push({ id: 'a mano' })
      for (let i = 0; i < 5; i++) await send('overlayText', { text: 'S' + i })
      let go; x.hold = new Promise(r => { go = r })
      await send('overlayLibrary', 'logo.png'); await send('overlayText', { text: 'settima' })
      assert.equal(list.length, 6)
      go(); await tick(); await tick()
      await send('overlayText', { text: 'settima' })
      assert.equal(list.length, 7)
      assert.match(r.toasts.at(-1), /al massimo 6/)
      await send('overlayRemove', list[1].id); await send('overlayText', { text: 'ora sì' })
      assert.equal(list.at(-1).name, 'ora sì')
    }))
    await acheck('TOGLI: solo overlay che ci sono, mai una grafica della scaletta', () => wall(async ({ r, list, send }) => {
      list.push({ id: 'seq:1' }, { id: 'mio' })
      await send('overlayRemove', 'seq:1'); await send('overlayRemove', 'boh')
      assert.deepEqual([list.length, r.toasts], [2, []])
      await send('overlayRemove', 'mio')
      assert.deepEqual([list.map(o => o.id), r.toasts], [['seq:1'], ['Tolto · telefono']])
    }))
    await acheck('elenco per il telefono: solo immagini e GIF, 40 al massimo, riletto solo quando la libreria cambia', () => wall(async ({ x, mod }) => {
      assert.deepEqual(mod.phoneLibrary(), [])
      await tick()
      for (let i = 0; i < 5; i++) assert.deepEqual(mod.phoneLibrary(), ['logo.png', 'giro.gif'])
      assert.equal(x.lists, 1)
      for (let i = 0; i < 60; i++) x.lib.push({ name: `n${i}.png`, path: '/lib/n' })
      x.changed(); x.changed(); mod.phoneLibrary(); await tick()
      assert.deepEqual([mod.phoneLibrary().length, x.lists], [40, 2])
    }))
  }
  check('testo sul muro: carta larga 4096 px al massimo, e dal telefono dentro il 90% dello schermo; uno corto non cambia', () => {
    const eng = readFileSync(join(REPO, 'src/engine/Engine.ts'), 'utf8')
    const a = eng.indexOf('  addTextOverlay('), b = eng.indexOf('\n  }\n', a)
    assert.ok(a > 0 && b > a, 'addTextOverlay non trovata in Engine.ts')
    const Host = new Function('document', 'window', `${transformSync(`class H {${eng.slice(a, b)}\n  }}`, { loader: 'ts' }).code}; return H`)({
      createElement: () => { const c = { getContext: () => ctx }, ctx = { measureText: t => ({ width: t.length * 70 }), scale() {}, fillText() {}, getImageData: (_x, _y, w, h) => ({ w, h }) }; return c },
    }, {})
    const write = (text, opts, res = [1920, 1080], gpu = 16384, init) => {
      const h = Object.assign(new Host(), { renderer: { capabilities: { maxTextureSize: gpu } }, resolution: { x: res[0], y: res[1] }, overlays: [], remote: true, pictureTexture: p => ({ ...p }) })
      const o = h.addTextOverlay(text, opts, undefined, init)
      return { px: [o._texture.w, o._texture.h], aspect: o._aspect, scale: o.scale, wide: o.scale * o._aspect / (res[0] / res[1]), source: o.source }
    }
    const short = write('Ago')
    assert.deepEqual([short.px, short.scale], [[270, 168], 0.3])
    assert.deepEqual(write('Ago', { maxWidth: 0.9 }), short, 'corto dal telefono: come dalla console')
    const long = write('x'.repeat(60), { maxWidth: 0.9 })
    assert.equal(long.px[0], 4096)
    assert.ok(Math.abs(long.px[0] / long.px[1] / long.aspect - 1) < 0.02)
    assert.ok(Math.abs(long.wide - 0.9) < 1e-9, 'largo ' + long.wide)
    assert.ok(Math.abs(write('Buonasera a tutti', { maxWidth: 0.9 }, [1080, 1920]).wide - 0.9) < 1e-9, 'schermo in verticale')
    assert.equal(write('x'.repeat(60)).scale, 0.3, 'dalla console la scala resta quella')
    assert.equal(write('x'.repeat(60), undefined, undefined, 2048).px[0], 2048)
    assert.equal(write('Ago', undefined, undefined, undefined, { scale: 1.2 }).scale, 1.2)
    assert.ok(!('maxWidth' in long.source), 'alle uscite va la scala, non il limite')
  })
  check('pagina: INVIA vuole due tocchi, il campo si svuota solo a comando arrivato; etichetta «BLACK + logo»', () => {
    const page = readFileSync(join(REPO, 'src/main/remote-page.html'), 'utf8')
    const cut = name => new RegExp(`^function ${name}\\((.*}|[\\s\\S]*?\\n})$`, 'm').exec(page)[0]
    const on = {}, sent = []
    let ok = false
    const node = k => ({ value: '', textContent: 'INVIA', classList: { add() {}, remove() {} }, addEventListener: (t, fn) => { on[k + t] = fn } })
    const inp = node('campo '), btn = node('')
    const { wireSign, blackText } = new Function('cmd', 'num', 'setTimeout', `${['arm', 'wireSign', 'blackText'].map(cut).join('\n')}\nreturn { wireSign, blackText }`)(
      c => { sent.push(c); return { then: f => f(ok) } }, (v, d) => typeof v === 'number' ? v : d, noop)
    wireSign(inp, btn)
    inp.value = '  '; on['campo input'](); assert.equal(btn.disabled, true)
    inp.value = ' Ago '; on['campo input'](); assert.equal(btn.disabled, false)
    on.click(); assert.deepEqual([sent.length, btn.textContent], [0, 'IN ONDA?'])
    on.click(); assert.deepEqual([sent, inp.value], [[{ type: 'overlayText', value: { text: 'Ago' } }], ' Ago '])
    ok = true; on.click(); on.click()
    assert.deepEqual([sent.length, inp.value, btn.disabled], [2, '', true])
    assert.equal(blackText({ brightness: 1 }, { overBlack: true }), 'BLACK + logo')
    for (const [e, x] of [[{ brightness: 0 }, { overBlack: true }], [{ brightness: 1 }, { overBlack: false }], [{}, null]]) assert.equal(blackText(e, x), 'BLACK')
  })
  check('look su uno slot vuoto tenuto: quello che cambia intanto resta', () => {
    const r = rig()
    r.dispatch({ type: 'look', value: 9, hold: 'look:9' })
    r.s.look = 'cambiato a mano'
    r.dispatch({ type: 'release', value: 'look:9', heldMs: 400 })
    assert.equal(r.s.look, 'cambiato a mano')
  })
  check("Auto VJ da un pad: il ritorno e' lo stato di prima, non l'inverso di adesso", () => {
    const r = rig()
    const back = r.dispatch({ type: 'autovj', value: '__toggle__' })
    assert.equal(r.s.vj, false); back()
    assert.deepEqual([r.s.vj, r.s.held], [true, true])
    r.s.vj = false
    const off = r.dispatch({ type: 'autovj', value: '__toggle__' })
    assert.equal(r.s.vj, true)
    r.dispatch({ type: 'look', value: 1 })   // switches it off
    off()
    assert.equal(r.s.vj, false)
  })
  check('il rilascio di sicurezza (telefono spento a meta\') trova la stessa chiave', () => {
    const now = performance.now.bind(performance)
    for (const [type, value, hold] of HOLDS) {
      const r = rig(), before = r.snap()
      r.dispatch({ type, value, hold, session: 's1' })
      performance.now = () => now() + 60_000
      try { r.advance(60_000) } finally { performance.now = now }
      assert.equal(r.snap(), before, type)
    }
  })
  // performance.now follows the bench's clock: momentary measures the hold on it
  const held = (steps) => {
    const real = performance.now, r = rig({ pushPhoneExt: () => { r.ext = (r.ext ?? 0) + 1 } })
    let t = 0
    performance.now = () => t
    r.wait = s => { t += s * 1000; r.advance(s * 1000) }
    r.black = () => r.dispatch({ type: 'blackout', value: true, hold: 'blackout', session: 's1', source: 'telefono' })
    r.alive = (session = 's1') => r.dispatch({ type: 'holdAlive', value: 'blackout', session, source: 'telefono' })
    try { momentary.clear(); steps(r) } finally { performance.now = real; momentary.clear() }
  }
  check('BLACK tenuto oltre un minuto con il telefono vivo: resta nero, e torna al rilascio', () => held(r => {
    r.black()
    const said = r.toasts.length, ext = r.ext
    for (let i = 0; i < 3; i++) { r.wait(20); r.alive() }
    r.wait(10)
    assert.equal(r.s.blackout, true)
    assert.deepEqual([r.toasts.length, r.ext], [said, ext], 'il rinnovo non avvisa e non aggiorna i telefoni')
    r.dispatch({ type: 'release', value: 'blackout', heldMs: 70_000, session: 's1' })
    assert.equal(r.s.blackout, false)
  }))
  check('BLACK senza rinnovo, o rinnovato da un altro telefono: dopo un minuto torna l\'immagine', () => {
    for (const session of [null, 's2']) held(r => {
      r.black()
      r.wait(40); if (session) r.alive(session)
      assert.equal(r.s.blackout, true)
      r.wait(20)
      assert.equal(r.s.blackout, false)
    })
  })
  check('dopo un PANIC il rinnovo non riporta il nero e non arma niente', () => held(r => {
    r.black()
    momentary.clear(); r.engine.setBlackout(false)
    const before = r.snap(), n = r.timers.length
    r.alive()
    assert.deepEqual([r.snap(), r.timers.length], [before, n])
  }))
  check('rinnovo con un valore che non e\' un nome: scartato', () => {
    assert.equal(S('holdAlive', 'blackout').value, 'blackout')
    for (const v of [undefined, 1, '', {}, 'x'.repeat(65)]) assert.equal(S('holdAlive', v), null)
  })
  check('pagina: il dito fermo rinnova ogni 20 s, un tocco no, e rilascio o annullamento fermano', () => {
    const page = readFileSync(join(REPO, 'src/main/remote-page.html'), 'utf8')
    const a = page.indexOf('const HOLD_ARM_MS'), b = page.indexOf('// Two taps for a destructive button', a)
    assert.ok(a > 0 && b > a, 'holdBtn non trovata in remote-page.html')
    for (const end of ['pointerup', 'pointercancel', 'nascosta', 'tocco']) {
      const on = {}, sent = [], ticks = new Map(), waits = new Map()
      let id = 0
      const make = new Function('send', 'cmd', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', `${page.slice(a, b)}; return { holdBtn, activeHolds }`)
      const { holdBtn, activeHolds } = make(c => { sent.push(c) }, () => Promise.resolve(true),
        (fn, ms) => { ticks.set(++id, [fn, ms]); return id }, i => ticks.delete(i), fn => { waits.set(++id, fn); return id }, i => waits.delete(i))
      holdBtn({ addEventListener: (t, fn) => { on[t] = fn } }, () => ({ type: 'blackout' }), 'blackout')
      on.pointerdown({ preventDefault() {} })
      assert.equal(ticks.size, 0)
      if (end === 'tocco') { on.pointerup(); assert.equal(ticks.size, 0); continue }
      for (const fn of waits.values()) fn()
      const [[tick, ms]] = ticks.values()
      tick()
      assert.deepEqual([ms, sent], [20_000, [{ type: 'holdAlive', value: 'blackout' }]])
      end === 'nascosta' ? [...activeHolds].forEach(c => c()) : on[end]()
      assert.equal(ticks.size, 0, end)
    }
  })
}

// ---- what the phone is allowed to read of the engine snapshot ----
const { build } = await import('esbuild')
const rsBundle = join(out, 'remote-server.cjs')
await build({
  entryPoints: [join(REPO, 'src/main/remote-server.ts')], bundle: true, format: 'cjs', platform: 'node',
  outfile: rsBundle, logLevel: 'silent',
  plugins: [{ name: 'no-electron', setup(b) {
    // Vite's ?raw (the phone page): the file's text
    b.onResolve({ filter: /\?raw$/ }, a => ({ path: join(a.resolveDir, a.path.slice(0, -4)), namespace: 'raw' }))
    b.onLoad({ filter: /.*/, namespace: 'raw' }, a => ({ contents: readFileSync(a.path, 'utf8'), loader: 'text' }))
    b.onResolve({ filter: /^electron$/ }, () => ({ path: 'electron', namespace: 'stub' }))
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'module.exports = {}' }))
  } }],
})
const { phoneState } = createRequire(import.meta.url)(rsBundle)

check('stato per il telefono: nessun percorso locale, nessun sorgente shader, niente immagini', () => {
  const raw = {
    activeEffect: 'plasma', brightness: 0.8,
    customShader: 'void main(){ /* /Users/dj/segreto */ }',
    customImages: { a: 'data:image/png;base64,AAAA' }, customImageInputs: ['a'], customImagePaths: { a: '/Users/dj/Pictures/a.png' },
    keystone: [0, 0, 1, 0, 1, 1, 0, 1],
    meshModel: { name: 'logo.glb', path: '/Users/dj/Modelli/logo.glb' },
    imgbeatImages: [{ name: 'x.png', path: '/Users/dj/Pictures/x.png' }],
    videoDeck: { enabled: true, clip: 1, barsPerClip: 4, clipStartBeat: 12, clips: [
      { path: '/Users/dj/Video/intro.mp4', name: 'intro.mp4', bpm: 126 },
      { path: '/Users/dj/Video/seq', name: 'seq', bpm: 120, frames: ['/Users/dj/Video/seq/0001.png'], fps: 25 },
    ] },
  }
  const frozen = JSON.stringify(raw)
  const st = phoneState(raw)
  assert.ok(!JSON.stringify(st).includes('/Users/'), JSON.stringify(st))
  assert.strictEqual(st.customShader, true)
  assert.deepEqual(st.videoDeck, { enabled: true, clip: 1, barsPerClip: 4, clipStartBeat: 12, clips: [{ name: 'intro.mp4' }, { name: 'seq' }] })
  for (const k of ['customImages', 'customImageInputs', 'customImagePaths', 'keystone', 'meshModel', 'imgbeatImages']) assert.ok(!(k in st), k)
  assert.equal(st.activeEffect, 'plasma')
  assert.equal(st.brightness, 0.8)
  assert.equal(JSON.stringify(raw), frozen, 'lo snapshot del motore non viene toccato: e\' quello che va alle uscite')
})
check('stato per il telefono: porta la clip dell\'Auto VJ', () => assert.deepEqual(phoneState({ activeEffect: 'plasma', clipShow: { on: true } }).clipShow, { on: true }))
check('stato per il telefono: solo i parametri dell\'effetto in onda e dello shader custom', () => {
  const ep = { plasma: { a: { value: 1 } }, tunnel: { b: { value: 2 } }, __custom__: { c: { value: 3 } } }
  const st = phoneState({ activeEffect: 'plasma', effectParams: ep })
  assert.deepEqual(Object.keys(st.effectParams).sort(), ['__custom__', 'plasma'])
  assert.equal(Object.keys(ep).length, 3, 'lo snapshot del motore non viene toccato')
  assert.deepEqual(phoneState({ activeEffect: 'constructor', effectParams: {} }).effectParams, {})
})
check('stato per il telefono: senza shader resta false, deck sporco o assente non rompe', () => {
  assert.strictEqual(phoneState({ customShader: null }).customShader, false)
  assert.ok(!('customShader' in phoneState({ activeEffect: 'x' })))
  assert.deepEqual(phoneState({ videoDeck: { enabled: false, clips: 'no' } }).videoDeck, { enabled: false, clips: [] })
  assert.deepEqual(phoneState({ videoDeck: { clips: [null, { path: '/a' }] } }).videoDeck.clips, [{ name: '' }, { name: '' }])
  assert.equal(phoneState(null), null)
})

// ---- the page itself: a syntax error in it is a blank phone at the gig ----
// src/main/remote-page.html is served as is (imported ?raw), so its text is what the phone gets.
check('pagina del telefono: lo <script> passa node --check', () => {
  const page = readFileSync(join(REPO, 'src/main/remote-page.html'), 'utf8')
  const scripts = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(x => x[1])
  assert.equal(scripts.length, 1)
  const f = join(out, 'page.js')
  writeFileSync(f, scripts[0])
  try { execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }) }
  catch (e) { throw new Error(String(e.stderr || e.message).split('\n').slice(0, 5).join(' | ')) }
})

rmSync(out, { recursive: true, force: true })
if (failed) { console.log(`\n${failed} fallite`); process.exit(1) }
console.log('\ncheck-phone: tutto ok')

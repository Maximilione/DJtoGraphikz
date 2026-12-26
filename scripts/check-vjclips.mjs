#!/usr/bin/env node
/**
 * When the Auto VJ shows the user's clips: the rule alone (src/renderer/vjClips.ts),
 * no engine. One clip from the pause to the drop, one scene in four, and quiet
 * as soon as a hand touches the deck.
 *
 *     node scripts/check-vjclips.mjs
 */
import { build, transform } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import assert from 'node:assert/strict'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const load = async file => {
  const out = await build({ entryPoints: [join(REPO, file)], bundle: true, format: 'esm', write: false, platform: 'neutral' })
  return import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))
}
const { VjClips } = await load('src/renderer/vjClips.ts')
const { AutoVJ } = await load('src/engine/AutoVJ.ts')

let checks = 0
const check = (name, fn) => { fn(); checks++; console.log('  ok', name) }

/** The rule with a deck that moves as the engine's does */
const rig = (mode, paths = ['a', 'b', 'c']) => {
  const r = new VjClips(), deck = { paths, clip: 0 }
  r.setMode(mode)
  const did = m => { if (m?.on) deck.clip = m.clip; return m && (m.on ? `${paths[m.clip]} ${m.seconds}` : `via ${m.seconds}`) }
  return {
    r, free: true,
    ph(p) { return did(r.phase(p, this.free ? deck : null)) },
    sc(p, s = 0.5) { return did(r.scene(p, s, this.free ? deck : null)) },
    did,
  }
}

check('di fabbrica: mai', () => {
  const t = rig('off')
  for (const p of ['break', 'build', 'peak', 'groove']) { assert.equal(t.ph(p), null); for (let i = 0; i < 9; i++) assert.equal(t.sc(p), null) }
})
check('nelle pause: una sola clip per pausa e salita, via con un taglio sul drop', () => {
  const t = rig('break')
  assert.equal(t.ph('break'), 'a 2.5')
  assert.deepEqual([t.sc('break', 2.5), t.ph('build'), t.sc('build'), t.ph('break'), t.ph('build')], [null, null, null, null, null])
  assert.equal(t.ph('peak'), 'via 0')
  assert.deepEqual([t.sc('peak', 0), t.ph('groove'), t.ph('peak'), t.ph('groove')], [null, null, null, null])
  assert.equal(t.ph('break'), 'b 2.5', 'la pausa dopo: la clip seguente')
  assert.equal(t.ph('groove'), 'via 2.5', 'senza drop: via piano')
  t.ph('break'); t.ph('groove')
  assert.equal(t.ph('break'), 'a 2.5', 'finito il giro si ricomincia')
})
check('pausa lunga (Ambient): ogni 4 scene un\'altra clip, con una scena senza in mezzo; se e\' una sola resta', () => {
  const long = (t, n) => { t.ph('break'); return Array.from({ length: n }, () => t.sc('break', 2.5)) }
  assert.deepEqual(long(rig('break'), 13), [null, null, null, 'via 2.5', 'b 2.5', null, null, 'via 2.5', 'c 2.5', null, null, 'via 2.5', 'a 2.5'])
  assert.deepEqual(long(rig('break', ['a']), 12), Array(12).fill(null))
  const bad = rig('break'); bad.r.failed('b'); bad.r.failed('c')
  assert.deepEqual(long(bad, 9), Array(9).fill(null), 'le altre illeggibili: resta l\'unica buona')
  const hand = rig('break'); hand.ph('break'); hand.r.hand()
  assert.deepEqual(Array.from({ length: 9 }, () => hand.sc('break')), Array(9).fill(null), 'la mano vince anche nella pausa lunga')
})
check('ogni 4 scene: dura una scena, mai in salita, e il drop la toglie subito', () => {
  const t = rig('scenes')
  const go = n => Array.from({ length: n }, () => t.sc('groove'))
  assert.deepEqual(go(9), [null, null, null, 'a 0.5', 'via 0.5', null, null, 'b 0.5', 'via 0.5'])
  t.sc('groove'); t.sc('groove')
  assert.equal(t.ph('build'), null)
  assert.equal(t.sc('build'), null, 'clip in salita')
  assert.equal(t.ph('peak'), null)
  assert.equal(t.sc('peak', 0), null, 'clip sul drop')
  assert.equal(t.sc('peak'), 'c 0.5', 'saltata la salita, viene con la scena dopo')
  assert.equal(t.ph('groove'), null)
  go(4); t.sc('groove')
  assert.equal(t.ph('break'), null)
  t.sc('break', 2.5); t.sc('break'); assert.equal(t.sc('break'), 'b 0.5')
  assert.equal(t.ph('build'), 'via 1')
  const d = rig('scenes'); d.ph('break')
  for (let i = 0; i < 4; i++) d.sc('break')
  assert.equal(d.ph('peak'), 'via 0')
})
check('clip illeggibile: via subito, e non torna; tutte illeggibili: niente', () => {
  const t = rig('break')
  t.ph('break')
  assert.equal(t.did(t.r.failed('c')), null, 'un\'altra clip non tocca quella in onda')
  assert.equal(t.did(t.r.failed('a')), 'via 0')
  assert.equal(t.ph('peak'), null)
  const seen = []
  for (let i = 0; i < 4; i++) { t.ph('groove'); seen.push(t.ph('break')) }
  assert.deepEqual(seen, Array(4).fill('b 2.5'))
  t.r.failed('b'); t.ph('groove')
  assert.equal(t.ph('break'), null)
  assert.equal(rig('break', []).ph('break'), null)
})
check('la mano vince: silenzio fino alla fase dopo, e niente comandi in ritardo', () => {
  const t = rig('break')
  t.ph('break'); t.r.hand()
  assert.deepEqual([t.ph('build'), t.ph('break'), t.ph('peak')], [null, null, null])
  t.ph('groove'); assert.equal(t.ph('break'), 'b 2.5')
  const s = rig('scenes')
  for (let i = 0; i < 4; i++) s.sc('groove')
  s.r.hand()
  for (let i = 0; i < 9; i++) assert.equal(s.sc('groove'), null)
  s.ph('peak'); assert.equal(s.sc('peak'), 'b 0.5')
})
check('spento, fermo o deck occupato a meta\' clip', () => {
  const t = rig('break')
  t.ph('break')
  assert.equal(t.did(t.r.stop()), 'via 1')
  assert.equal(t.did(t.r.stop()), null)
  t.ph('groove'); t.ph('break')
  assert.equal(t.did(t.r.stop(0.8)), 'via 0.8', 'Auto VJ spento: la durata delle transizioni')
  t.free = false
  assert.deepEqual([t.ph('peak'), t.ph('groove'), t.ph('break'), t.ph('groove')], [null, null, null, null])
  t.free = true
  assert.equal(t.ph('break'), 'c 2.5')
  assert.equal(t.did(t.r.setMode('off')), 'via 1')
  assert.equal(t.did(t.r.setMode('off')), null)
})
// App's own wiring over the real Auto VJ and a fake engine, with App's rule for
// the projector: the first state at once, the rest 33 ms later
const app = readFileSync(join(REPO, 'src/renderer/App.tsx'), 'utf8')
const cut = (from, to) => { const a = app.indexOf(from), b = app.indexOf(to, a); assert.ok(a > 0 && b > a, `non trovato in App.tsx: ${from}`); return app.slice(a, b) }
const wiring = (await transform(`function wire(vj, vjClips, eng, applyScene, frame) {
  const runClip = m => { if (m) eng.setClipShow(m.on, m.seconds, m.clip) }
  const setVjStatus = () => {}, setIntensity = () => {}, sceneLabel = () => '', reelRef = {}, getVjPrefs = () => ({})
  ${cut('const clipDeck = ()', '// Idle on silence')}
  return ({ beat, energy, bass, barPhase, bassRaw, energyRaw, key }) => { ${cut('eng.batch(() => vj.update(', 'eng.notePhase')} }
}`, { loader: 'ts' })).code
const wire = new Function(`${wiring}; return wire`)()

for (const accepted of [true, false]) check(accepted ? 'drop: al proiettore la clip esce nello stesso stato della scena nuova' : 'drop senza scene accettate: la clip esce lo stesso, in un colpo solo', () => {
  const clock = performance.now; performance.now = () => now   // App lets the Auto VJ read the clock
  let now = 0, last = -1e9, timer = -1, depth = 0, dirty = false
  const st = { fx: '-', clip: false, int: 0 }, sent = [], vj = new AutoVJ(), clips = new VjClips()
  const send = () => { timer = -1; last = now; sent.push({ ...st, t: now }) }
  const emit = () => { if (depth) { dirty = true; return } const w = 33 - (now - last); if (w <= 0) send(); else if (timer < 0) timer = now + w }
  const eng = {
    batch(fn) { depth++; try { fn() } finally { if (!--depth && dirty) { dirty = false; emit() } } },
    setClipShow(on) { st.clip = on; emit() }, setIntensity(v) { st.int = v; emit() },
    setCamera: emit, setColors: emit, setActivePosts: emit,
    getBlendMode: () => 'mix', getCrossfade: () => 0, getVideoDeck: () => ({ clips: [{ path: 'a' }, { path: 'b' }], clip: 0 }),
  }
  clips.setMode('break')
  const frame = wire(vj, clips, eng, (e, sc, c) => { if (c.seconds === 0 && !accepted) return false; st.fx = sc.effect; e.setIntensity(st.int); return true })
  vj.setGenre('hard-tekno'); vj.setEnabled(true)
  for (let i = 0; i < 60 * 50; i++) {
    now += 1000 / 60
    if (timer >= 0 && now >= timer) send()
    const s = now / 1000, kick = s < 20 || s > 45, ph = (s * 2.2) % 1
    frame({ bassRaw: kick ? Math.max(0, 1 - ph * 3) : 0.02, energyRaw: kick ? 0.5 : 0.2, beat: kick && ph < 0.04, barPhase: (s * 0.55) % 1 })
  }
  performance.now = clock
  const at = sent.findIndex((x, i) => i && sent[i - 1].clip && !x.clip)
  assert.ok(at > 0 && sent[at].t > 45000, 'la clip non e\' andata in onda o non e\' uscita sul drop')
  assert.equal(sent[at].int, vj.getDrive('peak').intensity, 'intensita\' ancora della pausa')
  assert.equal(sent[at].fx !== sent[at - 1].fx, accepted, `clip spenta su ${sent[at].fx}, prima ${sent[at - 1].fx}`)
})
// the promise is made in App: every way of stopping the Auto VJ goes through these
check('in App: spegnimento, fermo, mano e clip illeggibile arrivano alla regola', () => {
  for (const s of ['if (!on) runClip(vjClips.stop(eng?.getTransitionDuration()))', 'if (held) runClip(vjClips.stop())', 'eng.onDeckHand = () => vjClips.hand()', 'runClip(vjClips.failed(path))', 'setClipOn(!!s.clipShow?.on)', 'transition, clipShow, ...persist'])
    assert.ok(app.includes(s), s)
})

console.log(`\n${checks} controlli passati`)

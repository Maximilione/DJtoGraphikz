#!/usr/bin/env node
/**
 * When the Auto VJ shows the user's clips: the rule alone (src/renderer/vjClips.ts),
 * no engine. One clip from the pause to the drop, one scene in four, and quiet
 * as soon as a hand touches the deck.
 *
 *     node scripts/check-vjclips.mjs
 */
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import assert from 'node:assert/strict'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const out = await build({ entryPoints: [join(REPO, 'src/renderer/vjClips.ts')], bundle: true, format: 'esm', write: false, platform: 'neutral' })
const { VjClips } = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))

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
  t.free = false
  assert.deepEqual([t.ph('peak'), t.ph('groove'), t.ph('break'), t.ph('groove')], [null, null, null, null])
  t.free = true
  assert.equal(t.ph('break'), 'b 2.5')
  assert.equal(t.did(t.r.setMode('off')), 'via 1')
  assert.equal(t.did(t.r.setMode('off')), null)
})
// the promise is made in App: every way of stopping the Auto VJ goes through these
check('in App: spegnimento, fermo, mano e clip illeggibile arrivano alla regola', () => {
  const app = readFileSync(join(REPO, 'src/renderer/App.tsx'), 'utf8')
  for (const s of ['if (!on) runClip(vjClips.stop())', 'if (held) runClip(vjClips.stop())', 'eng.onDeckHand = () => vjClips.hand()', 'runClip(vjClips.failed(path))', 'setClipOn(!!s.clipShow?.on)', 'transition, clipShow, ...persist'])
    assert.ok(app.includes(s), s)
})

console.log(`\n${checks} controlli passati`)

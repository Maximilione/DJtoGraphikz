#!/usr/bin/env node
/**
 * Reel automatico: due recorder sfalsati, in ogni istante c'e' uno spezzone
 * autonomo fra 15 e 30 s; il drop salvato con ritardo contiene la salita e il
 * colpo; il ritaglio e' 9:16 centrato.
 *
 *     node scripts/check-reel.mjs
 */
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import assert from 'node:assert/strict'

process.env.TZ = 'Europe/Rome'   // con il runner in UTC, un nome in UTC passerebbe
const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const load = async f => {
  const out = await build({ entryPoints: [join(REPO, f)], bundle: true, format: 'esm', write: false, platform: 'neutral' })
  return import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))
}
const { ReelBuffer, LAP_MS, STAGGER_MS, CHUNK_MS, DROP_DELAY_MS, cropRect, reelFileName, loadReelSettings, saveReelSettings, REEL_KEY } = await load('src/renderer/reel.ts')

let checks = 0
const check = (name, fn) => { fn(); checks++; console.log('  ok', name) }

/** simula l'host: tick a 1 s, un recorder nuovo per giro, un chunk (= il suo istante) al secondo */
function simulate(untilMs, onTick) {
  const buf = new ReelBuffer()
  const live = [null, null]
  for (let t = 0; t <= untilMs; t += CHUNK_MS) {
    for (const slot of buf.due(t)) live[slot] = buf.started(slot, t)
    for (const lap of live) if (lap && t > lap.startedAt) lap.chunks.push(t)
    onTick?.(buf, t)
  }
  return buf
}

check('i due recorder partono a 0 e a mezzo giro, e ripartono ogni giro', () => {
  const starts = [[], []]
  const buf = new ReelBuffer()
  for (let t = 0; t <= 4 * LAP_MS; t += CHUNK_MS) for (const s of buf.due(t)) { buf.started(s, t); starts[s].push(t) }
  assert.deepEqual(starts[0], [0, LAP_MS, 2 * LAP_MS, 3 * LAP_MS, 4 * LAP_MS])
  assert.deepEqual(starts[1], [STAGGER_MS, STAGGER_MS + LAP_MS, STAGGER_MS + 2 * LAP_MS, STAGGER_MS + 3 * LAP_MS])
})

check('a regime il meglio salvabile e\' sempre fra 15 e 30 s, con i chunk giusti', () => {
  let worst = Infinity, bestSeen = 0
  simulate(5 * LAP_MS, (buf, t) => {
    const b = buf.best(t)
    if (t < STAGGER_MS) return // riscaldamento: meno di mezzo giro, va bene cosi'
    assert.ok(b, `niente da salvare a ${t}`)
    assert.ok(b.seconds >= STAGGER_MS / 1000 - 1e-9 && b.seconds <= LAP_MS / 1000, `a ${t} ms salvabili ${b.seconds} s`)
    // i chunk sono quelli dell'ultimo tratto, contigui e che finiscono adesso
    assert.equal(b.chunks[b.chunks.length - 1], t)
    assert.equal(b.chunks.length, Math.round(b.seconds))
    worst = Math.min(worst, b.seconds); bestSeen = Math.max(bestSeen, b.seconds)
  })
  assert.equal(worst, STAGGER_MS / 1000)
  assert.equal(bestSeen, LAP_MS / 1000 - CHUNK_MS / 1000) // al tick del giro riparte prima di salvare: [15, 30)
})

check('prima del primo chunk non c\'e\' nulla, dopo si salva anche a freddo', () => {
  const buf = new ReelBuffer()
  for (const s of buf.due(0)) buf.started(s, 0)
  assert.equal(buf.best(0), null)
  buf.laps[0].chunks.push(1000)
  assert.equal(buf.best(1000).seconds, 1)
})

check('il chunk tardivo del giro vecchio non entra nel giro nuovo', () => {
  const buf = new ReelBuffer()
  const old = buf.started(0, 0)
  const fresh = buf.started(0, LAP_MS)
  old.chunks.push('coda')
  assert.deepEqual(fresh.chunks, [])
})

check('salvato DROP_DELAY dopo il drop, il reel contiene sempre il drop', () => {
  for (let drop = STAGGER_MS; drop <= 3 * LAP_MS; drop += 1000) {
    const t = drop + DROP_DELAY_MS
    const buf = simulate(t)
    const b = buf.best(t)
    assert.ok(b.chunks[0] <= drop, `drop a ${drop}: la clip parte a ${b.chunks[0]}`)
    assert.ok(drop - b.chunks[0] >= STAGGER_MS - DROP_DELAY_MS - CHUNK_MS, `drop a ${drop}: solo ${drop - b.chunks[0]} ms di salita`)
  }
})

check('ritaglio 9:16 centrato su 16:9, 9:16 e 4:3', () => {
  assert.deepEqual(cropRect(1920, 1080), [(1920 - 607.5) / 2, 0, 607.5, 1080])
  assert.deepEqual(cropRect(1080, 1920), [0, 0, 1080, 1920])
  const [sx, sy, sw, sh] = cropRect(1600, 1200)
  assert.equal(sh, 1200); assert.equal(sy, 0)
  assert.ok(Math.abs(sw / sh - 9 / 16) < 1e-9); assert.equal(sx, (1600 - sw) / 2)
  // una sorgente piu' stretta di 9:16 si ritaglia in altezza
  const [, y, w, h] = cropRect(400, 1200)
  assert.equal(w, 400); assert.ok(Math.abs(h - 400 * 16 / 9) < 1e-9); assert.ok(y > 0)
})

check('nome file con data e ora, senza caratteri vietati', () => {
  // l'ora e' quella dell'orologio di chi salva, anche dopo mezzanotte e con un fuso
  const name = reelFileName(new Date(2026, 9, 2, 0, 15, 30, 123), 'webm')
  assert.equal(name, 'djtographikz-reel-2026-10-02T00-15-30-123.webm')
  assert.equal(reelFileName(new Date(2026, 9, 2, 0, 15, 30, 123), 'mp4'), 'djtographikz-reel-2026-10-02T00-15-30-123.mp4')
  assert.ok(!/[:/\\]/.test(name))
})

check('impostazioni: la musica e\' accesa anche per chi le aveva salvate prima, spenta resta spenta', () => {
  const store = new Map()
  globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }
  assert.equal(loadReelSettings().audio, true)
  store.set(REEL_KEY, JSON.stringify({ enabled: true, height: 1920, onDrop: true }))
  assert.deepEqual(loadReelSettings(), { enabled: true, height: 1920, onDrop: true, audio: true })
  store.set(REEL_KEY, JSON.stringify({ enabled: true, audio: 'no' }))
  assert.equal(loadReelSettings().audio, true, 'valore rotto')
  saveReelSettings({ ...loadReelSettings(), audio: false })
  assert.equal(loadReelSettings().audio, false)
})

const { pickRecordType, withRecordType, dropMp4, recordExt, mp4Size } = await load('src/renderer/recording.ts')
const MP4_AV = 'video/mp4;codecs=avc1.64002A,mp4a.40.2', MP4_V = 'video/mp4;codecs=avc1.64002A'
const VP9_AV = 'video/webm;codecs=vp9,opus', VP9_V = 'video/webm;codecs=vp9', PLAIN = 'video/webm'

check('formato: MP4 se c\'e\', poi WebM vp9, poi WebM; mai opus in un MP4, mai un audio promesso che non c\'e\'', () => {
  const all = [MP4_AV, MP4_V, VP9_AV, VP9_V, PLAIN]
  for (let bits = 0; bits < 2 ** all.length; bits++) {
    const has = t => (bits >> all.indexOf(t)) & 1
    for (const audio of [true, false]) {
      const [mp4, vp9] = audio ? [MP4_AV, VP9_AV] : [MP4_V, VP9_V]
      const type = pickRecordType(t => !!has(t), audio)
      assert.equal(type, has(mp4) ? mp4 : has(vp9) ? vp9 : PLAIN)
      assert.equal(recordExt(type), type === mp4 ? 'mp4' : 'webm')
    }
  }
})

check('MP4 che fallisce: una prova in WebM, e WebM per il resto della sessione', () => {
  globalThis.MediaRecorder = { isTypeSupported: () => true }
  const warn = console.warn; console.warn = () => {}
  try {
    const asked = []
    const go = type => { asked.push(type); if (recordExt(type) === 'mp4') throw new Error('no'); return type }
    assert.throws(() => withRecordType(true, type => { asked.push(type); throw new Error('mai') }), /mai/)
    assert.deepEqual(asked, [MP4_AV, VP9_AV], 'due prove, non un giro infinito')
    assert.equal(withRecordType(true, go), VP9_AV)
    assert.equal(withRecordType(false, go), VP9_V)
    assert.equal(asked.length, 4, 'MP4 non si richiede piu\'')
    assert.equal(dropMp4(MP4_AV), true, 'anche il secondo registratore del reel riparte'); assert.equal(dropMp4(VP9_AV), false)
  } finally { console.warn = warn }
})

check('misura dell\'MP4: lati pari, al massimo 1080p, anche in verticale', () => {
  assert.deepEqual(mp4Size(1920, 1080), [1920, 1080])
  assert.deepEqual(mp4Size(3840, 2160), [1920, 1080])
  assert.deepEqual(mp4Size(1080, 1920), [1080, 1920])
  assert.deepEqual(mp4Size(3840, 720), [1920, 360])
  for (let w = 1; w < 4000; w += 37) for (const h of [1, 361, 777, 1081, 2000]) {
    const [W, H] = mp4Size(w, h)
    assert.ok(W >= 2 && H >= 2 && W % 2 === 0 && H % 2 === 0 && Math.max(W, H) <= 1920 && Math.min(W, H) <= 1080, `${w}x${h}: ${W}x${H}`)
  }
})

console.log(`\n${checks} controlli passati`)

#!/usr/bin/env node
/**
 * Image sequences: natural ordering, frame from time/beat, RAM window.
 * The pure part lives in src/shared/imageSequence.ts (no DOM), bundled here.
 *
 *   node scripts/check-sequenza.mjs      # exit 0 = all green
 */
import { execFileSync } from 'child_process'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import assert from 'assert'

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = mkdtempSync(join(tmpdir(), 'djg-sequenza-'))
const bundle = join(out, 'seq.cjs')
const bundleFmt = join(out, 'fmt.cjs')
for (const [src, dst] of [['imageSequence', bundle], ['mediaFormats', bundleFmt]]) {
  execFileSync('npx', ['esbuild', join(REPO, `src/shared/${src}.ts`),
    '--bundle', '--format=cjs', '--platform=node', `--outfile=${dst}`], { cwd: REPO, stdio: 'pipe' })
}
const s = await import('file://' + bundle)
const f = await import('file://' + bundleFmt)
const { sortNatural, frameAtTime, frameAtBeat, frameAtDeck, cacheCap, keepWindow, SEQ_MAX_CACHED } = s.default ?? s

// natural order: numbers compare as numbers, padding or not
assert.deepStrictEqual(
  sortNatural(['frame_10.png', 'frame_2.png', 'frame_001.png', 'frame_1.png']),
  ['frame_001.png', 'frame_1.png', 'frame_2.png', 'frame_10.png'])
assert.deepStrictEqual(sortNatural(['b2.png', 'a10.png', 'a9.png']), ['a9.png', 'a10.png', 'b2.png'])
assert.deepStrictEqual(sortNatural(['F_2.png', 'f_1.png']), ['f_1.png', 'F_2.png'])

// free-running: fps over wall time, looping
assert.strictEqual(frameAtTime(0, 30, 100), 0)
assert.strictEqual(frameAtTime(1000, 30, 100), 30)
assert.strictEqual(frameAtTime(1000, 30, 25), 5)       // 30 mod 25
assert.strictEqual(frameAtTime(-500, 30, 25), 0)
assert.strictEqual(frameAtTime(500, 0, 100), 15)       // fps 0 falls back to 30
assert.strictEqual(frameAtTime(500, 30, 0), 0)

// beat-locked: 1 loop = N beats, on the absolute beat grid
assert.strictEqual(frameAtBeat(0, 4, 100), 0)
assert.strictEqual(frameAtBeat(2, 4, 100), 50)
assert.strictEqual(frameAtBeat(4, 4, 100), 0)          // wraps on the loop boundary
assert.strictEqual(frameAtBeat(3.999, 4, 100), 99)
assert.strictEqual(frameAtBeat(-1, 4, 100), 75)
assert.strictEqual(frameAtBeat(1, 0, 100), 0)

// deck: native bpm sets the speed like a video clip (1 beat @120 = 0.5 s)
assert.strictEqual(frameAtDeck(10, 8, 120, 30, 1000), 30)   // 2 beats = 1 s = 30 frames
assert.strictEqual(frameAtDeck(8, 8, 120, 30, 1000), 0)
assert.strictEqual(frameAtDeck(5, 8, 120, 30, 1000), 0)     // before the start clamps
assert.strictEqual(frameAtDeck(10, 8, 120, 30, 20), 10)     // loops

// a clock that is not a number yet (NaN, Infinity) gives a frame, never NaN
for (const bad of [NaN, Infinity, -Infinity]) {
  assert.strictEqual(frameAtTime(bad, 30, 100), 0)
  assert.strictEqual(frameAtBeat(bad, 4, 100), 0)
  assert.strictEqual(frameAtDeck(bad, 8, 120, 30, 1000), 0)
  assert.strictEqual(frameAtDeck(10, bad, 120, 30, 1000), 150)   // start unknown = beat 0: 10 beats @120 = 5 s
  assert.ok(Number.isInteger(frameAtDeck(10, 8, bad, 30, 1000)))  // bpm falls back to 128
  assert.ok(Number.isInteger(frameAtTime(1000, bad, 100)))        // fps falls back to 30
}
assert.strictEqual(frameAtDeck(10, 8, -120, 30, 1000), frameAtDeck(10, 8, 128, 30, 1000))

// RAM: 4K frames shrink the window, small ones hit the frame cap, never below 8
assert.strictEqual(cacheCap(640, 360), SEQ_MAX_CACHED)
assert.ok(cacheCap(3840, 2160) < 40 && cacheCap(3840, 2160) >= 8)
assert.strictEqual(cacheCap(16000, 16000), 8)

// window: current first, upcoming next (wrapping), a few behind; whole loop if it fits
assert.deepStrictEqual(keepWindow(3, 5, 300), [3, 4, 0, 1, 2])
const w = keepWindow(98, 1000, 40)
assert.strictEqual(w.length, 40)
assert.strictEqual(w[0], 98)
assert.strictEqual(w[1], 99)
assert.ok(w.includes(97) && w.includes(94) && !w.includes(93))
assert.strictEqual(new Set(w).size, 40)
assert.deepStrictEqual(keepWindow(998, 1000, 40).slice(0, 4), [998, 999, 0, 1])   // wrap
assert.deepStrictEqual(keepWindow(0, 0, 40), [])

// formats: frames Chromium decodes vs the ones that need a conversion
assert.ok(f.SEQ_RE.test('frame_0001.PNG') && f.SEQ_RE.test('a.webp') && f.SEQ_RE.test('a.avif'))
assert.ok(!f.SEQ_RE.test('a.exr') && !f.SEQ_RE.test('a.dpx'))
assert.ok(f.SEQ_CONVERT_RE.test('a.exr') && f.SEQ_CONVERT_RE.test('a.TIFF') && f.SEQ_CONVERT_RE.test('a.tif'))
assert.ok(!f.SEQ_CONVERT_RE.test('a.dpx'), 'sips non legge i DPX')

// The player itself, on a virtual clock: 4K frames that take longer to decode
// than their turn lasts. Each one used to land outside the window and be thrown
// away, so the wall stayed on frame 0 for the whole sequence.
const bundlePlayer = join(out, 'player.cjs')
execFileSync('npx', ['esbuild', join(REPO, 'src/engine/SequencePlayer.ts'),
  '--bundle', '--format=cjs', '--platform=node', `--outfile=${bundlePlayer}`], { cwd: REPO, stdio: 'pipe' })
const flush = () => new Promise(r => setImmediate(r))
async function play(count, latencyMs, seconds, fps = 30) {
  let clock = 0, jobs = []
  const drawn = [], open = new Set()
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ({
    clearRect() {}, drawImage(b) { assert.ok(!b.closed, `disegnato il fotogramma ${b.i} gia' chiuso`); drawn.push({ t: clock, i: b.i }) },
  }) }) }
  globalThis.fetch = async (url) => ({ ok: true, blob: async () => Number(decodeURIComponent(url.split('p=')[1])) })
  globalThis.createImageBitmap = (i) => new Promise(done => jobs.push({ due: clock + latencyMs * (0.95 + 0.1 * ((i * 7) % 10) / 10), done: () => {
    const b = { i, width: 3840, height: 2160, closed: false, close() { this.closed = true; open.delete(this) } }
    open.add(b); done(b)
  } }))
  const tick = async (t) => {
    clock = t
    const due = jobs.filter(j => j.due <= t); jobs = jobs.filter(j => j.due > t)
    for (const j of due) j.done()
    await flush()
  }
  const { SequencePlayer } = await import('file://' + bundlePlayer).then(m => m.default ?? m)
  const p = new SequencePlayer(Array.from({ length: count }, (_, i) => String(i)))
  const ready = p.ready()
  await flush(); await tick(latencyMs * 1.1); await ready
  const t0 = clock
  drawn.length = 0
  let last = 0, still = 0, prev = 0
  const ahead = (a, b) => ((b - a) % count + count) % count
  for (let f = 0; f < seconds * 60; f++) {
    const want = Math.floor(f / 60 * fps) % count
    const before = drawn.length
    await tick(t0 + f * 1000 / 60)
    p.show(want)
    for (const d of drawn.slice(before)) {
      // forward only, and never past the frame that is due
      assert.ok(ahead(prev, d.i) > 0 && ahead(prev, d.i) <= ahead(prev, want), `fotogramma ${d.i} dopo ${prev}, atteso ${want}`)
      prev = d.i; last = f
    }
    still = Math.max(still, (f - last) / 60)
  }
  assert.ok(open.size <= cacheCap(3840, 2160), `${open.size} bitmap aperti`)
  // removed with frames in flight: they land, are closed, and ask for nothing more
  p.show((prev + (count >> 1)) % count)
  await flush()
  p.dispose()
  await tick(clock + 1e6)
  assert.strictEqual(jobs.length, 0, 'sequenza tolta: continua a caricare')
  assert.strictEqual(open.size, 0, 'bitmap mai chiusi')
  return { fps: drawn.length / seconds, still }
}
for (const [count, latency, minFps] of [
  [600, 100, 28],   // decoding keeps up: every frame, as before
  [600, 150, 15],   // it does not: frames are skipped, the picture moves
  [600, 300, 6],
  [50, 150, 15],    // longer than the window and turning: the loop point is not a step back
  [20, 150, 25],    // a short loop is kept whole
]) {
  const r = await play(count, latency, 20)
  console.log(`  ${count} fotogrammi 4K, decodifica ${latency} ms: ${r.fps.toFixed(1)} fps, fermo massimo ${r.still.toFixed(2)} s`)
  assert.ok(r.fps >= minFps && r.still <= 0.7, `${count} fotogrammi a ${latency} ms: ${r.fps.toFixed(1)} fps, fermo ${r.still.toFixed(1)} s`)
}

// The disk goes away and comes back: said once, and the frames missed are asked for again.
{
  let clock = 0, gone = false, drawn = 0, told = 0, logged = 0
  const realNow = performance.now, realError = console.error
  performance.now = () => clock
  console.error = () => logged++
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ({ clearRect() {}, drawImage() { drawn++ } }) }) }
  globalThis.fetch = async () => ({ ok: !gone, blob: async () => 0 })
  globalThis.createImageBitmap = async () => ({ width: 3840, height: 2160, close() {} })
  const { SequencePlayer } = await import('file://' + bundlePlayer).then(m => m.default ?? m)
  const p = new SequencePlayer(Array.from({ length: 100 }, (_, i) => String(i)))
  p.onError = () => told++
  let f = 0
  const run = async seconds => { drawn = 0; for (let i = 0; i < seconds * 30; i++) { clock += 1000 / 30; p.show(f++ % 100); await flush() } }
  await p.ready()
  for (const outage of [1, 2]) {
    gone = false
    await run(8)
    assert.ok(drawn > 100, `disco presente: ${drawn} fotogrammi`)
    gone = true
    await run(10)
    assert.deepStrictEqual([told, logged], [outage, outage], 'un avviso e una riga di log per guasto')
  }
  p.dispose()
  performance.now = realNow; console.error = realError
}

rmSync(out, { recursive: true, force: true })
console.log('check-sequenza: OK')

#!/usr/bin/env node
/**
 * Beat detection still works?
 *
 * The adaptive threshold is the heart of beat detection, and it rests on a
 * median over the flux history. That median is written for speed (a shared
 * scratch buffer, sorted in place) so it is exactly the kind of code that
 * breaks quietly: the app keeps running and just stops finding beats.
 *
 *   node scripts/check-beat.mjs      # exit 0 = beats detected at the right rate
 */
import { execFileSync } from 'child_process'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import assert from 'assert'

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = mkdtempSync(join(tmpdir(), 'djg-beat-'))
const bundle = join(out, 'beat.cjs')

execFileSync('npx', ['esbuild', join(REPO, 'src/engine/audio/BeatTracker.ts'),
  '--bundle', '--format=cjs', '--platform=node', `--outfile=${bundle}`],
  { cwd: REPO, stdio: 'pipe' })

const { BeatTracker } = await import('file://' + bundle)

const BINS = 512                     // 43 Hz per bin: the kick spans a few bins, as in the app (1024)
const BIN_HZ = 22050 / BINS
const FPS = 100                      // the tracker resamples onto a 100Hz grid; the app feeds it once a frame (see `fps` below)

/** Deterministic noise: a seeded run makes this a regression guard, not a dice roll */
function rng(seed) {
  let x = seed
  return () => ((x = (x * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)
}

/** Synthetic kick train: a bass-heavy burst every beat, decaying over ~80ms */
function run(bpm, seconds, stab = false, { prior = bpm, fps = FPS, library = 0, manual = 0, offbeat = 0 } = {}) {
  const FPS = fps
  const rand = rng(12345)
  const tracker = new BeatTracker()
  tracker.tempoPrior = prior   // the app centres the prior on the genre's tempo; 126 when nobody chose one
  // the BPM library's number is a guess the tracker may overrule, the operator's is not
  tracker.externalBpm = library || manual
  tracker.externalIsGuess = !!library
  const spec = new Float32Array(BINS)
  const period = 60 / bpm
  const frames = Math.round(seconds * FPS)
  let beats = 0
  const beatTimes = []

  for (let f = 0; f < frames; f++) {
    const t = f / FPS
    const since = t % period
    const kick = Math.exp(-since / 0.08)
    // a louder broadband stab on a dotted-eighth delay: the classic house
    // pattern that made the hard resync fire on every hit
    const sinceStab = t % (period * 0.75)
    const hit = stab ? 0.8 * Math.exp(-sinceStab / 0.05) : 0
    for (let i = 0; i < BINS; i++) {
      const hz = i * BIN_HZ
      // `offbeat`: a bass note on the eighth between two kicks, that much quieter than the kick
      const bass = hz < 150 ? Math.max(kick, offbeat * Math.exp(-((t + period / 2) % period) / 0.08)) : 0
      // magnitudes 0..1 as the app feeds them (byte/255). The old 0..40 scale
      // put the noise floor in the steep part of log1p and the threshold
      // tracked the noise, not the kicks.
      // the stab is a chord/clap: everything above 300 Hz, nothing in the kick band
      spec[i] = 0.7 * bass + (hz > 300 ? 0.5 * hit : 0) + 0.05 + 0.03 * rand()   // noise floor so flux is never flat
    }
    if (tracker.update(spec, BIN_HZ, t * 1000).beat) { beats++; beatTimes.push(t) }
  }
  lastAccepted = { ...tracker.accepted, acfBpm: Math.round(tracker.acfBpm) }
  lastBpm = tracker.bpm()
  lastBeatTimes = beatTimes
  return beatTimes.filter(t => t > 8).length
}
let lastBeatTimes = []
let lastAccepted = null
let lastBpm = 0

let failures = 0
for (const bpm of [120, 128, 140, 174]) {
  const seconds = 28
  const beats = run(bpm, seconds)
  const expected = (bpm / 60) * (seconds - 8)   // counted after the 8 s lock-in
  const ratio = beats / expected
  const ok = ratio > 0.85 && ratio < 1.15
  console.log(`${bpm} BPM: ${beats} beat rilevati su ~${expected.toFixed(0)} attesi (${(ratio * 100).toFixed(0)}%) ${ok ? 'ok' : 'FALLITO'}`)
  if (!ok) failures++
}

// Nobody chose a genre: the prior sits at 126 and the tempo is anything from
// hip hop to gabber. A kick train reads as well at half its tempo as at its
// own, and from 174 up the half used to win: 185 BPM got a beat on 41% of the
// kicks, 200 on half of them, at every frame rate.
const DEFAULT_PRIOR = 126
for (const fps of [100, 60, 30]) {
  for (const bpm of [75, 95, 150, 160, 174, 185, 200, 210]) {
    const seconds = 30
    const beats = run(bpm, seconds, false, { prior: DEFAULT_PRIOR, fps })
    const ratio = beats / ((bpm / 60) * (seconds - 8))
    const ok = ratio > 0.85 && ratio < 1.15 && Math.abs(lastBpm - bpm) < bpm * 0.02
    console.log(`${bpm} BPM, prior ${DEFAULT_PRIOR}, ${fps} fps: tempo ${lastBpm.toFixed(1)}, ${(ratio * 100).toFixed(0)}% dei beat ${ok ? 'ok' : 'FALLITO'}`)
    if (!ok) failures++
  }
}

// The BPM library folds every tempo into 90-180 and reports the fold as stable.
// The tracker's own estimate overrules it when it is sure and more than 3% away;
// a number the operator typed is never overruled.
for (const [bpm, library] of [[200, 100], [185, 93], [75, 150], [128, 128], [140, 141], [128, 150]]) {
  const seconds = 30
  const beats = run(bpm, seconds, false, { prior: DEFAULT_PRIOR, fps: 60, library })
  const ratio = beats / ((bpm / 60) * (seconds - 8))
  // within 3% the library's number stands (it is steadier than ours)
  // ...and in the octave ours names (the fold undone) when they agree but for the fold
  const want = [1, 2, 0.5].map(k => library * k).find(v => Math.abs(v - bpm) < bpm * 0.03) ?? bpm
  const ok = ratio > 0.85 && ratio < 1.15 && Math.abs(lastBpm - want) < bpm * 0.02
  console.log(`${bpm} BPM, libreria ${library}: tempo ${lastBpm.toFixed(1)}, ${(ratio * 100).toFixed(0)}% dei beat ${ok ? 'ok' : 'FALLITO'}`)
  if (!ok) failures++
}
run(200, 20, false, { prior: DEFAULT_PRIOR, fps: 60, manual: 100 })
assert.equal(lastBpm, 100, 'il tempo scritto dall\'operatore non viene corretto dal rilevamento')

// The octave check must not double a slow track: a bass note on the eighths,
// well under the kick, is not a kick at twice the tempo. (One as loud as the
// kick is — see the shortcut note in estimateTempo — unless the genre is slow:
// the last row.)
for (const [bpm, prior, offbeat] of [[100, DEFAULT_PRIOR, 0.2], [90, DEFAULT_PRIOR, 0.2], [80, DEFAULT_PRIOR, 0.2], [95, 95, 0.7]]) {
  run(bpm, 30, false, { prior, fps: 60, offbeat })
  const ok = Math.abs(lastBpm - bpm) < bpm * 0.02
  console.log(`${bpm} BPM con basso in ottavi, prior ${prior}: tempo ${lastBpm.toFixed(1)} ${ok ? 'ok' : 'FALLITO (raddoppiato?)'}`)
  if (!ok) failures++
}
// ...and a genre that is slow by choice keeps its tempo even with a kick on every eighth
run(190, 30, false, { prior: 95, fps: 60 })
assert.ok(Math.abs(lastBpm - 95) < 2, `prior 95, kick ogni 316 ms: resta 95, non ${lastBpm.toFixed(1)}`)

// syncopation: with a stab every 3/16 the grid must stay on the kick, not
// re-anchor on every stab (that ran the beat count at 4/3 of the tempo).
// Measured after the tempo locks (first 8 s skipped): how many kicks got a
// beat within 60 ms, and how many beats fell nowhere near a kick.
{
  const seconds = 40, bpm = 128, period = 60 / bpm
  run(bpm, seconds, true)
  const beats = lastBeatTimes.filter(t => t > 8)
  const kicks = []
  for (let t = Math.ceil(8 / period) * period; t < seconds; t += period) kicks.push(t)
  const near = (t, arr) => arr.some(k => Math.abs(k - t) < 0.06)
  const hit = kicks.filter(k => near(k, beats)).length / kicks.length
  const stray = beats.filter(b => !near(b, kicks)).length / beats.length
  const ok = hit > 0.85 && stray < 0.15
  console.log(`128 BPM con stab in sincope: ${(hit * 100).toFixed(0)}% dei kick hanno un beat, ${(stray * 100).toFixed(0)}% dei beat sono fuori dal kick ${ok ? 'ok' : 'FALLITO'}`)
  console.log('   accettati per: ' + JSON.stringify(lastAccepted))
  if (!ok) failures++
}

// the threshold needs 16 frames of history before it may fire at all
const early = (run(128, 0.15), lastBeatTimes.length)
assert.equal(early, 0, 'nessun beat prima che la storia del flusso sia piena')

rmSync(out, { recursive: true, force: true })
if (failures) {
  console.error(`FALLITO: ${failures} tempi fuori tolleranza`)
  process.exit(1)
}
console.log('OK: il rilevamento dei beat segue il tempo')

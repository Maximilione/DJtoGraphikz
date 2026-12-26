#!/usr/bin/env node
/**
 * Deck B video playlist (Q4): does the pure part still decide right?
 *
 * Which clip plays, when it changes and how fast it runs live in
 * src/engine/videoDeck.ts with no DOM, so this bundles that file and asserts:
 * playbackRate follows the BPM ratio inside Chromium's 0.0625..16 window, the
 * bar wrap is detected on the 1 → 0 drop only, clips advance on the Nth bar
 * and wrap to the first, and clipTime puts both windows on the same media
 * second from beatClock alone (the live BPM cancels out). Last, the real
 * BeatTracker, stepBeatClock and followClip together on a synthetic kick: a
 * playing clip stays on the grid by its speed, without seeks.
 *
 *   node scripts/check-videodeck.mjs      # exit 0 = all green
 */
import { execFileSync } from 'child_process'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import assert from 'assert'

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = mkdtempSync(join(tmpdir(), 'djg-videodeck-'))
const bundle = join(out, 'videodeck.cjs')

execFileSync('npx', ['esbuild', '--bundle', '--format=cjs', '--platform=node', `--outfile=${bundle}`],
  { cwd: REPO, stdio: 'pipe', input: ['videoDeck', 'beatClock', 'audio/BeatTracker'].map(f => `export * from './src/engine/${f}'`).join('\n') })

const vd = await import('file://' + bundle)
const { playbackRate, barWrapped, onBar, clipTime, loopDrift, followClip, clampClip, acceptsVideo, VIDEO_DECK_DEFAULT, stepBeatClock, BeatTracker } = vd

try {
  // playbackRate: BPM ratio, clamped to what Chromium accepts
  assert.strictEqual(playbackRate(128, 128), 1)
  assert.strictEqual(playbackRate(140, 70), 2)
  assert.ok(Math.abs(playbackRate(96, 128) - 0.75) < 1e-9)
  assert.strictEqual(playbackRate(300, 10), 16, 'clamped high')
  assert.strictEqual(playbackRate(10, 300), 0.0625, 'clamped low')
  assert.strictEqual(playbackRate(0, 0), 1, 'no BPM yet → rate 1')

  // bar wrap: only the sawtooth drop counts
  assert.ok(barWrapped(0.97, 0.02))
  assert.ok(!barWrapped(0.30, 0.45))
  assert.ok(!barWrapped(0.52, 0.48), 'jitter is not a wrap')
  assert.ok(!barWrapped(0, 0), 'no audio, no wraps')

  // onBar: N bars per clip, wrap to the first, pure
  const clips = [{ path: 'a.mp4', name: 'a', bpm: 128 }, { path: 'b.mp4', name: 'b', bpm: 100 }, { path: 'c.webm', name: 'c', bpm: 128 }]
  let d = { ...VIDEO_DECK_DEFAULT, enabled: true, clips, barsPerClip: 2 }
  const d0 = d
  d = onBar(d, 4);  assert.strictEqual(d.clip, 0, 'bar 1 of 2: hold'); assert.strictEqual(d.bars, 1)
  d = onBar(d, 8);  assert.strictEqual(d.clip, 1, 'bar 2 of 2: advance'); assert.strictEqual(d.bars, 0); assert.strictEqual(d.clipStartBeat, 8)
  d = onBar(d, 12); d = onBar(d, 16); assert.strictEqual(d.clip, 2)
  d = onBar(d, 20); d = onBar(d, 24); assert.strictEqual(d.clip, 0, 'wraps to the first clip'); assert.strictEqual(d.clipStartBeat, 24)
  assert.strictEqual(d0.clip, 0, 'input not mutated'); assert.strictEqual(d0.bars, 0)
  // every bar with N=1; a single clip restarts itself on the bar
  let one = { ...VIDEO_DECK_DEFAULT, enabled: true, clips: clips.slice(0, 1), barsPerClip: 1 }
  one = onBar(one, 4); assert.strictEqual(one.clip, 0); assert.strictEqual(one.clipStartBeat, 4, 'single clip re-seeks on the bar')
  // disabled or empty: untouched
  const off = { ...VIDEO_DECK_DEFAULT, clips }
  assert.strictEqual(onBar(off, 4), off)
  const empty = { ...VIDEO_DECK_DEFAULT, enabled: true }
  assert.strictEqual(onBar(empty, 4), empty)

  // clipTime: 8 beats into a 120 BPM clip = 4 s, whatever the live BPM; loops on duration
  assert.ok(Math.abs(clipTime(108, 100, 120, 30) - 4) < 1e-9)
  assert.strictEqual(clipTime(100, 100, 120, 30), 0, 'starts at 0')
  assert.ok(Math.abs(clipTime(100 + 64, 100, 120, 30) - 2) < 1e-9, '32 s on a 30 s clip → 2 s')
  assert.strictEqual(clipTime(90, 100, 120, 30), 0, 'before the start (stale snapshot) clamps to 0')
  assert.strictEqual(clipTime(108, 100, 120, NaN), 0, 'no metadata yet')

  // loopDrift: the wrap is not a drift
  assert.ok(Math.abs(loopDrift(29.9, 0.1, 30) - 0.2) < 1e-9)
  assert.ok(Math.abs(loopDrift(5, 6, 30) - 1) < 1e-9)
  assert.ok(Math.abs(loopDrift(0.1, 29.9, 30) + 0.2) < 1e-9, 'ahead across the wrap')
  assert.strictEqual(loopDrift(5, 6, Infinity), 1, 'webm without a duration')

  // followClip: small drift by speed, large or requested by seek, never a rate Chromium refuses
  const step = (currentTime, want, bpm, native, seek = false) => {
    const v = { currentTime, playbackRate: 1, duration: 30 }
    followClip(v, want, bpm, native, seek)
    return v
  }
  assert.deepStrictEqual(step(5, 5.2, 128, 128), { currentTime: 5, playbackRate: 1.08, duration: 30 }, 'behind: faster')
  assert.ok(step(5.2, 5, 128, 128).playbackRate < 1, 'ahead: slower')
  assert.deepStrictEqual(step(5, 6, 128, 128), { currentTime: 6, playbackRate: 1, duration: 30 }, 'far: seek')
  assert.strictEqual(step(5, 5.1, 128, 128, true).currentTime, 5.1, 'new clip: seek at once')
  assert.strictEqual(step(5, 5.2, 300, 10).playbackRate, 16)
  assert.strictEqual(step(5.2, 5, 10, 300).playbackRate, 0.0625)

  // The deck on a live track: 5 minutes at 60 fps, a 20 s clip cut at 128. After the lock, no seeks.
  const playDeck = (bpm, manual) => {
    const tracker = new BeatTracker(), spec = new Float32Array(256), period = 60 / bpm
    if (manual) tracker.externalBpm = Math.round(bpm)
    else tracker.externalIsGuess = true
    let time = 0, seeks = 0, rate = 1, clock = 0.37, shown = 0, seed = 12345
    const v = {
      duration: 20,
      get currentTime() { return time }, set currentTime(t) { time = t; seeks++ },
      get playbackRate() { return rate }, set playbackRate(r) { rate = r },
    }
    for (let f = 1; f < 300 * 60; f++) {
      const t = f / 60, kick = Math.exp(-(t % period) / 0.08)
      for (let i = 0; i < spec.length; i++) {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff
        spec[i] = (i < 2 ? 0.7 * kick : 0) + 0.05 + 0.03 * seed / 0x7fffffff
      }
      const r = tracker.update(spec, 86, t * 1000)
      const live = manual ? Math.round(bpm) : tracker.bpm()
      clock = stepBeatClock(clock, (live || 128) / 3600, r.beatPhase !== shown ? r.beatPhase : null)
      shown = r.beatPhase
      time = (time + rate / 60) % v.duration
      if (f === 20 * 60) seeks = 0
      followClip(v, clipTime(clock, 0, 128, v.duration), live, 128, false)
    }
    return seeks
  }
  for (const bpm of [140.4, 150.5, 160.2]) for (const manual of [true, false]) {
    const seeks = playDeck(bpm, manual)
    assert.strictEqual(seeks, 0, `${bpm} BPM ${manual ? 'manual' : 'auto'}: the clip jumped ${seeks} times`)
  }

  // cover fit: the longer side is cropped, the other whole; no size yet = no scaling
  assert.deepStrictEqual(vd.coverScale(1920, 1080, 1280, 720), [1, 1])
  assert.deepStrictEqual(vd.coverScale(1600, 900, 3200, 900), [1, 0.5])
  assert.deepStrictEqual(vd.coverScale(1600, 800, 800, 800), [0.5, 1])
  assert.deepStrictEqual(vd.coverScale(0, 0, 1920, 1080), [1, 1])

  // frame lists: sent when they change, left out and put back while they do not
  {
    const f1 = ['/s/1.png', '/s/2.png'], f2 = ['/s/3.png']
    const deck = { ...VIDEO_DECK_DEFAULT, clips: [clips[0], { path: '/s', name: 's', bpm: 128, frames: f1 }, { path: '/s', name: 's', bpm: 128, frames: f2 }] }
    const sent = deck.clips.map(c => c.frames)
    assert.strictEqual(vd.withoutSentFrames(deck, undefined), deck, 'first send: whole')
    const moved = { ...deck, clip: 1, clips: deck.clips.map(c => ({ ...c, bpm: 140 })) }
    const wire = JSON.parse(JSON.stringify(vd.withoutSentFrames(moved, sent)))
    assert.ok(!JSON.stringify(wire).includes('.png') && !('frames' in wire.clips[0]), 'unchanged: left out')
    assert.deepStrictEqual(vd.restoreFrames(wire, deck), moved, 'same path twice: each its own list back')
    const less = { ...deck, clips: deck.clips.slice(1) }
    assert.strictEqual(vd.withoutSentFrames(less, sent), less, 'list changed: whole again')
    assert.strictEqual(vd.restoreFrames(less, deck), less)
    assert.deepStrictEqual(vd.restoreFrames(wire, null).clips[1].frames, [], 'nothing received yet: still a sequence, never a <video>')
  }

  // clampClip after removals
  assert.strictEqual(clampClip({ ...VIDEO_DECK_DEFAULT, clips: clips.slice(0, 2), clip: 5 }).clip, 1)
  assert.strictEqual(clampClip({ ...VIDEO_DECK_DEFAULT, clips: [], clip: 2 }).clip, 0)

  // what the <video> can decode
  assert.ok(acceptsVideo('loop.MP4') && acceptsVideo('x.webm') && acceptsVideo('y.mov') && acceptsVideo('z.m4v'))
  assert.ok(!acceptsVideo('pack.mkv') && !acceptsVideo('hap.avi') && !acceptsVideo('still.png'))

  console.log('check:videodeck OK — rate, bar wrap, N-bar advance, clipTime, drift, extensions, no seeks on a live track')
} finally {
  rmSync(out, { recursive: true, force: true })
}

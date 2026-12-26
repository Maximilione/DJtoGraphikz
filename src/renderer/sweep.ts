import type { Engine, PostId } from '@engine/Engine'
import { GENRE_CONFIGS } from '@engine/AutoVJ'
import { LIVE_POSTS } from '@engine/livePostSets'
import { ALL_EFFECTS, POST_CATEGORIES } from './catalog'

/**
 * Release sweep (DJG_SELFTEST_SWEEP): walk every effect, every post at two
 * amounts, and every post combination the Auto VJ can put up, and ask the
 * output window what it is really painting after each one. A white or a
 * black projector is the one failure a club does not forgive, and only the
 * real pipeline — real GPU, real post chain, real feedback accumulation —
 * can say it will not happen. scripts/check-sweep.py reads the lines.
 */
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))

export async function runSweep(engine: Engine) {
  const log = (m: string) => window.api?.logToFile?.('sweep', m)
  // three shots 250 ms apart: a strobe or a flickering lamp sampled once
  // reads black between flashes; the brightest of three is what the room sees
  // want = the scene asked for; now = what the output window itself says it has,
  // not this window's Engine: an output that stopped following would pass
  const probe = async (kind: string, id: string, want: string) => {
    const shots = []
    for (let i = 0; i < 3; i++) {
      const p = await window.api?.probeOutput?.()
      if (p) shots.push(p)
      await wait(250)
    }
    if (!shots.length) { log(`[Sweep] kind=${kind} id=${id} NOPROBE`); return }
    const max = shots.reduce((a, b) => (b.mean > a.mean ? b : a))
    const avg = shots.reduce((a, b) => a + b.mean, 0) / shots.length
    log(`[Sweep] kind=${kind} id=${id} mean=${max.mean.toFixed(3)} std=${max.std.toFixed(3)} bright=${max.bright.toFixed(3)} fps=${max.fps.toFixed(0)} avg=${avg.toFixed(3)} want=${want} now=${max.effect ?? '?'}/${max.posts?.join('+') || '-'}`)
  }
  // A throw in here (setEffect, setActivePosts) used to reject a promise nobody
  // awaited: no '[Sweep] done', no reason in the log, and check-sweep.py sat
  // out its timeout with the last post chain still on the wall.
  try {
  engine.setTransitionDuration(0)
  engine.setIntensity(1)
  log(`[Sweep] start effects=${ALL_EFFECTS.length}`)

  for (const fx of ALL_EFFECTS) {
    engine.setActivePosts([])
    engine.setEffect(fx.id)
    await wait(500)
    await probe('effect', fx.id, `${fx.id}/-`)
  }

  // every post alone, half and full, over a mid-bright effect; 1.5 s lets the
  // feedback-type posts accumulate to whatever they converge to
  const posts = POST_CATEGORIES.flatMap(c => c.effects.map(p => p.id))
  engine.setEffect('plasma')
  for (const id of posts) for (const a of [0.5, 1]) {
    engine.setActivePosts([id], { [id]: a } as Partial<Record<PostId, number>>)
    await wait(1000)
    await probe('post', `${id}@${a}`, `plasma/${id}`)
  }

  // every post set the Auto VJ uses, at the amount it uses (1), over a bright
  // scene and a strobing one — the two that push a chain toward white
  const sets = [...new Set(Object.values(GENRE_CONFIGS).flatMap(g => g.scenes.map(s => s.posts.join('+'))))].filter(Boolean)
  for (const set of sets) for (const fx of ['plasma', 'strobegrid'] as const) {
    engine.setEffect(fx)
    engine.setActivePosts(set.split('+') as PostId[])
    await wait(1000)
    await probe('set', `${fx}:${set}`, `${fx}/${set}`)
  }
  // the heavy chains of the live setlists, at their own amounts, over the three
  // scenes most likely to turn them white
  for (const set of Object.values(LIVE_POSTS).flat()) for (const fx of ['plasma', 'strobegrid', 'kaleidoscope'] as const) {
    engine.setEffect(fx)
    engine.setActivePosts(Object.keys(set.amounts) as PostId[], set.amounts)
    await wait(1000)
    await probe('live', `${fx}:${set.name}`, `${fx}/${Object.keys(set.amounts).join('+')}`)
  }
  log('[Sweep] done')
  } catch (e) {
    log(`[Sweep] ERROR ${(e as Error)?.message ?? e}`)
  } finally {
    try { engine.setActivePosts([]) } catch { /* the error above is the finding */ }
  }
}

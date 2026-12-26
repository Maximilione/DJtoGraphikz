/** The furthest the beat clock may run off its tempo to get back on the grid: half a beat closes in ~6 beats, unseen. */
const MAX_PULL = 0.08

/**
 * One frame of uBeatClock. `beats` is the frame at the current tempo (dt * bpm / 60),
 * `beatPhase` where the tracked grid is now, 0..1, or null when nothing vouches for it
 * (phase standing still, beat roll, output window). Integrating the tempo alone, the
 * clock starts at any phase and drifts: whatever pulses on fract(uBeatClock) slides
 * from the kick to the off-beat and back all night. The pull is on the speed, so the
 * clock always moves forward. Only the beat, never the bar: when the tracker moves
 * its downbeat that error is whole beats, and the video deck would seek after it.
 */
export function stepBeatClock(clock: number, beats: number, beatPhase: number | null): number {
  if (beatPhase === null) return clock + beats
  let err = beatPhase - (clock + beats)
  err -= Math.round(err)
  // proportional below a quarter of a beat: the tracker's own jitter must not become a tremble
  return clock + beats * (1 + Math.max(-MAX_PULL, Math.min(MAX_PULL, err * MAX_PULL * 4)))
}

/**
 * Output window: bring a clock towards the control's value, received `since` seconds
 * after this window's last frame. The next frame adds its whole delta, so what ran
 * since that frame comes off first; taken as it is, two displays with different
 * refresh rates turned the packet's phase into judder. And only a tenth of the error
 * per packet: IPC is late by a varying few ms, which must not show either. Beyond
 * 0.1 (window just opened, clock restored) there is nothing to follow smoothly: jump.
 */
export function steerClock(local: number, received: number | undefined, since: number, rate: number): number {
  if (typeof received !== 'number') return local
  const target = received - since * rate, err = target - local
  return Math.abs(err) > 0.1 ? target : local + err * 0.1
}

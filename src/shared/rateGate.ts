/** True for the first `max` calls of each second, false for the rest */
export function rateGate(max: number): (now: number) => boolean {
  let winStart = -Infinity
  let n = 0
  return now => {
    if (now - winStart >= 1000) { winStart = now; n = 0 }
    return ++n <= max
  }
}

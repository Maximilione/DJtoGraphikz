/**
 * The channels of a row of identical PARs: `[dimmer,] R, G, B [, W]`, one
 * fixture every `stride` channels. Pure, so `check:dmxframe` can hold it to the
 * exact bytes; the sender (useDmxOutput) and the panel share these rules.
 */
import type { DmxConfig } from './useDmxOutput'

type Rig = Pick<DmxConfig, 'fixtures' | 'baseChannel' | 'hasDimmer' | 'stride' | 'white'>

/** Channels of one fixture the app writes. */
export const usedChannels = (c: Rig) => 3 + (c.hasDimmer ? 1 : 0) + (c.white ? 1 : 0)

/** Channels from one fixture to the next: 0, or less than the used ones, counts as automatic. */
export const fixtureStride = (c: Rig) => Math.max(c.stride, usedChannels(c))

/** How many fixtures have all their used channels within the 512 of the universe. */
export const fittingFixtures = (c: Rig) =>
  Math.max(0, Math.floor((513 - c.baseChannel - usedChannels(c)) / fixtureStride(c)) + 1)

/** Channels in one frame of the rig: from address 1 to the last fixture's last used channel. */
export const rigSize = (c: Rig) =>
  Math.min(512, Math.max(2, c.baseChannel - 1 + (c.fixtures - 1) * fixtureStride(c) + usedChannels(c)))

/** `level` 0..1 comes in already computed and already through the flash limiter. */
export function fillFixtures(values: Uint8Array, c: Rig, rgb: readonly number[], level: number): void {
  values.fill(0)
  const used = usedChannels(c), stride = fixtureStride(c)
  // the white LED takes the part the three colours have in common
  const w = c.white ? Math.min(rgb[0], rgb[1], rgb[2]) : 0
  // no dimmer channel: bake the level into the colour
  const gain = c.hasDimmer ? 1 : level
  for (let f = 0; f < c.fixtures; f++) {
    let ch = c.baseChannel - 1 + f * stride
    if (ch + used > 512) break
    if (c.hasDimmer) values[ch++] = Math.round(level * 255)
    for (let i = 0; i < 3; i++) values[ch++] = Math.round((rgb[i] - w) * gain)
    if (c.white) values[ch] = Math.round(w * gain)
  }
}

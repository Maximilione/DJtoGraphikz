/**
 * What a recording is written as. MP4 is what phones and social networks take
 * as it is; where this machine has no encoder for it, WebM. Shared by the
 * recording of the night (useRecording.ts) and the reel (App.tsx).
 */

import { finishWebm } from '../shared/webm'

/** set by the first MP4 that fails: WebM from there to the end of the session */
let mp4Off = false

const MP4 = 'video/mp4'
const VIDEO = 'video/mp4;codecs=avc1.64002A' // level 4.2: 1080p at 60

export const isMp4 = (type: string): boolean => type.startsWith(MP4)
export const recordExt = (type: string): 'mp4' | 'webm' => isMp4(type) ? 'mp4' : 'webm'

/** Never opus inside an MP4: half of the players that take the file give it no sound. */
export function pickRecordType(isSupported: (type: string) => boolean, withAudio: boolean): string {
  const wanted = withAudio
    ? [`${VIDEO},mp4a.40.2`, 'video/webm;codecs=vp9,opus']
    : [VIDEO, 'video/webm;codecs=vp9']
  return wanted.find(isSupported) ?? 'video/webm'
}

/**
 * An MP4 comes out one key frame at a time: at the default 100 frames a crash,
 * or a reel saved mid-lap, lost the last 3 seconds. One a second loses one at most.
 */
export const recordOptions = (type: string, videoBitsPerSecond: number): MediaRecorderOptions => ({
  mimeType: type, videoBitsPerSecond, audioBitsPerSecond: 192_000,
  ...(isMp4(type) && { videoKeyFrameIntervalDuration: 1000 }),
})

/** An MP4 that gave up on its own (its encoder starts after start()): true when a new try will be WebM. */
export function dropMp4(type: string): boolean {
  if (!isMp4(type)) return false
  if (!mp4Off) console.warn('[rec] MP4 not working here, WebM from now on')
  return mp4Off = true
}

/** `start` with the best type; a throw on MP4 gets one more try, on WebM. */
export function withRecordType<T>(withAudio: boolean, start: (type: string) => T): T {
  const type = pickRecordType(t => !(mp4Off && isMp4(t)) && MediaRecorder.isTypeSupported(t), withAudio)
  try { return start(type) } catch (e) {
    if (!dropMp4(type)) throw e
    return withRecordType(withAudio, start)
  }
}

/** The size an MP4 keeps to its end: even sides, 1080p at most, upright walls included. */
export function mp4Size(w: number, h: number): [number, number] {
  const k = Math.min(1, 1920 / Math.max(w, h), 1080 / Math.min(w, h))
  const even = (n: number) => Math.max(2, Math.round(n * k / 2) * 2)
  return [even(w), even(h)]
}

/** The chunks of one recorder as a file; a WebM gets its duration and index. */
export async function recordedBlob(chunks: Blob[]): Promise<Blob> {
  const { type } = chunks[0]
  if (isMp4(type)) return new Blob(chunks, { type })
  const parts = await Promise.all(chunks.map(async c => new Uint8Array(await c.arrayBuffer())))
  return new Blob([finishWebm(parts) as BlobPart], { type })
}

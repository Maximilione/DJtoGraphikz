/**
 * The byte-range half of the djg-media protocol, with no Electron in it so
 * `scripts/check-media.mjs` can run it under plain node.
 *
 * `net.fetch(file://)` answered every request with a 200 and no
 * Content-Length, Range header or not: the HAP probe could not size the file,
 * went to `error`, and deck B stayed black for every video clip (0.77 → 0.85).
 * The handler now builds the 206 itself.
 */
import { createReadStream } from 'fs'
import { Readable } from 'stream'
import { imageMime, IMAGE_RE } from '../shared/mediaFormats'

export type RangePlan =
  | { status: 200 }
  | { status: 206; start: number; end: number }
  | { status: 416 }

/**
 * One `bytes=a-b` / `bytes=a-` / `bytes=-n` range against a file of `size`
 * bytes. No header, a unit other than bytes, several ranges or a malformed
 * one: the whole file (RFC 9110 lets a server ignore a Range it does not
 * understand). A range that starts past the end: 416.
 */
export function planRange(header: string | null | undefined, size: number): RangePlan {
  const m = header ? /^bytes=(\d*)-(\d*)$/.exec(header.trim()) : null
  if (!m || (m[1] === '' && m[2] === '')) return { status: 200 }
  let start: number, end: number
  if (m[1] === '') {
    const n = Number(m[2])
    if (n === 0 || size === 0) return { status: 416 }
    start = Math.max(0, size - n); end = size - 1
  } else {
    start = Number(m[1])
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1)
    if (!Number.isSafeInteger(start) || start >= size || end < start) return { status: 416 }
  }
  return { status: 206, start, end }
}

const MIME: Record<string, string> = {
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska',
  ogv: 'video/ogg', ogg: 'video/ogg', '3gp': 'video/3gpp', '3g2': 'video/3gpp2',
  wav: 'audio/wav', mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac',
}
/** net.fetch(file://) used to label the body from the extension; an SVG thumbnail needs it */
export function mediaMime(path: string): string {
  if (IMAGE_RE.test(path)) return imageMime(path)
  return MIME[path.split('.').pop()!.toLowerCase()] ?? 'application/octet-stream'
}

/** The response for a regular file of `size` bytes the caller has already vetted. */
export function mediaResponse(path: string, size: number, rangeHeader: string | null | undefined): Response {
  const plan = planRange(rangeHeader, size)
  const headers: Record<string, string> = { 'Accept-Ranges': 'bytes', 'Content-Type': mediaMime(path) }
  if (plan.status === 416) return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${size}` } })
  const start = plan.status === 206 ? plan.start : 0
  const end = plan.status === 206 ? plan.end : size - 1
  headers['Content-Length'] = String(end - start + 1)
  if (plan.status === 206) headers['Content-Range'] = `bytes ${start}-${end}/${size}`
  // an empty file has no byte to stream, and createReadStream rejects end < start
  const body = end < start ? null : Readable.toWeb(createReadStream(path, { start, end })) as unknown as ReadableStream
  return new Response(body, { status: plan.status, headers })
}

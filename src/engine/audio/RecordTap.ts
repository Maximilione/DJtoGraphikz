import type { AudioAnalyzer } from './AudioAnalyzer'

/**
 * The music for a MediaRecorder. A recorder stops when one of its tracks ends
 * or changes, and the analyser throws its context away every time the card
 * drops: so this has a context of its own, whose one track lives as long as
 * the recording. The inputs come and go behind it, with silence in between.
 */
export class RecordTap {
  // No speaker behind it: an output unplugged mid-set must not stop the clock.
  // 48 kHz whatever the output is: with a headset on its call profile the default is 16.
  private readonly ctx = new AudioContext({ sampleRate: 48000, sinkId: { type: 'none' } } as AudioContextOptions)
  private readonly dest = this.ctx.createMediaStreamDestination()
  private source: MediaStreamAudioSourceNode | null = null
  private stream: MediaStream | null = null
  private readonly off: () => void

  /** Null when there is no way to have it: whoever records goes on with the picture alone. */
  static open(audio: AudioAnalyzer): RecordTap | null {
    try { return new RecordTap(audio) } catch (e) {
      console.warn(`[rec] no audio for the recording: ${(e as Error).message}`)
      return null
    }
  }

  private constructor(private readonly audio: AudioAnalyzer) {
    // With nothing plugged in the track would carry no samples at all, and the muxer waits for them
    const silence = new ConstantSourceNode(this.ctx, { offset: 0 })
    silence.connect(this.dest)
    silence.start()
    this.ctx.onstatechange = () => { if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}) }
    this.ctx.resume().catch(() => {})
    this.off = audio.onRecordStream(this.follow)
    this.follow()
  }

  get track(): MediaStreamTrack { return this.dest.stream.getAudioTracks()[0] }

  private follow = () => {
    const next = this.audio.recordStream()
    if (next === this.stream) return
    this.source?.disconnect()
    this.source = null
    this.stream = next
    if (!next) return
    try {
      this.source = this.ctx.createMediaStreamSource(next)
      this.source.connect(this.dest)
    } catch (e) {
      console.warn(`[rec] audio input not recorded: ${(e as Error).message}`)
    }
  }

  close() {
    this.off()
    this.ctx.onstatechange = null
    this.source?.disconnect()
    this.track.stop()
    this.ctx.close().catch(() => {})
  }
}

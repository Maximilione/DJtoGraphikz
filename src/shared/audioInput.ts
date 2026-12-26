// Pure choice logic for audio inputs, shared by the renderer (panels) and the
// engine (AudioAnalyzer's own recovery) — the engine must not import the renderer.

type Dev = { label: string; deviceId: string }

// The system's own microphone, in the labels macOS and Windows give it. An
// external card (a console's interface, a USB mixer) is never called this.
// (Windows lists the laptop's own codec by chip name: "Microphone (Realtek(R) Audio)", "Microphone Array".
// Linux names it by its PCI chip: "Family 17h/19h HD Audio Controller Analog Stereo", "... cAVS ...", "sof-hda-dsp ...")
const BUILT_IN = /built-?in|integrat|incorporat|internal|interno|predefinit|\bmac(book)?\b|imac|mac (mini|studio|pro)|realtek|microphone array|array microfon|conexant|smart sound|(?<!\busb\b.*)\b(?:hd|high definition) audio\b|\bcavs\b|\bsof-|^(default|communications)\b/i
// Headsets: neither the room mic nor a sound card. Never worth switching to (the
// headset profile drops the sample rate and the output with it), never a reason to switch away.
const BLUETOOTH = /airpods|bluetooth|\bbeats\b|\bbuds\b|hands-?free|headset|\bhfp\b/i
// Call apps' virtual mics (Teams, Zoom, Webex...): capturing one wakes that app's
// microphone. Never picked automatically; still selectable by hand.
// (Zoom the recorder maker is not Zoom the call app: "ZOOM H6 Audio", "ZOOM L-12" are real cards)
const VIRTUAL_CALL = /teams|zoom(?!\s+[a-z]-?\d)|webex|krisp|discord|skype|slack|google meet|nvidia broadcast|camo/i
// Inputs that are listed, open fine and carry nothing unless someone routed audio
// into them, or carry the wrong thing: loopback drivers, video tools' virtual
// devices, macOS aggregates, the microphone of a webcam, of a phone (Continuity),
// of a monitor. None is "the sound card": the app left a working microphone for
// BlackHole and the night went silent. Never picked automatically; a choice by
// hand in the menu still stands.
const NOT_A_CARD = new RegExp([
  // loopback / virtual drivers
  'blackhole', 'soundflower', 'vb-?audio', 'vb-?cable', 'cable (output|input)', 'voicemeeter', 'virtual',
  'ishowu', 'rogue amoeba', 'stereo mix', 'missaggio stereo', 'what u hear', '\\bmonitor of\\b',
  // video tools
  '\\bobs\\b', '\\bndi\\b', 'streamlabs', 'xsplit', 'snap camera', 'epoccam', 'droidcam', 'iriun',
  // macOS Audio MIDI Setup constructs (en / it)
  'aggregate', 'multi-?output', 'dispositivo (combinato|aggregato|multiuscita|multi-uscita)',
  // cameras
  'webcam', 'camera', 'fotocamera', 'videocamera', '\\bcam\\b', 'facetime', 'logitech (brio|c\\d|streamcam)', '\\bbrio\\b',
  '\\bc9[0-9]{2}\\b', 'streamcam', 'facecam', 'obsbot', 'kiyo',
  // phones and tablets
  'iphone', 'ipad', 'continuity',
  // monitors with a microphone
  'display', 'ultrafine', '\\bhdmi\\b', 'displayport',
].join('|'), 'i')
// "Loopback" and "Monitor" are also channels of a real interface, which then
// names itself in brackets: "Loopback 1-2 (Focusrite USB Audio)", "Monitor Mix
// (Audient iD4)". Without a card in brackets they are the driver and the screen.
const LOOPBACK_OR_MONITOR = /loopback|\bmonitor\b/i
/** The card a channel names in brackets — not when the brackets are the screen itself: "Microphone (LG Monitor)" */
const cardInBrackets = (label: string) => {
  const inside = /\(([^)]*)/.exec(label)?.[1] ?? ''
  return /[a-z]{3}/i.test(inside) && !LOOPBACK_OR_MONITOR.test(inside)
}
// Real sources the list above would catch by a word: Dante Virtual Soundcard is
// the venue's audio network, and an HDMI grabber (the mixer's or a camera's
// program feed, with its audio) is not a monitor's microphone nor a webcam.
const REAL_SOURCE = /\bdante\b|\bdvs\b|cam link|\bhdmi\b.*\bcapture\b|\bcapture\b.*\bhdmi\b/i
// Chromium labels the default entry "Default - <real device>": judge the device behind it
const DEFAULT_PREFIX = /^(default|communications|predefinit\w*)\s*-\s*/i

/** A track/device label alone (the "Default - " alias is looked through). */
export function isBuiltInLabel(label: string): boolean {
  return BUILT_IN.test(label.replace(DEFAULT_PREFIX, ''))
}

export function isBuiltIn(d: Dev): boolean {
  return d.deviceId === 'default' || d.deviceId === 'communications' || isBuiltInLabel(d.label)
}

export function isBluetoothLabel(label: string): boolean {
  return BLUETOOTH.test(label)
}

export function isVirtualCallLabel(label: string): boolean {
  return VIRTUAL_CALL.test(label)
}

/** Loopback, virtual, camera, phone, monitor: an input, but not a sound card to switch to unasked. */
export function isNotACardLabel(label: string): boolean {
  if (REAL_SOURCE.test(label)) return false
  return NOT_A_CARD.test(label) || (LOOPBACK_OR_MONITOR.test(label) && !cardInBrackets(label))
}

/** A label without Chromium's "Default - " alias: the same card reads the same either way. */
export function inputName(label: string): string {
  return label.replace(DEFAULT_PREFIX, '')
}

/**
 * The lost input, if it is back in the list: by deviceId, or by name — a USB
 * interface that dropped for a second re-enumerates with the same label and a
 * new id. (The "Default - X" alias never matches a name: it is not the card.)
 *
 * A name is only proof when it points at one device. `twins` are the ids that
 * carried that name while the lost input was still there (two identical
 * interfaces): they are its siblings, never it. And two unknown ids with the
 * name are a guess, not a match: undefined, the caller stays on its fallback.
 */
export function findWanted<T extends Dev>(devices: T[], wanted: Dev, twins?: { has(id: string): boolean }): T | undefined {
  const same = devices.find(d => d.deviceId === wanted.deviceId)
  if (same || !wanted.label) return same
  const named = devices.filter(d => d.label === wanted.label && !twins?.has(d.deviceId))
  return named.length === 1 ? named[0] : undefined
}

/**
 * First real external card. Unlabelled entries (no mic permission yet), headsets,
 * call apps and everything in NOT_A_CARD are not trusted. A name can only rule
 * things out: whether the card found carries the music is the analyser's check
 * (it listens to it before leaving a working input for it).
 */
export function findExternal<T extends Dev>(devices: T[]): T | undefined {
  return devices.find(d => d.label && !isBuiltIn(d) && !isBluetoothLabel(d.label) && !isVirtualCallLabel(d.label) && !isNotACardLabel(d.label))
}

/**
 * Which input to use. The list's first entry is the system default, which on
 * a laptop is the built-in microphone: taking `[0]` put the music on the room
 * mic in front of a console with a sound card plugged in. A saved choice that
 * is still there and is an external card stays; the built-in microphone gives
 * way to an external card when there is one; a saved id that is gone falls
 * back to the best available.
 */
export function pickInput(devices: Dev[], saved = ''): string {
  const kept = devices.find(d => d.deviceId === saved)
  const external = findExternal(devices)
  // a saved call-app mic (often left over from an automatic pick) gives way too
  if (kept && !(isBuiltIn(kept) && external) && !isVirtualCallLabel(kept.label)) return kept.deviceId
  // the system default can itself be a call app's mic ("Default - Microsoft Teams Audio")
  const fallback = devices.find(d => !isVirtualCallLabel(d.label)) ?? devices[0]
  return (external ?? fallback)?.deviceId ?? ''
}

/**
 * The id to open for a saved choice. Listed: the usual pick. Not listed: the same
 * card under a new id (another USB port), known by its saved name; else the saved id
 * itself — the analyser falls back, says so, and takes the card back when it shows up.
 */
export function savedInput(devices: Dev[], saved: { deviceId?: string; label?: string }): string {
  const id = saved.deviceId ?? ''
  if (devices.some(d => d.deviceId === id)) return pickInput(devices, id)
  return findWanted(devices, { deviceId: id, label: saved.label ?? '' })?.deviceId ?? id
}

/**
 * Backoff for the automatic restart. `failures` = consecutive failed attempts so far.
 * Log on the first failure and then every 10th (a card gone for a night must not
 * flood the console); after the 5th failure try the system default once, even when
 * no id is remembered — a half-dead card must not keep the music silent.
 */
export function restartPlan(failures: number): { delayMs: number; log: boolean; tryDefault: boolean } {
  return {
    delayMs: Math.min(30_000, 1000 * 2 ** failures),
    log: failures <= 1 || failures % 10 === 0,
    tryDefault: failures === 5,
  }
}

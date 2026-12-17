import React from 'react'

// D6 — inline SVG icon set: 16px, stroke 1.6, currentColor.
// ponytail: factory + static children, no props beyond size — add variants only when needed.
function icon(children: React.ReactNode) {
  return function Icon({ size = 16 }: { size?: number }) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        style={{ display: 'block', flexShrink: 0 }}
      >
        {children}
      </svg>
    )
  }
}

export const IconCamera = icon(
  <>
    <path d="M5.6 4.2 6.5 2.8h3l.9 1.4" />
    <rect x="1.6" y="4.2" width="12.8" height="9" rx="1.5" />
    <circle cx="8" cy="8.7" r="2.4" />
  </>
)

export const IconRecord = icon(
  <circle cx="8" cy="8" r="4.5" fill="currentColor" stroke="none" />
)

export const IconStop = icon(
  <rect x="4" y="4" width="8" height="8" rx="1" fill="currentColor" stroke="none" />
)

export const IconPhone = icon(
  <>
    <rect x="4.5" y="1.5" width="7" height="13" rx="1.5" />
    <path d="M7 12.4h2" />
  </>
)

export const IconFullscreen = icon(
  <path d="M6 2H2v4M10 2h4v4M6 14H2v-4M10 14h4v-4" />
)

export const IconHelp = icon(
  <>
    <circle cx="8" cy="8" r="6.4" />
    <path d="M6.2 6.1a1.8 1.8 0 1 1 2.7 1.6c-.6.35-.9.75-.9 1.4" />
    <circle cx="8" cy="11.5" r="0.6" fill="currentColor" stroke="none" />
  </>
)

// Mini versione del logo: la G stencil con la freccia (design/logo-2026, concept 25/29), piena.
export const IconLogo = icon(
  <path transform="translate(4.5 1) scale(0.02692)" d="M260,170 H188 V100 A28,28 0 0 0 160,72 H100 A28,28 0 0 0 72,100 V420 A28,28 0 0 0 100,448 H160 A28,28 0 0 0 188,420 V332 H164 V372 L92,296 L164,220 V260 H260 V420 A100,100 0 0 1 160,520 H100 A100,100 0 0 1 0,420 V100 A100,100 0 0 1 100,0 H160 A100,100 0 0 1 260,100 Z" fill="currentColor" stroke="none" />
)

export const IconMonitor = icon(
  <>
    <rect x="1.6" y="2.5" width="12.8" height="8.8" rx="1" />
    <path d="M5.5 14h5M8 11.3V14" />
  </>
)

// UI25 — the action glyphs (✎ ✕ ⧉ ↑ ↓ 🖼 🎬 🎞 📷 🧊 ✨ ★ ⬛) drawn on the same grid and stroke

export const IconEdit = icon(
  <>
    <path d="M10.6 2.6l2.8 2.8-7.6 7.6-3.5.7.7-3.5 7.6-7.6Z" />
    <path d="M9.2 4l2.8 2.8" />
  </>
)

export const IconClose = icon(
  <path d="M4 4l8 8M12 4l-8 8" />
)

export const IconDuplicate = icon(
  <>
    <rect x="5.2" y="5.2" width="8.6" height="8.6" rx="1.3" />
    <path d="M10.8 5.2V3.5c0-.7-.6-1.3-1.3-1.3h-6c-.7 0-1.3.6-1.3 1.3v6c0 .7.6 1.3 1.3 1.3h1.7" />
  </>
)

export const IconArrowUp = icon(
  <path d="M8 13.2V2.8M3.8 7 8 2.8 12.2 7" />
)

export const IconArrowDown = icon(
  <path d="M8 2.8v10.4M3.8 9 8 13.2 12.2 9" />
)

export const IconImage = icon(
  <>
    <rect x="1.8" y="2.8" width="12.4" height="10.4" rx="1.3" />
    <circle cx="5.6" cy="6.3" r="1.2" />
    <path d="M1.8 11.4l3.6-3.2 2.8 2.4 2.2-1.8 3.8 3.2" />
  </>
)

export const IconVideo = icon(
  <>
    <rect x="1.8" y="3.6" width="8.8" height="8.8" rx="1.3" />
    <path d="M10.6 6.8l3.6-2.2v6.8l-3.6-2.2" />
  </>
)

// sequence of frames: a film strip
export const IconFrames = icon(
  <>
    <rect x="2.6" y="1.8" width="10.8" height="12.4" rx="1.3" />
    <path d="M5.2 1.8v12.4M10.8 1.8v12.4M2.6 6h2.6M2.6 10h2.6M10.8 6h2.6M10.8 10h2.6" />
  </>
)

export const IconWebcam = icon(
  <>
    <circle cx="8" cy="6.6" r="4.8" />
    <circle cx="8" cy="6.6" r="1.7" />
    <path d="M5.2 14.2h5.6M8 11.4v2.8" />
  </>
)

export const IconCube = icon(
  <>
    <path d="M8 1.8l5.6 3.1v6.2L8 14.2l-5.6-3.1V4.9L8 1.8Z" />
    <path d="M2.4 4.9 8 8l5.6-3.1M8 8v6.2" />
  </>
)

export const IconSparkle = icon(
  <>
    <path d="M6.5 2.5c.4 2.6 1.4 3.6 4 4-2.6.4-3.6 1.4-4 4-.4-2.6-1.4-3.6-4-4 2.6-.4 3.6-1.4 4-4Z" />
    <path d="M12.2 9.6c.2 1.3.7 1.8 2 2-1.3.2-1.8.7-2 2-.2-1.3-.7-1.8-2-2 1.3-.2 1.8-.7 2-2Z" />
  </>
)

export const IconStar = icon(
  <path d="M8 1.9l1.85 3.85 4.2.55-3.07 2.92.77 4.18L8 11.35 4.25 13.4l.77-4.18L1.95 6.3l4.2-.55L8 1.9Z" fill="currentColor" />
)

// projector dark: the monitor with a slash through it
export const IconMonitorOff = icon(
  <>
    <rect x="1.6" y="2.5" width="12.8" height="8.8" rx="1" />
    <path d="M5.5 14h5M8 11.3V14M2.4 1.4l11.2 11.2" />
  </>
)

// UI31 — transport, chevrons and status marks (▶ ◀ ⏸ ❚❚ ▾ ▴ ▸ ⚠ ✓) on the same grid

export const IconPlay = icon(
  <path d="M5 3.2v9.6c0 .5.5.8.9.5l7-4.8c.4-.3.4-.8 0-1.1l-7-4.8c-.4-.2-.9 0-.9.6Z" fill="currentColor" />
)

export const IconPause = icon(
  <path d="M5.2 3.4v9.2M10.8 3.4v9.2" strokeWidth={2.4} />
)

export const IconPrev = icon(
  <>
    <path d="M11.6 3.6v8.8c0 .5-.5.7-.9.5L4.8 8.5c-.4-.3-.4-.7 0-1l5.9-4.4c.4-.2.9 0 .9.5Z" fill="currentColor" />
    <path d="M3.4 3.4v9.2" />
  </>
)

export const IconNext = icon(
  <>
    <path d="M4.4 3.6v8.8c0 .5.5.7.9.5l5.9-4.4c.4-.3.4-.7 0-1L5.3 3.1c-.4-.2-.9 0-.9.5Z" fill="currentColor" />
    <path d="M12.6 3.4v9.2" />
  </>
)

export const IconChevronDown = icon(
  <path d="M4 6l4 4 4-4" />
)

export const IconChevronUp = icon(
  <path d="M4 10l4-4 4 4" />
)

export const IconChevronRight = icon(
  <path d="M6 4l4 4-4 4" />
)

export const IconWarning = icon(
  <>
    <path d="M7.1 2.4c.4-.7 1.4-.7 1.8 0l5.4 9.6c.4.7-.1 1.5-.9 1.5H2.6c-.8 0-1.3-.8-.9-1.5l5.4-9.6Z" />
    <path d="M8 6.2v3" />
    <circle cx="8" cy="11.2" r="0.6" fill="currentColor" stroke="none" />
  </>
)

export const IconCheck = icon(
  <path d="M3.2 8.4l3 3 6.6-6.8" />
)

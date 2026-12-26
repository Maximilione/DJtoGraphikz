import type { CSSProperties as _C, ReactNode } from 'react'
import { NumberInput } from '../NumberInput/NumberInput'

interface SliderRowProps {
  label: string
  value: number
  min: number
  max: number
  step: number
  onChange: (v: number) => void
  title?: string
  /** A read-only percentage instead of the editable number field. */
  percent?: boolean
  suffix?: string
  /** See NumberInput: whose value this is, when the row is reused for another */
  owner?: string
  /** Tooltip for the label, when the short label needs explaining. */
  labelTitle?: string
  /** Double-click on the label goes back to this value — on the label, not the range: the first click of a double on the range moves the live value. */
  reset?: number
  /** Has no effect right now: the value stays readable, nothing moves it */
  disabled?: boolean
  /** One extra affordance after the readout — a mapping chip, and no more. */
  children?: ReactNode
}

/**
 * The one label · slider · number row.
 *
 * There were three: `.slider-row` with a `<NumberInput>`, a `SliderRow`
 * wrapper local to the media panel with its own `.media-slider-row` class, and
 * a bare range next to a `<span class="u-value">` percentage. Same three
 * pieces, three markups, two label widths — so the same control was 74px of
 * label in one panel and 52px in another, on the same screen.
 *
 * A row that carries one extra affordance after the readout — the audio
 * mapping chip — passes it as a child. A row built out of something else
 * entirely (the post-FX chain, with its reorder arrows and no readout) is not
 * this pattern and keeps its own markup.
 */
export function SliderRow({
  label, value, min, max, step, onChange, title, percent = false, suffix = '',
  labelTitle, reset, owner, disabled, children,
}: SliderRowProps) {
  const hint = labelTitle ?? label
  return (
    <div className="slider-row" style={disabled ? { opacity: 0.5 } : undefined}>
      <span className="label" title={reset !== undefined ? `${hint} · doppio clic: torna a ${reset}` : hint}
        style={reset !== undefined ? { userSelect: 'none', cursor: 'default' } : undefined}
        onDoubleClick={reset !== undefined ? () => onChange(reset) : undefined}>{label}</span>
      <input
        type="range"
        min={min} max={max} step={step}
        value={value}
        disabled={disabled}
        title={title}
        aria-label={label}
        style={{ '--p': `${max > min ? Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100)) : 0}%` } as _C}
        onChange={e => onChange(parseFloat(e.target.value))}
      />
      {percent
        ? <span className="u-value">{Math.round(value * 100)}%</span>
        : disabled ? <span className="u-value">{Math.round(value * 100) / 100}</span>
        : <NumberInput value={value} min={min} max={max} step={step} onChange={onChange} suffix={suffix} label={label} owner={owner} />}
      {children}
    </div>
  )
}

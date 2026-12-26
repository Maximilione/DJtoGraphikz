/** One per output: two walls side by side must be told apart at a glance */
const COLORS = ['#00e5ff', '#ffd400', '#ff4fd8', '#5dff5d', '#ff8a30', '#a98bff', '#ff5a5a', '#ffffff']

/** The picture for lining up a projector: output `n` (1 = the projector), w × h pixels. */
export function drawTestCard(ctx: CanvasRenderingContext2D, w: number, h: number, n: number): void {
  const color = COLORS[(n - 1) % COLORS.length]
  const side = Math.min(w, h)
  const box = (inset: number, line: number) => { ctx.lineWidth = line; ctx.strokeRect(inset + line / 2, inset + line / 2, w - 2 * inset - line, h - 2 * inset - line) }
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, w, h)

  ctx.strokeStyle = '#808080'
  ctx.lineWidth = 1
  ctx.beginPath()
  // on the half pixel: a 1 px line is one sharp pixel
  for (let i = 1; i < 16; i++) { const x = Math.round(w * i / 16) + 0.5; ctx.moveTo(x, 0); ctx.lineTo(x, h) }
  for (let i = 1; i < 9; i++) { const y = Math.round(h * i / 9) + 0.5; ctx.moveTo(0, y); ctx.lineTo(w, y) }
  ctx.moveTo(0, 0); ctx.lineTo(w, h); ctx.moveTo(w, 0); ctx.lineTo(0, h)
  ctx.stroke()

  ctx.strokeStyle = '#ffffff'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.arc(w / 2, h / 2, side * 0.4, 0, Math.PI * 2)
  ctx.stroke()
  ctx.lineWidth = 1
  ctx.strokeRect(w * 0.05, h * 0.05, w * 0.9, h * 0.9)
  ctx.strokeStyle = color
  box(0, 2)

  const name = n === 1 ? 'Proiettore' : `Uscita ${n}`
  const size = Math.min(w * 0.08, h * 0.22)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = `700 ${size}px system-ui, sans-serif`
  const tw = ctx.measureText(name).width + size
  ctx.fillStyle = '#000'
  ctx.fillRect((w - tw) / 2, h / 2 - size, tw, size * 2)
  ctx.fillStyle = color
  ctx.fillText(name, w / 2, h / 2 - size * 0.3)
  ctx.font = `500 ${size * 0.5}px system-ui, sans-serif`
  ctx.fillText(`${w}×${h}`, w / 2, h / 2 + size * 0.6)
}

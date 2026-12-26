import React, { useRef, useState } from 'react'

const MAX_SIDE = 256

/**
 * A GIF as a still thumbnail. An <img> keeps decoding every frame at full size
 * for a 32 px box: ten big GIFs in the library cost more than a whole core of
 * the process that runs the engine. The <img> loads (lazily), its first frame
 * goes on a small canvas and the <img> goes away. The canvas keeps the picture's
 * proportions, so the class's object-fit crops it as it did the <img>.
 */
export function GifStill({ src, className, onError }: { src: string; className: string; onError?: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [drawn, setDrawn] = useState(false)
  const still = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget, canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx || !img.naturalWidth) return
    const k = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight))
    canvas.width = Math.max(1, Math.round(img.naturalWidth * k))
    canvas.height = Math.max(1, Math.round(img.naturalHeight * k))
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    setDrawn(true)
  }
  return (
    <>
      <canvas ref={canvasRef} className={className} style={drawn ? undefined : { display: 'none' }} />
      {!drawn && <img className={className} src={src} loading="lazy" decoding="async" alt="" onLoad={still} onError={onError} />}
    </>
  )
}

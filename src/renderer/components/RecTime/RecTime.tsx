import { useEffect, useState } from 'react'

/** Time since it appeared, mm:ss. On its own so that only this re-renders every second, not the App. */
export function RecTime() {
  const [secs, setSecs] = useState(0)
  useEffect(() => {
    const t0 = performance.now()
    const timer = window.setInterval(() => setSecs(Math.floor((performance.now() - t0) / 1000)), 1000)
    return () => clearInterval(timer)
  }, [])
  const two = (n: number) => String(n).padStart(2, '0')
  return <span className="rec-time">{two(Math.floor(secs / 60))}:{two(secs % 60)}</span>
}

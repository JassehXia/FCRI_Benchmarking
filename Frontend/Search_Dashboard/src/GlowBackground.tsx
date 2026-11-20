// The base page's background: large soft shapes of grey, silver and white light, slowly drifting and blending into
// each other (like a modern product page), clearly visible but calm. They lean slightly toward the mouse. CSS does
// the drifting; the mouse only sets two variables, so it never slows the page. Holds still for "reduce motion".
import { useEffect, useRef } from 'react'

export default function GlowBackground({ tone }: { tone: 'light' | 'dark' }) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const el = ref.current!
    let frame = 0, x = 0, y = 0
    // Where the mouse is, from -1 to 1 across the page; applied once per frame
    const onMove = (e: PointerEvent) => {
      x = (e.clientX / window.innerWidth) * 2 - 1
      y = (e.clientY / window.innerHeight) * 2 - 1
      if (!frame) frame = requestAnimationFrame(() => {
        frame = 0
        el.style.setProperty('--mx', x.toFixed(3))
        el.style.setProperty('--my', y.toFixed(3))
      })
    }
    window.addEventListener('pointermove', onMove)
    return () => { window.removeEventListener('pointermove', onMove); cancelAnimationFrame(frame) }
  }, [])

  return <div ref={ref} className={`glow-bg is-${tone}`} aria-hidden="true">
    {/* Each shape sits in a layer that leans toward the mouse by its own amount, so they shift past each other */}
    {[1, 2, 3, 4, 5].map(n => <div key={n} className={`glow-layer glow-layer-${n}`}><span className={`glow-shape glow-${n}`} /></div>)}
  </div>
}

// A color wheel: around the wheel picks the hue, toward the edge makes it more vivid, and the slider below makes it
// lighter or darker. Click or drag anywhere on the wheel.
import { useRef, type PointerEvent as ReactPointerEvent } from 'react'

type Hsl = { h: number; s: number; l: number }

export function hexToHsl(hex: string): Hsl {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2
  if (max === min) return { h: 0, s: 0, l: l * 100 }
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return { h: h * 60, s: s * 100, l: l * 100 }
}
export function hslToHex({ h, s, l }: Hsl) {
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100)
  const f = (n: number) => {
    const k = (n + h / 30) % 12
    const c = l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))
    return Math.round(c * 255).toString(16).padStart(2, '0')
  }
  return `#${f(0)}${f(8)}${f(4)}`
}

export default function ColorWheel({ value, onChange, size = 168, light }: {
  value: string; onChange: (hex: string) => void; size?: number; light: boolean
}) {
  const wheel = useRef<HTMLDivElement>(null)
  const hsl = hexToHsl(value)
  const r = size / 2

  const pick = (e: ReactPointerEvent) => {
    const box = wheel.current!.getBoundingClientRect()
    const dx = e.clientX - box.left - r, dy = e.clientY - box.top - r
    const h = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360
    const s = Math.min(1, Math.hypot(dx, dy) / r) * 100
    onChange(hslToHex({ h, s, l: hsl.l }))
  }
  // Where the current color sits on the wheel
  const angle = (hsl.h * Math.PI) / 180, dist = (hsl.s / 100) * r
  const shade = hsl.l < 50 ? `rgba(0,0,0,${(50 - hsl.l) / 50})` : `rgba(255,255,255,${(hsl.l - 50) / 50})`

  return <div className="flex flex-col items-center gap-3">
    <div ref={wheel} role="slider" aria-label="Color wheel" aria-valuetext={value} tabIndex={0}
      className="relative rounded-full cursor-crosshair touch-none select-none"
      style={{ width: size, height: size, background: 'radial-gradient(circle closest-side, #808080, transparent), conic-gradient(from 90deg, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)' }}
      onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); pick(e) }}
      onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) pick(e) }}
      onKeyDown={e => {
        const step = e.shiftKey ? 15 : 5
        const next = e.key === 'ArrowRight' ? { ...hsl, h: (hsl.h + step) % 360 } : e.key === 'ArrowLeft' ? { ...hsl, h: (hsl.h - step + 360) % 360 }
          : e.key === 'ArrowUp' ? { ...hsl, s: Math.min(100, hsl.s + step) } : e.key === 'ArrowDown' ? { ...hsl, s: Math.max(0, hsl.s - step) } : null
        if (next) { e.preventDefault(); onChange(hslToHex(next)) }
      }}>
      {/* The wheel follows the lightness slider */}
      <span className="pointer-events-none absolute inset-0 rounded-full" style={{ background: shade }} />
      <span className="pointer-events-none absolute h-4 w-4 rounded-full border-2 border-white"
        style={{ left: r + Math.cos(angle) * dist - 8, top: r + Math.sin(angle) * dist - 8, background: value, boxShadow: '0 0 0 1px rgba(0,0,0,.35), 0 2px 6px rgba(0,0,0,.35)' }} />
    </div>
    <label className="flex w-full items-center gap-2 text-[11px]" style={{ color: light ? '#6b6b6b' : '#94a3b8' }}>
      <span>Darker</span>
      <input type="range" min={15} max={85} value={Math.round(hsl.l)} aria-label="Lightness"
        onChange={e => onChange(hslToHex({ ...hsl, l: Number(e.target.value) }))} className="color-wheel-lightness flex-1"
        style={{ background: `linear-gradient(to right, ${hslToHex({ ...hsl, l: 15 })}, ${hslToHex({ ...hsl, l: 50 })}, ${hslToHex({ ...hsl, l: 85 })})` }} />
      <span>Lighter</span>
    </label>
  </div>
}

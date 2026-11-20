// The base page's background (Version B): a surface of light grey dots, like a sheet of fabric seen at an angle,
// rolling in slow folds across the middle of a white page. The dots sit in orderly rows on the surface; the folds bend
// those rows, so where the surface turns away they bunch into darker bands and where it faces you they spread out
// lighter. The sheet fades out at its sides and toward the back.
// The mouse pushes the sheet like a hand moving through water: where it passes, the surface swells (or, moving down,
// is pressed down), and that push spreads out through the wave as one big smooth ripple, slowing and settling the way water does. The surface is
// a small water simulation on the sheet's own grid, so the motion is smooth by nature (nothing switches on or off).
// The dots never leave their rows.
// A click sends a ripple through the sheet. Drawn on a canvas behind the page (it never takes clicks). Holds still for "reduce motion". (Version A, where the mouse knocks dots loose, is saved separately.)
import { useEffect, useRef } from 'react'

const COLS = 140 // dots across the sheet
const ROWS = 52 // rows from front to back
const NEAR = 2, FAR = 5 // depth of the front and back rows
// The water under the dots (in the sheet's own height units; its natural folds rise about ±0.7 each):
const PUSH = 0.011 // how hard the moving mouse pushes the surface (more when it moves faster)
const PUSH_SIZE = 5 // how wide the push is, in dots: wide, so it makes one big ripple rather than many small ones
const WAVE_SPEED = 0.1 // how fast the ripple spreads (slow and gentle)
const CALMING = 0.972 // how much of its motion the water keeps each frame: enough calming that nothing springs back
const SETTLE = 0.00025 // a gentle pull back to the sheet's resting shape, so pushes never pile up into a raised level
const EDGE = 16 // dots from the sheet's edges over which ripples are absorbed softly instead of bouncing back
const SMOOTHING = 0.16 // a little blurring each frame, so the surface stays soft and never grainy
const PUSH_EASE = 0.018 // how gradually the push builds up and lets go (small: it swells in, rather than hitting)
const MAX_SWELL = 0.55 // the surface rises or dips at most about this far (eased toward it, never clipped)
const BUCKETS = 10 // dots are grouped by shade so each group draws in one go

export default function DotsBackground({ paused = false }: {
  /** Holds the wave on its current frame (while the page leaves: a still image blurs smoothly, a moving one stutters) */
  paused?: boolean
} = {}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const pausedRef = useRef(paused)
  pausedRef.current = paused

  useEffect(() => {
    const canvas = canvasRef.current!
    const ctx = canvas.getContext('2d')!
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    let w = 0, h = 0, frame = 0, t = 0
    const target = { x: -9999, y: -9999, on: 0 }
    // Where on the sheet the mouse points (x across, z into the distance), and the ripples it has sent out
    const aim = { x: 0, z: 0, found: false }
    // The water: each dot's extra height, and how fast that height is changing
    const water = new Float32Array(COLS * ROWS), waterSpeed = new Float32Array(COLS * ROWS), blurred = new Float32Array(COLS * ROWS)
    const aimCell = { c: 0, r: 0 }
    // The push itself, eased: where it is (gliding after the mouse) and how strong it is (building up and letting go
    // gradually), so a touch swells the surface smoothly instead of striking it
    const pushAt = { c: 0, r: 0 }
    let pushLevel = 0
    // Which way the mouse is pushing: +1 lifts the sheet (moving up or sideways), -1 presses it down (moving down)
    let pushWay = 1
    let lastMouse = { x: NaN, y: NaN }
    let lastAim = { c: NaN, r: NaN }
    const ripples: { x: number; y: number; age: number }[] = []
    const paths: Path2D[] = []
    const lastY = new Float32Array(COLS) // each column's previous row on screen, to see how bunched the rows are
    const topY = new Float32Array(COLS) // each column's highest point so far: anything below it is behind a fold
    const topBase = new Float32Array(COLS) // the same on the plain sheet, so the mouse only ever aims at what is visible

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      w = canvas.clientWidth; h = canvas.clientHeight
      canvas.width = w * dpr; canvas.height = h * dpr
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      if (still) draw()
    }

    // The sheet's height at a point (x across, z into the distance): broad folds crossing each other, drifting slowly
    const height = (x: number, z: number) =>
      Math.sin(x * 2.0 + t * 0.32) * (0.7 + 0.3 * Math.cos(z * 1.3 - t * 0.2))
      + Math.sin(x * 0.9 - z * 2.1 + t * 0.26) * 0.5
      // Smaller ripples riding across the big folds, at different angles and speeds
      + Math.sin(x * 3.4 - z * 1.6 + t * 0.42) * 0.22
      + Math.sin(x * 2.6 + z * 2.8 - t * 0.37) * 0.16
      + Math.sin(x * 4.4 - z * 0.7 + t * 0.55) * 0.11
      + Math.sin(x * 1.4 + z * 3.9 - t * 0.31) * 0.12

    // One step of the water: the mouse pushes, then every point is pulled toward its neighbours (which is what makes a
    // push spread as a ripple), loses a little motion, and is softened slightly
    const stepWater = () => {
      // The push: a broad, smooth swell where the mouse is, stronger the faster it moves across the sheet. Moving up
      // or sideways lifts the sheet; moving down presses it down. The direction eases over, so it never flips sharply
      let wanted = 0
      if (target.on && aim.found) {
        const moved = Number.isNaN(lastAim.c) ? 0 : Math.hypot(aimCell.c - lastAim.c, (aimCell.r - lastAim.r) * 2)
        if (!Number.isNaN(lastMouse.x)) {
          const dx = target.x - lastMouse.x, dy = target.y - lastMouse.y, d = Math.hypot(dx, dy)
          const way = Math.max(-1, Math.min(1, (-dy + Math.abs(dx) * 0.6) / d))
          // Follows the mouse's direction within a few frames; starting fresh (no push going yet) it takes it at once
          if (d > 0.5) pushWay = Math.abs(pushLevel) < 1e-4 ? way : pushWay + (way - pushWay) * 0.35
        }
        lastMouse = { x: target.x, y: target.y }
        // (pressing down is boosted a little, so it reads as strongly as lifting)
        wanted = PUSH * Math.min(moved, 8) * pushWay * (pushWay < 0 ? 1.9 : 1)
        if (Math.abs(pushLevel) < 1e-5) { pushAt.c = aimCell.c; pushAt.r = aimCell.r }
        lastAim = { c: aimCell.c, r: aimCell.r }
      } else { lastAim = { c: NaN, r: NaN }; lastMouse = { x: NaN, y: NaN } }
      pushLevel += (wanted - pushLevel) * PUSH_EASE
      pushAt.c += (aimCell.c - pushAt.c) * 0.12
      pushAt.r += (aimCell.r - pushAt.r) * 0.12
      if (Math.abs(pushLevel) > 1e-5) {
        const reach = PUSH_SIZE * 3
        for (let r = Math.max(0, Math.round(pushAt.r - reach / 2)); r <= Math.min(ROWS - 1, pushAt.r + reach / 2); r++) {
          for (let c = Math.max(0, Math.round(pushAt.c - reach)); c <= Math.min(COLS - 1, pushAt.c + reach); c++) {
            const dc = c - pushAt.c, dr = (r - pushAt.r) * 2
            waterSpeed[r * COLS + c] += pushLevel * Math.exp(-(dc * dc + dr * dr) / (2 * PUSH_SIZE * PUSH_SIZE))
          }
        }
      }
      // Rows sit about twice as far apart on the sheet as columns, so neighbours along a column count a quarter as much
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          const i = r * COLS + c, here = water[i]
          const left = c > 0 ? water[i - 1] : here, right = c < COLS - 1 ? water[i + 1] : here
          const front = r > 0 ? water[i - COLS] : here, back = r < ROWS - 1 ? water[i + COLS] : here
          const pull = (left + right - 2 * here) + (front + back - 2 * here) / 4
          // Near the edges, ripples are calmed more, so they fade out there instead of bouncing back across the sheet
          const edge = Math.min(c, COLS - 1 - c, (r) * 2, (ROWS - 1 - r) * 2)
          const soak = edge >= EDGE ? 0 : (1 - edge / EDGE) ** 2
          waterSpeed[i] = (waterSpeed[i] + WAVE_SPEED * pull - (SETTLE + soak * 0.03) * here) * (CALMING - soak * 0.12)
        }
      }
      for (let i = 0; i < water.length; i++) water[i] += waterSpeed[i]
      // Soften: each point blends a little with its neighbours
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          const i = r * COLS + c, here = water[i]
          const around = ((c > 0 ? water[i - 1] : here) + (c < COLS - 1 ? water[i + 1] : here)
            + (r > 0 ? water[i - COLS] : here) + (r < ROWS - 1 ? water[i + COLS] : here)) / 4
          blurred[i] = here + (around - here) * SMOOTHING
        }
      }
      water.set(blurred)
    }

    const draw = () => {
      ctx.clearRect(0, 0, w, h)
      for (let b = 0; b < BUCKETS; b++) paths[b] = new Path2D()
      topY.fill(Infinity)
      topBase.fill(Infinity)
      // Camera set so the front row sits about 85% down the page and the back row about 24% down
      const f = h, camera = 2.1, horizon = -0.235 * h, lift = 0.72
      const rowStep = ((0.85 - 0.24) * h) / ROWS // the usual distance between rows on screen
      // Finding the spot on the sheet nearest the mouse (on the sheet as it would be without the mouse's fold)
      let nearest = Infinity
      aim.found = false
      for (let r = 0; r < ROWS; r++) {
        const v = r / (ROWS - 1) // 0 front .. 1 back
        const z = NEAR + (FAR - NEAR) * v
        const scale = f / z
        const back = 1 - v * 0.35 // a little fainter toward the back
        for (let c = 0; c < COLS; c++) {
          const u = c / (COLS - 1) // 0 left .. 1 right
          const x = (u - 0.5) * 4.2
          const sx = w / 2 + (u - 0.5) * w * (1.02 + 0.12 * (1 - v))
          const base = height(x, z)
          // The mouse aims at the nearest visible spot (never the hidden far side of a fold, which made ripples jump)
          const by = horizon + (camera - base * lift) * scale
          if (by < topBase[c]) {
            topBase[c] = by
            if (target.on) {
              const d2 = (sx - target.x) ** 2 + (by - target.y) ** 2
              if (d2 < nearest) { nearest = d2; aim.x = x; aim.z = z; aimCell.c = c; aimCell.r = r }
            }
          }
          // The water is part of the sheet's shape, so it bends, shades and hides exactly like its folds; big swells
          // ease toward MAX_SWELL rather than being cut off
          const wv = water[r * COLS + c]
          const added = still ? 0 : MAX_SWELL * Math.tanh(wv / MAX_SWELL)
          let sy = horizon + (camera - (base + added) * lift) * scale
          // Bunched rows (the surface turning away) read darker; spread rows (facing you) lighter
          const gap = r === 0 ? rowStep : lastY[c] - sy
          lastY[c] = sy
          // The far side of a fold is hidden behind its crest, as on a real surface. Dots right at the crest's edge
          // fade in and out over a pixel or two instead of popping as the sheet moves
          const behind = sy - topY[c]
          if (behind > 1.5) continue
          const showing = behind > -1 ? (1.5 - behind) / 2.5 : 1
          topY[c] = Math.min(topY[c], sy)
          const bunch = Math.max(0, Math.min(1, 1.55 - (gap / rowStep) * 0.9))
          // Soft fade at the left and right edges
          const side = Math.min(1, u / 0.16, (1 - u) / 0.16)
          let shade = Math.min(1, (0.5 + 0.6 * bunch) * back * side) * showing
          const size = 0.92 + 0.45 * (1 - v)
          let dy = 0
          for (const rp of ripples) {
            const d = Math.hypot(sx - rp.x, sy - rp.y), ring = rp.age * 7
            const near = Math.max(0, 1 - Math.abs(d - ring) / 28) * (1 - rp.age / 110)
            if (near > 0) { dy -= near * 10; shade = Math.min(1, shade + near * 0.3) }
          }
          const py = sy + dy
          if (shade < 0.04 || py < -4 || py > h + 4) continue
          const bucket = Math.min(BUCKETS - 1, Math.floor(shade * BUCKETS))
          paths[bucket].moveTo(sx + size, py)
          paths[bucket].arc(sx, py, size, 0, Math.PI * 2)
        }
      }
      // The mouse counts as over the sheet only when it is near a dot (not out on the white page)
      aim.found = nearest < 40 * 40
      // One light grey, from barely there to soft
      for (let b = 0; b < BUCKETS; b++) {
        ctx.fillStyle = `rgba(176, 181, 188, ${0.11 + ((b + 0.5) / BUCKETS) * 0.43})`
        ctx.fill(paths[b])
      }
    }

    const loop = () => {
      if (pausedRef.current) { frame = requestAnimationFrame(loop); return }
      t += 1 / 60
      stepWater()
      for (let i = ripples.length - 1; i >= 0; i--) if (++ripples[i].age > 110) ripples.splice(i, 1)
      draw()
      frame = requestAnimationFrame(loop)
    }
    const onMove = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect()
      target.x = e.clientX - r.left; target.y = e.clientY - r.top
      target.on = 1
    }
    const onLeave = () => { target.on = 0 }
    // A click on the background itself (not on an account or the form) sends a ripple
    const onDown = (e: PointerEvent) => {
      if ((e.target as HTMLElement).closest('button, input, a, label, form, li')) return
      const r = canvas.getBoundingClientRect()
      ripples.push({ x: e.clientX - r.left, y: e.clientY - r.top, age: 0 })
    }

    resize()
    window.addEventListener('resize', resize)
    if (!still) {
      window.addEventListener('pointermove', onMove)
      document.documentElement.addEventListener('pointerleave', onLeave)
      window.addEventListener('pointerdown', onDown)
      frame = requestAnimationFrame(loop)
    }
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', resize)
      window.removeEventListener('pointermove', onMove)
      document.documentElement.removeEventListener('pointerleave', onLeave)
      window.removeEventListener('pointerdown', onDown)
    }
  }, [])

  return <canvas ref={canvasRef} className="dots-background" aria-hidden="true" />
}

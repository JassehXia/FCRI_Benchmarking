// Windowed rendering for long tables: the scroll area is sized for every row, but only the rows in
// view (plus a margin) are drawn. Spacer rows of height padTop / padBottom stand in for the rest.
import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * `scale` is the CSS zoom applied to the table, if any: rows are measured and scrolled in on-screen
 * pixels, and the spacer heights are converted back into the table's own (unzoomed) pixels.
 */
export function useVirtualRows(count: number, { estimate = 36, overscan = 12, scale = 1 }: { estimate?: number; overscan?: number; scale?: number } = {}) {
  const [el, setEl] = useState<HTMLElement | null>(null)
  const [scrollTop, setScrollTop] = useState(0)
  const [viewport, setViewport] = useState(800)
  // Rows must share one height. It is measured from a drawn row and kept in the table's own
  // (unzoomed) pixels, so a zoom change rescales it without waiting for a new measurement.
  const [baseRowHeight, setBaseRowHeight] = useState(estimate)
  const scaleRef = useRef(scale)
  scaleRef.current = scale
  const rowHeight = baseRowHeight * scale

  useEffect(() => {
    if (!el) return
    const update = () => {
      setScrollTop(el.scrollTop)
      setViewport(el.clientHeight)
    }
    update()
    el.addEventListener('scroll', update, { passive: true })
    const resize = new ResizeObserver(update)
    resize.observe(el)
    return () => {
      el.removeEventListener('scroll', update)
      resize.disconnect()
    }
  }, [el])

  // Heights measured so far, newest last: used to spot a flip-flop (see measureRow)
  const measured = useRef<number[]>([])

  /** Ref for one drawn row (e.g. the first); keeps the row height in step with the real one. */
  const measureRow = useCallback((row: HTMLElement | null) => {
    if (!row) return
    const h = row.getBoundingClientRect().height / scaleRef.current
    if (!(h > 0)) return
    setBaseRowHeight(prev => {
      if (Math.abs(prev - h) <= 0.5) return prev
      // One row taller than the rest would make the height flip between two values as the first drawn row
      // changes (each flip moves which row is first), an endless update loop. Back to a height just left:
      // settle on the larger of the two and stop.
      const seen = measured.current
      const flipFlop = seen.length >= 2 && Math.abs(seen[seen.length - 2] - h) <= 0.5
      if (flipFlop) return Math.max(prev, h)
      measured.current = [...seen.slice(-2), h]
      return h
    })
  }, [])

  const scrollToTop = useCallback(() => {
    if (el) el.scrollTop = 0
  }, [el])

  const end = Math.min(count, Math.ceil((scrollTop + viewport) / rowHeight) + overscan)
  const start = Math.min(Math.max(0, Math.floor(scrollTop / rowHeight) - overscan), end)
  return {
    /** Ref for the scrolling element that contains the table. */
    scrollRef: setEl,
    measureRow,
    scrollToTop,
    start,
    end,
    padTop: (start * rowHeight) / scale,
    padBottom: ((count - end) * rowHeight) / scale,
  }
}

/**
 * Fixed column widths for a windowed table. A table sizes columns from the rows it draws, so with only
 * some rows drawn the columns would shift while scrolling; instead each column is sized once from its
 * longest value in every row (and its header label), within [min, max] characters, plus `padding` pixels.
 */
export function columnWidths(
  rows: Record<string, unknown>[],
  columns: string[],
  text: (row: Record<string, unknown>, column: string) => string,
  { min = 4, max = 32, padding = 16, headerExtra = 2, label = (column: string) => column }: { min?: number; max?: number; padding?: number; headerExtra?: number; label?: (column: string) => string } = {},
): Record<string, string> {
  const widths: Record<string, string> = {}
  for (const column of columns) {
    let longest = label(column).length + headerExtra
    for (const row of rows) {
      const length = text(row, column).length
      if (length > longest) longest = length
      if (longest >= max) break
    }
    widths[column] = `calc(${Math.min(max, Math.max(min, longest))}ch + ${padding}px)`
  }
  return widths
}

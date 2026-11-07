// Saved slides: views the user keeps from Seat Insights and the graph builder, exported together as one PowerPoint.
// Each slide is a snapshot (data at save time), so later filter changes don't alter it. Kept in this browser only.
import { useSyncExternalStore } from 'react'

export type SlideChart = {
  type: 'bar' | 'line' | 'pie'
  labels: string[]
  series: { name: string, values: number[] }[]
  colors: string[]          // per series (bar/line) or per slice (pie), '#rrggbb'
  stacked?: boolean
  unit?: '%'
}
export type SlideTable = { headers: string[], rows: string[][], fills?: (string | null)[][] }
export type SlideImage = { src: string, width: number, height: number }
export type Slide = {
  id: string, title: string, subtitle: string, origin: 'Executive Overview' | 'Seat Insights' | 'Graph builder' | 'Market & Trends' | 'Feature pictures', savedAt: string,
  note?: string, chart?: SlideChart, table?: SlideTable, image?: SlideImage,
  caption?: string,         // small line under a picture: which car and feature it shows
}

const KEY = 'fcri-saved-slides'
const listeners = new Set<() => void>()
let slides: Slide[] = read()

function read(): Slide[] {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') } catch { return [] }
}
function write(next: Slide[]) {
  try { localStorage.setItem(KEY, JSON.stringify(next)) } catch {
    throw new Error('Browser storage is full. Export or remove some saved slides first.')
  }
  slides = next
  listeners.forEach(l => l())
}
window.addEventListener('storage', e => { if (e.key === KEY) { slides = read(); listeners.forEach(l => l()) } })

export function useSlides() {
  return useSyncExternalStore(cb => { listeners.add(cb); return () => listeners.delete(cb) }, () => slides)
}
export function saveSlide(slide: Omit<Slide, 'id' | 'savedAt'>) {
  write([...slides, { ...slide, id: crypto.randomUUID(), savedAt: new Date().toISOString() }])
}
export const removeSlide = (id: string) => write(slides.filter(s => s.id !== id))
export const clearSlides = () => write([])
export function moveSlide(id: string, by: -1 | 1) {
  const i = slides.findIndex(s => s.id === id), j = i + by
  if (i < 0 || j < 0 || j >= slides.length) return
  const next = [...slides];
  [next[i], next[j]] = [next[j], next[i]]
  write(next)
}

/** A picture of any part of the page (custom visuals that PowerPoint has no chart type for). */
export async function snapshot(el: HTMLElement): Promise<SlideImage> {
  const { toJpeg } = await import('html-to-image')
  // JPEG keeps saved slides small enough for browser storage.
  const src = await toJpeg(el, { quality: 0.9, pixelRatio: 1.5, backgroundColor: '#ffffff' })
  return { src, width: el.scrollWidth, height: el.scrollHeight }
}

// ---- PowerPoint -------------------------------------------------------------------------
const RED = 'C0392B', INK = '1D211E', INK2 = '5B625C'
const hex = (color: string) => color.replace('#', '').slice(0, 6).toUpperCase()

export async function exportDeck(list: Slide[], fileName = 'Seat benchmarking') {
  const { default: PptxGenJS } = await import('pptxgenjs')
  const pptx = new PptxGenJS()
  pptx.layout = 'LAYOUT_WIDE' // 13.33 x 7.5 in
  pptx.title = fileName
  const W = 13.33, M = 0.5, TOP = 1.45, BOTTOM = 6.75

  const cover = pptx.addSlide()
  cover.addShape('rect', { x: 0, y: 0, w: 0.18, h: 7.5, fill: { color: RED } })
  cover.addText(fileName, { x: 0.8, y: 2.6, w: 11, h: 1, fontSize: 36, bold: true, color: INK })
  cover.addText(`${list.length} slide${list.length === 1 ? '' : 's'} · ${new Date().toLocaleDateString()}`, { x: 0.8, y: 3.6, w: 11, h: 0.5, fontSize: 16, color: INK2 })

  for (const s of list) {
    const slide = pptx.addSlide()
    slide.addShape('rect', { x: 0, y: 0, w: W, h: 0.08, fill: { color: RED } })
    slide.addText(s.title, { x: M, y: 0.3, w: W - 2 * M, h: 0.6, fontSize: 24, bold: true, color: INK })
    if (s.subtitle) slide.addText(s.subtitle, { x: M, y: 0.88, w: W - 2 * M, h: 0.4, fontSize: 12, color: INK2 })
    const footer = [`${s.origin} · saved ${new Date(s.savedAt).toLocaleDateString()}`, s.note].filter(Boolean).join('   ·   ')
    slide.addText(footer, { x: M, y: 6.95, w: W - 2 * M, h: 0.35, fontSize: 9, color: INK2 })
    const box = { x: M, y: TOP, w: W - 2 * M, h: BOTTOM - TOP }

    if (s.chart) {
      const c = s.chart
      const data = c.series.map(series => ({ name: series.name, labels: c.labels, values: series.values }))
      const pie = c.type === 'pie'
      slide.addChart(pie ? pptx.ChartType.doughnut : c.type === 'line' ? pptx.ChartType.line : pptx.ChartType.bar, data, {
        ...box, chartColors: c.colors.map(hex), showLegend: pie || c.series.length > 1, legendPos: 'b', legendFontSize: 11,
        barGrouping: c.stacked ? 'stacked' : 'clustered', barGapWidthPct: 60,
        showValue: !pie && c.labels.length <= 12, showPercent: pie, dataLabelFontSize: 10,
        dataLabelFormatCode: c.unit === '%' ? '0"%"' : '#,##0.##', dataLabelColor: c.stacked ? 'FFFFFF' : INK,
        catAxisLabelFontSize: 11, valAxisLabelFontSize: 10, valAxisMaxVal: c.unit === '%' && c.stacked ? 100 : undefined,
        valGridLine: { color: 'E6E9E5', size: 0.5 }, catGridLine: { style: 'none' },
      })
    } else if (s.table) {
      const t = s.table
      const cell = (text: string, fill?: string | null, header = false) => ({
        text, options: { bold: header, color: header ? 'FFFFFF' : INK, fill: { color: header ? RED : fill ? hex(fill) : 'FFFFFF' } },
      })
      const rows = [t.headers.map(h => cell(h, null, true)), ...t.rows.map((r, i) => r.map((v, j) => cell(v, t.fills?.[i]?.[j])))]
      slide.addTable(rows, {
        x: M, y: TOP, w: W - 2 * M, fontSize: t.headers.length > 10 ? 8 : 10, border: { type: 'solid', color: 'E6E9E5', pt: 0.5 },
        autoPage: true, autoPageRepeatHeader: true, autoPageHeaderRows: 1, autoPageSlideStartY: TOP, newSlideStartY: TOP,
      })
    } else if (s.image) {
      // Fit inside the content box (less a line for the caption), keeping the picture's proportions.
      const room = s.caption ? box.h - 0.5 : box.h
      const scale = Math.min(box.w / s.image.width, room / s.image.height)
      const w = s.image.width * scale, h = s.image.height * scale
      slide.addImage({ data: s.image.src, x: M + (box.w - w) / 2, y: TOP, w, h })
      if (s.caption) slide.addText(s.caption, { x: M, y: TOP + h + 0.08, w: box.w, h: 0.4, fontSize: 12, color: INK2, align: 'center' })
    }
  }
  await pptx.writeFile({ fileName: `${fileName}.pptx` })
}

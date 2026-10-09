// Client-side export of the current graph (PNG/SVG) and table (CSV); no screenshot needed.
export type LegendItem = { label: string; color: string }

const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'chart'

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// Recharts draws one <svg class="recharts-surface"> inside the container.
function chartSvg(container: HTMLElement) {
  const svg = container.querySelector<SVGSVGElement>('svg.recharts-surface')
  if (!svg) throw new Error('No chart to export.')
  const { width, height } = svg.getBoundingClientRect()
  const clone = svg.cloneNode(true) as SVGSVGElement
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  clone.setAttribute('width', String(width))
  clone.setAttribute('height', String(height))
  clone.style.fontFamily = getComputedStyle(svg).fontFamily
  return { clone, width, height }
}

export function exportSvg(container: HTMLElement, title: string) {
  const { clone } = chartSvg(container)
  download(new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml' }), `${slug(title)}.svg`)
}

export async function exportPng(container: HTMLElement, title: string, legend: LegendItem[] = []) {
  const canvas = await renderChart(container, title, legend)
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
  if (blob) download(blob, `${slug(title)}.png`)
}

/** The chart with its title and legend as a JPEG data URL, for saved slides. */
export async function chartImage(container: HTMLElement, title: string, legend: LegendItem[] = []) {
  const canvas = await renderChart(container, title, legend)
  return { src: canvas.toDataURL('image/jpeg', 0.92), width: canvas.width, height: canvas.height }
}

async function renderChart(container: HTMLElement, title: string, legend: LegendItem[]) {
  const { clone, width, height } = chartSvg(container)
  const image = new Image()
  image.src = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml' }))
  await image.decode()

  const scale = 2
  const pad = 24
  const titleH = 40
  const font = getComputedStyle(container).fontFamily
  const measure = document.createElement('canvas').getContext('2d')!
  measure.font = `13px ${font}`
  // Lay the legend out in wrapped rows under the chart.
  const rows: { item: LegendItem; x: number; y: number }[] = []
  let x = pad
  let y = 0
  for (const item of legend) {
    const w = 18 + measure.measureText(item.label).width + 20
    if (x + w > width + pad && x > pad) { x = pad; y += 22 }
    rows.push({ item, x, y })
    x += w
  }
  const legendH = legend.length ? y + 22 + 12 : 0

  const canvas = document.createElement('canvas')
  canvas.width = (width + pad * 2) * scale
  canvas.height = (titleH + height + legendH + pad * 2) * scale
  const ctx = canvas.getContext('2d')!
  ctx.scale(scale, scale)
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = '#1d211e'
  ctx.font = `600 18px ${font}`
  ctx.textBaseline = 'middle'
  ctx.fillText(title, pad, pad + titleH / 2 - 6)
  ctx.drawImage(image, pad, pad + titleH, width, height)
  URL.revokeObjectURL(image.src)

  const legendTop = pad + titleH + height + 12
  ctx.font = `13px ${font}`
  for (const { item, x, y } of rows) {
    ctx.fillStyle = item.color
    ctx.fillRect(x, legendTop + y, 12, 12)
    ctx.fillStyle = '#414842'
    ctx.fillText(item.label, x + 18, legendTop + y + 6)
  }

  return canvas
}

export function exportCsv(title: string, headers: string[], rows: string[][]) {
  const cell = (value: string) => /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
  const text = [headers, ...rows].map(row => row.map(cell).join(',')).join('\n')
  download(new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' }), `${slug(title)}.csv`)
}

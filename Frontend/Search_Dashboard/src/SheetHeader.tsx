// Toolbar shared by the main Database page and SubSet pages, so moving between them is seamless:
// same leading box, title and subtitle placement, Data / Graphs switch, and download button.
import { useCallback, useState, type ReactNode } from 'react'
import { BarChart3, Download, Table2, ZoomIn, ZoomOut } from 'lucide-react'

export type SheetView = 'data' | 'graphs'

export default function SheetHeader({
  leading,
  title,
  subtitle,
  view,
  onViewChange,
  actions,
  children,
  below,
}: {
  /** Icon in the leading box; with onClick the box is a button (e.g. back). */
  leading: { icon: ReactNode; label: string; onClick?: () => void; tone?: 'brand' }
  title: ReactNode
  /** Omitted on pages without record counts (e.g. Data Isolation). */
  subtitle?: string
  /** Omit both to hide the Data / Graphs switch. */
  view?: SheetView
  onViewChange?: (view: SheetView) => void
  actions?: ReactNode
  children?: ReactNode
  /** Optional full-width row under the title and actions (e.g. the Database filters); it stays pinned with the header. */
  below?: ReactNode
}) {
  return (
    <header className="sheet-header" data-tour="page-header">
      <div className="sheet-header-main">
        {leading.onClick ? (
          <button type="button" className="sheet-lead is-button" onClick={leading.onClick} aria-label={leading.label} title={leading.label}>
            {leading.icon}
          </button>
        ) : (
          <span className={`sheet-lead${leading.tone === 'brand' ? ' is-brand' : ''}`} aria-hidden="true">{leading.icon}</span>
        )}
        <div className="sheet-heading">
          {typeof title === 'string' ? <div className="sheet-title">{title}</div> : title}
          {subtitle && <div className="sheet-subtitle">{subtitle}</div>}
        </div>
        {view && onViewChange && <div className="sheet-view-switch" role="group" aria-label="View" data-tour="page-view-switch">
          <button type="button" aria-pressed={view === 'data'} onClick={() => onViewChange('data')}>
            <Table2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Data</span>
          </button>
          <button type="button" aria-pressed={view === 'graphs'} onClick={() => onViewChange('graphs')}>
            <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Graphs</span>
          </button>
        </div>}
      </div>
      {/* Optional middle content, between the title and the actions (e.g. the Database filters) */}
      {children && <div className="sheet-header-middle" data-tour="page-filters">{children}</div>}
      {actions && <div className="sheet-header-actions" data-tour="page-actions">{actions}</div>}
      {below && <div className="sheet-header-below" data-tour="page-filters">{below}</div>}
    </header>
  )
}

export function SheetDownloadButton({ onClick, label = 'Download CSV' }: { onClick: () => void; label?: string }) {
  return (
    <button type="button" className="sheet-action" onClick={onClick} data-tour="download-csv">
      <Download className="h-3.5 w-3.5" aria-hidden="true" />
      <span>{label}</span>
    </button>
  )
}

const MIN_ZOOM = 0.5
const MAX_ZOOM = 2
const ZOOM_STEP = 0.1
const clampZoom = (z: number) => Math.round(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z)) * 100) / 100

/**
 * Zoom for a data table: `zoom` is applied to the table (CSS zoom), `wheelRef` goes on its scroll
 * area so Ctrl/⌘ + scroll and trackpad pinch zoom the table instead of the whole page.
 */
export function useSheetZoom() {
  const [zoom, setZoom] = useState(1)
  const wheelRef = useCallback((el: HTMLElement | null) => {
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      setZoom(z => clampZoom(z * Math.exp(-e.deltaY * 0.01)))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])
  return {
    zoom,
    wheelRef,
    zoomIn: () => setZoom(z => clampZoom(z + ZOOM_STEP)),
    zoomOut: () => setZoom(z => clampZoom(z - ZOOM_STEP)),
    reset: () => setZoom(1),
  }
}

/** − / percentage / + control for the toolbar; clicking the percentage resets to 100%. */
export function SheetZoomControls({ zoom, zoomIn, zoomOut, reset }: Pick<ReturnType<typeof useSheetZoom>, 'zoom' | 'zoomIn' | 'zoomOut' | 'reset'>) {
  return (
    <div className="sheet-zoom" role="group" aria-label="Table zoom" data-tour="table-zoom">
      <button type="button" onClick={zoomOut} disabled={zoom <= MIN_ZOOM} aria-label="Zoom out" title="Zoom out (Ctrl/⌘ + scroll)">
        <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      <button type="button" onClick={reset} className="sheet-zoom-level" title="Reset to 100%" aria-label={`Zoom ${Math.round(zoom * 100)}%, reset to 100%`}>
        {Math.round(zoom * 100)}%
      </button>
      <button type="button" onClick={zoomIn} disabled={zoom >= MAX_ZOOM} aria-label="Zoom in" title="Zoom in (Ctrl/⌘ + scroll)">
        <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  )
}

/** Saves rows as a CSV file named `<name>_<date>.csv`. */
export function downloadCsv(name: string, columns: string[], rows: Record<string, unknown>[]) {
  const text = (v: unknown) => (v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v))
  const esc = (v: unknown) => `"${text(v).replace(/"/g, '""')}"`
  const csv = [columns.map(esc).join(','), ...rows.map(r => columns.map(c => esc(r[c])).join(','))].join('\n')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `${name.replace(/[^\w-]+/g, '_') || 'data'}_${new Date().toISOString().slice(0, 10)}.csv`
  link.click()
  URL.revokeObjectURL(url)
}

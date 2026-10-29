// Spreadsheet view of every collected record and field; "Create sections" leads into the graph gallery.
import { useCallback, useMemo, useState } from 'react'
import { Database, LayoutGrid, Search } from 'lucide-react'
import { fullLabel, isFeatureKey, type Row } from './features'
import SheetHeader, { SheetDownloadButton, SheetZoomControls, downloadCsv, useSheetZoom } from './SheetHeader'
import { columnWidths, useVirtualRows } from './useVirtualRows'

const LEAD_COLUMNS = ['maker', 'model', 'my', 'trim', 'pt', 'class', 'msrp']

/** Spreadsheet column letters: 0 → A, 25 → Z, 26 → AA. */
function columnLetter(index: number) {
  let s = ''
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s
  return s
}

const cellText = (value: unknown) => (value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value))

export default function DatabaseView({ rows, onCreateSections }: { rows: Row[]; onCreateSections: () => void }) {
  const [search, setSearch] = useState('')
  const [sortKey, setSortKey] = useState<string | null>(null)
  const [sortDesc, setSortDesc] = useState(false)
  const [selected, setSelected] = useState<{ row: number; col: number } | null>(null)
  const sheetZoom = useSheetZoom()

  const columns = useMemo(() => {
    const keys = new Set<string>()
    rows.forEach(r => Object.keys(r).forEach(k => keys.add(k)))
    const lead = LEAD_COLUMNS.filter(k => keys.has(k))
    return [...lead, ...[...keys].filter(k => !lead.includes(k))]
  }, [rows])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    const hits = q ? rows.filter(r => columns.some(c => cellText(r[c]).toLowerCase().includes(q))) : rows
    if (!sortKey) return hits
    return [...hits].sort((a, b) => {
      const x = cellText(a[sortKey]), y = cellText(b[sortKey])
      if (!x !== !y) return x ? -1 : 1
      const nx = Number(x), ny = Number(y)
      const cmp = !Number.isNaN(nx) && !Number.isNaN(ny) ? nx - ny : x.localeCompare(y)
      return sortDesc ? -cmp : cmp
    })
  }, [rows, columns, search, sortKey, sortDesc])

  // One continuous list: only the rows scrolled into view are drawn (zoom-aware)
  const virtual = useVirtualRows(filtered.length, { scale: sheetZoom.zoom })
  const gridRef = useCallback((el: HTMLElement | null) => {
    virtual.scrollRef(el)
    return sheetZoom.wheelRef(el)
  }, [virtual.scrollRef, sheetZoom.wheelRef])
  const widths = useMemo(() => columnWidths(rows, columns, (r, c) => cellText(r[c]), { padding: 0 }), [rows, columns])
  const selectedKey = selected ? columns[selected.col] : null
  const selectedValue = selected && selectedKey ? cellText(filtered[selected.row]?.[selectedKey]) : ''

  function sortBy(key: string) {
    if (sortKey === key) setSortDesc(d => !d)
    else { setSortKey(key); setSortDesc(false) }
    virtual.scrollToTop()
  }

  return (
    <div className="database-view h-full flex flex-col bg-white text-slate-800 font-sans select-text overflow-hidden">
      {/* Toolbar shared with SubSet pages; "Graphs" leads into Data Isolation */}
      <SheetHeader
        leading={{ icon: <Database className="h-4 w-4" />, label: 'Database' }}
        title="Database"
        subtitle={`${filtered.length} of ${rows.length} records · ${columns.length} fields`}
        view="data"
        onViewChange={next => { if (next === 'graphs') onCreateSections() }}
        actions={<>
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search all fields..."
              value={search}
              onChange={e => { setSearch(e.target.value); virtual.scrollToTop(); setSelected(null) }}
              className="sheet-search"
            />
          </div>
          <SheetZoomControls {...sheetZoom} />
          <SheetDownloadButton onClick={() => downloadCsv('fcri_database', columns, filtered)} />
          <button type="button" onClick={onCreateSections} className="sheet-action is-primary">
            <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Create sections</span>
          </button>
        </>}
      />

      {/* Formula bar: the selected cell's reference and full value */}
      <div className="flex items-center border-b border-slate-200 text-xs shrink-0">
        <div className="w-24 shrink-0 border-r border-slate-200 px-2 py-1 text-center font-mono text-slate-600">
          {selected ? `${columnLetter(selected.col)}${selected.row + 1}` : ''}
        </div>
        <div className="px-2 font-mono italic text-slate-400">fx</div>
        <div className="min-w-0 flex-1 truncate px-2 py-1 font-mono" title={selectedValue}>
          {selectedKey && <span className="mr-2 text-slate-400">{selectedKey}:</span>}
          {selectedValue}
        </div>
      </div>

      {/* Grid */}
      <div ref={gridRef} className="flex-1 overflow-auto">
        {rows.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">No records loaded yet.</div>
        ) : (
          <table className="border-separate border-spacing-0 text-xs" style={{ zoom: sheetZoom.zoom }}>
            <thead className="sticky top-0 z-20">
              <tr>
                <th className="sticky left-0 z-30 w-12 min-w-12 border-b border-r border-slate-300 bg-slate-100" />
                {columns.map((c, i) => (
                  <th
                    key={c}
                    className={`border-b border-r border-slate-300 px-2 py-0.5 text-center font-normal text-slate-500 ${selected?.col === i ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100'}`}
                  >
                    {columnLetter(i)}
                  </th>
                ))}
              </tr>
              <tr>
                <th className="sticky left-0 z-30 border-b border-r border-slate-300 bg-slate-100" />
                {columns.map(c => (
                  <th
                    key={c}
                    onClick={() => sortBy(c)}
                    title={isFeatureKey(c) ? `${fullLabel(c)} (${c})` : c}
                    className="cursor-pointer truncate whitespace-nowrap border-b border-r border-slate-300 bg-slate-50 px-2 py-1 text-left font-semibold text-slate-700 hover:bg-slate-200"
                  >
                    <div className="truncate" style={{ width: widths[c] }}>
                      {c}
                    {sortKey === c && <span className="ml-1 text-emerald-600">{sortDesc ? '▼' : '▲'}</span>}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {virtual.padTop > 0 && <tr aria-hidden="true" style={{ height: virtual.padTop }}><td colSpan={columns.length + 1} /></tr>}
              {filtered.slice(virtual.start, virtual.end).map((r, i) => {
                const ri = virtual.start + i
                return (
                <tr key={ri} ref={i === 0 ? virtual.measureRow : undefined}>
                  <td
                    className={`sticky left-0 z-10 border-b border-r border-slate-300 px-2 py-0.5 text-right font-mono text-slate-500 ${selected?.row === ri ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100'}`}
                  >
                    {ri + 1}
                  </td>
                  {columns.map((c, ci) => {
                    const text = cellText(r[c])
                    const isSelected = selected?.row === ri && selected?.col === ci
                    return (
                      <td
                        key={c}
                        onClick={() => setSelected({ row: ri, col: ci })}
                        title={text}
                        className={`truncate whitespace-nowrap border-b border-r border-slate-200 px-2 py-0.5 ${isSelected ? 'outline-2 -outline-offset-2 outline-emerald-600' : ''}`}
                      >
                        <div className="truncate" style={{ width: widths[c] }}>{text}</div>
                      </td>
                    )
                  })}
                </tr>
                )
              })}
              {virtual.padBottom > 0 && <tr aria-hidden="true" style={{ height: virtual.padBottom }}><td colSpan={columns.length + 1} /></tr>}
            </tbody>
          </table>
        )}
      </div>

      {/* Footer: one continuous list, so just the count */}
      <div className="flex items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-600 shrink-0">
        <span className="font-mono text-slate-500">
          {filtered.length === rows.length ? `${rows.length} records` : `${filtered.length} of ${rows.length} records`}
        </span>
        <span className="text-slate-400">Scroll to see every record</span>
      </div>
    </div>
  )
}

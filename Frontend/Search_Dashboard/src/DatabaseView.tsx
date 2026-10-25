// Spreadsheet view of every collected record and field; "Create sections" leads into the graph gallery.
import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Database, Download, LayoutGrid, Search } from 'lucide-react'
import { fullLabel, isFeatureKey, type Row } from './features'

const LEAD_COLUMNS = ['maker', 'model', 'my', 'trim', 'pt', 'class', 'msrp']
const PAGE_SIZE = 100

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
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<{ row: number; col: number } | null>(null)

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

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const pageRows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
  const selectedKey = selected ? columns[selected.col] : null
  const selectedValue = selected && selectedKey ? cellText(pageRows[selected.row]?.[selectedKey]) : ''

  function sortBy(key: string) {
    if (sortKey === key) setSortDesc(d => !d)
    else { setSortKey(key); setSortDesc(false) }
    setPage(1)
  }

  function exportCSV() {
    const esc = (v: unknown) => `"${cellText(v).replace(/"/g, '""')}"`
    const csv = [columns.map(esc).join(','), ...filtered.map(r => columns.map(c => esc(r[c])).join(','))].join('\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `fcri_database_${new Date().toISOString().slice(0, 10)}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="h-full flex flex-col bg-white text-slate-800 font-sans select-text overflow-hidden">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-3 py-2 shrink-0">
        <div className="flex items-center gap-2">
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-1.5 text-emerald-700">
            <Database className="h-4 w-4" />
          </div>
          <div>
            <div className="text-xs font-bold text-slate-900">Database</div>
            <div className="text-[10px] text-slate-500">
              {filtered.length} of {rows.length} records · {columns.length} fields
            </div>
          </div>
          <div className="relative ml-3">
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search all fields..."
              value={search}
              onChange={e => { setSearch(e.target.value); setPage(1); setSelected(null) }}
              className="w-56 rounded-md border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs placeholder-slate-400 focus:border-emerald-500 focus:outline-none"
            />
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={exportCSV}
            className="flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            <Download className="h-3.5 w-3.5 text-emerald-600" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            onClick={onCreateSections}
            className="flex items-center gap-1.5 rounded-md border border-rose-600 bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            <span>Create sections</span>
          </button>
        </div>
      </div>

      {/* Formula bar: the selected cell's reference and full value */}
      <div className="flex items-center border-b border-slate-200 text-xs shrink-0">
        <div className="w-24 shrink-0 border-r border-slate-200 px-2 py-1 text-center font-mono text-slate-600">
          {selected ? `${columnLetter(selected.col)}${(page - 1) * PAGE_SIZE + selected.row + 1}` : ''}
        </div>
        <div className="px-2 font-mono italic text-slate-400">fx</div>
        <div className="min-w-0 flex-1 truncate px-2 py-1 font-mono" title={selectedValue}>
          {selectedKey && <span className="mr-2 text-slate-400">{selectedKey}:</span>}
          {selectedValue}
        </div>
      </div>

      {/* Grid */}
      <div className="flex-1 overflow-auto">
        {rows.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">No records loaded yet.</div>
        ) : (
          <table className="border-separate border-spacing-0 text-xs">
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
                    className="max-w-56 cursor-pointer whitespace-nowrap border-b border-r border-slate-300 bg-slate-50 px-2 py-1 text-left font-semibold text-slate-700 hover:bg-slate-200"
                  >
                    {c}
                    {sortKey === c && <span className="ml-1 text-emerald-600">{sortDesc ? '▼' : '▲'}</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pageRows.map((r, ri) => (
                <tr key={ri}>
                  <td
                    className={`sticky left-0 z-10 border-b border-r border-slate-300 px-2 py-0.5 text-right font-mono text-slate-500 ${selected?.row === ri ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100'}`}
                  >
                    {(page - 1) * PAGE_SIZE + ri + 1}
                  </td>
                  {columns.map((c, ci) => {
                    const text = cellText(r[c])
                    const isSelected = selected?.row === ri && selected?.col === ci
                    return (
                      <td
                        key={c}
                        onClick={() => setSelected({ row: ri, col: ci })}
                        title={text}
                        className={`max-w-56 truncate whitespace-nowrap border-b border-r border-slate-200 px-2 py-0.5 ${isSelected ? 'outline-2 -outline-offset-2 outline-emerald-600' : ''}`}
                      >
                        {text}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Pager */}
      <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-600 shrink-0">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => { setPage(p => p - 1); setSelected(null) }}
          className="rounded p-1 hover:bg-slate-200 disabled:opacity-40"
          aria-label="Previous page"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <span>Page {page} of {totalPages}</span>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => { setPage(p => p + 1); setSelected(null) }}
          className="rounded p-1 hover:bg-slate-200 disabled:opacity-40"
          aria-label="Next page"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  )
}

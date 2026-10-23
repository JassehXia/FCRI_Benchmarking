import { useState, useMemo } from 'react'
import {
  Search,
  Filter,
  Download,
  Eye,
  EyeOff,
  Copy,
  Check,
  ChevronLeft,
  ChevronRight,
  Database,
  ArrowUpDown,
  FileJson,
  Code2,
  Table as TableIcon,
} from 'lucide-react'
import { GROUPS, featureLabel, type Row } from '../../features'
import { ManualTag, editableColumns, isManual, openRowEditor, openValueEditor } from '../../editing'

interface RawDataViewProps {
  rows: Row[]
  onOpenEvidence?: (row: Row, field: string) => void
  initialSearch?: string
  initialMaker?: string
  initialModel?: string
}

const PAGE_SIZE_OPTIONS = [25, 50, 100, 250]

export default function RawDataView({
  rows,
  onOpenEvidence,
  initialSearch,
  initialMaker,
  initialModel,
}: RawDataViewProps) {
  const [searchTerm, setSearchTerm] = useState(initialSearch ?? '')
  const [selectedMaker, setSelectedMaker] = useState(initialMaker ?? 'ALL')
  const [selectedModel, setSelectedModel] = useState(initialModel ?? 'ALL')
  const [selectedGroup, setSelectedGroup] = useState<string>('ALL')

  const [sortKey, setSortKey] = useState<string>('maker')
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc')

  const [currentPage, setCurrentPage] = useState(1)
  const [pageSize, setPageSize] = useState(50)

  const [hiddenColumns, setHiddenColumns] = useState<Set<string>>(new Set())
  const [showColumnPicker, setShowColumnPicker] = useState(false)
  const [inspectedRow, setInspectedRow] = useState<Row | null>(null)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  // Unique list of all columns found in the data
  const allColumns = useMemo(() => {
    const keys = new Set<string>(['maker', 'model', 'trim', 'my', 'pt', 'msrp', 'class', 'positions'])
    rows.forEach(r => {
      Object.keys(r).forEach(k => {
        if (!k.startsWith('_') && k !== 'id' && k !== 'source_file' && k !== 'source_url') {
          keys.add(k)
        }
      })
    })
    return Array.from(keys)
  }, [rows])

  // Filter columns based on group
  const visibleColumns = useMemo(() => {
    return allColumns.filter(col => {
      if (hiddenColumns.has(col)) return false
      if (selectedGroup === 'ALL') return true
      if (selectedGroup === 'Vehicle') {
        return ['maker', 'model', 'trim', 'my', 'pt', 'msrp', 'class', 'positions', 'trim_matl', 'total_weight'].includes(col)
      }
      const grp = GROUPS.find(g => g.title === selectedGroup)
      return grp ? grp.match(col) : true
    })
  }, [allColumns, hiddenColumns, selectedGroup])

  // Unique makes and models for filter dropdowns
  const makers = useMemo(() => {
    return Array.from(new Set(rows.map(r => String(r.maker ?? '')).filter(Boolean))).sort()
  }, [rows])

  const models = useMemo(() => {
    const pool = selectedMaker === 'ALL' ? rows : rows.filter(r => String(r.maker) === selectedMaker)
    return Array.from(new Set(pool.map(r => String(r.model ?? '')).filter(Boolean))).sort()
  }, [rows, selectedMaker])

  // Filtered rows
  const filteredRows = useMemo(() => {
    return rows.filter(r => {
      if (selectedMaker !== 'ALL' && String(r.maker ?? '') !== selectedMaker) return false
      if (selectedModel !== 'ALL' && String(r.model ?? '') !== selectedModel) return false

      if (searchTerm) {
        const q = searchTerm.toLowerCase()
        const match = Object.entries(r).some(([k, v]) => {
          if (v == null) return false
          return String(v).toLowerCase().includes(q)
        })
        if (!match) return false
      }
      return true
    })
  }, [rows, selectedMaker, selectedModel, searchTerm])

  // Sorted rows
  const sortedRows = useMemo(() => {
    return [...filteredRows].sort((a, b) => {
      const aVal = a[sortKey]
      const bVal = b[sortKey]

      if (aVal == null && bVal == null) return 0
      if (aVal == null) return 1
      if (bVal == null) return -1

      const numA = Number(aVal)
      const numB = Number(bVal)
      if (!isNaN(numA) && !isNaN(numB)) {
        return sortDirection === 'asc' ? numA - numB : numB - numA
      }

      const strA = String(aVal).toLowerCase()
      const strB = String(bVal).toLowerCase()
      return sortDirection === 'asc' ? strA.localeCompare(strB) : strB.localeCompare(strA)
    })
  }, [filteredRows, sortKey, sortDirection])

  // Pagination slice
  const totalPages = Math.ceil(sortedRows.length / pageSize) || 1
  const paginatedRows = useMemo(() => {
    const start = (currentPage - 1) * pageSize
    return sortedRows.slice(start, start + pageSize)
  }, [sortedRows, currentPage, pageSize])

  function handleSort(key: string) {
    if (sortKey === key) {
      setSortDirection(prev => (prev === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortKey(key)
      setSortDirection('asc')
    }
  }

  function toggleColumnVisibility(col: string) {
    setHiddenColumns(prev => {
      const next = new Set(prev)
      if (next.has(col)) {
        next.delete(col)
      } else {
        next.add(col)
      }
      return next
    })
  }

  function exportCSV() {
    const cols = visibleColumns
    const header = cols.join(',')
    const lines = filteredRows.map(r => {
      return cols
        .map(c => {
          const val = r[c]
          if (val == null) return '""'
          if (typeof val === 'object') return `"${JSON.stringify(val).replace(/"/g, '""')}"`
          return `"${String(val).replace(/"/g, '""')}"`
        })
        .join(',')
    })
    const csvContent = [header, ...lines].join('\n')
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `supabase_fcri_features_raw_${new Date().toISOString().slice(0, 10)}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  function exportJSON() {
    const jsonContent = JSON.stringify(filteredRows, null, 2)
    const blob = new Blob([jsonContent], { type: 'application/json;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `supabase_fcri_features_raw_${new Date().toISOString().slice(0, 10)}.json`
    link.click()
    URL.revokeObjectURL(url)
  }

  function handleCopyJSON(row: Row) {
    navigator.clipboard.writeText(JSON.stringify(row, null, 2))
    setCopiedKey('row')
    setTimeout(() => setCopiedKey(null), 2000)
  }

  return (
    <div className="h-full flex flex-col bg-slate-50 text-slate-800 font-sans select-text overflow-hidden">
      {/* Top Controls Bar */}
      <div className="bg-white border-b border-slate-200 p-3 flex flex-wrap items-center justify-between gap-3 shrink-0 shadow-2xs">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 mr-2">
            <div className="p-1.5 bg-blue-50 text-blue-600 rounded-lg border border-blue-200">
              <Database className="w-4 h-4" />
            </div>
            <div>
              <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5 font-mono">
                <span>fcri_features</span>
                <span className="text-[10px] px-1.5 py-0.2 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded font-normal">
                  RAW REPO
                </span>
              </div>
              <div className="text-[10px] text-slate-500">
                {filteredRows.length} of {rows.length} records · {visibleColumns.length} cols visible
              </div>
            </div>
          </div>

          {/* Quick Search */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search across all fields..."
              value={searchTerm}
              onChange={e => {
                setSearchTerm(e.target.value)
                setCurrentPage(1)
              }}
              className="pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-blue-500 w-52"
            />
          </div>

          {/* Maker Filter */}
          <select
            value={selectedMaker}
            onChange={e => {
              setSelectedMaker(e.target.value)
              setSelectedModel('ALL')
              setCurrentPage(1)
            }}
            className="bg-slate-50 border border-slate-300 text-slate-800 text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-blue-500"
          >
            <option value="ALL">All Makes ({makers.length})</option>
            {makers.map(m => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>

          {/* Model Filter */}
          <select
            value={selectedModel}
            onChange={e => {
              setSelectedModel(e.target.value)
              setCurrentPage(1)
            }}
            className="bg-slate-50 border border-slate-300 text-slate-800 text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-blue-500 max-w-[140px]"
          >
            <option value="ALL">All Models ({models.length})</option>
            {models.map(m => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>

          {/* Column Group Filter */}
          <select
            value={selectedGroup}
            onChange={e => setSelectedGroup(e.target.value)}
            className="bg-slate-50 border border-slate-300 text-slate-800 text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-blue-500"
          >
            <option value="ALL">All Groups ({allColumns.length} cols)</option>
            <option value="Vehicle">Vehicle Specs</option>
            {GROUPS.map(g => (
              <option key={g.title} value={g.title}>
                {g.title}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              const like = filteredRows[0] ?? rows[0]
              openRowEditor(null, selectedMaker !== 'ALL' && like
                ? { maker: like.maker, model: selectedModel !== 'ALL' ? like.model : '', my: like.my, class: like.class }
                : {}, like ? editableColumns(like) : [])
            }}
            className="px-2.5 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg border border-blue-600 text-xs font-semibold cursor-pointer transition-colors shadow-2xs"
            title="Add a trim by hand"
          >
            + Add trim
          </button>

          {/* Column Visibility Selector Trigger */}
          <button
            onClick={() => setShowColumnPicker(!showColumnPicker)}
            className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg border flex items-center gap-1.5 cursor-pointer transition-colors ${
              showColumnPicker
                ? 'bg-blue-600 text-white border-blue-500'
                : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-300'
            }`}
          >
            <Filter className="w-3.5 h-3.5" />
            <span>Columns ({visibleColumns.length})</span>
          </button>

          {/* Export CSV */}
          <button
            onClick={exportCSV}
            className="px-2.5 py-1.5 bg-white hover:bg-slate-100 text-slate-700 rounded-lg border border-slate-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors shadow-2xs"
            title="Download CSV"
          >
            <Download className="w-3.5 h-3.5 text-emerald-600" />
            <span>CSV</span>
          </button>

          {/* Export JSON */}
          <button
            onClick={exportJSON}
            className="px-2.5 py-1.5 bg-white hover:bg-slate-100 text-slate-700 rounded-lg border border-slate-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors shadow-2xs"
            title="Download JSON Dump"
          >
            <FileJson className="w-3.5 h-3.5 text-blue-600" />
            <span>JSON</span>
          </button>
        </div>
      </div>

      {/* Column Visibility Picker Drawer */}
      {showColumnPicker && (
        <div className="bg-slate-100 border-b border-slate-200 p-3 animate-in fade-in select-none">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-slate-700">Toggle Column Visibility</span>
            <div className="flex items-center gap-2 text-xs">
              <button
                onClick={() => setHiddenColumns(new Set())}
                className="text-blue-600 hover:underline cursor-pointer"
              >
                Show All
              </button>
              <span className="text-slate-400">·</span>
              <button
                onClick={() => setShowColumnPicker(false)}
                className="text-slate-600 hover:text-slate-900 ml-2 cursor-pointer font-bold"
              >
                Done
              </button>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto p-1 bg-white rounded-lg border border-slate-200">
            {allColumns.map(col => {
              const isVisible = !hiddenColumns.has(col)
              return (
                <button
                  key={col}
                  onClick={() => toggleColumnVisibility(col)}
                  className={`px-2 py-0.5 rounded text-[11px] font-mono flex items-center gap-1 cursor-pointer transition-colors ${
                    isVisible
                      ? 'bg-blue-50 text-blue-700 border border-blue-200'
                      : 'bg-slate-100 text-slate-400 border border-slate-200 line-through'
                  }`}
                >
                  {isVisible ? <Eye className="w-2.5 h-2.5" /> : <EyeOff className="w-2.5 h-2.5" />}
                  <span>{col}</span>
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* Main Table Area */}
      <div className="flex-1 overflow-auto relative bg-white">
        <table className="w-full text-left text-xs border-collapse">
          <thead className="sticky top-0 z-10 bg-slate-100 text-slate-600 border-b border-slate-200 select-none shadow-2xs">
            <tr>
              <th className="p-2.5 font-mono text-[11px] font-bold text-slate-600 bg-slate-100 sticky left-0 z-20 border-r border-slate-200 w-12 text-center">
                #
              </th>
              <th className="p-2.5 font-mono text-[11px] font-bold text-slate-600 bg-slate-100 sticky left-12 z-20 border-r border-slate-200 w-16 text-center">
                JSON / edit
              </th>
              {visibleColumns.map(col => {
                const isSorted = sortKey === col
                return (
                  <th
                    key={col}
                    onClick={() => handleSort(col)}
                    className="p-2.5 font-mono text-[11px] font-semibold text-slate-700 hover:text-blue-600 cursor-pointer hover:bg-slate-200/60 transition-colors whitespace-nowrap border-r border-slate-200"
                  >
                    <div className="flex items-center gap-1.5">
                      <span className={isSorted ? 'text-blue-600 font-bold' : ''}>{col}</span>
                      <ArrowUpDown
                        className={`w-3 h-3 ${isSorted ? 'text-blue-600 opacity-100' : 'opacity-40'}`}
                      />
                    </div>
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 font-mono text-[11px] bg-white">
            {paginatedRows.length > 0 ? (
              paginatedRows.map((row, idx) => {
                const globalIndex = (currentPage - 1) * pageSize + idx + 1
                return (
                  <tr key={idx} className="hover:bg-slate-50 transition-colors group">
                    <td className="p-2 text-center text-slate-400 bg-slate-50 group-hover:bg-slate-100 sticky left-0 z-10 border-r border-slate-200">
                      {globalIndex}
                    </td>
                    <td className="p-2 text-center bg-slate-50 group-hover:bg-slate-100 sticky left-12 z-10 border-r border-slate-200 whitespace-nowrap">
                      <button
                        onClick={() => setInspectedRow(row)}
                        className="px-1.5 py-0.5 bg-slate-100 hover:bg-blue-600 hover:text-white text-slate-700 rounded border border-slate-200 cursor-pointer transition-colors"
                        title="View Full JSON Object"
                      >
                        <Code2 className="w-3 h-3 inline" />
                      </button>
                      <button
                        onClick={() => openRowEditor(row)}
                        className="ml-1 px-1.5 py-0.5 bg-slate-100 hover:bg-blue-600 hover:text-white text-slate-700 rounded border border-slate-200 cursor-pointer transition-colors"
                        title="Edit this trim"
                        aria-label={`Edit ${String(row.model ?? '')} ${String(row.trim ?? '')}`}
                      >
                        ✎
                      </button>
                    </td>
                    {visibleColumns.map(col => {
                      const val = row[col]
                      let displayVal = '—'
                      let isNull = true

                      if (val != null) {
                        isNull = false
                        if (typeof val === 'object') {
                          displayVal = JSON.stringify(val)
                        } else {
                          displayVal = String(val)
                        }
                      }

                      return (
                        <td
                          key={col}
                          onClick={() => {
                            if (col.startsWith('dr_') || col.startsWith('as_') || col.startsWith('mid_') || col.startsWith('rr_')) {
                              onOpenEvidence?.(row, col)
                            }
                          }}
                          onDoubleClick={() => { if (editableColumns(row).includes(col)) openValueEditor(row, col) }}
                          className={`p-2 border-r border-slate-100 whitespace-nowrap max-w-xs truncate ${
                            isNull ? 'text-slate-400' : 'text-slate-800'
                          } ${
                            col === 'maker' || col === 'model'
                              ? 'font-bold text-slate-900'
                              : col === 'msrp'
                              ? 'text-emerald-700 font-bold'
                              : ''
                          }`}
                          title={`${displayVal} · double-click to edit`}
                        >
                          {col === 'msrp' && !Number.isNaN(Number(val))
                            ? `$${Number(val).toLocaleString()}`
                            : displayVal}
                          {isManual(row, col) && <ManualTag />}
                        </td>
                      )
                    })}
                  </tr>
                )
              })
            ) : (
              <tr>
                <td colSpan={visibleColumns.length + 2} className="p-12 text-center text-slate-400">
                  No records match the current filter query.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Footer */}
      <div className="bg-white border-t border-slate-200 px-3 py-2 flex flex-wrap items-center justify-between gap-3 text-xs shrink-0 select-none shadow-2xs">
        <div className="flex items-center gap-2 text-slate-600">
          <span>Rows per page:</span>
          <select
            value={pageSize}
            onChange={e => {
              setPageSize(Number(e.target.value))
              setCurrentPage(1)
            }}
            className="bg-slate-50 border border-slate-300 text-slate-800 rounded px-2 py-0.5 text-xs focus:outline-none"
          >
            {PAGE_SIZE_OPTIONS.map(opt => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
          <span className="ml-2 font-mono text-slate-500">
            Showing {(currentPage - 1) * pageSize + 1}–
            {Math.min(currentPage * pageSize, filteredRows.length)} of {filteredRows.length}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setCurrentPage(1)}
            disabled={currentPage === 1}
            className="px-2 py-1 bg-slate-100 hover:bg-slate-200 disabled:opacity-30 rounded text-slate-700 cursor-pointer disabled:cursor-not-allowed font-mono text-[11px] border border-slate-200"
          >
            First
          </button>
          <button
            onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
            disabled={currentPage === 1}
            className="p-1 bg-slate-100 hover:bg-slate-200 disabled:opacity-30 rounded text-slate-700 cursor-pointer disabled:cursor-not-allowed border border-slate-200"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="px-3 py-0.5 font-mono text-slate-700">
            Page {currentPage} of {totalPages}
          </span>
          <button
            onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
            disabled={currentPage === totalPages}
            className="p-1 bg-slate-100 hover:bg-slate-200 disabled:opacity-30 rounded text-slate-700 cursor-pointer disabled:cursor-not-allowed border border-slate-200"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <button
            onClick={() => setCurrentPage(totalPages)}
            disabled={currentPage === totalPages}
            className="px-2 py-1 bg-slate-100 hover:bg-slate-200 disabled:opacity-30 rounded text-slate-700 cursor-pointer disabled:cursor-not-allowed font-mono text-[11px] border border-slate-200"
          >
            Last
          </button>
        </div>
      </div>

      {/* Full Row JSON Modal Drawer */}
      {inspectedRow && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-2xs p-4"
          onClick={() => setInspectedRow(null)}
        >
          <div
            className="bg-white border border-slate-200 rounded-xl max-w-3xl w-full max-h-[85vh] flex flex-col shadow-2xl text-slate-800 overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            <div className="p-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <Code2 className="w-5 h-5 text-blue-600" />
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">
                    {inspectedRow.maker} {inspectedRow.model} {inspectedRow.trim} ({inspectedRow.my})
                  </h3>
                  <p className="text-[11px] text-slate-500 font-mono">
                    MSRP: {inspectedRow.msrp ? `$${Number(inspectedRow.msrp).toLocaleString()}` : '—'} ·
                    PT: {String(inspectedRow.pt || '—')}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => handleCopyJSON(inspectedRow)}
                  className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-xs"
                >
                  {copiedKey === 'row' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-white" />
                      <span>Copied!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 text-blue-200" />
                      <span>Copy JSON</span>
                    </>
                  )}
                </button>
                <button
                  onClick={() => setInspectedRow(null)}
                  className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 rounded-lg text-xs cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>

            <div className="flex-1 p-4 overflow-auto bg-slate-950 font-mono text-xs select-text">
              <pre className="text-emerald-400 whitespace-pre-wrap break-all leading-relaxed">
                {JSON.stringify(inspectedRow, null, 2)}
              </pre>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

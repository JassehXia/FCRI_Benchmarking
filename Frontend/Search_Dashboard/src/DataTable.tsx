import { CompareGrid, FeatureTable, Legend } from './Results'
import { GROUPS, fullLabel, isAvailable, isFeatureKey, type Row } from './features'
import { exportCsv } from './exportChart'
import { editableColumns, openRowEditor } from './editing'
import { useEffect, useMemo, useState } from 'react'
import { Download, Bookmark } from 'lucide-react'

type FeatureRow = Row
const ALL = ''
const AVAILABLE = '__available'
const display = (value: unknown): string => value == null ? '—' : typeof value === 'object' ? JSON.stringify(value) : String(value)
const contains = (value: unknown, term: string) => display(value).toLowerCase().includes(term.trim().toLowerCase())
const matchesChoice = (value: unknown, term: string, mode: Mode) => !term || (mode === 'select' ? String(value).toLowerCase() === term.toLowerCase() : contains(value, term))

type SearchParams = {
  manufacturer: string
  model: string
  year: string
  grade: string
  feature: string
  other: string
}

type Mode = 'type' | 'select'

type FieldModes = {
  manufacturer: Mode
  model: Mode
  year: Mode
  grade: Mode
}

export default function DataTable({
  rows: initialRows,
  initialManufacturer,
  initialFeature,
}: {
  rows?: FeatureRow[]
  initialManufacturer?: string
  initialFeature?: string
} = {}) {
  const [params, setParams] = useState<SearchParams>({
    manufacturer: initialManufacturer !== undefined ? initialManufacturer : '',
    model: '',
    year: '',
    grade: '',
    feature: initialFeature ?? '',
    other: '',
  })
  const [modes, setModes] = useState<FieldModes>({
    manufacturer: 'select',
    model: 'select',
    year: 'select',
    grade: 'select',
  })
  const [fetchedRows, setFetchedRows] = useState<FeatureRow[]>([])
  const [loading, setLoading] = useState(!initialRows || initialRows.length === 0)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)

  useEffect(() => {
    if (initialFeature !== undefined) {
      setParams(p => ({ ...p, feature: initialFeature }))
    }
  }, [initialFeature])

  useEffect(() => {
    if (initialManufacturer !== undefined) {
      setParams(p => ({ ...p, manufacturer: initialManufacturer }))
    }
  }, [initialManufacturer])

  const rows = initialRows && initialRows.length > 0 ? initialRows : fetchedRows

  useEffect(() => {
    if (initialRows && initialRows.length > 0) {
      setLoading(false)
      return
    }
    const controller = new AbortController()
    async function load() {
      setLoading(true)
      setError('')
      try {
        const all: FeatureRow[] = []
        for (;;) {
          const response = await fetch(`/api/features?offset=${all.length}&limit=500`, { signal: controller.signal })
          if (!response.ok) throw new Error('Unable to load vehicle data. Check that the backend is running and connected to Supabase.')
          const data = await response.json()
          if (!Array.isArray(data.rows)) throw new Error('The vehicle API returned an invalid response.')
          all.push(...data.rows)
          if (data.rows.length === 0) break
        }
        setFetchedRows(all)
      } catch (err) {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'Unable to load vehicle data.')
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    void load()
    return () => controller.abort()
  }, [reload, initialRows])

  function set(key: keyof SearchParams, val: string) {
    if (key === 'manufacturer') {
      setParams(p => ({ ...p, manufacturer: val, model: '', year: '', grade: '' }))
    } else if (key === 'model') {
      setParams(p => ({ ...p, model: val, year: '', grade: '' }))
    } else {
      setParams(p => ({ ...p, [key]: val }))
    }
  }

  function toggleMode(key: keyof FieldModes) {
    setModes(m => ({ ...m, [key]: m[key] === 'select' ? 'type' : 'select' }))
    set(key as keyof SearchParams, '')
  }

  // Filters apply as you change them; the feature choice only changes how results are shown.
  const results = useMemo(() => rows.filter(row =>
    matchesChoice(row.maker, params.manufacturer, 'select') && matchesChoice(row.model, params.model, modes.model) &&
    (!params.year.trim() || String(row.my) === params.year.trim()) && matchesChoice(row.trim, params.grade, modes.grade) &&
    contains(Object.values(row).map(display).join(' '), params.other)
  ), [rows, params, modes])

  function handleReset() {
    setParams({ manufacturer: 'Toyota', model: '', year: '', grade: '', feature: ALL, other: '' })
  }

  const activeFilters = Object.entries(params).filter(([k, v]) => v.trim() !== '' && k !== 'feature')
  const options = (key: string, source = rows) => [...new Set(source.map(row => row[key]).filter(value => value != null).map(String))].sort()
  const manufacturerRows = rows.filter(row => matchesChoice(row.maker, params.manufacturer, 'select'))
  const modelOptions = options('model', manufacturerRows)
  const gradeOptions = options('trim', manufacturerRows.filter(row => matchesChoice(row.model, params.model, modes.model)))
  const fields = [...new Set(rows.flatMap(row => Object.keys(row).filter(isFeatureKey)))]

  // One row per trim, like the FCRI spreadsheet; columns follow the current Feature choice.
  function exportResults() {
    const identity: [string, string][] = [['maker', 'Make'], ['model', 'Model'], ['my', 'Year'], ['trim', 'Grade / trim'], ['pt', 'Powertrain'], ['class', 'Class'], ['data_source', 'Source']]
    const shown = params.feature && params.feature !== AVAILABLE ? [params.feature]
      : fields.filter(key => params.feature !== AVAILABLE || results.some(row => isAvailable(row, key)))
    const columns = [...identity.filter(([key]) => results.some(row => row[key] != null)), ...GROUPS.flatMap(group => shown.filter(group.match).map(key => [key, fullLabel(key)] as [string, string])), ['source_url', 'Source URL'] as [string, string]]
    const name = [params.manufacturer, params.model, params.year, params.grade].filter(Boolean).join(' ') || 'all vehicles'
    exportCsv(`fcri data ${name}`, columns.map(([, label]) => label), results.map(row => columns.map(([key]) => row[key] == null ? '' : display(row[key]))))
  }

  return (
    <div className="min-h-screen bg-[#f8fafc] text-slate-800">

      <main className="max-w-6xl mx-auto px-4 sm:px-8 py-8">
        <div className="mb-8">
          <p className="text-[11px] uppercase tracking-wider mb-1 font-mono font-bold text-[#c0392b]">Step 3 · Data table</p>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900">Check the data</h1>
          <p className="text-sm mt-1 text-slate-600 max-w-2xl">
            Narrow down the vehicles, then pick one feature to compare it across trims — or see every feature side by side. Click any value to see the source it came from.
          </p>
        </div>

        {/* Card */}
        <div
          style={{
            background: 'rgba(255,255,255,0.95)',
            backdropFilter: 'blur(20px)',
            borderRadius: '20px',
            boxShadow: '0 4px 48px rgba(0,0,0,0.06)',
            border: '1px solid #e2e8f0',
            overflow: 'hidden',
          }}
        >
          {/* Fields — all same background, no separators */}
          <div className="px-8 pt-8 pb-4 space-y-3">

            <Field label="Manufacturer">
              <select aria-label="Manufacturer" value={params.manufacturer} onChange={e => set('manufacturer', e.target.value)} style={controlStyle}>
                <option value="">All manufacturers</option>{[...new Set(["Toyota", ...options("maker")])].map(m => <option key={m} value={m}>{m}</option>)}
              </select>
            </Field>

            <Field label="Model" mode={modes.model} onToggle={() => toggleMode('model')} hasDropdown>
              {modes.model === 'select' ? (
                <select aria-label="Model" disabled={loading || !!error || modelOptions.length === 0} value={params.model} onChange={e => set('model', e.target.value)} style={controlStyle}>
                  <option value="">— any —</option>
                  {modelOptions.map(m => <option key={m}>{m}</option>)}
                </select>
              ) : (
                <input type="text" placeholder="e.g. Camry" value={params.model} onChange={e => set('model', e.target.value)} style={controlStyle} />
              )}
            </Field>

            <Field label="Year" mode={modes.year} onToggle={() => toggleMode('year')} hasDropdown>
              {modes.year === 'select' ? (
                <select value={params.year} onChange={e => set('year', e.target.value)} style={controlStyle}>
                  <option value="">— any —</option>
                  {options('my').reverse().map(y => <option key={y}>{y}</option>)}
                </select>
              ) : (
                <input type="text" placeholder="e.g. 2019" value={params.year} onChange={e => set('year', e.target.value)} style={controlStyle} />
              )}
            </Field>

            <Field label="Grade / Trim" mode={modes.grade} onToggle={() => toggleMode('grade')} hasDropdown={gradeOptions.length > 0}>
              {modes.grade === 'select' && gradeOptions.length > 0 ? (
                <select value={params.grade} onChange={e => set('grade', e.target.value)} style={controlStyle}>
                  <option value="">— any —</option>
                  {gradeOptions.map(g => <option key={g}>{g}</option>)}
                </select>
              ) : (
                <input type="text" placeholder="e.g. XLE, TRD Pro" value={params.grade} onChange={e => set('grade', e.target.value)} style={controlStyle} />
              )}
            </Field>

            <Field label="Feature">
              <select aria-label="Feature" value={params.feature} onChange={e => set('feature', e.target.value)} disabled={loading || !!error} style={controlStyle}>
                <option value={ALL}>All features — compare side by side</option>
                <option value={AVAILABLE}>Available features only — hide what no trim has</option>
                {GROUPS.map(group => {
                  const keys = fields.filter(group.match)
                  return keys.length ? <optgroup key={group.title} label={group.title}>
                    {keys.map(key => <option key={key} value={key}>{fullLabel(key)}</option>)}
                  </optgroup> : null
                })}
              </select>
            </Field>

            <Field label="Other">
              <input type="text" placeholder="Any additional filter…" value={params.other} onChange={e => set('other', e.target.value)} style={controlStyle} />
            </Field>
          </div>

          {/* Active chips */}
          {activeFilters.length > 0 && (
            <div className="px-8 pb-4 flex flex-wrap gap-2">
              {activeFilters.map(([k, v]) => (
                <span
                  key={k}
                  className="text-xs px-3 py-1"
                  style={{ background: 'var(--accent)', color: 'var(--background)', fontFamily: 'var(--font-mono)', borderRadius: '999px' }}
                >
                  {k}={v}
                </span>
              ))}
            </div>
          )}

          {/* Actions */}
          {activeFilters.length > 0 && <div className="px-8 pb-6">
            <button onClick={handleReset} className="px-5 py-2 text-sm font-medium transition-opacity hover:opacity-60" style={{ background: '#f0f0f0', color: '#444', borderRadius: '12px' }}>
              Clear filters
            </button>
          </div>}
        </div>

        {error && <div role="alert" className="mt-6 text-red-700">{error} <button className="underline" onClick={() => setReload(v => v + 1)}>Retry</button></div>}
        {loading && !error && <p role="status" className="mt-6 text-sm text-neutral-500">Loading vehicle records…</p>}
        {/* Results */}
        {!loading && !error && (
          <div className="mt-6 p-6 sm:p-8" style={{ borderRadius: '16px', background: 'rgba(255,255,255,0.95)', backdropFilter: 'blur(16px)', boxShadow: '0 2px 24px rgba(0,0,0,0.06)', border: '1px solid #e2e8f0' }}>
            <div className="flex flex-wrap items-center justify-between gap-3 mb-5 pb-3 border-b border-slate-100">
              <div>
                <p className="text-sm font-bold text-slate-900">{results.length} of {rows.length} trims match
                  {params.feature && params.feature !== AVAILABLE && <> · showing <span className="font-bold text-[#c0392b]">{fullLabel(params.feature)}</span></>}</p>
                <p className="text-xs text-slate-500 mt-0.5">Click any cell to see its proof, or to correct the value (✎ Edit value)</p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  onClick={() => {
                    // Pre-fill what the filters already say: the matching make's spelling, model and year.
                    const like = results[0] ?? rows[0]
                    openRowEditor(null, {
                      maker: params.manufacturer ? like?.maker ?? params.manufacturer : '',
                      model: params.model || '', my: params.year || '', class: params.model && like ? like.class : '',
                    }, like ? editableColumns(like) : [])
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-blue-600 hover:bg-blue-500 border border-blue-600 rounded-lg text-white shadow-2xs cursor-pointer"
                >
                  + Add trim
                </button>
                <button
                  onClick={exportResults}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50 shadow-2xs cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-slate-600" />
                  <span>Export CSV</span>
                </button>
                <button
                  onClick={() => {
                    const preset = { name: `Table Filter: ${params.manufacturer || 'All'} ${params.model || ''}`, params, date: new Date().toISOString() }
                    const existing = JSON.parse(localStorage.getItem('fcri_saved_views') || '[]')
                    localStorage.setItem('fcri_saved_views', JSON.stringify([preset, ...existing].slice(0, 15)))
                    alert('Filter preset saved to local storage!')
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50 shadow-2xs cursor-pointer"
                >
                  <Bookmark className="w-3.5 h-3.5 text-slate-600" />
                  <span>Save Filter</span>
                </button>
                <Legend />
              </div>
            </div>
            {results.length === 0
              ? <p className="text-sm text-neutral-500">No vehicle records match these filters.</p>
              : params.feature && params.feature !== AVAILABLE
                ? <FeatureTable rows={results} field={params.feature} />
                : <CompareGrid rows={results} fields={fields} availableOnly={params.feature === AVAILABLE} />}
          </div>
        )}
      </main>
    </div>
  )
}

function Field({
  label,
  children,
  mode,
  onToggle,
  hasDropdown,
}: {
  label: string
  children: React.ReactNode
  mode?: Mode
  onToggle?: () => void
  hasDropdown?: boolean
}) {
  return (
    <div>
      {/* Red category label */}
      <span
        className="block text-xs font-semibold uppercase tracking-wider mb-1"
        style={{ color: '#c0392b' }}
      >
        {label}
      </span>

      {/* Input row — grey pill containing the control + optional manual button */}
      <div
        className="flex items-center gap-2"
        style={{
          background: '#f2f2f2',
          borderRadius: '10px',
          padding: '0 10px 0 14px',
          height: '44px',
        }}
      >
        <div className="flex-1 h-full flex items-center">
          {children}
        </div>

        {onToggle && hasDropdown && (
          <button
            onClick={onToggle}
            className="shrink-0 text-xs px-3 py-1 transition-colors hover:bg-neutral-300"
            style={{
              background: '#d9d9d9',
              color: '#666',
              borderRadius: '7px',
              fontFamily: 'var(--font-mono)',
              border: 'none',
              whiteSpace: 'nowrap',
              height: '28px',
              lineHeight: '28px',
              padding: '0 10px',
            }}
          >
            {mode === 'select' ? 'manual' : 'dropdown'}
          </button>
        )}
      </div>
    </div>
  )
}

const controlStyle: React.CSSProperties = {
  width: '100%',
  height: '100%',
  background: 'transparent',
  border: 'none',
  outline: 'none',
  fontSize: '0.82rem',
  color: '#111',
  fontFamily: 'var(--font-mono)',
  cursor: 'inherit',
}


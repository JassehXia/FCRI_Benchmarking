import { useEffect, useState } from 'react'

type FeatureRow = Record<string, unknown>
const display = (value: unknown): string => value == null ? '—' : typeof value === 'object' ? JSON.stringify(value) : String(value)
const contains = (value: unknown, term: string) => display(value).toLowerCase().includes(term.trim().toLowerCase())
const hasFeature = (value: unknown) => value != null && !['NA', 'N/A', 'NO', 'FALSE', '', '0', 'NONE', 'NOT AVAILABLE', '-'].includes(String(value).trim().toUpperCase())
const featureLabel = (key: string) => {
  const words: Record<string, string> = { dr: 'Driver', as: 'Passenger', fr: 'Front', mid: 'Middle row', rr: 'Rear row', heat: 'heated seats', avs: 'ventilation', cush: 'cushion', ext: 'extension', adj: 'adjustment', matl: 'material', ctr: 'center', hr: 'headrest', res: 'entertainment system', f: 'fold', d: 'dive' }
  return key.split('_').map(word => words[word] ?? word).join(' ')
}
const isFeatureColumn = (key: string) => /^(dr_|as_|fr_|mid_|rr_)/.test(key) && !key.endsWith('_wt') || ['positions', 'optional_positions', 'trim_matl'].includes(key)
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

export default function App() {
  const [params, setParams] = useState<SearchParams>({
    manufacturer: 'Toyota',
    model: '',
    year: '',
    grade: '',
    feature: '',
    other: '',
  })
  const [modes, setModes] = useState<FieldModes>({
    manufacturer: 'select',
    model: 'select',
    year: 'select',
    grade: 'select',
  })
  const [results, setResults] = useState<null | FeatureRow[]>(null)
  const [searched, setSearched] = useState(false)

  const [rows, setRows] = useState<FeatureRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)

  useEffect(() => {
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
        setRows(all)
      } catch (err) {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'Unable to load vehicle data.')
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    void load()
    return () => controller.abort()
  }, [reload])

  function set(key: keyof SearchParams, val: string) {
    if (key === 'manufacturer') {
      setParams(p => ({ ...p, manufacturer: val, model: '', year: '', grade: '', feature: '' }))
    } else if (key === 'model') {
      setParams(p => ({ ...p, model: val, year: '', grade: '', feature: '' }))
    } else if (key === 'year' || key === 'grade') {
      setParams(p => ({ ...p, [key]: val, feature: '' }))
    } else {
      setParams(p => ({ ...p, [key]: val }))
    }
  }

  function toggleMode(key: keyof FieldModes) {
    setModes(m => ({ ...m, [key]: m[key] === 'select' ? 'type' : 'select' }))
    set(key as keyof SearchParams, '')
  }

  function handleSearch() {
    setSearched(true)
    setResults(rows.filter(row =>
      matchesChoice(row.maker, params.manufacturer, 'select') && matchesChoice(row.model, params.model, modes.model) &&
      (!params.year.trim() || String(row.my) === params.year.trim()) && matchesChoice(row.trim, params.grade, modes.grade) &&
      (!params.feature || hasFeature(row[params.feature])) && contains(Object.values(row).map(display).join(' '), params.other)
    ))
  }

  function handleReset() {
    setParams({ manufacturer: 'Toyota', model: '', year: '', grade: '', feature: '', other: '' })
    setResults(null)
    setSearched(false)
  }

  const activeFilters = Object.entries(params).filter(([, v]) => v.trim() !== '')
  const options = (key: string, source = rows) => [...new Set(source.map(row => row[key]).filter(value => value != null).map(String))].sort()
  const manufacturerRows = rows.filter(row => matchesChoice(row.maker, params.manufacturer, 'select'))
  const modelOptions = options('model', manufacturerRows)
  const gradeOptions = options('trim', manufacturerRows.filter(row => matchesChoice(row.model, params.model, modes.model)))

  const featureRows = manufacturerRows.filter(row => matchesChoice(row.model, params.model, modes.model) && (!params.year || String(row.my) === params.year) && matchesChoice(row.trim, params.grade, modes.grade))
  const featureOptions = [...new Set(featureRows.flatMap(row => Object.keys(row).filter(key => isFeatureColumn(key) && hasFeature(row[key]))))].sort((a, b) => featureLabel(a).localeCompare(featureLabel(b)))

  return (
    <div className="min-h-screen" style={{ background: 'transparent' }}>
      {/* Header */}
      <header
        className="px-10 py-4 flex items-center justify-between"
        style={{
          background: 'rgba(255,255,255,0.6)',
          backdropFilter: 'blur(16px)',
          borderBottom: '1px solid rgba(0,0,0,0.06)',
        }}
      >
        <div className="flex items-center gap-3">
          <span className="text-xs font-medium tracking-widest uppercase" style={{ color: '#aaa', fontFamily: 'var(--font-mono)' }}>
            DB/Query
          </span>
          <span style={{ color: '#ddd' }}>|</span>
          <span className="text-sm font-medium" style={{ color: '#111' }}>Vehicle Database Search</span>
        </div>
        <span className="text-xs" style={{ color: '#bbb', fontFamily: 'var(--font-mono)' }}>v1.0</span>
      </header>

      <main className="max-w-5xl mx-auto px-8 py-12">
        {/* TITLE */}
        <div className="mb-10 text-center">
          <h1
            className="text-5xl font-semibold tracking-tight mb-4"
            style={{ color: '#111', letterSpacing: '-0.02em' }}
          >
            HONDA
          </h1>
          <p className="text-sm max-w-md mx-auto" style={{ color: '#888' }}>
            Fill in any combination of fields below. Leave others blank to match all values.
          </p>
        </div>

        {/* Card */}
        <div
          style={{
            background: 'rgba(255,255,255,0.88)',
            backdropFilter: 'blur(20px)',
            borderRadius: '20px',
            boxShadow: '0 4px 48px rgba(0,0,0,0.08)',
            overflow: 'hidden',
          }}
        >
          {/* Fields — all same background, no separators */}
          <div className="px-8 pt-8 pb-4 space-y-3">

            <Field label="Manufacturer">
              <select aria-label="Manufacturer" value={params.manufacturer} onChange={e => set('manufacturer', e.target.value)} style={controlStyle}>
                <option value="Toyota">Toyota</option>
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
              <select aria-label="Feature" value={params.feature} onChange={e => set('feature', e.target.value)} disabled={loading || !!error || featureOptions.length === 0} style={controlStyle}>
                <option value="">{loading ? 'Loading features…' : featureOptions.length ? '— any feature —' : 'No features available'}</option>
                {featureOptions.map(key => <option key={key} value={key}>{featureLabel(key)} ({key})</option>)}
              </select>
            </Field>
            <p className="text-xs text-neutral-500">Features reflect the selected model, year, and trim. Select one to find vehicles where it is available.</p>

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
                  {k}={k === 'feature' ? featureLabel(v) : v}
                </span>
              ))}
            </div>
          )}

          {/* Actions */}
          <div className="px-8 pb-8 pt-2 flex items-center gap-3">
            <button
              disabled={loading || !!error}
              onClick={handleSearch}
              className="flex-1 py-3 text-sm font-medium tracking-wide transition-all hover:opacity-90 active:scale-[0.99]"
              style={{ background: '#111', color: '#fff', borderRadius: '12px', letterSpacing: '0.05em' }}
            >
              {loading ? 'Loading database…' : 'Search Database'}
            </button>
            {searched && (
              <button
                onClick={handleReset}
                className="px-5 py-3 text-sm font-medium transition-opacity hover:opacity-60"
                style={{ background: '#f0f0f0', color: '#444', borderRadius: '12px' }}
              >
                Reset
              </button>
            )}
          </div>
        </div>

        {error && <div role="alert" className="mt-6 text-red-700">{error} <button className="underline" onClick={() => setReload(v => v + 1)}>Retry</button></div>}
        {!loading && !error && <p role="status" className="mt-4 text-sm text-neutral-500">{rows.length} vehicle records loaded.</p>}
        {/* Results */}
        {searched && results !== null && (
          <div className="mt-6">
            {results.length === 0 ? (
              <div
                className="p-6 text-center text-sm"
                style={{ borderRadius: '16px', color: '#999', background: 'rgba(255,255,255,0.88)', backdropFilter: 'blur(16px)', boxShadow: '0 2px 16px rgba(0,0,0,0.05)' }}
              >
                No matching vehicle records found.
              </div>
            ) : (
              <div
                className="p-8"
                style={{ borderRadius: '16px', background: 'rgba(255,255,255,0.88)', backdropFilter: 'blur(16px)', boxShadow: '0 2px 24px rgba(0,0,0,0.06)' }}
              >
                <p className="text-sm mb-5">{results.length} matching vehicle records</p>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead><tr>{['Manufacturer', 'Model', 'Year', 'Trim', 'Details'].map(label => <th key={label} className="p-2">{label}</th>)}</tr></thead>
                    <tbody>{results.map((row, index) => <tr key={String(row.id ?? index)} className="border-t border-neutral-200 align-top">
                      {['maker', 'model', 'my', 'trim'].map(key => <td key={key} className="p-2">{display(row[key])}</td>)}
                      <td className="p-2"><details><summary className="cursor-pointer">View features</summary>
                        <dl className="mt-3 min-w-64">{Object.entries(row).filter(([, value]) => value != null).map(([key, value]) => <div key={key} className="mb-2"><dt className="font-semibold">{key.replace(/_/g, ' ')}</dt><dd className="break-words whitespace-pre-wrap">{display(value)}</dd></div>)}</dl>
                      </details></td>
                    </tr>)}</tbody>
                  </table>
                </div>
              </div>
            )}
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

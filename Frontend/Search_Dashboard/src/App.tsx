import GraphsPage from './GraphsPage'
import SeatInsights from './SeatInsights'
import CollectionPanel from './CollectionPanel'
import { CompareGrid, FeatureTable, Legend } from './Results'
import { GROUPS, fullLabel, isFeatureKey, type Row } from './features'
import { useEffect, useMemo, useState } from 'react'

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

function DataDashboard() {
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

      <main className="max-w-6xl mx-auto px-4 sm:px-8 py-12">
        {/* TITLE */}
        <div className="mb-10 text-center">
          <h1
            className="text-5xl font-semibold tracking-tight mb-4"
            style={{ color: '#111', letterSpacing: '-0.02em' }}
          >
            HONDA
          </h1>
          <p className="text-sm max-w-md mx-auto" style={{ color: '#888' }}>
            Narrow down the vehicles, then pick one feature to compare it across trims — or see every feature side by side.
          </p>
        </div>

        <CollectionPanel onComplete={({ brand, model, year }) => { setReload(v => v + 1); setParams(p => ({ ...p, manufacturer: brand, model, year, grade: '', other: '' })) }} />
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
          <div className="mt-6 p-6 sm:p-8" style={{ borderRadius: '16px', background: 'rgba(255,255,255,0.92)', backdropFilter: 'blur(16px)', boxShadow: '0 2px 24px rgba(0,0,0,0.06)' }}>
            <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
              <p className="text-sm"><span className="font-semibold">{results.length}</span> of {rows.length} trims match
                {params.feature && params.feature !== AVAILABLE && <> · showing <span className="font-semibold">{fullLabel(params.feature)}</span></>}</p>
              <Legend />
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

export default function App() {
  const [view, setView] = useState<'data' | 'graphs' | 'insights'>('data')
  const tab = (key: 'data' | 'graphs' | 'insights', label: string) => (
    <button onClick={() => setView(key)} style={{ padding: '6px 16px', borderRadius: 999, border: 'none', cursor: 'pointer', fontSize: 13, background: view === key ? '#111' : 'transparent', color: view === key ? '#fff' : '#555' }}>{label}</button>
  )
  return (
    <>
      <div style={{ position: 'fixed', top: 12, left: '50%', transform: 'translateX(-50%)', zIndex: 1000, display: 'flex', gap: 4, padding: 4, borderRadius: 999, background: 'rgba(255,255,255,0.9)', boxShadow: '0 2px 12px rgba(0,0,0,0.12)' }}>
        {tab('data', 'Dashboard')}
        {tab('graphs', 'Graphs')}
        {tab('insights', 'Seat Insights')}
      </div>
      {view === 'data' ? <DataDashboard /> : view === 'graphs' ? <GraphsPage /> : <SeatInsights />}
    </>
  )
}

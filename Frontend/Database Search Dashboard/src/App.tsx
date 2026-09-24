import { useState } from 'react'

const MANUFACTURERS = ['Toyota']
const TOYOTA_MODELS = [
  'Camry', 'Corolla', 'RAV4', 'Highlander', 'Tacoma', 'Tundra',
  'Prius', '4Runner', 'Sienna', 'Sequoia', 'Avalon', 'Venza',
  'C-HR', 'Land Cruiser', 'GR86', 'Supra', 'Yaris',
]
const YEARS = Array.from({ length: 35 }, (_, i) => String(2024 - i))
const GRADES: Record<string, string[]> = {
  Toyota: [
    'L', 'LE', 'XLE', 'SE', 'XSE', 'TRD', 'TRD Sport', 'TRD Off-Road',
    'TRD Pro', 'Limited', 'Platinum', 'SR', 'SR5', 'Trail', 'Adventure',
  ],
}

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
    manufacturer: '',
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
  const [results, setResults] = useState<null | SearchParams[]>(null)
  const [searched, setSearched] = useState(false)

  function set(key: keyof SearchParams, val: string) {
    if (key === 'manufacturer') {
      setParams(p => ({ ...p, manufacturer: val, model: '', grade: '' }))
    } else {
      setParams(p => ({ ...p, [key]: val }))
    }
  }

  function toggleMode(key: keyof FieldModes) {
    setModes(m => ({ ...m, [key]: m[key] === 'select' ? 'type' : 'select' }))
    set(key as keyof SearchParams, '')
  }

  function handleSearch() {
    const active = Object.values(params).some(v => v.trim() !== '')
    setSearched(true)
    setResults(active ? [{ ...params }] : [])
  }

  function handleReset() {
    setParams({ manufacturer: '', model: '', year: '', grade: '', feature: '', other: '' })
    setResults(null)
    setSearched(false)
  }

  const activeFilters = Object.entries(params).filter(([, v]) => v.trim() !== '')
  const modelOptions = params.manufacturer === 'Toyota' ? TOYOTA_MODELS : []
  const gradeOptions = params.manufacturer ? (GRADES[params.manufacturer] ?? []) : []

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
            TITLE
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

            <Field label="Manufacturer" mode={modes.manufacturer} onToggle={() => toggleMode('manufacturer')} hasDropdown>
              {modes.manufacturer === 'select' ? (
                <select value={params.manufacturer} onChange={e => set('manufacturer', e.target.value)} style={controlStyle}>
                  <option value="">— any —</option>
                  {MANUFACTURERS.map(m => <option key={m}>{m}</option>)}
                </select>
              ) : (
                <input type="text" placeholder="e.g. Honda" value={params.manufacturer} onChange={e => set('manufacturer', e.target.value)} style={controlStyle} />
              )}
            </Field>

            <Field label="Model" mode={modes.model} onToggle={() => toggleMode('model')} hasDropdown={params.manufacturer === 'Toyota'}>
              {modes.model === 'select' && params.manufacturer === 'Toyota' ? (
                <select value={params.model} onChange={e => set('model', e.target.value)} style={controlStyle}>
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
                  {YEARS.map(y => <option key={y}>{y}</option>)}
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

            <Field label="Feature Name / Code">
              <input type="text" placeholder="e.g. heated seats, B5566" value={params.feature} onChange={e => set('feature', e.target.value)} style={controlStyle} />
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
          <div className="px-8 pb-8 pt-2 flex items-center gap-3">
            <button
              onClick={handleSearch}
              className="flex-1 py-3 text-sm font-medium tracking-wide transition-all hover:opacity-90 active:scale-[0.99]"
              style={{ background: '#111', color: '#fff', borderRadius: '12px', letterSpacing: '0.05em' }}
            >
              Search Database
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

        {/* Results */}
        {searched && results !== null && (
          <div className="mt-6">
            {results.length === 0 ? (
              <div
                className="p-6 text-center text-sm"
                style={{ borderRadius: '16px', color: '#999', background: 'rgba(255,255,255,0.88)', backdropFilter: 'blur(16px)', boxShadow: '0 2px 16px rgba(0,0,0,0.05)' }}
              >
                No filters applied — please fill in at least one field.
              </div>
            ) : (
              <div
                className="p-8"
                style={{ borderRadius: '16px', background: 'rgba(255,255,255,0.88)', backdropFilter: 'blur(16px)', boxShadow: '0 2px 24px rgba(0,0,0,0.06)' }}
              >
                <p className="text-xs uppercase tracking-widest mb-5" style={{ color: '#c0392b', fontFamily: 'var(--font-mono)' }}>
                  Query Parameters
                </p>
                <table className="w-full text-sm">
                  <tbody>
                    {activeFilters.map(([key, val]) => (
                      <tr key={key} style={{ borderBottom: '1px solid #f4f4f4' }}>
                        <td className="py-2.5 pr-6 w-40" style={{ color: '#c0392b', fontFamily: 'var(--font-mono)', fontSize: '0.72rem' }}>
                          {key}
                        </td>
                        <td className="py-2.5 font-medium" style={{ color: '#111', fontFamily: 'var(--font-mono)', fontSize: '0.8rem' }}>
                          {val}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="mt-5 text-xs" style={{ color: '#bbb' }}>
                  Query dispatched — connect to your database endpoint to return live results.
                </p>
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

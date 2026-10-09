import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, LabelList, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Bookmark, Printer, Check, AlertTriangle, SlidersHorizontal } from 'lucide-react'
import { GROUPS, featureLabel, fullLabel, groupOf, isFeatureKey, kindOf, optionDetails, type Row } from './features'

// FCRI-summary-style seat benchmarking with refined colors, cascading global filters, and customizable Win/Loss analysis.

type Cat = 'PWR' | 'Standard' | 'PWR option' | 'Option' | 'MAN' | 'NA' | 'Not found'
const CAT_ORDER: Cat[] = ['PWR', 'Standard', 'PWR option', 'Option', 'MAN', 'NA', 'Not found']

// Distinct colors: Power (Blue), Standard (Green), Option (Amber), Manual (Orange), NA (Slate), Not found (Rose/Crimson)
const CAT_COLOR: Record<Cat, string> = {
  PWR: '#1d4ed8',         // Royal vivid blue
  Standard: '#059669',    // Emerald forest green (distinguishable from PWR)
  'PWR option': '#d97706',// Warm golden amber
  Option: '#eab308',      // Bright amber yellow
  MAN: '#c2410c',         // Terracotta rust orange
  NA: '#64748b',          // Neutral slate gray
  'Not found': '#e11d48', // Vivid rose crimson (distinguishable from NA)
}
const CAT_INK: Record<Cat, string> = {
  PWR: '#fff',
  Standard: '#fff',
  'PWR option': '#fff',
  Option: '#1f2937',
  MAN: '#fff',
  NA: '#fff',
  'Not found': '#fff',
}
const CODE: Record<Cat, string> = {
  PWR: 'PWR',
  Standard: 'O',
  'PWR option': 'PWR opt',
  Option: 'OPT',
  MAN: 'MAN',
  NA: '–',
  'Not found': '?',
}
const LEVEL: Record<Cat, number | null> = { PWR: 3, Standard: 3, 'PWR option': 2, Option: 2, MAN: 1, NA: 0, 'Not found': null }

function catOf(row: Row, key: string): Cat {
  const kind = kindOf(row, key)
  if (kind === 'err') return 'Not found'
  if (kind === 'no') return 'NA'
  const t = String(row[key] ?? '').toUpperCase()
  if (t.includes('PWR')) return t.includes('OPTION') || t.includes('OPT') ? 'PWR option' : 'PWR'
  if (t.includes('OPTION') || t === 'OPT') return 'Option'
  if (/\bMAN\b/.test(t)) return 'MAN'
  return 'Standard'
}

const T = { red: '#c0392b', win: '#16a34a', ink: '#1e293b', ink2: '#64748b', muted: '#94a3b8', line: '#e2e8f0', card: '#ffffff', page: '#f8fafc' }
const SERIES = ['#2563eb', '#ea580c', '#059669', '#7c3aed', '#db2777', '#0891b2', '#d97706', '#475569']
const SHAPES = ['circle', 'triangle', 'diamond', 'square', 'star', 'circle', 'triangle', 'diamond'] as const

const NOT_BINARY = new Set(['arrangement', 'option_arrangement', 'wt', 'row_wt', 'passengers', 'walk_in_type', 'memory_position_count', 'other'])
const ROWS = [
  { id: 'fr', title: '1st row', groups: ['Driver seat', 'Passenger seat', 'Front row'] },
  { id: 'mid', title: '2nd row', groups: ['2nd row'] },
  { id: 'rr', title: '3rd row', groups: ['3rd row'] },
]
const SHORT_GROUP: Record<string, string> = { 'Driver seat': 'DR', 'Passenger seat': 'AS', 'Front row': 'FR', '2nd row': 'MID', '3rd row': 'RR' }
const part = (key: string) => key.split('_').slice(1).join('_')
const shortLabel = (key: string) => `${SHORT_GROUP[groupOf(key)] ?? ''} ${featureLabel(key)}`.trim()
const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0)
const money = (n: number) => `$${Math.round(n / 1000)}k`
const titleCase = (s: string) => s.length > 3 && s === s.toUpperCase() ? s[0] + s.slice(1).toLowerCase() : s
const modelName = (r: Row) => `${titleCase(String(r.maker ?? ''))} ${r.model ?? ''}`.trim()
const msrpOf = (r: Row) => Number(r.msrp) || 0

function Section({ n, title, takeaway, children, right }: { n: number, title: string, takeaway?: ReactNode, children: ReactNode, right?: ReactNode }) {
  return <section className="rounded-xl mb-6 overflow-hidden bg-white border border-slate-200 shadow-xs">
    <header className="flex flex-wrap items-start justify-between gap-3 px-6 pt-5 pb-3">
      <div className="min-w-0">
        <p className="text-[11px] uppercase tracking-wider mb-1 font-mono font-bold text-[#c0392b]">{String(n).padStart(2, '0')}</p>
        <h2 className="text-lg font-bold text-slate-900">{title}</h2>
        {takeaway && <p className="text-sm mt-1 max-w-3xl text-slate-600 leading-relaxed">{takeaway}</p>}
      </div>
      {right}
    </header>
    <div className="px-6 pb-6">{children}</div>
  </section>
}

function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-lg py-10 px-6 text-center text-sm bg-slate-50 text-slate-500 border border-slate-200">{children}</div>
}

function Legend({ cats }: { cats: Cat[] }) {
  return <div className="flex flex-wrap gap-4 text-xs text-slate-600">
    {[...new Set(cats.map(c => CAT_COLOR[c]))].map(color => {
      const same = cats.filter(c => CAT_COLOR[c] === color)
      return <span key={color} className="flex items-center gap-1.5">
        <span className="inline-block w-3.5 h-3.5 rounded-xs" style={{ background: color, border: same[0] === 'Not found' ? '1px dashed #fda4af' : undefined }} />
        <span className="font-medium">{same.join(' / ')}</span>
      </span>
    })}
  </div>
}

function Select({ label, value, onChange, options }: { label: string, value: string, onChange: (v: string) => void, options: { value: string, label: string }[] }) {
  return <label className="flex items-center gap-2 text-xs text-slate-600 font-mono">
    <span>{label}</span>
    <select value={value} onChange={e => onChange(e.target.value)} className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs bg-white text-slate-800 font-sans shadow-2xs">
      {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  </label>
}

function Chip({ cat, text }: { cat: Cat, text?: string }) {
  return <span title={cat} className="inline-block rounded px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap shadow-2xs"
    style={{ background: CAT_COLOR[cat], color: CAT_INK[cat], border: cat === 'Not found' ? '1px dashed #fda4af' : undefined, fontFamily: 'var(--font-mono)' }}>{text ?? CODE[cat]}</span>
}

function Marker({ shape, x, y, color }: { shape: typeof SHAPES[number], x: number, y: number, color: string }) {
  const s = 6, common = { fill: color, stroke: '#fff', strokeWidth: 1.5 }
  if (shape === 'triangle') return <polygon points={`${x},${y - s} ${x + s},${y + s * 0.8} ${x - s},${y + s * 0.8}`} {...common} />
  if (shape === 'diamond') return <polygon points={`${x},${y - s} ${x + s},${y} ${x},${y + s} ${x - s},${y}`} {...common} />
  if (shape === 'square') return <rect x={x - s * 0.8} y={y - s * 0.8} width={s * 1.6} height={s * 1.6} {...common} />
  if (shape === 'star') {
    const pts = Array.from({ length: 10 }, (_, i) => { const r = i % 2 ? s * 0.45 : s * 1.1, a = Math.PI / 5 * i - Math.PI / 2; return `${x + r * Math.cos(a)},${y + r * Math.sin(a)}` }).join(' ')
    return <polygon points={pts} {...common} />
  }
  return <circle cx={x} cy={y} r={s * 0.85} {...common} />
}

export default function SeatInsights({
  rows: initialRows,
  initialMaker,
  initialYear,
  initialSegment,
  initialPriceTier,
}: {
  rows?: Row[]
  initialMaker?: string
  initialYear?: string
  initialSegment?: string
  initialPriceTier?: string
} = {}) {
  const [fetchedRows, setFetchedRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(!initialRows || initialRows.length === 0)
  const [error, setError] = useState('')
  const [saveToast, setSaveToast] = useState(false)

  const rows = initialRows && initialRows.length > 0 ? initialRows : fetchedRows

  useEffect(() => {
    if (initialRows && initialRows.length > 0) {
      setLoading(false)
      return
    }
    const controller = new AbortController()
    ;(async () => {
      try {
        const all: Row[] = []
        for (;;) {
          const res = await fetch(`/api/features?offset=${all.length}&limit=500`, { signal: controller.signal })
          if (!res.ok) throw new Error(`HTTP ${res.status}`)
          const page = (await res.json()).rows as Row[]
          if (!Array.isArray(page)) throw new Error('Invalid API response')
          all.push(...page)
          if (page.length === 0) break
        }
        setFetchedRows(all)
      } catch (e) { if (!controller.signal.aborted) setError(String(e)) }
      finally { if (!controller.signal.aborted) setLoading(false) }
    })()
    return () => controller.abort()
  }, [initialRows])

  // Top-level global filtering
  const [selectedMaker, setSelectedMaker] = useState(initialMaker ?? '')
  const [year, setYear] = useState(initialYear ?? '')
  const [segment, setSegment] = useState(initialSegment ?? '')
  const [priceTier, setPriceTier] = useState(initialPriceTier ?? '')

  const makers = useMemo(() => [...new Set(rows.map(r => String(r.maker ?? '')).filter(Boolean))].sort(), [rows])
  const years = useMemo(() => [...new Set(rows.map(r => String(r.my ?? '')).filter(Boolean))].sort().reverse(), [rows])
  const segments = useMemo(() => [...new Set(rows.map(r => String(r.class ?? '')).filter(s => s && s !== 'null'))].sort(), [rows])

  // Filtered dataset cascading to all sections
  const data = useMemo(() => {
    return rows.filter(r => {
      if (selectedMaker && String(r.maker).toUpperCase() !== selectedMaker.toUpperCase()) return false
      if (year && String(r.my) !== year) return false
      if (segment && String(r.class) !== segment) return false
      const price = msrpOf(r)
      if (priceTier === 'under35' && price >= 35000) return false
      if (priceTier === '35to50' && (price < 35000 || price > 50000)) return false
      if (priceTier === 'over50' && price <= 50000) return false
      return true
    })
  }, [rows, selectedMaker, year, segment, priceTier])

  const models = useMemo(() => [...new Set(data.map(modelName))].sort(), [data])

  const featureKeys = useMemo(() => [...new Set(rows.flatMap(r => Object.keys(r).filter(isFeatureKey)))]
    .filter(k => groupOf(k) !== 'Vehicle' && !NOT_BINARY.has(part(k))), [rows])
  const knownFeatures = useMemo(() => featureKeys.filter(k => data.some(r => catOf(r, k) !== 'Not found')), [featureKeys, data])

  // Section controls
  const [donutRow, setDonutRow] = useState('fr')
  const [focusFeature, setFocusFeature] = useState('')
  const [groupBy, setGroupBy] = useState<'class' | 'maker' | 'model'>('model')
  const [matrixModel, setMatrixModel] = useState('')
  const [target, setTarget] = useState('')
  const [selectedCompetitors, setSelectedCompetitors] = useState<string[]>([])
  const [evalRow, setEvalRow] = useState('fr')

  useEffect(() => { if (knownFeatures.length && !knownFeatures.includes(focusFeature)) setFocusFeature(knownFeatures.find(k => k.startsWith('mid_')) ?? knownFeatures[0]) }, [knownFeatures, focusFeature])
  useEffect(() => { if (models.length && !models.includes(matrixModel)) setMatrixModel(models[0]) }, [models, matrixModel])
  useEffect(() => {
    if (models.length && !models.includes(target)) {
      const honda = models.find(m => /^(honda|acura)/i.test(m)) ?? models[0]
      setTarget(honda)
    }
  }, [models, target])

  // Initialize competitor choices when target changes
  useEffect(() => {
    if (models.length && target) {
      const others = models.filter(m => m !== target)
      setSelectedCompetitors(prev => {
        const stillValid = prev.filter(c => others.includes(c))
        return stillValid.length > 0 ? stillValid : others.slice(0, 4)
      })
    }
  }, [models, target])

  // 1. Thermal comfort by row
  const thermal = useMemo(() => ['fr_heat', 'fr_avs', 'mid_heat', 'mid_avs', 'rr_heat', 'rr_avs'].filter(k => featureKeys.includes(k)).map(key => {
    const point: Record<string, string | number> = { name: shortLabel(key).replace('Heated', 'Heat').replace('Ventilated', 'AVS') }
    const counts = { Standard: 0, Option: 0, NA: 0, 'Not found': 0 }
    data.forEach(r => { const c = catOf(r, key); counts[c === 'PWR' || c === 'MAN' ? 'Standard' : c === 'PWR option' ? 'Option' : c]++ })
    for (const [c, n] of Object.entries(counts)) point[c] = pct(n, data.length)
    return point
  }), [featureKeys, data])
  const expected = thermal.filter(p => Number(p.Standard) + Number(p.Option) >= 60).map(p => String(p.name))
  const lacking = thermal.filter(p => Number(p.Standard) + Number(p.Option) < 60 && Number(p['Not found']) < 100).map(p => `${p.name} ${Number(p.Standard) + Number(p.Option)}%`)

  // 2. Feature split donuts
  const donuts = useMemo(() => {
    const groups = ROWS.find(r => r.id === donutRow)!.groups
    return featureKeys.filter(k => groups.includes(groupOf(k))).map(key => {
      const counts = new Map<Cat, number>()
      data.forEach(r => { const c = catOf(r, key); counts.set(c, (counts.get(c) ?? 0) + 1) })
      return { key, slices: CAT_ORDER.filter(c => counts.has(c)).map(c => ({ name: c, value: counts.get(c)! })) }
    })
  }, [featureKeys, data, donutRow])
  const donutsKnown = donuts.filter(d => d.slices.some(s => s.name !== 'Not found'))
  const donutsUnknown = donuts.filter(d => !d.slices.some(s => s.name !== 'Not found'))

  // 3. Application count
  const penetration = useMemo(() => {
    if (!focusFeature) return null
    const groupOfRow = (r: Row) => groupBy === 'model' ? modelName(r) : groupBy === 'maker' ? titleCase(String(r.maker ?? '')) : String(r.class && r.class !== 'null' ? r.class : 'Unclassified')
    const cols = [...new Set(data.map(groupOfRow))].sort()
    const cats = CAT_ORDER.filter(c => data.some(r => catOf(r, focusFeature) === c))
    const cell = (c: Cat, g: string | null) => {
      const pool = g == null ? data : data.filter(r => groupOfRow(r) === g)
      const n = pool.filter(r => catOf(r, focusFeature) === c).length
      return { n, p: pct(n, pool.length) }
    }
    return { cols, cats, cell }
  }, [focusFeature, data, groupBy])

  // 4. MSRP range
  const priceRanges = useMemo(() => {
    if (!focusFeature) return []
    return models.map(m => {
      const trims = data.filter(r => modelName(r) === m && msrpOf(r) > 0)
      const withF = trims.filter(r => !['NA', 'Not found'].includes(catOf(r, focusFeature)))
      const prices = trims.map(msrpOf), fp = withF.map(msrpOf)
      return { model: m, min: Math.min(...prices), max: Math.max(...prices), fMin: fp.length ? Math.min(...fp) : null, fMax: fp.length ? Math.max(...fp) : null, n: withF.length, total: trims.length }
    }).filter(r => r.total > 0).sort((a, b) => (a.fMin ?? Infinity) - (b.fMin ?? Infinity))
  }, [focusFeature, models, data])
  const entry = priceRanges.find(p => p.fMin != null)

  // 5. Trim walk
  const matrixTrims = useMemo(() => data.filter(r => modelName(r) === matrixModel).sort((a, b) => msrpOf(a) - msrpOf(b)), [data, matrixModel])

  // 6. Upgraded Win / Lose eval vs selectable individual competitors
  const evalData = useMemo(() => {
    const comps = selectedCompetitors.filter(c => c !== target && models.includes(c))
    if (!target || !comps.length) return null
    const best = (m: string, key: string) => {
      const lv = data.filter(r => modelName(r) === m).map(r => LEVEL[catOf(r, key)]).filter((v): v is number => v != null)
      return lv.length ? Math.max(...lv) : null
    }
    const groups = ROWS.find(r => r.id === evalRow)!.groups
    const items = featureKeys.filter(k => groups.includes(groupOf(k))).map(key => {
      const mine = best(target, key)
      const scores = comps.map(c => {
        const theirs = best(c, key)
        return mine == null || theirs == null ? null : Math.max(-2, Math.min(2, theirs - mine))
      })
      const known = scores.filter((s): s is number => s != null)
      const wl = !known.length ? '' : known.some(s => s > 0) ? 'L' : known.some(s => s < 0) ? 'W' : '-'
      return { key, scores, wl }
    }).filter(i => i.scores.some(s => s != null))

    // Scorecard per competitor
    const scorecards = comps.map((c, ci) => {
      let wins = 0, ties = 0, losses = 0
      items.forEach(it => {
        const s = it.scores[ci]
        if (s == null) return
        if (s < 0) wins++
        else if (s > 0) losses++
        else ties++
      })
      return { competitor: c, wins, ties, losses, net: wins - losses }
    })

    return { comps, items, scorecards }
  }, [models, target, selectedCompetitors, data, featureKeys, evalRow])

  function toggleCompetitor(comp: string) {
    setSelectedCompetitors(prev => {
      if (prev.includes(comp)) {
        if (prev.length <= 1) return prev
        return prev.filter(c => c !== comp)
      } else {
        return [...prev, comp]
      }
    })
  }

  function handleSavePreset() {
    try {
      const preset = {
        name: `Seat Insights: ${target || 'Summary'} (${new Date().toLocaleTimeString()})`,
        date: new Date().toISOString(),
        selectedMaker,
        year,
        segment,
        priceTier,
        target,
        selectedCompetitors,
      }
      const existing = JSON.parse(localStorage.getItem('fcri_saved_views') || '[]')
      localStorage.setItem('fcri_saved_views', JSON.stringify([preset, ...existing].slice(0, 15)))
      setSaveToast(true)
      setTimeout(() => setSaveToast(false), 2500)
    } catch { /* ignore */ }
  }

  if (loading) return <div className="text-center py-24 text-sm text-slate-500">Loading benchmarking data from Supabase (2025_data)…</div>
  if (error) return <div className="text-center py-24 text-sm text-[#c0392b]">Could not load data: {error}</div>
  if (!rows.length) return <div className="text-center py-24 text-sm text-slate-500">No vehicles in the database yet.</div>

  const featureOptions = knownFeatures.map(k => ({ value: k, label: fullLabel(k) }))
  const rowOptions = ROWS.map(r => ({ value: r.id, label: r.title }))
  const focusName = focusFeature ? fullLabel(focusFeature) : 'Feature'

  return <div className="min-h-screen bg-[#f8fafc] text-slate-800">
    <main className="max-w-6xl mx-auto px-4 sm:px-8 pt-8 pb-16">
      {/* Top Banner & Title */}
      <div className="flex flex-wrap items-end justify-between gap-4 mb-5">
        <div>
          <p className="text-[11px] uppercase tracking-wider mb-1 font-mono font-bold text-[#c0392b]">Step 1 · Seat Insights</p>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900">Seat Benchmark Summary</h1>
          <p className="text-sm mt-1 text-slate-600">
            {models.length} model{models.length === 1 ? '' : 's'} · {data.length} trims benchmarked (from {rows.length} in database)
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={handleSavePreset}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50 shadow-2xs cursor-pointer"
          >
            <Bookmark className="w-3.5 h-3.5 text-slate-600" />
            <span>Save View Preset</span>
          </button>
          <button
            onClick={() => window.print()}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-black shadow-2xs cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5 text-slate-300" />
            <span>Export / Print</span>
          </button>
        </div>
      </div>

      {saveToast && (
        <div className="mb-4 p-3 bg-emerald-50 border border-emerald-300 text-emerald-800 text-xs rounded-lg flex items-center justify-between animate-in fade-in">
          <span className="flex items-center gap-1.5">
            <Check className="w-3.5 h-3.5 text-emerald-600" />
            <span>View configuration saved to local storage.</span>
          </span>
          <span className="font-semibold text-emerald-700">Available across sessions</span>
        </div>
      )}

      {/* Global Cascading Filter Bar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs mb-6">
        <div className="flex items-center justify-between pb-2.5 mb-2.5 border-b border-slate-100">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
            <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500" />
            <span>Global Data Filter</span>
            <span className="text-[11px] text-slate-400 font-normal font-sans">(Cascades to all 6 charts below)</span>
          </span>
          {(selectedMaker || year || segment || priceTier) && (
            <button
              onClick={() => { setSelectedMaker(''); setYear(''); setSegment(''); setPriceTier('') }}
              className="text-xs text-blue-600 hover:underline font-medium cursor-pointer"
            >
              Reset Filters
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Select label="Make" value={selectedMaker} onChange={setSelectedMaker} options={[{ value: '', label: 'All Makes' }, ...makers.map(m => ({ value: m, label: m }))]} />
          <Select label="Model Year" value={year} onChange={setYear} options={[{ value: '', label: 'All Years' }, ...years.map(y => ({ value: y, label: y }))]} />
          <Select label="Segment" value={segment} onChange={setSegment} options={[{ value: '', label: 'All Segments' }, ...segments.map(s => ({ value: s, label: s }))]} />
          <Select label="MSRP Range" value={priceTier} onChange={setPriceTier} options={[
            { value: '', label: 'All Prices' },
            { value: 'under35', label: 'Under $35k' },
            { value: '35to50', label: '$35k - $50k' },
            { value: 'over50', label: 'Over $50k' },
          ]} />
        </div>
      </div>

      {/* 1. Thermal comfort by row */}
      <Section n={1} title="Seat thermal comfort by row"
        takeaway={thermal.length ? <>{expected.length ? <><b>{expected.join(', ')}</b> {expected.length === 1 ? 'is' : 'are'} expected (on ≥60% of trims). </> : null}{lacking.length ? <>Less common: {lacking.join(' · ')}.</> : null}</> : undefined}>
        {thermal.length ? <>
          <Legend cats={['Standard', 'Option', 'NA', 'Not found']} />
          <div style={{ height: 300 }} className="mt-4">
            <ResponsiveContainer>
              <BarChart data={thermal} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barCategoryGap="28%">
                <CartesianGrid stroke={T.line} vertical={false} />
                <XAxis dataKey="name" tick={{ fill: T.ink, fontSize: 12 }} axisLine={false} tickLine={false} />
                <YAxis unit="%" domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tick={{ fill: T.ink2, fontSize: 12 }} axisLine={false} tickLine={false} width={44} />
                <Tooltip formatter={(v, name) => [`${v}% of trims`, name]} cursor={{ fill: 'rgba(0,0,0,0.04)' }} />
                {(['Standard', 'Option', 'NA', 'Not found'] as Cat[]).map(c => <Bar key={c} dataKey={c} stackId="s" fill={CAT_COLOR[c]} stroke={c === 'Not found' ? '#fda4af' : '#fff'} strokeDasharray={c === 'Not found' ? '4 3' : undefined} strokeWidth={c === 'Not found' ? 1.5 : 2} maxBarSize={72} isAnimationActive={false}>
                  <LabelList dataKey={c} position="center" formatter={(v: unknown) => Number(v) >= 8 ? `${v}%` : ''} style={{ fill: CAT_INK[c], fontSize: 11, fontWeight: 700 }} />
                </Bar>)}
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="text-[11px] mt-2 text-slate-400">*Based on {data.length} trims currently selected in the active filter.</p>
        </> : <Empty>No heat / ventilation fields found for this filter.</Empty>}
      </Section>

      {/* 2. Feature split donuts */}
      <Section n={2} title="Feature application split" takeaway="How each seat function is applied across benchmarked trims: power, manual, option, or not available."
        right={<Select label="Row" value={donutRow} onChange={setDonutRow} options={rowOptions} />}>
        <Legend cats={CAT_ORDER.filter(c => donutsKnown.some(d => d.slices.some(s => s.name === c)))} />
        {donutsKnown.length ? <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 mt-4">
          {donutsKnown.map(d => {
            const total = d.slices.reduce((s, x) => s + x.value, 0)
            return <div key={d.key} className="rounded-xl p-3.5 bg-slate-50 border border-slate-200">
              <p className="text-xs font-bold text-center text-slate-800 mb-1">{shortLabel(d.key)}</p>
              <div style={{ height: 130 }}>
                <ResponsiveContainer>
                  <PieChart>
                    <Tooltip formatter={(v, name) => [`${v} (${pct(Number(v), total)}%)`, name]} />
                    <Pie data={d.slices} dataKey="value" nameKey="name" innerRadius="50%" outerRadius="82%" paddingAngle={d.slices.length > 1 ? 2 : 0} stroke="#fff" strokeWidth={2} isAnimationActive={false}>
                      {d.slices.map(s => <Cell key={s.name} fill={CAT_COLOR[s.name]} />)}
                    </Pie>
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="flex flex-wrap justify-center gap-x-2 gap-y-1 mt-1">
                {d.slices.map(s => <span key={s.name} className="text-[10px] whitespace-nowrap text-slate-600"><Chip cat={s.name} /> {s.value}</span>)}
              </div>
            </div>
          })}
        </div> : <div className="mt-4"><Empty>No data collected for this row yet.</Empty></div>}
      </Section>

      {/* 3. Application count */}
      <Section n={3} title={`${focusName}: application count`} takeaway="Number and share of trims per application type, broken out by group."
        right={<div className="flex flex-wrap gap-3">
          <Select label="Feature" value={focusFeature} onChange={setFocusFeature} options={featureOptions} />
          <Select label="Group by" value={groupBy} onChange={v => setGroupBy(v as typeof groupBy)} options={[{ value: 'model', label: 'Model' }, { value: 'maker', label: 'Make' }, { value: 'class', label: 'Segment' }]} />
        </div>}>
        {penetration ? <div className="overflow-x-auto border border-slate-200 rounded-xl">
          <table className="text-sm border-collapse w-full">
            <thead className="bg-slate-50 border-b border-slate-200"><tr className="text-slate-600">
              <th className="text-left font-bold py-2.5 px-3 text-xs font-mono">{featureLabel(focusFeature)}</th>
              {penetration.cols.map(c => <th key={c} className="font-semibold py-2.5 px-3 text-xs text-center">{c}</th>)}
              {penetration.cols.length > 1 && <th className="font-bold py-2.5 px-3 text-xs text-center text-slate-900">Total</th>}
            </tr></thead>
            <tbody>{penetration.cats.map(c => <tr key={c} className="border-t border-slate-100 hover:bg-slate-50/50">
              <td className="py-2.5 px-3"><Chip cat={c} text={c} /></td>
              {[...penetration.cols, ...(penetration.cols.length > 1 ? [null] : [])].map(g => {
                const { n, p } = penetration.cell(c, g)
                return <td key={g ?? 'all'} className="py-2.5 px-3 text-center whitespace-nowrap text-xs"
                  style={{ background: n ? `color-mix(in srgb, ${CAT_COLOR[c]} ${Math.round(6 + p * 0.25)}%, white)` : undefined, color: T.ink, fontWeight: g == null ? 700 : 400 }}>{n ? `${n} (${p}%)` : '–'}</td>
              })}
            </tr>)}</tbody>
          </table>
        </div> : <Empty>No feature data yet.</Empty>}
      </Section>

      {/* 4. MSRP range */}
      <Section n={4} title={`${focusName}: MSRP range`}
        takeaway={entry ? <>Feature starts at <b>{money(entry.fMin!)}</b> MSRP ({entry.model}). Gray line = model's full MSRP range; blue bar = trims with feature.</> : 'No trim offers this feature yet.'}>
        {priceRanges.length ? (() => {
          const lo = Math.floor(Math.min(...priceRanges.map(p => p.min)) / 5000) * 5000
          const hi = Math.ceil(Math.max(...priceRanges.map(p => p.max)) / 5000) * 5000
          const span = Math.max(hi - lo, 5000)
          const x = (v: number) => `${((v - lo) / span) * 100}%`
          const ticks = Array.from({ length: Math.round(span / 5000) + 1 }, (_, i) => lo + i * 5000)
          return <div>
            {priceRanges.map(p => <div key={p.model} className="grid items-center gap-3 py-2 border-b border-slate-100 last:border-0" style={{ gridTemplateColumns: '170px 1fr 150px' }}>
              <span className="text-sm font-medium text-slate-800 truncate">{p.model}</span>
              <div className="relative h-5 mx-2">
                <div className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full" style={{ left: x(p.min), width: `calc(${x(p.max)} - ${x(p.min)})`, background: '#cbd5e1' }} title={`${p.model}: ${money(p.min)}–${money(p.max)}`} />
                {p.fMin != null && <div className="absolute top-1/2 h-3.5 -translate-y-1/2 rounded-full shadow-xs" style={{ left: `calc(${x(p.fMin)} - 6px)`, width: `calc(${x(p.fMax!)} - ${x(p.fMin)} + 12px)`, background: CAT_COLOR.PWR }} title={`With feature: ${money(p.fMin)}–${money(p.fMax!)}`} />}
              </div>
              <span className="text-xs text-right text-slate-600 font-mono">{p.fMin != null ? `from ${money(p.fMin)} · ${p.n}/${p.total}` : `none · 0/${p.total}`}</span>
            </div>)}
            <div className="grid gap-3 mt-2" style={{ gridTemplateColumns: '170px 1fr 150px' }}>
              <span />
              <div className="relative h-4 mx-2 text-[11px] text-slate-400 font-mono">{ticks.map(t => <span key={t} className="absolute -translate-x-1/2" style={{ left: x(t) }}>{money(t)}</span>)}</div>
            </div>
          </div>
        })() : <Empty>No MSRP data yet.</Empty>}
      </Section>

      {/* 5. Trim walk */}
      <Section n={5} title={`${matrixModel}: trim walk`} takeaway="Seat content per trim ordered by MSRP."
        right={<Select label="Model" value={matrixModel} onChange={setMatrixModel} options={models.map(m => ({ value: m, label: m }))} />}>
        <Legend cats={['PWR', 'Standard', 'PWR option', 'Option', 'MAN', 'NA']} />
        <div className="overflow-x-auto mt-4 border border-slate-200 rounded-xl">
          <table className="text-xs border-separate border-spacing-0 w-full">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200">
                <th className="sticky left-0 bg-slate-50 text-left py-2.5 px-3 font-bold text-slate-700 min-w-44 border-r border-slate-200">Feature</th>
                {matrixTrims.map(t => <th key={String(t.id)} className="px-3 py-2.5 font-bold text-center whitespace-nowrap text-slate-900">{String(t.trim ?? '')}<div className="font-normal text-slate-500 font-mono">{msrpOf(t) ? `$${msrpOf(t).toLocaleString()}` : ''}</div></th>)}
              </tr>
            </thead>
            <tbody>
              {GROUPS.filter(g => g.title !== 'Vehicle').map(g => {
                const keys = featureKeys.filter(k => groupOf(k) === g.title && matrixTrims.some(t => catOf(t, k) !== 'Not found'))
                if (!keys.length) return null
                return [
                  <tr key={g.title}><td colSpan={matrixTrims.length + 1} className="pt-3 pb-1 px-3 text-[11px] uppercase tracking-wider font-mono font-bold text-[#c0392b] bg-slate-100/60">{g.title}</td></tr>,
                  ...keys.map(k => <tr key={k} className="hover:bg-slate-50/60">
                    <td className="sticky left-0 bg-white py-1.5 px-3 text-slate-800 border-t border-r border-slate-100 font-medium">{featureLabel(k)}</td>
                    {matrixTrims.map(t => <td key={String(t.id)} className="px-3 py-1.5 text-center border-t border-slate-100" title={String(t[k] ?? '')}><Chip cat={catOf(t, k)} /></td>)}
                  </tr>),
                ]
              })}
            </tbody>
          </table>
        </div>
      </Section>

      {/* 6. Specialized Windows Linkout */}
      <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 text-white rounded-2xl p-6 shadow-md border border-slate-700 flex flex-wrap items-center justify-between gap-4 my-6">
        <div>
          <span className="text-xs font-mono font-bold uppercase tracking-wider text-amber-400">Automotive Intelligence</span>
          <h3 className="text-lg font-bold text-white mt-1">Dedicated Benchmarking Windows Available</h3>
          <p className="text-xs text-slate-300 max-w-xl mt-1">
            For head-to-head competitor scorecards, MSRP penetration curves, and single-vehicle engineering blueprints, open the dedicated <b>Win / Loss Benchmark</b>, <b>Price Tier Matrix</b>, and <b>Trim Spec Deep Dive</b> windows from the top <b>View</b> or <b>File</b> menu.
          </p>
        </div>
      </div>
    </main>
  </div>
}

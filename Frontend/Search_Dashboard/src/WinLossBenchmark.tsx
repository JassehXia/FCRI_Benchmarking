import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Check,
  AlertTriangle,
  Minus,
  Trophy,
  Scale,
  Sparkles,
  Download,
  Bookmark,
  Printer,
  ChevronRight,
  ShieldCheck,
  Zap,
} from 'lucide-react'
import { GROUPS, featureLabel, fullLabel, groupOf, isFeatureKey, kindOf, modelName, valueText, vehicleName, type Row } from './features'
import { SaveSlideButton } from './SlidesPanel'
import { saveSlide, snapshot } from './slides'

type Cat = 'PWR' | 'Standard' | 'PWR option' | 'Option' | 'MAN' | 'NA' | 'Not found'
const LEVEL: Record<Cat, number | null> = { PWR: 3, Standard: 3, 'PWR option': 2, Option: 2, MAN: 1, NA: 0, 'Not found': null }

function catOf(row: Row, key: string): Cat {
  const kind = kindOf(row, key)
  if (kind === 'err') return 'Not found'
  if (kind === 'no') return 'NA'
  const t = String(row[key] ?? '').toUpperCase()
  if (t.includes('PWR')) return t.includes('OPTION') ? 'PWR option' : 'PWR'
  if (t.includes('OPTION')) return 'Option'
  if (/\bMAN\b/.test(t)) return 'MAN'
  return 'Standard'
}

const ROWS_BY_SEAT = [
  { id: 'fr', title: '1st row', groups: ['Driver seat', 'Passenger seat', 'Front row'] },
  { id: 'mid', title: '2nd row', groups: ['2nd row'] },
  { id: 'rr', title: '3rd row', groups: ['3rd row'] },
]
const SHORT_GROUP: Record<string, string> = { 'Driver seat': 'DR', 'Passenger seat': 'AS', 'Front row': 'FR', '2nd row': 'MID', '3rd row': 'RR' }
const shortLabel = (key: string) => `${SHORT_GROUP[groupOf(key)] ?? ''} ${featureLabel(key)}`.trim()
const SERIES = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#4a3aa7', '#e34948']
const SHAPES = ['circle', 'triangle', 'diamond', 'square', 'star', 'circle', 'triangle', 'diamond'] as const

function MarkerIcon({ shape, x, y, color }: { shape: typeof SHAPES[number]; x: number; y: number; color: string }) {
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

type EvalItem = {
  key: string
  label: string
  category: 'driver' | 'passenger' | 'thermal' | 'second_row' | 'materials'
  weight: number
  betterWhen: 'higher' | 'has_power' | 'has_feature' | 'lower_weight'
  notes?: string
}

const BENCHMARK_CRITERIA: EvalItem[] = [
  { key: 'dr_slide', label: 'Driver Power Slide', category: 'driver', weight: 1, betterWhen: 'has_power' },
  { key: 'dr_recline', label: 'Driver Power Recline', category: 'driver', weight: 1, betterWhen: 'has_power' },
  { key: 'dr_height', label: 'Driver Height Adjust', category: 'driver', weight: 1, betterWhen: 'has_power' },
  { key: 'dr_tilt', label: 'Driver Cushion Tilt', category: 'driver', weight: 1, betterWhen: 'has_power' },
  { key: 'dr_lumbar', label: 'Driver Power Lumbar', category: 'driver', weight: 2, betterWhen: 'has_power' },
  { key: 'dr_cush_ext', label: 'Driver Cushion Extension', category: 'driver', weight: 1, betterWhen: 'has_feature' },
  { key: 'dr_bolster_adj', label: 'Driver Bolster Adjustment', category: 'driver', weight: 1, betterWhen: 'has_feature' },
  { key: 'dr_memory', label: 'Driver Memory Positions', category: 'driver', weight: 2, betterWhen: 'has_feature' },
  { key: 'dr_massage', label: 'Driver Massage Function', category: 'driver', weight: 2, betterWhen: 'has_feature' },

  { key: 'as_recline', label: 'Passenger Power Recline', category: 'passenger', weight: 1, betterWhen: 'has_power' },
  { key: 'as_slide', label: 'Passenger Power Slide', category: 'passenger', weight: 1, betterWhen: 'has_power' },
  { key: 'as_height', label: 'Passenger Height Adjust', category: 'passenger', weight: 2, betterWhen: 'has_power' },
  { key: 'as_lumbar', label: 'Passenger Power Lumbar', category: 'passenger', weight: 2, betterWhen: 'has_power' },
  { key: 'as_memory', label: 'Passenger Seat Memory', category: 'passenger', weight: 1, betterWhen: 'has_feature' },

  { key: 'fr_heat', label: 'Front Heated Seats', category: 'thermal', weight: 2, betterWhen: 'has_feature' },
  { key: 'fr_avs', label: 'Front Ventilated Seats', category: 'thermal', weight: 2, betterWhen: 'has_feature' },
  { key: 'rr_heat', label: 'Rear Heated Outboard', category: 'thermal', weight: 1, betterWhen: 'has_feature' },

  { key: 'mid_recline', label: '2nd Row Multi-Angle Recline', category: 'second_row', weight: 2, betterWhen: 'has_feature' },
  { key: 'mid_slide', label: '2nd Row Fore/Aft Slide', category: 'second_row', weight: 1, betterWhen: 'has_feature' },
  { key: 'mid_f_d', label: '2nd Row 60/40 Fold-Flat', category: 'second_row', weight: 1, betterWhen: 'has_feature' },

  { key: 'trim_matl', label: 'Seating Upholstery Grade', category: 'materials', weight: 1, betterWhen: 'has_feature' },
  { key: 'total_weight', label: 'Total Seat Assembly Weight', category: 'materials', weight: 1, betterWhen: 'lower_weight' },
]

export default function WinLossBenchmark({
  rows,
  onOpenEvidence,
  targetModelPattern,
  compModelPattern,
}: {
  rows: Row[]
  onOpenEvidence?: (row: Row, field: string) => void
  targetModelPattern?: string
  compModelPattern?: string
}) {
  // Preset candidates
  const candidateTrims = useMemo(() => {
    return rows.map((r, i) => ({
      index: i,
      id: String(r.id ?? i),
      label: `${r.maker ?? ''} ${r.model ?? ''} ${r.trim ?? ''} (${r.pt ?? ''})`,
      make: String(r.maker ?? ''),
      model: String(r.model ?? ''),
      trim: String(r.trim ?? ''),
      row: r,
    }))
  }, [rows])

  // Select target vehicle & competitor vehicle (matches model, make, or full trim label)
  const defaultTarget = useMemo(() => {
    const pattern = targetModelPattern ? new RegExp(targetModelPattern, 'i') : /accord|pilot|odyssey|cr-v|honda/i
    const target = candidateTrims.find(c =>
      (pattern.test(c.model) || pattern.test(c.make) || pattern.test(c.label)) &&
      (/touring|elite|sport-l|limited|xle/i.test(c.label) || true)
    )
    return target?.index ?? 0
  }, [candidateTrims, targetModelPattern])

  const defaultCompetitor = useMemo(() => {
    const pattern = compModelPattern ? new RegExp(compModelPattern, 'i') : /camry|sienna|rav4|toyota/i
    const comp = candidateTrims.find(c =>
      (pattern.test(c.model) || pattern.test(c.make) || pattern.test(c.label)) &&
      c.index !== defaultTarget &&
      (/limited|xse|xle|platinum|touring/i.test(c.label) || true)
    )
    return comp?.index ?? (candidateTrims.length > 1 ? 1 : 0)
  }, [candidateTrims, compModelPattern, defaultTarget])

  const [targetIdx, setTargetIdx] = useState<number>(defaultTarget)
  const [compIdx, setCompIdx] = useState<number>(defaultCompetitor)
  const [activeCategory, setActiveCategory] = useState<string>('all')

  useEffect(() => {
    if (candidateTrims.length > 0) {
      setTargetIdx(defaultTarget)
      setCompIdx(defaultCompetitor)
    }
  }, [defaultTarget, defaultCompetitor, candidateTrims.length])

  const targetRow = rows[targetIdx] ?? rows[0]
  const compRow = rows[compIdx] ?? rows[1] ?? rows[0]

  // Compare each criterion
  function evaluateSpec(criterion: EvalItem): 'win' | 'loss' | 'tie' {
    if (!targetRow || !compRow) return 'tie'
    const tVal = String(targetRow[criterion.key] ?? '').toUpperCase()
    const cVal = String(compRow[criterion.key] ?? '').toUpperCase()

    if (criterion.betterWhen === 'has_power') {
      const tPwr = tVal === 'PWR' || tVal === 'O' || tVal === 'PWR OPTION'
      const cPwr = cVal === 'PWR' || cVal === 'O' || cVal === 'PWR OPTION'
      if (tPwr && !cPwr) return 'win'
      if (!tPwr && cPwr) return 'loss'
      return 'tie'
    }

    if (criterion.betterWhen === 'has_feature') {
      const tHas = tVal !== 'NA' && tVal !== '-' && tVal !== '' && tVal !== 'NOT FOUND'
      const cHas = cVal !== 'NA' && cVal !== '-' && cVal !== '' && cVal !== 'NOT FOUND'
      if (tHas && !cHas) return 'win'
      if (!tHas && cHas) return 'loss'
      return 'tie'
    }

    if (criterion.betterWhen === 'lower_weight') {
      const tNum = parseFloat(tVal)
      const cNum = parseFloat(cVal)
      if (!isNaN(tNum) && !isNaN(cNum)) {
        if (tNum < cNum - 1) return 'win'
        if (tNum > cNum + 1) return 'loss'
      }
      return 'tie'
    }

    return 'tie'
  }

  const results = useMemo(() => {
    return BENCHMARK_CRITERIA.map(crit => {
      const outcome = evaluateSpec(crit)
      return {
        ...crit,
        outcome,
        targetVal: targetRow ? valueText(targetRow, crit.key) : '—',
        compVal: compRow ? valueText(compRow, crit.key) : '—',
      }
    })
  }, [targetRow, compRow])

  const filteredResults = useMemo(() => {
    if (activeCategory === 'all') return results
    return results.filter(r => r.category === activeCategory)
  }, [results, activeCategory])

  const [viewMode, setViewMode] = useState<'scorecard' | 'differential'>('scorecard')
  const [evalRow, setEvalRow] = useState<string>('fr')
  const scatterRef = useRef<HTMLDivElement>(null)

  const models = useMemo(() => [...new Set(rows.map(modelName))].sort(), [rows])
  const targetModel = targetRow ? modelName(targetRow) : (models[0] ?? '')
  const featureKeys = useMemo(() => [...new Set(rows.flatMap(r => Object.keys(r)))].filter(k => isFeatureKey(k)), [rows])

  // Teammate's multi-competitor differential score data
  const evalData = useMemo(() => {
    const comps = models.filter(m => m !== targetModel).slice(0, SERIES.length)
    if (!targetModel || !comps.length) return null
    const best = (m: string, key: string) => {
      const lv = rows.filter(r => modelName(r) === m).map(r => LEVEL[catOf(r, key)]).filter((v): v is number => v != null)
      return lv.length ? Math.max(...lv) : null
    }
    const groups = ROWS_BY_SEAT.find(r => r.id === evalRow)?.groups ?? ['Driver seat', 'Passenger seat', 'Front row']
    const pool = rows.filter(r => [targetModel, ...comps].includes(modelName(r)))
    const items = featureKeys
      .filter(k => groups.includes(groupOf(k)) && pool.some(r => !['NA', 'Not found'].includes(catOf(r, k))))
      .map(key => {
        const mine = best(targetModel, key)
        const scores = comps.map(c => {
          const theirs = best(c, key)
          return mine == null || theirs == null ? null : Math.max(-2, Math.min(2, theirs - mine))
        })
        const known = scores.filter((s): s is number => s != null)
        const wl = !known.length ? '' : known.some(s => s > 0) ? 'L' : known.some(s => s < 0) ? 'W' : '-'
        return { key, scores, wl }
      })
      .filter(i => i.scores.some(s => s != null))
    return { comps, items }
  }, [models, targetModel, rows, featureKeys, evalRow])

  const wins = results.filter(r => r.outcome === 'win')
  const losses = results.filter(r => r.outcome === 'loss')
  const ties = results.filter(r => r.outcome === 'tie')
  const netScore = wins.length - losses.length

  return (
    <div className="h-full overflow-y-auto bg-slate-50 text-slate-800 p-4 sm:p-6 space-y-6">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2">
            <Trophy className="w-5 h-5 text-amber-500" />
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">Competitive Win / Loss Benchmark</h1>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Head-to-head seat architecture scorecard, feature superiority scoring, and trim package deltas.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {/* View Toggle */}
          <div className="flex items-center bg-slate-200/80 p-0.5 rounded-lg border border-slate-300">
            <button
              onClick={() => setViewMode('scorecard')}
              className={`px-3 py-1 text-xs font-semibold rounded-md transition-all cursor-pointer ${
                viewMode === 'scorecard'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Detailed Scorecard
            </button>
            <button
              onClick={() => setViewMode('differential')}
              className={`px-3 py-1 text-xs font-semibold rounded-md transition-all cursor-pointer ${
                viewMode === 'differential'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Differential Matrix
            </button>
          </div>

          <SaveSlideButton
            onSave={async () => {
              if (viewMode === 'differential' && scatterRef.current) {
                const img = await snapshot(scatterRef.current)
                saveSlide({
                  title: `${targetModel} vs Competitors: Differential Scatter`,
                  subtitle: `Row: ${ROWS_BY_SEAT.find(r => r.id === evalRow)?.title ?? 'All'} · Competitors: ${evalData?.comps.join(', ') ?? 'All'}`,
                  origin: 'Seat Insights',
                  image: img,
                })
              } else {
                saveSlide({
                  title: `${targetRow ? vehicleName(targetRow) + ' ' + targetRow.trim : 'Target'} vs ${compRow ? vehicleName(compRow) + ' ' + compRow.trim : 'Competitor'} Win/Loss Scorecard`,
                  subtitle: `Wins: ${wins.length} | Losses: ${losses.length} | Ties: ${ties.length} (${activeCategory} category)`,
                  origin: 'Seat Insights',
                  table: {
                    headers: ['Criterion', 'Target Spec', 'Competitor Spec', 'Outcome'],
                    rows: filteredResults.map(r => [
                      r.label,
                      r.targetVal,
                      r.compVal,
                      r.outcome.toUpperCase(),
                    ]),
                    fills: filteredResults.map(r => [
                      null,
                      null,
                      null,
                      r.outcome === 'win' ? '#d1fae5' : r.outcome === 'loss' ? '#ffe4e6' : '#f1f5f9',
                    ]),
                  },
                })
              }
            }}
          />
          <button
            onClick={() => window.print()}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50 shadow-2xs cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5 text-slate-500" />
            <span>Print Report</span>
          </button>
        </div>
      </div>

      {viewMode === 'scorecard' ? (
        <>
          {/* Competitor Selector Bar */}
          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-blue-700 mb-1.5 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-blue-600" />
              <span>Target Vehicle (Benchmark Target)</span>
            </label>
            <select
              value={targetIdx}
              onChange={e => setTargetIdx(Number(e.target.value))}
              className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {candidateTrims.map(c => (
                <option key={c.index} value={c.index}>
                  {c.label}
                </option>
              ))}
            </select>
            {targetRow && (
              <p className="text-[11px] text-slate-500 mt-1">
                MSRP: {targetRow.msrp ? `$${Number(targetRow.msrp).toLocaleString()}` : '—'} · Powertrain: {String(targetRow.pt ?? '—')}
              </p>
            )}
          </div>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-amber-700 mb-1.5 flex items-center gap-1.5">
              <Scale className="w-4 h-4 text-amber-600" />
              <span>Comparison Competitor</span>
            </label>
            <select
              value={compIdx}
              onChange={e => setCompIdx(Number(e.target.value))}
              className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
            >
              {candidateTrims.map(c => (
                <option key={c.index} value={c.index}>
                  {c.label}
                </option>
              ))}
            </select>
            {compRow && (
              <p className="text-[11px] text-slate-500 mt-1">
                MSRP: {compRow.msrp ? `$${Number(compRow.msrp).toLocaleString()}` : '—'} · Powertrain: {String(compRow.pt ?? '—')}
              </p>
            )}
          </div>
        </div>

        {/* Quick Comparison Presets */}
        <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-semibold text-slate-400 font-mono">Quick Pairs:</span>
          {[
            { label: 'Accord Touring vs Camry XLE', target: /accord/i, targetSub: /touring/i, comp: /camry/i, compSub: /xle/i },
            { label: 'Accord Sport-L vs Camry SE', target: /accord/i, targetSub: /sport-l/i, comp: /camry/i, compSub: /se/i },
            { label: 'Odyssey Elite vs Sienna Platinum', target: /odyssey/i, targetSub: /elite|sport-l/i, comp: /sienna/i, compSub: /platinum|xle/i },
            { label: 'Pilot Elite vs Highlander Limited', target: /pilot/i, targetSub: /elite|touring/i, comp: /highlander|grand|sienna/i, compSub: /limited|platinum/i },
          ].map((preset, i) => (
            <button
              key={i}
              onClick={() => {
                const t = candidateTrims.find(c => preset.target.test(c.model) && preset.targetSub.test(c.label))
                const cp = candidateTrims.find(c => preset.comp.test(c.model) && preset.compSub.test(c.label))
                if (t) setTargetIdx(t.index)
                if (cp) setCompIdx(cp.index)
              }}
              className="text-xs bg-slate-100 hover:bg-slate-200 text-slate-700 px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors"
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-emerald-800 uppercase tracking-wide">Target Wins</span>
            <Check className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-bold text-emerald-900 mt-1">{wins.length}</div>
          <p className="text-[11px] text-emerald-700 mt-0.5">Superior seating features</p>
        </div>

        <div className="bg-rose-50 border border-rose-200 rounded-xl p-3.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-rose-800 uppercase tracking-wide">Target Losses</span>
            <AlertTriangle className="w-4 h-4 text-rose-600" />
          </div>
          <div className="text-2xl font-bold text-rose-900 mt-1">{losses.length}</div>
          <p className="text-[11px] text-rose-700 mt-0.5">Deficits vs competitor</p>
        </div>

        <div className="bg-slate-100 border border-slate-200 rounded-xl p-3.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700 uppercase tracking-wide">Equal Parity</span>
            <Minus className="w-4 h-4 text-slate-500" />
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-1">{ties.length}</div>
          <p className="text-[11px] text-slate-600 mt-0.5">Identical spec tiers</p>
        </div>

        <div className="bg-blue-50 border border-blue-200 rounded-xl p-3.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-blue-800 uppercase tracking-wide">Net Advantage</span>
            <Zap className="w-4 h-4 text-blue-600" />
          </div>
          <div className="text-2xl font-bold text-blue-900 mt-1">
            {netScore > 0 ? `+${netScore}` : netScore}
          </div>
          <p className="text-[11px] text-blue-700 mt-0.5">
            {netScore > 0 ? 'Competitive lead' : netScore < 0 ? 'Competitive deficit' : 'Tied benchmark'}
          </p>
        </div>
      </div>

      {/* Category Filter Tabs */}
      <div className="flex items-center gap-1.5 border-b border-slate-200 pb-2 overflow-x-auto text-xs">
        {[
          { id: 'all', label: `All Criteria (${results.length})` },
          { id: 'driver', label: `Driver Seat (${results.filter(r => r.category === 'driver').length})` },
          { id: 'passenger', label: `Front Passenger (${results.filter(r => r.category === 'passenger').length})` },
          { id: 'thermal', label: `Thermal & Comfort (${results.filter(r => r.category === 'thermal').length})` },
          { id: 'second_row', label: `2nd Row & Cargo (${results.filter(r => r.category === 'second_row').length})` },
          { id: 'materials', label: `Materials & Mass (${results.filter(r => r.category === 'materials').length})` },
        ].map(cat => (
          <button
            key={cat.id}
            onClick={() => setActiveCategory(cat.id)}
            className={`px-3 py-1.5 rounded-lg font-medium whitespace-nowrap cursor-pointer transition-colors ${
              activeCategory === cat.id
                ? 'bg-slate-900 text-white shadow-2xs'
                : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
            }`}
          >
            {cat.label}
          </button>
        ))}
      </div>

      {/* Detailed Evaluation Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="min-w-full text-xs border-collapse">
            <thead>
              <tr className="bg-slate-100/80 border-b border-slate-200 text-slate-700 font-bold uppercase tracking-wider text-[11px]">
                <th className="p-3 text-left w-56">Seating Criterion</th>
                <th className="p-3 text-left w-48 text-blue-900">
                  {targetRow ? `${targetRow.maker} ${targetRow.model} ${targetRow.trim}` : 'Target'}
                </th>
                <th className="p-3 text-left w-48 text-amber-900">
                  {compRow ? `${compRow.maker} ${compRow.model} ${compRow.trim}` : 'Competitor'}
                </th>
                <th className="p-3 text-center w-28">Benchmark Result</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredResults.map(item => (
                <tr key={item.key} className="hover:bg-slate-50/70 transition-colors">
                  <td className="p-3 font-semibold text-slate-900">
                    <div>{item.label}</div>
                    <div className="text-[10px] text-slate-400 font-mono">{item.key}</div>
                  </td>
                  <td className="p-3">
                    <span className="font-medium text-slate-800 bg-blue-50/70 px-2 py-0.5 rounded border border-blue-100">
                      {item.targetVal}
                    </span>
                  </td>
                  <td className="p-3">
                    <span className="font-medium text-slate-800 bg-amber-50/70 px-2 py-0.5 rounded border border-amber-100">
                      {item.compVal}
                    </span>
                  </td>
                  <td className="p-3 text-center">
                    {item.outcome === 'win' && (
                      <span className="inline-flex items-center gap-1 bg-emerald-100 text-emerald-800 px-2.5 py-0.5 rounded-full font-bold text-[11px]">
                        <Check className="w-3 h-3 text-emerald-600" />
                        <span>WIN</span>
                      </span>
                    )}
                    {item.outcome === 'loss' && (
                      <span className="inline-flex items-center gap-1 bg-rose-100 text-rose-800 px-2.5 py-0.5 rounded-full font-bold text-[11px]">
                        <AlertTriangle className="w-3 h-3 text-rose-600" />
                        <span>LOSS</span>
                      </span>
                    )}
                    {item.outcome === 'tie' && (
                      <span className="inline-flex items-center gap-1 bg-slate-100 text-slate-600 px-2.5 py-0.5 rounded-full font-medium text-[11px]">
                        <Minus className="w-3 h-3 text-slate-400" />
                        <span>TIED</span>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Side-by-Side Win/Loss Explanatory Summaries */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-emerald-50/60 border border-emerald-200 rounded-xl p-4">
          <div className="flex items-center gap-2 mb-3">
            <Check className="w-4 h-4 text-emerald-600" />
            <h3 className="font-bold text-sm text-emerald-900">Target Strengths & Wins ({wins.length})</h3>
          </div>
          {wins.length > 0 ? (
            <ul className="space-y-2 text-xs text-emerald-900">
              {wins.map(w => (
                <li key={w.key} className="flex items-start gap-2 bg-white/70 p-2.5 rounded-lg border border-emerald-100">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 mt-1.5 shrink-0" />
                  <div>
                    <span className="font-semibold">{w.label}: </span>
                    <span>Target provides {w.targetVal} vs competitor {w.compVal}.</span>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-slate-400 italic">No specific win criteria found for this matchup.</p>
          )}
        </div>

        <div className="bg-rose-50/60 border border-rose-200 rounded-xl p-4">
          <div className="flex items-center gap-2 mb-3">
            <AlertTriangle className="w-4 h-4 text-rose-600" />
            <h3 className="font-bold text-sm text-rose-900">Target Gaps & Deficits ({losses.length})</h3>
          </div>
          {losses.length > 0 ? (
            <ul className="space-y-2 text-xs text-rose-900">
              {losses.map(l => (
                <li key={l.key} className="flex items-start gap-2 bg-white/70 p-2.5 rounded-lg border border-rose-100">
                  <span className="w-1.5 h-1.5 rounded-full bg-rose-500 mt-1.5 shrink-0" />
                  <div>
                    <span className="font-semibold">{l.label}: </span>
                    <span>Competitor provides {l.compVal} while target has {l.targetVal}.</span>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-slate-400 italic">No competitive gaps detected for this matchup.</p>
          )}
        </div>
      </div>
    </>
  ) : (
    <div className="space-y-6">
      {/* Differential View Controls Bar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4">
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-blue-700 mb-1 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-blue-600" />
              <span>Target Benchmark Vehicle</span>
            </label>
            <select
              value={targetModel}
              onChange={e => {
                const matchingIdx = candidateTrims.findIndex(c => c.model === e.target.value)
                if (matchingIdx >= 0) setTargetIdx(matchingIdx)
              }}
              className="bg-slate-50 border border-slate-300 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {models.map(m => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
              Seat Row Scope
            </label>
            <select
              value={evalRow}
              onChange={e => setEvalRow(e.target.value)}
              className="bg-slate-50 border border-slate-300 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {ROWS_BY_SEAT.map(r => (
                <option key={r.id} value={r.id}>{r.title}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="text-xs text-slate-500 max-w-sm">
          <span className="font-semibold text-slate-700">How to read: </span>
          Scores represent competitor best trim vs {targetModel} (0). Left of 0 = Target Wins (-1, -2). Right of 0 = Target Deficit / Loss (+1, +2).
        </div>
      </div>

      {/* Differential Scatter Chart Area */}
      {!evalData ? (
        <div className="p-8 text-center text-slate-400 bg-white rounded-xl border border-slate-200">
          Needs at least two models to compare. Collected so far: <b>{models.join(', ') || 'none'}</b>.
        </div>
      ) : !evalData.items.length ? (
        <div className="p-8 text-center text-slate-400 bg-white rounded-xl border border-slate-200">
          No comparable feature data found for {ROWS_BY_SEAT.find(r => r.id === evalRow)?.title ?? 'this row'}.
        </div>
      ) : (() => {
        const RH = 32, W = 360, cx = (s: number) => 24 + ((s + 2) / 4) * (W - 48)
        const H = evalData.items.length * RH
        const evalWins = evalData.items.filter(i => i.wl === 'W')
        const evalLosses = evalData.items.filter(i => i.wl === 'L')

        return (
          <div ref={scatterRef} className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
            {/* Header & Competitor Series Legend */}
            <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-100">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">
                  {targetModel} vs Competitor Field ({evalData.comps.length} models)
                </h3>
                <p className="text-xs text-slate-500">
                  Evaluation scope: {ROWS_BY_SEAT.find(r => r.id === evalRow)?.title} seat features
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                {evalData.comps.map((c, i) => (
                  <span key={c} className="flex items-center gap-1.5 font-medium">
                    <svg width="14" height="14" className="shrink-0">
                      <MarkerIcon shape={SHAPES[i]} x={7} y={7} color={SERIES[i]} />
                    </svg>
                    <span>{c}</span>
                  </span>
                ))}
              </div>
            </div>

            <div className="mt-4 flex flex-col lg:flex-row gap-8 items-start">
              {/* SVG Matrix */}
              <div className="overflow-x-auto">
                <div className="grid" style={{ gridTemplateColumns: `180px ${W}px 48px` }}>
                  <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider pb-1">Feature</div>
                  <div className="flex justify-between text-[11px] font-mono font-bold text-slate-400 px-6 pb-1">
                    {[-2, -1, 0, 1, 2].map(v => (
                      <span key={v} className={v < 0 ? 'text-emerald-600' : v > 0 ? 'text-rose-600' : 'text-slate-700'}>
                        {v > 0 ? `+${v}` : v}
                      </span>
                    ))}
                  </div>
                  <div className="text-[11px] font-bold text-center pb-1">
                    <span className="text-emerald-600">W</span>/<span className="text-rose-600">L</span>
                  </div>

                  {/* Feature Names Column */}
                  <div>
                    {evalData.items.map(i => (
                      <div
                        key={i.key}
                        className="text-xs font-medium text-slate-700 truncate flex items-center pr-2 border-t border-slate-100"
                        style={{ height: RH }}
                        title={shortLabel(i.key)}
                      >
                        {shortLabel(i.key)}
                      </div>
                    ))}
                  </div>

                  {/* SVG Canvas */}
                  <svg width={W} height={H} className="block">
                    {/* Win Zone (Left of 0, green) */}
                    <rect x={cx(-2)} y={0} width={cx(0) - cx(-2)} height={H} fill="#ecfdf5" />
                    {/* Loss Zone (Right of 0, rose) */}
                    <rect x={cx(0)} y={0} width={cx(2) - cx(0)} height={H} fill="#fff1f2" />

                    {/* Vertical Guideline Grid */}
                    {[-2, -1, 0, 1, 2].map(v => (
                      <line
                        key={v}
                        x1={cx(v)}
                        x2={cx(v)}
                        y1={0}
                        y2={H}
                        stroke={v === 0 ? '#94a3b8' : '#e2e8f0'}
                        strokeWidth={v === 0 ? 1.5 : 1}
                        strokeDasharray={v === 0 ? undefined : '2,2'}
                      />
                    ))}

                    {/* Horizontal Rows */}
                    {evalData.items.map((_, r) => (
                      <line key={r} x1={0} x2={W} y1={r * RH} y2={r * RH} stroke="#f1f5f9" />
                    ))}

                    {/* Competitor Data Lines & Points */}
                    {evalData.comps.map((c, ci) => {
                      const pts = evalData.items.map((it, r) =>
                        it.scores[ci] == null
                          ? null
                          : ([cx(it.scores[ci]!) + (ci - (evalData.comps.length - 1) / 2) * 3, r * RH + RH / 2] as const)
                      )
                      const path = pts.reduce<string>(
                        (d, p, idx) => (p ? d + `${d && pts[idx - 1] ? 'L' : 'M'}${p[0]},${p[1]} ` : d),
                        ''
                      )
                      return (
                        <g key={c}>
                          <path d={path} fill="none" stroke={SERIES[ci]} strokeWidth={2} strokeOpacity={0.7} />
                          {pts.map(
                            (p, r) =>
                              p && (
                                <g key={r}>
                                  <title>{`${c} · ${shortLabel(evalData.items[r].key)}: ${evalData.items[r].scores[ci]! > 0 ? '+' : ''}${evalData.items[r].scores[ci]}`}</title>
                                  <MarkerIcon shape={SHAPES[ci]} x={p[0]} y={p[1]} color={SERIES[ci]} />
                                </g>
                              )
                          )}
                        </g>
                      )
                    })}
                  </svg>

                  {/* Outcome Status Column */}
                  <div>
                    {evalData.items.map(i => (
                      <div
                        key={i.key}
                        className="flex items-center justify-center font-bold text-xs border-t border-slate-100"
                        style={{
                          height: RH,
                          color: i.wl === 'W' ? '#059669' : i.wl === 'L' ? '#e11d48' : '#94a3b8',
                        }}
                      >
                        {i.wl || '·'}
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Side Summaries */}
              <div className="flex-1 space-y-4 max-w-sm">
                <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3.5">
                  <div className="flex items-center gap-1.5 mb-2">
                    <span className="inline-block px-2.5 py-0.5 text-xs font-bold rounded bg-emerald-600 text-white">
                      Target Wins ({evalWins.length})
                    </span>
                  </div>
                  <ul className="text-xs space-y-1.5 text-emerald-900 max-h-48 overflow-y-auto">
                    {evalWins.length ? (
                      evalWins.map(i => (
                        <li key={i.key} className="flex items-center gap-1.5">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                          <span className="font-medium">{shortLabel(i.key)}</span>
                        </li>
                      ))
                    ) : (
                      <li className="text-slate-400 italic">No advantages in this row</li>
                    )}
                  </ul>
                </div>

                <div className="bg-rose-50/70 border border-rose-200 rounded-xl p-3.5">
                  <div className="flex items-center gap-1.5 mb-2">
                    <span className="inline-block px-2.5 py-0.5 text-xs font-bold rounded bg-rose-600 text-white">
                      Target Deficits ({evalLosses.length})
                    </span>
                  </div>
                  <ul className="text-xs space-y-1.5 text-rose-900 max-h-48 overflow-y-auto">
                    {evalLosses.length ? (
                      evalLosses.map(i => (
                        <li key={i.key} className="flex items-center gap-1.5">
                          <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                          <span className="font-medium">{shortLabel(i.key)}</span>
                        </li>
                      ))
                    ) : (
                      <li className="text-slate-400 italic">No deficits in this row</li>
                    )}
                  </ul>
                </div>

                <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-[11px] text-slate-500 space-y-1">
                  <p className="font-semibold text-slate-700">Scoring Levels:</p>
                  <p>PWR / Standard = 3 · Option = 2 · Manual = 1 · NA = 0</p>
                  <p className="text-slate-400">Features with no data collected are automatically excluded.</p>
                </div>
              </div>
            </div>
          </div>
        )
      })()}
    </div>
  )}
</div>
)
}


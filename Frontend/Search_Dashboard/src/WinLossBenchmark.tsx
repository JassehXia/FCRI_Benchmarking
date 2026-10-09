import { useEffect, useMemo, useState } from 'react'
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
import { fullLabel, valueText, vehicleName, type Row } from './features'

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

  // Select target vehicle & competitor vehicle
  const defaultTarget = useMemo(() => {
    const pattern = targetModelPattern ? new RegExp(targetModelPattern, 'i') : /cr-v/i
    const target = candidateTrims.find(c => pattern.test(c.model) && (/sport touring|touring|ex-l|limited/i.test(c.label) || true))
    return target?.index ?? 0
  }, [candidateTrims, targetModelPattern])

  const defaultCompetitor = useMemo(() => {
    const pattern = compModelPattern ? new RegExp(compModelPattern, 'i') : /rav4/i
    const comp = candidateTrims.find(c => pattern.test(c.model) && (/limited|xle|touring/i.test(c.label) || true))
    return comp?.index ?? (candidateTrims.length > 1 ? 1 : 0)
  }, [candidateTrims, compModelPattern])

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
          <button
            onClick={() => window.print()}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50 shadow-2xs cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5 text-slate-500" />
            <span>Print Report</span>
          </button>
        </div>
      </div>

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
            { label: 'CR-V Sport Touring vs RAV4 Limited', target: /cr-v/i, targetSub: /sport touring/i, comp: /rav4/i, compSub: /limited/i },
            { label: 'CR-V EX-L vs RAV4 XLE', target: /cr-v/i, targetSub: /ex-l/i, comp: /rav4/i, compSub: /xle/i },
            { label: 'CR-V vs Forester Touring', target: /cr-v/i, targetSub: /sport touring|touring/i, comp: /forester/i, compSub: /touring/i },
            { label: 'CR-V vs Tucson Limited', target: /cr-v/i, targetSub: /sport touring/i, comp: /tucson/i, compSub: /limited/i },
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
    </div>
  )
}


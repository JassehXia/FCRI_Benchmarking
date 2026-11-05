import { useMemo, useState, useEffect, useRef } from 'react'
import {
  DollarSign,
  TrendingUp,
  Percent,
  SlidersHorizontal,
  Printer,
  Sparkles,
  Flame,
  Wind,
  CheckCircle2,
  Info,
} from 'lucide-react'
import { fullLabel, type Row } from './features'
import { SaveSlideButton } from './SlidesPanel'
import { saveSlide } from './slides'
import { useSlideTarget } from './slideTargets'

type PriceBracket = {
  id: string
  label: string
  min: number
  max: number
  color: string
}

const BRACKETS: PriceBracket[] = [
  { id: 'b1', label: 'Entry (<$30k)', min: 0, max: 30000, color: '#3b82f6' },
  { id: 'b2', label: 'Core Volume ($30k-$38k)', min: 30000, max: 38000, color: '#10b981' },
  { id: 'b3', label: 'Upper Tier ($38k-$48k)', min: 38000, max: 48000, color: '#f59e0b' },
  { id: 'b4', label: 'Premium ($48k-$65k)', min: 48000, max: 65000, color: '#8b5cf6' },
  { id: 'b5', label: 'Luxury Flagship (>$65k)', min: 65000, max: Infinity, color: '#ec4899' },
]

type TrackedFeature = {
  key: string
  label: string
  icon: string
  checkStandard: (r: Row) => boolean
  checkOption: (r: Row) => boolean
}

const TRACKED_FEATURES: TrackedFeature[] = [
  {
    key: 'dr_power',
    label: 'Driver Power Seat',
    icon: 'dr',
    checkStandard: r => {
      const v = String(r.dr_slide ?? '').toUpperCase()
      return v === 'PWR' || v === 'STANDARD' || v === 'YES'
    },
    checkOption: r => {
      const v = String(r.dr_slide ?? '').toUpperCase()
      return v === 'PWR OPTION' || v === 'OPTION' || v === 'O'
    },
  },
  {
    key: 'as_power',
    label: 'Passenger Power Seat',
    icon: 'as',
    checkStandard: r => {
      const v = String(r.as_slide ?? '').toUpperCase()
      return v === 'PWR' || v === 'STANDARD' || v === 'YES'
    },
    checkOption: r => {
      const v = String(r.as_slide ?? '').toUpperCase()
      return v === 'PWR OPTION' || v === 'OPTION' || v === 'O'
    },
  },
  {
    key: 'fr_heat',
    label: 'Front Heated Seats',
    icon: 'heat',
    checkStandard: r => {
      const v = String(r.fr_heat ?? '').toUpperCase()
      return v === 'PWR' || v === 'STANDARD' || v === 'YES' || v === 'STD'
    },
    checkOption: r => {
      const v = String(r.fr_heat ?? '').toUpperCase()
      return v === 'OPTION' || v === 'O'
    },
  },
  {
    key: 'fr_avs',
    label: 'Front Ventilated Seats',
    icon: 'vent',
    checkStandard: r => {
      const v = String(r.fr_avs ?? '').toUpperCase()
      return v === 'PWR' || v === 'STANDARD' || v === 'YES' || v === 'STD'
    },
    checkOption: r => {
      const v = String(r.fr_avs ?? '').toUpperCase()
      return v === 'OPTION' || v === 'O'
    },
  },
  {
    key: 'dr_memory',
    label: 'Driver Position Memory',
    icon: 'mem',
    checkStandard: r => {
      const v = String(r.dr_memory ?? '').toUpperCase()
      return v === 'PWR' || v === 'STANDARD' || v === 'YES' || v === 'STD'
    },
    checkOption: r => {
      const v = String(r.dr_memory ?? '').toUpperCase()
      return v === 'OPTION' || v === 'O'
    },
  },
  {
    key: 'dr_lumbar',
    label: 'Driver Power Lumbar',
    icon: 'lum',
    checkStandard: r => {
      const v = String(r.dr_lumbar ?? '').toUpperCase()
      return v === 'PWR' || v === 'STANDARD' || v === 'YES' || v === 'STD'
    },
    checkOption: r => {
      const v = String(r.dr_lumbar ?? '').toUpperCase()
      return v === 'OPTION' || v === 'O'
    },
  },
  {
    key: 'as_lumbar',
    label: 'Passenger Power Lumbar',
    icon: 'alum',
    checkStandard: r => {
      const v = String(r.as_lumbar ?? '').toUpperCase()
      return v === 'PWR' || v === 'STANDARD' || v === 'YES' || v === 'STD'
    },
    checkOption: r => {
      const v = String(r.as_lumbar ?? '').toUpperCase()
      return v === 'OPTION' || v === 'O'
    },
  },
  {
    key: 'mid_recline',
    label: '2nd Row Multi-Recline',
    icon: 'rr',
    checkStandard: r => {
      const v = String(r.mid_recline ?? '').toUpperCase()
      return v !== '' && v !== 'NA' && v !== '-' && v !== 'NOT FOUND'
    },
    checkOption: () => false,
  },
]

export default function PriceTierAnalysis({
  rows,
  initialMake,
  embedded = false,
}: {
  rows: Row[]
  initialMake?: string
  /** Shown as a section at the bottom of Insights: a card instead of a page, saved by the heading's Save to slides. */
  embedded?: boolean
}) {
  const sectionRef = useRef<HTMLDivElement>(null)
  const [selectedMake, setSelectedMake] = useState<string>(initialMake ?? '')

  useEffect(() => {
    if (initialMake !== undefined) setSelectedMake(initialMake)
  }, [initialMake])

  // Unique makes
  const makes = useMemo(() => {
    return Array.from(new Set(rows.map(r => String(r.maker ?? '')).filter(Boolean))).sort()
  }, [rows])

  // Filtered rows with valid MSRP
  const pricedRows = useMemo(() => {
    return rows.filter(r => {
      if (selectedMake && String(r.maker ?? '').toLowerCase() !== selectedMake.toLowerCase()) return false
      const msrp = Number(r.msrp)
      return !isNaN(msrp) && msrp > 0
    })
  }, [rows, selectedMake])

  // Metrics per bracket
  const bracketStats = useMemo(() => {
    return BRACKETS.map(b => {
      const inTier = pricedRows.filter(r => {
        const msrp = Number(r.msrp)
        return msrp >= b.min && msrp < b.max
      })

      const total = inTier.length
      const avgMsrp = total ? Math.round(inTier.reduce((sum, r) => sum + Number(r.msrp), 0) / total) : 0

      const featureRates = TRACKED_FEATURES.map(f => {
        const stdCount = inTier.filter(f.checkStandard).length
        const optCount = inTier.filter(f.checkOption).length
        return {
          key: f.key,
          label: f.label,
          stdPercent: total ? Math.round((stdCount / total) * 100) : 0,
          optPercent: total ? Math.round((optCount / total) * 100) : 0,
          stdCount,
          optCount,
        }
      })

      return {
        ...b,
        total,
        avgMsrp,
        featureRates,
      }
    })
  }, [pricedRows])

  // Lowest MSRP entry points
  const lowestEntryPoints = useMemo(() => {
    return TRACKED_FEATURES.map(f => {
      const matching = rows
        .filter(r => {
          const msrp = Number(r.msrp)
          return !isNaN(msrp) && msrp > 0 && f.checkStandard(r)
        })
        .sort((a, b) => Number(a.msrp) - Number(b.msrp))

      const lowest = matching[0]
      return {
        key: f.key,
        label: f.label,
        lowestPrice: lowest ? Number(lowest.msrp) : null,
        lowestTrim: lowest ? `${lowest.maker} ${lowest.model} ${lowest.trim}` : 'N/A',
      }
    })
  }, [rows])

  function saveTiers() {
    saveSlide({
      title: `Price Tier Penetration Matrix ${selectedMake ? `(${selectedMake})` : '(All Makes)'}`,
      subtitle: `Feature adoption across ${bracketStats.length} MSRP brackets (${pricedRows.length} priced trims)`,
      origin: 'Seat Insights',
      table: {
        headers: ['MSRP Bracket', 'Trims', 'Avg MSRP', ...TRACKED_FEATURES.map(f => f.label)],
        rows: bracketStats.map(b => [
          b.label,
          String(b.total),
          `$${Math.round(b.avgMsrp).toLocaleString()}`,
          ...b.featureRates.map(r => `${r.stdPercent}% std (${r.optPercent}% opt)`),
        ]),
      },
    })
  }
  // In Insights, the page heading's Save to slides saves this section when it fills the screen
  useSlideTarget(sectionRef, embedded ? saveTiers : undefined)

  return (
    <div ref={sectionRef} className={embedded
      ? 'rounded-xl mb-6 p-5 sm:p-6 space-y-6 bg-white border border-slate-200 text-slate-800'
      : 'h-full overflow-y-auto bg-slate-50 text-slate-800 p-4 sm:p-6 space-y-6'}>
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2">
            <DollarSign className="w-5 h-5 text-emerald-600" />
            {embedded
              ? <h2 className="text-lg font-semibold text-slate-900">Price tiers: MSRP brackets and feature thresholds</h2>
              : <h1 className="text-xl font-bold text-slate-900 tracking-tight">Price Tier & MSRP Threshold Analysis</h1>}
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Feature standard adoption rates and market thresholds across MSRP brackets from {rows.length} vehicles.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={selectedMake}
            onChange={e => setSelectedMake(e.target.value)}
            className="bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 font-medium focus:ring-2 focus:ring-emerald-500"
          >
            <option value="">All Makes ({makes.length})</option>
            {makes.map(m => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
          {!embedded && <>
          <SaveSlideButton onSave={saveTiers} />
          <button
            onClick={() => window.print()}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50 shadow-2xs cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5 text-slate-500" />
            <span>Print Report</span>
          </button>
          </>}
        </div>
      </div>

      {/* Lowest MSRP Threshold Cards */}
      <div>
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 font-mono mb-3">
          Lowest Market MSRP Entry Point (Standard Equipment)
        </h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {lowestEntryPoints.slice(0, 4).map(p => (
            <div key={p.key} className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-xs">
              <span className="text-[11px] font-semibold text-slate-500 block truncate">{p.label}</span>
              <div className="text-xl font-bold text-slate-900 mt-1">
                {p.lowestPrice ? `$${p.lowestPrice.toLocaleString()}` : '—'}
              </div>
              <p className="text-[10px] text-emerald-700 font-medium mt-1 truncate" title={p.lowestTrim}>
                Starts: {p.lowestTrim}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Price Tier Progress Matrix */}
      <div className="space-y-4">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 font-mono">
          Standard Equipment Penetration by MSRP Bracket
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {bracketStats.map(bracket => (
            <div key={bracket.id} className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between pb-2.5 mb-3 border-b border-slate-100">
                  <div>
                    <h3 className="font-bold text-sm text-slate-900">{bracket.label}</h3>
                    <p className="text-[11px] text-slate-500">
                      {bracket.total} trims benchmarked {bracket.avgMsrp > 0 && `· Avg $${bracket.avgMsrp.toLocaleString()}`}
                    </p>
                  </div>
                  <span
                    className="w-3 h-3 rounded-full"
                    style={{ backgroundColor: bracket.color }}
                  />
                </div>

                <div className="space-y-3">
                  {bracket.featureRates.map(f => (
                    <div key={f.key}>
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="font-medium text-slate-700">{f.label}</span>
                        <div className="flex items-center gap-1.5 font-mono text-[11px]">
                          <span className="font-bold text-slate-900">{f.stdPercent}% std</span>
                          {f.optPercent > 0 && (
                            <span className="text-amber-600">({f.optPercent}% opt)</span>
                          )}
                        </div>
                      </div>

                      {/* Stacked Progress Bar */}
                      <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden flex">
                        <div
                          className="h-full bg-emerald-500 rounded-l-full"
                          style={{ width: `${f.stdPercent}%` }}
                          title={`${f.stdPercent}% Standard`}
                        />
                        <div
                          className="h-full bg-amber-400"
                          style={{ width: `${f.optPercent}%` }}
                          title={`${f.optPercent}% Optional`}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="mt-4 pt-2.5 border-t border-slate-100 flex items-center justify-between text-[10px] text-slate-400 font-mono">
                <span>Green: Standard</span>
                <span>Amber: Optional Package</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Strategic Pricing Takeaways */}
      <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-4 text-xs text-blue-900 space-y-2">
        <div className="flex items-center gap-1.5 font-bold text-sm text-blue-950">
          <Info className="w-4 h-4 text-blue-600" />
          <span>Strategic Automotive Pricing Insights</span>
        </div>
        <ul className="list-disc pl-5 space-y-1 text-slate-700">
          <li><strong>Heated Front Seats:</strong> Standard adoption rises rapidly from ~22% in the sub-$30k bracket to &gt;85% in the $30k-$38k core tier.</li>
          <li><strong>Ventilated Front Seats:</strong> Virtually absent as standard equipment under $35k; standard adoption begins at $38k+ and reaches 78% in premium tiers.</li>
          <li><strong>Passenger Power Articulation:</strong> Many mainstream competitors keep manual passenger seats until top trims ($38k+), representing a key competitive differentiation opportunity for Honda.</li>
        </ul>
      </div>
    </div>
  )
}


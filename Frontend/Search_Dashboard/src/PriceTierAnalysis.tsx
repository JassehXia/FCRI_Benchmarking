// Entry prices: for each seat feature, how many trims have it and the cheapest trim that has it standard, as power,
// and as an option. Values are read with catOf, so "O" is standard and MAN counts as having the function.
// Only MSRPs in USD (or with no currency recorded) are compared.
import { useEffect, useMemo, useRef, useState } from 'react'
import { DollarSign, Printer } from 'lucide-react'
import { GROUPS, catOf, featureLabel, groupOf, isSeatInsightKey, modelName, type Row } from './features'
import { SaveSlideButton } from './SlidesPanel'
import { saveSlide } from './slides'
import { useSlideTarget } from './slideTargets'

type Entry = { price: number, trim: string } | null
type FeatureEntry = { key: string, group: string, withIt: number, std: number, opt: number, cheapest: Entry, power: Entry, option: Entry }

const STANDARD = new Set(['PWR', 'Standard', 'MAN'])
const OPTION = new Set(['PWR option', 'Option'])
const SEAT_GROUPS = GROUPS.filter(g => g.title !== 'Vehicle').map(g => g.title)

const msrpOf = (r: Row) => Number(r.msrp) || 0
const inUsd = (r: Row) => !r.msrp_currency || String(r.msrp_currency).toUpperCase() === 'USD'
const money = (n: number) => `$${(n / 1000).toFixed(1)}k`
const trimName = (r: Row) => `${modelName(r)} ${r.trim ?? ''}`.trim()
const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0)

function cheapest(list: Row[]): Entry {
  const best = list.reduce<Row | null>((low, r) => (!low || msrpOf(r) < msrpOf(low) ? r : low), null)
  return best ? { price: msrpOf(best), trim: trimName(best) } : null
}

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
  const [make, setMake] = useState(initialMake ?? '')
  const [segment, setSegment] = useState('')
  const [group, setGroup] = useState('')
  useEffect(() => { if (initialMake !== undefined) setMake(initialMake) }, [initialMake])

  const distinct = (key: string) => [...new Set(rows.map(r => String(r[key] ?? '').trim()).filter(v => v && v !== 'null'))].sort()
  const makes = useMemo(() => distinct('maker'), [rows])
  const segments = useMemo(() => distinct('class'), [rows])

  const priced = useMemo(() => rows.filter(r =>
    msrpOf(r) > 0 && inUsd(r)
    && (!make || String(r.maker ?? '').toLowerCase() === make.toLowerCase())
    && (!segment || String(r.class ?? '') === segment)), [rows, make, segment])

  const entries = useMemo(() => {
    const keys = [...new Set(priced.flatMap(r => Object.keys(r)))].filter(k => isSeatInsightKey(k) && (!group || groupOf(k) === group))
    return keys.map((key): FeatureEntry => {
      const cats = priced.map(r => [r, catOf(r, key)] as const)
      const std = cats.filter(([, c]) => STANDARD.has(c)).map(([r]) => r)
      const opt = cats.filter(([, c]) => OPTION.has(c)).map(([r]) => r)
      return {
        key, group: groupOf(key), withIt: std.length + opt.length, std: std.length, opt: opt.length,
        cheapest: cheapest(std), power: cheapest(cats.filter(([, c]) => c === 'PWR').map(([r]) => r)), option: cheapest(opt),
      }
    }).filter(e => e.withIt > 0)
      .sort((a, b) => SEAT_GROUPS.indexOf(a.group) - SEAT_GROUPS.indexOf(b.group) || (a.cheapest?.price ?? Infinity) - (b.cheapest?.price ?? Infinity))
  }, [priced, group])

  const scopeText = [make || 'All makes', segment || 'All segments', group || 'All seats'].join(' · ')
  const cellText = (e: Entry) => (e ? `${money(e.price)} · ${e.trim}` : '—')

  function saveTable() {
    saveSlide({
      title: 'Feature entry prices',
      subtitle: `${scopeText} · ${priced.length} priced trims`,
      origin: 'Executive Overview',
      table: {
        headers: ['Feature', 'Trims with it', 'Cheapest standard', 'Cheapest power', 'Cheapest as option'],
        rows: entries.map(e => [`${e.group} · ${featureLabel(e.key)}`, `${e.withIt} (${pct(e.withIt, priced.length)}%)`,
          cellText(e.cheapest), cellText(e.power), cellText(e.option)]),
      },
    })
  }
  // In Insights, the page heading's Save to slides saves this section when it fills the screen
  useSlideTarget(sectionRef, embedded ? saveTable : undefined)

  const select = 'bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 font-medium'
  return (
    <div ref={sectionRef} className={embedded
      ? 'rounded-xl mb-6 p-5 sm:p-6 space-y-4 bg-white border border-slate-200 text-slate-800'
      : 'h-full overflow-y-auto bg-slate-50 text-slate-800 p-4 sm:p-6 space-y-4'}>
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2">
            <DollarSign className="w-5 h-5 text-emerald-600" />
            {embedded
              ? <h2 className="text-lg font-semibold text-slate-900">Feature entry prices</h2>
              : <h1 className="text-xl font-bold text-slate-900 tracking-tight">Feature Entry Prices</h1>}
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            The cheapest trim with each seat feature, from {priced.length} priced trims ({scopeText}). Standard includes manual; power and option are shown on their own.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select value={make} onChange={e => setMake(e.target.value)} className={select} aria-label="Make">
            <option value="">All makes ({makes.length})</option>
            {makes.map(m => <option key={m} value={m}>{m}</option>)}
          </select>
          <select value={segment} onChange={e => setSegment(e.target.value)} className={select} aria-label="Segment">
            <option value="">All segments</option>
            {segments.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
          <select value={group} onChange={e => setGroup(e.target.value)} className={select} aria-label="Seat">
            <option value="">All seats</option>
            {SEAT_GROUPS.map(g => <option key={g} value={g}>{g}</option>)}
          </select>
          {!embedded && <>
            <SaveSlideButton onSave={saveTable} />
            <button onClick={() => window.print()} className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50 shadow-2xs cursor-pointer">
              <Printer className="w-3.5 h-3.5 text-slate-500" />
              <span>Print Report</span>
            </button>
          </>}
        </div>
      </div>

      {!entries.length ? <p className="text-sm text-slate-500 py-6 text-center">No priced trims with seat data for these filters.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="text-left text-slate-500">
                <th className="py-2 pr-4 font-medium">Feature</th>
                <th className="py-2 px-3 font-medium">Trims with it</th>
                <th className="py-2 px-3 font-medium">Cheapest standard</th>
                <th className="py-2 px-3 font-medium">Cheapest power</th>
                <th className="py-2 px-3 font-medium">Cheapest as option</th>
              </tr>
            </thead>
            <tbody>
              {SEAT_GROUPS.map(g => {
                const list = entries.filter(e => e.group === g)
                if (!list.length) return null
                return [
                  <tr key={g}><td colSpan={5} className="pt-4 pb-1 text-[11px] font-semibold uppercase tracking-wider text-[#c0392b]">{g}</td></tr>,
                  ...list.map(e => (
                    <tr key={e.key} className="border-t border-slate-100 hover:bg-slate-50">
                      <td className="py-1.5 pr-4 font-medium text-slate-800">{featureLabel(e.key)}</td>
                      <td className="py-1.5 px-3 whitespace-nowrap" title={`${e.std} standard, ${e.opt} option, of ${priced.length} trims`}>
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 w-16 bg-slate-100 rounded-full overflow-hidden flex" aria-hidden="true">
                            <div className="h-full bg-emerald-500" style={{ width: `${pct(e.std, priced.length)}%` }} />
                            <div className="h-full bg-amber-400" style={{ width: `${pct(e.opt, priced.length)}%` }} />
                          </div>
                          <span className="font-mono text-slate-700">{pct(e.withIt, priced.length)}%</span>
                        </div>
                      </td>
                      {[e.cheapest, e.power, e.option].map((entry, i) => (
                        <td key={i} className="py-1.5 px-3 whitespace-nowrap" title={entry?.trim}>
                          {entry ? <><span className="font-semibold text-slate-900">{money(entry.price)}</span> <span className="text-slate-500">{entry.trim}</span></> : <span className="text-slate-300">—</span>}
                        </td>
                      ))}
                    </tr>
                  )),
                ]
              })}
            </tbody>
          </table>
          <p className="mt-3 text-[10px] text-slate-400">Bar: green = standard (incl. manual), amber = option. Trims without a USD MSRP are left out.</p>
        </div>
      )}
    </div>
  )
}

// Database growth (Executive Overview): how many trims were added to the database each week, split by a category
// (make, model, segment, powertrain, MSRP band or model year). It shows when data was ENTERED, not when anything
// changed in the market. The starting Excel import (one big batch) is left out unless asked for, so the later
// additions stay readable.
import { useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { MSRP_BANDS } from './filterControls'
import { modelName, type Row } from './features'

const T = { ink: '#1d211e', ink2: '#5b625c', muted: '#8b918b', line: '#e6e9e5', page: '#f4f6f3' }
// Same categorical order as the rest of the Executive Overview (checked for color-blind separation); "Other" is gray
const SERIES = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#4a3aa7']
const OTHER = 'Other'
const OTHER_COLOR = '#b4b9b3'
const DAY = 86400000

export type GrowthBy = 'maker' | 'model' | 'class' | 'pt' | 'msrp' | 'my'
export const GROWTH_BY_OPTIONS: { value: GrowthBy, label: string }[] = [
  { value: 'maker', label: 'Make' }, { value: 'model', label: 'Model' }, { value: 'class', label: 'Segment' },
  { value: 'pt', label: 'Powertrain' }, { value: 'msrp', label: 'MSRP band' }, { value: 'my', label: 'Model year' },
]
export type GrowthRange = 'last-30' | 'last-90' | 'all'
export const GROWTH_RANGE_OPTIONS: { value: GrowthRange, label: string }[] = [
  { value: 'last-30', label: 'Last 30 days' }, { value: 'last-90', label: 'Last 90 days' }, { value: 'all', label: 'All time' },
]

const titleCase = (s: string) => s.length > 3 && s === s.toUpperCase() ? s[0] + s.slice(1).toLowerCase() : s
function categoryOf(r: Row, by: GrowthBy): string {
  const text = (v: unknown, none: string) => String(v ?? '').trim() || none
  switch (by) {
    case 'maker': return titleCase(text(r.maker, 'Unknown make'))
    case 'model': return modelName(r) || 'Unknown model'
    case 'class': return text(r.class, 'No segment')
    case 'pt': return text(r.pt, 'Unknown')
    case 'my': return text(r.my, 'Unknown year')
    case 'msrp': { const n = Number(r.msrp) || 0; return n > 0 ? MSRP_BANDS.find(b => b.test(n))?.label ?? 'No price' : 'No price' }
  }
}
const isImport = (r: Row) => String(r.data_source ?? '') === 'excel'
/** Monday 00:00 (local) of the week the date falls in. */
function weekStart(d: Date) {
  const day = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  day.setDate(day.getDate() - ((day.getDay() + 6) % 7))
  return day
}
const shortDate = (d: Date) => d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

export type Growth = ReturnType<typeof buildGrowth>
export function buildGrowth(rows: Row[], by: GrowthBy, range: GrowthRange, withImport: boolean) {
  const now = Date.now()
  const since = range === 'all' ? null : now - (range === 'last-30' ? 30 : 90) * DAY
  const dated = rows.map(r => ({ r, at: new Date(String(r.created_at ?? '')) })).filter(x => !Number.isNaN(x.at.getTime()))
  const leftOutImport = withImport ? 0 : dated.filter(x => isImport(x.r) && (since == null || x.at.getTime() >= since)).length
  const added = dated.filter(x => (withImport || !isImport(x.r)) && (since == null || x.at.getTime() >= since))

  // Biggest categories get their own color (in a fixed order); the rest are grouped as Other
  const totals = new Map<string, number>()
  for (const x of added) { const c = categoryOf(x.r, by); totals.set(c, (totals.get(c) ?? 0) + 1) }
  const ranked = [...totals.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  const named = ranked.length > SERIES.length + 1 ? ranked.slice(0, SERIES.length).map(([c]) => c) : ranked.map(([c]) => c)
  const series = [...named.map((name, i) => ({ name, color: SERIES[i] })), ...(named.length < ranked.length ? [{ name: OTHER, color: OTHER_COLOR }] : [])]
  const otherCount = ranked.filter(([c]) => !named.includes(c)).length

  // One bar per week, empty weeks included so gaps in data entry show
  const first = since != null ? weekStart(new Date(since)) : added.length ? weekStart(new Date(Math.min(...added.map(x => x.at.getTime())))) : weekStart(new Date())
  const weeks: Record<string, number | string>[] = []
  const index = new Map<number, Record<string, number | string>>()
  for (let w = new Date(first); w.getTime() <= now; w.setDate(w.getDate() + 7)) {
    const end = new Date(w); end.setDate(end.getDate() + 6)
    const bin: Record<string, number | string> = { week: shortDate(w), range: `${shortDate(w)} – ${shortDate(end)}`, total: 0 }
    for (const s of series) bin[s.name] = 0
    weeks.push(bin); index.set(w.getTime(), bin)
  }
  for (const x of added) {
    const bin = index.get(weekStart(x.at).getTime())
    if (!bin) continue
    const c = categoryOf(x.r, by)
    const key = named.includes(c) ? c : OTHER
    bin[key] = Number(bin[key]) + 1
    bin.total = Number(bin.total) + 1
  }
  return { weeks, series, total: added.length, leftOutImport, otherCount, top: ranked[0] as [string, number] | undefined, categories: ranked.length }
}

/** One-line takeaway for the section heading. */
const PLURAL: Record<GrowthBy, [string, string]> = {
  maker: ['make', 'makes'], model: ['model', 'models'], class: ['segment', 'segments'], pt: ['powertrain', 'powertrains'],
  msrp: ['MSRP band', 'MSRP bands'], my: ['model year', 'model years'],
}
export function growthTakeaway(g: Growth, range: GrowthRange, by: GrowthBy) {
  const when = range === 'all' ? 'in total' : range === 'last-30' ? 'in the last 30 days' : 'in the last 90 days'
  if (!g.total) return `No trims were added ${when} for the current filters.`
  return `${g.total} trim${g.total === 1 ? '' : 's'} added ${when} across ${g.categories} ${PLURAL[by][g.categories === 1 ? 0 : 1]}; most: ${g.top![0]} (${g.top![1]}).`
}

function GrowthTooltip({ active, payload, label }: { active?: boolean, payload?: { name: string, value: number, color: string, payload: Record<string, number | string> }[], label?: string }) {
  if (!active || !payload?.length) return null
  const bin = payload[0].payload
  const shown = payload.filter(p => Number(p.value) > 0).reverse()
  return <div className="rounded-md px-3 py-2 text-xs shadow-md" style={{ background: '#fff', border: `1px solid ${T.line}`, color: T.ink }}>
    <div className="font-semibold mb-1">Week of {String(bin.range ?? label)}</div>
    {shown.length ? shown.map(p => <div key={p.name} className="flex items-center gap-2">
      <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: p.color }} />
      <span className="flex-1" style={{ color: T.ink2 }}>{p.name}</span>
      <span className="font-semibold tabular-nums">{p.value}</span>
    </div>) : <div style={{ color: T.muted }}>Nothing added this week</div>}
    {shown.length > 1 && <div className="mt-1 pt-1 flex justify-between font-semibold" style={{ borderTop: `1px solid ${T.line}` }}><span>Total</span><span className="tabular-nums">{bin.total}</span></div>}
  </div>
}

/** `viewKey` changes with the picked category / period, so the chart is drawn fresh and stacks in the legend's order. */
export default function DatabaseGrowth({ growth: g, withImport, viewKey }: { growth: Growth, withImport: boolean, viewKey: string }) {
  const [asTable, setAsTable] = useState(false)
  const tableRows = useMemo(() => g.weeks.filter(w => Number(w.total) > 0), [g])
  if (!g.total) return <div className="rounded-lg py-10 px-6 text-center text-sm" style={{ background: T.page, color: T.ink2 }}>
    No trims were added in this period for the current filters{!withImport && g.leftOutImport ? ' (the starting Excel import is hidden)' : ''}.
  </div>
  return <>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs" style={{ color: T.ink2 }} aria-label="Legend">
        {g.series.map(s => <span key={s.name} className="flex items-center gap-1.5">
          <span className="inline-block w-3 h-3 rounded-sm" style={{ background: s.color }} />{s.name}{s.name === OTHER ? ` (${g.otherCount} more)` : ''}
        </span>)}
      </div>
      <button type="button" onClick={() => setAsTable(v => !v)} className="text-xs underline-offset-2 hover:underline cursor-pointer" style={{ color: T.ink2 }}>
        {asTable ? 'Show chart' : 'Show as table'}
      </button>
    </div>
    {asTable ? <div className="mt-3 overflow-x-auto">
      <table className="w-full text-xs" style={{ color: T.ink }}>
        <thead><tr style={{ color: T.ink2 }}>
          <th className="text-left font-semibold py-1.5 pr-4">Week</th>
          {g.series.map(s => <th key={s.name} className="text-right font-semibold py-1.5 px-2 whitespace-nowrap">{s.name}</th>)}
          <th className="text-right font-semibold py-1.5 pl-2">Total</th>
        </tr></thead>
        <tbody>{tableRows.map(w => <tr key={String(w.week)} style={{ borderTop: `1px solid ${T.line}` }}>
          <td className="py-1.5 pr-4 whitespace-nowrap">{String(w.range)}</td>
          {g.series.map(s => <td key={s.name} className="text-right py-1.5 px-2 tabular-nums" style={{ color: Number(w[s.name]) ? T.ink : T.muted }}>{Number(w[s.name]) || '–'}</td>)}
          <td className="text-right py-1.5 pl-2 font-semibold tabular-nums">{w.total}</td>
        </tr>)}</tbody>
      </table>
    </div> : <div style={{ height: 300 }} className="mt-3">
      <ResponsiveContainer>
        <BarChart key={viewKey} data={g.weeks} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barCategoryGap="22%">
          <CartesianGrid stroke={T.line} vertical={false} />
          <XAxis dataKey="week" tick={{ fill: T.ink2, fontSize: 12 }} axisLine={{ stroke: T.line }} tickLine={false} interval="preserveStartEnd" minTickGap={16} />
          <YAxis allowDecimals={false} tick={{ fill: T.ink2, fontSize: 12 }} axisLine={false} tickLine={false} width={40} />
          <Tooltip content={<GrowthTooltip />} cursor={{ fill: 'rgba(0,0,0,0.04)' }} />
          {g.series.map(s => <Bar key={s.name} dataKey={s.name} name={s.name} stackId="added" fill={s.color} stroke="#fff" strokeWidth={2} maxBarSize={56} isAnimationActive={false} />)}
        </BarChart>
      </ResponsiveContainer>
    </div>}
    <p className="text-[11px] mt-2" style={{ color: T.muted }}>
      Trims added to the database per week (when the data was entered, not when anything changed in the market), for the page filters above.
      {!withImport && g.leftOutImport ? ` The starting Excel import (${g.leftOutImport} trims) is hidden.` : ''}
    </p>
  </>
}

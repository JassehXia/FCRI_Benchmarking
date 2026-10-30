// Market & Trends: a market-intelligence brief over every benchmarked trim. Headline KPIs, written findings,
// adoption trends by model year, a feature-by-make heatmap, brand positioning, the focus brand's gaps, and
// the price of entry for each feature. Every number is computed from the loaded records.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, LabelList, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from 'recharts'
import { ArrowRight, TrendingUp, Trophy } from 'lucide-react'
import { featureLabel, groupOf, isAvailable, isSeatInsightKey, kindOf, type Row } from './features'
import SheetHeader from './SheetHeader'
import { SaveSlideButton } from './SlidesPanel'
import { saveSlide, type Slide } from './slides'

const T = { red: '#c0392b', blue: '#2563eb', win: '#15803d', lose: '#b91c1c', ink: '#0f172a', ink2: '#475569', muted: '#94a3b8', line: '#e2e8f0', card: '#ffffff', page: '#f8fafc' }
const SERIES = ['#2563eb', '#c0392b', '#0f9d75', '#d97706', '#7c3aed', '#db2777']

const titleCase = (s: string) => s.length > 3 && s === s.toUpperCase() ? s[0] + s.slice(1).toLowerCase() : s
const makeOf = (r: Row) => titleCase(String(r.maker ?? '').trim())
const yearOf = (r: Row) => String(r.my ?? '')
const msrpOf = (r: Row) => Number(r.msrp) || 0
const SHORT_GROUP: Record<string, string> = { 'Driver seat': 'DR', 'Passenger seat': 'AS', 'Front row': 'FR', '2nd row': '2nd row', '3rd row': '3rd row' }
const shortLabel = (key: string) => `${SHORT_GROUP[groupOf(key)] ?? ''} ${featureLabel(key)}`.trim()
const mean = (values: number[]) => values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null
const fmtPct = (v: number | null) => v == null ? '–' : `${Math.round(v)}%`
const money = (n: number | null) => n == null ? '–' : `$${(n / 1000).toFixed(1)}k`
const signed = (v: number, unit = ' pts') => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(Math.round(v))}${unit}`

/** Share of trims (with a known value) that offer the feature as standard or option, 0–100; null when nothing is known. */
function adoption(list: Row[], key: string): number | null {
  let known = 0, has = 0
  for (const r of list) {
    if (kindOf(r, key) === 'err') continue
    known++
    if (isAvailable(r, key)) has++
  }
  return known ? (has / known) * 100 : null
}

/** Average share of the tracked features each trim offers, 0–100 (the "content score"). */
function contentScore(list: Row[], keys: string[]): number | null {
  const scores = list.map(r => {
    let known = 0, has = 0
    for (const key of keys) {
      if (kindOf(r, key) === 'err') continue
      known++
      if (isAvailable(r, key)) has++
    }
    return known ? (has / known) * 100 : null
  }).filter((v): v is number => v != null)
  return mean(scores)
}

/** Light-to-strong blue for a 0–100 share, for heatmap cells. */
function heat(v: number | null) {
  if (v == null) return { background: '#f8fafc', color: T.muted }
  const share = Math.max(0, Math.min(1, v / 100))
  const mix = (from: number, to: number) => Math.round(from + (to - from) * share)
  return { background: `rgb(${mix(239, 29)}, ${mix(246, 78)}, ${mix(255, 216)})`, color: share > 0.55 ? '#fff' : T.ink }
}
const toHex = (rgb: string) => rgb.startsWith('#') ? rgb : '#' + (rgb.match(/\d+/g) ?? []).slice(0, 3).map(n => Number(n).toString(16).padStart(2, '0')).join('')

type SlideDraft = Omit<Slide, 'id' | 'savedAt' | 'origin'>

function Section({ title, takeaway, right, save, children }: { title: string; takeaway?: ReactNode; right?: ReactNode; save?: () => SlideDraft; children: ReactNode }) {
  return <section className="rounded-xl mb-5" style={{ background: T.card, border: `1px solid ${T.line}` }}>
    <header className="flex flex-wrap items-start justify-between gap-3 px-5 pt-4 pb-2">
      <div className="min-w-0">
        <h2 className="text-base font-semibold" style={{ color: T.ink }}>{title}</h2>
        {takeaway && <p className="text-xs mt-1 max-w-3xl" style={{ color: T.ink2 }}>{takeaway}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {right}
        {save && <SaveSlideButton onSave={() => saveSlide({ ...save(), origin: 'Market & Trends' })} />}
      </div>
    </header>
    <div className="px-5 pb-5">{children}</div>
  </section>
}

function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-lg py-8 px-6 text-center text-sm" style={{ background: T.page, color: T.ink2 }}>{children}</div>
}

function Kpi({ label, value, detail, tone }: { label: string; value: string; detail?: string; tone?: 'up' | 'down' }) {
  return <div className="rounded-xl px-4 py-3" style={{ background: T.card, border: `1px solid ${T.line}` }}>
    <p className="text-[11px] uppercase tracking-wider" style={{ color: T.ink2, fontFamily: 'var(--font-mono)' }}>{label}</p>
    <p className="text-2xl font-semibold mt-1" style={{ color: T.ink }}>{value}</p>
    {detail && <p className="text-xs mt-0.5" style={{ color: tone === 'up' ? T.win : tone === 'down' ? T.lose : T.ink2 }}>{detail}</p>}
  </div>
}

function Pick({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) {
  return <label className="market-pick">
    <span>{label}:</span>
    <select value={value} onChange={e => onChange(e.target.value)}>
      {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  </label>
}

export default function MarketTrends({ rows, globalMaker = '', globalYear = '', onOpenDatabase, onOpenWinLoss }: {
  rows: Row[]
  globalMaker?: string
  globalYear?: string
  /** Opens the Database filtered to one make (the raw maker value). */
  onOpenDatabase?: (maker: string) => void
  /** Opens the head-to-head Win / Loss benchmark. */
  onOpenWinLoss?: () => void
}) {
  // Controls: '' means automatic (focus Honda when present, latest model year, every segment)
  const [focusPick, setFocusPick] = useState(globalMaker ? titleCase(globalMaker) : '')
  const [yearPick, setYearPick] = useState(globalYear)
  const [segment, setSegment] = useState('')
  const [trendMode, setTrendMode] = useState<'growth' | 'common'>('growth')
  const firstSync = useRef(true)
  useEffect(() => {
    if (firstSync.current) { firstSync.current = false; return }
    setFocusPick(globalMaker ? titleCase(globalMaker) : '')
    setYearPick(globalYear)
  }, [globalMaker, globalYear])

  const segments = useMemo(() => [...new Set(rows.map(r => String(r.class ?? '')).filter(Boolean))].sort(), [rows])
  const segRows = useMemo(() => segment ? rows.filter(r => String(r.class ?? '') === segment) : rows, [rows, segment])
  const years = useMemo(() => [...new Set(segRows.map(yearOf).filter(Boolean))].sort(), [segRows])
  const year = years.includes(yearPick) ? yearPick : years[years.length - 1] ?? ''
  const prevYear = years[years.indexOf(year) - 1] ?? ''
  const snap = useMemo(() => segRows.filter(r => yearOf(r) === year), [segRows, year])
  const prev = useMemo(() => prevYear ? segRows.filter(r => yearOf(r) === prevYear) : [], [segRows, prevYear])

  const makes = useMemo(() => [...new Set(snap.map(makeOf).filter(Boolean))].sort(), [snap])
  const rawMaker = useMemo(() => Object.fromEntries(snap.map(r => [makeOf(r), String(r.maker ?? '')])), [snap])
  const focus = makes.includes(focusPick) ? focusPick : makes.includes('Honda') ? 'Honda' : makes[0] ?? ''
  const focusRows = useMemo(() => snap.filter(r => makeOf(r) === focus), [snap, focus])
  const compRows = useMemo(() => snap.filter(r => makeOf(r) !== focus), [snap, focus])

  // Seat features with at least one trim offering them this year
  const keys = useMemo(() => [...new Set(rows.flatMap(r => Object.keys(r)))].filter(isSeatInsightKey), [rows])
  const tracked = useMemo(() => keys.filter(key => snap.some(r => isAvailable(r, key))), [keys, snap])
  const marketAdopt = useMemo(() => Object.fromEntries(tracked.map(key => [key, adoption(snap, key)])), [tracked, snap])

  // ---- KPIs ----
  const kpi = useMemo(() => {
    const prices = snap.map(msrpOf).filter(v => v > 0)
    const prevPrices = prev.map(msrpOf).filter(v => v > 0)
    const score = contentScore(snap, tracked)
    const prevScore = prev.length ? contentScore(prev, tracked) : null
    const focusScore = focusRows.length ? contentScore(focusRows, tracked) : null
    let cells = 0, known = 0
    for (const r of snap) for (const key of tracked) { cells++; if (kindOf(r, key) !== 'err') known++ }
    return {
      trims: snap.length,
      models: new Set(snap.map(r => `${makeOf(r)} ${r.model ?? ''}`)).size,
      avgMsrp: mean(prices),
      prevMsrp: mean(prevPrices),
      score, prevScore, focusScore,
      index: score && focusScore != null ? (focusScore / score) * 100 : null,
      coverage: cells ? (known / cells) * 100 : null,
    }
  }, [snap, prev, tracked, focusRows])

  // ---- Adoption trend by model year ----
  const trend = useMemo(() => {
    const byYear = years.map(y => segRows.filter(r => yearOf(r) === y))
    const series = tracked.map(key => {
      const values = byYear.map(list => adoption(list, key))
      const known = values.filter((v): v is number => v != null)
      return { key, values, growth: known.length >= 2 ? known[known.length - 1] - known[0] : 0, latest: marketAdopt[key] ?? 0 }
    })
    const ranked = [...series].sort((a, b) => trendMode === 'growth' ? b.growth - a.growth : (b.latest ?? 0) - (a.latest ?? 0)).slice(0, 6)
    const data = years.map((y, i) => Object.fromEntries([['year', y], ...ranked.map(s => [s.key, s.values[i] == null ? null : Math.round(s.values[i]!)])]))
    return { ranked, data, fastest: [...series].sort((a, b) => b.growth - a.growth)[0] }
  }, [years, segRows, tracked, marketAdopt, trendMode])

  // ---- Feature-by-make heatmap: the features that differ most between makes ----
  const heatmap = useMemo(() => {
    const perMake = makes.map(make => {
      const list = snap.filter(r => makeOf(r) === make)
      return { make, trims: list.length, score: contentScore(list, tracked), cells: Object.fromEntries(tracked.map(key => [key, adoption(list, key)])) }
    }).sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
    const spread = (key: string) => {
      const vals = perMake.map(m => m.cells[key]).filter((v): v is number => v != null)
      const avg = mean(vals) ?? 0
      return vals.length ? Math.sqrt(vals.reduce((s, v) => s + (v - avg) ** 2, 0) / vals.length) : 0
    }
    const columns = [...tracked].sort((a, b) => spread(b) - spread(a)).slice(0, 12)
    return { perMake, columns }
  }, [makes, snap, tracked])

  // ---- Positioning: average price vs content score, per make ----
  const positioning = useMemo(() => heatmap.perMake.map(m => ({
    make: m.make,
    msrp: mean(snap.filter(r => makeOf(r) === m.make).map(msrpOf).filter(v => v > 0)),
    score: m.score == null ? null : Math.round(m.score),
    trims: m.trims,
  })).filter(p => p.msrp != null && p.score != null), [heatmap, snap])

  // ---- Focus brand vs competitors, per feature ----
  const gaps = useMemo(() => tracked.map(key => {
    const mine = adoption(focusRows, key)
    const theirs = adoption(compRows, key)
    return mine == null || theirs == null ? null : { key, label: shortLabel(key), mine, theirs, gap: mine - theirs }
  }).filter((g): g is NonNullable<typeof g> => g != null && Math.abs(g.gap) >= 1).sort((a, b) => b.gap - a.gap), [tracked, focusRows, compRows])
  const gapChart = useMemo(() => [...gaps.slice(0, 8), ...gaps.slice(-8)].filter((g, i, all) => all.indexOf(g) === i).map(g => ({ ...g, gap: Math.round(g.gap) })), [gaps])

  // ---- Price of entry: cheapest trim offering each feature ----
  const entry = useMemo(() => heatmap.columns.map(key => {
    const cheapest = (list: Row[]) => list.filter(r => msrpOf(r) > 0 && isAvailable(r, key)).sort((a, b) => msrpOf(a) - msrpOf(b))[0]
    const mine = cheapest(focusRows)
    const theirs = cheapest(compRows)
    return { key, label: shortLabel(key), mine: mine ? msrpOf(mine) : null, theirs: theirs ? msrpOf(theirs) : null, theirMake: theirs ? makeOf(theirs) : '' }
  }), [heatmap, focusRows, compRows])

  // ---- Written findings ----
  const findings = useMemo(() => {
    const list: ReactNode[] = []
    const f = trend.fastest
    if (years.length >= 2 && f && f.growth >= 1) {
      const known = f.values.filter((v): v is number => v != null)
      list.push(<><b>{shortLabel(f.key)}</b> is the fastest-growing feature: from {fmtPct(known[0])} to {fmtPct(known[known.length - 1])} of trims across MY {years[0]}–{years[years.length - 1]}.</>)
    }
    const common = [...tracked].sort((a, b) => (marketAdopt[b] ?? 0) - (marketAdopt[a] ?? 0))[0]
    if (common) list.push(<><b>{shortLabel(common)}</b> is now table stakes: offered on {fmtPct(marketAdopt[common])} of MY {year} trims.</>)
    if (focus && gaps.length) {
      const lead = gaps[0], trail = gaps[gaps.length - 1]
      if (lead.gap > 0) list.push(<>{focus} leads most on <b>{lead.label}</b>: {fmtPct(lead.mine)} of its trims vs {fmtPct(lead.theirs)} of competitors'.</>)
      if (trail.gap < 0) list.push(<>{focus}'s biggest gap is <b>{trail.label}</b>: {fmtPct(trail.mine)} of its trims vs {fmtPct(trail.theirs)} of competitors'.</>)
    }
    const priced = entry.filter(e => e.mine != null && e.theirs != null).sort((a, b) => (b.mine! - b.theirs!) - (a.mine! - a.theirs!))[0]
    if (priced && priced.mine! - priced.theirs! > 0) list.push(<>To get <b>{priced.label}</b>, buyers pay {money(priced.mine! - priced.theirs!)} more at {focus} ({money(priced.mine)}) than at {priced.theirMake} ({money(priced.theirs)}).</>)
    if (kpi.index != null) list.push(<>{focus}'s seat content index is <b>{Math.round(kpi.index)}</b> (market = 100) at an average MSRP of {money(mean(focusRows.map(msrpOf).filter(v => v > 0)))} vs {money(kpi.avgMsrp)} for the market.</>)
    return list
  }, [trend, years, tracked, marketAdopt, year, focus, gaps, entry, kpi, focusRows])

  const scope = `MY ${year}${segment ? ` · ${segment}` : ''} · ${kpi.trims} trims`

  if (!rows.length) return <div className="p-10"><Empty>Loading benchmark records…</Empty></div>

  return <div className="market-trends" style={{ background: T.page, minHeight: '100%' }}>
    <SheetHeader
      leading={{ icon: <TrendingUp className="h-4 w-4" aria-hidden="true" />, label: 'Market & Trends', tone: 'brand' }}
      title="Market & Trends"
      subtitle={`${scope} · ${makes.length} makes`}
      actions={onOpenWinLoss && <button type="button" className="sheet-action" onClick={onOpenWinLoss} title="Open the head-to-head Win / Loss benchmark">
        <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Head-to-head</span>
      </button>}
    >
      <div className="database-filter-row">
        <Pick label="Focus" value={focus} onChange={setFocusPick} options={makes.map(m => ({ value: m, label: m }))} />
        <Pick label="Model year" value={year} onChange={setYearPick} options={[...years].reverse().map(y => ({ value: y, label: y }))} />
        <Pick label="Segment" value={segment} onChange={setSegment} options={[{ value: '', label: 'All' }, ...segments.map(s => ({ value: s, label: s }))]} />
      </div>
    </SheetHeader>

    <main className="max-w-6xl mx-auto px-4 sm:px-6 py-5">
      {!snap.length ? <Empty>No trims for this model year and segment.</Empty> : <>
        {/* Headline numbers */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-5">
          <Kpi label="Trims benchmarked" value={kpi.trims.toLocaleString()} detail={`${kpi.models} models · ${makes.length} makes`} />
          <Kpi label="Average MSRP" value={money(kpi.avgMsrp)}
            detail={kpi.prevMsrp && kpi.avgMsrp ? `${signed(((kpi.avgMsrp - kpi.prevMsrp) / kpi.prevMsrp) * 100, '%')} vs MY ${prevYear}` : 'No prior year'}
            tone={kpi.prevMsrp && kpi.avgMsrp ? (kpi.avgMsrp >= kpi.prevMsrp ? 'up' : 'down') : undefined} />
          <Kpi label="Market seat content" value={fmtPct(kpi.score)}
            detail={kpi.prevScore != null && kpi.score != null ? `${signed(kpi.score - kpi.prevScore)} vs MY ${prevYear}` : 'Share of tracked features per trim'}
            tone={kpi.prevScore != null && kpi.score != null ? (kpi.score >= kpi.prevScore ? 'up' : 'down') : undefined} />
          <Kpi label={`${focus || 'Focus'} content index`} value={kpi.index == null ? '–' : String(Math.round(kpi.index))}
            detail="Market = 100" tone={kpi.index == null ? undefined : kpi.index >= 100 ? 'up' : 'down'} />
          <Kpi label="Data coverage" value={fmtPct(kpi.coverage)} detail="Values with a found source" />
        </div>

        {/* Written findings */}
        {findings.length > 0 && <section className="rounded-xl mb-5 px-5 py-4" style={{ background: T.card, border: `1px solid ${T.line}`, borderLeft: `4px solid ${T.red}` }}>
          <p className="text-[11px] uppercase tracking-wider mb-2" style={{ color: T.red, fontFamily: 'var(--font-mono)' }}>Key findings</p>
          <ul className="space-y-1.5 text-sm" style={{ color: T.ink }}>
            {findings.map((item, i) => <li key={i} className="flex gap-2"><span aria-hidden="true" style={{ color: T.red }}>•</span><span>{item}</span></li>)}
          </ul>
        </section>}

        {/* Adoption trends */}
        <Section title="Feature adoption by model year"
          takeaway="Share of trims offering each feature (standard or option), year over year. Rising lines are features becoming expected."
          right={<div className="sheet-view-switch" role="group" aria-label="Which features">
            <button type="button" aria-pressed={trendMode === 'growth'} onClick={() => setTrendMode('growth')}>Fastest growing</button>
            <button type="button" aria-pressed={trendMode === 'common'} onClick={() => setTrendMode('common')}>Most common</button>
          </div>}
          save={years.length >= 2 ? () => ({
            title: 'Seat feature adoption by model year', subtitle: `${segment || 'All segments'} · share of trims offering each feature`,
            chart: { type: 'line', unit: '%', labels: years, colors: trend.ranked.map((_, i) => SERIES[i % SERIES.length]),
              series: trend.ranked.map(s => ({ name: shortLabel(s.key), values: s.values.map(v => Math.round(v ?? 0)) })) },
          }) : undefined}>
          {years.length < 2 ? <Empty>Trends need at least two model years. Collected so far: MY {years.join(', ') || 'none'}.</Empty>
            : <div style={{ height: 300 }}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trend.data} margin={{ top: 8, right: 16, bottom: 0, left: -8 }}>
                  <CartesianGrid stroke={T.line} vertical={false} />
                  <XAxis dataKey="year" tick={{ fontSize: 11, fill: T.ink2 }} />
                  <YAxis domain={[0, 100]} tickFormatter={v => `${v}%`} tick={{ fontSize: 11, fill: T.ink2 }} />
                  <Tooltip formatter={(v, name) => [`${v}%`, shortLabel(String(name))]} />
                  <Legend formatter={value => shortLabel(String(value))} wrapperStyle={{ fontSize: 11 }} />
                  {trend.ranked.map((s, i) => <Line key={s.key} dataKey={s.key} type="monotone" stroke={SERIES[i % SERIES.length]} strokeWidth={2} dot={{ r: 3 }} connectNulls />)}
                </LineChart>
              </ResponsiveContainer>
            </div>}
        </Section>

        {/* Heatmap */}
        <Section title="Who offers what"
          takeaway={`Share of each make's MY ${year} trims offering the features that differ most between makes. Makes are ranked by seat content; click a row to see its records.`}
          save={() => ({
            title: `Seat feature offer by make, MY ${year}`, subtitle: `${segment || 'All segments'} · share of trims offering each feature`,
            table: {
              headers: ['Make', ...heatmap.columns.map(shortLabel)],
              rows: heatmap.perMake.map(m => [m.make, ...heatmap.columns.map(k => fmtPct(m.cells[k]))]),
              fills: heatmap.perMake.map(m => [null, ...heatmap.columns.map(k => toHex(heat(m.cells[k]).background))]),
            },
          })}>
          <div className="overflow-x-auto">
            <table className="market-heatmap">
              <thead>
                <tr>
                  <th className="is-make">Make</th>
                  {heatmap.columns.map(key => <th key={key} title={shortLabel(key)}><span>{shortLabel(key)}</span></th>)}
                  <th>Content</th>
                </tr>
              </thead>
              <tbody>
                {heatmap.perMake.map(m => <tr key={m.make} className={m.make === focus ? 'is-focus' : undefined}
                  onClick={onOpenDatabase ? () => onOpenDatabase(rawMaker[m.make] ?? m.make) : undefined}
                  title={onOpenDatabase ? `Open ${m.make}'s records in the Database` : undefined}>
                  <th className="is-make">{m.make}<span>{m.trims} trims</span></th>
                  {heatmap.columns.map(key => <td key={key} style={heat(m.cells[key])}>{fmtPct(m.cells[key])}</td>)}
                  <td className="is-score">{fmtPct(m.score)}</td>
                </tr>)}
              </tbody>
            </table>
          </div>
        </Section>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Positioning */}
          <Section title="Price vs. seat content"
            takeaway="Each bubble is a make: average MSRP against seat content score (bubble size = trims). Above the line is more content than the market average.">
            {positioning.length < 2 ? <Empty>Needs at least two makes with prices.</Empty> : <div style={{ height: 300 }}>
              <ResponsiveContainer width="100%" height="100%">
                <ScatterChart margin={{ top: 12, right: 16, bottom: 8, left: -4 }}>
                  <CartesianGrid stroke={T.line} />
                  <XAxis type="number" dataKey="msrp" name="Avg MSRP" tickFormatter={v => money(Number(v))} domain={['auto', 'auto']} tick={{ fontSize: 11, fill: T.ink2 }} />
                  <YAxis type="number" dataKey="score" name="Content" unit="%" domain={['auto', 'auto']} tick={{ fontSize: 11, fill: T.ink2 }} />
                  <ZAxis type="number" dataKey="trims" range={[60, 400]} name="Trims" />
                  {kpi.score != null && <ReferenceLine y={Math.round(kpi.score)} stroke={T.muted} strokeDasharray="4 4" />}
                  {kpi.avgMsrp != null && <ReferenceLine x={kpi.avgMsrp} stroke={T.muted} strokeDasharray="4 4" />}
                  <Tooltip cursor={{ strokeDasharray: '3 3' }} content={({ payload }) => {
                    const p = payload?.[0]?.payload as (typeof positioning)[number] | undefined
                    return p ? <div className="rounded-md px-3 py-2 text-xs" style={{ background: '#fff', border: `1px solid ${T.line}` }}>
                      <b>{p.make}</b><br />Avg MSRP {money(p.msrp)} · Content {p.score}% · {p.trims} trims
                    </div> : null
                  }} />
                  <Scatter data={positioning}>
                    <LabelList dataKey="make" position="top" style={{ fontSize: 10, fill: T.ink2 }} />
                    {positioning.map(p => <Cell key={p.make} fill={p.make === focus ? T.red : T.blue} fillOpacity={p.make === focus ? 0.9 : 0.55} />)}
                  </Scatter>
                </ScatterChart>
              </ResponsiveContainer>
            </div>}
          </Section>

          {/* Gaps */}
          <Section title={`${focus}: leads and gaps`}
            takeaway={`Share of ${focus} trims offering each feature minus the share of competitor trims. Green is where ${focus} leads, red is where it trails.`}
            save={gapChart.length ? () => ({
              title: `${focus} vs competitors: seat feature leads and gaps, MY ${year}`, subtitle: `${segment || 'All segments'} · percentage points`,
              chart: { type: 'bar', labels: gapChart.map(g => g.label), colors: [T.blue], series: [{ name: 'Gap vs competitors (pts)', values: gapChart.map(g => g.gap) }] },
            }) : undefined}>
            {!gapChart.length ? <Empty>No comparable features for {focus || 'this make'} in MY {year}.</Empty> : <div style={{ height: Math.max(220, gapChart.length * 22 + 40) }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={gapChart} layout="vertical" margin={{ top: 4, right: 24, bottom: 4, left: 8 }}>
                  <CartesianGrid stroke={T.line} horizontal={false} />
                  <XAxis type="number" tickFormatter={v => `${v > 0 ? '+' : ''}${v}`} tick={{ fontSize: 11, fill: T.ink2 }} />
                  <YAxis type="category" dataKey="label" width={130} tick={{ fontSize: 10, fill: T.ink }} />
                  <ReferenceLine x={0} stroke={T.ink2} />
                  <Tooltip formatter={(_v, _n, item) => {
                    const g = item.payload as (typeof gapChart)[number]
                    return [`${fmtPct(g.mine)} vs ${fmtPct(g.theirs)} (${signed(g.gap)})`, `${focus} vs competitors`]
                  }} />
                  <Bar dataKey="gap" radius={2}>
                    {gapChart.map(g => <Cell key={g.key} fill={g.gap >= 0 ? T.win : T.lose} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>}
          </Section>
        </div>

        {/* Price of entry */}
        <Section title="Price of entry"
          takeaway={`The cheapest MY ${year} trim offering each feature: ${focus} against the cheapest competitor. A positive gap means buyers pay more to get the feature at ${focus}.`}
          save={() => ({
            title: `Price of entry for seat features: ${focus} vs market, MY ${year}`, subtitle: segment || 'All segments',
            table: {
              headers: ['Feature', `${focus} from`, 'Market from', 'Cheapest competitor', 'Gap'],
              rows: entry.map(e => [e.label, money(e.mine), money(e.theirs), e.theirMake || '–', e.mine != null && e.theirs != null ? `${e.mine >= e.theirs ? '+' : '−'}${money(Math.abs(e.mine - e.theirs))}` : '–']),
            },
          })}>
          <div className="overflow-x-auto">
            <table className="market-entry">
              <thead><tr><th>Feature</th><th>{focus} from</th><th>Market from</th><th>Cheapest competitor</th><th>Gap</th></tr></thead>
              <tbody>
                {entry.map(e => {
                  const gap = e.mine != null && e.theirs != null ? e.mine - e.theirs : null
                  return <tr key={e.key}>
                    <td>{e.label}</td>
                    <td>{e.mine == null ? <span style={{ color: T.muted }}>Not offered</span> : money(e.mine)}</td>
                    <td>{money(e.theirs)}</td>
                    <td>{e.theirMake || '–'}</td>
                    <td style={{ color: gap == null ? T.muted : gap > 0 ? T.lose : T.win, fontWeight: 600 }}>
                      {gap == null ? '–' : gap === 0 ? 'Same' : `${gap > 0 ? '+' : '−'}${money(Math.abs(gap))}`}
                    </td>
                  </tr>
                })}
              </tbody>
            </table>
          </div>
        </Section>

        {onOpenWinLoss && <button type="button" onClick={onOpenWinLoss} className="w-full flex items-center justify-between rounded-xl px-5 py-4 text-left cursor-pointer" style={{ background: T.card, border: `1px solid ${T.line}`, color: T.ink }}>
          <span><b>Go deeper with a head-to-head.</b> <span style={{ color: T.ink2 }}>Compare one model against its rivals feature by feature in the Win / Loss benchmark.</span></span>
          <ArrowRight className="h-4 w-4 shrink-0" style={{ color: T.red }} aria-hidden="true" />
        </button>}
      </>}
    </main>
  </div>
}

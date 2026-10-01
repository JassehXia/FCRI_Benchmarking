import { useEffect, useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from 'recharts'
import { GROUPS, featureLabel, groupOf, isFeatureKey, kindOf, type Row } from './features'

// Seat-feature market view: what's common, who offers what, at what price, and where a brand lags.
const C = {
  standard: '#2a78d6', option: '#eda100', none: '#d6d5d0', err: '#efeeea',
  ink: '#0b0b0b', ink2: '#52514e', muted: '#8a8984', grid: '#ecebe7', surface: '#fcfcfb',
  above: '#2a78d6', below: '#e34948',
}
const SEAT_GROUPS = GROUPS.filter(g => g.title !== 'Vehicle').map(g => g.title)
// Descriptive / numeric fields that aren't yes-or-no features.
const NOT_BINARY = new Set(['arrangement', 'option_arrangement', 'wt', 'row_wt', 'passengers', 'walk_in_type', 'memory_position_count', 'other'])
const COMFORT = ['heat', 'avs', 'massage', 'memory', 'lumbar', 'zero_g', 'ottoman', 'hr_speaker', 'haptics', 'remote_fold']
const PRICE_BANDS = [[0, 30000, '< $30k'], [30000, 40000, '$30–40k'], [40000, 50000, '$40–50k'], [50000, 60000, '$50–60k'], [60000, Infinity, '$60k+']] as const

const part = (key: string) => key.split('_').slice(1).join('_')
const pct = (n: number, d: number) => d ? Math.round((n / d) * 100) : 0
const avail = (row: Row, key: string) => { const k = kindOf(row, key); return k === 'yes' || k === 'option' }
const money = (n: number) => `$${Math.round(n / 1000)}k`

function Card({ title, sub, children }: { title: string, sub: string, children: React.ReactNode }) {
  return <section className="rounded-2xl p-6 mb-6" style={{ background: C.surface, boxShadow: '0 4px 32px rgba(0,0,0,0.06)' }}>
    <h2 className="text-base font-semibold" style={{ color: C.ink }}>{title}</h2>
    <p className="text-xs mb-4" style={{ color: C.ink2 }}>{sub}</p>
    {children}
  </section>
}

function Tip({ active, payload, label, fmt }: { active?: boolean, payload?: { name: string, value: number, color?: string, payload?: Record<string, unknown> }[], label?: string, fmt?: (v: number) => string }) {
  if (!active || !payload?.length) return null
  return <div className="rounded-lg px-3 py-2 text-xs" style={{ background: '#fff', boxShadow: '0 2px 12px rgba(0,0,0,0.15)', color: C.ink }}>
    <div className="font-semibold mb-1">{label ?? String(payload[0].payload?.name ?? '')}</div>
    {payload.map(p => <div key={p.name} className="flex items-center gap-2">
      <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: p.color }} />
      <span style={{ color: C.ink2 }}>{p.name}</span><span className="ml-auto pl-3 font-medium">{fmt ? fmt(p.value) : p.value}</span>
    </div>)}
  </div>
}

function LegendRow({ items }: { items: [string, string][] }) {
  return <div className="flex flex-wrap gap-4 text-xs mb-3" style={{ color: C.ink2 }}>
    {items.map(([color, label]) => <span key={label} className="flex items-center gap-1.5"><span className="inline-block w-3 h-3 rounded-sm" style={{ background: color }} />{label}</span>)}
  </div>
}

export default function SeatInsights() {
  const [rows, setRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [group, setGroup] = useState('Driver seat')
  const [focus, setFocus] = useState('')
  const [year, setYear] = useState('')

  useEffect(() => {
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
        setRows(all)
      } catch (e) { if (!controller.signal.aborted) setError(String(e)) }
      finally { if (!controller.signal.aborted) setLoading(false) }
    })()
    return () => controller.abort()
  }, [])

  const years = useMemo(() => [...new Set(rows.map(r => String(r.my ?? '')).filter(Boolean))].sort().reverse(), [rows])
  const data = useMemo(() => year ? rows.filter(r => String(r.my) === year) : rows, [rows, year])
  const brands = useMemo(() => [...new Set(data.map(r => String(r.maker ?? '')).filter(Boolean))].sort(), [data])
  useEffect(() => { if (brands.length && !brands.includes(focus)) setFocus(brands.find(b => b.toLowerCase() === 'honda') ?? brands[0]) }, [brands, focus])

  const allKeys = useMemo(() => [...new Set(rows.flatMap(r => Object.keys(r).filter(isFeatureKey)))], [rows])
  const groupKeys = useMemo(() => allKeys.filter(k => groupOf(k) === group && !NOT_BINARY.has(part(k))), [allKeys, group])

  // 1. Adoption: share of trims with each feature standard / optional / absent.
  const adoption = useMemo(() => groupKeys.map(key => {
    const counts = { yes: 0, option: 0, no: 0, err: 0 }
    data.forEach(r => counts[kindOf(r, key)]++)
    const n = data.length
    return { key, name: featureLabel(key), Standard: pct(counts.yes, n), Optional: pct(counts.option, n), 'Not available': pct(counts.no, n), 'Not found': pct(counts.err, n) }
  }).sort((a, b) => (b.Standard + b.Optional) - (a.Standard + a.Optional)), [groupKeys, data])

  // 2. Brand x feature heatmap: % of each brand's trims offering the feature.
  const heat = useMemo(() => brands.map(brand => {
    const br = data.filter(r => r.maker === brand)
    return { brand, trims: br.length, cells: adoption.map(a => pct(br.filter(r => avail(r, a.key)).length, br.length)) }
  }), [brands, data, adoption])

  // 3. Price ladder: lowest MSRP at which each comfort feature shows up, and the median trim price that has it.
  const entryPrice = useMemo(() => adoption.flatMap(a => {
    const prices = data.filter(r => avail(r, a.key) && Number(r.msrp) > 0).map(r => Number(r.msrp)).sort((x, y) => x - y)
    if (!prices.length) return []
    return [{ name: a.name, 'Lowest price': prices[0], 'Median price': prices[Math.floor(prices.length / 2)], trims: prices.length }]
  }).sort((a, b) => a['Lowest price'] - b['Lowest price']), [adoption, data])

  // 4. Features per price band (all seat groups).
  const binaryKeys = useMemo(() => allKeys.filter(k => groupOf(k) !== 'Vehicle' && !NOT_BINARY.has(part(k))), [allKeys])
  const bands = useMemo(() => PRICE_BANDS.map(([lo, hi, name]) => {
    const inBand = data.filter(r => Number(r.msrp) >= lo && Number(r.msrp) < hi)
    const avg = inBand.length ? inBand.reduce((s, r) => s + binaryKeys.filter(k => avail(r, k)).length, 0) / inBand.length : 0
    return { name, 'Avg seat features': Math.round(avg * 10) / 10, trims: inBand.length }
  }), [data, binaryKeys])

  // 5. Value scatter: every trim, price vs seat features.
  const scatter = useMemo(() => data.filter(r => Number(r.msrp) > 0).map(r => ({
    msrp: Number(r.msrp), features: binaryKeys.filter(k => avail(r, k)).length,
    focus: r.maker === focus, name: `${r.maker} ${r.model} ${r.my} ${r.trim ?? ''}`.trim(),
  })), [data, binaryKeys, focus])

  // 6. Gap analysis: focus brand vs the rest of the market, per feature.
  const gaps = useMemo(() => {
    const mine = data.filter(r => r.maker === focus), rest = data.filter(r => r.maker !== focus)
    if (!mine.length || !rest.length) return []
    return adoption.map(a => {
      const m = pct(mine.filter(r => avail(r, a.key)).length, mine.length)
      const o = pct(rest.filter(r => avail(r, a.key)).length, rest.length)
      return { name: a.name, gap: m - o, mine: m, market: o }
    }).filter(g => g.mine || g.market).sort((a, b) => a.gap - b.gap)
  }, [adoption, data, focus])

  // 7. Comfort by row: how far premium comfort reaches beyond the driver.
  const byRow = useMemo(() => COMFORT.map(p => {
    const point: Record<string, string | number> = { name: featureLabel(`x_${p}`) }
    let any = false
    for (const g of SEAT_GROUPS) {
      const key = allKeys.find(k => groupOf(k) === g && part(k) === p)
      if (key) { point[g] = pct(data.filter(r => avail(r, key)).length, data.length); any = true }
    }
    return any ? point : null
  }).filter(Boolean) as Record<string, string | number>[], [allKeys, data])
  const rowSeries = SEAT_GROUPS.filter(g => byRow.some(p => g in p))
  const rowColors = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4']

  const kpi = (p: string) => { const key = [`dr_${p}`, `fr_${p}`].find(k => allKeys.includes(k)); return key ? pct(data.filter(r => avail(r, key)).length, data.length) : null }
  const vehicles = new Set(data.map(r => `${r.maker}|${r.model}|${r.my}`)).size

  if (loading) return <p className="text-center py-24 text-sm" style={{ color: C.ink2 }}>Loading seat data…</p>
  if (error) return <p className="text-center py-24 text-sm" style={{ color: C.below }}>Could not load data: {error}</p>
  if (!rows.length) return <p className="text-center py-24 text-sm" style={{ color: C.ink2 }}>No vehicles in the database yet.</p>

  const select = 'rounded-lg border px-3 py-1.5 text-sm bg-white'
  const barH = Math.max(240, adoption.length * 26 + 40)

  return <main className="max-w-6xl mx-auto px-4 sm:px-8 pt-20 pb-12">
    <div className="mb-8 text-center">
      <h1 className="text-4xl font-semibold tracking-tight mb-2" style={{ color: C.ink }}>Seat Feature Insights</h1>
      <p className="text-sm max-w-xl mx-auto" style={{ color: C.ink2 }}>Which seat features the market offers, at what price, and where {focus || 'a brand'} is ahead or behind.</p>
    </div>

    <div className="flex flex-wrap gap-3 items-center justify-center mb-6 text-sm" style={{ color: C.ink2 }}>
      <label className="flex items-center gap-2">Seat <select className={select} value={group} onChange={e => setGroup(e.target.value)}>{SEAT_GROUPS.map(g => <option key={g}>{g}</option>)}</select></label>
      <label className="flex items-center gap-2">Compare brand <select className={select} value={focus} onChange={e => setFocus(e.target.value)}>{brands.map(b => <option key={b}>{b}</option>)}</select></label>
      <label className="flex items-center gap-2">Model year <select className={select} value={year} onChange={e => setYear(e.target.value)}><option value="">All years</option>{years.map(y => <option key={y}>{y}</option>)}</select></label>
    </div>

    <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3 mb-6">
      {([['Vehicles', vehicles], ['Trims', data.length], ['Brands', brands.length],
        ['Heated front', kpi('heat')], ['Ventilated front', kpi('avs')], ['Massage driver', kpi('massage')], ['Memory driver', kpi('memory')]] as [string, number | null][])
        .map(([label, value], i) => <div key={label} className="rounded-xl p-4" style={{ background: C.surface, boxShadow: '0 2px 16px rgba(0,0,0,0.05)' }}>
          <div className="text-xs" style={{ color: C.ink2 }}>{label}</div>
          <div className="text-2xl font-semibold mt-1" style={{ color: C.ink }}>{value == null ? '—' : i > 2 ? `${value}%` : value}</div>
          {i > 2 && <div className="text-[11px]" style={{ color: C.muted }}>of trims</div>}
        </div>)}
    </div>

    <Card title={`Feature adoption · ${group}`} sub="Share of trims where each feature is standard, optional, or missing. Features near the top are table stakes; features near the bottom are differentiators.">
      <LegendRow items={[[C.standard, 'Standard'], [C.option, 'Optional / package'], [C.none, 'Not available'], [C.err, 'Not found']]} />
      <div style={{ height: barH }}>
        <ResponsiveContainer>
          <BarChart data={adoption} layout="vertical" margin={{ left: 8, right: 16 }} barCategoryGap={4}>
            <CartesianGrid stroke={C.grid} horizontal={false} />
            <XAxis type="number" domain={[0, 100]} unit="%" tick={{ fill: C.ink2, fontSize: 12 }} axisLine={false} tickLine={false} />
            <YAxis type="category" dataKey="name" width={150} tick={{ fill: C.ink, fontSize: 12 }} axisLine={false} tickLine={false} />
            <Tooltip content={<Tip fmt={v => `${v}%`} />} cursor={{ fill: 'rgba(0,0,0,0.04)' }} />
            {(['Standard', 'Optional', 'Not available', 'Not found'] as const).map((k, i) =>
              <Bar key={k} dataKey={k} stackId="a" fill={[C.standard, C.option, C.none, C.err][i]} stroke={C.surface} strokeWidth={2} />)}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Card>

    <Card title={`Who offers what · ${group}`} sub="Each cell is the % of that brand's trims that offer the feature (standard or optional). Darker = more widely offered. Hover a cell for details.">
      <div className="overflow-x-auto">
        <table className="text-xs border-separate" style={{ borderSpacing: 2 }}>
          <thead><tr><th />{adoption.map(a => <th key={a.key} className="font-normal align-bottom pb-1" style={{ color: C.ink2, writingMode: 'vertical-rl', transform: 'rotate(180deg)', height: 110 }}>{a.name}</th>)}</tr></thead>
          <tbody>{heat.map(h => <tr key={h.brand}>
            <td className="pr-3 whitespace-nowrap" style={{ color: C.ink, fontWeight: h.brand === focus ? 600 : 400 }}>{h.brand} <span style={{ color: C.muted }}>({h.trims})</span></td>
            {h.cells.map((v, i) => <td key={i} title={`${h.brand} · ${adoption[i].name}: ${v}% of trims`}
              className="text-center rounded" style={{ width: 34, height: 28, background: v ? `rgba(42,120,214,${0.12 + 0.88 * v / 100})` : '#f3f2ee', color: v > 55 ? '#fff' : C.ink2 }}>{v ? v : ''}</td>)}
          </tr>)}</tbody>
        </table>
      </div>
    </Card>

    {gaps.length > 0 && <Card title={`Where ${focus} stands vs. the market · ${group}`} sub={`Percentage-point difference between ${focus}'s trims and all other brands' trims offering each feature. Red bars are gaps — features competitors offer more often.`}>
      <LegendRow items={[[C.below, `${focus} behind`], [C.above, `${focus} ahead`]]} />
      <div style={{ height: Math.max(240, gaps.length * 26 + 40) }}>
        <ResponsiveContainer>
          <BarChart data={gaps} layout="vertical" margin={{ left: 8, right: 16 }}>
            <CartesianGrid stroke={C.grid} horizontal={false} />
            <XAxis type="number" domain={[-100, 100]} unit=" pts" tick={{ fill: C.ink2, fontSize: 12 }} axisLine={false} tickLine={false} />
            <YAxis type="category" dataKey="name" width={150} tick={{ fill: C.ink, fontSize: 12 }} axisLine={false} tickLine={false} />
            <ReferenceLine x={0} stroke={C.muted} />
            <Tooltip cursor={{ fill: 'rgba(0,0,0,0.04)' }} content={({ active, payload }) => active && payload?.length ? (() => {
              const g = payload[0].payload as typeof gaps[number]
              return <div className="rounded-lg px-3 py-2 text-xs bg-white" style={{ boxShadow: '0 2px 12px rgba(0,0,0,0.15)' }}>
                <div className="font-semibold mb-1">{g.name}</div>
                <div>{focus}: {g.mine}% of trims</div><div>Other brands: {g.market}%</div>
                <div className="font-medium mt-1">{g.gap > 0 ? '+' : ''}{g.gap} pts</div>
              </div>
            })() : null} />
            <Bar dataKey="gap" name="Difference" radius={4}>{gaps.map(g => <Cell key={g.name} fill={g.gap < 0 ? C.below : C.above} />)}</Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Card>}

    <div className="grid md:grid-cols-2 gap-6">
      <Card title="Seat features by price band" sub="Average number of seat features (all rows) on trims in each MSRP band.">
        <div style={{ height: 280 }}>
          <ResponsiveContainer>
            <BarChart data={bands} margin={{ top: 8, right: 8 }}>
              <CartesianGrid stroke={C.grid} vertical={false} />
              <XAxis dataKey="name" tick={{ fill: C.ink2, fontSize: 12 }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fill: C.ink2, fontSize: 12 }} axisLine={false} tickLine={false} width={32} />
              <Tooltip cursor={{ fill: 'rgba(0,0,0,0.04)' }} content={({ active, payload, label }) => active && payload?.length ? <div className="rounded-lg px-3 py-2 text-xs bg-white" style={{ boxShadow: '0 2px 12px rgba(0,0,0,0.15)' }}>
                <div className="font-semibold">{label}</div><div>{payload[0].value} features on average</div><div style={{ color: C.muted }}>{(payload[0].payload as { trims: number }).trims} trims</div></div> : null} />
              <Bar dataKey="Avg seat features" fill={C.standard} radius={[4, 4, 0, 0]} maxBarSize={48} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <Card title="Price vs. seat content" sub={`Every trim: MSRP against number of seat features. ${focus} trims in blue — points above the crowd offer more for the money.`}>
        <LegendRow items={[[C.standard, focus], ['#b9b8b2', 'Other brands']]} />
        <div style={{ height: 250 }}>
          <ResponsiveContainer>
            <ScatterChart margin={{ top: 8, right: 8 }}>
              <CartesianGrid stroke={C.grid} />
              <XAxis type="number" dataKey="msrp" name="MSRP" tickFormatter={money} tick={{ fill: C.ink2, fontSize: 12 }} axisLine={false} tickLine={false} domain={['auto', 'auto']} />
              <YAxis type="number" dataKey="features" name="Seat features" tick={{ fill: C.ink2, fontSize: 12 }} axisLine={false} tickLine={false} width={32} />
              <ZAxis range={[60, 60]} />
              <Tooltip content={({ active, payload }) => active && payload?.length ? (() => {
                const p = payload[0].payload as typeof scatter[number]
                return <div className="rounded-lg px-3 py-2 text-xs bg-white" style={{ boxShadow: '0 2px 12px rgba(0,0,0,0.15)' }}>
                  <div className="font-semibold">{p.name}</div><div>{money(p.msrp)} · {p.features} seat features</div></div>
              })() : null} />
              <Scatter data={scatter.filter(p => !p.focus)} fill="#b9b8b2" stroke={C.surface} strokeWidth={2} />
              <Scatter data={scatter.filter(p => p.focus)} fill={C.standard} stroke={C.surface} strokeWidth={2} />
            </ScatterChart>
          </ResponsiveContainer>
        </div>
      </Card>
    </div>

    {entryPrice.length > 0 && <Card title={`Price ladder · ${group}`} sub="The cheapest trim that offers each feature, and the median price of trims that have it. Low entry prices mean the feature is moving down-market.">
      <LegendRow items={[[C.standard, 'Lowest price'], ['#9ec3ee', 'Median price']]} />
      <div style={{ height: Math.max(240, entryPrice.length * 30 + 40) }}>
        <ResponsiveContainer>
          <BarChart data={entryPrice} layout="vertical" margin={{ left: 8, right: 16 }} barGap={2}>
            <CartesianGrid stroke={C.grid} horizontal={false} />
            <XAxis type="number" tickFormatter={money} tick={{ fill: C.ink2, fontSize: 12 }} axisLine={false} tickLine={false} />
            <YAxis type="category" dataKey="name" width={150} tick={{ fill: C.ink, fontSize: 12 }} axisLine={false} tickLine={false} />
            <Tooltip content={<Tip fmt={v => `$${v.toLocaleString()}`} />} cursor={{ fill: 'rgba(0,0,0,0.04)' }} />
            <Bar dataKey="Lowest price" fill={C.standard} radius={[0, 4, 4, 0]} maxBarSize={10} />
            <Bar dataKey="Median price" fill="#9ec3ee" radius={[0, 4, 4, 0]} maxBarSize={10} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Card>}

    {byRow.length > 0 && <Card title="Comfort features by seat row" sub="How far premium comfort reaches beyond the driver — % of trims offering each feature in each seat position. Gaps in rear rows are expansion opportunities.">
      <LegendRow items={rowSeries.map((g, i) => [rowColors[i], g] as [string, string])} />
      <div style={{ height: 320 }}>
        <ResponsiveContainer>
          <BarChart data={byRow} margin={{ top: 8, right: 8 }} barGap={2}>
            <CartesianGrid stroke={C.grid} vertical={false} />
            <XAxis dataKey="name" tick={{ fill: C.ink2, fontSize: 12 }} axisLine={false} tickLine={false} interval={0} />
            <YAxis unit="%" domain={[0, 100]} tick={{ fill: C.ink2, fontSize: 12 }} axisLine={false} tickLine={false} width={40} />
            <Tooltip content={<Tip fmt={v => `${v}%`} />} cursor={{ fill: 'rgba(0,0,0,0.04)' }} />
            {rowSeries.map((g, i) => <Bar key={g} dataKey={g} fill={rowColors[i]} radius={[4, 4, 0, 0]} maxBarSize={14} />)}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Card>}
  </main>
}

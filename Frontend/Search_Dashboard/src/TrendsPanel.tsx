// Market Trends: one all-purpose graph at the top of Insights. It opens on feature adoption by model year;
// "Change graph" swaps it for another preset (MSRP by year, price vs. features, seat content) or for a graph
// described in words ("heated seats for Honda and Toyota", "MSRP by year for Kia").
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from 'recharts'
import { ChevronDown, Search, Sparkles } from 'lucide-react'
import { featureLabel, groupOf, isAvailable, isSeatInsightKey, kindOf, modelName, type Row } from './features'
import { useSlideTarget } from './slideTargets'
import { saveSlide } from './slides'

const T = { red: '#c0392b', ink: '#0f172a', ink2: '#475569', muted: '#94a3b8', line: '#e2e8f0', card: '#ffffff', page: '#f8fafc', win: '#15803d', lose: '#b91c1c' }
const SERIES = ['#2563eb', '#c0392b', '#0f9d75', '#d97706', '#7c3aed', '#db2777', '#0891b2', '#65a30d']
/** Models within this many points of seat content count as "similar features". */
const SIMILAR_PTS = 8

const titleCase = (s: string) => s.length > 3 && s === s.toUpperCase() ? s[0] + s.slice(1).toLowerCase() : s
const makeOf = (r: Row) => titleCase(String(r.maker ?? '').trim())
const yearOf = (r: Row) => String(r.my ?? '')
const msrpOf = (r: Row) => Number(r.msrp) || 0
const mean = (values: number[]) => values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null
const money = (n: number | null) => n == null ? '–' : `$${(n / 1000).toFixed(1)}k`
const SHORT_GROUP: Record<string, string> = { 'Driver seat': 'DR', 'Passenger seat': 'AS', 'Front row': 'FR', '2nd row': '2nd row', '3rd row': '3rd row' }
const shortLabel = (key: string) => `${SHORT_GROUP[groupOf(key)] ?? ''} ${featureLabel(key)}`.trim()

/** Share (0–100) of trims with a known value offering the feature, standard or option. */
function adoption(list: Row[], key: string): number | null {
  let known = 0, has = 0
  for (const r of list) {
    if (kindOf(r, key) === 'err') continue
    known++
    if (isAvailable(r, key)) has++
  }
  return known ? (has / known) * 100 : null
}
/** Share (0–100) of the given features one trim offers. */
function trimContent(r: Row, keys: string[]) {
  let known = 0, has = 0
  for (const key of keys) {
    if (kindOf(r, key) === 'err') continue
    known++
    if (isAvailable(r, key)) has++
  }
  return known ? (has / known) * 100 : null
}
const content = (list: Row[], keys: string[]) => mean(list.map(r => trimContent(r, keys)).filter((v): v is number => v != null))
const avgMsrp = (list: Row[]) => mean(list.map(msrpOf).filter(v => v > 0))

/** Axis range that hugs the data, rounded to tidy steps, so the lines use the whole chart. */
function tightDomain(values: number[], unit: '%' | '$'): [number, number] {
  if (!values.length) return unit === '%' ? [0, 100] : [0, 1]
  const min = Math.min(...values), max = Math.max(...values)
  const span = Math.max(max - min, unit === '%' ? 10 : 2000)
  const step = unit === '%' ? (span > 40 ? 10 : 5) : span > 30000 ? 10000 : span > 12000 ? 5000 : span > 5000 ? 2000 : 1000
  let lo = Math.floor((min - span * 0.08) / step) * step
  let hi = Math.ceil((max + span * 0.08) / step) * step
  if (unit === '%') { lo = Math.max(0, lo); hi = Math.min(100, hi) }
  else lo = Math.max(0, lo)
  return [lo, hi]
}

// ---- Graphs ----
type Graph =
  | { kind: 'adoption' }
  | { kind: 'msrp-year'; makes?: string[] }
  | { kind: 'msrp-features' }
  | { kind: 'content-year'; makes?: string[] }
  | { kind: 'feature-year'; keys: string[]; makes?: string[]; title: string }

const PRESETS: { graph: Graph; title: string; hint: string; words: string }[] = [
  { graph: { kind: 'adoption' }, title: 'Feature adoption by model year', hint: 'Fastest-growing or most common seat features', words: 'feature adoption trend growth growing common popular share offered year' },
  { graph: { kind: 'msrp-year' }, title: 'Average MSRP by model year', hint: 'Market and the biggest makes', words: 'msrp price cost average year trend make' },
  { graph: { kind: 'msrp-features' }, title: 'Price vs. features', hint: 'Each model by seat features and price, with similar models', words: 'price msrp cost features value similar compare comparison models scatter' },
  { graph: { kind: 'content-year' }, title: 'Seat content by model year', hint: 'Share of seat features offered, by make', words: 'seat content features overall richness year make trend' },
]
/** Presets whose title or keywords contain any typed word, best match first. */
function matchPresets(text: string) {
  const words = text.toLowerCase().split(/[^a-z0-9$]+/).filter(w => w.length >= 2)
  if (!words.length) return PRESETS
  return PRESETS.map(p => ({ p, hits: words.filter(w => `${p.title} ${p.words}`.toLowerCase().includes(w)).length }))
    .filter(x => x.hits > 0).sort((a, b) => b.hits - a.hits).map(x => x.p)
}
const presetTitle = (g: Graph) => g.kind === 'feature-year' ? g.title : PRESETS.find(p => p.graph.kind === g.kind)!.title
const withMakes = (title: string, makes?: string[]) => makes?.length ? `${title}: ${makes.join(', ')}` : title

/** Words that point at seat features, mapped to the stored feature names. */
const FEATURE_WORDS: [RegExp, string[]][] = [
  [/heat|warm/, ['heat']], [/vent|cool|a\/?c\b/, ['avs']], [/massag/, ['massage']], [/lumbar/, ['lumbar']],
  [/memory/, ['memory']], [/recline/, ['recline']], [/slide/, ['slide']], [/height/, ['height']], [/tilt/, ['tilt']],
  [/bolster/, ['bolster_adj']], [/extension|cushion ext/, ['cush_ext']], [/zero.?g/, ['zero_g']], [/ottoman/, ['ottoman']],
  [/fold/, ['f_d', 'remote_fold']], [/walk.?in/, ['walk_in']], [/speaker/, ['hr_speaker']], [/haptic/, ['haptics']],
  [/entertain/, ['res']], [/remov/, ['row_removable', 'ctr_removable']],
]
const ROW_WORDS: [RegExp, string[]][] = [
  [/driver/, ['Driver seat']], [/passenger/, ['Passenger seat']], [/front|1st|first/, ['Driver seat', 'Passenger seat', 'Front row']],
  [/2nd|second|middle/, ['2nd row']], [/3rd|third/, ['3rd row']],
]

/** Turns a description into a graph, or explains what it could not match. */
function describeToGraph(text: string, keys: string[], makes: string[]): Graph | string {
  const q = text.toLowerCase()
  const named = makes.filter(m => new RegExp(`\\b${m.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(q))
  const parts = FEATURE_WORDS.filter(([re]) => re.test(q)).flatMap(([, p]) => p)
  const rows = ROW_WORDS.filter(([re]) => re.test(q)).flatMap(([, g]) => g)
  if (/msrp|price|cost|\$/.test(q)) {
    if (/feature|similar|value|vs|versus|compare|content/.test(q) && !/year|trend|over time/.test(q)) return { kind: 'msrp-features' }
    return { kind: 'msrp-year', makes: named }
  }
  if (parts.length) {
    const match = keys.filter(key => parts.includes(key.split('_').slice(1).join('_')) && (!rows.length || rows.includes(groupOf(key))))
    if (!match.length) return 'No collected data for that feature yet.'
    const names = [...new Set(match.map(k => featureLabel(k)))].join(' / ')
    const where = rows.length ? ` (${[...new Set(rows.map(g => SHORT_GROUP[g]))].join(', ')})` : ''
    return { kind: 'feature-year', keys: match, makes: named, title: withMakes(`${names}${where} adoption by model year`, named) }
  }
  if (/content|overall|how many feature|richness/.test(q)) return { kind: 'content-year', makes: named }
  if (/adopt|trend|feature|growth|grow|common/.test(q)) return { kind: 'adoption' }
  if (named.length) return { kind: 'content-year', makes: named }
  return 'Couldn\'t match that. Try naming a feature (heated, ventilated, massage, lumbar…), "MSRP", or a make.'
}

type ModelPoint = { name: string; make: string; msrp: number; content: number; trims: number }
type LineSpec = { key: string; name: string; color: string; width?: number }

// The chosen graph, kept in memory while the app is open: switching tabs and coming back shows it again, while
// reopening or reloading the app starts over on feature adoption.
const remembered: { graph: Graph; adoptMode: 'growth' | 'common'; pick: string } = { graph: { kind: 'adoption' }, adoptMode: 'growth', pick: '' }

export default function TrendsPanel({ data, trendRows, scopeLabel = 'All trims' }: {
  /** Trims in the current filters: used for price vs. features. */
  data: Row[]
  /** Trims across every model year with the other filters applied: used for the year-by-year graphs. */
  trendRows: Row[]
  scopeLabel?: string
}) {
  const [graph, setGraph] = useState<Graph>(remembered.graph)
  const [adoptMode, setAdoptMode] = useState<'growth' | 'common'>(remembered.adoptMode)
  const [pick, setPick] = useState(remembered.pick)
  useEffect(() => { Object.assign(remembered, { graph, adoptMode, pick }) }, [graph, adoptMode, pick])
  const [menuOpen, setMenuOpen] = useState(false)
  const [request, setRequest] = useState('')
  const menuRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!menuOpen) return
    const close = (e: MouseEvent) => { if (!menuRef.current?.contains(e.target as Node)) { setMenuOpen(false); setRequest('') } }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [menuOpen])

  // Fill the visible screen below the page heading at first; the sections below are a scroll away
  const sectionRef = useRef<HTMLElement>(null)
  const [fillHeight, setFillHeight] = useState<number>()
  useEffect(() => {
    const el = sectionRef.current
    if (!el) return
    let scroller = el.parentElement
    while (scroller && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement
    const measure = () => {
      const box = scroller ?? document.documentElement
      const top = el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop
      setFillHeight(Math.max(460, box.clientHeight - top - 16))
    }
    measure()
    const observer = new ResizeObserver(measure)
    if (scroller) observer.observe(scroller)
    // Also re-measure when the panel itself appears (its tab was loaded in the background, hidden)
    observer.observe(el)
    window.addEventListener('resize', measure)
    return () => { observer.disconnect(); window.removeEventListener('resize', measure) }
  }, [])

  const years = useMemo(() => [...new Set(trendRows.map(yearOf).filter(Boolean))].sort(), [trendRows])
  const byYear = useMemo(() => years.map(y => trendRows.filter(r => yearOf(r) === y)), [years, trendRows])
  const keys = useMemo(() => [...new Set(trendRows.flatMap(r => Object.keys(r)))].filter(isSeatInsightKey).filter(key => trendRows.some(r => isAvailable(r, key))), [trendRows])
  const allMakes = useMemo(() => {
    const count = new Map<string, number>()
    trendRows.forEach(r => count.set(makeOf(r), (count.get(makeOf(r)) ?? 0) + 1))
    return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([make]) => make).filter(Boolean)
  }, [trendRows])
  const color = (make: string) => SERIES[Math.max(0, allMakes.indexOf(make)) % SERIES.length]
  const makesOr = (makes?: string[]) => makes?.length ? makes : allMakes.slice(0, 5)

  // ---- Year-by-year line graphs ----
  const lines = useMemo((): { series: LineSpec[]; points: Record<string, string | number | null>[]; unit: '%' | '$'; note: string } | null => {
    const build = (series: LineSpec[], value: (list: Row[], s: LineSpec) => number | null, unit: '%' | '$', note: string) => ({
      series, unit, note,
      points: years.map((y, i) => Object.fromEntries([['year', y], ...series.map(s => { const v = value(byYear[i], s); return [s.key, v == null ? null : Math.round(v)] })])),
    })
    if (graph.kind === 'adoption') {
      const ranked = keys.map(key => {
        const values = byYear.map(list => adoption(list, key))
        const known = values.filter((v): v is number => v != null)
        return { key, growth: known.length >= 2 ? known[known.length - 1] - known[0] : 0, latest: known[known.length - 1] ?? 0 }
      }).sort((a, b) => adoptMode === 'growth' ? b.growth - a.growth : b.latest - a.latest).slice(0, 6)
      return build(ranked.map((s, i) => ({ key: s.key, name: shortLabel(s.key), color: SERIES[i % SERIES.length] })), (list, s) => adoption(list, s.key), '%',
        'Share of trims offering each feature (standard or option). Rising lines are features becoming expected.')
    }
    if (graph.kind === 'msrp-year') {
      const makes = makesOr(graph.makes)
      return build([{ key: 'Market', name: 'Market', color: T.ink, width: 3 }, ...makes.map(m => ({ key: m, name: m, color: color(m) }))],
        (list, s) => avgMsrp(s.key === 'Market' ? list : list.filter(r => makeOf(r) === s.key)), '$', 'Average MSRP of the trims in each model year.')
    }
    if (graph.kind === 'content-year') {
      const makes = makesOr(graph.makes)
      return build([{ key: 'Market', name: 'Market', color: T.ink, width: 3 }, ...makes.map(m => ({ key: m, name: m, color: color(m) }))],
        (list, s) => content(s.key === 'Market' ? list : list.filter(r => makeOf(r) === s.key), keys), '%', 'Average share of the tracked seat features each trim offers.')
    }
    if (graph.kind === 'feature-year') {
      // One line per make when makes are named (the features averaged), otherwise one line per feature
      if (graph.makes?.length) return build(graph.makes.map(m => ({ key: m, name: m, color: color(m) })),
        (list, s) => mean(graph.keys.map(k => adoption(list.filter(r => makeOf(r) === s.key), k)).filter((v): v is number => v != null)), '%', 'Share of each make\'s trims offering the feature.')
      return build(graph.keys.slice(0, 8).map((k, i) => ({ key: k, name: shortLabel(k), color: SERIES[i % SERIES.length] })), (list, s) => adoption(list, s.key), '%', 'Share of trims offering the feature.')
    }
    return null
  }, [graph, adoptMode, years, byYear, keys, allMakes])

  // ---- Price vs. features (current filters, per model) ----
  const models = useMemo(() => {
    if (graph.kind !== 'msrp-features') return []
    const k = [...new Set(data.flatMap(r => Object.keys(r)))].filter(isSeatInsightKey).filter(key => data.some(r => isAvailable(r, key)))
    const groups = new Map<string, Row[]>()
    for (const r of data) groups.set(modelName(r), [...(groups.get(modelName(r)) ?? []), r])
    return [...groups.entries()].map(([name, list]): ModelPoint | null => {
      const msrp = avgMsrp(list), c = content(list, k)
      return msrp == null || c == null ? null : { name, make: makeOf(list[0]), msrp: Math.round(msrp), content: Math.round(c), trims: list.length }
    }).filter((m): m is ModelPoint => m != null)
  }, [graph, data])
  const selected = models.find(m => m.name === pick) ?? models.find(m => m.make === 'Honda') ?? models[0]
  const similar = useMemo(() => !selected ? [] : models
    .filter(m => m.name !== selected.name && Math.abs(m.content - selected.content) <= SIMILAR_PTS)
    .sort((a, b) => Math.abs(a.content - selected.content) - Math.abs(b.content - selected.content))
    .slice(0, 6), [models, selected])
  const scatterMakes = useMemo(() => [...new Set(models.map(m => m.make))], [models])

  const title = graph.kind === 'msrp-year' || graph.kind === 'content-year' ? withMakes(presetTitle(graph), graph.makes) : presetTitle(graph)

  function save() {
    if (graph.kind === 'msrp-features') {
      saveSlide({
        origin: 'Executive Overview',
        title: selected ? `Models with features like the ${selected.name}: price comparison` : title,
        subtitle: `${scopeLabel} · seat content within ${SIMILAR_PTS} pts`,
        table: {
          headers: ['Model', 'Seat content', 'Avg MSRP', `vs ${selected?.name ?? 'selected'}`],
          rows: (selected ? [selected, ...similar] : []).map(m => [m.name, `${m.content}%`, money(m.msrp), m === selected ? '–' : `${m.msrp >= selected!.msrp ? '+' : '−'}${money(Math.abs(m.msrp - selected!.msrp))}`]),
        },
      })
    } else if (lines) {
      saveSlide({
        origin: 'Executive Overview', title, subtitle: scopeLabel,
        chart: { type: 'line', unit: lines.unit === '%' ? '%' : undefined, labels: years, colors: lines.series.map(s => s.color),
          series: lines.series.map(s => ({ name: s.name, values: lines.points.map(p => Number(p[s.key] ?? 0)) })) },
      })
    }
  }

  useSlideTarget(sectionRef, save)

  // Graph picker: typed words narrow the presets; a description that names features or makes adds a custom graph
  const presetMatches = matchPresets(request)
  const described = request.trim() ? describeToGraph(request, keys, allMakes) : null
  const custom = described && typeof described !== 'string' && (described.kind === 'feature-year' || ('makes' in described && described.makes?.length)) ? described : null
  const customTitle = custom ? (custom.kind === 'feature-year' ? custom.title : withMakes(presetTitle(custom), 'makes' in custom ? custom.makes : undefined)) : ''
  const options: { graph: Graph; title: string; hint: string }[] = [...(custom ? [{ graph: custom, title: customTitle, hint: 'From your description' }] : []), ...presetMatches]
  function choose(next: Graph) {
    setGraph(next)
    setMenuOpen(false)
    setRequest('')
  }

  const lineValues = lines ? lines.points.flatMap(p => lines.series.map(s => p[s.key])).filter((v): v is number => typeof v === 'number') : []
  const lineDomain = lines ? tightDomain(lineValues, lines.unit) : [0, 100]
  const fmt = (v: number) => lines?.unit === '$' ? money(v) : `${v}%`

  return <section ref={sectionRef} className="trends-panel" style={{ height: fillHeight }}>
    <header className="trends-head">
      <div className="min-w-0">
        <h2 className="insights-section-title">Market Trends</h2>
        <p className="insights-section-subtitle">{title}</p>
      </div>

      {/* Change graph: opens into a search box; typing narrows the graphs, or describes a new one */}
      <div ref={menuRef} className="trends-picker">
        {!menuOpen
          ? <button type="button" className="trends-picker-button" onClick={() => setMenuOpen(true)}>
            <Search className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Change graph</span>
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          : <form className="trends-picker-search" onSubmit={e => { e.preventDefault(); if (options[0]) choose(options[0].graph) }}>
            <Search className="h-3.5 w-3.5" aria-hidden="true" />
            <input autoFocus value={request} onChange={e => setRequest(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') { setMenuOpen(false); setRequest('') } }}
              placeholder="Search graphs or describe one, e.g. heated seats for Honda" aria-label="Search or describe a graph" />
          </form>}
        {menuOpen && <div className="trends-menu" role="listbox">
          {options.map(o => <button key={o.title} type="button" role="option" aria-selected={o.graph.kind === graph.kind && o.title === title}
            className={o.graph.kind === graph.kind && o.title === title ? 'is-current' : undefined} onClick={() => choose(o.graph)}>
            <b>{o.hint === 'From your description' && <Sparkles className="h-3 w-3 inline mr-1" aria-hidden="true" />}{o.title}</b><span>{o.hint}</span>
          </button>)}
          {!options.length && <p className="trends-menu-empty">{typeof described === 'string' ? described : 'No graphs match.'}</p>}
        </div>}
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2">
        {graph.kind === 'adoption' && <div className="sheet-view-switch" role="group" aria-label="Which features">
          <button type="button" aria-pressed={adoptMode === 'growth'} onClick={() => setAdoptMode('growth')} title="Features whose share of trims rose the most from the first to the latest model year">Fastest growing</button>
          <button type="button" aria-pressed={adoptMode === 'common'} onClick={() => setAdoptMode('common')} title="Features on the largest share of trims in the latest model year">Most common</button>
        </div>}
      </div>
    </header>

    <div className="trends-body">
      {graph.kind === 'msrp-features' ? (models.length < 2
        ? <Empty>Needs at least two models with prices in these filters.</Empty>
        : <div className="trends-split">
          <div className="trends-chart">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart margin={{ top: 8, right: 16, bottom: 18, left: 4 }}>
                <CartesianGrid stroke={T.line} />
                <XAxis type="number" dataKey="content" name="Seat content" unit="%" domain={tightDomain(models.map(m => m.content), '%')} tick={{ fontSize: 11, fill: T.ink2 }}
                  label={{ value: 'Seat features offered', position: 'insideBottom', offset: -12, fontSize: 11, fill: T.ink2 }} />
                <YAxis type="number" dataKey="msrp" name="Avg MSRP" domain={tightDomain(models.map(m => m.msrp), '$')} tickFormatter={v => money(Number(v))} tick={{ fontSize: 11, fill: T.ink2 }} width={58} />
                <ZAxis type="number" dataKey="trims" range={[40, 200]} />
                <Tooltip cursor={{ strokeDasharray: '3 3' }} content={({ payload }) => {
                  const m = payload?.[0]?.payload as ModelPoint | undefined
                  return m ? <div className="rounded-md px-3 py-2 text-xs bg-white" style={{ border: `1px solid ${T.line}` }}>
                    <b>{m.name}</b><br />{money(m.msrp)} avg · {m.content}% of seat features · {m.trims} trim{m.trims === 1 ? '' : 's'}
                  </div> : null
                }} />
                {scatterMakes.map(make => <Scatter key={make} name={make} data={models.filter(m => m.make === make)} fill={color(make)}
                  fillOpacity={selected?.make === make ? 0.95 : 0.55} style={{ cursor: 'pointer' }}
                  onClick={point => { const m = point.payload as ModelPoint | undefined; if (m) setPick(m.name) }} />)}
                {selected && <Scatter name="Selected" data={[selected]} fill="none" stroke={T.ink} strokeWidth={2} />}
              </ScatterChart>
            </ResponsiveContainer>
          </div>
          <div>
            <label className="flex items-center gap-2 text-xs mb-3" style={{ color: T.ink2 }}>
              Model
              <select value={selected?.name ?? ''} onChange={e => setPick(e.target.value)} className="min-w-0 flex-1 rounded-md border px-2 py-1 text-xs bg-white" style={{ borderColor: T.line, color: T.ink }}>
                {[...models].sort((a, b) => a.name.localeCompare(b.name)).map(m => <option key={m.name} value={m.name}>{m.name}</option>)}
              </select>
            </label>
            {selected && <div className="rounded-lg px-3 py-2 mb-2" style={{ background: T.page }}>
              <div className="text-sm font-semibold" style={{ color: T.ink }}>{selected.name}</div>
              <div className="text-xs" style={{ color: T.ink2 }}>{money(selected.msrp)} avg · {selected.content}% of seat features</div>
            </div>}
            <p className="text-[11px] uppercase tracking-wider mb-1.5" style={{ color: T.ink2 }}>Similar features (±{SIMILAR_PTS} pts)</p>
            {!similar.length ? <p className="text-xs" style={{ color: T.muted }}>No other models this close in these filters.</p>
              : <ul className="space-y-1">
                {similar.map(m => {
                  const diff = m.msrp - (selected?.msrp ?? 0)
                  return <li key={m.name}>
                    <button type="button" onClick={() => setPick(m.name)} className="w-full flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs cursor-pointer hover:bg-slate-50" style={{ border: `1px solid ${T.line}` }}>
                      <span className="min-w-0">
                        <span className="block truncate font-medium" style={{ color: T.ink }}><i className="inline-block w-2 h-2 rounded-full mr-1.5" style={{ background: color(m.make) }} />{m.name}</span>
                        <span style={{ color: T.ink2 }}>{money(m.msrp)} · {m.content}%</span>
                      </span>
                      <b style={{ color: diff > 0 ? T.lose : diff < 0 ? T.win : T.ink2 }} title={diff > 0 ? 'Costs more for similar features' : 'Costs less for similar features'}>
                        {diff === 0 ? 'Same' : `${diff > 0 ? '+' : '−'}${money(Math.abs(diff))}`}
                      </b>
                    </button>
                  </li>
                })}
              </ul>}
          </div>
        </div>)
        : years.length < 2 ? <Empty>Trends need at least two model years. Collected so far: MY {years.join(', ') || 'none'}.</Empty>
          : !lines?.series.length ? <Empty>No data for this graph in these filters.</Empty>
            : <div className="trends-chart">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={lines.points} margin={{ top: 8, right: 16, bottom: 0, left: 4 }}>
                  <CartesianGrid stroke={T.line} vertical={false} />
                  <XAxis dataKey="year" tick={{ fontSize: 11, fill: T.ink2 }} />
                  <YAxis domain={lineDomain} tickFormatter={v => fmt(Number(v))} tick={{ fontSize: 11, fill: T.ink2 }} width={lines.unit === '$' ? 58 : 44} allowDataOverflow />
                  <Tooltip formatter={(v, name) => [fmt(Number(v)), String(name)]} />
                  <Legend wrapperStyle={{ fontSize: 11 }} iconType="circle" />
                  {lines.series.map(s => <Line key={s.key} dataKey={s.key} name={s.name} type="monotone" stroke={s.color} strokeWidth={s.width ?? 2} dot={{ r: 3 }} connectNulls />)}
                </LineChart>
              </ResponsiveContainer>
            </div>}
    </div>
  </section>
}

function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-lg py-8 px-6 text-center text-sm" style={{ background: T.page, color: T.ink2 }}>{children}</div>
}

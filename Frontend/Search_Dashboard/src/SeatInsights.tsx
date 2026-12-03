import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, LabelList, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { GROUPS, catOf, featureLabel, kindOf, fullLabel, groupOf, isFeatureKey, isSeatInsightKey, isUnofficial, modelName, rowKey, type Cat, type InsightPreset, type InsightScope, type Question, type Row, type TablePreset } from './features'

import { ArrowUpDown, BarChart3, FileText, MessageSquare, Presentation } from 'lucide-react'
import BenchmarkReport from './BenchmarkReport'
import TrendsPanel from './TrendsPanel'
import DatabaseGrowth, { GROWTH_BY_OPTIONS, GROWTH_RANGE_OPTIONS, buildGrowth, growthTakeaway, type GrowthBy, type GrowthRange } from './DatabaseGrowth'
import PriceTierAnalysis from './PriceTierAnalysis'
import { MultiFilter, MSRP_OPTIONS, ResetFilters, inMsrpBands, inYearPicks, pickLabel } from './filterControls'
import SheetHeader from './SheetHeader'
import { SaveSlideButton } from './SlidesPanel'
import { SlideTargetsContext, useSlideTarget, useSlideTargetsRoot } from './slideTargets'
import { saveSlide, snapshot, type Slide } from './slides'

// FCRI-summary-style seat benchmarking, modelled on the ID3 "FCRI Summary Presentation" deck.

// ---- Categories: the deck's PWR / MAN / NA and O / OPTION / NA vocabulary ----
const CAT_ORDER: Cat[] = ['PWR', 'Standard', 'PWR option', 'Option', 'MAN', 'NA', 'Not found']
const CAT_COLOR: Record<Cat, string> = {
  PWR: '#1f6fb2', Standard: '#2e8b57', 'PWR option': '#7b4fa8', Option: '#e0a526', MAN: '#c4572a', NA: '#d5d8d3', 'Not found': '#fde2e4',
}
const CAT_INK: Record<Cat, string> = { PWR: '#fff', Standard: '#fff', 'PWR option': '#fff', Option: '#2b2410', MAN: '#fff', NA: '#3d403c', 'Not found': '#b4233c' }
const CODE: Record<Cat, string> = { PWR: 'PWR', Standard: 'O', 'PWR option': 'PWR opt', Option: 'OPT', MAN: 'MAN', NA: '–', 'Not found': '?' }
// Feature level used for Win/Lose: power/standard beats option beats manual beats none.
const LEVEL: Record<Cat, number | null> = { PWR: 3, Standard: 3, 'PWR option': 2, Option: 2, MAN: 1, NA: 0, 'Not found': null }

// A feature is shown only where at least one trim has it; all "Not found" / NA means no data to show.
const hasData = (list: Row[], key: string) => list.some(r => !['NA', 'Not found'].includes(catOf(r, key)))

// ---- Theme (Honda red accents to match the Graphs workspace) ----
const T = { red: '#c0392b', win: '#1a7f3c', ink: '#1d211e', ink2: '#5b625c', muted: '#8b918b', line: '#e6e9e5', card: '#ffffff', page: '#f4f6f3' }
const SERIES = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#4a3aa7', '#e34948']
const SHAPES = ['circle', 'triangle', 'diamond', 'square', 'star', 'circle', 'triangle', 'diamond'] as const

const ROWS = [
  { id: 'fr', title: '1st row', groups: ['Driver seat', 'Passenger seat', 'Front row'] },
  { id: 'mid', title: '2nd row', groups: ['2nd row'] },
  { id: 'rr', title: '3rd row', groups: ['3rd row'] },
]
const SHORT_GROUP: Record<string, string> = { 'Driver seat': 'DR', 'Passenger seat': 'AS', 'Front row': 'FR', '2nd row': 'MID', '3rd row': 'RR' }
const shortLabel = (key: string) => `${SHORT_GROUP[groupOf(key)] ?? ''} ${featureLabel(key)}`.trim()
const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0)
const money = (n: number) => `$${Math.round(n / 1000)}k`
const titleCase = (s: string) => s.length > 3 && s === s.toUpperCase() ? s[0] + s.slice(1).toLowerCase() : s
const msrpOf = (r: Row) => Number(r.msrp) || 0
const SOURCE_LABEL: Record<string, string> = { excel: 'Excel', scraped: 'Scraped' }
/** Lighter shade of a '#rrggbb' colour (share 0..1 of the colour, rest white), for table cells on slides. */
const tint = (color: string, share: number) => '#' + [1, 3, 5].map(i => Math.round(255 - (255 - parseInt(color.slice(i, i + 2), 16)) * share).toString(16).padStart(2, '0')).join('')
/** Footnote for a slide when some of its values come only from third-party sites. */
function unofficialNote(list: Row[], keys: string[]) {
  const n = list.reduce((sum, r) => sum + keys.filter(k => isUnofficial(r, k)).length, 0)
  return n ? `${n} value${n === 1 ? '' : 's'} from third-party sites (unofficial)` : undefined
}

// ---- Small building blocks ----
type SlideDraft = Omit<Slide, 'id' | 'savedAt' | 'origin'>
// ---- Trim walk preview: combine duplicate trims -----------------------------------------------------------------
// The same trim often has two records for a year: one from the Excel file and one from a scrape. Combined, they make one
// column: the scraped record's values (newer), with any it didn't find (not found / ERR / UNKNOWN / empty) filled from the other.
// A preview only: the records themselves are not changed.
const isMissing = (row: Row, key: string) => {
  const v = row[key]
  if (v == null || String(v).trim() === '' || /^(err|unknown|null|n\/a|not found)$/i.test(String(v).trim())) return true
  return isFeatureKey(key) && kindOf(row, key) === 'err'
}
type MergedRow = Row & { __records?: number, __filled?: string[] }
function combineDuplicateTrims(rows: Row[]): MergedRow[] {
  const groups = new Map<string, Row[]>()
  for (const r of rows) {
    const key = `${String(r.trim ?? '').trim().toLowerCase()}|${String(r.my ?? '')}`
    groups.set(key, [...(groups.get(key) ?? []), r])
  }
  return [...groups.values()].map(group => {
    if (group.length === 1) return group[0]
    const ordered = [...group].sort((a, b) => Number(b.data_source === 'scraped') - Number(a.data_source === 'scraped'))
    const merged: MergedRow = { ...ordered[0], __records: group.length, __filled: [] }
    for (const key of new Set(group.flatMap(r => Object.keys(r)))) {
      if (!isMissing(merged, key)) continue
      const other = ordered.slice(1).find(r => !isMissing(r, key))
      if (other) { merged[key] = other[key]; merged.__filled!.push(key) }
    }
    return merged
  })
}

// Trim walk: its sort orders, the "Trim" button that picks one, and the light gray of the year above each trim name
type WalkSort = 'msrp' | 'year' | 'name'
const WALK_SORTS: { id: WalkSort, label: string, phrase: string }[] = [
  { id: 'msrp', label: 'MSRP', phrase: 'by MSRP' },
  { id: 'year', label: 'Year', phrase: 'by model year' },
  { id: 'name', label: 'A–Z', phrase: 'A–Z by trim' },
]
const WALK_YEAR_INK = '#b4bab4'

function WalkSortButton({ value, onChange }: { value: WalkSort, onChange: (next: WalkSort) => void }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', escape) }
  }, [open])
  const current = WALK_SORTS.find(s => s.id === value)!
  return <div ref={ref} className="relative inline-block">
    <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} aria-haspopup="listbox" title="Reorder the trims"
      className="walk-sort-button">
      Trim <ArrowUpDown className="h-3 w-3" aria-hidden="true" /> <span className="walk-sort-current">{current.label}</span>
    </button>
    {open && <div className="walk-sort-menu" role="listbox" aria-label="Order trims by">
      {WALK_SORTS.map(s => <button key={s.id} type="button" role="option" aria-selected={s.id === value}
        className={s.id === value ? 'is-current' : ''} onClick={() => { onChange(s.id); setOpen(false) }}>{s.label}</button>)}
    </div>}
  </div>
}

/** Width of the trim walk's frozen feature-name column; the year labels above the trims stick just to its right. */
const WALK_LABEL_W = 160
/** Width of every trim column in the trim walk, so the trims are spread evenly. */
const WALK_COL_W = 104

function Section({ title, takeaway, children, right, save, tour }: { tour?: string, title: string, takeaway?: ReactNode, children: ReactNode, right?: ReactNode, save?: (body: HTMLElement) => SlideDraft | Promise<SlideDraft> }) {
  const body = useRef<HTMLDivElement>(null)
  const sectionRef = useRef<HTMLElement>(null)
  // Saved from the heading's Save to slides button when this section fills most of the screen
  useSlideTarget(sectionRef, save ? async () => saveSlide({ ...await save(body.current!), origin: 'Executive Overview' }) : undefined)
  return <section ref={sectionRef} className="rounded-xl mb-6" style={{ background: T.card, border: `1px solid ${T.line}`, boxShadow: '0 4px 20px rgba(28,36,30,0.05)' }}>
    <header data-tour={tour} className="flex flex-wrap items-start justify-between gap-3 px-6 pt-5 pb-3">
      <div className="min-w-0">
        <h2 className="insights-section-title">{title}</h2>
        {takeaway && <p className="insights-section-subtitle max-w-3xl">{takeaway}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {right}
      </div>
    </header>
    <div ref={body} className="px-6 pb-6">{children}</div>
  </section>
}

function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-lg py-10 px-6 text-center text-sm" style={{ background: T.page, color: T.ink2 }}>{children}</div>
}

function Legend({ cats }: { cats: Cat[] }) {
  return <div className="flex flex-wrap gap-4 text-xs" style={{ color: T.ink2 }}>
    {[...new Set(cats.map(c => CAT_COLOR[c]))].map(color => { const same = cats.filter(c => CAT_COLOR[c] === color); return <span key={color} className="flex items-center gap-1.5">
      <span className="inline-block w-3 h-3 rounded-sm" style={{ background: color, border: same[0] === 'Not found' ? '1px dashed #d9667a' : undefined }} />{same.join(' / ')}
    </span> })}
  </div>
}

function Select({ label, value, onChange, options }: { label: string, value: string, onChange: (v: string) => void, options: { value: string, label: string }[] }) {
  return <label className="flex items-center gap-2 text-xs" style={{ color: T.ink2, fontFamily: 'var(--font-mono)' }}>
    {label}
    <select value={value} onChange={e => onChange(e.target.value)} className="rounded-md border px-2.5 py-1.5 text-sm bg-white" style={{ borderColor: '#dfe4de', color: T.ink, fontFamily: 'var(--font-sans)' }}>
      {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  </label>
}

// Dropdown checklist; an empty selection means "all".
function MultiSelect({ label, options, value, onChange, allLabel = 'All' }: { label: string, options: string[], value: string[], onChange: (v: string[]) => void, allLabel?: string }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])
  const chosen = value.filter(v => options.includes(v))
  const summary = !chosen.length ? allLabel : chosen.length === 1 ? chosen[0] : `${chosen.length} selected`
  return <div ref={ref} className="relative flex items-center gap-2 text-xs" style={{ color: T.ink2, fontFamily: 'var(--font-mono)' }}>
    {label}
    <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} disabled={!options.length}
      className="rounded-md border px-2.5 py-1.5 text-sm bg-white text-left max-w-[180px] truncate cursor-pointer disabled:opacity-50"
      style={{ borderColor: chosen.length ? T.red : '#dfe4de', color: T.ink, fontFamily: 'var(--font-sans)' }}>{summary} ▾</button>
    {open && <div className="absolute left-0 top-full mt-1 z-50 w-64 max-h-72 overflow-auto rounded-lg bg-white p-2 shadow-lg" style={{ border: `1px solid ${T.line}`, fontFamily: 'var(--font-sans)' }}>
      <div className="flex justify-between px-1 pb-1 mb-1 text-xs" style={{ borderBottom: `1px solid ${T.line}` }}>
        <button type="button" className="cursor-pointer" style={{ color: T.red }} onClick={() => onChange(options)}>Select all</button>
        <button type="button" className="cursor-pointer" style={{ color: T.ink2 }} onClick={() => onChange([])}>Clear</button>
      </div>
      {options.map(o => <label key={o} className="flex items-center gap-2 px-1 py-1 text-sm rounded hover:bg-neutral-50 cursor-pointer" style={{ color: T.ink }}>
        <input type="checkbox" checked={chosen.includes(o)} onChange={() => onChange(chosen.includes(o) ? chosen.filter(v => v !== o) : [...chosen, o])} />{o}
      </label>)}
    </div>}
  </div>
}

function Chip({ cat, text }: { cat: Cat, text?: string }) {
  return <span title={cat} className="inline-block rounded px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap"
    style={{ background: CAT_COLOR[cat], color: CAT_INK[cat], border: cat === 'Not found' ? '1px dashed #d9667a' : undefined, fontFamily: 'var(--font-mono)' }}>{text ?? CODE[cat]}</span>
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

// ---- Page ----
// Which sections answer each home-page question, in the order shown. No question = the Executive Overview, which
// leaves out Win / Lose and MSRP range (asked for through the compare and feature questions; the Overview's price
// table covers entry prices).
const QUESTION_SECTIONS: Record<Question, string[]> = { feature: ['pen', 'price'], compare: ['eval', 'walk'], overview: ['thermal', 'split'] }
const ALL_SECTIONS = ['walk', 'growth', 'thermal', 'split', 'pen']

type Props = {
  scope?: InsightScope | null, onClearScope?: () => void, onBackToTable?: () => void,
  preset?: InsightPreset, onAsk?: () => void, onOpenTable?: (preset: TablePreset) => void,
  /** The side bar's global filters: when set, the page's Make and Year filters follow them. */
  globalMaker?: string, globalYear?: string,
}

export default function SeatInsights({ scope, onClearScope, onBackToTable, preset = {}, onAsk, onOpenTable, globalMaker = '', globalYear = '' }: Props = {}) {
  const [question, setQuestion] = useState<Question | undefined>(preset.q)
  const [allRows, setRows] = useState<Row[]>([])
  // A table from the builder limits the page to its trims and its seat columns.
  const rows = useMemo(() => { if (!scope) return allRows; const keys = new Set(scope.rowKeys); return allRows.filter(r => keys.has(rowKey(r))) }, [allRows, scope])
  const scopeFeatures = useMemo(() => scope?.columns.filter(isSeatInsightKey) ?? [], [scope])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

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

  // Page filters (top bar): narrow the data every section below works from. Each list cascades from the ones before it.
  // Page filters, the same set and order as the Database's (each empty = all): Make, Model, MSRP, Year, Segment, Powertrain
  const [yearPick, setYearPick] = useState<string[]>(() => { const y = globalYear || preset.year; return y ? [y] : [] })
  const [segmentPick, setSegmentPick] = useState<string[]>(preset.segment ? [preset.segment] : [])
  const [makes, setMakes] = useState<string[]>(globalMaker ? [titleCase(globalMaker)] : [])
  const [modelPick, setModelPick] = useState<string[]>([])
  const [pts, setPts] = useState<string[]>([])
  const [msrpBands, setMsrpBands] = useState<string[]>([])
  const asOptions = (values: string[]) => values.map(value => ({ value, label: value }))
  const uniq = (list: Row[], f: (r: Row) => string) => [...new Set(list.map(f).filter(v => v && v !== 'null' && v !== 'undefined'))].sort()
  const makeOf = (r: Row) => titleCase(String(r.maker ?? ''))
  const years = useMemo(() => uniq(rows, r => String(r.my ?? '')).reverse(), [rows])
  const segments = useMemo(() => uniq(rows, r => String(r.class ?? '')), [rows])
  const sources = useMemo(() => uniq(rows, r => String(r.data_source ?? '')), [rows])
  const scoped = useMemo(() => rows.filter(r => inYearPicks(yearPick, r.my) && (!segmentPick.length || segmentPick.includes(String(r.class)))), [rows, yearPick, segmentPick])
  const makeOptions = useMemo(() => uniq(scoped, makeOf), [scoped])
  const byMake = useMemo(() => scoped.filter(r => !makes.length || makes.includes(makeOf(r))), [scoped, makes])
  const modelOptions = useMemo(() => uniq(byMake, modelName), [byMake])
  const byModel = useMemo(() => byMake.filter(r => !modelPick.length || modelPick.includes(modelName(r))), [byMake, modelPick])
  const ptOptions = useMemo(() => uniq(byModel, r => String(r.pt ?? '')), [byModel])
  const data = useMemo(() => byModel.filter(r => (!pts.length || pts.includes(String(r.pt ?? ''))) &&
    inMsrpBands(msrpBands, msrpOf(r))), [byModel, pts, msrpBands])
  const models = useMemo(() => [...new Set(data.map(modelName))].sort(), [data])
  // Every model year with the other filters applied, for the adoption trend chart
  const slideTargets = useSlideTargetsRoot()
  const pageRef = useRef<HTMLDivElement>(null)
  const trendRows = useMemo(() => rows.filter(r => (!segmentPick.length || segmentPick.includes(String(r.class))) &&
    (!makes.length || makes.includes(makeOf(r))) && (!modelPick.length || modelPick.includes(modelName(r))) && (!pts.length || pts.includes(String(r.pt ?? ''))) &&
    inMsrpBands(msrpBands, msrpOf(r))), [rows, segmentPick, makes, modelPick, pts, msrpBands])
  const filtersOn = Boolean(yearPick.length || segmentPick.length || makes.length || modelPick.length || pts.length || msrpBands.length)
  const resetFilters = () => { setYearPick([]); setSegmentPick([]); setMakes([]); setModelPick([]); setPts([]); setMsrpBands([]) }
  // The page filters in words, for the Benchmark Report's notes
  const filterText = [
    makes.length && `Make: ${makes.join(', ')}`, modelPick.length && `Model: ${modelPick.join(', ')}`,
    msrpBands.length && `MSRP: ${msrpBands.map(v => pickLabel('msrp', v)).join(', ')}`, yearPick.length && `Year: ${yearPick.map(v => pickLabel('year', v)).join(', ')}`,
    segmentPick.length && `Segment: ${segmentPick.join(', ')}`, pts.length && `Powertrain: ${pts.join(', ')}`,
  ].filter(Boolean).join('; ')
  const [reportOpen, setReportOpen] = useState(false)
  // How the page's year and segment filters read in titles and captions
  const year = yearPick.map(value => pickLabel('year', value)).join(', ')
  const segment = segmentPick.join(', ')
  // Follow the global filters when they change (the page's own filters can still be changed afterwards)
  useEffect(() => {
    setMakes(globalMaker ? [titleCase(globalMaker)] : [])
    { const y = globalYear || preset.year; setYearPick(y ? [y] : []) }
  }, [globalMaker, globalYear])

  // Per-section refinement on top of the page filters: limit a single graph to some of the models.
  const [refine, setRefine] = useState<Record<string, string[]>>({})
  const refined = (section: string) => {
    const pick = (refine[section] ?? []).filter(m => models.includes(m))
    return pick.length ? data.filter(r => pick.includes(modelName(r))) : data
  }
  const refinePicker = (section: string, label = 'Models') => <MultiSelect label={label} options={models} value={refine[section] ?? []} onChange={v => setRefine(cur => ({ ...cur, [section]: v }))} allLabel="All in filter" />
  const thermalData = useMemo(() => refined('thermal'), [data, refine])
  const donutData = useMemo(() => refined('donut'), [data, refine])
  const penData = useMemo(() => refined('pen'), [data, refine])
  const priceData = useMemo(() => refined('price'), [data, refine])

  const featureKeys = useMemo(() => [...new Set(rows.flatMap(r => Object.keys(r).filter(isFeatureKey)))]
    .filter(k => isSeatInsightKey(k) && (!scope || scopeFeatures.includes(k))), [rows, scope, scopeFeatures])
  const knownFeatures = useMemo(() => featureKeys.filter(k => hasData(data, k)), [featureKeys, data])

  // Section controls
  const [donutRow, setDonutRow] = useState('fr')
  const [focusFeature, setFocusFeature] = useState(preset.feature ?? '')
  const [groupBy, setGroupBy] = useState<'class' | 'maker' | 'model' | 'data_source'>('model')
  // The model picked for the trim walk and the Win / Lose target ('' = the default). What shows is that pick while
  // the filters include it, else a stand-in; the pick itself is kept, so clearing a filter (back to All) brings it back.
  const [matrixPick, setMatrixModel] = useState(preset.target ?? '')
  const [targetPick, setTarget] = useState(preset.target ?? '')
  const [evalRow, setEvalRow] = useState('fr')
  // Database growth: trims added per week, split by a category; the starting Excel import is hidden by default
  const [growthBy, setGrowthBy] = useState<GrowthBy>('maker')
  const [growthRange, setGrowthRange] = useState<GrowthRange>('last-90')
  const [growthImport, setGrowthImport] = useState(false)
  const growth = useMemo(() => buildGrowth(data, growthBy, growthRange, growthImport), [data, growthBy, growthRange, growthImport])

  useEffect(() => { if (knownFeatures.length && !knownFeatures.includes(focusFeature)) setFocusFeature(knownFeatures.find(k => k.startsWith('mid_')) ?? knownFeatures[0]) }, [knownFeatures, focusFeature])
  // Default model for the trim walk and Win / Lose sections: the Honda Pilot when the filters include it
  const pilot = models.find(m => /^honda\s+pilot$/i.test(m))
  const matrixModel = models.includes(matrixPick) ? matrixPick : (pilot ?? models[0] ?? '')
  const target = models.includes(targetPick) ? targetPick : (pilot ?? models.find(m => /^(honda|acura)/i.test(m)) ?? models[0] ?? '')
  useEffect(() => { if (question === 'compare' && targetPick) setMatrixModel(targetPick) }, [question, targetPick])

  // 1. Thermal comfort by row (deck slide 5)
  const thermal = useMemo(() => ['fr_heat', 'fr_avs', 'mid_heat', 'mid_avs', 'rr_heat', 'rr_avs'].filter(k => featureKeys.includes(k) && hasData(thermalData, k)).map(key => {
    const point: Record<string, string | number> = { name: shortLabel(key).replace('Heated', 'Heat').replace('Ventilated', 'AVS') }
    const counts = { Standard: 0, Option: 0, NA: 0, 'Not found': 0 }
    thermalData.forEach(r => { const c = catOf(r, key); counts[c === 'PWR' || c === 'MAN' ? 'Standard' : c === 'PWR option' ? 'Option' : c]++ })
    for (const [c, n] of Object.entries(counts)) point[c] = pct(n, thermalData.length)
    return point
  }), [featureKeys, thermalData])
  const expected = thermal.filter(p => Number(p.Standard) + Number(p.Option) >= 60).map(p => String(p.name))
  const lacking = thermal.filter(p => Number(p.Standard) + Number(p.Option) < 60 && Number(p['Not found']) < 100).map(p => `${p.name} ${Number(p.Standard) + Number(p.Option)}%`)

  // 2. Feature split donuts (deck slides 3–4)
  const donuts = useMemo(() => {
    const groups = ROWS.find(r => r.id === donutRow)!.groups
    return featureKeys.filter(k => groups.includes(groupOf(k)) && hasData(donutData, k)).map(key => {
      const counts = new Map<Cat, number>()
      donutData.forEach(r => { const c = catOf(r, key); counts.set(c, (counts.get(c) ?? 0) + 1) })
      return { key, slices: CAT_ORDER.filter(c => counts.has(c)).map(c => ({ name: c, value: counts.get(c)! })) }
    })
  }, [featureKeys, donutData, donutRow])
  const donutsKnown = donuts

  // 3. Application count by group (deck slide 4)
  const penetration = useMemo(() => {
    if (!focusFeature) return null
    const groupOfRow = (r: Row) => groupBy === 'model' ? modelName(r) : groupBy === 'maker' ? titleCase(String(r.maker ?? ''))
      : groupBy === 'data_source' ? SOURCE_LABEL[String(r.data_source)] ?? String(r.data_source ?? 'Unknown') : String(r.class && r.class !== 'null' ? r.class : 'Unclassified')
    const cols = [...new Set(penData.map(groupOfRow))].sort()
    const cats = CAT_ORDER.filter(c => penData.some(r => catOf(r, focusFeature) === c))
    const cell = (c: Cat, g: string | null) => {
      const pool = g == null ? penData : penData.filter(r => groupOfRow(r) === g)
      const n = pool.filter(r => catOf(r, focusFeature) === c).length
      return { n, p: pct(n, pool.length) }
    }
    return { cols, cats, cell }
  }, [focusFeature, penData, groupBy])

  // 4. MSRP range: where the feature starts (deck slide 6)
  const priceRanges = useMemo(() => {
    if (!focusFeature) return []
    return [...new Set(priceData.map(modelName))].sort().map(m => {
      const trims = priceData.filter(r => modelName(r) === m && msrpOf(r) > 0)
      const withF = trims.filter(r => !['NA', 'Not found'].includes(catOf(r, focusFeature)))
      const prices = trims.map(msrpOf), fp = withF.map(msrpOf)
      return { model: m, min: Math.min(...prices), max: Math.max(...prices), fMin: fp.length ? Math.min(...fp) : null, fMax: fp.length ? Math.max(...fp) : null, n: withF.length, total: trims.length }
    }).filter(r => r.total > 0).sort((a, b) => (a.fMin ?? Infinity) - (b.fMin ?? Infinity))
  }, [focusFeature, priceData])
  const entry = priceRanges.find(p => p.fMin != null)

  // 5. Trim walk (deck slides 17–21)
  // The trim walk's columns, in the order picked with its "Trim" button: by MSRP (cheapest first, the default),
  // by model year (newest first, then by MSRP), or A–Z by trim name (then newest year first)
  const [walkSort, setWalkSort] = useState<WalkSort>('msrp')
  const [walkCombine, setWalkCombine] = useState(false)
  const matrixTrims = useMemo((): MergedRow[] => {
    const year = (r: Row) => Number(r.my ?? 0)
    const name = (r: Row) => String(r.trim ?? '')
    const trims = data.filter(r => modelName(r) === matrixModel)
    return (walkCombine ? combineDuplicateTrims(trims) : trims).sort((a, b) =>
      walkSort === 'year' ? year(b) - year(a) || msrpOf(a) - msrpOf(b)
        : walkSort === 'name' ? name(a).localeCompare(name(b), undefined, { sensitivity: 'base' }) || year(b) - year(a) || msrpOf(a) - msrpOf(b)
          : msrpOf(a) - msrpOf(b) || year(b) - year(a))
  }, [data, matrixModel, walkSort, walkCombine])
  const walkOrder = WALK_SORTS.find(s => s.id === walkSort)!.phrase

  // 6. Win / Lose eval vs competitors (deck slides 13–36)
  const evalData = useMemo(() => {
    const picked = (refine.eval ?? []).filter(m => models.includes(m))
    const comps = (picked.length ? picked : models).filter(m => m !== target).slice(0, SERIES.length)
    if (!target || !comps.length) return null
    const best = (m: string, key: string) => {
      const lv = data.filter(r => modelName(r) === m).map(r => LEVEL[catOf(r, key)]).filter((v): v is number => v != null)
      return lv.length ? Math.max(...lv) : null
    }
    const groups = ROWS.find(r => r.id === evalRow)!.groups
    const pool = data.filter(r => [target, ...comps].includes(modelName(r)))
    const items = featureKeys.filter(k => groups.includes(groupOf(k)) && hasData(pool, k)).map(key => {
      const mine = best(target, key)
      const scores = comps.map(c => { const theirs = best(c, key); return mine == null || theirs == null ? null : Math.max(-2, Math.min(2, theirs - mine)) })
      const known = scores.filter((s): s is number => s != null)
      const wl = !known.length ? '' : known.some(s => s > 0) ? 'L' : known.some(s => s < 0) ? 'W' : '-'
      return { key, scores, wl }
    }).filter(i => i.scores.some(s => s != null))
    return { comps, items }
  }, [models, target, data, featureKeys, evalRow, refine])

  // ---- Question mode: headline answer, visible sections, and the hand-off to the table builder ----
  const visible = question ? QUESTION_SECTIONS[question] : ALL_SECTIONS
  const show = (id: string) => visible.includes(id)
  const scopeText = [segment || 'All segments', year].filter(Boolean).join(' · ')
  const focusTrims = focusFeature ? data.filter(r => !['NA', 'Not found'].includes(catOf(r, focusFeature))) : []
  const focusModels = [...new Set(focusTrims.map(modelName))].sort()
  const missingModels = models.filter(m => !focusModels.includes(m))
  const questionTitle = question === 'feature' ? `Who offers ${focusFeature ? fullLabel(focusFeature) : 'this feature'}?`
    : question === 'compare' ? `How does the ${target || 'model'} compare?`
      : question === 'overview' ? `${segment || 'All segments'} seat overview` : 'Seat Benchmark Summary'
  const answer: ReactNode = question === 'feature' ? (focusFeature ? <>
      <b>{focusModels.length} of {models.length} models</b> ({focusTrims.length} of {data.length} trims) offer {fullLabel(focusFeature)} in {scopeText}.
      {entry ? <> It starts at <b>{money(entry.fMin!)}</b> on the {entry.model}.</> : null}
      {focusModels.length > 0 && focusModels.length <= 6 ? <> Offered on: {focusModels.join(', ')}.</> : null}
      {missingModels.length > 0 && missingModels.length <= 6 ? <> Not offered or not found: {missingModels.join(', ')}.</> : null}
    </> : 'No seat feature has data for this selection yet.')
    : question === 'compare' ? (evalData?.items.length ? (() => {
      const w = evalData.items.filter(i => i.wl === 'W').length, l = evalData.items.filter(i => i.wl === 'L').length
      return <>Against {evalData.comps.length} competitor{evalData.comps.length === 1 ? '' : 's'} in {scopeText}, the <b>{target}</b> wins on <b>{w}</b> and loses on <b>{l}</b> of {evalData.items.length} {ROWS.find(r => r.id === evalRow)!.title} seat functions.</>
    })() : <>Not enough data to compare the {target || 'model'} yet. Pick a segment with more models.</>)
      : question === 'overview' ? <>{scopeText}: <b>{models.length} models</b>, {data.length} trims.{expected.length ? <> Expected on most trims: <b>{expected.join(', ')}</b>.</> : null}{lacking.length ? <> Less common: {lacking.join(' · ')}.</> : null}</>
        : null
  function openTable() {
    const keys = question === 'feature' && focusFeature ? [focusFeature]
      : question === 'compare' ? featureKeys.filter(k => ROWS.find(r => r.id === evalRow)!.groups.includes(groupOf(k)) && hasData(data, k))
        : question === 'overview' ? ['fr_heat', 'fr_avs', 'mid_heat', 'mid_avs', 'rr_heat', 'rr_avs'].filter(k => hasData(data, k))
          : knownFeatures
    onOpenTable?.({
      title: question === 'compare' ? `${target} vs competitors` : question === 'feature' && focusFeature ? fullLabel(focusFeature) : segment || 'Executive Overview',
      filters: { maker: [...new Set(data.map(r => String(r.maker ?? '')))], model: [...new Set(data.map(r => String(r.model ?? '')))], ...(yearPick.length ? { my: yearPick } : {}) },
      columns: ['maker', 'model', 'my', 'trim', 'pt', 'msrp', ...keys],
    })
  }

  if (loading) return <p className="text-center py-24 text-sm" style={{ color: T.ink2 }}>Loading seat data…</p>
  if (error) return <p className="text-center py-24 text-sm" style={{ color: T.red }}>Could not load data: {error}</p>
  if (!allRows.length) return <p className="text-center py-24 text-sm" style={{ color: T.ink2 }}>No vehicles in the database yet.</p>
  if (scope && !rows.length) return <div className="text-center py-24 text-sm" style={{ color: T.ink2 }}>None of the trims from “{scope.title}” are in the database any more.
    <div className="mt-3"><button type="button" className="underline cursor-pointer" style={{ color: T.red }} onClick={onClearScope}>Show all data</button></div></div>

  const featureOptions = knownFeatures.map(k => ({ value: k, label: fullLabel(k) }))
  const rowOptions = ROWS.map(r => ({ value: r.id, label: r.title }))
  const focusName = focusFeature ? fullLabel(focusFeature) : 'Feature'

  // ---- Saving a section as a slide: a snapshot of what it shows now ----
  const context = (list: Row[]) => `${scopeText} · ${new Set(list.map(modelName)).size} models, ${list.length} trims`
  const THERMAL_CATS: Cat[] = ['Standard', 'Option', 'NA', 'Not found']
  const saveThermal = (): SlideDraft => ({
    title: 'Seat thermal comfort by row', subtitle: context(thermalData),
    chart: { type: 'bar', stacked: true, unit: '%', labels: thermal.map(p => String(p.name)), colors: THERMAL_CATS.map(c => CAT_COLOR[c]),
      series: THERMAL_CATS.map(c => ({ name: c, values: thermal.map(p => Number(p[c])) })) },
    note: unofficialNote(thermalData, ['fr_heat', 'fr_avs', 'mid_heat', 'mid_avs', 'rr_heat', 'rr_avs']),
  })
  const saveSplit = async (body: HTMLElement): Promise<SlideDraft> => ({
    title: `Feature application split: ${ROWS.find(r => r.id === donutRow)!.title}`, subtitle: context(donutData),
    image: await snapshot(body), note: unofficialNote(donutData, donuts.map(d => d.key)),
  })
  const savePen = (): SlideDraft => {
    const pen = penetration!
    const groups = [...pen.cols, ...(pen.cols.length > 1 ? [null] : [])]
    return {
      title: `${focusName}: application count`, subtitle: `${context(penData)} · by ${groupBy === 'class' ? 'segment' : groupBy === 'maker' ? 'make' : groupBy === 'data_source' ? 'source' : 'model'}`,
      table: {
        headers: [focusName, ...pen.cols, ...(pen.cols.length > 1 ? ['All'] : [])],
        rows: pen.cats.map(c => [c, ...groups.map(g => { const { n, p } = pen.cell(c, g); return n ? `${n} (${p}%)` : '–' })]),
        fills: pen.cats.map(c => [tint(CAT_COLOR[c], 0.45), ...groups.map(g => { const { n, p } = pen.cell(c, g); return n ? tint(CAT_COLOR[c], 0.08 + p * 0.003) : null })]),
      },
      note: unofficialNote(penData, [focusFeature]),
    }
  }
  const savePrice = async (body: HTMLElement): Promise<SlideDraft> => ({
    title: `${focusName}: MSRP range`, subtitle: context(priceData), image: await snapshot(body), note: unofficialNote(priceData, [focusFeature, 'msrp']),
  })
  const saveWalk = (): SlideDraft => {
    const rows: string[][] = [], fills: (string | null)[][] = []
    const keys = GROUPS.filter(g => g.title !== 'Vehicle').flatMap(g => featureKeys.filter(k => groupOf(k) === g.title && hasData(matrixTrims, k)))
    for (const k of keys) {
      rows.push([fullLabel(k), ...matrixTrims.map(t => CODE[catOf(t, k)])])
      fills.push([null, ...matrixTrims.map(t => tint(CAT_COLOR[catOf(t, k)], 0.4))])
    }
    rows.push(['Seat material', ...matrixTrims.map(t => String(t.trim_matl ?? '–'))])
    fills.push(matrixTrims.map(() => null).concat([null]))
    return {
      title: `${matrixModel}: trim walk`, subtitle: `${matrixTrims.length} trims ordered ${walkOrder} · PWR power · O standard · OPT option · MAN manual · – not available · ? not found`,
      table: { headers: ['Feature', ...matrixTrims.map(t => `${t.trim ?? ''}${t.my ? ` MY${t.my}` : ''}${msrpOf(t) ? ` ($${msrpOf(t).toLocaleString()})` : ''}`)], rows, fills },
      note: unofficialNote(matrixTrims, keys),
    }
  }
  const saveEval = async (body: HTMLElement): Promise<SlideDraft> => ({
    title: `${target} vs. competitors: Win / Lose (${ROWS.find(r => r.id === evalRow)!.title})`,
    subtitle: `Competitors: ${evalData?.comps.join(', ')} · ${scopeText}`, image: await snapshot(body),
    note: unofficialNote(data.filter(r => [target, ...(evalData?.comps ?? [])].includes(modelName(r))), evalData?.items.map(i => i.key) ?? []),
  })

  return <SlideTargetsContext.Provider value={slideTargets}>
  <div ref={pageRef} className="page-sheet" style={{ background: '#f8fafc', minHeight: '100%' }}>
    {/* Heading: same layout as the Wins and Losses and Database headings */}
    <SheetHeader
      leading={{ icon: <BarChart3 className="h-4 w-4" aria-hidden="true" />, label: 'Executive Overview', tone: 'brand' }}
      title={question ? questionTitle : 'Executive Overview'}
      subtitle={`${data.length} of ${rows.length} trims · ${models.length} model${models.length === 1 ? '' : 's'}`}
      actions={<>
        {onAsk && <button type="button" className="sheet-action" onClick={onAsk}>
          <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Ask</span>
        </button>}
        <button type="button" className="sheet-action" data-tour="insights-report" onClick={() => setReportOpen(true)} disabled={!data.length} title="Build a PDF report for one vehicle against its competitors">
          <FileText className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Report</span>
        </button>
        {/* Saves the graph that fills most of the screen */}
        <SaveSlideButton className="sheet-action" style={{}} icon={<Presentation className="h-3.5 w-3.5" aria-hidden="true" />}
          onSave={() => slideTargets.saveFocused(pageRef.current?.querySelector('.sheet-header')?.getBoundingClientRect().bottom ?? 0)} />
      </>}
      // Page filters: every chart below uses them. Same controls, style, order and place as the Database's filters:
      // their own full-width bar under the title and actions
      below={<div className="database-filter-row" aria-label="Page filters">
        <span className="database-filter-heading">Filters</span>
        <MultiFilter label="Make" options={asOptions(makeOptions)} selected={makes} onChange={setMakes} />
        <MultiFilter label="Model" options={asOptions(modelOptions)} selected={modelPick} onChange={setModelPick} />
        <MultiFilter label="MSRP" options={MSRP_OPTIONS} selected={msrpBands} onChange={setMsrpBands} range="msrp" />
        <MultiFilter label="Year" options={asOptions(years)} selected={yearPick} onChange={setYearPick} range="year" />
        <MultiFilter label="Segment" options={asOptions(segments)} selected={segmentPick} onChange={setSegmentPick} />
        <MultiFilter label="Powertrain" options={asOptions(ptOptions)} selected={pts} onChange={setPts} />
        <ResetFilters onClick={resetFilters} disabled={!filtersOn} title="Reset filters: show every make, model, price, year, segment and powertrain" />
      </div>}
    />
    {reportOpen && <BenchmarkReport rows={data} defaultTarget={target} filterText={filterText} onClose={() => setReportOpen(false)} />}
    <main className="max-w-[1600px] mx-auto px-4 pt-4 pb-12">

      {scope && <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl px-5 py-3 text-sm" style={{ background: '#fff3f1', border: '1px solid #f0cbc4', color: T.ink }} role="status">
        <span>Insights for your table <b>“{scope.title}”</b>: {rows.length} trim{rows.length === 1 ? '' : 's'}{`, ${featureKeys.length} seat feature${featureKeys.length === 1 ? '' : 's'}`}.</span>
        <span className="ml-auto flex gap-3">
          {onBackToTable && <button type="button" className="underline cursor-pointer" style={{ color: T.red }} onClick={onBackToTable}>← Back to table</button>}
          <button type="button" className="underline cursor-pointer" style={{ color: T.ink2 }} onClick={onClearScope}>Show all data</button>
        </span>
      </div>}

      {!data.length ? <Empty>No trims match these filters. <button type="button" className="underline cursor-pointer" style={{ color: T.red }} onClick={resetFilters}>Reset filters</button></Empty> : <>

      {question && answer && <div className="rounded-xl mb-6 px-6 py-5" style={{ background: T.card, border: `1px solid ${T.line}`, borderLeft: `4px solid ${T.red}`, boxShadow: '0 4px 20px rgba(28,36,30,0.05)' }} role="status">
        <p className="text-[11px] uppercase tracking-wider mb-1" style={{ color: T.red, fontFamily: 'var(--font-mono)' }}>Answer</p>
        <p className="text-base" style={{ color: T.ink }}>{answer}</p>
      </div>}

      {show('walk') && question !== 'compare' && <>
      <Section tour="insights-walk" title={`${matrixModel}: trim walk`} save={matrixTrims.length ? saveWalk : undefined} takeaway={`Seat content per trim, ordered ${walkOrder}, like the competitor spec sheets.`}
        right={<>
          <label className="walk-combine" title="Preview: one column per trim and year, combining the Excel and scraped records (the data itself is not changed)">
            <input type="checkbox" checked={walkCombine} onChange={e => setWalkCombine(e.target.checked)} />
            Combine duplicates <span className="walk-combine-tag">preview</span>
          </label>
          <Select label="Model" value={matrixModel} onChange={setMatrixModel} options={models.map(m => ({ value: m, label: m }))} />
        </>}>
        <Legend cats={['PWR', 'Standard', 'PWR option', 'Option', 'MAN', 'NA']} />
        <div className="walk-scroll overflow-x-auto mt-3">
          <table className="walk-table text-xs border-separate" style={{ borderSpacing: 0, width: WALK_LABEL_W + matrixTrims.length * WALK_COL_W }}>
            {/* Every trim column is the same width; long names and materials wrap instead of widening theirs */}
            <colgroup><col style={{ width: WALK_LABEL_W }} />{matrixTrims.map(t => <col key={String(t.id)} style={{ width: WALK_COL_W }} />)}</colgroup>
            <thead>
              <tr>
                <th className="sticky left-0 z-[3] bg-white text-left py-2 pr-4 font-medium align-bottom" style={{ color: T.ink2, width: WALK_LABEL_W, minWidth: WALK_LABEL_W }}><WalkSortButton value={walkSort} onChange={setWalkSort} /></th>
                {matrixTrims.map(t => <th key={String(t.id)} className="walk-trim-head px-2 py-2 font-semibold text-center align-bottom" style={{ color: T.ink }}><div className="text-[10px] font-normal leading-tight" style={{ color: WALK_YEAR_INK }}>{t.my ? String(t.my) : ' '}{t.__records ? ' · combined' : ''}</div>{String(t.trim ?? '')}<div className="font-normal" style={{ color: T.ink2 }}>{msrpOf(t) ? `$${msrpOf(t).toLocaleString()}` : ''}</div></th>)}
              </tr>
            </thead>
            <tbody>
              {GROUPS.filter(g => g.title !== 'Vehicle').map(g => {
                const keys = featureKeys.filter(k => groupOf(k) === g.title && hasData(matrixTrims, k))
                if (!keys.length) return null
                return [
                  <tr key={g.title}><td colSpan={matrixTrims.length + 1} className="pt-4 pb-1 text-[11px] uppercase tracking-wider" style={{ color: T.red, fontFamily: 'var(--font-mono)' }}><span className="sticky left-0 inline-block">{g.title}</span></td></tr>,
                  ...keys.map(k => <tr key={k}>
                    <td className="sticky left-0 z-[1] bg-white py-1 pr-4" style={{ color: T.ink, borderTop: `1px solid ${T.line}` }}>{featureLabel(k)}</td>
                    {matrixTrims.map(t => <td key={String(t.id)} className="px-2 py-1 text-center" style={{ borderTop: `1px solid ${T.line}` }} title={t.__filled?.includes(k) ? `${String(t[k] ?? '')} (filled in from the Excel record)` : String(t[k] ?? '')}><span className={t.__filled?.includes(k) ? 'walk-filled' : undefined}><Chip cat={catOf(t, k)} /></span></td>)}
                  </tr>),
                ]
              })}
              <tr><td className="sticky left-0 z-[1] bg-white pt-4 pr-4" style={{ color: T.ink }}>Seat material</td>{matrixTrims.map(t => <td key={String(t.id)} className="walk-wrap px-2 pt-4 text-center align-top" style={{ color: T.ink2 }}>{String(t.trim_matl ?? '–').replace(/\//g, '/\u200b')}</td>)}</tr>
            </tbody>
          </table>
        </div>
      </Section>
      </>}
      {/* Market Trends, under the trim walk: one graph (feature adoption first) that Change graph swaps for others */}
      <TrendsPanel data={data} trendRows={trendRows} scopeLabel={[year ? `MY ${year}` : 'All years', segment || 'All segments', makes.join(', ')].filter(Boolean).join(' · ')} />

      {show('growth') && <Section tour="insights-growth" title="Database growth" takeaway={growthTakeaway(growth, growthRange, growthBy)}
        right={<>
          <Select label="By" value={growthBy} onChange={v => setGrowthBy(v as GrowthBy)} options={GROWTH_BY_OPTIONS} />
          <Select label="Period" value={growthRange} onChange={v => setGrowthRange(v as GrowthRange)} options={GROWTH_RANGE_OPTIONS} />
          <label className="flex items-center gap-1.5 text-xs cursor-pointer" style={{ color: T.ink2 }} title="The first big batch of trims, loaded from the Excel sheet on one day">
            <input type="checkbox" checked={growthImport} onChange={e => setGrowthImport(e.target.checked)} />
            Include starting Excel import
          </label>
        </>}>
        <DatabaseGrowth growth={growth} withImport={growthImport} viewKey={`${growthBy}-${growthRange}-${growthImport}`} />
      </Section>}

      {show('thermal') && <>
      <Section tour="insights-thermal" title="Seat thermal comfort by row" right={refinePicker('thermal')} save={thermal.length ? saveThermal : undefined}
        takeaway={thermal.length ? <>{expected.length ? <><b>{expected.join(', ')}</b> {expected.length === 1 ? 'is' : 'are'} expected (on ≥60% of trims). </> : null}{lacking.length ? <>Less common: {lacking.join(' · ')}.</> : null}</> : undefined}>
        {thermal.length ? <>
          <Legend cats={['Standard', 'Option', 'NA', 'Not found']} />
          <div style={{ height: 300 }} className="mt-3">
            <ResponsiveContainer>
              <BarChart data={thermal} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barCategoryGap="28%">
                <CartesianGrid stroke={T.line} vertical={false} />
                <XAxis dataKey="name" tick={{ fill: T.ink, fontSize: 12 }} axisLine={false} tickLine={false} />
                <YAxis unit="%" domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tick={{ fill: T.ink2, fontSize: 12 }} axisLine={false} tickLine={false} width={44} />
                <Tooltip formatter={(v, name) => [`${v}% of trims`, name]} cursor={{ fill: 'rgba(0,0,0,0.04)' }} />
                {(['Standard', 'Option', 'NA', 'Not found'] as Cat[]).map(c => <Bar key={c} dataKey={c} stackId="s" fill={CAT_COLOR[c]} stroke={c === 'Not found' ? '#d9667a' : '#fff'} strokeDasharray={c === 'Not found' ? '4 3' : undefined} strokeWidth={c === 'Not found' ? 1 : 2} maxBarSize={72} isAnimationActive={false}>
                  <LabelList dataKey={c} position="center" formatter={(v: unknown) => Number(v) >= 8 ? `${v}%` : ''} style={{ fill: CAT_INK[c], fontSize: 11, fontWeight: 600 }} />
                </Bar>)}
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="text-[11px] mt-2" style={{ color: T.muted }}>*{thermalData.length} trims in the current filter.</p>
        </> : <Empty>No heat / ventilation fields collected yet.</Empty>}
      </Section>
      </>}
      {show('split') && <>
      <Section tour="insights-split" title="Feature application split" save={donutsKnown.length ? saveSplit : undefined} takeaway="How each seat function is applied across benchmarked trims: power, manual, option, or not available."
        right={<div className="flex flex-wrap gap-3">{refinePicker('donut')}<Select label="Row" value={donutRow} onChange={setDonutRow} options={rowOptions} /></div>}>
        <Legend cats={CAT_ORDER.filter(c => donutsKnown.some(d => d.slices.some(s => s.name === c)))} />
        {donutsKnown.length ? <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 mt-4">
          {donutsKnown.map(d => {
            const total = d.slices.reduce((s, x) => s + x.value, 0)
            return <div key={d.key} className="rounded-lg p-3" style={{ border: `1px solid ${T.line}` }}>
              <p className="text-sm font-medium text-center" style={{ color: T.ink }}>{shortLabel(d.key)}</p>
              <div style={{ height: 140 }}>
                <ResponsiveContainer>
                  <PieChart>
                    <Tooltip formatter={(v, name) => [`${v} (${pct(Number(v), total)}%)`, name]} />
                    <Pie data={d.slices} dataKey="value" nameKey="name" innerRadius="52%" outerRadius="85%" paddingAngle={d.slices.length > 1 ? 2 : 0} stroke="#fff" strokeWidth={2} isAnimationActive={false}>
                      {d.slices.map(s => <Cell key={s.name} fill={CAT_COLOR[s.name]} />)}
                    </Pie>
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="flex flex-wrap justify-center gap-x-2 gap-y-1">
                {d.slices.map(s => <span key={s.name} className="text-[11px] whitespace-nowrap" style={{ color: T.ink2 }}><Chip cat={s.name} /> {s.value} ({pct(s.value, total)}%)</span>)}
              </div>
            </div>
          })}
        </div> : <div className="mt-4"><Empty>No data collected for this row yet.</Empty></div>}
      </Section>
      </>}
      {show('pen') && <>
      <Section tour="insights-pen" title={`${focusName}: application count`} save={penetration ? savePen : undefined} takeaway="Number and share of trims per application type, broken out by group."
        right={<div className="flex flex-wrap gap-3">
          {refinePicker('pen')}
          <Select label="Feature" value={focusFeature} onChange={setFocusFeature} options={featureOptions} />
          <Select label="Group by" value={groupBy} onChange={v => setGroupBy(v as typeof groupBy)} options={[{ value: 'model', label: 'Model' }, { value: 'maker', label: 'Make' }, { value: 'class', label: 'Segment' }, ...(sources.length > 1 ? [{ value: 'data_source', label: 'Source' }] : [])]} />
        </div>}>
        {penetration ? <div className="overflow-x-auto">
          <table className="text-sm border-collapse">
            <thead><tr style={{ color: T.ink2 }}>
              <th className="text-left font-medium py-2 pr-4 text-xs" style={{ fontFamily: 'var(--font-mono)' }}>{fullLabel(focusFeature)}</th>
              {penetration.cols.map(c => <th key={c} className="font-medium py-2 px-3 text-xs text-center">{c}</th>)}
              {penetration.cols.length > 1 && <th className="font-semibold py-2 px-3 text-xs text-center" style={{ color: T.ink }}>All</th>}
            </tr></thead>
            <tbody>{penetration.cats.map(c => <tr key={c} style={{ borderTop: `1px solid ${T.line}` }}>
              <td className="py-2 pr-4"><Chip cat={c} text={c} /></td>
              {[...penetration.cols, ...(penetration.cols.length > 1 ? [null] : [])].map(g => {
                const { n, p } = penetration.cell(c, g)
                return <td key={g ?? 'all'} className="py-2 px-3 text-center whitespace-nowrap"
                  style={{ background: n ? `color-mix(in srgb, ${CAT_COLOR[c]} ${Math.round(8 + p * 0.3)}%, white)` : undefined, color: T.ink, fontWeight: g == null ? 600 : 400 }}>{n ? `${n} (${p}%)` : '–'}</td>
              })}
            </tr>)}</tbody>
          </table>
        </div> : <Empty>No feature data yet.</Empty>}
      </Section>
      </>}
      {show('price') && <>
      <Section tour="insights-price" title={`${focusName}: MSRP range`} right={refinePicker('price')} save={priceRanges.length ? savePrice : undefined}
        takeaway={entry ? <>Feature starts at <b>{money(entry.fMin!)}</b> MSRP ({entry.model}). Gray line = the model's full MSRP range; teal bar = trims that have the feature.</> : 'No trim offers this feature yet.'}>
        {priceRanges.length ? (() => {
          const lo = Math.floor(Math.min(...priceRanges.map(p => p.min)) / 5000) * 5000
          const hi = Math.ceil(Math.max(...priceRanges.map(p => p.max)) / 5000) * 5000
          const span = Math.max(hi - lo, 5000)
          const x = (v: number) => `${((v - lo) / span) * 100}%`
          const ticks = Array.from({ length: Math.round(span / 5000) + 1 }, (_, i) => lo + i * 5000)
          return <div>
            {priceRanges.map(p => <div key={p.model} className="grid items-center gap-3 py-2" style={{ gridTemplateColumns: '160px 1fr 150px' }}>
              <span className="text-sm truncate" style={{ color: T.ink }}>{p.model}</span>
              <div className="relative h-5 mx-2">
                <div className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full" style={{ left: x(p.min), width: `calc(${x(p.max)} - ${x(p.min)})`, background: '#d9dcd6' }} title={`${p.model}: ${money(p.min)}–${money(p.max)}`} />
                {p.fMin != null && <div className="absolute top-1/2 h-3.5 -translate-y-1/2 rounded-full" style={{ left: `calc(${x(p.fMin)} - 6px)`, width: `calc(${x(p.fMax!)} - ${x(p.fMin)} + 12px)`, background: CAT_COLOR.PWR }} title={`With feature: ${money(p.fMin)}–${money(p.fMax!)}`} />}
              </div>
              <span className="text-xs text-right" style={{ color: T.ink2, fontFamily: 'var(--font-mono)' }}>{p.fMin != null ? `from ${money(p.fMin)} · ${p.n}/${p.total}` : `none · 0/${p.total}`}</span>
            </div>)}
            <div className="grid gap-3 mt-1" style={{ gridTemplateColumns: '160px 1fr 150px' }}>
              <span />
              <div className="relative h-4 mx-2 text-[11px]" style={{ color: T.muted }}>{ticks.map(t => <span key={t} className="absolute -translate-x-1/2" style={{ left: x(t) }}>{money(t)}</span>)}</div>
            </div>
          </div>
        })() : <Empty>No MSRP data yet.</Empty>}
      </Section>
      </>}
      {show('eval') && <>
      <Section tour="insights-eval" title={`${target || 'Target'} vs. competitors: Win / Lose`} save={evalData?.items.length ? saveEval : undefined}
        takeaway="Eval point per seat function. Each marker is a competitor's best trim compared with the target (0). Right of 0 = competitor is better, so the target loses; left of 0 = the target wins."
        right={<div className="flex flex-wrap gap-3">
          <Select label="Target" value={target} onChange={setTarget} options={models.map(m => ({ value: m, label: m }))} />
          {refinePicker('eval', 'Competitors')}
          <Select label="Row" value={evalRow} onChange={setEvalRow} options={rowOptions} />
        </div>}>
        {!evalData ? <Empty>Needs at least two models to compare. Collected so far: <b>{models.join(', ') || 'none'}</b>.<br />Collect a competitor (for example Honda Accord vs. Toyota Camry) to see Win / Lose.</Empty>
          : !evalData.items.length ? <Empty>No comparable data for this row yet.</Empty>
          : (() => {
            const RH = 30, W = 340, cx = (s: number) => 20 + ((s + 2) / 4) * (W - 40)
            const H = evalData.items.length * RH
            const wins = evalData.items.filter(i => i.wl === 'W'), loses = evalData.items.filter(i => i.wl === 'L')
            return <div className="flex flex-wrap gap-10">
              <div className="overflow-x-auto">
                <div className="flex flex-wrap gap-4 text-xs mb-3" style={{ color: T.ink2 }}>
                  {evalData.comps.map((c, i) => <span key={c} className="flex items-center gap-1.5"><svg width="14" height="14"><Marker shape={SHAPES[i]} x={7} y={7} color={SERIES[i]} /></svg>{c}</span>)}
                </div>
                <div className="grid" style={{ gridTemplateColumns: `160px ${W}px 40px` }}>
                  <div className="text-[11px] pb-1" style={{ color: T.ink2 }}>Item</div>
                  <div className="flex justify-between text-[11px] px-[14px] pb-1" style={{ color: T.ink2, fontFamily: 'var(--font-mono)' }}>{[-2, -1, 0, 1, 2].map(v => <span key={v}>{v > 0 ? `+${v}` : v}</span>)}</div>
                  <div className="text-[11px] text-center pb-1 font-semibold"><span style={{ color: T.win }}>W</span>/<span style={{ color: T.red }}>L</span></div>
                  <div>{evalData.items.map(i => <div key={i.key} className="text-sm truncate flex items-center" style={{ height: RH, color: T.ink, borderTop: `1px solid ${T.line}` }}>{shortLabel(i.key)}</div>)}</div>
                  <svg width={W} height={H} style={{ display: 'block' }}>
                    <rect x={cx(0)} y={0} width={cx(2) - cx(0)} height={H} fill="#fdf1ef" />
                    <rect x={cx(-2)} y={0} width={cx(0) - cx(-2)} height={H} fill="#eef7f1" />
                    {[-2, -1, 0, 1, 2].map(v => <line key={v} x1={cx(v)} x2={cx(v)} y1={0} y2={H} stroke={v === 0 ? '#9aa09a' : T.line} strokeWidth={v === 0 ? 1.5 : 1} />)}
                    {evalData.items.map((_, r) => <line key={r} x1={0} x2={W} y1={r * RH} y2={r * RH} stroke={T.line} />)}
                    {evalData.comps.map((c, ci) => {
                      const pts = evalData.items.map((it, r) => it.scores[ci] == null ? null : [cx(it.scores[ci]!) + (ci - (evalData.comps.length - 1) / 2) * 3, r * RH + RH / 2] as const)
                      const path = pts.reduce<string>((d, p, idx) => p ? d + `${d && pts[idx - 1] ? 'L' : 'M'}${p[0]},${p[1]} ` : d, '')
                      return <g key={c}>
                        <path d={path} fill="none" stroke={SERIES[ci]} strokeWidth={2} strokeOpacity={0.7} />
                        {pts.map((p, r) => p && <g key={r}><title>{`${c} · ${shortLabel(evalData.items[r].key)}: ${evalData.items[r].scores[ci]! > 0 ? '+' : ''}${evalData.items[r].scores[ci]}`}</title><Marker shape={SHAPES[ci]} x={p[0]} y={p[1]} color={SERIES[ci]} /></g>)}
                      </g>
                    })}
                  </svg>
                  <div>{evalData.items.map(i => <div key={i.key} className="flex items-center justify-center font-semibold text-sm" style={{ height: RH, borderTop: `1px solid ${T.line}`, color: i.wl === 'W' ? T.win : i.wl === 'L' ? T.red : T.muted }}>{i.wl || '·'}</div>)}</div>
                </div>
              </div>
              <div className="space-y-4">
                <div><span className="inline-block rounded px-3 py-1 text-sm font-semibold text-white" style={{ background: T.win }}>Win</span>
                  <ul className="mt-2 text-sm space-y-1" style={{ color: T.win }}>{wins.length ? wins.map(i => <li key={i.key}>• {shortLabel(i.key)}</li>) : <li style={{ color: T.muted }}>—</li>}</ul></div>
                <div><span className="inline-block rounded px-3 py-1 text-sm font-semibold text-white" style={{ background: T.red }}>Lose</span>
                  <ul className="mt-2 text-sm space-y-1" style={{ color: T.red }}>{loses.length ? loses.map(i => <li key={i.key}>• {shortLabel(i.key)}</li>) : <li style={{ color: T.muted }}>—</li>}</ul></div>
                <p className="text-[11px]" style={{ color: T.muted }}>Level: PWR / Standard 3 · Option 2 · MAN 1 · NA 0. Functions with no source found are skipped.</p>
              </div>
            </div>
          })()}
      </Section>
      </>}
      {show('walk') && question === 'compare' && <>
      <Section title={`${matrixModel}: trim walk`} save={matrixTrims.length ? saveWalk : undefined} takeaway={`Seat content per trim, ordered ${walkOrder}, like the competitor spec sheets.`}
        right={<>
          <label className="walk-combine" title="Preview: one column per trim and year, combining the Excel and scraped records (the data itself is not changed)">
            <input type="checkbox" checked={walkCombine} onChange={e => setWalkCombine(e.target.checked)} />
            Combine duplicates <span className="walk-combine-tag">preview</span>
          </label>
          <Select label="Model" value={matrixModel} onChange={setMatrixModel} options={models.map(m => ({ value: m, label: m }))} />
        </>}>
        <Legend cats={['PWR', 'Standard', 'PWR option', 'Option', 'MAN', 'NA']} />
        <div className="walk-scroll overflow-x-auto mt-3">
          <table className="walk-table text-xs border-separate" style={{ borderSpacing: 0, width: WALK_LABEL_W + matrixTrims.length * WALK_COL_W }}>
            {/* Every trim column is the same width; long names and materials wrap instead of widening theirs */}
            <colgroup><col style={{ width: WALK_LABEL_W }} />{matrixTrims.map(t => <col key={String(t.id)} style={{ width: WALK_COL_W }} />)}</colgroup>
            <thead>
              <tr>
                <th className="sticky left-0 z-[3] bg-white text-left py-2 pr-4 font-medium align-bottom" style={{ color: T.ink2, width: WALK_LABEL_W, minWidth: WALK_LABEL_W }}><WalkSortButton value={walkSort} onChange={setWalkSort} /></th>
                {matrixTrims.map(t => <th key={String(t.id)} className="walk-trim-head px-2 py-2 font-semibold text-center align-bottom" style={{ color: T.ink }}><div className="text-[10px] font-normal leading-tight" style={{ color: WALK_YEAR_INK }}>{t.my ? String(t.my) : ' '}{t.__records ? ' · combined' : ''}</div>{String(t.trim ?? '')}<div className="font-normal" style={{ color: T.ink2 }}>{msrpOf(t) ? `$${msrpOf(t).toLocaleString()}` : ''}</div></th>)}
              </tr>
            </thead>
            <tbody>
              {GROUPS.filter(g => g.title !== 'Vehicle').map(g => {
                const keys = featureKeys.filter(k => groupOf(k) === g.title && hasData(matrixTrims, k))
                if (!keys.length) return null
                return [
                  <tr key={g.title}><td colSpan={matrixTrims.length + 1} className="pt-4 pb-1 text-[11px] uppercase tracking-wider" style={{ color: T.red, fontFamily: 'var(--font-mono)' }}><span className="sticky left-0 inline-block">{g.title}</span></td></tr>,
                  ...keys.map(k => <tr key={k}>
                    <td className="sticky left-0 z-[1] bg-white py-1 pr-4" style={{ color: T.ink, borderTop: `1px solid ${T.line}` }}>{featureLabel(k)}</td>
                    {matrixTrims.map(t => <td key={String(t.id)} className="px-2 py-1 text-center" style={{ borderTop: `1px solid ${T.line}` }} title={t.__filled?.includes(k) ? `${String(t[k] ?? '')} (filled in from the Excel record)` : String(t[k] ?? '')}><span className={t.__filled?.includes(k) ? 'walk-filled' : undefined}><Chip cat={catOf(t, k)} /></span></td>)}
                  </tr>),
                ]
              })}
              <tr><td className="sticky left-0 z-[1] bg-white pt-4 pr-4" style={{ color: T.ink }}>Seat material</td>{matrixTrims.map(t => <td key={String(t.id)} className="walk-wrap px-2 pt-4 text-center align-top" style={{ color: T.ink2 }}>{String(t.trim_matl ?? '–').replace(/\//g, '/\u200b')}</td>)}</tr>
            </tbody>
          </table>
        </div>
      </Section>
      </>}

      {/* Feature entry prices: cheapest trim with each seat feature, for the filtered trims */}
      <PriceTierAnalysis rows={data} embedded />

      {/* Next steps: only when there is a step to offer (otherwise the card would be empty) */}
      {(onOpenTable || question || onAsk) && <section className="rounded-xl mb-6 px-6 py-5" style={{ background: T.card, border: `1px solid ${T.line}` }} aria-label="Next steps">
        <div className="flex flex-wrap gap-3">
          {onOpenTable && <button type="button" className="rounded-md px-4 py-2 text-sm font-medium cursor-pointer text-white" style={{ background: T.red }} onClick={openTable}>See these {data.length} trims in a table →</button>}
          {question === 'feature' && <button type="button" className="rounded-md px-4 py-2 text-sm cursor-pointer" style={{ border: `1px solid ${T.line}`, color: T.ink }} onClick={() => setQuestion('compare')}>Compare a model on this</button>}
          {question && <button type="button" className="rounded-md px-4 py-2 text-sm cursor-pointer" style={{ border: `1px solid ${T.line}`, color: T.ink }} onClick={() => setQuestion(undefined)}>See all insights</button>}
          {onAsk && <button type="button" className="rounded-md px-4 py-2 text-sm cursor-pointer" style={{ color: T.ink2 }} onClick={onAsk}>Ask another question</button>}
        </div>
      </section>}
      </>}
    </main>
  </div>
  </SlideTargetsContext.Provider>
}

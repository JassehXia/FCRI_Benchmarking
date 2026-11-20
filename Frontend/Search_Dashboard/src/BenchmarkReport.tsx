// Benchmark Report: a printable seating benchmark for one model against its competitors, saved as a PDF through the
// browser's print dialog ("Save as PDF"). Opened from the Executive Overview with its filters applied. The left panel
// picks the vehicles and sections; the right side is the report itself, exactly as it prints.
import { useEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react'
import { createPortal } from 'react-dom'
import { Download, FileText, RotateCcw, X } from 'lucide-react'
import { modelName, type Row } from './features'
import { printReport } from './printReport'
import UserName from './UserName'
import { useProfile } from './profile'
import {
  CAT_FILL, CAT_INK, CODE, LEVEL, buildReport, displayName, draftSummary, money, priceRange, suggestCompetitors, yearsOf,
  type Cell, type FeatureLine, type Report, type Vehicle,
} from './reportData'

const MAX_COMPETITORS = 7
const SECTIONS = [
  { id: 'summary', label: 'Summary' },
  { id: 'vehicles', label: 'Vehicles compared' },
  { id: 'price', label: 'Price positioning' },
  { id: 'winloss', label: 'Advantages and gaps' },
  { id: 'features', label: 'Feature comparison' },
  { id: 'quotes', label: 'Customer comments' },
  { id: 'sources', label: 'Sources and notes' },
] as const
type SectionId = typeof SECTIONS[number]['id']
type Quote = { quote: string; source_name: string; source_category: string; source_url: string; publication_date?: string | null; sentiment: string; trim?: string | null }

const INK = '#1d211e', INK2 = '#5b625c', MUTED = '#8b918b', LINE = '#e3e6e2', RED = '#c0392b', WIN = '#1a7f3c'
const today = () => new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
const longDate = (iso: string) => iso ? new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) : 'unknown'

export default function BenchmarkReport({ rows, defaultTarget, filterText, onClose }: {
  /** The Executive Overview's rows, with its page filters applied */
  rows: Row[]
  defaultTarget: string
  /** The page filters in words, for the report's notes ('' when none) */
  filterText: string
  onClose: () => void
}) {
  const models = useMemo(() => [...new Set(rows.map(modelName))].sort(), [rows])
  const [target, setTarget] = useState(models.includes(defaultTarget) ? defaultTarget : models[0] ?? '')
  const years = useMemo(() => yearsOf(rows, target), [rows, target])
  const [year, setYear] = useState(years[0] ?? '')
  const [comps, setComps] = useState<string[]>(() => suggestCompetitors(rows, target, years[0] ?? ''))
  const [search, setSearch] = useState('')
  const [hidden, setHidden] = useState<SectionId[]>([])
  const [summaryEdit, setSummaryEdit] = useState<string | null>(null)
  const paperRef = useRef<HTMLElement>(null)

  // A new vehicle starts over: its newest year, the suggested competitors and the automatic summary
  const pickTarget = (model: string) => {
    const newest = yearsOf(rows, model)[0] ?? ''
    setTarget(model); setYear(newest); setComps(suggestCompetitors(rows, model, newest)); setSummaryEdit(null)
  }
  const report = useMemo(() => buildReport(rows, target, year, comps), [rows, target, year, comps])
  const draft = useMemo(() => report ? draftSummary(report) : '', [report])
  const summary = summaryEdit ?? draft

  // Saved customer comments for each vehicle (Jason's Verbatims); none saved, or no connection, leaves the section out
  const [quotes, setQuotes] = useState<Record<string, Quote[]>>({})
  const vehicleKey = report?.vehicles.map(v => `${v.model}|${v.year}`).join(',') ?? ''
  useEffect(() => {
    if (!report) return
    const controller = new AbortController()
    Promise.all(report.vehicles.map(async v => {
      const first = v.trims[0]
      const query = new URLSearchParams({ make: String(first.maker ?? ''), model: String(first.model ?? ''), year: v.year, limit: '10' })
      try {
        const res = await fetch(`/api/verbatims?${query}`, { signal: controller.signal })
        const found = res.ok ? ((await res.json()).rows as Quote[]) : []
        // Two per vehicle, a positive and a negative one where there are both
        const pick = [found.find(q => q.sentiment === 'positive'), found.find(q => q.sentiment === 'negative')].filter(Boolean) as Quote[]
        return [v.model, (pick.length ? pick : found).slice(0, 2)] as const
      } catch { return [v.model, []] as const }
    })).then(entries => { if (!controller.signal.aborted) setQuotes(Object.fromEntries(entries)) })
    return () => controller.abort()
  }, [vehicleKey])
  const quoteCount = report ? report.vehicles.reduce((n, v) => n + (quotes[v.model]?.length ?? 0), 0) : 0
  const show = (id: SectionId) => !hidden.includes(id) && (id !== 'quotes' || quoteCount > 0)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const otherModels = models.filter(m => m !== target && m.toLowerCase().includes(search.trim().toLowerCase()))
  const toggleComp = (m: string) => setComps(cur => cur.includes(m) ? cur.filter(x => x !== m) : cur.length >= MAX_COMPETITORS ? cur : [...cur, m])
  const download = () => printReport(paperRef.current, {
    brand: false,
    title: `FCRI Seating Benchmark - ${year} ${displayName(target)} - ${new Date().toISOString().slice(0, 10)}`,
  })

  const label = 'block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5'
  const input = 'w-full bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-blue-500'

  return createPortal(
    <div className="report-overlay fixed inset-0 z-50 flex bg-black/60 backdrop-blur-2xs" role="dialog" aria-modal="true" aria-label="Benchmark report">
      {/* Settings: on screen only */}
      <aside className="w-[300px] shrink-0 flex flex-col bg-slate-950 text-slate-300 border-r border-slate-800 text-xs">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <FileText className="w-4 h-4 text-blue-400" aria-hidden="true" />
            <h2 className="font-bold text-sm text-white">Benchmark Report</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-900 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5">
          <div className="grid grid-cols-[1fr_88px] gap-2">
            <div>
              <label className={label} htmlFor="report-target">Vehicle</label>
              <select id="report-target" className={input} value={target} onChange={e => pickTarget(e.target.value)}>
                {models.map(m => <option key={m} value={m}>{displayName(m)}</option>)}
              </select>
            </div>
            <div>
              <label className={label} htmlFor="report-year">Year</label>
              <select id="report-year" className={input} value={year} onChange={e => setYear(e.target.value)}>
                {years.map(y => <option key={y} value={y}>{y}</option>)}
              </select>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className={label + ' mb-0'}>Competitors ({comps.length}/{MAX_COMPETITORS})</span>
              <button type="button" className="flex items-center gap-1 text-[11px] text-blue-400 hover:underline cursor-pointer"
                onClick={() => setComps(suggestCompetitors(rows, target, year))} title="Same segment, closest in price">
                <RotateCcw className="w-3 h-3" aria-hidden="true" />Suggested
              </button>
            </div>
            {comps.length > 0 && <div className="flex flex-wrap gap-1 mb-2">
              {comps.map(m => <button key={m} type="button" onClick={() => toggleComp(m)} title="Remove"
                className="flex items-center gap-1 rounded-md bg-slate-900 border border-slate-800 px-1.5 py-0.5 text-[11px] text-slate-200 hover:border-slate-600 cursor-pointer">
                {displayName(m)}<X className="w-3 h-3 text-slate-500" aria-hidden="true" />
              </button>)}
            </div>}
            <input className={input} placeholder="Find a model to add…" value={search} onChange={e => setSearch(e.target.value)} aria-label="Find a competitor" />
            <div className="mt-1.5 max-h-44 overflow-y-auto rounded-lg border border-slate-800">
              {otherModels.map(m => {
                const on = comps.includes(m)
                return <label key={m} className={`flex items-center gap-2 px-2.5 py-1 cursor-pointer hover:bg-slate-900 ${!on && comps.length >= MAX_COMPETITORS ? 'opacity-40' : ''}`}>
                  <input type="checkbox" checked={on} disabled={!on && comps.length >= MAX_COMPETITORS} onChange={() => toggleComp(m)} />
                  <span className={on ? 'text-white' : ''}>{displayName(m)}</span>
                </label>
              })}
              {!otherModels.length && <p className="px-2.5 py-2 text-slate-500">No other models in the current filters.</p>}
            </div>
          </div>

          <div>
            <span className={label}>Sections</span>
            <div className="space-y-1">
              {SECTIONS.map(s => {
                const unavailable = s.id === 'quotes' && quoteCount === 0
                return <label key={s.id} className={`flex items-center gap-2 cursor-pointer ${unavailable ? 'opacity-50' : ''}`}
                  title={unavailable ? 'No customer comments are saved for these vehicles yet' : undefined}>
                  <input type="checkbox" disabled={unavailable} checked={!unavailable && !hidden.includes(s.id)}
                    onChange={() => setHidden(cur => cur.includes(s.id) ? cur.filter(x => x !== s.id) : [...cur, s.id])} />
                  <span>{s.label}{unavailable ? ' (none saved)' : ''}</span>
                </label>
              })}
            </div>
          </div>

          {show('summary') && <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className={label + ' mb-0'} htmlFor="report-summary">Summary</label>
              {summaryEdit != null && <button type="button" className="text-[11px] text-blue-400 hover:underline cursor-pointer" onClick={() => setSummaryEdit(null)}>Use automatic</button>}
            </div>
            <textarea id="report-summary" rows={9} className={input + ' leading-relaxed resize-y'} value={summary} onChange={e => setSummaryEdit(e.target.value)} />
            <p className="mt-1 text-[11px] text-slate-500">Written from the numbers in the report. Edit it freely.</p>
          </div>}
        </div>
        <div className="px-4 py-3 border-t border-slate-800 space-y-2">
          <button type="button" className="sheet-action is-primary w-full justify-center" onClick={download} disabled={!report}>
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Download PDF</span>
          </button>
          <p className="text-[11px] text-slate-500 leading-snug">Opens the print window: choose <b className="text-slate-300">Save as PDF</b> as the destination.</p>
        </div>
      </aside>

      {/* The report, as it prints */}
      <div className="report-preview flex-1 overflow-y-auto px-6 py-8" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
        {report ? <ReportDocument ref={paperRef} report={report} year={year} summary={summary} show={show} quotes={quotes} filterText={filterText} />
          : <p className="text-center text-white/80 text-sm mt-20">No trims for {target || 'this vehicle'} in the current filters.</p>}
      </div>
    </div>,
    document.body,
  )
}

function ReportDocument({ ref, report, year, summary, show, quotes, filterText }: {
  ref: Ref<HTMLElement>; report: Report; year: string; summary: string; show: (id: SectionId) => boolean
  quotes: Record<string, Quote[]>; filterText: string
}) {
  const preparer = useProfile()
  const me = report.vehicles[0]
  const Title = ({ children }: { children: ReactNode }) =>
    <h2 style={{ fontSize: 15, fontWeight: 700, color: INK, margin: '0 0 10px', paddingBottom: 6, borderBottom: `1px solid ${LINE}` }}>{children}</h2>
  return (
    <article ref={ref} className="report-paper">
      <header className="report-brand">
        <img src="/honda-logo.svg" alt="Honda" onError={e => { e.currentTarget.hidden = true; (e.currentTarget.nextElementSibling as HTMLElement | null)?.removeAttribute('hidden') }} />
        <span hidden className="honda-wordmark">HONDA</span>
        <span className="report-brand-name">FCRI Benchmarking</span>
      </header>
      <div className="print-sections report-sections">
        <section>
          <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '.12em', color: RED, textTransform: 'uppercase' }}>Seating benchmark</div>
          <h1 style={{ fontSize: 26, fontWeight: 800, color: INK, margin: '4px 0 6px', lineHeight: 1.15 }}>
            {me.year} {me.name} <span style={{ fontWeight: 500, color: INK2 }}>vs. {report.vehicles.length - 1} competitor{report.vehicles.length === 2 ? '' : 's'}</span>
          </h1>
          <p style={{ fontSize: 12, color: INK2, margin: 0 }}>
            {[me.segment && `${me.segment} segment`, `Generated ${today()}`, `Data last updated ${longDate(report.stats.lastUpdated)}`].filter(Boolean).join('  ·  ')}
            {preparer && <>{'  ·  '}Prepared by <UserName /></>}
          </p>
        </section>

        {show('summary') && summary.trim() && <section>
          <Title>Summary</Title>
          {summary.split(/\n\s*\n/).map((p, i) => <p key={i} style={{ fontSize: 12.5, lineHeight: 1.6, color: INK, margin: '0 0 8px' }}>{p}</p>)}
        </section>}

        {show('vehicles') && <section>
          <Title>Vehicles compared</Title>
          <table className="report-table">
            <thead><tr><th>Vehicle</th><th>Year</th><th>Segment</th><th className="num">Trims</th><th>MSRP</th><th>Data source</th></tr></thead>
            <tbody>{report.vehicles.map(v => <tr key={v.model} className={v.isTarget ? 'is-target' : ''}>
              <td>{v.name}{v.isTarget ? ' (target)' : ''}</td>
              <td>{v.year}{v.year !== year ? '*' : ''}</td>
              <td>{v.segment || '—'}</td>
              <td className="num">{v.trims.length}</td>
              <td>{priceRange(v)}</td>
              <td>{[v.scraped && `Scraped ${v.scraped}`, v.excel && `Excel ${v.excel}`].filter(Boolean).join(' · ')}</td>
            </tr>)}</tbody>
          </table>
          {report.vehicles.some(v => v.year !== year) && <p className="report-note">* No {year} data for this model; its newest year is shown.</p>}
        </section>}

        {show('price') && <section>
          <Title>Price positioning</Title>
          <PriceChart vehicles={report.vehicles} />
          <p className="report-note">MSRP range across each model's trims, lowest to highest. Trims without a price are left out.</p>
        </section>}

        {show('winloss') && <section>
          <Title>Advantages and gaps</Title>
          <p style={{ fontSize: 12, color: INK2, margin: '0 0 10px' }}>
            Of {report.wins.length + report.losses.length + report.ties.length} seat features with data, the {me.name} leads on <b style={{ color: WIN }}>{report.wins.length}</b>,
            matches on <b>{report.ties.length}</b> and trails at least one competitor on <b style={{ color: RED }}>{report.losses.length}</b>.
          </p>
          <div className="report-two-col">
            <OutcomeList title={`Where the ${me.name} leads`} color={WIN} lines={report.wins} vehicles={report.vehicles} kind="W" />
            <OutcomeList title="Where it trails" color={RED} lines={report.losses} vehicles={report.vehicles} kind="L" />
          </div>
        </section>}

        {show('features') && report.rows.map((seat, i) => <section key={seat.id}>
          {i === 0 ? <Title>Feature comparison</Title> : null}
          <FeatureTable title={seat.title} lines={seat.lines} vehicles={report.vehicles} year={year} />
          {i === 0 && <Legend />}
        </section>)}

        {show('quotes') && <section>
          <Title>Customer comments</Title>
          {report.vehicles.filter(v => quotes[v.model]?.length).map(v => <div key={v.model} style={{ marginBottom: 10 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: INK, marginBottom: 4 }}>{v.name}</div>
            {quotes[v.model].map((q, i) => <blockquote key={i} className="report-quote">
              “{q.quote}”
              <footer>{q.source_name} ({q.source_category === 'owner' ? 'owner' : 'expert review'}{q.publication_date ? `, ${q.publication_date}` : ''}) · {q.source_url}</footer>
            </blockquote>)}
          </div>)}
        </section>}

        {show('sources') && <section>
          <Title>Sources and notes</Title>
          <ul className="report-notes">
            <li>Generated {today()} from the FCRI database ({report.stats.trims} trims). Data last updated {longDate(report.stats.lastUpdated)}.</li>
            <li>{report.stats.scraped} trims were collected from manufacturer websites and {report.stats.excel} come from the original FCRI Excel sheet.
              {report.stats.combined ? ` ${report.stats.combined} of the scraped trims are also in the Excel; for those, the scraped values are used and the Excel fills in only what the scrape did not find (${report.stats.filled} values).` : ''}</li>
            <li>Each model shows the best level offered on any of its trims; “3/5” means the feature is offered on 3 of the model's 5 trims.</li>
            <li>{pct(report.stats.notFound, report.stats.values)} of seat values were not found in any source (“?”).
              {report.stats.unofficial ? ` ${report.stats.unofficial} values come from review sites rather than the manufacturer.` : ''}</li>
            <li>Executive Overview filters applied: {filterText || 'none'}.</li>
          </ul>
        </section>}
      </div>
    </article>
  )
}

const pct = (n: number, d: number) => !n || !d ? '0%' : n / d < 0.01 ? 'Under 1%' : `${Math.round((n / d) * 100)}%`

function Chip({ cell }: { cell: Cell }) {
  return <span className="report-chip" style={{ background: CAT_FILL[cell.cat], color: CAT_INK[cell.cat] }}>
    {CODE[cell.cat]}{cell.cat !== 'Not found' && cell.cat !== 'NA' && cell.offered < cell.total ? <small>{cell.offered}/{cell.total}</small> : null}
  </span>
}

function OutcomeList({ title, color, lines, vehicles, kind }: { title: string; color: string; lines: FeatureLine[]; vehicles: Vehicle[]; kind: 'W' | 'L' }) {
  return <div>
    <div style={{ fontSize: 12, fontWeight: 700, color, marginBottom: 6 }}>{title} ({lines.length})</div>
    {lines.length ? <ul className="report-outcomes">
      {[...lines].sort((a, b) => b.margin - a.margin).map(l => <li key={l.key}>
        <span><b>{l.group}</b> · {l.label}</span>
        <span className="report-outcome-detail">
          <Chip cell={l.cells[0]} />
          {kind === 'L'
            ? <> behind {l.leaders.map(m => { const i = vehicles.findIndex(v => v.name === m); return <span key={m} className="report-leader">{m} <Chip cell={l.cells[i]} /></span> })}</>
            : <> vs. best competitor <Chip cell={l.cells.slice(1).reduce((a, b) => ((LEVEL[b.cat] ?? -1) > (LEVEL[a.cat] ?? -1) ? b : a))} /></>}
        </span>
      </li>)}
    </ul> : <p className="report-note">None.</p>}
  </div>
}

function FeatureTable({ title, lines, vehicles, year }: { title: string; lines: FeatureLine[]; vehicles: Vehicle[]; year: string }) {
  let group = ''
  return <table className="report-table report-features">
    <thead>
      <tr><th className="report-row-title">{title}</th>
        {vehicles.map(v => <th key={v.model} className={`center${v.isTarget ? ' is-target' : ''}`}>{v.name.replace(/-/g, '\u2011')}{v.year !== year ? ` (${v.year})` : ''}</th>)}
        <th className="center">Result</th></tr>
    </thead>
    <tbody>{lines.flatMap(l => {
      const out = []
      if (l.group !== group && title === '1st row') { group = l.group; out.push(<tr key={`g-${l.group}`} className="report-group"><td colSpan={vehicles.length + 2}>{l.group}</td></tr>) }
      out.push(<tr key={l.key}>
        <td>{l.label}</td>
        {l.cells.map((c, i) => <td key={i} className={`center${i === 0 ? ' is-target' : ''}`}><Chip cell={c} /></td>)}
        <td className="center"><span className={`report-result is-${l.outcome || 'none'}`}>{{ W: 'Lead', L: 'Trail', '-': 'Match', '': '—' }[l.outcome]}</span></td>
      </tr>)
      return out
    })}</tbody>
  </table>
}

function Legend() {
  const items: [keyof typeof CODE, string][] = [['PWR', 'power'], ['Standard', 'standard'], ['PWR option', 'power, optional'], ['Option', 'optional'], ['MAN', 'manual'], ['NA', 'not available'], ['Not found', 'not found']]
  return <p className="report-legend">{items.map(([cat, text]) =>
    <span key={cat}><Chip cell={{ cat, offered: 1, total: 1 }} /> {text}</span>)}</p>
}

function PriceChart({ vehicles }: { vehicles: Vehicle[] }) {
  const priced = vehicles.filter(v => v.msrpMin != null)
  if (!priced.length) return <p className="report-note">No prices for these vehicles.</p>
  const lo = Math.floor(Math.min(...priced.map(v => v.msrpMin!)) / 5000) * 5000
  const hi = Math.max(lo + 5000, Math.ceil(Math.max(...priced.map(v => v.msrpMax!)) / 5000) * 5000)
  const step = hi - lo > 60000 ? 20000 : hi - lo > 30000 ? 10000 : 5000
  const W = 700, L = 178, R = 120, RH = 24, top = 8, H = top + vehicles.length * RH + 22
  const x = (v: number) => L + ((v - lo) / (hi - lo)) * (W - L - R)
  const ticks = Array.from({ length: Math.floor((hi - lo) / step) + 1 }, (_, i) => lo + i * step)
  return <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="MSRP range by vehicle" style={{ display: 'block', fontFamily: 'inherit' }}>
    {ticks.map(t => <g key={t}>
      <line x1={x(t)} x2={x(t)} y1={top - 4} y2={H - 20} stroke={LINE} />
      <text x={x(t)} y={H - 6} textAnchor="middle" fontSize="10" fill={MUTED}>${t / 1000}k</text>
    </g>)}
    {vehicles.map((v, i) => {
      const y = top + i * RH + RH / 2, color = v.isTarget ? RED : '#64748b'
      return <g key={v.model}>
        <text x={L - 10} y={y + 4} textAnchor="end" fontSize="11" fontWeight={v.isTarget ? 700 : 400} fill={INK}>{v.name}</text>
        {v.msrpMin == null ? <text x={L} y={y + 4} fontSize="10" fill={MUTED}>No price</text> : <>
          <rect x={x(v.msrpMin)} y={y - 5} width={Math.max(4, x(v.msrpMax!) - x(v.msrpMin))} height={10} rx={5} fill={color} opacity={v.isTarget ? 1 : 0.75} />
          <text x={x(v.msrpMax!) + 8} y={y + 4} fontSize="10" fill={INK2}>{v.msrpMin === v.msrpMax ? money(v.msrpMin) : `${money(v.msrpMin)} – ${money(v.msrpMax!)}`}</text>
        </>}
      </g>
    })}
  </svg>
}

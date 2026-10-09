import { useEffect, useMemo, useState, type ReactNode } from 'react'
import GraphsPage from './GraphsPage'
import SlidesPanel from './SlidesPanel'
import SeatInsights from './SeatInsights'
import { fullLabel, groupOf, isSeatInsightKey, kindOf, modelName, type InsightPreset, type InsightScope, type Question, type Row, type TablePreset } from './features'

// App shell: home asks a question, Insights answers it, Build makes custom tables and graphs.
// The view and question live in the URL hash (#/insights?q=feature&feature=mid_avs) so Back and links work.
type View = 'home' | 'insights' | 'builder'
const NAV_H = 56
const RED = '#c0392b'
const NAV: { view: Exclude<View, 'home'>, label: string }[] = [
  { view: 'insights', label: 'Insights' },
  { view: 'builder', label: 'Build table / graph' },
]

const CODES: [string, string, string, string][] = [
  ['PWR', '#1f6fb2', '#fff', 'Power-operated (standard)'],
  ['O', '#2e8b57', '#fff', 'Standard on this trim'],
  ['PWR opt', '#7b4fa8', '#fff', 'Power-operated, option or package'],
  ['OPT', '#e0a526', '#2b2410', 'Option or package'],
  ['MAN', '#c4572a', '#fff', 'Manual'],
  ['–', '#d5d8d3', '#3d403c', 'Not available (NA)'],
  ['?', '#fde2e4', '#b4233c', 'No source found yet'],
]

const readHash = () => {
  const [path, query = ''] = window.location.hash.replace(/^#\/?/, '').split('?')
  // The old Data Table page now lives in the builder.
  const view: View = path === 'insights' ? 'insights' : path === 'builder' || path === 'table' ? 'builder' : 'home'
  return { view, preset: Object.fromEntries(new URLSearchParams(query)) as InsightPreset, hash: window.location.hash }
}

export default function App() {
  const [route, setRoute] = useState(readHash)
  const view = route.view
  useEffect(() => {
    const onHash = () => { setRoute(readHash()); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  const go = (v: View, preset?: InsightPreset) => {
    const query = preset ? new URLSearchParams(Object.entries(preset).filter(([, value]) => value) as [string, string][]).toString() : ''
    window.location.hash = v === 'home' ? '' : `/${v}${query ? `?${query}` : ''}`
  }
  // A table sent from the builder narrows Seat Insights until cleared.
  const [scope, setScope] = useState<InsightScope | null>(null)
  // Filters and columns sent from Insights open as a new builder tab.
  const [tablePreset, setTablePreset] = useState<(TablePreset & { nonce: number }) | undefined>()
  // Keep the builder mounted once opened so its tabs survive a trip to Insights.
  const [builderOpened, setBuilderOpened] = useState(view === 'builder')
  useEffect(() => { if (view === 'builder') setBuilderOpened(true) }, [view])

  return <div style={{ ['--app-nav-h' as string]: `${NAV_H}px` }}>
    <nav className="sticky top-0 z-50 flex items-center gap-2 sm:gap-6 px-4 sm:px-8 bg-white" style={{ height: NAV_H, borderBottom: '1px solid #e6e9e5' }}>
      <button onClick={() => go('home')} className="flex items-baseline gap-2 shrink-0 cursor-pointer" aria-label="Home">
        <span className="text-xl font-bold tracking-tight" style={{ color: '#111' }}>HONDA</span>
        <span className="hidden md:inline text-[11px] uppercase tracking-wider" style={{ color: RED, fontFamily: 'var(--font-mono)' }}>Seat Benchmarking</span>
      </button>
      <div className="flex items-center gap-1 overflow-x-auto ml-auto">
        <NavButton active={view === 'home'} onClick={() => go('home')}>Ask</NavButton>
        {NAV.map(item => <NavButton key={item.view} active={view === item.view} onClick={() => go(item.view)}>{item.label}</NavButton>)}
      </div>
      <SlidesPanel />
    </nav>

    {view === 'home' && <Home ask={preset => go('insights', preset)} build={() => go('builder')} />}
    {view === 'insights' && <SeatInsights key={route.hash} preset={route.preset} scope={scope} onClearScope={() => setScope(null)}
      onBackToTable={scope ? () => go('builder') : undefined} onAsk={() => go('home')}
      onOpenTable={next => { setTablePreset({ ...next, nonce: Date.now() }); go('builder') }} />}
    {builderOpened && <div hidden={view !== 'builder'}><GraphsPage onHome={() => go('home')} incoming={tablePreset} onInsights={next => { setScope(next); go('insights') }} /></div>}
  </div>
}

function NavButton({ active, onClick, children }: { active: boolean, onClick: () => void, children: ReactNode }) {
  return <button onClick={onClick} aria-current={active ? 'page' : undefined}
    className="rounded-md px-3 py-2 text-sm whitespace-nowrap cursor-pointer"
    style={{ background: active ? '#fff3f1' : 'transparent', color: active ? '#a83225' : '#4d554e', fontWeight: active ? 600 : 400 }}>{children}</button>
}

// ---- Home: pick a question, answer one or two quick picks, get a focused answer ----
const QUESTIONS: { q: Question | 'build', title: string, example: string }[] = [
  { q: 'feature', title: 'Who offers a seat feature?', example: 'e.g. which minivans have ventilated 2nd-row seats, and from what price' },
  { q: 'compare', title: 'How does a model compare?', example: 'e.g. where the Odyssey wins or loses on seats against its rivals' },
  { q: 'overview', title: 'What does a segment look like?', example: 'e.g. what seat comfort is expected across all MPVs' },
  { q: 'build', title: 'Build my own table or graph', example: 'Pick vehicles and columns yourself, chart them, download CSV' },
]

function Home({ ask, build }: { ask: (preset: InsightPreset) => void, build: () => void }) {
  const [rows, setRows] = useState<Row[] | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    ;(async () => {
      try {
        const all: Row[] = []
        for (;;) {
          const res = await fetch(`/api/features?offset=${all.length}&limit=500`, { signal: controller.signal })
          if (!res.ok) throw new Error()
          const page = (await res.json()).rows as Row[]
          if (!Array.isArray(page) || !page.length) break
          all.push(...page)
        }
        setRows(all)
      } catch { if (!controller.signal.aborted) setRows([]) }
    })()
    return () => controller.abort()
  }, [])

  const [open, setOpen] = useState<Question | null>(null)
  const [feature, setFeature] = useState('')
  const [segment, setSegment] = useState('')
  const [year, setYear] = useState('')
  const [target, setTarget] = useState('')

  const list = rows ?? []
  const uniq = (values: string[]) => [...new Set(values.filter(v => v && v !== 'null' && v !== 'undefined'))].sort()
  const segments = useMemo(() => uniq(list.map(r => String(r.class ?? ''))), [rows])
  const years = useMemo(() => uniq(list.map(r => String(r.my ?? ''))).reverse(), [rows])
  const modelList = useMemo(() => uniq(list.map(modelName)), [rows])
  // Only offer features that some trim actually has.
  const features = useMemo(() => uniq(list.flatMap(r => Object.keys(r))).filter(k => isSeatInsightKey(k) && list.some(r => ['yes', 'option'].includes(kindOf(r, k)))), [rows])
  const featureGroups = useMemo(() => uniq(features.map(groupOf)).map(g => ({ group: g, keys: features.filter(k => groupOf(k) === g) })), [features])

  useEffect(() => {
    if (!rows) return
    if (!year && years.length) setYear(years[0])
    if (!feature && features.length) setFeature(features.find(k => k === 'mid_avs') ?? features[0])
    if (!target && modelList.length) setTarget(modelList.find(m => /^(honda|acura)/i.test(m)) ?? modelList[0])
  }, [rows])
  // Comparing a model defaults to its own segment.
  const targetSegment = String(list.find(r => modelName(r) === target)?.class ?? '')

  const models = rows ? new Set(rows.map(modelName)).size : null
  const makes = rows ? new Set(rows.map(r => String(r.maker))).size : null

  const submit = (q: Question) => ask(q === 'feature' ? { q, feature, segment, year }
    : q === 'compare' ? { q, target, segment: segment || (targetSegment !== 'null' ? targetSegment : ''), year } : { q, segment, year })

  // Fits one screen on desktop: questions on the left, the code legend always in view on the right.
  return <div className="lg:h-[calc(100vh-var(--app-nav-h))] lg:overflow-auto" style={{ background: 'linear-gradient(160deg, #fafbf9 0%, #eef1ed 100%)', minHeight: `calc(100vh - ${NAV_H}px)` }}>
    <main className="h-full max-w-6xl mx-auto px-4 sm:px-8 py-8 lg:py-6 flex flex-col">
      <section className="text-center mb-6 shrink-0">
        <p className="text-[11px] uppercase tracking-[0.2em] mb-2" style={{ color: RED, fontFamily: 'var(--font-mono)' }}>FC/RI · Seat benchmarking</p>
        <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight" style={{ color: '#171b18' }}>What do you want to find out?</h1>
        <p className="text-sm mt-2" style={{ color: '#5b625c' }}>
          {rows ? `${makes} makes · ${models} models · ${rows.length} trims` : 'Loading vehicles…'}
        </p>
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px] min-h-0 flex-1">
      <div className="min-h-0 flex flex-col">
      <section className="grid gap-3 mb-4 content-start" aria-label="Questions">
        {QUESTIONS.map(({ q, title, example }) => {
          const isOpen = open === q
          return <div key={q} className="rounded-xl bg-white transition-shadow" style={{ border: `1px solid ${isOpen ? '#e6c9c4' : '#e3e7e2'}`, boxShadow: isOpen ? '0 8px 28px rgba(28,36,30,0.08)' : '0 2px 10px rgba(28,36,30,0.04)' }}>
            <button type="button" aria-expanded={q === 'build' ? undefined : isOpen} onClick={() => q === 'build' ? build() : setOpen(isOpen ? null : q)}
              className="group w-full flex items-center gap-4 text-left px-5 py-3.5 cursor-pointer">
              <span className="flex-1 min-w-0">
                <span className="block text-base font-semibold" style={{ color: '#1d211e' }}>{title}</span>
                <span className="block text-sm mt-0.5" style={{ color: '#6b726c' }}>{example}</span>
              </span>
              <span className="shrink-0 text-xl transition-transform group-hover:translate-x-1" style={{ color: RED, transform: isOpen ? 'rotate(90deg)' : undefined }} aria-hidden="true">›</span>
            </button>
            {isOpen && open && <form className="flex flex-wrap items-end gap-3 px-5 pb-4" onSubmit={event => { event.preventDefault(); submit(open) }}>
              {q === 'feature' && <Pick label="Feature">
                <select value={feature} onChange={e => setFeature(e.target.value)} className={selectClass}>
                  {featureGroups.map(g => <optgroup key={g.group} label={g.group}>{g.keys.map(k => <option key={k} value={k}>{fullLabel(k)}</option>)}</optgroup>)}
                </select>
              </Pick>}
              {q === 'compare' && <Pick label="Model">
                <select value={target} onChange={e => setTarget(e.target.value)} className={selectClass}>{modelList.map(m => <option key={m}>{m}</option>)}</select>
              </Pick>}
              <Pick label="Segment">
                <select value={segment} onChange={e => setSegment(e.target.value)} className={selectClass}>
                  <option value="">{q === 'compare' && targetSegment && targetSegment !== 'null' ? `Same as model (${targetSegment})` : 'All segments'}</option>
                  {segments.map(s => <option key={s}>{s}</option>)}
                </select>
              </Pick>
              <Pick label="Year">
                <select value={year} onChange={e => setYear(e.target.value)} className={selectClass}>
                  <option value="">All years</option>
                  {years.map(y => <option key={y}>{y}</option>)}
                </select>
              </Pick>
              <button type="submit" disabled={!rows?.length} className="h-10 rounded-md px-5 text-sm font-semibold text-white cursor-pointer disabled:opacity-50" style={{ background: RED }}>Show answer →</button>
            </form>}
          </div>
        })}
      </section>

      <p className="text-center text-sm" style={{ color: '#5b625c' }}>
        Just browsing? <button type="button" className="underline cursor-pointer" style={{ color: RED }} onClick={() => ask({})}>See all seat insights</button>
      </p>
      </div>

      <aside className="rounded-xl p-5 bg-white self-start" style={{ border: '1px solid #e3e7e2' }} aria-label="How to read the codes">
        <h2 className="text-sm font-semibold" style={{ color: '#1d211e' }}>How to read the codes</h2>
        <p className="text-xs mt-1 mb-3" style={{ color: '#5b625c' }}>Used on every page, as on the FC/RI spec sheets.</p>
        <div className="grid gap-2">
          {CODES.map(([code, bg, ink, label]) => <Code key={code} code={code} bg={bg} ink={ink}>{label}</Code>)}
        </div>
        <p className="text-xs mt-3 pt-3" style={{ color: '#8b918b', borderTop: '1px solid #eef0ed' }}>DR = driver · AS = passenger · FR = front row · MID = 2nd row · RR = 3rd row · AVS = ventilated</p>
      </aside>
      </div>
    </main>
  </div>
}

const selectClass = 'h-10 rounded-md border px-3 text-sm bg-white max-w-[260px]'

function Pick({ label, children }: { label: string, children: ReactNode }) {
  return <label className="grid gap-1 text-[11px] uppercase tracking-wider" style={{ color: '#6b726c', fontFamily: 'var(--font-mono)', borderColor: '#dfe4de' }}>{label}{children}</label>
}

function Code({ code, bg, ink, children }: { code: string, bg: string, ink: string, children: ReactNode }) {
  return <div className="flex items-center gap-3 text-sm" style={{ color: '#414842' }}>
    <span className="inline-grid place-items-center min-w-[44px] rounded px-1.5 py-0.5 text-[11px] font-semibold"
      style={{ background: bg, color: ink, border: code === '?' ? '1px dashed #d9667a' : undefined, fontFamily: 'var(--font-mono)' }}>{code}</span>
    {children}
  </div>
}

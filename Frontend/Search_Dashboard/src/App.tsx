import { useEffect, useState, type ReactNode } from 'react'
import DataTable from './DataTable'
import GraphsPage from './GraphsPage'
import GraphDashboard from './GraphDashboard'
import SeatInsights from './SeatInsights'
import type { Row } from './features'

// App shell: home page + three steps, with a top nav. The view lives in the URL hash so Back/links work.
type View = 'home' | 'insights' | 'dashboard' | 'builder' | 'table'
const NAV_H = 56
const RED = '#c0392b'

const STEPS: { view: Exclude<View, 'home'>, n: number, title: string, nav: string, blurb: string, bullets: string[], cta: string }[] = [
  {
    view: 'insights', n: 1, title: 'See the seat insights', nav: 'Seat Insights', cta: 'Open insights',
    blurb: 'A ready-made summary in the style of the FC/RI review deck. Start here.',
    bullets: ['Heat / ventilation by row', 'PWR vs. MAN split per seat function', 'Where a feature starts on MSRP', 'Win / Lose vs. competitors'],
  },
  {
    view: 'builder', n: 2, title: 'Build your own graphs', nav: 'Build Graphs', cta: 'Open graph builder',
    blurb: 'Search the database and chart any data point you choose.',
    bullets: ['Pick makes, models, years and trims', 'Choose fields to compare', 'Bar, line or pie, with trend lines', 'Keep saved graph sessions in one dashboard'],
  },
  {
    view: 'table', n: 3, title: 'Check the data', nav: 'Data Table', cta: 'Open data table',
    blurb: 'A spreadsheet-style view of every trim and feature, with sources.',
    bullets: ['Filter by make, model, year, grade', 'Compare one feature across trims', 'See all features side by side', 'Click a value to see its source'],
  },
]

const CODES: [string, string, string, string][] = [
  ['PWR', '#0b7fb0', '#fff', 'Power-operated (standard)'],
  ['O', '#0b7fb0', '#fff', 'Standard on this trim'],
  ['OPT', '#d4a73a', '#2b2410', 'Option or package'],
  ['MAN', '#b4552a', '#fff', 'Manual'],
  ['–', '#c9ccc6', '#3d403c', 'Not available (NA)'],
  ['?', '#eeeeea', '#8a8984', 'No source found yet'],
]

const readRoute = (): { view: View, graphId?: number } => {
  const parts = window.location.hash.replace(/^#\/?/, '').split('/')
  if (parts[0] === 'builder' && Number.isFinite(Number(parts[1]))) return { view: 'builder', graphId: Number(parts[1]) }
  if (parts[0] === 'builder') return { view: 'dashboard' }
  return { view: parts[0] === 'insights' || parts[0] === 'table' ? parts[0] : 'home' }
}

export default function App() {
  const [route, setRoute] = useState(readRoute)
  useEffect(() => {
    const onHash = () => { setRoute(readRoute()); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  const go = (v: View) => { window.location.hash = v === 'home' ? '' : v === 'dashboard' ? '/builder' : `/${v}` }
  const openGraph = (id: number) => { window.location.hash = `/builder/${id}` }

  return <div style={{ ['--app-nav-h' as string]: `${NAV_H}px` }}>
    <nav className="sticky top-0 z-50 flex items-center gap-2 sm:gap-6 px-4 sm:px-8 bg-white" style={{ height: NAV_H, borderBottom: '1px solid #e6e9e5' }}>
      <button onClick={() => go('home')} className="flex items-baseline gap-2 shrink-0 cursor-pointer" aria-label="Home">
        <span className="text-xl font-bold tracking-tight" style={{ color: '#111' }}>HONDA</span>
        <span className="hidden md:inline text-[11px] uppercase tracking-wider" style={{ color: RED, fontFamily: 'var(--font-mono)' }}>Seat Benchmarking</span>
      </button>
      <div className="flex items-center gap-1 overflow-x-auto ml-auto">
        {STEPS.map(s => {
          const active = route.view === s.view || (s.view === 'builder' && (route.view === 'dashboard' || route.view === 'builder'))
          return <button key={s.view} onClick={() => go(s.view)} aria-current={active ? 'page' : undefined}
            className="flex items-center gap-2 rounded-md px-3 py-2 text-sm whitespace-nowrap cursor-pointer"
            style={{ background: active ? '#fff3f1' : 'transparent', color: active ? '#a83225' : '#4d554e', fontWeight: active ? 600 : 400 }}>
            <span className="grid place-items-center w-5 h-5 rounded-full text-[11px] font-semibold"
              style={{ background: active ? RED : '#eef0ed', color: active ? '#fff' : '#5b625c' }}>{s.n}</span>
            {s.nav}
          </button>
        })}
      </div>
    </nav>

    {route.view === 'home' && <Home go={go} />}
    {route.view === 'insights' && <SeatInsights />}
    {route.view === 'dashboard' && <GraphDashboard onOpen={openGraph} />}
    {route.view === 'builder' && route.graphId && <GraphsPage sessionId={route.graphId} onDashboard={() => go('dashboard')} />}
    {route.view === 'table' && <DataTable />}
  </div>
}

function Home({ go }: { go: (v: View) => void }) {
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

  const models = rows ? new Set(rows.map(r => `${r.maker} ${r.model}`)).size : null
  const makes = rows ? new Set(rows.map(r => String(r.maker))).size : null
  const years = rows ? [...new Set(rows.map(r => String(r.my ?? '')).filter(Boolean))].sort() : []

  return <div style={{ background: 'linear-gradient(160deg, #fafbf9 0%, #eef1ed 100%)', minHeight: `calc(100vh - ${NAV_H}px)` }}>
    <main className="max-w-6xl mx-auto px-4 sm:px-8 py-12 sm:py-16">
      <section className="text-center mb-12">
        <p className="text-[11px] uppercase tracking-[0.2em] mb-3" style={{ color: RED, fontFamily: 'var(--font-mono)' }}>FC/RI · ID3 Seats</p>
        <h1 className="text-6xl sm:text-7xl font-semibold tracking-tight" style={{ color: '#171b18' }}>HONDA</h1>
        <p className="text-base sm:text-lg mt-4 max-w-2xl mx-auto" style={{ color: '#5b625c' }}>
          Seat benchmarking across competitor vehicles: which seat features the market offers, at what price, and where we win or lose.
        </p>
        <div className="flex flex-wrap justify-center gap-3 mt-8">
          <Stat label="Makes" value={makes} />
          <Stat label="Models" value={models} />
          <Stat label="Trims" value={rows?.length ?? null} />
          <Stat label="Model years" value={rows ? (years.length ? (years.length > 1 ? `${years[0]}–${years[years.length - 1]}` : years[0]) : '—') : null} />
        </div>
      </section>

      <p className="text-sm mb-4 font-medium" style={{ color: '#303631' }}>New here? Follow the three steps in order.</p>
      <section className="grid gap-5 md:grid-cols-3 mb-12">
        {STEPS.map(s => <button key={s.view} onClick={() => go(s.view)}
          className="group text-left rounded-xl p-6 bg-white flex flex-col cursor-pointer transition-shadow hover:shadow-lg"
          style={{ border: '1px solid #e3e7e2', boxShadow: '0 4px 20px rgba(28,36,30,0.05)' }}>
          <span className="grid place-items-center w-9 h-9 rounded-full text-sm font-semibold mb-4 text-white" style={{ background: RED }}>{s.n}</span>
          <h2 className="text-lg font-semibold" style={{ color: '#1d211e' }}>{s.title}</h2>
          <p className="text-sm mt-1 mb-4" style={{ color: '#5b625c' }}>{s.blurb}</p>
          <ul className="text-sm space-y-1.5 mb-6" style={{ color: '#414842' }}>
            {s.bullets.map(b => <li key={b} className="flex gap-2"><span style={{ color: RED }}>›</span>{b}</li>)}
          </ul>
          <span className="mt-auto inline-flex items-center gap-1 text-sm font-semibold" style={{ color: RED }}>
            {s.cta} <span className="transition-transform group-hover:translate-x-1">→</span>
          </span>
        </button>)}
      </section>

      <section className="rounded-xl p-6 bg-white" style={{ border: '1px solid #e3e7e2' }}>
        <h2 className="text-sm font-semibold mb-1" style={{ color: '#1d211e' }}>How to read the codes</h2>
        <p className="text-xs mb-4" style={{ color: '#5b625c' }}>The same codes as the FC/RI spec sheets are used on every page.</p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {CODES.map(([code, bg, ink, label]) => <Code key={code} code={code} bg={bg} ink={ink}>{label}</Code>)}
        </div>
        <p className="text-xs mt-4" style={{ color: '#8b918b' }}>Rows: DR = driver · AS = passenger · FR = front row · MID = 2nd row · RR = 3rd row. AVS = ventilated seat.</p>
      </section>
    </main>
  </div>
}

function Stat({ label, value }: { label: string, value: ReactNode }) {
  return <div className="rounded-lg px-5 py-3 bg-white min-w-[120px]" style={{ border: '1px solid #e3e7e2' }}>
    <div className="text-2xl font-semibold" style={{ color: '#1d211e' }}>{value ?? '…'}</div>
    <div className="text-[11px] uppercase tracking-wider" style={{ color: '#8b918b', fontFamily: 'var(--font-mono)' }}>{label}</div>
  </div>
}

function Code({ code, bg, ink, children }: { code: string, bg: string, ink: string, children: ReactNode }) {
  return <div className="flex items-center gap-3 text-sm" style={{ color: '#414842' }}>
    <span className="inline-grid place-items-center min-w-[44px] rounded px-1.5 py-0.5 text-[11px] font-semibold"
      style={{ background: bg, color: ink, border: code === '?' ? '1px dashed #c3c6c0' : undefined, fontFamily: 'var(--font-mono)' }}>{code}</span>
    {children}
  </div>
}

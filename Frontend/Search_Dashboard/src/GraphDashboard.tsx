import { useEffect, useRef, useState } from 'react'
import { Database, LineChart, Search } from 'lucide-react'

export type GraphSession = {
  id: number
  title: string
  updatedAt: string
  chartKind?: 'bar' | 'line' | 'pie'
  groupBy?: string
  yAxis?: string
}

const SESSIONS_KEY = 'fcri.graph.sessions'

// Graphs were briefly called SubSets: show old automatic names ("SubSet 2") as "Graph 2"
export const renameOldTitle = (title: string) => title.replace(/^SubSet (\d+)$/, 'Graph $1').replace(/^Untitled SubSet$/, 'Untitled Graph')

function readSessions(): GraphSession[] {
  try {
    const saved = JSON.parse(localStorage.getItem(SESSIONS_KEY) ?? '[]')
    if (!Array.isArray(saved)) return []
    return saved.map(session => {
      const withTitle = (item: GraphSession) => ({ ...item, title: renameOldTitle(item.title) })
      try {
        const workspace = JSON.parse(localStorage.getItem(`fcri.graph.session.${session.id}`) ?? 'null')?.workspace
        return withTitle(workspace ? {
          ...session,
          title: workspace.title || session.title,
          chartKind: workspace.chartKind || session.chartKind,
          groupBy: workspace.groupBy || session.groupBy,
          yAxis: workspace.yAxis || session.yAxis,
        } : session)
      } catch {
        return withTitle(session)
      }
    })
  } catch {
    return []
  }
}

export function getGraphSession(id: number): GraphSession | undefined {
  return readSessions().find(session => session.id === id)
}

/** Fired on this window whenever sessions change, so open tabs can refresh their graph titles. */
export const GRAPH_SESSIONS_EVENT = 'fcri-graph-sessions'

function writeSessions(sessions: GraphSession[]) {
  localStorage.setItem(SESSIONS_KEY, JSON.stringify(sessions))
  window.dispatchEvent(new Event(GRAPH_SESSIONS_EVENT))
}

export function upsertGraphSession(session: GraphSession) {
  const sessions = readSessions()
  const next = sessions.some(item => item.id === session.id)
    ? sessions.map(item => item.id === session.id ? session : item)
    : [...sessions, session]
  writeSessions(next.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)))
}

export function removeGraphSession(id: number) {
  writeSessions(readSessions().filter(session => session.id !== id))
  localStorage.removeItem(`fcri.graph.session.${id}`)
  localStorage.removeItem(previewKey(id))
}

/** What a graph's card thumbnail draws: its plotted values (stacks summed) in their chart colors. */
export type GraphPreview = { kind: 'bar' | 'line' | 'pie'; points: { value: number; color: string }[] }

const previewKey = (id: number) => `fcri.graph.preview.${id}`

function readGraphPreview(id: number): GraphPreview | null {
  try {
    const saved = JSON.parse(localStorage.getItem(previewKey(id)) ?? 'null')
    return saved && Array.isArray(saved.points) ? saved : null
  } catch {
    return null
  }
}

/** Saved by the graph builder whenever its chart changes. */
export function saveGraphPreview(id: number, preview: GraphPreview) {
  try {
    localStorage.setItem(previewKey(id), JSON.stringify(preview))
    window.dispatchEvent(new Event(GRAPH_SESSIONS_EVENT))
  } catch { /* private window: the card keeps its plain picture */ }
}

export default function GraphDashboard({
  onOpen,
}: {
  onOpen: (id: number) => void
}) {
  const [sessions, setSessions] = useState<GraphSession[]>(readSessions)
  const [search, setSearch] = useState('')
  const [highlightedId, setHighlightedId] = useState<number | null>(null)
  const cardRefs = useRef<Record<number, HTMLElement | null>>({})

  useEffect(() => {
    const refresh = () => setSessions(readSessions())
    window.addEventListener('storage', refresh)
    window.addEventListener(GRAPH_SESSIONS_EVENT, refresh)
    return () => {
      window.removeEventListener('storage', refresh)
      window.removeEventListener(GRAPH_SESSIONS_EVENT, refresh)
    }
  }, [])

  function createSession() {
    const now = new Date().toISOString()
    const id = Date.now()
    const session = { id, title: `Graph ${sessions.length + 1}`, updatedAt: now }
    upsertGraphSession(session)
    setSessions(current => [session, ...current])
    onOpen(id)
  }

  function deleteSession(id: number) {
    removeGraphSession(id)
    setSessions(current => current.filter(session => session.id !== id))
  }

  function renameSession(id: number, title: string) {
    const nextTitle = title.trim() || 'Untitled Graph'
    const session = sessions.find(item => item.id === id)
    if (!session) return
    const next = { ...session, title: nextTitle, updatedAt: new Date().toISOString() }
    // Saved graph first: the sessions event re-reads titles from it
    const saved = JSON.parse(localStorage.getItem(`fcri.graph.session.${id}`) ?? 'null')
    if (saved?.workspace) {
      saved.workspace.title = nextTitle
      localStorage.setItem(`fcri.graph.session.${id}`, JSON.stringify(saved))
    }
    upsertGraphSession(next)
    setSessions(current => current.map(item => item.id === id ? next : item))
  }

  useEffect(() => {
    const term = search.trim().toLowerCase()
    const match = term ? sessions.find(session => session.title.toLowerCase().includes(term)) : undefined
    setHighlightedId(match?.id ?? null)
    if (match) {
      requestAnimationFrame(() => cardRefs.current[match.id]?.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' }))
    }
  }, [search, sessions])

  return <div className="graph-dashboard">
    {/* Title placed and sized like the Database's (icon, name, count), with the search centered; no header bar */}
    <div className="graph-dashboard-top">
      <div className="graph-dashboard-title">
        <span className="sheet-lead is-brand" aria-hidden="true"><LineChart className="h-4 w-4" /></span>
        <div className="sheet-heading">
          <h1 className="sheet-title">Graphs</h1>
          <div className="sheet-subtitle">{sessions.length === 1 ? '1 graph' : `${sessions.length} graphs`}</div>
        </div>
      </div>
      <div className="graph-dashboard-search" data-tour="graphs-search">
        <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" aria-hidden="true" />
        <input type="search" className="sheet-search" aria-label="Search graphs by title" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search graphs by title" />
      </div>
    </div>

    <main className="graph-dashboard-content">
      <section className="graph-session-grid" aria-label="Graphs">
        <button type="button" className="new-graph-card" onClick={createSession} data-tour="graphs-new">
          <span className="new-graph-icon" aria-hidden="true">+</span>
          <strong>New graph</strong>
        </button>

        {sessions.map(session => <article
          className={`saved-graph-card${highlightedId === session.id ? ' is-search-match' : ''}`}
          key={session.id}
          ref={element => { cardRefs.current[session.id] = element }}
        >
          <button type="button" className="saved-graph-open" aria-label={`Open ${session.title}`} onClick={() => onOpen(session.id)}>
            <GraphThumbnail preview={readGraphPreview(session.id)} />
          </button>
          <input className="saved-graph-title" aria-label={`Rename ${session.title}`} value={session.title} onChange={event => renameSession(session.id, event.target.value)} onClick={event => event.stopPropagation()} onBlur={event => renameSession(session.id, event.target.value)} />
          <button type="button" className="saved-graph-delete" aria-label={`Delete ${session.title}`} onClick={() => deleteSession(session.id)}>×</button>
        </article>)}
      </section>
      {search && highlightedId === null && <p className="graph-dashboard-empty">No graphs found.</p>}
    </main>
  </div>
}

const W = 200
const H = 100
const PAD = 12

/** Mini version of the graph (bar, line or pie) from its saved values; the database picture until it has data. */
function GraphThumbnail({ preview }: { preview: GraphPreview | null }) {
  const points = preview?.points.filter(point => Number.isFinite(point.value) && point.value >= 0) ?? []
  const max = Math.max(...points.map(point => point.value), 0)
  if (!preview || !points.length || max <= 0) {
    return <span className="saved-graph-preview preview-database" aria-hidden="true">
      <Database className="preview-database-icon" strokeWidth={1.5} />
    </span>
  }
  const base = H - PAD
  const y = (value: number) => base - (value / max) * (H - PAD * 2)
  const step = (W - PAD * 2) / points.length
  let marks
  if (preview.kind === 'pie') {
    const total = points.reduce((sum, point) => sum + point.value, 0)
    const r = H / 2 - PAD / 2
    let angle = -Math.PI / 2
    marks = points.map((point, index) => {
      const sweep = (point.value / total) * Math.PI * 2
      if (sweep >= Math.PI * 2 - 1e-6) return <circle key={index} cx={W / 2} cy={H / 2} r={r} fill={point.color} />
      const start = angle
      angle += sweep
      const [x1, y1, x2, y2] = [Math.cos(start), Math.sin(start), Math.cos(angle), Math.sin(angle)].map((v, i) => (i % 2 ? H / 2 : W / 2) + v * r)
      return <path key={index} d={`M${W / 2},${H / 2} L${x1},${y1} A${r},${r} 0 ${sweep > Math.PI ? 1 : 0} 1 ${x2},${y2} Z`} fill={point.color} stroke="#fff" strokeWidth={1} />
    })
  } else if (preview.kind === 'line') {
    const xy = points.map((point, index) => [PAD + step * (index + 0.5), y(point.value)] as const)
    marks = <>
      <polyline points={xy.map(([x, yy]) => `${x},${yy}`).join(' ')} fill="none" stroke={points[0].color} strokeWidth={2} strokeLinejoin="round" />
      {xy.map(([x, yy], index) => <circle key={index} cx={x} cy={yy} r={2.5} fill={points[index].color} />)}
    </>
  } else {
    const width = Math.max(step * 0.7, 1)
    marks = points.map((point, index) => <rect key={index} x={PAD + step * index + (step - width) / 2} y={y(point.value)} width={width} height={base - y(point.value)} rx={1.5} fill={point.color} />)
  }
  return <span className="saved-graph-preview" aria-hidden="true">
    <svg className="saved-graph-thumbnail" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet">
      {preview.kind !== 'pie' && <line x1={PAD} x2={W - PAD} y1={base} y2={base} stroke="#cbd5e1" strokeWidth={1} />}
      {marks}
    </svg>
  </span>
}

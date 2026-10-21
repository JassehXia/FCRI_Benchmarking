import { useEffect, useRef, useState } from 'react'

export type GraphSession = {
  id: number
  title: string
  updatedAt: string
  chartKind?: 'bar' | 'line' | 'pie'
  groupBy?: string
  yAxis?: string
}

const SESSIONS_KEY = 'fcri.graph.sessions'

function readSessions(): GraphSession[] {
  try {
    const saved = JSON.parse(localStorage.getItem(SESSIONS_KEY) ?? '[]')
    if (!Array.isArray(saved)) return []
    return saved.map(session => {
      try {
        const workspace = JSON.parse(localStorage.getItem(`fcri.graph.session.${session.id}`) ?? 'null')?.workspace
        return workspace ? {
          ...session,
          title: workspace.title || session.title,
          chartKind: workspace.chartKind || session.chartKind,
          groupBy: workspace.groupBy || session.groupBy,
          yAxis: workspace.yAxis || session.yAxis,
        } : session
      } catch {
        return session
      }
    })
  } catch {
    return []
  }
}

export function getGraphSession(id: number): GraphSession | undefined {
  return readSessions().find(session => session.id === id)
}

function writeSessions(sessions: GraphSession[]) {
  localStorage.setItem(SESSIONS_KEY, JSON.stringify(sessions))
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
    return () => window.removeEventListener('storage', refresh)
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
    const nextTitle = title.trim() || 'Untitled graph'
    const session = sessions.find(item => item.id === id)
    if (!session) return
    const next = { ...session, title: nextTitle, updatedAt: new Date().toISOString() }
    upsertGraphSession(next)
    setSessions(current => current.map(item => item.id === id ? next : item))
    const saved = JSON.parse(localStorage.getItem(`fcri.graph.session.${id}`) ?? 'null')
    if (saved?.workspace) {
      saved.workspace.title = nextTitle
      localStorage.setItem(`fcri.graph.session.${id}`, JSON.stringify(saved))
    }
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
    <header className="graph-dashboard-header">
      <div className="graph-dashboard-heading">
        <label className="graph-search">
          <span>Search graphs</span>
          <input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search by title" />
        </label>
      </div>
    </header>

    <main className="graph-dashboard-content">
      <section className="graph-session-grid" aria-label="Saved graph sessions">
        <button type="button" className="new-graph-card" onClick={createSession}>
          <span className="new-graph-icon" aria-hidden="true">+</span>
          <strong>New graph</strong>
        </button>

        {sessions.map(session => <article
          className={`saved-graph-card${highlightedId === session.id ? ' is-search-match' : ''}`}
          key={session.id}
          ref={element => { cardRefs.current[session.id] = element }}
        >
          <button type="button" className="saved-graph-open" aria-label={`Open ${session.title}`} onClick={() => onOpen(session.id)}>
            <GraphPreview session={session} />
          </button>
          <input className="saved-graph-title" aria-label={`Rename ${session.title}`} value={session.title} onChange={event => renameSession(session.id, event.target.value)} onClick={event => event.stopPropagation()} onBlur={event => renameSession(session.id, event.target.value)} />
          <button type="button" className="saved-graph-delete" aria-label={`Delete ${session.title}`} onClick={() => deleteSession(session.id)}>×</button>
        </article>)}
      </section>
      {search && highlightedId === null && <p className="graph-dashboard-empty">No graphs found.</p>}
    </main>
  </div>
}

function GraphPreview({ session }: { session: GraphSession }) {
  return <span className={`saved-graph-preview preview-${session.chartKind ?? 'bar'}`} aria-hidden="true">
    {session.chartKind === 'pie'
      ? <span className="preview-pie" />
      : <><span className="preview-axis" /><span className="preview-mark mark-one" /><span className="preview-mark mark-two" /><span className="preview-mark mark-three" /></>}
  </span>
}


import { useMemo, useState, useEffect } from 'react'
import { Check, AlertTriangle, Info, MessageSquareQuote, Plus, X } from 'lucide-react'
import SheetHeader from './SheetHeader'
import { SCRAPE_FINISHED } from './components/chat/chatStore'

export type Verbatim = {
  id: string
  make: string
  model: string
  year?: string
  trim?: string
  topic: 'cushion' | 'lumbar' | 'thermal' | 'second_row' | 'passenger' | 'durability'
  sentiment: 'positive' | 'negative' | 'neutral'
  sourceType: 'forum' | 'edmunds' | 'video' | 'owner' | 'internal' | 'expert'
  sourceName: string
  sourceUrl?: string
  quote: string
  context: string
  date: string
  manual?: boolean
}

const TOPIC_LABELS: Record<Verbatim['topic'], string> = {
  cushion: 'Cushion Firmness & Thigh Support',
  lumbar: 'Lumbar & Spinal Support',
  thermal: 'Heated & Ventilated Performance',
  second_row: '2nd Row Comfort & Recline',
  passenger: 'Passenger Height & Power Adjust',
  durability: 'Materials, Trim & Durability',
}

export default function VerbatimsPage({
  initialTopic,
  initialSentiment,
  initialMake,
  initialModel,
  initialYear,
}: {
  initialTopic?: string
  initialSentiment?: string
  initialMake?: string
  initialModel?: string
  initialYear?: string
} = {}) {
  const [verbatims, setVerbatims] = useState<Verbatim[]>(() => {
    try {
      const stored = localStorage.getItem('fcri_user_verbatims')
      const entries = JSON.parse(stored ?? '[]')
      if (Array.isArray(entries)) return entries.map(v => ({ ...v, manual: true }))
    } catch { /* local entries are unavailable */ }
    return []
  })

  const [selectedMake, setSelectedMake] = useState(initialMake ?? '')
  const [selectedModel, setSelectedModel] = useState(initialModel ?? '')
  const [selectedYear, setSelectedYear] = useState(initialYear ?? '')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)
  useEffect(() => { setSelectedMake(initialMake ?? '') }, [initialMake])
  useEffect(() => { setSelectedModel(initialModel ?? '') }, [initialModel])
  useEffect(() => { setSelectedYear(initialYear ?? '') }, [initialYear])
  useEffect(() => {
    const reload = () => setRefresh(n => n + 1)
    window.addEventListener(SCRAPE_FINISHED, reload)
    return () => window.removeEventListener(SCRAPE_FINISHED, reload)
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    ;(async () => {
      setLoading(true)
      setError('')
      try {
        const collected: Verbatim[] = []
        for (;;) {
          const response = await fetch(`/api/verbatims?offset=${collected.length}&limit=500&market=US`, { signal: controller.signal })
          if (!response.ok) throw new Error('Could not load saved feedback. Check the connection and verbatim database setup.')
          const { rows } = await response.json()
          if (!Array.isArray(rows)) throw new Error('Invalid feedback response')
          collected.push(...rows.map(r => ({ id: r.id, make: r.maker, model: r.model, year: r.my,
            trim: r.trim, topic: r.topic, sentiment: r.sentiment, sourceType: r.source_category,
            sourceName: r.source_name, sourceUrl: r.source_url, quote: r.quote,
            context: r.identity_excerpt, date: r.publication_date ?? '', manual: false })))
          if (rows.length < 500) break
        }
        if (!controller.signal.aborted) setVerbatims(previous => [...collected, ...previous.filter(v => v.manual)])
      } catch (err) {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : String(err))
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    })()
    return () => controller.abort()
  }, [refresh])
  const [selectedTopic, setSelectedTopic] = useState(initialTopic ?? '')
  const [selectedSentiment, setSelectedSentiment] = useState(initialSentiment ?? '')

  useEffect(() => {
    if (initialTopic !== undefined) setSelectedTopic(initialTopic)
  }, [initialTopic])

  useEffect(() => {
    if (initialSentiment !== undefined) setSelectedSentiment(initialSentiment)
  }, [initialSentiment])
  const [searchTerm, setSearchTerm] = useState('')
  const [showAddModal, setShowAddModal] = useState(false)

  // New verbatim draft form state
  const [draft, setDraft] = useState<Partial<Verbatim>>({
    make: 'Honda',
    model: 'CR-V',
    year: '2025',
    trim: 'Sport Touring',
    topic: 'cushion',
    sentiment: 'positive',
    sourceType: 'forum',
    sourceName: '',
    quote: '',
    context: '',
  })

  const makes = useMemo(() => [...new Set(verbatims.map(v => v.make))].sort(), [verbatims])
  const models = useMemo(() => [...new Set(verbatims.filter(v => !selectedMake || v.make.toUpperCase() === selectedMake.toUpperCase()).map(v => v.model))].sort(), [verbatims, selectedMake])
  const years = useMemo(() => [...new Set(verbatims.map(v => v.year).filter((y): y is string => !!y))].sort().reverse(), [verbatims])

  const filtered = useMemo(() => {
    return verbatims.filter(v => {
      if (selectedMake && v.make.toUpperCase() !== selectedMake.toUpperCase()) return false
      if (selectedModel && v.model.toUpperCase() !== selectedModel.toUpperCase()) return false
      if (selectedYear && v.year !== selectedYear) return false
      if (selectedTopic && v.topic !== selectedTopic) return false
      if (selectedSentiment && v.sentiment !== selectedSentiment) return false
      if (searchTerm) {
        const term = searchTerm.toLowerCase()
        const text = `${v.make} ${v.model} ${v.trim} ${v.quote} ${v.context} ${v.sourceName}`.toLowerCase()
        if (!text.includes(term)) return false
      }
      return true
    })
  }, [verbatims, selectedMake, selectedModel, selectedYear, selectedTopic, selectedSentiment, searchTerm])

  const stats = useMemo(() => {
    const saved = filtered.filter(v => !v.manual)
    const total = saved.length
    const pos = saved.filter(v => v.sentiment === 'positive').length
    const neg = saved.filter(v => v.sentiment === 'negative').length
    const neu = saved.filter(v => v.sentiment === 'neutral').length
    return { total, pos, neg, neu, posPct: total ? Math.round((pos / total) * 100) : 0 }
  }, [filtered])

  function handleSaveDraft(e: React.FormEvent) {
    e.preventDefault()
    if (!draft.quote?.trim() || !draft.make?.trim() || !draft.model?.trim()) return
    const newEntry: Verbatim = {
      id: `custom_${Date.now()}`,
      manual: true,
      make: draft.make!,
      model: draft.model!,
      year: draft.year || '2025',
      trim: draft.trim || 'Standard',
      topic: (draft.topic as Verbatim['topic']) || 'cushion',
      sentiment: (draft.sentiment as Verbatim['sentiment']) || 'positive',
      sourceType: (draft.sourceType as Verbatim['sourceType']) || 'internal',
      sourceName: draft.sourceName?.trim() || 'Internal Engineering Review',
      quote: draft.quote!.trim(),
      context: draft.context?.trim() || 'Seat comfort feedback',
      date: new Date().toISOString().slice(0, 10),
    }

    const updated = [newEntry, ...verbatims]
    setVerbatims(updated)
    try {
      const customs = updated.filter(v => v.id.startsWith('custom_'))
      localStorage.setItem('fcri_user_verbatims', JSON.stringify(customs))
    } catch { /* ignore */ }

    setShowAddModal(false)
    setDraft({ make: 'Honda', model: 'CR-V', year: '2025', trim: '', topic: 'cushion', sentiment: 'positive', sourceType: 'forum', sourceName: '', quote: '', context: '' })
  }

  return (
    <div className="page-sheet min-h-full bg-[#f8fafc] text-slate-800">
      {/* Heading: same white bar as Insights, Graphs and Wins and Losses */}
      <SheetHeader
        leading={{ icon: <MessageSquareQuote className="h-4 w-4" aria-hidden="true" />, label: 'Voice of Customer', tone: 'brand' }}
        title="Voice of Customer"
        subtitle={`${stats.total} collected verbatims · owner feedback and press reviews on seat comfort`}
        actions={<button type="button" className="sheet-action is-primary" onClick={() => setShowAddModal(true)}>
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Add Verbatim Quote</span>
        </button>}
      />
      <main className="max-w-6xl mx-auto px-4 sm:px-8 py-6">

        {/* KPI Summary Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
          <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
            <p className="text-xs text-slate-500 font-medium">Total Feedback</p>
            <p className="text-2xl font-bold text-slate-900 mt-1">{stats.total}</p>
          </div>
          <div className="bg-white p-3.5 rounded-xl border border-emerald-200 bg-emerald-50/20 shadow-xs">
            <p className="text-xs text-emerald-700 font-semibold">Positive Sentiment</p>
            <p className="text-2xl font-bold text-emerald-700 mt-1">{stats.pos} <span className="text-xs font-normal">({stats.posPct}%)</span></p>
          </div>
          <div className="bg-white p-3.5 rounded-xl border border-rose-200 bg-rose-50/20 shadow-xs">
            <p className="text-xs text-rose-700 font-semibold">Pain Points / Criticism</p>
            <p className="text-2xl font-bold text-rose-700 mt-1">{stats.neg}</p>
          </div>
          <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
            <p className="text-xs text-slate-500 font-medium">Neutral / Observations</p>
            <p className="text-2xl font-bold text-slate-700 mt-1">{stats.neu}</p>
          </div>
        </div>

        {/* Filter Bar */}
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs mb-6 flex flex-wrap items-center justify-between gap-3">
          <div className="flex w-full min-w-0 flex-wrap items-center gap-3">
            <label className="text-xs font-medium text-slate-600 flex min-w-0 max-w-full items-center gap-1.5">
              <span>Make:</span>
              <select
                value={selectedMake}
                onChange={e => setSelectedMake(e.target.value)}
                className="min-w-0 max-w-full border border-slate-300 rounded-md px-2 py-1 text-sm bg-slate-50"
              >
                <option value="">All Makes</option>
                {selectedMake && !makes.includes(selectedMake) && <option value={selectedMake}>{selectedMake}</option>}
                {makes.map(m => <option key={m} value={m}>{m}</option>)}
              </select>
            </label>

            <label className="text-xs font-medium text-slate-600 flex min-w-0 max-w-full items-center gap-1.5">
              <span>Model:</span>
              <select aria-label="Model" value={selectedModel} onChange={e => setSelectedModel(e.target.value)} className="min-w-0 max-w-full border border-slate-300 rounded-md px-2 py-1 text-sm bg-slate-50">
                <option value="">All Models</option>
                {selectedModel && !models.includes(selectedModel) && <option value={selectedModel}>{selectedModel}</option>}
                {models.map(m => <option key={m} value={m}>{m}</option>)}
              </select>
            </label>
            <label className="text-xs font-medium text-slate-600 flex min-w-0 max-w-full items-center gap-1.5">
              <span>Year:</span>
              <select aria-label="Year" value={selectedYear} onChange={e => setSelectedYear(e.target.value)} className="min-w-0 max-w-full border border-slate-300 rounded-md px-2 py-1 text-sm bg-slate-50">
                <option value="">All Years</option>
                {selectedYear && !years.includes(selectedYear) && <option value={selectedYear}>{selectedYear}</option>}
                {years.map(y => <option key={y} value={y}>{y}</option>)}
              </select>
            </label>
            <label className="text-xs font-medium text-slate-600 flex min-w-0 max-w-full items-center gap-1.5">
              <span>Topic:</span>
              <select
                value={selectedTopic}
                onChange={e => setSelectedTopic(e.target.value)}
                className="min-w-0 max-w-full border border-slate-300 rounded-md px-2 py-1 text-sm bg-slate-50"
              >
                <option value="">All Topics</option>
                {Object.entries(TOPIC_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>{label}</option>
                ))}
              </select>
            </label>

            <label className="text-xs font-medium text-slate-600 flex min-w-0 max-w-full items-center gap-1.5">
              <span>Sentiment:</span>
              <select
                value={selectedSentiment}
                onChange={e => setSelectedSentiment(e.target.value)}
                className="min-w-0 max-w-full border border-slate-300 rounded-md px-2 py-1 text-sm bg-slate-50"
              >
                <option value="">All Sentiments</option>
                <option value="positive">Positive</option>
                <option value="negative">Pain Point (Negative)</option>
                <option value="neutral">Neutral</option>
              </select>
            </label>
          </div>

          <div className="flex min-w-0 items-center gap-2 w-full sm:w-auto">
            <input
                type="text"
                aria-label="Search feedback"
              placeholder="Search quotes, trims, topics…"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              className="w-full min-w-0 sm:w-64 border border-slate-300 rounded-lg px-3 py-1.5 text-sm bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            {(selectedMake || selectedModel || selectedYear || selectedTopic || selectedSentiment || searchTerm) && (
              <button
                onClick={() => { setSelectedMake(''); setSelectedModel(''); setSelectedYear(''); setSelectedTopic(''); setSelectedSentiment(''); setSearchTerm('') }}
                className="text-xs text-slate-500 hover:text-slate-800 underline whitespace-nowrap cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>
        </div>

        {loading && <p role="status" className="text-sm text-slate-600 mb-4">Loading saved feedback…</p>}
        {error && <div role="alert" className="text-sm text-rose-700 mb-4">{error} <button type="button" className="underline" onClick={() => setRefresh(n => n + 1)}>Retry</button></div>}
        <p className="text-xs text-slate-500 mb-4">Counts include collected sources only. Manually added quotes remain in this browser and are unverified.</p>
        {/* Verbatim Cards Grid */}
        <div className="grid gap-4 md:grid-cols-2">
          {filtered.map(v => (
            <div
              key={v.id}
              className="bg-white rounded-xl p-5 border border-slate-200 shadow-xs hover:shadow-md transition-shadow flex flex-col justify-between"
            >
              <div>
                <div className="flex items-start justify-between gap-2 mb-2.5">
                  <div>
                    <span className="font-bold text-slate-900 text-base">{v.make} {v.model}</span>
                    <span className="text-xs text-slate-500 ml-2">{v.year} {v.trim && `· ${v.trim}`}</span>
                  </div>
                  <span className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full border ${
                    v.sentiment === 'positive'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : v.sentiment === 'negative'
                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                      : 'bg-slate-100 text-slate-600 border-slate-200'
                  }`}>
                    {v.sentiment === 'positive' ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-600 shrink-0" />
                        <span>Positive</span>
                      </>
                    ) : v.sentiment === 'negative' ? (
                      <>
                        <AlertTriangle className="w-3 h-3 text-rose-600 shrink-0" />
                        <span>Pain Point</span>
                      </>
                    ) : (
                      <>
                        <Info className="w-3 h-3 text-slate-500 shrink-0" />
                        <span>Observation</span>
                      </>
                    )}
                  </span>
                </div>

                <div className="mb-3">
                  <span className="inline-block text-xs font-medium text-slate-700 bg-slate-100 px-2.5 py-0.5 rounded">
                    {TOPIC_LABELS[v.topic] ?? v.topic}
                  </span>
                </div>

                <blockquote className="border-l-3 border-[#c0392b]/70 pl-3.5 my-2.5 text-sm text-slate-800 italic leading-relaxed">
                  “{v.quote}”
                </blockquote>
              </div>

              <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                <div>
                  {v.sourceUrl && /^https?:\/\//i.test(v.sourceUrl)
                    ? <a className="font-medium text-blue-700 underline" href={v.sourceUrl} target="_blank" rel="noopener noreferrer">{v.sourceName}</a>
                    : <span className="font-medium text-slate-600">{v.sourceName}</span>}
                  <span className="block mt-1">{v.manual ? 'Manual · unverified' : v.sourceType === 'owner' ? 'Owner feedback' : 'Expert review'}</span>
                </div>
                <span>{v.date || 'Publication date unknown'}</span>
              </div>
            </div>
          ))}
        </div>

        {!loading && !error && filtered.length === 0 && (
          <div className="bg-white rounded-xl p-12 text-center border border-slate-200 mt-4">
            <p className="text-slate-500 text-sm">No verbatim feedback matches your filter criteria.</p>
            <button
              onClick={() => { setSelectedMake(''); setSelectedModel(''); setSelectedYear(''); setSelectedTopic(''); setSelectedSentiment(''); setSearchTerm('') }}
              className="mt-3 text-xs text-blue-600 hover:underline font-medium cursor-pointer"
            >
              Clear filters
            </button>
          </div>
        )}

        {/* Add Modal */}
        {showAddModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4">
            <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-200">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
                <h3 className="font-bold text-lg text-slate-900">Log Seat Verbatim / Customer Feedback</h3>
                <button onClick={() => setShowAddModal(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer p-1 rounded-md hover:bg-slate-100">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <form onSubmit={handleSaveDraft} className="space-y-3.5 text-sm">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Make *</label>
                    <input required value={draft.make} onChange={e => setDraft({ ...draft, make: e.target.value })} className="w-full border border-slate-300 rounded px-2.5 py-1.5 text-sm" placeholder="e.g. Honda" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Model *</label>
                    <input required value={draft.model} onChange={e => setDraft({ ...draft, model: e.target.value })} className="w-full border border-slate-300 rounded px-2.5 py-1.5 text-sm" placeholder="e.g. CR-V" />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Trim</label>
                    <input value={draft.trim} onChange={e => setDraft({ ...draft, trim: e.target.value })} className="w-full border border-slate-300 rounded px-2.5 py-1.5 text-sm" placeholder="e.g. Sport Touring" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Topic</label>
                    <select value={draft.topic} onChange={e => setDraft({ ...draft, topic: e.target.value as Verbatim['topic'] })} className="w-full border border-slate-300 rounded px-2 py-1.5 text-sm bg-white">
                      {Object.entries(TOPIC_LABELS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Sentiment</label>
                    <select value={draft.sentiment} onChange={e => setDraft({ ...draft, sentiment: e.target.value as Verbatim['sentiment'] })} className="w-full border border-slate-300 rounded px-2 py-1.5 text-sm bg-white">
                      <option value="positive">Positive</option>
                      <option value="negative">Pain Point / Negative</option>
                      <option value="neutral">Neutral Observation</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Source Name</label>
                    <input value={draft.sourceName} onChange={e => setDraft({ ...draft, sourceName: e.target.value })} className="w-full border border-slate-300 rounded px-2.5 py-1.5 text-sm" placeholder="e.g. Edmunds / Reddit / Road Test" />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Verbatim Quote *</label>
                  <textarea required rows={3} value={draft.quote} onChange={e => setDraft({ ...draft, quote: e.target.value })} className="w-full border border-slate-300 rounded px-2.5 py-1.5 text-sm" placeholder="Exact quote from owner or reviewer…" />
                </div>

                <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                  <button type="button" onClick={() => setShowAddModal(false)} className="px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-100 rounded cursor-pointer">Cancel</button>
                  <button type="submit" className="px-4 py-1.5 text-xs bg-[#c0392b] text-white font-semibold rounded hover:bg-[#a83225] cursor-pointer">Save Verbatim</button>
                </div>
              </form>
            </div>
          </div>
        )}
      </main>
    </div>
  )
}


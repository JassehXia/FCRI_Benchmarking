import { useMemo, useState, useEffect } from 'react'
import { Check, AlertTriangle, Info, X } from 'lucide-react'

export type Verbatim = {
  id: string
  make: string
  model: string
  year?: string
  trim?: string
  topic: 'cushion' | 'lumbar' | 'thermal' | 'second_row' | 'passenger' | 'durability'
  sentiment: 'positive' | 'negative' | 'neutral'
  sourceType: 'forum' | 'edmunds' | 'video' | 'owner' | 'internal'
  sourceName: string
  sourceUrl?: string
  quote: string
  context: string
  date: string
}

const DEFAULT_VERBATIMS: Verbatim[] = [
  {
    id: 'v1',
    make: 'Toyota',
    model: 'RAV4',
    year: '2025',
    trim: 'XLE / Limited',
    topic: 'passenger',
    sentiment: 'negative',
    sourceType: 'forum',
    sourceName: 'Reddit r/rav4club',
    quote: 'The passenger seat sitting so low without any height adjustment on lower and mid trims is my wife’s biggest complaint. On 4+ hour road trips, her legs fall asleep.',
    context: 'Front passenger comfort on road trips',
    date: '2025-01-14',
  },
  {
    id: 'v2',
    make: 'Toyota',
    model: 'RAV4',
    year: '2025',
    trim: 'Limited',
    topic: 'thermal',
    sentiment: 'positive',
    sourceType: 'edmunds',
    sourceName: 'Edmunds Owner Reviews',
    quote: 'The heated and ventilated front seats work remarkably fast. Even on 95°F summer days in Phoenix, the ventilation cools down the seat surface within 90 seconds.',
    context: 'Thermal climate responsiveness',
    date: '2025-02-02',
  },
  {
    id: 'v3',
    make: 'Toyota',
    model: 'RAV4',
    year: '2025',
    trim: 'XSE Hybrid',
    topic: 'cushion',
    sentiment: 'negative',
    sourceType: 'video',
    sourceName: 'Car Confections Road Test',
    quote: 'The bottom cushion padding on the RAV4 feels fairly firm and slab-like compared to the plush contouring in the CR-V. Thigh support could be improved for taller drivers.',
    context: 'Long-term seat cushion ergonomics',
    date: '2024-11-20',
  },
  {
    id: 'v4',
    make: 'Honda',
    model: 'CR-V',
    year: '2025',
    trim: 'EX-L / Sport Touring',
    topic: 'cushion',
    sentiment: 'positive',
    sourceType: 'owner',
    sourceName: 'HondaTech Forums',
    quote: 'The body-stabilizing seat design Honda introduced is a genuine game changer. I drove 650 miles from Columbus to Atlanta without the usual lower back stiffness.',
    context: 'Body Stabilizing Seat architecture feedback',
    date: '2025-01-28',
  },
  {
    id: 'v5',
    make: 'Honda',
    model: 'CR-V',
    year: '2025',
    trim: 'Sport-L',
    topic: 'second_row',
    sentiment: 'positive',
    sourceType: 'edmunds',
    sourceName: 'Edmunds Expert Review',
    quote: 'Second-row passenger comfort is class-leading. The 8-stage recline mechanism allows rear occupants to find a genuinely relaxing position on long journeys.',
    context: 'Rear seat recline and passenger legroom',
    date: '2024-12-10',
  },
  {
    id: 'v6',
    make: 'Honda',
    model: 'CR-V',
    year: '2025',
    trim: 'Sport Hybrid',
    topic: 'thermal',
    sentiment: 'neutral',
    sourceType: 'forum',
    sourceName: 'CR-V Owners Club',
    quote: 'Seat heaters are strong, but locking ventilated seats strictly to the top Sport Touring trim puts Honda at a competitive disadvantage against Hyundai and Kia.',
    context: 'Feature availability across trim tiers',
    date: '2025-02-18',
  },
  {
    id: 'v7',
    make: 'Subaru',
    model: 'Forester',
    year: '2025',
    trim: 'Touring',
    topic: 'lumbar',
    sentiment: 'positive',
    sourceType: 'edmunds',
    sourceName: 'MotorTrend Long-Term Test',
    quote: 'Subaru nailed the lumbar adjustment range on the new Forester. The seat rails are attached directly to the chassis, reducing body shake over rough gravel roads.',
    context: 'Chassis-mounted seat structure rigidity',
    date: '2025-01-05',
  },
  {
    id: 'v8',
    make: 'Mazda',
    model: 'CX-50',
    year: '2025',
    trim: 'Turbo Premium Plus',
    topic: 'cushion',
    sentiment: 'negative',
    sourceType: 'forum',
    sourceName: 'CX50 Forums',
    quote: 'The seat bolster wings look sporty and hold you well around corners, but the narrow center strip can pinch your thighs if you have a wider athletic build.',
    context: 'Side bolster tightness and lateral support',
    date: '2025-02-11',
  },
  {
    id: 'v9',
    make: 'Hyundai',
    model: 'Tucson',
    year: '2025',
    trim: 'Limited',
    topic: 'second_row',
    sentiment: 'positive',
    sourceType: 'video',
    sourceName: 'TheStraightPipes Review',
    quote: 'Rear seat space is huge and having heated outboard 2nd row seats as standard on Limited gives it near-luxury executive vibes at a mainstream price tag.',
    context: '2nd row seat heating feature penetration',
    date: '2025-01-30',
  },
]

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
}: {
  initialTopic?: string
  initialSentiment?: string
} = {}) {
  const [verbatims, setVerbatims] = useState<Verbatim[]>(() => {
    try {
      const stored = localStorage.getItem('fcri_user_verbatims')
      if (stored) return [...DEFAULT_VERBATIMS, ...JSON.parse(stored)]
    } catch { /* use defaults */ }
    return DEFAULT_VERBATIMS
  })

  const [selectedMake, setSelectedMake] = useState('')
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

  const filtered = useMemo(() => {
    return verbatims.filter(v => {
      if (selectedMake && v.make !== selectedMake) return false
      if (selectedTopic && v.topic !== selectedTopic) return false
      if (selectedSentiment && v.sentiment !== selectedSentiment) return false
      if (searchTerm) {
        const term = searchTerm.toLowerCase()
        const text = `${v.make} ${v.model} ${v.trim} ${v.quote} ${v.context} ${v.sourceName}`.toLowerCase()
        if (!text.includes(term)) return false
      }
      return true
    })
  }, [verbatims, selectedMake, selectedTopic, selectedSentiment, searchTerm])

  const stats = useMemo(() => {
    const total = filtered.length
    const pos = filtered.filter(v => v.sentiment === 'positive').length
    const neg = filtered.filter(v => v.sentiment === 'negative').length
    const neu = filtered.filter(v => v.sentiment === 'neutral').length
    return { total, pos, neg, neu, posPct: total ? Math.round((pos / total) * 100) : 0 }
  }, [filtered])

  function handleSaveDraft(e: React.FormEvent) {
    e.preventDefault()
    if (!draft.quote?.trim() || !draft.make?.trim() || !draft.model?.trim()) return
    const newEntry: Verbatim = {
      id: `custom_${Date.now()}`,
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
    <div className="min-h-screen bg-[#f8fafc] text-slate-800">
      <main className="max-w-6xl mx-auto px-4 sm:px-8 py-8">
        {/* Header & Controls */}
        <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#c0392b] font-mono">FC/RI · Voice of Customer</span>
              <span className="text-xs bg-slate-200 text-slate-700 px-2 py-0.5 rounded-full font-medium">{stats.total} verbatims indexed</span>
            </div>
            <h1 className="text-3xl font-bold tracking-tight text-slate-900">Seat Verbatims & Reviews</h1>
            <p className="text-sm text-slate-600 mt-1 max-w-2xl">
              Real owner feedback and automotive press verbatims from Edmunds, Reddit, enthusiast forums, and road tests on seat ergonomics, cushioning, heat/vent, and rear passenger comfort.
            </p>
          </div>
          <button
            onClick={() => setShowAddModal(true)}
            className="flex items-center gap-2 px-4 py-2 bg-[#c0392b] text-white rounded-lg text-sm font-semibold hover:bg-[#a83225] shadow-sm transition-colors cursor-pointer"
          >
            <span>+ Add Verbatim Quote</span>
          </button>
        </div>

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
          <div className="flex flex-wrap items-center gap-3">
            <label className="text-xs font-medium text-slate-600 flex items-center gap-1.5">
              <span>Make:</span>
              <select
                value={selectedMake}
                onChange={e => setSelectedMake(e.target.value)}
                className="border border-slate-300 rounded-md px-2 py-1 text-sm bg-slate-50"
              >
                <option value="">All Makes</option>
                {makes.map(m => <option key={m} value={m}>{m}</option>)}
              </select>
            </label>

            <label className="text-xs font-medium text-slate-600 flex items-center gap-1.5">
              <span>Topic:</span>
              <select
                value={selectedTopic}
                onChange={e => setSelectedTopic(e.target.value)}
                className="border border-slate-300 rounded-md px-2 py-1 text-sm bg-slate-50"
              >
                <option value="">All Topics</option>
                {Object.entries(TOPIC_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>{label}</option>
                ))}
              </select>
            </label>

            <label className="text-xs font-medium text-slate-600 flex items-center gap-1.5">
              <span>Sentiment:</span>
              <select
                value={selectedSentiment}
                onChange={e => setSelectedSentiment(e.target.value)}
                className="border border-slate-300 rounded-md px-2 py-1 text-sm bg-slate-50"
              >
                <option value="">All Sentiments</option>
                <option value="positive">Positive</option>
                <option value="negative">Pain Point (Negative)</option>
                <option value="neutral">Neutral</option>
              </select>
            </label>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <input
              type="text"
              placeholder="Search quotes, trims, topics…"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              className="w-full sm:w-64 border border-slate-300 rounded-lg px-3 py-1.5 text-sm bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            {(selectedMake || selectedTopic || selectedSentiment || searchTerm) && (
              <button
                onClick={() => { setSelectedMake(''); setSelectedTopic(''); setSelectedSentiment(''); setSearchTerm('') }}
                className="text-xs text-slate-500 hover:text-slate-800 underline whitespace-nowrap cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>
        </div>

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
                <span className="font-medium text-slate-600">{v.sourceName}</span>
                <span>{v.date}</span>
              </div>
            </div>
          ))}
        </div>

        {filtered.length === 0 && (
          <div className="bg-white rounded-xl p-12 text-center border border-slate-200 mt-4">
            <p className="text-slate-500 text-sm">No verbatim feedback matches your filter criteria.</p>
            <button
              onClick={() => { setSelectedMake(''); setSelectedTopic(''); setSelectedSentiment(''); setSearchTerm('') }}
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


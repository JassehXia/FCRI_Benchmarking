import { useEffect, useState } from 'react'
import { ChevronDown, ChevronRight, Globe, X } from 'lucide-react'

/** What the Start Scrape form collects; ChatbotSidebar turns it into a /api/agent/collect request. */
export type ScrapeForm = {
  brand: string
  model: string
  year: number
  url: string
  segment: string
  callBudget: number
  webSearch: boolean
  fillMissingOnly: boolean
}

// Same limits /api/agent/collect enforces, checked here so mistakes show before a request is sent.
const MIN_YEAR = 2010
const MAX_YEAR = 2028
const EMPTY: ScrapeForm = { brand: '', model: '', year: 2026, url: '', segment: '', callBudget: 16, webSearch: true, fillMissingOnly: true }

const inputClass = 'w-full bg-slate-900 border border-slate-800 text-white rounded-lg p-2 text-xs focus:border-blue-500 focus:outline-none'
const labelClass = 'block text-[11px] font-semibold text-slate-300 mb-1'

export default function StartScrapeModal({
  open,
  onClose,
  onSubmit,
  makes,
  segments,
}: {
  open: boolean
  onClose: () => void
  /** Rejects with the backend's reason when the run could not be started; the form stays open to show it. */
  onSubmit: (form: ScrapeForm) => Promise<void>
  makes: string[]
  segments: string[]
}) {
  const [form, setForm] = useState<ScrapeForm>(EMPTY)
  const [showAdvanced, setShowAdvanced] = useState(false)
  // Once a person types their own URL or segment, suggestions no longer replace it.
  const [urlEdited, setUrlEdited] = useState(false)
  const [segmentEdited, setSegmentEdited] = useState(false)
  const [urlSuggested, setUrlSuggested] = useState<'known' | 'guess' | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    setForm(EMPTY)
    setShowAdvanced(false)
    setUrlEdited(false)
    setSegmentEdited(false)
    setUrlSuggested(null)
    setSubmitting(false)
    setError('')
  }, [open])

  // Suggest the starting page the chatbot would use, shortly after brand and model stop changing.
  useEffect(() => {
    const brand = form.brand.trim(), model = form.model.trim()
    if (!open || urlEdited || !brand || !model) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/agent/suggest-url?brand=${encodeURIComponent(brand)}&model=${encodeURIComponent(model)}`, { signal: controller.signal })
        if (!res.ok) return
        const suggestion = await res.json() as { url: string, known: boolean, segment: string | null }
        setForm(f => ({ ...f, url: suggestion.url, segment: !segmentEdited && suggestion.segment ? suggestion.segment : f.segment }))
        setUrlSuggested(suggestion.known ? 'known' : 'guess')
      } catch { /* aborted or backend down: the URL can still be typed */ }
    }, 400)
    return () => { clearTimeout(timer); controller.abort() }
  }, [open, form.brand, form.model, urlEdited, segmentEdited])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !submitting) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, submitting, onClose])

  if (!open) return null

  const set = <K extends keyof ScrapeForm>(key: K, value: ScrapeForm[K]) => setForm(f => ({ ...f, [key]: value }))

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const url = form.url.trim()
    if (!form.brand.trim() || !form.model.trim()) return setError('Brand and model are required.')
    if (!Number.isInteger(form.year) || form.year < MIN_YEAR || form.year > MAX_YEAR) return setError(`Model year must be between ${MIN_YEAR} and ${MAX_YEAR}.`)
    if (!/^https?:\/\/\S+\.\S+/.test(url)) return setError('Starting URL must be a full web address, e.g. https://www.toyota.com/camry')
    setError('')
    setSubmitting(true)
    try {
      await onSubmit({ ...form, brand: form.brand.trim(), model: form.model.trim(), url, segment: form.segment.trim() })
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-2xs p-4">
      <div className="bg-slate-950 text-slate-300 rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-800 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between pb-3.5 border-b border-slate-800 mb-4">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 bg-blue-600/20 text-blue-400 rounded-lg border border-blue-500/30">
              <Globe className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-base text-white">Start a Scrape</h3>
              <p className="text-xs text-slate-400">Collect seat features for one vehicle from its official site</p>
            </div>
          </div>
          <button onClick={onClose} disabled={submitting} aria-label="Close" className="text-slate-400 hover:text-white cursor-pointer p-1 rounded-lg hover:bg-slate-900 transition-colors disabled:opacity-40">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-3.5 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelClass} htmlFor="scrape-brand">Brand *</label>
              <input id="scrape-brand" autoFocus list="scrape-brands" value={form.brand} onChange={e => set('brand', e.target.value)} className={inputClass} placeholder="e.g. Toyota" />
              <datalist id="scrape-brands">{makes.map(m => <option key={m} value={m} />)}</datalist>
            </div>
            <div>
              <label className={labelClass} htmlFor="scrape-model">Model *</label>
              <input id="scrape-model" value={form.model} onChange={e => set('model', e.target.value)} className={inputClass} placeholder="e.g. RAV4" />
            </div>
          </div>

          <div className="w-1/2 pr-1.5">
            <label className={labelClass} htmlFor="scrape-year">Model year *</label>
            <input id="scrape-year" type="number" min={MIN_YEAR} max={MAX_YEAR} value={form.year || ''} onChange={e => set('year', Number(e.target.value))} className={inputClass} />
          </div>

          <div>
            <label className={labelClass} htmlFor="scrape-url">Starting URL *</label>
            <input
              id="scrape-url"
              type="url"
              value={form.url}
              onChange={e => { set('url', e.target.value); setUrlEdited(true); setUrlSuggested(null) }}
              className={`${inputClass} font-mono`}
              placeholder="https://www.toyota.com/rav4"
            />
            <p className="mt-1 text-[10px] text-slate-500">
              {urlSuggested === 'known'
                ? 'Suggested from the saved vehicle list. Edit it if needed.'
                : urlSuggested === 'guess'
                ? 'Suggested from the brand\'s website. Check that it opens the right model page.'
                : 'The official page where the agent starts. Filled in automatically once brand and model are entered.'}
            </p>
          </div>

          <div className="border-t border-slate-800 pt-3">
            <button type="button" onClick={() => setShowAdvanced(s => !s)} className="flex items-center gap-1 text-[11px] font-semibold text-slate-400 hover:text-white cursor-pointer">
              {showAdvanced ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              <span>Advanced</span>
            </button>
            {showAdvanced && (
              <div className="mt-3 space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className={labelClass} htmlFor="scrape-segment">Segment</label>
                    <input id="scrape-segment" list="scrape-segments" value={form.segment} onChange={e => { set('segment', e.target.value); setSegmentEdited(true) }} className={inputClass} placeholder="e.g. MPV" />
                    <datalist id="scrape-segments">{segments.map(s => <option key={s} value={s} />)}</datalist>
                  </div>
                  <div>
                    <label className={labelClass} htmlFor="scrape-budget">Call budget</label>
                    <input id="scrape-budget" type="number" min={1} max={100} value={form.callBudget || ''} onChange={e => set('callBudget', Number(e.target.value))} className={inputClass} />
                  </div>
                </div>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={form.webSearch} onChange={e => set('webSearch', e.target.checked)} className="accent-blue-500" />
                  <span>Search the web for fields the official pages don't answer</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={form.fillMissingOnly} onChange={e => set('fillMissingOnly', e.target.checked)} className="accent-blue-500" />
                  <span>Only fill missing fields (keep values already collected)</span>
                </label>
              </div>
            )}
          </div>

          {error && <p role="alert" className="text-rose-300 bg-rose-950/60 border border-rose-800 rounded-lg px-3 py-2">{error}</p>}

          <div className="flex justify-end gap-2 pt-3.5 border-t border-slate-800">
            <button type="button" onClick={onClose} disabled={submitting} className="px-3.5 py-2 text-slate-400 hover:text-white rounded-lg hover:bg-slate-900 cursor-pointer transition-colors disabled:opacity-40">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-lg cursor-pointer transition-colors shadow-2xs disabled:opacity-60">
              {submitting ? 'Starting…' : 'Start Scrape'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

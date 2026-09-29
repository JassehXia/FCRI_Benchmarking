import { useEffect, useState } from 'react'

type Vehicle = { brand: string, model: string, year: string }
type Status = Record<string, unknown>
const DEFAULTS = { brand: 'Toyota', model: 'Camry', siteUrl: 'https://www.toyota.com/camry/features/', year: '2026' }
const saved = () => { try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem('collectionForm') || '{}') } } catch { return DEFAULTS } }

export default function CollectionPanel({ onComplete }: { onComplete: (vehicle: Vehicle) => void }) {
  const [form, setForm] = useState(saved)
  const [run, setRun] = useState<number | null>(() => Number(localStorage.getItem('collectionRun')) || null)
  const [status, setStatus] = useState<Status | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!run) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      try {
        const res = await fetch(`/api/agent/collections/${run}`)
        if (res.status === 404) { localStorage.removeItem('collectionRun'); setRun(null); return }
        if (!res.ok) throw new Error('Unable to read collection status')
        const data = await res.json()
        if (cancelled) return
        setStatus(data)
        const request = (data.request || {}) as Status
        if (['success', 'partial', 'failed'].includes(data.status)) {
          setBusy(false)
          onComplete({ brand: String(request.brand ?? ''), model: String(request.model ?? ''), year: String((request.years as number[] | undefined)?.[0] ?? '') })
        } else { setBusy(true); timer = setTimeout(poll, 5000) }
      } catch (e) { if (!cancelled) { setError(String(e)); setBusy(false) } }
    }
    void poll()
    return () => { cancelled = true; clearTimeout(timer) }
  }, [run])
  const update = (key: keyof typeof DEFAULTS) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: e.target.value })
  async function start(reuse = false) {
    setError(''); setBusy(true)
    try {
      const year = Number(form.year.trim())
      if (!Number.isInteger(year) || year < 1900 || year > 2100) throw new Error('Enter one model year, for example 2026.')
      if (!form.brand.trim() || !form.model.trim() || !/^https?:\/\//i.test(form.siteUrl.trim())) throw new Error('Enter the brand, model and an https:// starting page.')
      localStorage.setItem('collectionForm', JSON.stringify(form))
      const body = { brand: form.brand.trim(), model: form.model.trim(), site_url: form.siteUrl.trim(), years: [year], ...(reuse && run ? { reuse_run_id: run } : {}) }
      const res = await fetch('/api/agent/collect', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const data = await res.json()
      if (!res.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'Could not start collection')
      localStorage.setItem('collectionRun', String(data.run_id)); setStatus(null); setRun(data.run_id)
    } catch (e) { setError(String(e)); setBusy(false) }
  }
  const input = (label: string, key: keyof typeof DEFAULTS, placeholder: string) => <label className="block text-sm">{label}
    <input className="block border rounded p-2 my-1 w-full" value={form[key]} onChange={update(key)} placeholder={placeholder} disabled={busy} />
  </label>
  const expanded = open || busy
  return <section className="my-6 p-6 rounded-2xl bg-white border border-neutral-200">
    <button className="w-full flex items-center justify-between text-left" aria-expanded={expanded} onClick={() => setOpen(!open)}>
      <span><span className="text-lg font-semibold">Collect new seat data</span>
        <span className="block text-xs text-neutral-500">{busy ? `Running: ${String(status?.phase ?? 'starting')}` : 'Scrape a vehicle from its official site · US market'}</span></span>
      <span className="text-sm text-neutral-500">{expanded ? 'Hide ▴' : 'Open ▾'}</span>
    </button>
    {expanded && <>
    <p className="text-sm text-neutral-600 my-2">The browser agent finds the official feature comparison, code reads every trim's cells, and web search fills fields the manufacturer doesn't list. NA = the car doesn't have it · ERR = no source found.</p>
    <div className="grid gap-2 sm:grid-cols-2">
      {input('Brand', 'brand', 'Toyota')}
      {input('Model', 'model', 'Camry')}
      {input('Model year', 'year', '2026')}
      {input('Official starting page', 'siteUrl', 'https://www.toyota.com/camry/features/')}
    </div>
    <p className="text-xs text-neutral-600 my-3">Takes about 3–8 minutes; results appear when the run finishes. Keep the backend running.</p>
    <button disabled={busy} onClick={() => start()} className="bg-black text-white rounded px-4 py-2 disabled:opacity-50">{busy ? 'Collection running…' : `Collect ${form.brand} ${form.model} seat data`}</button>
    {!busy && status?.sources && Object.keys(status.sources as object).length > 0 ? <button onClick={() => start(true)} className="ml-3 underline">Re-read saved pages (no browsing)</button> : null}
    {status && <div role="status" className="mt-3 text-sm"><strong>{String(status.status)}</strong> · {String(status.phase || '')}
      <p>{String(status.elapsed_seconds || 0)} seconds · {String(status.steps || 0)} browser steps · {Object.keys((status.sources as object) || {}).length} pages captured</p>
      <p>{Array.isArray(status.results) ? status.results.length : 0} trims saved</p>
      {Array.isArray(status.limitations) && status.limitations.map((v, i) => <p key={i} className="text-amber-800">{String(v)}</p>)}
      {status.error != null && <p className="text-red-700">{String(status.error)}</p>}
      <button className="underline mt-2" onClick={() => { const url = URL.createObjectURL(new Blob([JSON.stringify(status, null, 2)], { type: 'application/json' })); const a = document.createElement('a'); a.href = url; a.download = `seat-run-${run}.json`; a.click(); URL.revokeObjectURL(url) }}>Download evidence and progress</button>
    </div>}
    {error && <p role="alert" className="text-red-700 mt-2">{error}</p>}
    </>}
  </section>
}

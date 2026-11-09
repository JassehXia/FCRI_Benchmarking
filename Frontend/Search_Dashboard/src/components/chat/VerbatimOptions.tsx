import { useId } from 'react'

export default function VerbatimOptions({ enabled, urls, onChange }: {
  enabled: boolean
  urls: string
  onChange: (enabled: boolean, urls: string) => void
}) {
  const id = useId()
  return <div className="space-y-2 text-xs">
    <label className="flex items-start gap-2 cursor-pointer">
      <input type="checkbox" checked={enabled} onChange={e => onChange(e.target.checked, urls)} className="accent-blue-500 mt-0.5" />
      <span>Collect seating feedback after specifications <span className="block text-[11px] text-slate-400">US English · up to 3 leftover calls · original budget stays the same</span></span>
    </label>
    {enabled && <div>
      <label htmlFor={id} className="block text-[11px] text-slate-300 mb-1">Optional review or forum URLs (one per line, up to 6)</label>
      <textarea id={id} rows={2} value={urls} onChange={e => onChange(enabled, e.target.value)}
        className="w-full bg-slate-900 border border-slate-700 text-white rounded-lg p-2 text-xs focus-visible:outline-2 focus-visible:outline-blue-400"
        placeholder="https://…" />
    </div>}
  </div>
}

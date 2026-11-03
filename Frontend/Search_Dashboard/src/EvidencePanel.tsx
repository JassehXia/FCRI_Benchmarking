import { fullLabel, kindOf, provenanceOf, valueText, type Row } from './features'
import { openValueEditor } from './editing'
import { FeatureImage, hasPicture } from './FeatureImage'

const text = (v: unknown) => v == null ? '' : String(v)
const SOURCE: Record<string, string> = {
  official: 'Official source', third_party: 'Third-party source', conflict: 'Sources disagree',
  not_applicable: 'Does not apply', not_found: 'No source found', not_listed: 'Not listed on official spec page',
  manual: 'Entered manually',
}
export const sourceLabel = (status: unknown) => SOURCE[text(status)] ?? 'Unverified'

function Link({ url }: { url: unknown }) {
  const value = text(url)
  if (!/^https?:\/\//i.test(value)) return null
  let host = value
  try { host = new URL(value).hostname } catch { /* show the raw address */ }
  return <a className="underline text-blue-800 break-all" href={value} target="_blank" rel="noopener noreferrer" title={value}>{host} ↗</a>
}

/** The proof behind one value: quote, which trim column it came from, package, and source link. */
export function FieldEvidence({ row, field }: { row: Row, field: string }) {
  const p = provenanceOf(row, field)
  const candidates = Array.isArray(p.candidates) ? p.candidates as Row[] : []
  return <div className="text-sm space-y-1">
    <p><span className="font-semibold">{fullLabel(field)}</span> for <span className="font-semibold">{text(row.trim)}</span>: {valueText(row, field)}
      <span className="text-xs text-neutral-500"> · code <code>{text(row[field] ?? '—')}</code> · {sourceLabel(p.status)}</span></p>
    {p.quote != null && <blockquote className="border-l-2 border-neutral-300 pl-3 text-neutral-700">“{text(p.quote)}”</blockquote>}
    <ManualHistory p={p} />
    {p.applicability_quote != null && <p className="text-xs text-neutral-600">Applies to: {text(p.applicability_quote)}</p>}
    {p.package != null && kindOf(row, field) === 'option' && <p className="text-xs">Package: {text(p.package)}</p>}
    {p.na_reason != null && <p className="text-xs text-neutral-600">Why: {text(p.na_reason).replace(/_/g, ' ')}</p>}
    <p className="text-xs text-neutral-500 flex flex-wrap gap-x-3"><Link url={p.source_url} />{p.retrieved_at != null && <span>collected {text(p.retrieved_at).slice(0, 10)}</span>}</p>
    {candidates.length > 1 && <details className="text-xs"><summary className="cursor-pointer">All {candidates.length} sources</summary>
      {candidates.map((c, i) => <div key={i} className="border-t py-1"><p>{text(c.value)} · {sourceLabel(c.status)} · {text(c.availability)}</p><p className="text-neutral-600">“{text(c.quote)}”</p><Link url={c.source_url} /></div>)}
    </details>}
    <button type="button" onClick={() => openValueEditor(row, field)} className="text-xs font-medium text-blue-700 hover:underline cursor-pointer">✎ Edit value</button>
  </div>
}

/** For a value entered by hand: the value it replaced, who and when. */
function ManualHistory({ p }: { p: Row }) {
  if (p.status !== 'manual') return null
  return <p className="text-xs text-violet-800">
    Was <code className="px-1 bg-violet-50 rounded">{p.previous_value == null ? '—' : text(p.previous_value)}</code>
    {p.editor ? ` · changed by ${text(p.editor)}` : ''}{p.edited_at ? ` on ${text(p.edited_at).slice(0, 10)}` : ''}
  </p>
}

const STATUS_STYLE: Record<string, string> = {
  official: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  third_party: 'bg-amber-50 text-amber-800 border-amber-200',
  conflict: 'bg-rose-50 text-rose-700 border-rose-200',
  not_found: 'bg-rose-50 text-rose-700 border-rose-200',
  not_listed: 'bg-sky-50 text-sky-800 border-sky-200',
  manual: 'bg-violet-50 text-violet-800 border-violet-200',
}

/** The proof for one value as a self-contained card: header, value, quote, and a button to the source. */
export function EvidenceCard({ row, field, onClose }: { row: Row, field: string, onClose: () => void }) {
  const p = provenanceOf(row, field)
  const url = text(p.source_url)
  const hasUrl = /^https?:\/\//i.test(url)
  const candidates = Array.isArray(p.candidates) ? p.candidates as Row[] : []
  return <div className="text-sm text-neutral-800">
    <div className="flex items-start justify-between gap-3 px-4 py-3 border-b border-neutral-200 bg-neutral-50 rounded-t-xl">
      <div>
        <p className="font-semibold text-neutral-900">{fullLabel(field)}</p>
        <p className="text-xs text-neutral-500">{text(row.trim)} · {text(row.maker)} {text(row.model)} {text(row.my)}</p>
      </div>
      <button aria-label="Close" onClick={onClose} className="shrink-0 w-7 h-7 rounded-full text-neutral-500 hover:bg-neutral-200 hover:text-neutral-900">✕</button>
    </div>
    <div className="px-4 py-3 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-lg font-semibold text-neutral-900">{valueText(row, field)}</span>
        <span className={`rounded-full border px-2 py-0.5 text-xs ${STATUS_STYLE[text(p.status)] ?? 'bg-neutral-100 text-neutral-600 border-neutral-200'}`}>{sourceLabel(p.status)}</span>
        {p.package != null && kindOf(row, field) === 'option' && <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs text-amber-800">{text(p.package)}</span>}
      </div>
      {p.quote != null && <div>
        <p className="text-xs font-medium uppercase tracking-wide text-neutral-500 mb-1">{p.status === 'manual' ? 'Note from the person who entered it' : 'Quote from source'}</p>
        <blockquote className="rounded-lg bg-neutral-100 px-3 py-2 text-neutral-800">“{text(p.quote)}”</blockquote>
      </div>}
      <ManualHistory p={p} />
      {p.applicability_quote != null && <p className="text-xs text-neutral-600"><span className="font-medium">Applies to:</span> {text(p.applicability_quote)}</p>}
      {p.na_reason != null && <p className="text-xs text-neutral-600"><span className="font-medium">Why:</span> {text(p.na_reason).replace(/_/g, ' ')}</p>}
      {candidates.length > 1 && <details className="text-xs"><summary className="cursor-pointer text-neutral-600">All {candidates.length} sources</summary>
        {candidates.map((c, i) => <div key={i} className="border-t border-neutral-200 py-1.5"><p>{text(c.value)} · {sourceLabel(c.status)} · {text(c.availability)}</p><p className="text-neutral-600">“{text(c.quote)}”</p><Link url={c.source_url} /></div>)}
      </details>}
      {hasPicture(row, field) && <FeatureImage row={row} field={field} />}
    </div>
    <div className="flex items-center justify-between gap-3 px-4 py-3 border-t border-neutral-200">
      <span className="text-xs text-neutral-500">{p.retrieved_at != null && `Collected ${text(p.retrieved_at).slice(0, 10)}`}</span>
      <span className="flex items-center gap-2">
        <button type="button" onClick={() => { onClose(); openValueEditor(row, field) }}
          className="rounded-lg border border-neutral-300 px-3 py-1.5 text-xs font-medium text-neutral-800 hover:bg-neutral-100 cursor-pointer">✎ Edit value</button>
        {hasUrl && <a href={url} target="_blank" rel="noopener noreferrer" title={url}
          className="rounded-lg bg-neutral-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-neutral-700">Open source ↗</a>}
      </span>
    </div>
  </div>
}

import { fullLabel, kindOf, provenanceOf, valueText, type Row } from './features'

const text = (v: unknown) => v == null ? '' : String(v)
const SOURCE: Record<string, string> = {
  official: 'Official source', third_party: 'Third-party source', conflict: 'Sources disagree',
  not_applicable: 'Does not apply', not_found: 'No source found',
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
    {p.applicability_quote != null && <p className="text-xs text-neutral-600">Applies to: {text(p.applicability_quote)}</p>}
    {p.package != null && kindOf(row, field) === 'option' && <p className="text-xs">Package: {text(p.package)}</p>}
    {p.na_reason != null && <p className="text-xs text-neutral-600">Why: {text(p.na_reason).replace(/_/g, ' ')}</p>}
    <p className="text-xs text-neutral-500 flex flex-wrap gap-x-3"><Link url={p.source_url} />{p.retrieved_at != null && <span>collected {text(p.retrieved_at).slice(0, 10)}</span>}</p>
    {candidates.length > 1 && <details className="text-xs"><summary className="cursor-pointer">All {candidates.length} sources</summary>
      {candidates.map((c, i) => <div key={i} className="border-t py-1"><p>{text(c.value)} · {sourceLabel(c.status)} · {text(c.availability)}</p><p className="text-neutral-600">“{text(c.quote)}”</p><Link url={c.source_url} /></div>)}
    </details>}
  </div>
}

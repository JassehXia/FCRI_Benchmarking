import { Fragment, useMemo, useState } from 'react'
import { FieldEvidence, sourceLabel } from './EvidencePanel'
import { GROUPS, featureLabel, fullLabel, isAvailable, kindOf, provenanceOf, valueText, vehicleName, type Kind, type Row } from './features'

const KIND_STYLE: Record<Kind, string> = {
  yes: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  option: 'bg-amber-50 text-amber-800 border-amber-200',
  no: 'bg-neutral-100 text-neutral-500 border-neutral-200',
  err: 'bg-white text-rose-700 border-rose-200 border-dashed',
}
const KIND_ORDER: Record<Kind, number> = { yes: 0, option: 1, no: 2, err: 3 }

export function Badge({ row, field }: { row: Row, field: string }) {
  return <span title={`code: ${String(row[field] ?? '—')}`} className={`inline-block rounded-md border px-2 py-0.5 text-xs whitespace-nowrap ${KIND_STYLE[kindOf(row, field)]}`}>
    {valueText(row, field)}
  </span>
}

export function Legend() {
  const items: [Kind, string][] = [['yes', 'Standard / value'], ['option', 'Option or package'], ['no', "Not available (NA)"], ['err', 'No source found (ERR)']]
  return <div className="flex flex-wrap gap-3 text-xs text-neutral-600">
    {items.map(([kind, label]) => <span key={kind} className="flex items-center gap-1"><span className={`inline-block w-3 h-3 rounded-sm border ${KIND_STYLE[kind]}`} />{label}</span>)}
  </div>
}

const trimOrder = (a: Row, b: Row) => vehicleName(a).localeCompare(vehicleName(b)) || (Number(a.msrp) || 0) - (Number(b.msrp) || 0) || String(a.trim).localeCompare(String(b.trim))

/** One feature: one line per trim with its value and source; click a line for the proof. */
export function FeatureTable({ rows, field }: { rows: Row[], field: string }) {
  const [onlyAvailable, setOnlyAvailable] = useState(false)
  const [open, setOpen] = useState<number | null>(null)
  const sorted = [...rows].sort((a, b) => KIND_ORDER[kindOf(a, field)] - KIND_ORDER[kindOf(b, field)] || trimOrder(a, b))
  const shown = onlyAvailable ? sorted.filter(r => isAvailable(r, field)) : sorted
  const have = rows.filter(r => isAvailable(r, field)).length
  const multipleVehicles = new Set(rows.map(vehicleName)).size > 1
  return <div>
    <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
      <p className="text-sm"><span className="font-semibold">{fullLabel(field)}</span> · available on {have} of {rows.length} trims</p>
      <label className="text-sm flex items-center gap-2"><input type="checkbox" checked={onlyAvailable} onChange={e => setOnlyAvailable(e.target.checked)} />Only trims that have it</label>
    </div>
    <div className="overflow-x-auto">
      <table className="w-full text-sm text-left">
        <thead className="text-xs uppercase tracking-wide text-neutral-500"><tr>
          {multipleVehicles && <th className="p-2">Vehicle</th>}<th className="p-2">Trim</th><th className="p-2">Powertrain</th><th className="p-2">Value</th><th className="p-2">Source</th><th className="p-2" />
        </tr></thead>
        <tbody>{shown.map((row, i) => <Fragment key={String(row.id ?? i)}>
          <tr className="border-t border-neutral-200 cursor-pointer hover:bg-neutral-50" onClick={() => setOpen(open === i ? null : i)}>
            {multipleVehicles && <td className="p-2">{vehicleName(row)}</td>}
            <td className="p-2 font-medium">{String(row.trim)}</td>
            <td className="p-2 text-neutral-600">{String(row.pt ?? '')}</td>
            <td className="p-2"><Badge row={row} field={field} /></td>
            <td className="p-2 text-xs text-neutral-600">{sourceLabel(provenanceOf(row, field).status)}</td>
            <td className="p-2 text-xs text-neutral-500 text-right">{open === i ? 'Hide proof ▴' : 'Proof ▾'}</td>
          </tr>
          {open === i && <tr className="bg-neutral-50"><td colSpan={multipleVehicles ? 6 : 5} className="p-3"><FieldEvidence row={row} field={field} /></td></tr>}
        </Fragment>)}</tbody>
      </table>
    </div>
    {shown.length === 0 && <p className="text-sm text-neutral-500 mt-3">No trim in these results has this feature.</p>}
  </div>
}

/** All features side by side: features down, trims across. Click a cell for its proof. */
export function CompareGrid({ rows, fields, availableOnly }: { rows: Row[], fields: string[], availableOnly: boolean }) {
  const [find, setFind] = useState('')
  const [selected, setSelected] = useState<{ row: number, field: string } | null>(null)
  const trims = useMemo(() => [...rows].sort(trimOrder), [rows])
  const multipleVehicles = new Set(rows.map(vehicleName)).size > 1
  const visible = fields.filter(f => (!availableOnly || trims.some(r => isAvailable(r, f)))
    && `${fullLabel(f)} ${f}`.toLowerCase().includes(find.trim().toLowerCase()))
  const hidden = fields.length - visible.length
  return <div>
    <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
      <input aria-label="Find a feature" className="border border-neutral-200 rounded-lg px-3 py-2 text-sm w-64 max-w-full" placeholder="Find a feature…" value={find} onChange={e => setFind(e.target.value)} />
      <p className="text-xs text-neutral-500">{visible.length} features × {trims.length} trims{hidden > 0 && ` · ${hidden} hidden${availableOnly ? ' (not on any trim)' : ''}`}</p>
    </div>
    <div className="overflow-auto max-h-[70vh] border border-neutral-200 rounded-xl">
      <table className="text-sm border-separate border-spacing-0">
        <thead><tr>
          <th className="sticky top-0 left-0 z-30 bg-white p-2 text-left text-xs uppercase tracking-wide text-neutral-500 border-b border-neutral-200 min-w-52">Feature</th>
          {trims.map((row, i) => <th key={i} className="sticky top-0 z-20 bg-white p-2 text-left border-b border-neutral-200 min-w-32 align-bottom">
            {multipleVehicles && <div className="text-xs font-normal text-neutral-500">{vehicleName(row)}</div>}
            <div>{String(row.trim)}</div>
            <div className="text-xs font-normal text-neutral-500">{String(row.pt ?? '')}</div>
          </th>)}
        </tr></thead>
        <tbody>{GROUPS.map(group => {
          const groupFields = visible.filter(group.match)
          if (!groupFields.length) return null
          return <Fragment key={group.title}>
            <tr><td colSpan={trims.length + 1} className="sticky left-0 bg-neutral-50 px-2 py-1 text-xs font-semibold uppercase tracking-wide text-[#c0392b] border-b border-neutral-200">{group.title}</td></tr>
            {groupFields.map(field => <tr key={field} className="hover:bg-neutral-50">
              <td className="sticky left-0 z-10 bg-white p-2 border-b border-neutral-100" title={field}>{featureLabel(field)}</td>
              {trims.map((row, i) => {
                const active = selected?.row === i && selected.field === field
                return <td key={i} className={`p-1.5 border-b border-neutral-100 cursor-pointer ${active ? 'bg-blue-50 outline outline-2 outline-blue-300' : ''}`}
                  onClick={() => setSelected(active ? null : { row: i, field })}><Badge row={row} field={field} /></td>
              })}
            </tr>)}
          </Fragment>
        })}</tbody>
      </table>
    </div>
    {selected
      ? <div className="mt-3 p-4 rounded-xl border border-blue-200 bg-blue-50/40"><FieldEvidence row={trims[selected.row]} field={selected.field} /></div>
      : <p className="mt-2 text-xs text-neutral-500">Click any cell to see the quote and source behind it.</p>}
  </div>
}

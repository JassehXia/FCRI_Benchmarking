import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, Info, ChevronUp, ChevronDown, MoveHorizontal } from 'lucide-react'
import { EvidenceCard, FieldEvidence, sourceLabel } from './EvidencePanel'
import { GROUPS, featureLabel, fullLabel, isAvailable, kindOf, optionDetails, provenanceOf, valueText, vehicleName, type Kind, type Row } from './features'

export const KIND_STYLE: Record<Kind, string> = {
  pwr: 'bg-blue-50 text-blue-800 border-blue-200 font-medium',
  standard: 'bg-emerald-50 text-emerald-800 border-emerald-200 font-medium',
  yes: 'bg-emerald-50 text-emerald-800 border-emerald-200 font-medium',
  option: 'bg-amber-50 text-amber-900 border-amber-300 font-medium',
  man: 'bg-orange-50 text-orange-900 border-orange-200 font-medium',
  no: 'bg-slate-100 text-slate-500 border-slate-200',
  err: 'bg-rose-50 text-rose-700 border-rose-300 border-dashed font-semibold',
}
const KIND_ORDER: Record<Kind, number> = { pwr: 0, standard: 1, yes: 2, option: 3, man: 4, no: 5, err: 6 }

export function Badge({ row, field, onClick }: { row: Row, field: string, onClick?: () => void }) {
  const k = kindOf(row, field)
  const opt = optionDetails(row, field)
  const [hover, setHover] = useState(false)
  const code = String(row[field] ?? '—')

  return (
    <div className="relative inline-block" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <span
        onClick={onClick}
        title={opt ? undefined : `code: ${code}`}
        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs whitespace-nowrap cursor-pointer transition-all hover:ring-2 hover:ring-offset-1 hover:ring-neutral-400 ${KIND_STYLE[k]}`}
      >
        <span>{valueText(row, field)}</span>
        {opt && <span className="text-[10px] bg-amber-200/80 text-amber-900 rounded-full px-1 font-bold">OPT</span>}
      </span>
      {hover && opt && (
        <div className="absolute z-50 left-0 bottom-full mb-1.5 w-64 p-2.5 bg-neutral-900 text-white text-xs rounded-lg shadow-xl pointer-events-none animate-in fade-in duration-150">
          <div className="flex items-start justify-between gap-1 mb-1">
            <span className="font-semibold text-amber-300">{opt.package}</span>
            {opt.cost && <span className="shrink-0 text-[10px] bg-amber-400/20 text-amber-200 px-1.5 py-0.5 rounded font-mono">{opt.cost}</span>}
          </div>
          {opt.note && <p className="text-[11px] text-neutral-300 line-clamp-3">“{opt.note}”</p>}
          <p className="text-[10px] text-neutral-400 mt-1.5 border-t border-neutral-700 pt-1">Code: {code} · Click to view full audit proof</p>
        </div>
      )}
    </div>
  )
}

export function Legend() {
  const items: [Kind, string][] = [
    ['pwr', 'Power (PWR)'],
    ['standard', 'Standard (O)'],
    ['option', 'Option / Package (OPT)'],
    ['man', 'Manual (MAN)'],
    ['no', 'Not available (– / NA)'],
    ['err', 'No source found (? / ERR)'],
  ]
  return <div className="flex flex-wrap gap-4 text-xs text-neutral-600">
    {items.map(([kind, label]) => <span key={kind} className="flex items-center gap-1.5">
      <span className={`inline-block w-3.5 h-3.5 rounded-sm border ${KIND_STYLE[kind]}`} />
      <span>{label}</span>
    </span>)}
  </div>
}

const trimKey = (row: Row) => String(row.id ?? `${vehicleName(row)}|${row.trim}|${row.pt}`)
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
    <div className="overflow-x-auto border border-neutral-200 rounded-xl">
      <table className="w-full text-sm text-left">
        <thead className="text-xs uppercase tracking-wide text-neutral-500 bg-neutral-50 border-b border-neutral-200"><tr>
          {multipleVehicles && <th className="p-2.5">Vehicle</th>}<th className="p-2.5">Trim</th><th className="p-2.5">Powertrain</th><th className="p-2.5">Value</th><th className="p-2.5">Source</th><th className="p-2.5" />
        </tr></thead>
        <tbody>{shown.map((row, i) => <Fragment key={String(row.id ?? i)}>
          <tr className="border-t border-neutral-200 cursor-pointer hover:bg-neutral-50 transition-colors" onClick={() => setOpen(open === i ? null : i)}>
            {multipleVehicles && <td className="p-2.5 font-medium text-neutral-800">{vehicleName(row)}</td>}
            <td className="p-2.5 font-semibold text-neutral-900">{String(row.trim)}</td>
            <td className="p-2.5 text-neutral-600">{String(row.pt ?? '')}</td>
            <td className="p-2.5"><Badge row={row} field={field} /></td>
            <td className="p-2.5 text-xs text-neutral-600">{sourceLabel(provenanceOf(row, field).status)}</td>
            <td className="p-2.5 text-xs text-neutral-500 text-right">
              <span className="inline-flex items-center gap-1">
                {open === i ? (
                  <>Hide proof <ChevronUp className="w-3 h-3" /></>
                ) : (
                  <>Proof <ChevronDown className="w-3 h-3" /></>
                )}
              </span>
            </td>
          </tr>
          {open === i && <tr className="bg-neutral-50"><td colSpan={multipleVehicles ? 6 : 5} className="p-4"><FieldEvidence row={row} field={field} /></td></tr>}
        </Fragment>)}</tbody>
      </table>
    </div>
    {shown.length === 0 && <p className="text-sm text-neutral-500 mt-3">No trim in these results has this feature.</p>}
  </div>
}

/** The proof for one cell, floating next to it. Closes on Escape, an outside click, scrolling or resizing. */
function EvidencePopover({ row, field, anchor, onClose }: { row: Row, field: string, anchor: DOMRect, onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ top: anchor.bottom + 8, left: anchor.left })
  useLayoutEffect(() => {
    const box = ref.current?.getBoundingClientRect()
    if (!box) return
    const top = anchor.bottom + 8 + box.height > window.innerHeight
      ? Math.max(16, anchor.top - box.height - 8)
      : anchor.bottom + 8
    const left = Math.min(Math.max(16, anchor.left), window.innerWidth - box.width - 16)
    setPos({ top, left })
  }, [anchor])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose() }
    window.addEventListener('keydown', onKey)
    window.addEventListener('mousedown', onDown)
    window.addEventListener('scroll', onClose, true)
    window.addEventListener('resize', onClose)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('scroll', onClose, true)
      window.removeEventListener('resize', onClose)
    }
  }, [onClose])
  return createPortal(<div ref={ref} role="dialog" aria-label={`Source for ${fullLabel(field)}`} style={{ top: pos.top, left: pos.left }}
    className="fixed z-50 w-[26rem] max-w-[calc(100vw-32px)] max-h-[70vh] overflow-auto rounded-xl border border-neutral-300 bg-white shadow-2xl ring-1 ring-black/5">
    <EvidenceCard row={row} field={field} onClose={onClose} />
  </div>, document.body)
}

/** All features side by side: features down, trims across. Click a cell for its proof. */
export function CompareGrid({ rows, fields, availableOnly }: { rows: Row[], fields: string[], availableOnly: boolean }) {
  const [find, setFind] = useState('')
  const [selected, setSelected] = useState<{ row: number, field: string, anchor: DOMRect } | null>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [onlyDiffer, setOnlyDiffer] = useState(false)
  const allTrims = useMemo(() => [...rows].sort(trimOrder), [rows])
  const trims = picked.size ? allTrims.filter(r => picked.has(trimKey(r))) : allTrims
  const closeProof = useCallback(() => setSelected(null), [])
  const togglePick = (row: Row) => {
    setSelected(null)
    setPicked(prev => {
      const next = new Set(prev)
      const key = trimKey(row)
      if (next.has(key)) next.delete(key); else next.add(key)
      return next
    })
  }
  const multipleVehicles = new Set(rows.map(vehicleName)).size > 1
  const differs = (f: string) => new Set(trims.map(r => String(r[f] ?? ''))).size > 1
  const visible = fields.filter(f => (!availableOnly || trims.some(r => isAvailable(r, f)))
    && (!onlyDiffer || differs(f))
    && `${fullLabel(f)} ${f}`.toLowerCase().includes(find.trim().toLowerCase()))
  const hidden = fields.length - visible.length

  return <div>
    <div className="mb-4 p-3.5 rounded-xl border border-neutral-200 bg-neutral-50">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-neutral-600">
          Compare Trims · {picked.size ? `${picked.size} selected` : 'showing all — click trims to isolate'}
        </p>
        {picked.size > 0 && <button className="text-xs font-medium underline text-neutral-600 hover:text-neutral-900 cursor-pointer" onClick={() => { setSelected(null); setPicked(new Set()) }}>Clear selection</button>}
      </div>
      <div className="flex flex-wrap gap-2 max-h-40 overflow-y-auto">
        {allTrims.map(row => {
          const on = picked.has(trimKey(row))
          return <button key={trimKey(row)} aria-pressed={on} onClick={() => togglePick(row)}
            className={`rounded-full border px-3 py-1 text-xs cursor-pointer transition-all inline-flex items-center gap-1 ${on ? 'bg-neutral-900 text-white border-neutral-900 shadow-sm' : 'bg-white text-neutral-700 border-neutral-300 hover:border-neutral-500'}`}>
            {on && <Check className="w-3 h-3 shrink-0" />}{multipleVehicles && `${String(row.model ?? '')} `}{String(row.trim)}<span className={on ? 'text-neutral-300' : 'text-neutral-400'}> · {String(row.pt ?? '')}</span>
          </button>
        })}
      </div>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
      <div className="flex flex-wrap items-center gap-4">
        <input aria-label="Find a feature" className="border border-neutral-300 rounded-lg px-3 py-1.5 text-sm w-64 max-w-full bg-white" placeholder="Find a feature…" value={find} onChange={e => setFind(e.target.value)} />
        <label className="text-sm flex items-center gap-2 text-neutral-700 cursor-pointer"><input type="checkbox" checked={onlyDiffer} onChange={e => setOnlyDiffer(e.target.checked)} className="rounded" />Only rows that differ</label>
      </div>
      <p className="text-xs text-neutral-500">{visible.length} features × {trims.length} trims{hidden > 0 && ` · ${hidden} hidden`}</p>
    </div>
    <div className="overflow-x-auto overflow-y-auto max-h-[72vh] border border-neutral-200 rounded-xl bg-white shadow-inner">
      <table className="text-sm border-separate border-spacing-0 min-w-full">
        <thead><tr>
          <th className="sticky top-0 left-0 z-30 bg-neutral-100 p-2.5 text-left text-xs uppercase tracking-wide text-neutral-700 border-b border-r border-neutral-200 min-w-56 shadow-sm">Feature</th>
          {trims.map((row, i) => <th key={i} className="sticky top-0 z-20 bg-neutral-50 p-2.5 text-left border-b border-neutral-200 min-w-36 align-bottom">
            {multipleVehicles && <div className="text-xs font-semibold text-neutral-600">{vehicleName(row)}</div>}
            <div className="font-bold text-neutral-900">{String(row.trim)}</div>
            <div className="text-xs font-normal text-neutral-500">{String(row.pt ?? '')}{row.msrp ? ` · $${Number(row.msrp).toLocaleString()}` : ''}</div>
          </th>)}
        </tr></thead>
        <tbody>{GROUPS.map(group => {
          const groupFields = visible.filter(group.match)
          if (!groupFields.length) return null
          return <Fragment key={group.title}>
            <tr><td colSpan={trims.length + 1} className="sticky left-0 bg-neutral-100/90 backdrop-blur-xs px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-[#c0392b] border-b border-neutral-200">{group.title}</td></tr>
            {groupFields.map(field => <tr key={field} className="hover:bg-neutral-50/80 transition-colors">
              <td className="sticky left-0 z-10 bg-white p-2 border-b border-r border-neutral-100 font-medium text-neutral-800" title={field}>{featureLabel(field)}</td>
              {trims.map((row, i) => {
                const active = selected?.row === i && selected.field === field
                return <td key={i} className={`p-1.5 border-b border-neutral-100 cursor-pointer ${active ? 'bg-blue-50 ring-2 ring-blue-500 rounded' : ''}`}
                  onMouseDown={e => active && e.stopPropagation()}
                  onClick={e => setSelected(active ? null : { row: i, field, anchor: e.currentTarget.getBoundingClientRect() })}><Badge row={row} field={field} /></td>
              })}
            </tr>)}
          </Fragment>
        })}</tbody>
      </table>
    </div>
    <div className="flex items-center justify-between mt-2.5 text-xs text-neutral-500">
      <span className="inline-flex items-center gap-1.5">
        <Info className="w-3.5 h-3.5 text-amber-500 shrink-0" />
        <span>Click any cell to view quote, package price, and official URL proof.</span>
      </span>
      <span className="hidden sm:inline-flex items-center gap-1.5">
        <MoveHorizontal className="w-3.5 h-3.5 shrink-0" />
        <span>Scroll horizontally to explore all trims</span>
      </span>
    </div>
    {selected && <EvidencePopover row={trims[selected.row]} field={selected.field} anchor={selected.anchor} onClose={closeProof} />}
  </div>
}

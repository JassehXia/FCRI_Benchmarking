import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { EvidenceCard, FieldEvidence, sourceLabel } from './EvidencePanel'
import { ManualTag, isManual } from './editing'
import { GROUPS, featureLabel, fullLabel, isAvailable, isUnofficial, kindOf, provenanceOf, valueText, vehicleName, type Kind, type Row } from './features'

const KIND_STYLE: Record<Kind, string> = {
  yes: 'bg-emerald-50 text-emerald-800 border-emerald-300',
  option: 'bg-amber-50 text-amber-800 border-amber-300',
  no: 'bg-neutral-100 text-neutral-500 border-neutral-300',
  err: 'bg-rose-50 text-rose-700 border-rose-300 border-dashed',
}
// Power and manual seats get their own colors so they don't read as plain "standard".
const CODE_STYLE: Record<string, string> = {
  PWR: 'bg-blue-50 text-blue-800 border-blue-300',
  MAN: 'bg-orange-50 text-orange-800 border-orange-300',
}
const badgeStyle = (row: Row, field: string) => {
  const kind = kindOf(row, field)
  return (kind === 'yes' && CODE_STYLE[String(row[field]).trim().toUpperCase()]) || KIND_STYLE[kind]
}
const KIND_ORDER: Record<Kind, number> = { yes: 0, option: 1, no: 2, err: 3 }

export function Badge({ row, field }: { row: Row, field: string }) {
  return <><span title={`code: ${String(row[field] ?? '—')}`} className={`inline-block rounded-md border px-2 py-0.5 text-xs whitespace-nowrap ${badgeStyle(row, field)}`}>
    {valueText(row, field)}
  </span>{isUnofficial(row, field) && <UnofficialTag />}{isManual(row, field) && <ManualTag />}</>
}

export function UnofficialTag({ what = 'value' }: { what?: string }) {
  return <span title={`This ${what} comes from a third-party site, not the manufacturer`} className="ml-1 text-[10px] font-semibold uppercase tracking-wide text-amber-700">unofficial</span>
}

export function Legend() {
  const items: [string, string][] = [[CODE_STYLE.PWR, 'Power (PWR)'], [KIND_STYLE.yes, 'Standard / value'], [KIND_STYLE.option, 'Option or package'], [CODE_STYLE.MAN, 'Manual (MAN)'], [KIND_STYLE.no, 'Not available (NA)'], [KIND_STYLE.err, 'No source found (ERR)']]
  return <div className="flex flex-wrap gap-3 text-xs text-neutral-600">
    {items.map(([style, label]) => <span key={label} className="flex items-center gap-1"><span className={`inline-block w-3 h-3 rounded-sm border ${style}`} />{label}</span>)}
    <span className="flex items-center gap-1"><span className="text-[10px] font-semibold uppercase tracking-wide text-amber-700">unofficial</span>Third-party site, not the manufacturer</span>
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

/** The proof for one cell, floating next to it. Closes on Escape, an outside click, scrolling or resizing. */
export function EvidencePopover({ row, field, anchor, onClose }: { row: Row, field: string, anchor: DOMRect, onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ top: anchor.bottom + 8, left: anchor.left })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    // Re-fit whenever the card grows (a picture loading in), so its buttons never end up below the screen.
    const place = () => {
      const box = el.getBoundingClientRect()
      const gap = 8, edge = 16
      const left = Math.min(Math.max(anchor.left, edge), window.innerWidth - box.width - edge)
      const below = anchor.bottom + gap, above = anchor.top - gap - box.height
      const top = below + box.height <= window.innerHeight - edge ? below
        : above >= edge ? above
        : Math.max(edge, window.innerHeight - edge - box.height)
      setPos(p => p.top === top && p.left === left ? p : { top, left })
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(el)
    return () => observer.disconnect()
  }, [anchor])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) onClose() }
    const onMove = (e: Event) => { if (!ref.current?.contains(e.target as Node)) onClose() }
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onDown)
    window.addEventListener('scroll', onMove, true)
    window.addEventListener('resize', onClose)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('mousedown', onDown)
      window.removeEventListener('scroll', onMove, true)
      window.removeEventListener('resize', onClose)
    }
  }, [onClose])
  // Rendered on <body>: the page's card styles would otherwise shift a fixed element away from its cell.
  return createPortal(<div ref={ref} role="dialog" aria-label={`Source for ${fullLabel(field)}`} style={{ top: pos.top, left: pos.left }}
    className="fixed z-50 w-[26rem] max-w-[calc(100vw-32px)] max-h-[calc(100vh-32px)] overflow-auto overscroll-contain rounded-xl border border-neutral-300 bg-white shadow-2xl ring-1 ring-black/5">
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
  // No trims picked means every trim is shown.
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
    <div className="mb-4 p-3 rounded-xl border border-neutral-200 bg-neutral-50">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">
          Compare trims · {picked.size ? `${picked.size} selected` : 'showing all — click trims to compare only those'}
        </p>
        {picked.size > 0 && <button className="text-xs underline text-neutral-600 hover:text-neutral-900" onClick={() => { setSelected(null); setPicked(new Set()) }}>Clear selection</button>}
      </div>
      <div className="flex flex-wrap gap-2">
        {allTrims.map(row => {
          const on = picked.has(trimKey(row))
          return <button key={trimKey(row)} aria-pressed={on} onClick={() => togglePick(row)}
            className={`rounded-full border px-3 py-1 text-xs transition-colors ${on ? 'bg-neutral-900 text-white border-neutral-900' : 'bg-white text-neutral-700 border-neutral-300 hover:border-neutral-500'}`}>
            {on && '✓ '}{multipleVehicles && `${String(row.model ?? '')} `}{String(row.trim)}<span className={on ? 'text-neutral-300' : 'text-neutral-400'}> · {String(row.pt ?? '')}</span>
          </button>
        })}
      </div>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
      <div className="flex flex-wrap items-center gap-4">
        <input aria-label="Find a feature" className="border border-neutral-200 rounded-lg px-3 py-2 text-sm w-64 max-w-full" placeholder="Find a feature…" value={find} onChange={e => setFind(e.target.value)} />
        <label className="text-sm flex items-center gap-2"><input type="checkbox" checked={onlyDiffer} onChange={e => setOnlyDiffer(e.target.checked)} />Only rows that differ</label>
      </div>
      <p className="text-xs text-neutral-500">{visible.length} features × {trims.length} trims{hidden > 0 && ` · ${hidden} hidden`}</p>
    </div>
    <div className="overflow-auto max-h-[70vh] border border-neutral-200 rounded-xl">
      <table className="text-sm border-separate border-spacing-0">
        <thead><tr>
          <th className="sticky top-0 left-0 z-30 bg-white p-2 text-left text-xs uppercase tracking-wide text-neutral-500 border-b border-neutral-200 min-w-52">Feature</th>
          {trims.map((row, i) => <th key={i} className="sticky top-0 z-20 bg-white p-2 text-left border-b border-neutral-200 min-w-32 align-bottom">
            {multipleVehicles && <div className="text-xs font-normal text-neutral-500">{vehicleName(row)}</div>}
            <div>{String(row.trim)}{isUnofficial(row, 'trim') && <UnofficialTag what="trim" />}</div>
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
                  onMouseDown={e => active && e.stopPropagation()}
                  onClick={e => setSelected(active ? null : { row: i, field, anchor: e.currentTarget.getBoundingClientRect() })}><Badge row={row} field={field} /></td>
              })}
            </tr>)}
          </Fragment>
        })}</tbody>
      </table>
    </div>
    <p className="mt-2 text-xs text-neutral-500">Click any cell to see the quote and source behind it.</p>
    {selected && <EvidencePopover row={trims[selected.row]} field={selected.field} anchor={selected.anchor} onClose={closeProof} />}
  </div>
}

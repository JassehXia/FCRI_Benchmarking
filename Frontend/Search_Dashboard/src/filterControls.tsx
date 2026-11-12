import { useEffect, useRef, useState } from 'react'
import { RotateCcw } from 'lucide-react'

// Filter controls shared by the Database (and graphs) and the Executive Overview, so their filter rows look and
// work the same: the dropdown checklist, the MSRP price bands, and the reset button.

export const MSRP_BANDS = [
  { id: 'under-30', label: 'Under $30k', test: (n: number) => n < 30000 },
  { id: '30-40', label: '$30k – $40k', test: (n: number) => n >= 30000 && n < 40000 },
  { id: '40-50', label: '$40k – $50k', test: (n: number) => n >= 40000 && n < 50000 },
  { id: '50-65', label: '$50k – $65k', test: (n: number) => n >= 50000 && n < 65000 },
  { id: '65-plus', label: '$65k and up', test: (n: number) => n >= 65000 },
]
export const MSRP_OPTIONS = MSRP_BANDS.map(band => ({ value: band.id, label: band.label }))

// Date Added: ready-made "last N days" choices; a typed range is kept as days written YYYYMMDD, so it compares as a number
export const DATE_PRESETS = [
  { id: 'last-7', label: 'Last 7 days', days: 7 },
  { id: 'last-30', label: 'Last 30 days', days: 30 },
  { id: 'last-90', label: 'Last 90 days', days: 90 },
]
export const DATE_OPTIONS = DATE_PRESETS.map(preset => ({ value: preset.id, label: preset.label }))
const dayNumber = (date: Date) => date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate()
const dayLabel = (n: number) => new Date(Math.floor(n / 10000), Math.floor(n / 100) % 100 - 1, n % 100)
  .toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })

// ---- custom ranges -------------------------------------------------------------------------------------------
// The MSRP and Year dropdowns also take ranges the user types in. A range is kept among the picked values as
// "range:<min>:<max>" (either end may be empty: "and up" / "up to"), so it is saved and reset like any other pick.

export type RangeKind = 'msrp' | 'year' | 'date'
const RANGE_PREFIX = 'range:'

export const isRange = (value: string) => value.startsWith(RANGE_PREFIX)
export function makeRange(min: number | null, max: number | null) {
  return `${RANGE_PREFIX}${min ?? ''}:${max ?? ''}`
}
function parseRange(value: string) {
  if (!isRange(value)) return null
  const [min, max] = value.slice(RANGE_PREFIX.length).split(':').map(part => (part === '' ? null : Number(part)))
  return { min, max }
}
function inRange(value: string, n: number) {
  const range = parseRange(value)
  return !!range && Number.isFinite(n) && (range.min == null || n >= range.min) && (range.max == null || n <= range.max)
}

const money = (n: number) => (n % 1000 === 0 ? `$${n / 1000}k` : `$${n.toLocaleString()}`)
/** How a picked value reads: a range as "$30k – $45k" / "2024 and up", an MSRP band by its name, else as is. */
export function pickLabel(kind: RangeKind | undefined, value: string) {
  const range = parseRange(value)
  if (range) {
    const show = (n: number) => (kind === 'msrp' ? money(n) : kind === 'date' ? dayLabel(n) : String(n))
    if (range.min != null && range.max != null) return range.min === range.max ? show(range.min) : `${show(range.min)} – ${show(range.max)}`
    if (kind === 'date') return range.min != null ? `Since ${show(range.min)}` : `Until ${show(range.max!)}`
    return range.min != null ? `${show(range.min)} and up` : `Up to ${show(range.max!)}`
  }
  if (kind === 'date') return DATE_PRESETS.find(preset => preset.id === value)?.label ?? value
  return kind === 'msrp' ? MSRP_BANDS.find(band => band.id === value)?.label ?? value : value
}

/** Reads what was typed into a range box: "30000", "30,000", "$30k" and "30k" are all 30,000 for MSRP. */
function readBound(kind: RangeKind, text: string) {
  if (kind === 'date') return text ? Number(text.replace(/-/g, '')) : null
  const clean = text.trim().toLowerCase().replace(/[$,\s]/g, '')
  if (!clean) return null
  const thousands = kind === 'msrp' && clean.endsWith('k')
  const n = Number(thousands ? clean.slice(0, -1) : clean)
  return Number.isFinite(n) ? Math.round(thousands ? n * 1000 : n) : NaN
}

/** True when nothing is picked, or the price is in a picked band or range (an unknown price matches none). */
export function inMsrpBands(picks: string[], msrp: number) {
  if (!picks.length) return true
  return msrp > 0 && picks.some(pick => inRange(pick, msrp) || MSRP_BANDS.some(band => band.id === pick && band.test(msrp)))
}

/** True when nothing is picked, or the record was added within a picked "last N days" or a picked date range. */
export function inDatePicks(picks: string[], addedAt: unknown) {
  if (!picks.length) return true
  const added = new Date(String(addedAt ?? ''))
  if (!addedAt || Number.isNaN(added.getTime())) return false
  const ageDays = (Date.now() - added.getTime()) / 86400000
  return picks.some(pick => inRange(pick, dayNumber(added)) || DATE_PRESETS.some(preset => preset.id === pick && ageDays <= preset.days))
}

/** True when nothing is picked, or the model year is one of the picked years or in a picked range. */
export function inYearPicks(picks: string[], year: unknown) {
  return !picks.length || picks.some(pick => pick === String(year ?? '') || inRange(pick, Number(year)))
}

/** Compact multi-select dropdown: a button showing the choice, and a checklist (searchable when long). */
export function MultiFilter({ label, options: listed, selected, onChange, range }: { label: string, options: { value: string, label: string }[], selected: string[], onChange: (next: string[]) => void, /** Also lets the user type in a range of prices or years. */ range?: RangeKind }) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  // Picked custom ranges are listed (checked) with the other options, so they can be unticked like them
  const options = [...listed, ...selected.filter(isRange).map(value => ({ value, label: pickLabel(range, value) }))]
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (event: globalThis.MouseEvent) => { if (!ref.current?.contains(event.target as Node)) setOpen(false) }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', escape) }
  }, [open])
  const summary = !selected.length ? 'All'
    : selected.length === 1 ? options.find(option => option.value === selected[0])?.label ?? pickLabel(range, selected[0])
      : `${selected.length} selected`
  const shown = search ? options.filter(option => option.label.toLowerCase().includes(search.toLowerCase())) : options
  const toggle = (value: string) => onChange(selected.includes(value) ? selected.filter(item => item !== value) : [...selected, value])
  return <div className="multi-filter" ref={ref}>
    <button type="button" className={`multi-filter-button${selected.length ? ' is-active' : ''}`} aria-expanded={open} onClick={() => setOpen(value => !value)}>
      <span className="multi-filter-label">{label}:</span> <span className="multi-filter-summary">{summary}</span> <span aria-hidden="true">▾</span>
    </button>
    {open && <div className="multi-filter-menu" role="listbox" aria-multiselectable="true" aria-label={label}>
      {options.length > 8 && <input autoFocus className="multi-filter-search" value={search} onChange={event => setSearch(event.target.value)} placeholder={`Search ${label.toLowerCase()}…`} aria-label={`Search ${label}`} />}
      <div className="multi-filter-options">
        {shown.map(option => <label key={option.value} className="multi-filter-option">
          <input type="checkbox" checked={selected.includes(option.value)} onChange={() => toggle(option.value)} />
          <span>{option.label}</span>
        </label>)}
        {!shown.length && <p className="multi-filter-empty">No matches</p>}
      </div>
      {range && <RangeEntry kind={range} onAdd={value => onChange(selected.includes(value) ? selected : [...selected, value])} />}
      <div className="multi-filter-footer">
        <span>{selected.length ? `${selected.length} selected` : 'Showing all'}</span>
        <button type="button" onClick={() => onChange([])} disabled={!selected.length}>Clear</button>
      </div>
    </div>}
  </div>
}

/** The "Custom range" boxes at the bottom of a price or year dropdown: type a min, a max or both, then Add (or Enter). */
function RangeEntry({ kind, onAdd }: { kind: RangeKind, onAdd: (value: string) => void }) {
  const [min, setMin] = useState('')
  const [max, setMax] = useState('')
  const [problem, setProblem] = useState('')
  const add = () => {
    let low = readBound(kind, min)
    let high = readBound(kind, max)
    if (Number.isNaN(low) || Number.isNaN(high)) return setProblem(kind === 'msrp' ? 'Use numbers, like 30000 or 30k.' : kind === 'date' ? 'Pick dates from the calendars.' : 'Use years, like 2024.')
    if (low == null && high == null) return setProblem('Type a minimum, a maximum, or both.')
    if (low != null && high != null && low > high) [low, high] = [high, low]
    onAdd(makeRange(low, high))
    setMin(''); setMax(''); setProblem('')
  }
  const onKey = (event: React.KeyboardEvent) => { if (event.key === 'Enter') { event.preventDefault(); add() } }
  const placeholder = kind === 'msrp' ? ['Min $', 'Max $'] : ['From', 'To']
  const inputType = kind === 'date' ? 'date' : 'text'
  const names = kind === 'msrp' ? ['Minimum price', 'Maximum price'] : kind === 'date' ? ['From date', 'To date'] : ['First year', 'Last year']
  return <div className="multi-filter-range">
    <span className="multi-filter-range-title">Custom range</span>
    <div className="multi-filter-range-row">
      <input type={inputType} value={min} onChange={event => { setMin(event.target.value); setProblem('') }} onKeyDown={onKey} placeholder={placeholder[0]} inputMode={kind === 'date' ? undefined : 'numeric'} aria-label={names[0]} />
      <span aria-hidden="true">–</span>
      <input type={inputType} value={max} onChange={event => { setMax(event.target.value); setProblem('') }} onKeyDown={onKey} placeholder={placeholder[1]} inputMode={kind === 'date' ? undefined : 'numeric'} aria-label={names[1]} />
      <button type="button" onClick={add}>Add</button>
    </div>
    {problem && <p className="multi-filter-range-problem" role="alert">{problem}</p>}
  </div>
}

/** Reset: a circular-arrow icon button (its name shows on hover). */
export function ResetFilters({ onClick, disabled, title }: { onClick: () => void, disabled: boolean, title: string }) {
  return <button type="button" className="database-filter-reset is-icon" onClick={onClick} disabled={disabled} title={title} aria-label="Reset filters">
    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
  </button>
}

/** "More filters": a button holding the less-used filters in a small panel, with how many of them are active. */
export function MoreFilters({ active, children }: { active: number, children: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    // Clicks inside the panel (including a filter's own dropdown, which opens within it) keep it open
    const close = (event: globalThis.MouseEvent) => { if (!ref.current?.contains(event.target as Node)) setOpen(false) }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape' && !ref.current?.querySelector('.multi-filter-menu')) setOpen(false) }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', escape) }
  }, [open])
  return <div className="more-filters" ref={ref}>
    <button type="button" className={`multi-filter-button${active ? ' is-active' : ''}`} aria-expanded={open} onClick={() => setOpen(value => !value)}>
      More filters{active ? <span className="more-filters-count">{active}</span> : null} <span aria-hidden="true">▾</span>
    </button>
    {open && <div className="more-filters-panel" role="group" aria-label="More filters">{children}</div>}
  </div>
}

// Manual data entry: correct a value or add a trim from Trim Deep Dive, Data Matrix and Raw Data Explorer.
// Saves go to /api/features (open to anyone using the dashboard). Each saved row is broadcast as
// ROW_SAVED so the workspace swaps it into its data without reloading the windows.
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { GROUPS, fullLabel, isFeatureKey, provenanceOf, type Row } from './features'

export const ROW_SAVED = 'fcri:row-saved'
export type RowSaved = { row: Row, created: boolean }
export const isManual = (row: Row, key: string) => provenanceOf(row, key).status === 'manual'

/** Columns a person may edit (everything except ids, bookkeeping and the proof itself). */
const PROTECTED = new Set(['id', 'staging_id', 'created_at', 'updated_at', 'provenance', 'verbatim_citations', 'data_source'])
export const editableColumns = (row: Row) => Object.keys(row).filter(k => !PROTECTED.has(k))
const IDENTITY = ['maker', 'model', 'my', 'trim', 'pt', 'class']
const NAMES: Record<string, string> = { maker: 'Make', model: 'Model', my: 'Model year', trim: 'Trim', pt: 'Powertrain (ICE, FHEV, PHEV, BEV)', class: 'Segment (e.g. MPV, HD3, AD3)', source_url: 'Source URL' }
const nameOf = (k: string) => NAMES[k] ?? fullLabel(k)
// Vehicle fields in a sensible order: identity first, then the rest, the source link last.
const vehicleOrder = (k: string) => (IDENTITY.includes(k) ? IDENTITY.indexOf(k) : k === 'source_url' ? 99 : 50)
const SEAT_CODES = ['PWR', 'MAN', 'O', 'OPTION', 'PWR OPTION', 'NA', 'ERR']

// ---- saving --------------------------------------------------------------------------------------------
// The editor's name is remembered in this browser and stored with each change.
const NAME_STORE = 'fcri_editor_name'
const readName = () => { try { return localStorage.getItem(NAME_STORE) ?? '' } catch { return '' } }
const writeName = (name: string) => { try { localStorage.setItem(NAME_STORE, name.trim()) } catch { /* private mode */ } }

async function request(path: string, init: RequestInit = {}) {
  const res = await fetch(path, { ...init, headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) } })
  if (!res.ok) {
    const text = await res.text()
    let detail = text
    try { detail = JSON.parse(text).detail ?? text } catch { /* plain text */ }
    throw new Error(detail || `Save failed (HTTP ${res.status})`)
  }
  return res.status === 204 ? null : res.json()
}

function announce(row: Row, created: boolean) {
  window.dispatchEvent(new CustomEvent<RowSaved>(ROW_SAVED, { detail: { row, created } }))
}

async function saveChanges(row: Row, changes: Record<string, string>, note: string) {
  const saved = await request(`/api/features/${encodeURIComponent(String(row.id))}`, {
    method: 'PATCH', body: JSON.stringify({ changes, note, editor: readName() }),
  })
  announce(saved, false)
  return saved as Row
}

async function createRow(values: Record<string, string>, note: string) {
  const saved = await request('/api/features', { method: 'POST', body: JSON.stringify({ row: values, note, editor: readName() }) })
  announce(saved, true)
  return saved as Row
}

// ---- which dialog is open (one at a time, hosted by <EditHost/>) ------------------------------------------
type Dialog =
  | { kind: 'value', row: Row, field: string }
  | { kind: 'row', row: Row | null, defaults: Row, columns: string[] }
  | null
let dialog: Dialog = null
const listeners = new Set<() => void>()
const setDialog = (next: Dialog) => { dialog = next; listeners.forEach(l => l()) }
const useDialog = () => useSyncExternalStore(cb => { listeners.add(cb); return () => listeners.delete(cb) }, () => dialog)

export const openValueEditor = (row: Row, field: string) => setDialog({ kind: 'value', row, field })
/** Edit a whole trim, or (row = null) add a new one; `columns` lists the fields a new trim can have. */
export const openRowEditor = (row: Row | null, defaults: Row = {}, columns: string[] = []) =>
  setDialog({ kind: 'row', row, defaults, columns: row ? editableColumns(row) : columns })

/** Mount once (in the workspace); it renders whichever editing dialog is open. */
export function EditHost() {
  const current = useDialog()
  if (!current) return null
  const close = () => setDialog(null)
  return <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/40 p-4" onMouseDown={close}>
    <div className="w-full max-w-xl max-h-[88vh] flex flex-col rounded-xl bg-white text-slate-800 shadow-2xl border border-slate-200 overflow-hidden"
      onMouseDown={e => e.stopPropagation()} role="dialog" aria-modal="true">
      {current.kind === 'value' ? <ValueEditor row={current.row} field={current.field} onClose={close} />
          : <RowEditor row={current.row} defaults={current.defaults} columns={current.columns} onClose={close} />}
    </div>
  </div>
}

function ValueEditor({ row, field, onClose }: { row: Row, field: string, onClose: () => void }) {
  const current = row[field] == null ? '' : String(row[field])
  const [value, setValue] = useState(current)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const p = provenanceOf(row, field)
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setError('')
    try { await saveChanges(row, { [field]: value }, note); onClose() }
    catch (err) { setError(err instanceof Error ? err.message : String(err)) }
    finally { setBusy(false) }
  }
  return <form onSubmit={submit}>
    <Header title={`Edit ${nameOf(field)}`} subtitle={`${row.maker ?? ''} ${row.model ?? ''} ${row.my ?? ''} · ${row.trim ?? ''} (${row.pt ?? ''})`} onClose={onClose} />
    <div className="p-5 space-y-3">
      <p className="text-xs text-slate-500">Now: <code className="px-1 bg-slate-100 rounded">{current || '—'}</code>
        {p.status ? <> · source: {String(p.status).replace(/_/g, ' ')}</> : null}</p>
      <Label text="New value"><ValueInput field={field} value={value} onChange={setValue} autoFocus /></Label>
      <Label text="Note: where this comes from (shown as the proof)">
        <input value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. Checked on acura.com spec sheet, 23 Oct" className={INPUT} />
      </Label>
      <EditorName />
      {error && <p role="alert" className="text-xs text-rose-700">{error}</p>}
    </div>
    <Footer busy={busy} disabled={value === current} label="Save value" onCancel={onClose} />
  </form>
}

function RowEditor({ row, defaults, columns, onClose }: { row: Row | null, defaults: Row, columns: string[], onClose: () => void }) {
  const isNew = row == null
  const initial = useMemo(() => Object.fromEntries(columns.map(c => [c, String((row ?? defaults)[c] ?? '')])), [row, defaults, columns])
  const [values, setValues] = useState<Record<string, string>>(initial)
  const [note, setNote] = useState('')
  const [find, setFind] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => setValues(initial), [initial])
  const changed = Object.fromEntries(Object.entries(values).filter(([c, v]) => v !== initial[c] || (isNew && v)))
  const sections = [
    { title: 'Vehicle', keys: columns.filter(c => !isFeatureKey(c) || GROUPS[0].match(c)).sort((a, b) => vehicleOrder(a) - vehicleOrder(b)) },
    ...GROUPS.slice(1).map(g => ({ title: g.title, keys: columns.filter(g.match) })),
  ].map(s => ({ ...s, keys: s.keys.filter(k => `${k} ${nameOf(k)}`.toLowerCase().includes(find.trim().toLowerCase())) }))
    .filter(s => s.keys.length)
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setError('')
    try {
      if (isNew) await createRow(changed, note)
      else await saveChanges(row, changed, note)
      onClose()
    } catch (err) { setError(err instanceof Error ? err.message : String(err)) }
    finally { setBusy(false) }
  }
  return <form onSubmit={submit} className="flex flex-col min-h-0">
    <Header title={isNew ? 'Add a trim' : `Edit ${row.maker ?? ''} ${row.model ?? ''} ${row.trim ?? ''}`}
      subtitle={isNew ? 'Saved to the scraped data (fcri_features), marked as manual entry. Make, model, year and trim are required.'
        : `${row.my ?? ''} · ${row.pt ?? ''} · only the fields you change are saved, each marked as manual entry.`} onClose={onClose} />
    <div className="px-5 pt-3"><input value={find} onChange={e => setFind(e.target.value)} placeholder="Find a field…" className={INPUT} /></div>
    <div className="flex-1 min-h-0 overflow-y-auto px-5 py-3 space-y-2">
      {sections.map((s, i) => <details key={s.title} open={i === 0 || Boolean(find)} className="rounded-lg border border-slate-200">
        <summary className="cursor-pointer select-none px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-600">{s.title} <span className="font-normal text-slate-400">({s.keys.length})</span></summary>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-2 px-3 pb-3">
          {s.keys.map(k => <Label key={k} text={`${nameOf(k)}${isNew && ['maker', 'model', 'my', 'trim'].includes(k) ? ' *' : ''}`}
            changed={values[k] !== initial[k]} manual={!isNew && isManual(row, k)}>
            <ValueInput field={k} value={values[k] ?? ''} onChange={v => setValues(prev => ({ ...prev, [k]: v }))} />
          </Label>)}
        </div>
      </details>)}
    </div>
    <div className="px-5 pb-2"><Label text="Note: where these values come from (shown as their proof)">
      <input value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. Window sticker photographed at dealer, 23 Oct" className={INPUT} />
    </Label><div className="mt-2"><EditorName /></div></div>
    {error && <p role="alert" className="px-5 pb-2 text-xs text-rose-700">{error}</p>}
    <Footer busy={busy} disabled={!Object.keys(changed).length} label={isNew ? 'Add trim' : `Save ${Object.keys(changed).length || ''} change${Object.keys(changed).length === 1 ? '' : 's'}`} onCancel={onClose} />
  </form>
}

// ---- small pieces ------------------------------------------------------------------------------------
/** Optional; remembered in this browser and shown in the value's edit history. */
function EditorName() {
  const [name, setName] = useState(readName)
  return <Label text="Your name (optional, shown in the edit history)">
    <input value={name} onChange={e => { setName(e.target.value); writeName(e.target.value) }} placeholder="e.g. Hanshil" className={INPUT} />
  </Label>
}

const INPUT = 'w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-blue-500'

function ValueInput({ field, value, onChange, autoFocus }: { field: string, value: string, onChange: (v: string) => void, autoFocus?: boolean }) {
  const seat = isFeatureKey(field) && !GROUPS[0].match(field)
  return <>
    <input value={value} onChange={e => onChange(e.target.value)} autoFocus={autoFocus} list={seat ? 'fcri-seat-codes' : undefined}
      inputMode={field === 'msrp' || field === 'total_weight' ? 'decimal' : undefined} className={`${INPUT} font-mono`} />
    {seat && <datalist id="fcri-seat-codes">{SEAT_CODES.map(c => <option key={c} value={c} />)}</datalist>}
  </>
}

function Label({ text, children, changed, manual }: { text: string, children: React.ReactNode, changed?: boolean, manual?: boolean }) {
  return <label className="block">
    <span className={`block mb-1 text-[11px] font-medium ${changed ? 'text-blue-700' : 'text-slate-500'}`}>
      {text}{changed && ' · changed'}{manual && !changed && <ManualTag />}
    </span>
    {children}
  </label>
}

function Header({ title, subtitle, onClose }: { title: string, subtitle: string, onClose: () => void }) {
  return <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200 bg-slate-50">
    <div className="min-w-0"><h2 className="text-sm font-bold text-slate-900 truncate">{title}</h2><p className="text-xs text-slate-500 mt-0.5">{subtitle}</p></div>
    <button type="button" aria-label="Close" onClick={onClose} className="shrink-0 w-7 h-7 rounded-full text-slate-500 hover:bg-slate-200 cursor-pointer">✕</button>
  </div>
}

function Footer({ busy, disabled, label, onCancel }: { busy: boolean, disabled: boolean, label: string, onCancel: () => void }) {
  return <div className="flex justify-end gap-2 px-5 py-3 border-t border-slate-200 bg-slate-50">
    <button type="button" onClick={onCancel} className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 bg-white hover:bg-slate-100 cursor-pointer">Cancel</button>
    <button type="submit" disabled={busy || disabled} className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-40 cursor-pointer">{busy ? 'Saving…' : label}</button>
  </div>
}

/** Marks a value someone entered by hand (rather than collected from a source). */
export function ManualTag() {
  return <span title="Entered manually in the dashboard" className="ml-1 text-[10px] font-semibold uppercase tracking-wide text-violet-700">manual</span>
}

/** Small pencil button used next to values. */
export function EditButton({ onClick, label = 'Edit' }: { onClick: () => void, label?: string }) {
  return <button type="button" title={label} aria-label={label}
    onClick={e => { e.stopPropagation(); onClick() }} onMouseDown={e => e.stopPropagation()}
    className="inline-flex items-center justify-center w-6 h-6 rounded-md text-slate-400 hover:text-blue-600 hover:bg-blue-50 cursor-pointer">✎</button>
}

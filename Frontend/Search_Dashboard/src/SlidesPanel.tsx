import { useEffect, useRef, useState } from 'react'
import { clearSlides, exportDeck, moveSlide, removeSlide, useSlides, type Slide } from './slides'

const RED = '#c0392b'
const kind = (s: Slide) => s.chart ? `${s.chart.type} chart` : s.table ? 'table' : 'picture'

/** Nav button + drawer: the saved slides, in deck order, and the one PowerPoint export for all of them. */
export default function SlidesPanel() {
  const slides = useSlides()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('Seat benchmarking')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', escape) }
  }, [open])

  async function run() {
    setBusy(true)
    setError('')
    try { await exportDeck(slides, name.trim() || 'Seat benchmarking') } catch (e) { setError(e instanceof Error ? e.message : 'Export failed.') }
    finally { setBusy(false) }
  }
  const act = (f: () => void) => { try { setError(''); f() } catch (e) { setError(e instanceof Error ? e.message : String(e)) } }

  return <div ref={ref} className="relative">
    <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open}
      className="flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium cursor-pointer whitespace-nowrap"
      style={{ background: slides.length ? RED : '#f0f2ef', color: slides.length ? '#fff' : '#5b625c' }}>
      Slides <span className="rounded-full px-1.5 text-xs" style={{ background: slides.length ? 'rgba(255,255,255,0.25)' : '#e2e5e1' }}>{slides.length}</span>
    </button>
    {open && <div role="dialog" aria-label="Saved slides" className="absolute right-0 top-full mt-2 w-[min(420px,calc(100vw-32px))] max-h-[75vh] overflow-auto rounded-xl bg-white p-4 shadow-xl"
      style={{ border: '1px solid #e6e9e5' }}>
      <div className="flex items-baseline justify-between mb-3">
        <h2 className="text-base font-semibold" style={{ color: '#1d211e' }}>Saved slides</h2>
        {slides.length > 0 && <button type="button" className="text-xs underline cursor-pointer" style={{ color: '#5b625c' }}
          onClick={() => { if (confirm('Remove all saved slides?')) act(clearSlides) }}>Clear all</button>}
      </div>
      {!slides.length ? <p className="text-sm py-6 text-center" style={{ color: '#5b625c' }}>
        Nothing saved yet. Use <b>Save to slides</b> on a Seat Insights card, or on a graph or table in the builder.
      </p> : <>
        <ol className="space-y-2">{slides.map((s, i) => <li key={s.id} className="flex items-center gap-2 rounded-lg px-3 py-2" style={{ border: '1px solid #e6e9e5' }}>
          <span className="text-xs w-5 shrink-0" style={{ color: '#8b918b', fontFamily: 'var(--font-mono)' }}>{i + 1}</span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium truncate" style={{ color: '#1d211e' }} title={s.title}>{s.title}</p>
            <p className="text-[11px] truncate" style={{ color: '#5b625c' }}>{s.origin} · {kind(s)}{s.subtitle ? ` · ${s.subtitle}` : ''}</p>
          </div>
          <button type="button" aria-label="Move up" disabled={i === 0} className="px-1 cursor-pointer disabled:opacity-30" onClick={() => act(() => moveSlide(s.id, -1))}>↑</button>
          <button type="button" aria-label="Move down" disabled={i === slides.length - 1} className="px-1 cursor-pointer disabled:opacity-30" onClick={() => act(() => moveSlide(s.id, 1))}>↓</button>
          <button type="button" aria-label={`Remove ${s.title}`} className="px-1 cursor-pointer" style={{ color: RED }} onClick={() => act(() => removeSlide(s.id))}>✕</button>
        </li>)}</ol>
        <label className="mt-4 flex flex-col gap-1 text-xs" style={{ color: '#5b625c' }}>File name
          <input value={name} onChange={e => setName(e.target.value)} className="rounded-md border px-2.5 py-1.5 text-sm" style={{ borderColor: '#dfe4de', color: '#1d211e' }} />
        </label>
        <button type="button" disabled={busy} onClick={run} className="mt-3 w-full rounded-md px-4 py-2 text-sm font-medium text-white cursor-pointer disabled:opacity-60" style={{ background: RED }}>
          {busy ? 'Building PowerPoint…' : `Export PowerPoint (${slides.length} slide${slides.length === 1 ? '' : 's'})`}
        </button>
        <p className="mt-2 text-[11px]" style={{ color: '#8b918b' }}>Charts and tables stay editable in PowerPoint. Saved in this browser only.</p>
      </>}
      {error && <p role="alert" className="mt-2 text-xs" style={{ color: RED }}>{error}</p>}
    </div>}
  </div>
}

/** The small button each card or graph uses to add itself to the slides. */
export function SaveSlideButton({ onSave, className, style }: { onSave: () => Promise<void> | void, className?: string, style?: React.CSSProperties }) {
  const [state, setState] = useState<'idle' | 'busy' | 'saved' | 'error'>('idle')
  const [message, setMessage] = useState('')
  async function click() {
    setState('busy')
    try { await onSave(); setState('saved'); setTimeout(() => setState('idle'), 1800) }
    catch (e) { setMessage(e instanceof Error ? e.message : 'Could not save.'); setState('error') }
  }
  return <button type="button" onClick={click} disabled={state === 'busy'} title={state === 'error' ? message : 'Add this view to the saved slides'}
    className={className ?? 'rounded-md px-3 py-1.5 text-xs cursor-pointer whitespace-nowrap'}
    style={style ?? { border: '1px solid #e6e9e5', color: state === 'error' ? RED : '#1d211e', background: '#fff', fontFamily: 'var(--font-mono)' }}>
    {state === 'busy' ? 'Saving…' : state === 'saved' ? '✓ Saved' : state === 'error' ? 'Not saved (hover)' : '+ Save to slides'}
  </button>
}

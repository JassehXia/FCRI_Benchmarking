import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { clearSlides, exportDeck, moveSlide, removeSlide, useSlides, type Slide } from './slides'
import { useTheme } from './theme'

const RED = '#c0392b'
const kind = (s: Slide) => s.chart ? `${s.chart.type} chart` : s.table ? 'table' : 'picture'

/** Nav button + drawer: the saved slides, in deck order, and the one PowerPoint export for all of them. */
export default function SlidesPanel() {
  const slides = useSlides()
  const light = useTheme() === 'light'
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('Seat benchmarking')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const ref = useRef<HTMLDivElement>(null)
  const drawerRef = useRef<HTMLDivElement>(null)
  // The drawer is rendered on <body>, anchored under the button, so no workspace pane can cover it.
  const [anchor, setAnchor] = useState({ top: 0, right: 0 })
  useLayoutEffect(() => {
    if (!open) return
    const place = () => {
      const r = ref.current?.getBoundingClientRect()
      if (r) setAnchor({ top: r.bottom + 8, right: Math.max(16, window.innerWidth - r.right) })
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [open])
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => {
      const t = e.target as Node
      if (!ref.current?.contains(t) && !drawerRef.current?.contains(t)) setOpen(false)
    }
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
    <button type="button" data-tour="slides-button" onClick={() => setOpen(o => !o)} aria-expanded={open}
      className="flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium cursor-pointer whitespace-nowrap transition-all border shadow-xs"
      style={light ? {
        background: '#ffffff',
        borderColor: slides.length ? 'rgba(192, 57, 43, 0.45)' : '#d4d4d4',
        color: slides.length ? RED : '#333333'
      } : {
        background: 'rgba(15, 23, 42, 0.75)',
        backdropFilter: 'blur(12px)',
        borderColor: slides.length ? 'rgba(239, 68, 68, 0.4)' : 'rgba(255, 255, 255, 0.12)',
        color: slides.length ? '#fca5a5' : '#cbd5e1'
      }}>
      <span className="tracking-wide">Slides</span>
      <span className="rounded-full px-1.5 text-[10px] font-mono font-bold"
        style={light ? {
          background: slides.length ? 'rgba(192, 57, 43, 0.12)' : '#f2f2f2',
          color: slides.length ? RED : '#6b6b6b'
        } : {
          background: slides.length ? 'rgba(239, 68, 68, 0.25)' : 'rgba(255, 255, 255, 0.1)',
          color: slides.length ? '#fca5a5' : '#94a3b8'
        }}>
        {slides.length}
      </span>
    </button>
    {open && createPortal(<div ref={drawerRef} role="dialog" aria-label="Saved slides" className="fixed w-[min(420px,calc(100vw-32px))] max-h-[75vh] overflow-auto rounded-xl p-4 shadow-2xl z-[1000] animate-in fade-in"
      style={light ? {
        top: anchor.top,
        right: anchor.right,
        background: '#ffffff',
        border: '1px solid #e5e5e5',
        boxShadow: '0 20px 40px -15px rgba(0, 0, 0, 0.2)',
        color: '#1f1f1f'
      } : {
        top: anchor.top,
        right: anchor.right,
        background: 'rgba(10, 15, 29, 0.92)',
        backdropFilter: 'blur(16px)',
        border: '1px solid rgba(255, 255, 255, 0.12)',
        boxShadow: '0 20px 40px -15px rgba(0,0,0,0.7)',
        color: '#e2e8f0'
      }}>
      <div className="flex items-baseline justify-between mb-3 border-b border-slate-800 pb-2">
        <h2 className="text-sm font-semibold tracking-wide text-white">Saved Slides Deck</h2>
        {slides.length > 0 && <button type="button" className="text-xs text-slate-400 hover:text-rose-400 underline cursor-pointer transition-colors"
          onClick={() => { if (confirm('Remove all saved slides?')) act(clearSlides) }}>Clear all</button>}
      </div>
      {!slides.length ? <p className="text-xs py-6 text-center text-slate-400">
        Nothing saved yet. Use <b className="text-slate-200">+ Save to slides</b> on any chart, benchmark card, or spec table.
      </p> : <>
        <ol className="space-y-2">{slides.map((s, i) => <li key={s.id} className="flex items-center gap-2 rounded-lg px-3 py-2 bg-slate-900/80 border border-slate-800 hover:border-slate-700 transition-colors">
          <span className="text-xs w-5 shrink-0 text-slate-500 font-mono">{i + 1}</span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-white truncate" title={s.title}>{s.title}</p>
            <p className="text-[10px] text-slate-400 truncate">{s.origin} · {kind(s)}{s.subtitle ? ` · ${s.subtitle}` : ''}</p>
          </div>
          <button type="button" aria-label="Move up" disabled={i === 0} className="px-1 text-slate-400 hover:text-white cursor-pointer disabled:opacity-20 transition-colors" onClick={() => act(() => moveSlide(s.id, -1))}>↑</button>
          <button type="button" aria-label="Move down" disabled={i === slides.length - 1} className="px-1 text-slate-400 hover:text-white cursor-pointer disabled:opacity-20 transition-colors" onClick={() => act(() => moveSlide(s.id, 1))}>↓</button>
          <button type="button" aria-label={`Remove ${s.title}`} className="px-1 text-rose-400 hover:text-rose-300 cursor-pointer transition-colors" onClick={() => act(() => removeSlide(s.id))}>✕</button>
        </li>)}</ol>
        <label className="mt-4 flex flex-col gap-1 text-[11px] font-mono text-slate-400">Presentation Title
          <input value={name} onChange={e => setName(e.target.value)} className="rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-rose-500/50" />
        </label>
        <button type="button" disabled={busy} onClick={run} className="mt-3 w-full rounded-lg px-4 py-2 text-xs font-bold text-white cursor-pointer disabled:opacity-50 transition-all shadow-md"
          style={{ background: light ? RED : 'linear-gradient(135deg, #e11d48 0%, #be123c 100%)', color: '#fff' }}>
          {busy ? 'Building PowerPoint…' : `Export PowerPoint (.pptx) — ${slides.length} slide${slides.length === 1 ? '' : 's'}`}
        </button>
        <p className="mt-2 text-[10px] text-slate-500 text-center font-mono">16:9 Widescreen · Native editable charts & tables</p>
      </>}
      {error && <p role="alert" className="mt-2 text-xs text-rose-400 font-mono">{error}</p>}
    </div>, document.body)}
  </div>
}

/** The small button each card or graph uses to add itself to the slides. */
export function SaveSlideButton({ onSave, className, style, icon }: { onSave: () => Promise<void> | void, className?: string, style?: React.CSSProperties, icon?: React.ReactNode }) {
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
    {icon}
    {icon
      ? <span>{state === 'busy' ? 'Saving…' : state === 'saved' ? 'Saved' : state === 'error' ? 'Not saved (hover)' : 'Save to slides'}</span>
      : state === 'busy' ? 'Saving…' : state === 'saved' ? '✓ Saved' : state === 'error' ? 'Not saved (hover)' : '+ Save to slides'}
  </button>
}

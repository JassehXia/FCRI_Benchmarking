// First-visit walkthrough of the workspace. Each step points at an element marked data-tour="<target>";
// a step whose target is not on screen is shown as a centered card instead.
import { useEffect, useLayoutEffect, useState } from 'react'
import { X } from 'lucide-react'

// "Seen" is remembered per browser. Bump the version to show the tutorial again to everyone after a big UI change.
const SEEN_KEY = 'fcri.tutorial.v1'

export const tutorialSeen = () => { try { return localStorage.getItem(SEEN_KEY) === 'done' } catch { return false } }
const markSeen = () => { try { localStorage.setItem(SEEN_KEY, 'done') } catch { /* private window: shows again next visit */ } }

type Step = { target?: string, title: string, body: string }

const STEPS: Step[] = [
  {
    title: 'Welcome to FCRI Benchmarking Studio',
    body: 'Compare seating features across makes, models and trims, with a source quote behind every value. This quick tour shows where everything is.',
  },
  {
    target: 'chat-input',
    title: 'Ask the Copilot',
    body: 'Ask about seats, trims or head-to-head comparisons. You can also ask it to scrape a model, e.g. "scrape the 2026 Toyota RAV4". It confirms before collecting anything.',
  },
  {
    target: 'activity-chat',
    title: 'Copilot is always here',
    body: 'Once windows are open, the Copilot moves to the side bar. Click this button to bring it back.',
  },
  {
    target: 'activity-explorer',
    title: 'Open analysis windows',
    body: 'Executive Overview, Win / Loss, Price Tier Matrix, Data Matrix, Graph Studio and more. Windows open as tabs; drag a tab or split a pane to compare side by side.',
  },
  {
    target: 'activity-filters',
    title: 'Filter everything at once',
    body: 'Set a maker and model year here to narrow the data across your open windows.',
  },
  {
    target: 'bottom-panel',
    title: 'Check the evidence',
    body: 'Click a value in a window to see the quote and source page it came from in the bottom panel. Toggle that panel here or with Ctrl+J.',
  },
  {
    title: 'Fix or add data',
    body: 'In Data Matrix and Raw Data Explorer you can edit a value or add a trim. Changes are saved for everyone, with your name and note in the edit history.',
  },
  {
    target: 'menu-bar',
    title: 'Menus',
    body: 'File opens windows and URL ingestion, View controls split layouts and panels, and Terminal opens the evidence inspector, dataset health and decision log.',
  },
  {
    target: 'command-bar',
    title: 'Jump anywhere',
    body: 'Press Ctrl+P (Cmd+P on Mac) to search for and switch windows quickly.',
  },
  {
    target: 'tutorial-button',
    title: 'Replay anytime',
    body: 'That\'s the tour. Click here whenever you want to see it again.',
  },
]

const PAD = 6        // space between the target and the spotlight ring
const GAP = 12       // space between the spotlight and the card
const CARD_W = 320

export default function Tutorial({ open, onClose }: { open: boolean, onClose: () => void }) {
  const [index, setIndex] = useState(0)
  const [rect, setRect] = useState<DOMRect | null>(null)
  const step = STEPS[index]
  const last = index === STEPS.length - 1

  useEffect(() => { if (open) setIndex(0) }, [open])

  // Track the target's position; it can move when the window resizes or the layout changes.
  useLayoutEffect(() => {
    if (!open) return
    const measure = () => {
      const el = step.target ? document.querySelector(`[data-tour="${step.target}"]`) : null
      const r = el?.getBoundingClientRect()
      const next = r && r.width > 0 && r.height > 0 ? r : null
      setRect(prev => (prev && next && ['left', 'top', 'width', 'height'].every(k => prev[k as 'left'] === next[k as 'left']) ? prev : next))
    }
    measure()
    window.addEventListener('resize', measure)
    const timer = setInterval(measure, 500)
    return () => { window.removeEventListener('resize', measure); clearInterval(timer) }
  }, [open, step])

  function finish() {
    markSeen()
    onClose()
  }

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') finish()
      else if (e.key === 'ArrowRight') last ? finish() : setIndex(i => i + 1)
      else if (e.key === 'ArrowLeft') setIndex(i => Math.max(0, i - 1))
      else return
      e.stopPropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, last])

  if (!open) return null

  // Put the card beside the target where it fits: right, below, above, then left; always inside the viewport.
  const vw = window.innerWidth, vh = window.innerHeight
  const cardW = Math.min(CARD_W, vw - 32)
  let cardStyle: React.CSSProperties = { left: (vw - cardW) / 2, top: vh / 2, transform: 'translateY(-50%)' }
  if (rect) {
    const clampX = (x: number) => Math.min(Math.max(x, 16), vw - cardW - 16)
    const clampY = (y: number) => Math.min(Math.max(y, 16), vh - 200)
    if (rect.right + PAD + GAP + cardW < vw - 16)
      cardStyle = { left: rect.right + PAD + GAP, top: clampY(rect.top - PAD) }
    else if (rect.bottom + PAD + GAP + 180 < vh)
      cardStyle = { left: clampX(rect.left), top: rect.bottom + PAD + GAP }
    else if (rect.top - PAD - GAP - 180 > 0)
      cardStyle = { left: clampX(rect.left), bottom: vh - rect.top + PAD + GAP }
    else
      cardStyle = { left: clampX(rect.left - PAD - GAP - cardW), top: clampY(rect.top - PAD) }
  }

  return (
    <div className="fixed inset-0 z-[100]" role="dialog" aria-modal="true" aria-labelledby="tutorial-title">
      {/* Clicks outside the card are swallowed so the tour isn't lost by accident */}
      <div className="absolute inset-0" onClick={e => e.stopPropagation()} />
      {rect ? (
        <div
          className="absolute rounded-lg ring-2 ring-blue-500 pointer-events-none transition-all duration-200"
          style={{
            left: rect.left - PAD, top: rect.top - PAD, width: rect.width + PAD * 2, height: rect.height + PAD * 2,
            boxShadow: '0 0 0 9999px rgba(2, 6, 23, 0.65)',
          }}
        />
      ) : (
        <div className="absolute inset-0 bg-slate-950/65 pointer-events-none" />
      )}

      <div
        className="absolute bg-slate-950 text-slate-300 border border-slate-700 rounded-xl shadow-2xl p-4 text-xs animate-in fade-in"
        style={{ ...cardStyle, width: cardW }}
      >
        <div className="flex items-start justify-between gap-3 mb-1.5">
          <h3 id="tutorial-title" className="font-bold text-sm text-white">{step.title}</h3>
          <button onClick={finish} aria-label="Close tutorial" className="text-slate-400 hover:text-white cursor-pointer p-0.5 rounded hover:bg-slate-900 transition-colors">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
        <p className="leading-relaxed text-slate-300">{step.body}</p>
        <div className="flex items-center justify-between mt-4">
          <span className="text-[11px] font-mono text-slate-500">{index + 1} of {STEPS.length}</span>
          <div className="flex items-center gap-1.5">
            {!last && (
              <button onClick={finish} className="px-2.5 py-1 text-slate-400 hover:text-white rounded-lg cursor-pointer">Skip</button>
            )}
            {index > 0 && (
              <button onClick={() => setIndex(i => i - 1)} className="px-2.5 py-1 border border-slate-700 hover:bg-slate-900 text-slate-200 rounded-lg cursor-pointer transition-colors">Back</button>
            )}
            <button
              onClick={() => (last ? finish() : setIndex(i => i + 1))}
              className="px-3 py-1 bg-blue-600 hover:bg-blue-500 text-white rounded-lg font-medium cursor-pointer transition-colors"
            >
              {last ? 'Done' : 'Next'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

import { CheckCircle2, ArrowDown, AlertTriangle, X, Loader2 } from 'lucide-react'
import type { SplitMode } from '../../types/workspace'
import { useScrapeStatus, dismissScrapeToast, type ScrapeRun, type ScrapeToast } from '../../scrapeStatus'

interface StatusBarProps {
  totalRows: number
  splitMode: SplitMode
  globalMaker: string
  bottomPanelOpen: boolean
  setBottomPanelOpen: (open: boolean | ((prev: boolean) => boolean)) => void
  /** Opens the Database focused on a scraped vehicle. */
  onViewScrape: (vehicle: { brand: string; model: string; year: number }) => void
}

function formatSeconds(seconds: number) {
  if (seconds < 60) return `${Math.max(5, Math.round(seconds / 5) * 5)}s`
  return `${Math.round(seconds / 60)} min`
}

/** Progress of the running scrape(s), shown in the status bar only while one is going. */
function ScrapeProgress({ runs }: { runs: ScrapeRun[] }) {
  const run = runs[runs.length - 1]
  const percent = Math.round(run.progress * 100)
  const left = run.done ? 'done' : run.remainingSeconds != null ? `~${formatSeconds(run.remainingSeconds)} left` : 'estimating…'
  return (
    <span className="scrape-progress flex items-center gap-2 min-w-0" title={`${run.vehicle}: ${run.phase}`}>
      {run.done ? <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" /> : <Loader2 className="w-3 h-3 text-sky-400 animate-spin shrink-0" />}
      <span className="text-slate-200 truncate max-w-[180px]">
        {run.done ? 'Scraped' : 'Scraping'} {run.vehicle}{runs.length > 1 ? ` (+${runs.length - 1})` : ''}
      </span>
      <span className="scrape-progress-track" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label="Scrape progress">
        <span className="scrape-progress-fill" style={{ width: `${percent}%` }} />
      </span>
      <span className="text-slate-300 tabular-nums">{percent}%</span>
      <span className="text-slate-500 hidden lg:inline">{left}</span>
    </span>
  )
}

function ScrapeToastCard({ toast, onView }: { toast: ScrapeToast; onView: StatusBarProps['onViewScrape'] }) {
  const finished = toast.kind === 'finished'
  const failed = toast.kind === 'failed'
  return (
    <div role="status" className="scrape-toast">
      <span className={`scrape-toast-icon ${finished ? 'is-done' : failed ? 'is-failed' : ''}`}>
        {finished ? <CheckCircle2 className="w-4 h-4" /> : failed ? <AlertTriangle className="w-4 h-4" /> : <Loader2 className="w-4 h-4 animate-spin" />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-slate-900 truncate">
          {finished ? 'Scrape finished' : failed ? 'Scrape stopped' : 'Scrape started'}
        </p>
        <p className="text-slate-500 truncate">
          {finished ? `${toast.vehicle} is in the Database.` : failed ? `${toast.vehicle} did not finish.` : <>See the scraping status here <ArrowDown className="w-3 h-3 inline -mt-0.5" /></>}
        </p>
      </div>
      {finished && (
        <button type="button" className="scrape-toast-action" onClick={() => { dismissScrapeToast(toast.id); onView(toast) }}>
          View data
        </button>
      )}
      <button type="button" aria-label="Dismiss" className="scrape-toast-close" onClick={() => dismissScrapeToast(toast.id)}>
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  )
}

export default function StatusBar({
  totalRows,
  splitMode,
  globalMaker,
  bottomPanelOpen,
  setBottomPanelOpen,
  onViewScrape,
}: StatusBarProps) {
  const { runs, toasts } = useScrapeStatus()
  return (
    <footer className="relative h-6 bg-slate-950 text-slate-400 px-3 flex items-center justify-between text-[11px] font-mono shrink-0 select-none border-t border-slate-800">
      {toasts.length > 0 && (
        <div className="scrape-toasts">
          {toasts.map(toast => <ScrapeToastCard key={toast.id} toast={toast} onView={onViewScrape} />)}
        </div>
      )}
      <div className="flex items-center gap-3 min-w-0">
        <span className="flex items-center gap-1.5 font-semibold text-slate-200 shrink-0">
          <span className="w-2 h-2 rounded-full bg-emerald-400 inline-block shadow-xs" />
          <span>2025_data ({totalRows} trims)</span>
        </span>
        {runs.length > 0 && (
          <>
            <span className="opacity-40">|</span>
            <ScrapeProgress runs={runs} />
          </>
        )}
        <span className="opacity-40 hidden sm:inline">|</span>
        <span className="text-slate-400 hidden sm:inline shrink-0">
          Panes: {splitMode === 'none' ? 'Single' : 'Split 2-Way'}
        </span>
        <span className="opacity-40 hidden md:inline">|</span>
        <span className="text-slate-400 hidden md:inline shrink-0">
          {globalMaker ? `Filter: ${globalMaker}` : 'All Makes'}
        </span>
      </div>

      <div className="flex items-center gap-3 shrink-0">
        <button
          onClick={() => setBottomPanelOpen(prev => !prev)}
          className="hover:text-white cursor-pointer flex items-center gap-1 transition-colors"
        >
          <span>Inspector: {bottomPanelOpen ? 'Open' : 'Hidden'}</span>
        </button>
        <span className="opacity-40">|</span>
        <span className="text-slate-400">React 19</span>
        <span className="opacity-40 hidden sm:inline">|</span>
        <span className="hidden sm:inline text-emerald-400">Adam Ready</span>
      </div>
    </footer>
  )
}

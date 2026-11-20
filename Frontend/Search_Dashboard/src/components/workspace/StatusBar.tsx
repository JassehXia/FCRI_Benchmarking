import { useEffect, useState } from 'react'
import UserName from '../../UserName'
import { CheckCircle2, Loader2, XCircle } from 'lucide-react'
import type { SplitMode } from '../../types/workspace'
import { dismissNotice, useScrapeJobs, useScrapeNotices, type ScrapeNotice, type TrackedScrape } from '../chat/chatStore'

interface StatusBarProps {
  totalRows: number
  /** Newest created / updated time across the records, ISO text; empty while they load. */
  lastAdded: string
  splitMode: SplitMode
  globalMaker: string
  bottomPanelOpen: boolean
  setBottomPanelOpen: (open: boolean | ((prev: boolean) => boolean)) => void
  /** Opens the Database on a finished scrape's vehicle. */
  onViewScrape: (job: TrackedScrape) => void
}

const formatDate = (iso: string) => {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}
const formatLeft = (seconds: number) => seconds < 60 ? `~${Math.max(5, Math.round(seconds / 5) * 5)}s left` : `~${Math.round(seconds / 60)} min left`

/** The running scrape's progress, centered in the bar; shown only while a scrape is going (and briefly once done). */
function ScrapeProgress({ job, more }: { job: TrackedScrape, more: number }) {
  const percent = Math.round((job.progress ?? 0) * 100)
  const ok = job.status === 'success' || job.status === 'partial'
  return (
    <div className="scrape-progress" title={job.phase}>
      {!job.complete ? <Loader2 className="w-3 h-3 animate-spin shrink-0 text-slate-300" /> : ok ? <CheckCircle2 className="w-3 h-3 shrink-0 text-emerald-400" /> : <XCircle className="w-3 h-3 shrink-0 text-rose-400" />}
      <span className="truncate text-slate-200">{job.complete ? (ok ? 'Scraped' : 'Stopped') : 'Scraping'} {job.vehicle}{more ? ` (+${more})` : ''}</span>
      <span className="scrape-progress-track" role="progressbar" aria-label="Scrape progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
        <span className="scrape-progress-fill bg-blue-600" style={{ width: `${percent}%` }} />
      </span>
      <span className="tabular-nums text-slate-200">{percent}%</span>
      {!job.complete && <span className="hidden lg:inline text-slate-500">{job.remainingSeconds != null ? formatLeft(job.remainingSeconds) : 'estimating…'}</span>}
    </div>
  )
}

/** Same look as Adam's "still here" reminder: solid accent (Honda red in the light theme), white text, a pointer. */
function Notice({ notice, job, onView }: { notice: ScrapeNotice, job?: TrackedScrape, onView: (job: TrackedScrape) => void }) {
  const vehicle = job?.vehicle ?? 'The scrape'
  return (
    <div role="status" className="scrape-notice relative flex items-center gap-2 whitespace-nowrap rounded-lg bg-blue-600 pl-3 pr-1.5 py-1.5 text-xs text-white shadow-lg">
      <span className="absolute left-1/2 -bottom-1.5 -translate-x-1/2 h-3 w-3 rotate-45 bg-blue-600" aria-hidden="true" />
      <span className="relative font-medium">
        {notice.kind === 'started' && (job?.startedBy
          ? <><span className="notice-name"><UserName name={job.startedBy.name} color={job.startedBy.color} /></span> started scraping {vehicle}. See its progress here</>
          : <>Scrape started. See its progress here</>)}
        {notice.kind === 'finished' && <>{vehicle} is done scraping.</>}
        {notice.kind === 'failed' && <>{vehicle} stopped before finishing.</>}
      </span>
      {notice.kind === 'finished' && job && (
        <button type="button" onClick={() => { dismissNotice(notice.id); onView(job) }} className="relative cursor-pointer rounded bg-white/20 hover:bg-white/30 px-2 py-0.5 font-semibold">
          Click here to view it
        </button>
      )}
      <button type="button" onClick={() => dismissNotice(notice.id)} aria-label="Dismiss" className="relative rounded px-1 text-white/80 hover:text-white cursor-pointer">
        ×
      </button>
    </div>
  )
}

export default function StatusBar({
  totalRows,
  lastAdded,
  splitMode,
  globalMaker,
  bottomPanelOpen,
  setBottomPanelOpen,
  onViewScrape,
}: StatusBarProps) {
  const jobs = useScrapeJobs()
  const notices = useScrapeNotices()
  // Re-render once a just-finished run's moment is over, so its bar hides
  const [, setTick] = useState(0)
  const lastEnd = Math.max(0, ...Object.values(jobs).map(job => job.endedAt ?? 0))
  useEffect(() => {
    const wait = lastEnd + 4000 - Date.now()
    if (wait <= 0) return
    const timer = setTimeout(() => setTick(t => t + 1), wait + 50)
    return () => clearTimeout(timer)
  }, [lastEnd])
  // Running scrapes, plus ones that ended in the last few seconds so the bar is seen to fill before it goes
  const now = Date.now()
  const shown = Object.values(jobs)
    .filter(job => !job.complete || (job.endedAt ?? 0) > now - 4000)
    .sort((a, b) => b.startedAt - a.startedAt)
  const date = lastAdded ? formatDate(lastAdded) : ''

  return (
    <footer className="relative h-6 bg-slate-950 text-slate-400 px-3 flex items-center justify-between text-[11px] font-mono shrink-0 select-none border-t border-slate-800">
      <div className="flex items-center gap-3 min-w-0">
        <span className="flex items-center gap-1.5 font-semibold text-slate-200 shrink-0">
          <span className="w-2 h-2 rounded-full bg-emerald-400 inline-block shadow-xs" />
          <span>{date ? `Last added ${date}` : 'Loading data…'}{totalRows ? ` (${totalRows} trims)` : ''}</span>
        </span>
        <span className="opacity-40 hidden xl:inline">|</span>
        <span className="text-slate-400 hidden xl:inline shrink-0">
          Panes: {splitMode === 'none' ? 'Single' : 'Split 2-Way'}
        </span>
        <span className="opacity-40 hidden xl:inline">|</span>
        <span className="text-slate-400 hidden xl:inline shrink-0">
          {globalMaker ? `Filter: ${globalMaker}` : 'All Makes'}
        </span>
      </div>

      {/* Center of the bar: the scrape's progress, with its notices just above it */}
      <div className="absolute left-1/2 top-0 h-full -translate-x-1/2 flex items-center">
        {shown.length > 0 && <ScrapeProgress job={shown[0]} more={shown.length - 1} />}
        {notices.length > 0 && (
          <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2.5 z-[120] flex flex-col items-center gap-2 font-sans">
            {notices.map(notice => <Notice key={notice.id} notice={notice} job={jobs[notice.runId]} onView={onViewScrape} />)}
          </div>
        )}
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

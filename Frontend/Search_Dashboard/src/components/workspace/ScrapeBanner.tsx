import { CheckCircle2, Loader2, X, XCircle } from 'lucide-react'
import { dismissScrape, useScrapeJobs } from '../chat/chatStore'

/** Bar under the title bar: scrapes still running, and finished ones until dismissed. Clicking one opens the chat. */
export default function ScrapeBanner({ onOpenChat }: { onOpenChat: () => void }) {
  const jobs = Object.values(useScrapeJobs()).filter(j => !j.dismissed).sort((a, b) => b.startedAt - a.startedAt)
  if (!jobs.length) return null
  return (
    <div className="shrink-0 border-b border-slate-800 bg-slate-950 divide-y divide-slate-800" role="status" aria-live="polite">
      {jobs.map(job => {
        const ok = job.status === 'success' || job.status === 'partial'
        return (
          <div key={job.run_id} className={`flex items-center gap-2 px-3 py-1.5 text-xs ${job.complete ? (ok ? 'text-emerald-300' : 'text-rose-300') : 'text-blue-200'}`}>
            {job.complete
              ? ok ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              : <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />}
            <button type="button" onClick={onOpenChat} className="min-w-0 flex-1 truncate text-left cursor-pointer hover:underline" title="Open the chat to see this scrape">
              <span className="font-semibold">{job.complete ? (ok ? 'Scrape finished' : 'Scrape failed') : 'Scraping'}: {job.vehicle}</span>
              <span className="text-slate-400"> · run #{job.run_id}{job.complete ? '' : ` · ${job.status}`}{job.phase ? ` · ${job.phase}` : ''}{!job.complete && job.steps ? ` · step ${job.steps}` : ''}</span>
            </button>
            {job.complete && (
              <button type="button" onClick={() => dismissScrape(job.run_id)} aria-label="Dismiss" className="shrink-0 p-0.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer">
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}

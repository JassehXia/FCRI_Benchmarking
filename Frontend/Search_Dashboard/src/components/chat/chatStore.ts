// The chat's session, messages and "waiting for a reply" flag live here rather than in ChatbotSidebar, so closing the
// chat panel (or switching to the landing chat) keeps them: a running scrape keeps polling and updating its message,
// and the panel shows the same conversation when it opens again. Kept for the page load only.
import { currentProfile } from '../../profile'
import { useSyncExternalStore, type SetStateAction } from 'react'
import { DEFAULT_WELCOME_MSG, type ChatMessage, type ScrapeJobState } from './types'

type ChatState = { sessionId: string, messages: ChatMessage[], isTyping: boolean, loadedSession: string | null }

export const newSessionId = () => `sess_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`

let state: ChatState = { sessionId: newSessionId(), messages: [DEFAULT_WELCOME_MSG], isTyping: false, loadedSession: null }
const listeners = new Set<() => void>()
const set = (next: Partial<ChatState>) => { state = { ...state, ...next }; listeners.forEach(l => l()) }
const apply = <T,>(action: SetStateAction<T>, current: T) => (typeof action === 'function' ? (action as (prev: T) => T)(current) : action)

export const useChatState = () => useSyncExternalStore(cb => { listeners.add(cb); return () => listeners.delete(cb) }, () => state)
export const currentSessionId = () => state.sessionId
export const setSessionId = (id: string) => set({ sessionId: id })
export const setMessages = (action: SetStateAction<ChatMessage[]>) => set({ messages: apply(action, state.messages) })
export const setIsTyping = (action: SetStateAction<boolean>) => set({ isTyping: apply(action, state.isTyping) })

/** True once per session: its history is fetched when it is opened, not every time the panel mounts. */
export function claimHistoryLoad(sessionId: string) {
  if (state.loadedSession === sessionId) return false
  state = { ...state, loadedSession: sessionId }
  return true
}

// ---- scrape runs -----------------------------------------------------------------------------------------
// Runs started from the chat are tracked here and saved in this browser, so their progress keeps updating with the
// chat closed and resumes after a page reload. Messages show a run's latest state from here (see jobFor), and the
// workspace's top bar lists the ones still going. SCRAPE_FINISHED is sent when a run saved data.
export const SCRAPE_FINISHED = 'fcri:scrape-finished'
export type TrackedScrape = ScrapeJobState & {
  vehicle: string, sessionId: string, msgId: string, startedAt: number, dismissed?: boolean
  /** The vehicle's parts, so "view the new data" can filter the Database to exactly it. */
  brand?: string, model?: string, year?: number
  /** Estimated share done (0 to 1) and rough seconds left; see estimateProgress. */
  progress?: number, remainingSeconds?: number | null
  /** When the run was seen to end (ms), so the bottom bar can show it full for a moment before hiding. */
  endedAt?: number
  /** The account that started it, so notices can say who ("Emalena Brkic started scraping…") in their color */
  startedBy?: { name: string, color: string }
}

const JOBS_KEY = 'fcri_scrape_jobs'
const DONE = ['success', 'partial', 'failed', 'error']
const DAY = 24 * 3600 * 1000
const readJobs = (): Record<number, TrackedScrape> => {
  try { return JSON.parse(localStorage.getItem(JOBS_KEY) ?? '{}') } catch { return {} }
}
let jobs = Object.fromEntries(Object.entries(readJobs()).filter(([, j]) => Date.now() - j.startedAt < DAY)) as Record<number, TrackedScrape>
const jobListeners = new Set<() => void>()
function setJob(runId: number, next: Partial<TrackedScrape>) {
  jobs = { ...jobs, [runId]: { ...jobs[runId], ...next } }
  try { localStorage.setItem(JOBS_KEY, JSON.stringify(jobs)) } catch { /* private window: kept for this visit */ }
  jobListeners.forEach(l => l())
}
export const useScrapeJobs = () => useSyncExternalStore(cb => { jobListeners.add(cb); return () => jobListeners.delete(cb) }, () => jobs)
export const dismissScrape = (runId: number) => setJob(runId, { dismissed: true })
export const vehicleOf = (c: { year: number | string, brand: string, model: string }) => `${c.year} ${c.brand} ${c.model}`.toUpperCase()

/** Starts following a run that was just queued for message `msgId` of the current session. */
export function trackScrape(runId: number, msgId: string, car: { brand: string, model: string, year: number }) {
  setJob(runId, { run_id: runId, status: 'queued', phase: 'Starting autonomous agent...', steps: 0, complete: false,
    vehicle: vehicleOf(car), ...car, progress: 0.02, remainingSeconds: null, sessionId: state.sessionId, msgId, startedAt: Date.now(),
    startedBy: (me => me ? { name: me.name, color: me.color } : undefined)(currentProfile()) })
  notify('started', runId)
  poll(runId)
}

// How far along each pipeline phase usually is, matched against the phase text the backend reports.
const PHASE_PROGRESS: [RegExp, number][] = [
  [/reconnaissance/i, 0.08], [/browser agent/i, 0.15], [/searching for the official/i, 0.25], [/third-party/i, 0.35],
  [/naming the trim columns/i, 0.42], [/explaining/i, 0.5], [/listing the trims/i, 0.55], [/seat facts/i, 0.65],
  [/review-site/i, 0.75], [/opening .* web search/i, 0.8], [/reading .* web page/i, 0.86], [/saving/i, 0.95],
]
// A typical run takes a few minutes; time alone moves the estimate toward (never past) 90% on that scale.
const TYPICAL_SECONDS = 240

/** The backend reports a phase, its elapsed time and model calls used, not a percentage: estimate one from those.
 *  It never goes backwards, and stays under 100% until the run is done. */
function estimateProgress(previous: number, data: { phase?: string, elapsed_seconds?: number, token_usage?: { model_calls?: number, max_model_calls?: number } }, complete: boolean) {
  if (complete) return { progress: 1, remainingSeconds: null }
  const elapsed = Number(data.elapsed_seconds) || 0
  const calls = Number(data.token_usage?.model_calls) || 0
  const maxCalls = Number(data.token_usage?.max_model_calls) || 0
  const byPhase = PHASE_PROGRESS.find(([pattern]) => pattern.test(data.phase ?? ''))?.[1] ?? 0
  const byCalls = maxCalls ? Math.min(calls / maxCalls, 1) * 0.9 : 0
  const byTime = 0.9 * (1 - Math.exp(-elapsed / TYPICAL_SECONDS))
  const progress = Math.min(0.97, Math.max(previous, byPhase, byCalls, byTime))
  return { progress, remainingSeconds: elapsed < 10 ? null : Math.round((elapsed / progress) * (1 - progress)) }
}

// Notices for the bottom bar: one when a run starts (pointing at its progress bar), one when it ends.
export type ScrapeNotice = { id: number, kind: 'started' | 'finished' | 'failed', runId: number }
let notices: ScrapeNotice[] = []
let noticeId = 0
const noticeListeners = new Set<() => void>()
const setNotices = (next: ScrapeNotice[]) => { notices = next; noticeListeners.forEach(l => l()) }
export const useScrapeNotices = () => useSyncExternalStore(cb => { noticeListeners.add(cb); return () => noticeListeners.delete(cb) }, () => notices)
export const dismissNotice = (id: number) => { if (notices.some(n => n.id === id)) setNotices(notices.filter(n => n.id !== id)) }
function notify(kind: ScrapeNotice['kind'], runId: number) {
  const notice = { id: ++noticeId, kind, runId }
  setNotices([...notices.filter(n => n.runId !== runId), notice])
  // The start notice only points at the bar; the finish notice stays longer so its button can be used.
  setTimeout(() => dismissNotice(notice.id), kind === 'started' ? 7000 : 20000)
}

const polling = new Set<number>()
function poll(runId: number) {
  if (polling.has(runId)) return
  polling.add(runId)
  const interval = setInterval(async () => {
    try {
      const res = await fetch(`/api/agent/collections/${runId}?summary=1`)
      if (!res.ok) return
      const data = await res.json()
      const status = data.status || 'processing'
      const complete = DONE.includes(status)
      setJob(runId, {
        status, steps: data.steps || 0, complete, error: data.error, verbatims: data.verbatims,
        ...estimateProgress(jobs[runId]?.progress ?? 0, data, complete),
        ...(complete ? { endedAt: Date.now() } : {}),
        phase: complete
          ? status === 'success' ? 'Specification collection complete. See seating feedback results below.' : `Specifications finished with status: ${status}`
          : data.phase || 'Navigating official portal...',
      })
      if (complete) {
        clearInterval(interval)
        polling.delete(runId)
        const saved = status === 'success' || status === 'partial'
        notify(saved ? 'finished' : 'failed', runId)
        if (saved) window.dispatchEvent(new Event(SCRAPE_FINISHED))
      }
    } catch { /* try again next tick */ }
  }, 2000)
}
Object.values(jobs).filter(j => !j.complete).forEach(j => poll(j.run_id))

/** The latest state of the run a message started: by its run id, else (history from the server, whose message ids
 *  differ) the newest run for the same vehicle in that session. */
export function jobFor(msg: ChatMessage, sessionId: string, all: Record<number, TrackedScrape>): ScrapeJobState | undefined {
  if (msg.scrapeJob) return all[msg.scrapeJob.run_id] ?? msg.scrapeJob
  if (!msg.scrapeConfirm) return undefined
  const vehicle = vehicleOf(msg.scrapeConfirm)
  return Object.values(all).filter(j => j.sessionId === sessionId && (j.msgId === msg.id || j.vehicle === vehicle))
    .sort((a, b) => b.startedAt - a.startedAt)[0]
}

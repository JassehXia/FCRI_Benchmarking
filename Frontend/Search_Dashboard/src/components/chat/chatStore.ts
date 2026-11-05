// The chat's session, messages and "waiting for a reply" flag live here rather than in ChatbotSidebar, so closing the
// chat panel (or switching to the landing chat) keeps them: a running scrape keeps polling and updating its message,
// and the panel shows the same conversation when it opens again. Kept for the page load only.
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
export type TrackedScrape = ScrapeJobState & { vehicle: string, sessionId: string, msgId: string, startedAt: number, dismissed?: boolean }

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
export function trackScrape(runId: number, msgId: string, vehicle: string) {
  setJob(runId, { run_id: runId, status: 'queued', phase: 'Starting autonomous agent...', steps: 0, complete: false,
    vehicle: vehicle.toUpperCase(), sessionId: state.sessionId, msgId, startedAt: Date.now() })
  poll(runId)
}

const polling = new Set<number>()
function poll(runId: number) {
  if (polling.has(runId)) return
  polling.add(runId)
  const interval = setInterval(async () => {
    try {
      const res = await fetch(`/api/agent/collections/${runId}`)
      if (!res.ok) return
      const data = await res.json()
      const status = data.status || 'processing'
      const complete = DONE.includes(status)
      setJob(runId, {
        status, steps: data.steps || 0, complete, error: data.error,
        phase: complete
          ? status === 'success' ? 'Scrape complete! Trim data written to fcri_features.' : `Finished with status: ${status}`
          : data.phase || 'Navigating official portal...',
      })
      if (complete) {
        clearInterval(interval)
        polling.delete(runId)
        if (status === 'success' || status === 'partial') window.dispatchEvent(new Event(SCRAPE_FINISHED))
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

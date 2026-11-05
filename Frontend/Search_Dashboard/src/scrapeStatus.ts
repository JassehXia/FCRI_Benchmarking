import { useSyncExternalStore } from 'react'

/** One scrape run as the status bar and its notifications show it. */
export type ScrapeRun = {
  runId: number
  vehicle: string
  brand: string
  model: string
  year: number
  phase: string
  /** Estimated share done, 0 to 1. Never goes backwards while the run is going. */
  progress: number
  elapsedSeconds: number
  /** Rough seconds left, or null before there is enough to estimate from. */
  remainingSeconds: number | null
  done: boolean
  status: string
}

export type ScrapeToast = { id: number; kind: 'started' | 'finished' | 'failed'; runId: number; vehicle: string; brand: string; model: string; year: number }

type State = { runs: ScrapeRun[]; toasts: ScrapeToast[] }

let state: State = { runs: [], toasts: [] }
const listeners = new Set<() => void>()
let toastId = 0

function set(next: State) {
  state = next
  listeners.forEach(listener => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useScrapeStatus() {
  return useSyncExternalStore(subscribe, () => state)
}

function pushToast(kind: ScrapeToast['kind'], run: ScrapeRun) {
  const toast: ScrapeToast = { id: ++toastId, kind, runId: run.runId, vehicle: run.vehicle, brand: run.brand, model: run.model, year: run.year }
  set({ ...state, toasts: [...state.toasts.filter(t => t.runId !== run.runId), toast] })
  // The start note is a pointer only; the finish note stays longer so its button can be used.
  window.setTimeout(() => dismissScrapeToast(toast.id), kind === 'started' ? 6000 : 15000)
}

export function dismissScrapeToast(id: number) {
  if (!state.toasts.some(t => t.id === id)) return
  set({ ...state, toasts: state.toasts.filter(t => t.id !== id) })
}

export function scrapeStarted(runId: number, brand: string, model: string, year: number) {
  const run: ScrapeRun = {
    runId, brand, model, year, vehicle: `${year} ${brand} ${model}`,
    phase: 'Starting the agent', progress: 0.02, elapsedSeconds: 0, remainingSeconds: null, done: false, status: 'queued',
  }
  set({ ...state, runs: [...state.runs.filter(r => r.runId !== runId), run] })
  pushToast('started', run)
}

// How far along each pipeline phase usually is (matched against the phase text the backend reports).
const PHASE_PROGRESS: [RegExp, number][] = [
  [/reconnaissance/i, 0.08],
  [/browser agent/i, 0.15],
  [/searching for the official/i, 0.25],
  [/third-party/i, 0.35],
  [/naming the trim columns/i, 0.42],
  [/explaining/i, 0.5],
  [/listing the trims/i, 0.55],
  [/seat facts/i, 0.65],
  [/review-site/i, 0.75],
  [/opening .* web search/i, 0.8],
  [/reading .* web page/i, 0.86],
  [/saving/i, 0.95],
]
// A typical run takes a few minutes; time alone moves the bar toward (never past) 90% on that scale.
const TYPICAL_SECONDS = 240

/** Folds one /api/agent/collections/{id} response into the run. */
export function scrapeProgress(runId: number, data: any) {
  const run = state.runs.find(r => r.runId === runId)
  if (!run) return
  const status = String(data.status || 'processing')
  const done = ['success', 'partial', 'failed', 'error'].includes(status)
  const phase = String(data.phase || run.phase)
  const elapsed = Number(data.elapsed_seconds) || run.elapsedSeconds
  const calls = Number(data.token_usage?.model_calls) || 0
  const maxCalls = Number(data.token_usage?.max_model_calls) || 0

  const byPhase = PHASE_PROGRESS.find(([pattern]) => pattern.test(phase))?.[1] ?? 0
  const byCalls = maxCalls ? Math.min(calls / maxCalls, 1) * 0.9 : 0
  const byTime = 0.9 * (1 - Math.exp(-elapsed / TYPICAL_SECONDS))
  const progress = done ? 1 : Math.min(0.97, Math.max(run.progress, byPhase, byCalls, byTime))
  const remainingSeconds = done || elapsed < 10 || progress < 0.05 ? null : Math.round((elapsed / progress) * (1 - progress))

  const next: ScrapeRun = { ...run, status, phase: done ? (status === 'failed' || status === 'error' ? 'Stopped' : 'Finished') : phase, progress, elapsedSeconds: elapsed, remainingSeconds, done }
  set({ ...state, runs: state.runs.map(r => r.runId === runId ? next : r) })

  if (done && !run.done) {
    pushToast(status === 'failed' || status === 'error' ? 'failed' : 'finished', next)
    // Leave the full bar up for a moment, then hide it: the bar only shows while a scrape is going.
    window.setTimeout(() => set({ ...state, runs: state.runs.filter(r => r.runId !== runId) }), 2500)
  }
}

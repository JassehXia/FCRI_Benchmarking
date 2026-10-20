import type { WindowId, WindowConfig } from '../../types/workspace'

export type ChatAction = {
  label: string
  icon?: string
  windowId: WindowId
  split?: boolean
  config?: WindowConfig
}

export type ScrapeConfirmData = {
  brand: string
  model: string
  year: number
  powertrain?: string
  url?: string
  call_budget?: number
  message?: string
}

export type ScrapeJobState = {
  run_id: number
  status: string
  phase?: string
  steps?: number
  complete?: boolean
  error?: string
}

export type ChatMessage = {
  id: string
  sender: 'user' | 'assistant'
  text: string
  timestamp: string
  actions?: ChatAction[]
  dataHighlights?: { title: string; items: string[] }
  clarification?: { needs_input: boolean; question: string }
  scrapeConfirm?: ScrapeConfirmData
  scrapeJob?: ScrapeJobState
}

export type SavedSession = {
  session_id: string
  title: string
  last_message?: string
  updated_at: string
  message_count: number
}

export const DEFAULT_WELCOME_MSG: ChatMessage = {
  id: 'welcome',
  sender: 'assistant',
  text: `Hello! I am your FCRI Benchmarking Copilot. I operate directly against verified seating benchmark data from \`fcri_features\`.\n\nAsk me any question about seating architectures, trim walks, or specify a vehicle to benchmark.`,
  timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
}

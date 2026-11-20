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
  /** Market code (US, JP, ...); the backend sets it from the site's country domain. */
  market?: string
  call_budget?: number
  collect_verbatims?: boolean
  verbatim_urls?: string[]
  message?: string
}

export type ScrapeJobState = {
  run_id: number
  status: string
  phase?: string
  steps?: number
  complete?: boolean
  error?: string
  verbatims?: {
    status: 'skipped' | 'processing' | 'success' | 'empty' | 'error'
    accepted: number
    rejected: number
    duplicates: number
    reason?: string
    notes?: string[]
  }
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
  /** The account that had this chat (none for chats saved before accounts existed) */
  owner_id?: string | null
  owner_name?: string | null
  owner_color?: string | null
}

export const DEFAULT_WELCOME_MSG: ChatMessage = {
  id: 'welcome',
  sender: 'assistant',
  text: `Hi, I'm Adam! I'm your FCRI benchmarking assistant, and I work directly from the verified seating data in \`fcri_features\`.\n\nAsk me anything about seat features, trims, or how vehicles compare, or name a vehicle and I'll benchmark it for you.`,
  timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
}

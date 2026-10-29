import { useState, useRef, useEffect, useMemo } from 'react'
import { BarChart3, Bot, Database, Globe, History, Trophy, X, Sparkles } from 'lucide-react'
import type { WindowId, WindowConfig } from './types/workspace'
import type { Row } from './features'
import {
  type ChatAction,
  type ScrapeConfirmData,
  type ChatMessage,
  type SavedSession,
  DEFAULT_WELCOME_MSG,
} from './components/chat/types'
import ChatMessageItem from './components/chat/ChatMessageItem'
import ChatHistoryDrawer from './components/chat/ChatHistoryDrawer'
import ChatInputBox from './components/chat/ChatInputBox'
import StartScrapeModal, { type ScrapeForm } from './components/chat/StartScrapeModal'

export type { ChatAction, ScrapeConfirmData, ChatMessage, SavedSession }


export default function ChatbotSidebar({
  rows,
  onOpenWindow,
  onApplyFilter,
  onClose,
  workspaceContext,
  onRefreshData,
  isLanding = false,
}: {
  rows: Row[]
  onOpenWindow: (windowId: WindowId, split?: boolean, config?: WindowConfig) => void
  onApplyFilter: (make?: string, model?: string) => void
  onClose?: () => void
  workspaceContext?: {
    active_window?: string | null
    split_mode?: string
    focused_vehicle?: Record<string, unknown> | null
    global_filters?: Record<string, unknown>
  }
  onRefreshData?: () => void
  isLanding?: boolean
}) {
  // Start each page load with a fresh chat session; saved sessions remain in History.
  const [sessionId, setSessionId] = useState<string>(() => {
    return `sess_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
  })

  // 2. Saved Sessions Index
  const [sessions, setSessions] = useState<SavedSession[]>(() => {
    try {
      const stored = localStorage.getItem('fcri_chat_sessions_index')
      return stored ? JSON.parse(stored) : []
    } catch {
      return []
    }
  })

  const [showHistoryView, setShowHistoryView] = useState(false)
  const [messages, setMessages] = useState<ChatMessage[]>([DEFAULT_WELCOME_MSG])
  const [isTyping, setIsTyping] = useState(false)
  const messagesEndRef = useRef<HTMLDivElement>(null)

  const fcriRowCount = rows.filter(r => r.data_source === 'scraped').length || rows.length

  // Start Scrape form (quick action in both chat views); suggestions come from the loaded rows
  const [showScrapeForm, setShowScrapeForm] = useState(false)
  const distinct = (key: string) => [...new Set(rows.map(r => String(r[key] ?? '').trim()).filter(Boolean))].sort()
  const scrapeMakes = useMemo(() => distinct('maker'), [rows])
  const scrapeSegments = useMemo(() => distinct('class'), [rows])

  // Save the history index locally so it remains available during the session.
  useEffect(() => {
    try {
      localStorage.setItem('fcri_chat_sessions_index', JSON.stringify(sessions))
    } catch {
      // ignore
    }
  }, [sessions])

  // Cache messages of active session to localStorage
  useEffect(() => {
    try {
      if (messages.length > 1 || (messages.length === 1 && messages[0].id !== 'welcome')) {
        localStorage.setItem(`fcri_chat_msgs_${sessionId}`, JSON.stringify(messages))
      }
    } catch {
      // ignore
    }
  }, [messages, sessionId])

  // Load session messages
  useEffect(() => {
    let cancelled = false
    async function loadHistory() {
      try {
        const res = await fetch(`/api/chat/history?session_id=${encodeURIComponent(sessionId)}`)
        if (res.ok) {
          const data = await res.json()
          if (!cancelled && Array.isArray(data.messages) && data.messages.length > 0) {
            const mapped: ChatMessage[] = data.messages.map((m: any) => ({
              id: m.id || `msg_${Date.now()}_${Math.random()}`,
              sender: m.sender as 'user' | 'assistant',
              text: m.content || '',
              timestamp: m.created_at
                ? new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                : '',
              dataHighlights: m.data_highlights,
              actions: m.actions,
              clarification: m.metadata?.clarification,
              scrapeConfirm: m.metadata?.scrape_confirm,
            }))
            setMessages(mapped)
            return
          }
        }
      } catch {
        // fallback
      }

      if (!cancelled) {
        setMessages([DEFAULT_WELCOME_MSG])
      }
    }

    loadHistory()
    return () => {
      cancelled = true
    }
  }, [sessionId])

  async function refreshSessionsList() {
    try {
      const res = await fetch('/api/chat/sessions')
      if (res.ok) {
        const data = await res.json()
        if (Array.isArray(data.sessions)) {
          setSessions(prev => {
            const map = new Map<string, SavedSession>()
            for (const s of data.sessions) {
              map.set(s.session_id, s)
            }
            for (const s of prev) {
              if (!map.has(s.session_id)) {
                map.set(s.session_id, s)
              }
            }
            return Array.from(map.values()).sort(
              (a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
            )
          })
        }
      }
    } catch {
      // silent catch
    }
  }

  useEffect(() => {
    refreshSessionsList()
  }, [])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, isTyping])

  function handleStartNewChat() {
    const newId = `sess_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
    setSessionId(newId)
    setMessages([DEFAULT_WELCOME_MSG])
    setShowHistoryView(false)
  }

  function handleOpenSession(sid: string) {
    setSessionId(sid)
    setShowHistoryView(false)
  }

  async function handleDeleteSession(e: React.MouseEvent, sid: string) {
    e.stopPropagation()
    try {
      await fetch(`/api/chat/sessions/${encodeURIComponent(sid)}`, { method: 'DELETE' })
    } catch {
      // ignore
    }
    try {
      localStorage.removeItem(`fcri_chat_msgs_${sid}`)
    } catch {
      // ignore
    }
    setSessions(prev => prev.filter(s => s.session_id !== sid))
    if (sessionId === sid) {
      handleStartNewChat()
    }
  }

  function updateSessionIndex(firstUserPrompt: string) {
    const title = firstUserPrompt.slice(0, 42) + (firstUserPrompt.length > 42 ? '…' : '')
    setSessions(prev => {
      const existing = prev.find(s => s.session_id === sessionId)
      const now = new Date().toISOString()
      if (existing) {
        return prev.map(s =>
          s.session_id === sessionId
            ? { ...s, updated_at: now, message_count: s.message_count + 1 }
            : s
        )
      } else {
        return [
          {
            session_id: sessionId,
            title,
            last_message: firstUserPrompt,
            updated_at: now,
            message_count: 1,
          },
          ...prev,
        ]
      }
    })
  }

  async function handleSend(userQuery?: string) {
    const q = (userQuery ?? '').trim()
    if (!q || isTyping) return

    updateSessionIndex(q)

    // Capture recent conversational history to guarantee multi-turn continuity
    const recentHistory = messages
      .filter(m => m.id !== 'welcome' && m.text.trim())
      .slice(-8)
      .map(m => ({
        role: m.sender === 'user' ? 'user' : 'assistant',
        content: m.text,
      }))

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      sender: 'user',
      text: q,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    }

    const botMsgId = `b_${Date.now()}`
    const placeholderBotMsg: ChatMessage = {
      id: botMsgId,
      sender: 'assistant',
      text: '',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    }

    setMessages(prev => [...prev, userMsg, placeholderBotMsg])
    setIsTyping(true)

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
        },
        body: JSON.stringify({
          message: q,
          session_id: sessionId,
          workspace_context: workspaceContext || null,
          recent_history: recentHistory,
        }),
      })

      if (!response.ok) throw new Error(`HTTP error ${response.status}`)
      if (!response.body) throw new Error('ReadableStream not supported')

      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let streamBuffer = ''

      while (true) {
        const { value, done } = await reader.read()
        if (done) break

        streamBuffer += decoder.decode(value, { stream: true })
        const events = streamBuffer.split('\n\n')
        streamBuffer = events.pop() || ''

        for (const rawEvent of events) {
          if (!rawEvent.trim()) continue
          const lines = rawEvent.split('\n')
          let eventType = 'message'
          let eventData = ''

          for (const line of lines) {
            if (line.startsWith('event: ')) eventType = line.slice(7).trim()
            else if (line.startsWith('data: ')) eventData = line.slice(6).trim()
          }

          if (eventType === 'delta') {
            try {
              const { text } = JSON.parse(eventData)
              setMessages(prev =>
                prev.map(m => (m.id === botMsgId ? { ...m, text: m.text + text } : m))
              )
            } catch {
              // ignore
            }
          } else if (eventType === 'highlights') {
            try {
              const highlights = JSON.parse(eventData)
              setMessages(prev =>
                prev.map(m => (m.id === botMsgId ? { ...m, dataHighlights: highlights } : m))
              )
            } catch {
              // ignore
            }
          } else if (eventType === 'actions') {
            try {
              const actions = JSON.parse(eventData) as ChatAction[]
              setMessages(prev =>
                prev.map(m => (m.id === botMsgId ? { ...m, actions } : m))
              )
            } catch {
              // ignore
            }
          } else if (eventType === 'clarification') {
            try {
              const clarification = JSON.parse(eventData)
              setMessages(prev =>
                prev.map(m => (m.id === botMsgId ? { ...m, clarification } : m))
              )
            } catch {
              // ignore
            }
          } else if (eventType === 'scrape_confirm') {
            try {
              const scrapeConfirm = JSON.parse(eventData) as ScrapeConfirmData
              setMessages(prev =>
                prev.map(m => (m.id === botMsgId ? { ...m, scrapeConfirm } : m))
              )
            } catch {
              // ignore
            }
          }
        }
      }
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err)
      setMessages(prev =>
        prev.map(m =>
          m.id === botMsgId
            ? {
                ...m,
                text:
                  m.text ||
                  `Sorry, I encountered an issue connecting to the chat service (${errorMsg}). Please verify that the backend is running.`,
              }
            : m
        )
      )
    } finally {
      setIsTyping(false)
    }
  }

  /** Queues a collection run and returns its id; throws with the backend's reason if it is rejected. */
  async function postCollection(request: Record<string, unknown>): Promise<number> {
    const res = await fetch('/api/agent/collect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    })

    if (!res.ok) {
      const errorText = await res.text()
      let errorDetail = errorText
      try {
        const parsed = JSON.parse(errorText)
        errorDetail = parsed.detail || parsed.message || errorText
        // FastAPI validation errors arrive as a list of {loc, msg}
        if (Array.isArray(errorDetail)) errorDetail = errorDetail.map((d: { msg?: string }) => d.msg).join('; ')
      } catch {
        // ignore
      }
      throw new Error(errorDetail || `Collection rejected (HTTP ${res.status})`)
    }

    const { run_id } = await res.json()
    return run_id
  }

  async function handleStartScrape(msgId: string, confirmData: ScrapeConfirmData) {
    try {
      const run_id = await postCollection({
        brand: confirmData.brand,
        model: confirmData.model,
        site_url: confirmData.url || `https://www.${confirmData.brand.toLowerCase()}.com`,
        years: [confirmData.year || 2026],
        allow_paid_calls: true,
        max_model_calls: confirmData.call_budget || 16,
      })

      setMessages(prev =>
        prev.map(m =>
          m.id === msgId
            ? {
                ...m,
                scrapeJob: {
                  run_id,
                  status: 'queued',
                  phase: 'Starting autonomous agent...',
                  complete: false,
                },
              }
            : m
        )
      )

      pollScrapeProgress(msgId, run_id)
    } catch (err: unknown) {
      const errStr = err instanceof Error ? err.message : String(err)
      setMessages(prev =>
        prev.map(m =>
          m.id === msgId
            ? {
                ...m,
                scrapeJob: {
                  run_id: 0,
                  status: 'failed',
                  phase: `Could not launch scrape run: ${errStr}`,
                  error: errStr,
                  complete: true,
                },
              }
            : m
        )
      )
    }
  }

  /** Start Scrape form: the run is queued first, so a rejected request stays in the form instead of the chat. */
  async function handleFormScrape(form: ScrapeForm) {
    const run_id = await postCollection({
      brand: form.brand,
      model: form.model,
      site_url: form.url,
      years: [form.year],
      segment: form.segment || null,
      allow_paid_calls: true,
      max_model_calls: form.callBudget,
      web_search: form.webSearch,
      fill_missing_only: form.fillMissingOnly,
    })

    const msgId = `s_${Date.now()}`
    const vehicle = `${form.year} ${form.brand} ${form.model}`
    setShowHistoryView(false)
    setMessages(prev => [
      ...prev,
      {
        id: msgId,
        sender: 'assistant',
        text: `Started a scrape for **${vehicle}** from ${form.url}.`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        scrapeConfirm: { brand: form.brand, model: form.model, year: form.year, url: form.url, call_budget: form.callBudget },
        scrapeJob: { run_id, status: 'queued', phase: 'Starting autonomous agent...', complete: false },
      },
    ])
    pollScrapeProgress(msgId, run_id)
  }

  function handleCancelScrape(msgId: string) {
    setMessages(prev =>
      prev.map(m =>
        m.id === msgId
          ? {
              ...m,
              scrapeConfirm: undefined,
              text: m.text + '\n\n*(Scraping run was cancelled by user)*',
            }
          : m
      )
    )
  }

  function pollScrapeProgress(msgId: string, runId: number) {
    const interval = setInterval(async () => {
      try {
        const res = await fetch(`/api/agent/collections/${runId}`)
        if (!res.ok) return

        const data = await res.json()
        const status = data.status || 'processing'
        const phase = data.phase || 'Navigating official portal...'
        const steps = data.steps || 0
        const isDone = ['success', 'partial', 'failed', 'error'].includes(status)

        setMessages(prev =>
          prev.map(m =>
            m.id === msgId
              ? {
                  ...m,
                  scrapeJob: {
                    run_id: runId,
                    status,
                    phase: isDone
                      ? status === 'success'
                        ? 'Scrape complete! Trim data written to fcri_features.'
                        : `Finished with status: ${status}`
                      : phase,
                    steps,
                    complete: isDone,
                    error: data.error,
                  },
                }
              : m
          )
        )

        if (isDone) {
          clearInterval(interval)
          if (status === 'success' || status === 'partial') {
            onRefreshData?.()
          }
        }
      } catch {
        // silent polling catch
      }
    }, 2000)
  }

  const scrapeFormModal = (
    <StartScrapeModal
      open={showScrapeForm}
      onClose={() => setShowScrapeForm(false)}
      onSubmit={handleFormScrape}
      makes={scrapeMakes}
      segments={scrapeSegments}
    />
  )

  if (isLanding) {
    return (
      <div className="h-full flex flex-col bg-slate-950 text-slate-200 font-sans select-none overflow-hidden">
        {scrapeFormModal}
        {/* Landing Top Header */}
        <div className="px-6 py-3 bg-slate-950/90 border-b border-slate-800/80 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-blue-600/20 border border-blue-500/30 flex items-center justify-center text-blue-400">
              <Bot className="w-4.5 h-4.5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-slate-100 text-sm tracking-wide">
                  Autonomous Benchmarking
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5">

            <button
              onClick={() => {
                setShowHistoryView(prev => !prev)
                refreshSessionsList()
              }}
              className={`flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-lg cursor-pointer transition-colors ${
                showHistoryView
                  ? 'bg-blue-600/30 text-blue-300 border border-blue-500/40'
                  : 'text-slate-400 hover:text-white hover:bg-slate-900 border border-slate-800'
              }`}
              title="Saved chats and history"
            >
              <History className="w-3.5 h-3.5" />
              <span>History</span>
              {sessions.length > 0 && (
                <span className="ml-1 text-[10px] px-1.5 bg-slate-800 rounded-full text-slate-300 font-mono">
                  {sessions.length}
                </span>
              )}
            </button>

            {onClose && (
              <button
                onClick={onClose}
                className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-900 rounded-lg cursor-pointer transition-colors"
                title="Close chat"
                aria-label="Close chat"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Landing Body */}
        {showHistoryView ? (
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 max-w-4xl mx-auto w-full">
            <ChatHistoryDrawer
              sessions={sessions}
              currentSessionId={sessionId}
              onOpenSession={handleOpenSession}
              onDeleteSession={handleDeleteSession}
              onBackToChat={() => setShowHistoryView(false)}
            />
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6 select-text">
            <div className="max-w-3xl mx-auto space-y-6">
              {/* Chat Messages */}
              {messages.map(msg => (
                <ChatMessageItem
                  key={msg.id}
                  msg={msg}
                  onOpenWindow={onOpenWindow}
                  onStartScrape={handleStartScrape}
                  onCancelScrape={handleCancelScrape}
                />
              ))}

              {isTyping && (
                <div className="flex items-center gap-2 text-xs text-slate-400 italic font-mono px-2 py-1">
                  <Sparkles className="w-4 h-4 animate-pulse text-blue-400" />
                  <span className="animate-pulse">Consulting fcri_features & reasoning…</span>
                </div>
              )}

              <div className="pt-2" aria-label="Quick actions">
                <div className="mb-2 text-[10px] uppercase tracking-wider text-slate-500 font-mono">Quick actions</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2">
                  <button
                    type="button"
                    onClick={() => setShowScrapeForm(true)}
                    className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-600/10 px-3 py-2 text-left text-xs text-emerald-200 transition-colors hover:border-emerald-400/60 hover:bg-emerald-600/20"
                  >
                    <Globe className="h-4 w-4 shrink-0 text-emerald-400" />
                    <span>Start Scrape</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenWindow('insights', false, { maker: '', year: '2025' })}
                    className="flex items-center gap-2 rounded-lg border border-blue-500/30 bg-blue-600/10 px-3 py-2 text-left text-xs text-blue-200 transition-colors hover:border-blue-400/60 hover:bg-blue-600/20"
                  >
                    <BarChart3 className="h-4 w-4 shrink-0 text-blue-400" />
                    <span>Explore Macro Adoption</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onOpenWindow('winloss', false, {
                        targetModelPattern: 'cr-v',
                        compModelPattern: 'rav4',
                      })
                    }
                    className="theme-red-action flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-600/10 px-3 py-2 text-left text-xs text-amber-200 transition-colors hover:border-amber-400/60 hover:bg-amber-600/20"
                  >
                    <Trophy className="h-4 w-4 shrink-0 text-amber-400" />
                    <span>Head-to-Head Benchmark</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenWindow('database')}
                    className="flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-600/10 px-3 py-2 text-left text-xs text-rose-200 transition-colors hover:border-rose-400/60 hover:bg-rose-600/20"
                  >
                    <Database className="h-4 w-4 shrink-0 text-rose-400" />
                    <span>Database</span>
                  </button>
                </div>
              </div>

              <div ref={messagesEndRef} />
            </div>
          </div>
        )}

        {/* Input Form */}
        <ChatInputBox
          onSend={q => {
            if (showHistoryView) setShowHistoryView(false)
            handleSend(q)
          }}
          isTyping={isTyping}
          isLanding={true}
        />
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col bg-slate-950 text-slate-200 font-sans text-xs select-none">
      {scrapeFormModal}
      {/* Sidebar Header */}
      <div className="px-3 py-2 bg-slate-900 border-b border-slate-800 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-1.5">
          <Bot className="w-4 h-4 text-blue-400" />
          <span className="font-semibold text-slate-100 uppercase tracking-wider text-[11px] font-mono">
            Autonomous Benchmarking
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={() => {
              setShowHistoryView(prev => !prev)
              refreshSessionsList()
            }}
            className={`flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded cursor-pointer transition-colors ${
              showHistoryView
                ? 'bg-blue-600/30 text-blue-300 border border-blue-500/40'
                : 'text-slate-400 hover:text-white hover:bg-slate-800'
            }`}
            title="Saved chats and history"
          >
            <History className="w-3 h-3" />
            <span>History</span>
            {sessions.length > 0 && (
              <span className="ml-0.5 text-[9px] px-1 bg-slate-800 rounded-full text-slate-300 font-mono">
                {sessions.length}
              </span>
            )}
          </button>

          {onClose && (
            <button
              onClick={onClose}
              className="p-1 text-slate-400 hover:text-white hover:bg-slate-800 rounded cursor-pointer transition-colors ml-1"
              title="Close Side Bar (Ctrl+B)"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>


      {/* Main Content Area */}
      {showHistoryView ? (
        <ChatHistoryDrawer
          sessions={sessions}
          currentSessionId={sessionId}
          onOpenSession={handleOpenSession}
          onDeleteSession={handleDeleteSession}
          onBackToChat={() => setShowHistoryView(false)}
        />
      ) : (
        <div className="flex-1 overflow-y-auto p-3 space-y-3.5 select-text">
          {messages.map(msg => (
            <ChatMessageItem
              key={msg.id}
              msg={msg}
              onOpenWindow={onOpenWindow}
              onStartScrape={handleStartScrape}
              onCancelScrape={handleCancelScrape}
            />
          ))}

          {isTyping && (
            <div className="flex items-center gap-1.5 text-xs text-slate-400 italic font-mono px-1">
              <Sparkles className="w-3.5 h-3.5 animate-pulse text-blue-400" />
              <span className="animate-pulse">Consulting fcri_features & reasoning…</span>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>
      )}

      {/* Quick actions (compact) */}
      <div className="px-2.5 pt-2 pb-0.5 bg-slate-900 border-t border-slate-800 flex items-center gap-1.5 shrink-0" aria-label="Quick actions">
        <span className="text-[9px] uppercase tracking-wider text-slate-500 font-mono">Quick actions</span>
        <button
          type="button"
          onClick={() => setShowScrapeForm(true)}
          className="flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-600/10 px-2 py-0.5 text-[11px] text-emerald-200 cursor-pointer transition-colors hover:border-emerald-400/60 hover:bg-emerald-600/20"
        >
          <Globe className="h-3 w-3 shrink-0 text-emerald-400" />
          <span>Start Scrape</span>
        </button>
      </div>

      {/* Input Form */}
      <ChatInputBox
        onSend={q => {
          if (showHistoryView) setShowHistoryView(false)
          handleSend(q)
        }}
        isTyping={isTyping}
      />
    </div>
  )
}
